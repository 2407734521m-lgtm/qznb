import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

// 工单 #55 第 7 批（464~472）Storage 文件管理后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、storage.buckets/objects、13 个引用列所在的表、
// messages/board_messages、admin_audit_logs，以及 my_role 与
// log_admin_action_id（与生产同签名同语义；my_role 取自生产 pg_get_functiondef
// 的二级 PIN 门版本，log_admin_action_id 取自 20261205140000）。
// 全部数据都是编造的 UUID/文件名，不含任何真实用户数据。
const root = new URL('../', import.meta.url);
const db = new PGlite();

const superAdminId = '11111111-1111-4111-8111-111111111111';
const memberId = '22222222-2222-4222-8222-222222222222';
const superSession = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const memberSession = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema private;
  create schema storage;

  create table auth.users(id uuid primary key);
  create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  insert into auth.users values ('${superAdminId}'), ('${memberId}');
  insert into auth.sessions values
    ('${superSession}', '${superAdminId}'),
    ('${memberSession}', '${memberId}');

  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;

  create table private.admin_secondary_verified_sessions(
    user_id uuid not null, session_id uuid not null, expires_at timestamptz not null
  );

  create table storage.buckets(id text primary key, name text not null);
  insert into storage.buckets values
    ('avatars', 'avatars'), ('chat-media', 'chat-media'),
    ('db-backups', 'db-backups'), ('media', 'media'),
    ('site-assets', 'site-assets'), ('song-audio', 'song-audio'),
    ('videos', 'videos'), ('x-media', 'x-media');

  create table storage.objects(
    id uuid primary key default gen_random_uuid(),
    bucket_id text not null, name text not null,
    owner uuid, created_at timestamptz not null default now(),
    metadata jsonb not null default '{}'::jsonb
  );

  create table public.profiles(
    id uuid primary key, role text not null,
    avatar_path text, intro_video_path text
  );
  insert into public.profiles values
    ('${superAdminId}', 'super_admin', null, null),
    ('${memberId}', 'member',
     '22222222-2222-4222-8222-222222222222/300.jpg', null);

  create table public.album_photos(id bigint primary key, photo_url text);
  create table public.albums(id bigint primary key, cover_url text);
  create table public.posts(id bigint primary key, image_url text);
  create table public.timelines(id bigint primary key, media_url text);
  create table public.conversations(id bigint primary key, group_avatar_path text);
  create table public.conversation_members(
    conversation_id bigint not null, profile_id uuid not null,
    chat_background text, primary key (conversation_id, profile_id));
  create table public.admin_broadcasts(id bigint primary key, image_url text);
  create table public.app_announcements(id bigint primary key, image_url text);
  create table public.love_wall_media(id uuid primary key, path text);
  create table public.song_audio_uploads(path text, profile_id uuid, created_at timestamptz);
  create table public.song_posts(id uuid primary key, audio_path text);
  create table public.messages(id bigint primary key, body text);
  create table public.board_messages(id bigint primary key, content text);
  create table public.admin_audit_logs(
    id bigint generated always as identity primary key,
    actor uuid, action text, target uuid,
    detail jsonb, created_at timestamptz not null default now());

  -- my_role：生产二级 PIN 门版本（verbatim，见生产 pg_get_functiondef）。
  create or replace function public.my_role()
  returns text language sql stable security definer set search_path to '' as $function$
    select case
      when p.role in ('admin', 'super_admin')
        and not exists (
          select 1
          from private.admin_secondary_verified_sessions v
          join auth.sessions live
            on live.id = v.session_id
           and live.user_id = v.user_id
          where v.user_id = auth.uid()
            and v.session_id::text = coalesce(auth.jwt() ->> 'session_id', '')
            and v.expires_at > now()
        )
        then 'member'
      else p.role
    end
    from public.profiles p
    where p.id = auth.uid();
  $function$;
  revoke all on function public.my_role() from public, anon;
  grant execute on function public.my_role() to authenticated, service_role;

  -- log_admin_action_id：与生产（20261205140000）同签名同语义的最小实现。
  create or replace function public.log_admin_action_id(p_action text, p_detail text default null)
  returns bigint language plpgsql security definer set search_path to '' as $function$
  declare v_id bigint;
  begin
    if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
      raise exception 'not authorized' using errcode = '42501';
    end if;
    insert into public.admin_audit_logs (actor, action, detail)
    values (auth.uid(), p_action, coalesce(p_detail::jsonb, '{}'::jsonb))
    returning id into v_id;
    return v_id;
  end;
  $function$;
  revoke all on function public.log_admin_action_id(text, text) from public, anon;
  grant execute on function public.log_admin_action_id(text, text) to authenticated, service_role;

  grant usage on schema auth to authenticated, service_role;
  grant usage on schema private, storage to authenticated;
  grant execute on function auth.jwt(), auth.uid() to authenticated, service_role;
  grant select on public.profiles to authenticated, service_role;
  grant select, insert, update, delete on all tables in schema public to authenticated;
  grant select, insert, update, delete on all tables in schema storage to authenticated;
  grant select, insert, update, delete on all tables in schema private to authenticated;
