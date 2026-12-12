import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
// B-F3: mark_conversation_read(p_conversation_id, p_send_receipt) regression.
// Disposable in-memory database; no network or production credentials.
const root = new URL('../', import.meta.url);
const db = new PGlite();
const me = '11111111-1111-1111-1111-111111111111';
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select '${me}'::uuid $$;
create schema chat_private;
create function chat_private.is_conversation_member(bigint) returns boolean language sql as $$ select true $$;
create function public.is_member() returns boolean language sql as $$ select true $$;
create function public.site_feature_enabled(text) returns boolean language sql as $$ select true $$;
create table public.conversations(id bigint primary key, disappearing_mode text, disappearing_started_at timestamptz);
create table public.messages(id bigint primary key, conversation_id bigint, sender_id uuid, deleted_at timestamptz, expires_at timestamptz, created_at timestamptz);
create table public.conversation_members(conversation_id bigint, profile_id uuid, last_read_message_id bigint, last_receipt_message_id bigint, primary key (conversation_id, profile_id));
create table public.profile_notification_preferences(profile_id uuid primary key, preferences jsonb);
`);
for (const path of [
  'supabase/migrations/20261212191000_chat_read_receipt_send_param.sql',
]) {
  await db.exec(readFileSync(new URL(path, root), 'utf8'));
  console.log('PASS ' + path);
}
// The test file runs as service_role (repo convention): the disposable
// fixture tables are owned by the default PGlite user, so grant access here.
await db.exec(`grant all on all tables in schema public to service_role;
grant execute on function public.mark_conversation_read(bigint, boolean) to service_role;`);
for (const path of [
  'supabase/tests/read_receipt_send_param.sql',
]) {
  await db.exec(readFileSync(new URL(path, root), 'utf8'));
  console.log('PASS ' + path);
}
console.log('PostgreSQL: ' + (await db.query('select version()')).rows[0].version);
await db.close();
