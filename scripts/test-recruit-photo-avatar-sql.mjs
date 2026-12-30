import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

// 入职照片当头像：验证 20261231023000 迁移。
// 用法：node scripts/test-recruit-photo-avatar-sql.mjs
// 只跑 PGlite 内存库，不碰生产库。加载链与 test-recruit-security-sql.mjs
// 相同（5 个基础迁移），再加本迁移；auth.users / profiles 用桩表。

const root = new URL('../', import.meta.url);
const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key, email text);
  create table public.profiles(id uuid primary key, avatar_path text);
  create function auth.uid() returns uuid language sql as $$
    select '00000000-0000-0000-0000-000000000000'::uuid
  $$;
  create function public.my_role() returns text language sql as $$
    select coalesce(current_setting('app.test_role', true), '')
  $$;
  create table public.email_delivery_logs(
    id bigint generated always as identity primary key,
    category text,
    source text
  );
`);

for (const path of [
  'supabase/migrations/20261128140000_recruit_ruishi.sql',
  'supabase/migrations/20261128160000_recruit_qq_avatar_reason.sql',
  'supabase/migrations/20261128170000_recruit_polish_batch1.sql',
  'supabase/migrations/20261128200000_recruit_position_holders.sql',
  'supabase/migrations/20261129090000_secure_recruit_application_access.sql',
  'supabase/migrations/20261231023000_recruit_photo_avatar.sql',
]) {
  await db.exec(readFileSync(new URL(path, root), 'utf8'));
  console.log('PASS load ' + path);
}

let passed = 0;
function check(name, condition) {
  if (!condition) throw new Error('FAIL ' + name);
  passed += 1;
  console.log('PASS ' + name);
}

const PHOTO = 'recruit/11111111-2222-3333-4444-555555555555/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg';
const PHOTO2 = 'recruit/11111111-2222-3333-4444-555555555555/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg';

// 超管才能审：先以普通身份调应被拦。
await db.exec(`set app.test_role = 'member'`);
let threw = false;
try {
  await db.query(`select public.admin_review_recruit_application(1, 'approved', '')`);
} catch (e) { threw = /forbidden/.test(e.message); }
check('非超管审核被拦', threw);

// 建一个职位（名额 2）与两个站内账号：一个没头像、一个已有头像。
const pos = await db.query(
  `insert into public.recruit_positions(title, department, quota) values ('测试岗', '综合', 2) returning id`,
);
const positionId = pos.rows[0].id;
const posA = await db.query(
  `insert into public.recruit_positions(title, department, quota) values ('测试岗3', '综合', 1) returning id`,
);
const pos2id = posA.rows[0].id;
const userNoAvatar = '10000000-0000-0000-0000-000000000001';
const userHasAvatar = '10000000-0000-0000-0000-000000000002';
await db.exec(`
  insert into auth.users(id, email) values
    ('${userNoAvatar}', '111111@qq.com'),
    ('${userHasAvatar}', '222222@qq.com');
  insert into public.profiles(id, avatar_path) values
    ('${userNoAvatar}', null),
    ('${userHasAvatar}', 'someone-else/avatar.jpg');