`);

const migration = 'supabase/migrations/20261220090000_storage_files.sql';
await db.exec(readFileSync(new URL(migration, root), 'utf8'));
console.log(`PASS ${migration}`);

async function claimsFor(sub, sessionId) {
  const claims = sub
    ? { sub, role: 'authenticated', session_id: sessionId, aal: 'aal1' }
    : { role: 'anon' };
  await db.query('select set_config($1, $2, false)', [
    'request.jwt.claims',
    JSON.stringify(claims),
  ]);
}

async function call(sql, params = []) {
  const result = await db.query(sql, params);
  return result.rows[0];
}

async function expectCode(sql, params, code, label) {
  try {
    await db.query(sql, params);
  } catch (error) {
    assert.equal(error.code, code, `${label}: expected ${code}, got ${error.code} (${error.message})`);
    return;
  }
  assert.fail(`${label}: expected error ${code}, call succeeded`);
}

// ---- Fixture 对象：media 8 个 + x-media 1 个 + 其余桶各 1 个 -----------------
// media/100.jpg：被 posts.image_url 以完整 API 地址引用；与 101/102 同 eTag。
// media/300.jpg：被 profiles.avatar_path 以相对路径引用；300_480.jpg 是派生。
// media/200/201.jpg：无 eTag、同大小同后缀（疑似重复）。
// orphan.jpg：无 owner、首段不是 UUID、无引用。
// x-media/2129_v.mp4：只在 messages.body 文本里出现。
await db.exec(`
  insert into storage.objects (bucket_id, name, owner, created_at, metadata) values
    ('media', '11111111-1111-4111-8111-111111111111/100.jpg', '11111111-1111-4111-8111-111111111111', '2026-12-01 00:00:00+00', '{"size":"1000","mimetype":"image/jpeg","eTag":"\\"aaa\\""}'),
    ('media', '11111111-1111-4111-8111-111111111111/101.jpg', '11111111-1111-4111-8111-111111111111', '2026-12-02 00:00:00+00', '{"size":"1000","mimetype":"image/jpeg","eTag":"\\"aaa\\""}'),
    ('media', '11111111-1111-4111-8111-111111111111/102.jpg', '11111111-1111-4111-8111-111111111111', '2026-12-03 00:00:00+00', '{"size":"1000","mimetype":"image/jpeg","eTag":"\\"aaa\\""}'),
    ('media', '11111111-1111-4111-8111-111111111111/200.jpg', '11111111-1111-4111-8111-111111111111', '2026-12-04 00:00:00+00', '{"size":"500","mimetype":"image/jpeg"}'),
    ('media', '11111111-1111-4111-8111-111111111111/201.jpg', '11111111-1111-4111-8111-111111111111', '2026-12-05 00:00:00+00', '{"size":"500","mimetype":"image/jpeg"}'),
    ('media', '22222222-2222-4222-8222-222222222222/300.jpg', '22222222-2222-4222-8222-222222222222', '2026-12-06 00:00:00+00', '{"size":"2000","mimetype":"image/jpeg","eTag":"\\"bbb\\""}'),
    ('media', '22222222-2222-4222-8222-222222222222/300_480.jpg', '22222222-2222-4222-8222-222222222222', '2026-12-06 00:01:00+00', '{"size":"400","mimetype":"image/jpeg","eTag":"\\"ccc\\""}'),
    ('media', 'orphan.jpg', null, '2026-12-07 00:00:00+00', '{"size":"700","mimetype":"image/png","eTag":"\\"ddd\\""}'),
    ('x-media', '2129_v.mp4', null, '2026-12-07 00:00:00+00', '{"size":"9000","mimetype":"video/mp4","eTag":"\\"eee\\""}'),
    ('avatars', '33333333-3333-4333-8333-333333333333/a.png', null, '2026-12-07 00:00:00+00', '{"size":"100","mimetype":"image/png"}'),
    ('chat-media', 'c1.jpg', null, '2026-12-07 00:00:00+00', '{"size":"10","mimetype":"image/jpeg"}'),
    ('db-backups', 'b1.sql', null, '2026-12-07 00:00:00+00', '{"size":"20","mimetype":"application/sql"}'),
    ('site-assets', 's1.png', null, '2026-12-07 00:00:00+00', '{"size":"30","mimetype":"image/png"}'),
    ('song-audio', 'a1.mp3', null, '2026-12-07 00:00:00+00', '{"size":"40","mimetype":"audio/mpeg"}');
  insert into public.posts values
    (1, 'https://api.qianzhi.pw/storage/v1/object/public/media/11111111-1111-4111-8111-111111111111/100.jpg'),
    (2, 'https://api.qianzhi.pw/storage/v1/object/public/media/11111111-1111-4111-8111-111111111111/102.jpg');
  insert into public.messages values
    (1, '看这个视频 https://api.qianzhi.pw/storage/v1/object/public/x-media/2129_v.mp4 很棒'),
    (2, '旧图 11111111-1111-4111-8111-111111111111/102.jpg 还在吗');
  set role authenticated;
