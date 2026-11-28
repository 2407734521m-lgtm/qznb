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

console.log(`OK ${passed} assertions`);
await db.close();
