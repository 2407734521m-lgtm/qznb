import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
// 扩招申请迁移的离线测试：不连生产库、不需要真实账号。
// 夹具只 stub 认证相关的最小依赖：my_role() 用会话变量控制角色，
// auth.uid() 返回固定 uuid；email_delivery_logs 只给 140000 迁移改约束用。
// 满员口径与线上一致：已占名额 = 已通过申请数 + 任职人数（holder_names）。
const root = new URL('../', import.meta.url);
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000000'::uuid $$;
create function public.my_role() returns text language sql as $$ select case when current_setting('app.test_role', true) = 'NULL' then null else coalesce(current_setting('app.test_role', true), '') end $$;
-- 上面 'NULL' 字面值模拟调用者无 profiles 行（my_role() 返回 NULL）。
create table public.email_delivery_logs(id bigint generated always as identity primary key, category text, source text);`);
for (const path of [
  'supabase/migrations/20261128140000_recruit_ruishi.sql',
  'supabase/migrations/20261128200000_recruit_position_holders.sql',
  'supabase/migrations/20261231060000_recruit_quota_requests.sql',
  // 20261231150001：超管门控 NULL-不安全修复（无 profiles 行时 my_role()
  // 返回 NULL，旧写法 `my_role() <> 'super_admin'` 的判断为 NULL、守卫被绕过）。
  'supabase/migrations/20261231150001_recruit_quota_review_null_guard.sql',
]) {
  await db.exec(readFileSync(new URL(path, root), 'utf8'));
  console.log('PASS load ' + path);
}

let passed = 0;
function check(name, cond) {
  if (!cond) throw new Error('FAIL ' + name);
  passed += 1;
  console.log('PASS ' + name);
}
async function expectError(name, sql, needle) {
  try {
    await db.query(sql);
  } catch (e) {
    check(name, String(e.message).includes(needle));
    return;
  }
  throw new Error('FAIL ' + name + ' (expected error ' + needle + ')');
}
async function setRole(role) {
  await db.query(`select set_config('app.test_role', '${role}', false)`);
}
const one = async (sql) => (await db.query(sql)).rows[0];

// 种子：董事长 quota 1、任职人王瑞（已满员）；总经理同理已满员。
const chair = await one(`select id, quota, holder_names from public.recruit_positions where title = '董事长'`);
check('seed chair is full by holders', chair.quota === 1 && chair.holder_names.length === 1);
const gm = await one(`select id, quota from public.recruit_positions where title = '总经理'`);

// 一个未满员的职位：取一个 quota 1、无任职人、无已通过申请的职位。
const openPos = await one(
  `select id, title from public.recruit_positions where holder_names = '{}' and quota = 1 order by id limit 1`,
);
check('found a non-full seed position', openPos && Number(openPos.id) > 0);

// 1. 未满员的职位不能申请扩招。
await expectError(
  'non-full position rejected',
  `select public.submit_recruit_quota_request(${openPos.id}, 1, '想多招点人', '123456@qq.com')`,
  'position not full',
);

// 2. 正常提交：满员职位（任职人占满）返回 id，行是 pending，字段照实存。
const reqId = (await db.query(
  `select public.submit_recruit_quota_request(${chair.id}, 2, '活太多了，一个人忙不过来', '123456@qq.com') as id`,
)).rows[0].id;
check('submit returns id', Number(reqId) > 0);
const reqRow = await one(
  `select position_id, requested_additional, reason, qq_email, status from public.recruit_quota_requests where id = ${reqId}`,
);
check(
  'submitted row is pending with fields',
  reqRow.position_id === chair.id && reqRow.requested_additional === 2 &&
  reqRow.reason === '活太多了，一个人忙不过来' && reqRow.qq_email === '123456@qq.com' &&
  reqRow.status === 'pending',
);

// 3. 同一邮箱同一职位有待审请求，再提交拒绝；换邮箱可以提交。
await expectError(
  'duplicate pending request rejected',
  `select public.submit_recruit_quota_request(${chair.id}, 1, '', '123456@qq.com')`,
  'already requested',
);
const reqIdOther = (await db.query(
  `select public.submit_recruit_quota_request(${chair.id}, 1, '', '999999@qq.com') as id`,
)).rows[0].id;
check('different email can request same position', Number(reqIdOther) > 0);

// 4. 校验：坏邮箱、增加数 0 / 11、理由超 500 字、不存在的职位都被拒绝。
await expectError('bad email rejected', `select public.submit_recruit_quota_request(${chair.id}, 1, '', 'not-an-email')`, 'bad email');
await expectError('count 0 rejected', `select public.submit_recruit_quota_request(${chair.id}, 0, '', '111111@qq.com')`, 'bad count');
await expectError('count 11 rejected', `select public.submit_recruit_quota_request(${chair.id}, 11, '', '111111@qq.com')`, 'bad count');
await expectError('reason too long rejected', `select public.submit_recruit_quota_request(${chair.id}, 1, '${'理'.repeat(501)}', '111111@qq.com')`, 'bad text');
await expectError('missing position rejected', `select public.submit_recruit_quota_request(999999, 1, '', '111111@qq.com')`, 'bad position');

// 5. 关闭的职位拒绝（先关总经理，测完再打开，不影响后面的用例）。
await db.query(`update public.recruit_positions set is_open = false where id = ${gm.id}`);
await expectError('closed position rejected', `select public.submit_recruit_quota_request(${gm.id}, 1, '', '111111@qq.com')`, 'position closed');
await db.query(`update public.recruit_positions set is_open = true where id = ${gm.id}`);

// 6. 已通过申请数也算已占名额：给未满员职位加一条 approved 申请，它就满了，可以申请扩招。
await db.query(
  `insert into public.recruit_applications(position_id, name, qq_email, status) values (${openPos.id}, '测试员', '777777@qq.com', 'approved')`,
);
const reqIdApproved = (await db.query(
  `select public.submit_recruit_quota_request(${openPos.id}, 1, '已通过一人占满了', '123456@qq.com') as id`,
)).rows[0].id;
check('position full by approved application can request', Number(reqIdApproved) > 0);

// 7. 权限：客户端直调提交 RPC 与直读表都被拦住（提交只授 service_role，
//    由 recruit-quota Edge Function 验码后调）；管理 RPC 只授 authenticated。
const priv = await one(`select
  has_function_privilege('anon', 'public.submit_recruit_quota_request(bigint,integer,text,text)', 'EXECUTE') as anon_can_submit,
  has_function_privilege('authenticated', 'public.submit_recruit_quota_request(bigint,integer,text,text)', 'EXECUTE') as user_can_submit,
  has_function_privilege('service_role', 'public.submit_recruit_quota_request(bigint,integer,text,text)', 'EXECUTE') as server_can_submit,
  has_table_privilege('anon', 'public.recruit_quota_requests', 'SELECT') as anon_can_read,
  has_table_privilege('authenticated', 'public.recruit_quota_requests', 'SELECT') as user_can_read,
  has_function_privilege('anon', 'public.admin_list_recruit_quota_requests(text)', 'EXECUTE') as anon_can_list,
  has_function_privilege('authenticated', 'public.admin_list_recruit_quota_requests(text)', 'EXECUTE') as user_can_list`);
check('anon cannot submit quota request directly', priv.anon_can_submit === false);
check('authenticated cannot submit quota request directly', priv.user_can_submit === false);
check('service_role can submit (edge function only)', priv.server_can_submit === true);
check('anon cannot read quota table', priv.anon_can_read === false);
check('authenticated cannot read quota table', priv.user_can_read === false);
check('anon cannot call admin list', priv.anon_can_list === false);
check('authenticated can call admin list', priv.user_can_list === true);

// 8. 非超管看不到扩招列表（返回空，不报错）；非超管审核被拒绝。
await setRole('');
check(
  'admin list empty for non-admin',
  (await db.query(`select * from public.admin_list_recruit_quota_requests('all')`)).rows.length === 0,
);
await expectError('review forbidden for non-admin', `select * from public.admin_review_recruit_quota_request(${reqId}, 'approved', '')`, 'forbidden');
// NULL 角色（调用者无 profiles 行，my_role() 返回 NULL）同样被拦：
// 20261231150001 之前守卫判断为 NULL、直接绕过，会把待审请求真批掉。
await setRole('NULL');
await expectError('review forbidden for null role', `select * from public.admin_review_recruit_quota_request(${reqId}, 'approved', '')`, 'forbidden');
await setRole('');

// 9. 超管通过：董事长名额 1 → 3（加了请求的 2 人），quota_before/after 记下来。
await setRole('super_admin');
const approved = await one(`select * from public.admin_review_recruit_quota_request(${reqId}, 'approved', '同意扩招')`);
check('approve returns quota before/after', approved.quota_before === 1 && approved.quota_after === 3);
check('approve returns position title', approved.position_title === '董事长');
const chairAfter = await one(`select quota from public.recruit_positions where id = ${chair.id}`);
check('position quota increased to 3', chairAfter.quota === 3);
const reqAfter = await one(`select status, admin_note, reviewed_at, quota_before, quota_after from public.recruit_quota_requests where id = ${reqId}`);
check(
  'request approved with note and quota record',
  reqAfter.status === 'approved' && reqAfter.admin_note === '同意扩招' &&
  reqAfter.reviewed_at !== null && reqAfter.quota_before === 1 && reqAfter.quota_after === 3,
);

// 10. 已审核过的不能再审（不会重复加名额）。
await expectError('already reviewed rejected', `select * from public.admin_review_recruit_quota_request(${reqId}, 'rejected', '')`, 'already reviewed');
check(
  'quota not double-increased',
  (await one(`select quota from public.recruit_positions where id = ${chair.id}`)).quota === 3,
);

// 11. 驳回流程：名额不动，备注记下来；超管列表能看到已审的两条以上记录。
const rejected = await one(`select * from public.admin_review_recruit_quota_request(${reqIdOther}, 'rejected', '暂时不扩招')`);
check('reject returns null quota change', rejected.quota_before === null && rejected.quota_after === null);
const reqOtherAfter = await one(`select status, admin_note, quota_before from public.recruit_quota_requests where id = ${reqIdOther}`);
check('request rejected with note', reqOtherAfter.status === 'rejected' && reqOtherAfter.admin_note === '暂时不扩招' && reqOtherAfter.quota_before === null);
check(
  'no quota change for rejected request',
  (await one(`select quota from public.recruit_positions where id = ${chair.id}`)).quota === 3,
);
check(
  'admin list shows reviewed requests',
  (await db.query(`select * from public.admin_list_recruit_quota_requests('all')`)).rows.length >= 2,
);
const listed = await one(`select position_title, current_quota, requested_additional from public.admin_list_recruit_quota_requests('approved') limit 1`);
check('admin list carries position title and current quota', listed.position_title === '董事长' && listed.current_quota === 3 && listed.requested_additional === 2);

// 12. 每日上限：同一邮箱在 5 个不同满员职位各提一次，第 6 次被拒绝。
// 注意董事长在第 9 步已被扩招到 3 人、不再满员，所以用剩下的 4 个
// 任职人占满职位 + 再用两条 approved 申请造出 2 个满员职位。
const openPos2 = await one(
  `select id from public.recruit_positions where holder_names = '{}' and quota = 1 and id <> ${openPos.id} order by id limit 1`,
);
const openPos3 = await one(
  `select id from public.recruit_positions where holder_names = '{}' and quota = 1 and id <> ${openPos.id} and id <> ${openPos2.id} order by id limit 1`,
);
check('found two more non-full seed positions', openPos2 && openPos3 && Number(openPos3.id) > 0);
for (const p of [openPos2, openPos3]) {
  await db.query(
    `insert into public.recruit_applications(position_id, name, qq_email, status) values (${p.id}, '测试员', '777777@qq.com', 'approved')`,
  );
}
const fullIds = (await db.query(
  `select id from public.recruit_positions where holder_names <> '{}' and quota <= array_length(holder_names, 1) order by id`,
)).rows.map((r) => r.id);
fullIds.push(Number(openPos2.id), Number(openPos3.id));
check('enough full positions for daily cap test', fullIds.length >= 6);
for (let i = 0; i < 5; i += 1) {
  await db.query(`select public.submit_recruit_quota_request(${fullIds[i]}, 1, '', '555555@qq.com')`);
}
await expectError(
  'daily per-email cap rejected',
  `select public.submit_recruit_quota_request(${fullIds[5]}, 1, '', '555555@qq.com')`,
  '今日提交次数过多',
);

console.log(`OK ${passed} assertions`);
await db.close();