`);

// ---- 门禁：匿名 / 成员 / 未完成二级 PIN 的超管一律 42501 --------------------
await claimsFor(undefined, undefined);
await expectCode('select public.get_storage_usage()', [], '42501', 'anonymous usage');
await claimsFor(memberId, memberSession);
await expectCode('select public.get_storage_usage()', [], '42501', 'member usage');
await claimsFor(superAdminId, superSession);
await expectCode('select public.get_storage_usage()', [], '42501', 'super_admin without PIN verification');
console.log('PASS non super_admin callers and unverified super_admin session are rejected (42501)');

// ---- 二级 PIN 验证后，超管会话放行 ------------------------------------------
await db.exec(`
  insert into private.admin_secondary_verified_sessions
  values ('${superAdminId}', '${superSession}', now() + interval '1 hour')`);
await claimsFor(superAdminId, superSession);
let row = await call('select public.my_role() as role');
assert.equal(row.role, 'super_admin', 'verified PIN session gets super_admin');
console.log('PASS verified PIN session unlocks super_admin role');

// ---- 470 get_storage_usage ---------------------------------------------------
row = await call('select public.get_storage_usage() as v');
assert.equal(row.v.total_files, 14, 'usage total files');
assert.equal(row.v.total_bytes, 1000 + 1000 + 1000 + 500 + 500 + 2000 + 400 + 700 + 9000 + 100 + 10 + 20 + 30 + 40, 'usage total bytes');
assert.equal(row.v.buckets.length, 8, 'usage covers all 8 buckets');
assert.deepEqual(
  row.v.buckets.find((b) => b.bucket === 'videos'),
  { bucket: 'videos', file_count: 0, total_bytes: 0 },
  'empty bucket still returns a row',
);
assert.equal(row.v.buckets.find((b) => b.bucket === 'media').file_count, 8, 'media count');
console.log('PASS 470 get_storage_usage');

// ---- 464 list_storage_files --------------------------------------------------
row = await call("select public.list_storage_files('media') as v");
assert.equal(row.v.total, 8, 'list total');
assert.equal(row.v.rows.length, 8, 'list rows default limit');
assert.equal(row.v.rows[0].path, 'orphan.jpg', 'list ordered by created_at desc');
assert.equal(row.v.rows[0].name, 'orphan.jpg', 'basename');
assert.equal(row.v.rows[0].size, 700, 'size from metadata');
assert.equal(row.v.rows[0].mimetype, 'image/png', 'mimetype from metadata');
assert.equal(row.v.rows[0].owner, null, 'owner null stays null');
assert.equal(row.v.rows[0].uploader, null, 'uploader null when owner empty and first segment is not a UUID');
const first = row.v.rows.find((r) => r.path.endsWith('/100.jpg'));
assert.equal(first.uploader, '11111111-1111-4111-8111-111111111111', 'uploader falls back to UUID first segment');
row = await call("select public.list_storage_files('media', '11111111-1111-4111-8111-111111111111/1', 2, 0) as v");
assert.equal(row.v.total, 3, 'prefix filter total');
assert.equal(row.v.rows.length, 2, 'limit respected');
row = await call("select public.list_storage_files('media', null, 2, 2) as v");
assert.equal(row.v.rows.length, 2, 'offset respected');
await expectCode("select public.list_storage_files('nope')", [], '22023', 'unknown bucket');
console.log('PASS 464 list_storage_files');

// ---- 465 check_file_references -----------------------------------------------
row = await call(
  "select public.check_file_references('media', 'https://api.qianzhi.pw/storage/v1/object/public/media/11111111-1111-4111-8111-111111111111/100.jpg') as v",
);
assert.equal(row.v.referenced, true, 'full API URL normalizes and matches');
assert.equal(row.v.path, '11111111-1111-4111-8111-111111111111/100.jpg', 'normalized path returned');
assert.deepEqual(
  row.v.references.map((r) => [r.table, r.column, r.row_id]),
  [['posts', 'image_url', '1']],
  'posts reference found',
);
row = await call(
  "select public.check_file_references('media', '22222222-2222-4222-8222-222222222222/300.jpg') as v",
);
assert.deepEqual(
  row.v.references.map((r) => [r.table, r.column, r.row_id]),
  [['profiles', 'avatar_path', memberId]],
  'relative path reference found',
);
row = await call("select public.check_file_references('x-media', '2129_v.mp4') as v");
assert.equal(row.v.referenced, true, 'messages.body substring match');
assert.equal(row.v.references[0].table, 'messages', 'body reference table');
row = await call("select public.check_file_references('media', 'orphan.jpg') as v");
assert.equal(row.v.referenced, false, 'orphan has no references');
assert.deepEqual(row.v.references, [], 'orphan references empty');
await expectCode(
  "select public.check_file_references('media', 'https://qianzhi.pw/x-avatar.png')",
  [], '22023', 'external URL is not a storage reference',
);
console.log('PASS 465 check_file_references');

// ---- 466 find_duplicate_files -------------------------------------------------
row = await call("select public.find_duplicate_files('media') as v");
assert.equal(row.v.group_count, 3, 'three groups in media');
const etagGroup = row.v.groups.find((g) => g.kind === 'duplicate' && g.etag === 'aaa');
assert.equal(etagGroup.file_count, 3, 'same eTag groups three files');
assert.deepEqual(
  etagGroup.files.map((f) => f.path.split('/').pop()),
  ['100.jpg', '101.jpg', '102.jpg'],
  'eTag group members',
);
assert.equal(etagGroup.files[0].referenced, true, 'referenced flag on 100.jpg');
assert.equal(etagGroup.files[1].referenced, false, 'referenced flag on 101.jpg');
const derivedGroup = row.v.groups.find((g) => g.kind === 'duplicate' && g.etag === 'bbb');
assert.equal(derivedGroup.file_count, 2, 'derived _480 joins its base file group');
assert.equal(
  derivedGroup.files.find((f) => f.path.endsWith('_480.jpg')).is_derived,
  true,
  'derived flag set',
);
const suspectGroup = row.v.groups.find((g) => g.kind === 'suspected');
assert.equal(suspectGroup.file_count, 2, 'no-eTag same size+ext is suspected');
assert.equal(suspectGroup.etag, null, 'suspected group has no eTag');
row = await call('select public.find_duplicate_files() as v');
assert.equal(row.v.group_count, 3, 'all buckets: same three groups');
console.log('PASS 466 find_duplicate_files');

// ---- 467 list_orphan_files ----------------------------------------------------
row = await call("select public.list_orphan_files('media') as v");
assert.equal(row.v.total, 5, 'orphan total in media (102.jpg is still referenced by posts row 2 at this point)');
assert.deepEqual(
  row.v.rows.map((r) => r.path.split('/').pop()).sort(),
  ['101.jpg', '200.jpg', '201.jpg', '300_480.jpg', 'orphan.jpg'],
  'orphan members',
);
console.log('PASS 467 list_orphan_files');

// ---- 469 reassign_file_reference（先改引用，再删孤儿）-------------------------
row = await call(
  "select public.reassign_file_reference('media', '11111111-1111-4111-8111-111111111111/102.jpg', '11111111-1111-4111-8111-111111111111/100.jpg') as v",
);
assert.deepEqual(
  row.v.updated.map((u) => [u.table, u.column, u.row_id]).sort(),
  [['messages', 'body', '2'], ['posts', 'image_url', '2']],
  'exact column and text-body references both reassigned',
);
assert.equal(typeof row.v.audit_id, 'number', 'reassign writes an audit row');
row = await call('select image_url from public.posts where id = 2');
assert.equal(row.image_url, '11111111-1111-4111-8111-111111111111/100.jpg', 'stored value normalized to bucket-relative path');
row = await call('select body from public.messages where id = 2');
assert.equal(row.body, '旧图 11111111-1111-4111-8111-111111111111/100.jpg 还在吗', 'body substring replaced');
row = await call("select action, detail from public.admin_audit_logs where action = 'reassign_file_reference'");
assert.equal(row.detail.old_path, '11111111-1111-4111-8111-111111111111/102.jpg', 'audit detail keeps old path');
await expectCode(
  "select public.reassign_file_reference('media', '11111111-1111-4111-8111-111111111111/100.jpg', '11111111-1111-4111-8111-111111111111/100.jpg')",
  [], '22023', 'same old/new path',
);
await expectCode(
  "select public.reassign_file_reference('media', '11111111-1111-4111-8111-111111111111/100.jpg', 'missing.jpg')",
  [], '22023', 'new path must exist in bucket',
);
console.log('PASS 469 reassign_file_reference');

// ---- 468 delete_storage_files --------------------------------------------------
row = await call(
  `select public.delete_storage_files('media', array[
    '11111111-1111-4111-8111-111111111111/101.jpg',
    '11111111-1111-4111-8111-111111111111/100.jpg',
    '11111111-1111-4111-8111-111111111111/102.jpg',
    'nope.jpg',
    'https://qianzhi.pw/x.png'
  ]) as v`,
);
assert.deepEqual(row.v.deleted, [
  '11111111-1111-4111-8111-111111111111/101.jpg',
  '11111111-1111-4111-8111-111111111111/102.jpg',
], 'only orphans deleted');
assert.deepEqual(
  row.v.rejected.map((r) => [r.path, r.reason]),
  [
    ['11111111-1111-4111-8111-111111111111/100.jpg', 'referenced'],
    ['nope.jpg', 'not_found'],
    ['https://qianzhi.pw/x.png', 'not_a_storage_path_for_bucket'],
  ],
  'each rejection carries its own reason, nothing silently skipped',
);
assert.deepEqual(
  [...row.v.rejected[0].referenced_by].sort(),
  ['messages.body', 'posts.image_url'],
  'referenced rejection names the referencing columns (posts row 1, plus messages row 2 rewritten by the 469 step above)',
);
assert.equal(typeof row.v.audit_id, 'number', 'delete writes an audit row');
row = await call("select count(*) as c from storage.objects where bucket_id = 'media' and name like '%/101.jpg'");
assert.equal(Number(row.c), 0, 'deleted object row is gone');
row = await call("select action, detail from public.admin_audit_logs where action = 'delete_storage_files'");
assert.equal(row.detail.bucket, 'media', 'audit detail keeps bucket');
assert.deepEqual(
  row.detail.deleted,
  ['11111111-1111-4111-8111-111111111111/101.jpg', '11111111-1111-4111-8111-111111111111/102.jpg'],
  'audit detail keeps the full deleted list',
);
assert.equal(row.detail.rejected.length, 3, 'audit detail keeps the full rejected list');
await expectCode("select public.delete_storage_files('media', array[]::text[])", [], '22023', 'empty paths');
console.log('PASS 468 delete_storage_files');

// ---- 内部工具函数不对 authenticated 开放 --------------------------------------
row = await call(`
  select count(*) as c from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname like 'internal_storage%'
    and has_function_privilege('authenticated', oid, 'execute')
`);
assert.equal(Number(row.c), 0, 'internal helpers are not executable by authenticated');
console.log('PASS internal helpers are not granted to authenticated');

await db.close();
console.log('ALL PASS test-storage-files-sql');