`);

// 提交带照片：photo_path 落库；不带照片的默认为空。
const app1 = await db.query(
  `select public.submit_recruit_application($1, '小明', '111111@qq.com', '', '', '', $2) as id`,
  [positionId, PHOTO],
);
const app2 = await db.query(
  `select public.submit_recruit_application($1, '小红', '222222@qq.com', '', '', '') as id`,
  [positionId],
);
const app3 = await db.query(
  `select public.submit_recruit_application($1, '小刚', '999999@qq.com', '', '', '', $2) as id`,
  [pos2id, PHOTO2],
);
check('带照片提交返回 id', Number(app1.rows[0].id) > 0);
check('不带照片提交返回 id', Number(app2.rows[0].id) > 0);

// 非法照片路径被拒。
threw = false;
try {
  await db.query(
    `select public.submit_recruit_application($1, '坏人', '333333@qq.com', '', '', '', 'https://evil.example/x.jpg')`,
    [positionId],
  );
} catch (e) { threw = /bad photo path/.test(e.message); }
check('外链照片路径被拒', threw);

// 后台列表与本人进度都返回 photo_path（后台列表要求 super_admin）。
await db.exec(`set app.test_role = 'super_admin'`);
const listed2 = await db.query(
  `select photo_path from public.admin_list_recruit_applications(null, null, 100) where id = $1`,
  [app1.rows[0].id],
);
check('后台列表返回 photo_path', listed2.rows[0]?.photo_path === PHOTO);
const mine = await db.query(
  `select photo_path from public.recruit_my_applications('111111@qq.com') where id = $1`,
  [app1.rows[0].id],
);
check('本人进度返回 photo_path', mine.rows[0]?.photo_path === PHOTO);

// 审核通过：没头像的账号被设为照片；已有头像的不覆盖；没账号的不报错也不做。
await db.query(`select public.admin_review_recruit_application($1, 'approved', '')`, [app1.rows[0].id]);
await db.query(`select public.admin_review_recruit_application($1, 'approved', '')`, [app2.rows[0].id]);
await db.query(`select public.admin_review_recruit_application($1, 'approved', '')`, [app3.rows[0].id]);
const avatars = await db.query(`select id, avatar_path from public.profiles order by id`);
check(
  '没头像的账号通过后头像为入职照片',
  avatars.rows.find(r => r.id === userNoAvatar)?.avatar_path === PHOTO,
);
check(
  '已有头像的账号不被覆盖',
  avatars.rows.find(r => r.id === userHasAvatar)?.avatar_path === 'someone-else/avatar.jpg',
);

// sync 助手不对客户端授权：直接调报权限不足。
const privs = await db.query(`
  select
    has_function_privilege('authenticated', 'public.sync_recruit_photo_avatar(bigint)', 'EXECUTE') as user_can,
    has_function_privilege('anon', 'public.sync_recruit_photo_avatar(bigint)', 'EXECUTE') as anon_can,
    has_function_privilege('service_role', 'public.submit_recruit_application(bigint,text,text,text,text,text,text)', 'EXECUTE') as server_can_submit,
    has_function_privilege('anon', 'public.submit_recruit_application(bigint,text,text,text,text,text,text)', 'EXECUTE') as anon_can_submit
`);
check('sync 助手不对 authenticated 开放', privs.rows[0].user_can === false);
check('sync 助手不对 anon 开放', privs.rows[0].anon_can === false);
check('提交仍仅 service_role 可调', privs.rows[0].server_can_submit === true && privs.rows[0].anon_can_submit === false);

// 批量审核同样同步头像：再建一个没头像账号的申请，走批量通过。
const userBatch = '10000000-0000-0000-0000-000000000003';
await db.exec(`
  insert into auth.users(id, email) values ('${userBatch}', '444444@qq.com');
  insert into public.profiles(id, avatar_path) values ('${userBatch}', '');
`);
const pos2 = await db.query(
  `insert into public.recruit_positions(title, department, quota) values ('测试岗2', '综合', 1) returning id`,
);
const app4 = await db.query(
  `select public.submit_recruit_application($1, '小批', '444444@qq.com', '', '', '', $2) as id`,
  [pos2.rows[0].id, PHOTO],
);
const batch = await db.query(
  `select public.admin_review_recruit_applications_batch(array[$1]::bigint[], 'approved', '') as r`,
  [app4.rows[0].id],
);
check('批量审核处理 1 条', batch.rows[0].r.processed === 1);
const batchAvatar = await db.query(`select avatar_path from public.profiles where id = '${userBatch}'`);
check('批量通过后头像同步', batchAvatar.rows[0]?.avatar_path === PHOTO);

// 名额口径不动：已通过数 + holder_names 仍是满员判断（第 2 个职位名额 1 已满）。
threw = false;
try {
  await db.query(
    `select public.submit_recruit_application($1, '满员', '555555@qq.com', '', '', '')`,
    [pos2.rows[0].id],
  );
} catch (e) { threw = /position full/.test(e.message); }
check('名额满了仍拒绝', threw);

console.log(`\n全部通过：${passed} 项`);
