import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const db = new PGlite();
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key);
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

const result = await db.query(`
  select
    has_function_privilege('anon', 'public.recruit_my_applications(text)', 'EXECUTE') as anon_can_read,
    has_function_privilege('authenticated', 'public.recruit_my_applications(text)', 'EXECUTE') as user_can_read,
    has_function_privilege('service_role', 'public.recruit_my_applications(text)', 'EXECUTE') as server_can_read,
    has_function_privilege('anon', 'public.submit_recruit_application(bigint,text,text,text,text,text)', 'EXECUTE') as anon_can_submit,
    has_function_privilege('authenticated', 'public.submit_recruit_application(bigint,text,text,text,text,text)', 'EXECUTE') as user_can_submit,
    has_function_privilege('service_role', 'public.submit_recruit_application(bigint,text,text,text,text,text)', 'EXECUTE') as server_can_submit,
    has_table_privilege('anon', 'public.recruit_progress_challenges', 'SELECT') as anon_can_read_challenges,
    has_table_privilege('authenticated', 'public.recruit_progress_challenges', 'SELECT') as user_can_read_challenges,
    has_table_privilege('service_role', 'public.recruit_progress_challenges', 'SELECT') as server_can_read_challenges,
    (select relrowsecurity from pg_class where oid = 'public.recruit_progress_challenges'::regclass) as challenge_rls
`);
const row = result.rows[0];
check('anon cannot query application progress RPC', row.anon_can_read === false);
check('authenticated cannot query application progress RPC', row.user_can_read === false);
check('service_role can query application progress RPC', row.server_can_read === true);
check('anon cannot bypass QQ avatar check via submit RPC', row.anon_can_submit === false);
check('authenticated cannot bypass QQ avatar check via submit RPC', row.user_can_submit === false);
check('service_role can submit after server-side checks', row.server_can_submit === true);
check('challenge table is not readable by anon', row.anon_can_read_challenges === false);
check('challenge table is not readable by authenticated users', row.user_can_read_challenges === false);
check('service_role can manage challenge rows', row.server_can_read_challenges === true);
check('challenge table has RLS enabled', row.challenge_rls === true);

// ---------- 开除员工（20261226130000_recruit_dismiss_employee） ----------
await db.exec(readFileSync(new URL('supabase/migrations/20261226130000_recruit_dismiss_employee.sql', root), 'utf8'));
console.log('PASS load supabase/migrations/20261226130000_recruit_dismiss_employee.sql');

const dismissPriv = await db.query(`
  select
    has_function_privilege('anon', 'public.admin_dismiss_employee(bigint,text,text)', 'EXECUTE') as anon_can,
    has_function_privilege('authenticated', 'public.admin_dismiss_employee(bigint,text,text)', 'EXECUTE') as user_can,
    has_function_privilege('service_role', 'public.admin_dismiss_employee(bigint,text,text)', 'EXECUTE') as server_can
`);
const dpriv = dismissPriv.rows[0];
check('anon cannot call dismiss RPC', dpriv.anon_can === false);
check('authenticated can call dismiss RPC (guard is inside)', dpriv.user_can === true);
// 与 admin_review_recruit_application 一致：管理类 RPC 只授 authenticated，不授 service_role。
check('service_role has no direct grant on dismiss RPC (same as review RPC)', dpriv.server_can === false);

// 测试数据：一个有已通过申请的员工 + 一个只在任职人名单里的员工。
const pos = await db.query(`
  insert into public.recruit_positions(title, quota, holder_names)
  values ('测试开除岗', 2, array['名单人']) returning id
`);
const posId = pos.rows[0].id;
await db.query(`
  insert into public.recruit_applications(position_id, name, qq_email, status)
  values (${posId}, '申请员工', '10000@qq.com', 'approved')
`);

async function dismissAs(role, positionId, name) {
  await db.exec(`set app.test_role = '${role}'`);
  return db.query(`select public.admin_dismiss_employee(${positionId}, '${name}') as result`);
}

// 超管开除已通过申请的员工：申请变 dismissed，名额释放，任职人名单不动。
const r1 = await dismissAs('super_admin', posId, '申请员工');
const out1 = r1.rows[0].result;
check('dismiss returns position and name', out1.position_id === posId && out1.name === '申请员工');
check('dismissed application is listed', Array.isArray(out1.dismissed_applications) && out1.dismissed_applications.length === 1);
check('applicant was not in holder_names', out1.removed_from_holders === false);
const after1 = await db.query(`select status from public.recruit_applications where position_id = ${posId} and name = '申请员工'`);
check('approved application becomes dismissed, not deleted', after1.rows[0].status === 'dismissed');
const count1 = await db.query(`select count(*)::int as n from public.recruit_applications where position_id = ${posId} and status = 'approved'`);
check('approved count drops to 0, slot freed', count1.rows[0].n === 0);

// 超管开除只在名单里的人：从 holder_names 移除，无申请可改。
const r2 = await dismissAs('super_admin', posId, '名单人');
const out2 = r2.rows[0].result;
check('holder-only dismiss removes from holder_names', out2.removed_from_holders === true);
check('holder-only dismiss has no applications', Array.isArray(out2.dismissed_applications) && out2.dismissed_applications.length === 0);
const after2 = await db.query(`select holder_names from public.recruit_positions where id = ${posId}`);
check('holder_names is empty after dismiss', after2.rows[0].holder_names.length === 0);

// 非超管调用被拦下。
let forbidden = false;
try {
  await dismissAs('member', posId, '申请员工');
} catch (error) {
  forbidden = String(error?.message ?? error).includes('forbidden');
}
check('member cannot dismiss (forbidden)', forbidden);

// 查无此人 / 查无此职位。
let notFound = false;
try {
  await dismissAs('super_admin', posId, '不存在的人');
} catch (error) {
  notFound = String(error?.message ?? error).includes('employee not found');
}
check('dismissing a non-employee fails', notFound);
let posNotFound = false;
try {
  await dismissAs('super_admin', 999999, '申请员工');
} catch (error) {
  posNotFound = String(error?.message ?? error).includes('position not found');
}
check('dismissing from a missing position fails', posNotFound);

console.log(`OK ${passed} assertions`);
await db.close();
