import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

// 工单 #55 第 10 批（491~500）班级群聊后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、admin_private 群禁言源表、profiles、profile_privacy、
// profile_notification_preferences、site_settings、friendships、user_blocks、
// conversation_hides、conversations、conversation_members、messages、
// message_reactions、notifications、admin_audit_logs，以及 is_member、
// site_feature_enabled、my_role、member_moderation_allows、
// chat_private.is_conversation_member（生产旧版——迁移负责把它改成群分支，
// 本测试同时覆盖这次改写）。全部数据都是编造的 UUID/名字，不含任何真实用户数据。
//
// 关键口径（均已用生产 pg_get_functiondef / pg_policies 实查）：
//   * 群聊已存在于 conversations（type='group'）+ conversation_members，
//     本批不另建 chat_rooms / chat_room_members 平行表。
//   * 用户名不唯一：dave 与 erin 共用用户名 'same-name'，@ 该名须两人
//     都收到提醒。
//   * carol 与任何人不是好友：公开群成员身份即准入，改写后她能读能发。
const root = new URL('../', import.meta.url);
const db = new PGlite({ extensions: { pgcrypto } });

const superAdminId = '11111111-1111-4111-8111-111111111111';
const adminId = '33333333-3333-4333-8333-333333333333';
const ownerId = '22222222-2222-4222-8222-222222222222';
const aliceId = '44444444-4444-4444-8444-444444444444';
const bobId = '55555555-5555-4555-8555-555555555555';
const carolId = '66666666-6666-4666-8666-666666666666';
const daveId = '77777777-7777-4777-8777-777777777777';
const erinId = '88888888-8888-4888-8888-888888888888';
const superSession = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const adminSession = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ownerSession = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const aliceSession = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const bobSession = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const carolSession = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const daveSession = '11111111-2222-4333-8444-555555555555';
const erinSession = '22222222-3333-4444-8555-666666666666';
// 超管未验 PIN 时用的会话（不在已验证表里）。
const unverifiedSession = '99999999-9999-4999-8999-999999999999';

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema private;
  create schema chat_private;
  create schema admin_private;
  create schema if not exists extensions;

  create table auth.users(id uuid primary key);
  create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  insert into auth.users values
    ('${superAdminId}'), ('${adminId}'), ('${ownerId}'), ('${aliceId}'),
    ('${bobId}'), ('${carolId}'), ('${daveId}'), ('${erinId}');
  insert into auth.sessions values
    ('${superSession}', '${superAdminId}'),
    ('${adminSession}', '${adminId}'),
    ('${ownerSession}', '${ownerId}'),
    ('${aliceSession}', '${aliceId}'),
    ('${bobSession}', '${bobId}'),
    ('${carolSession}', '${carolId}'),
    ('${daveSession}', '${daveId}'),
    ('${erinSession}', '${erinId}'),
    ('${unverifiedSession}', '${superAdminId}');

  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;

  create table private.admin_secondary_verified_sessions(
    user_id uuid not null, session_id uuid not null, expires_at timestamptz not null
  );

  create table public.profiles(
    id uuid primary key, username text not null, display_name text,
    avatar_path text, role text not null, joined boolean not null default true
  );
  insert into public.profiles (id, username, display_name, role, joined) values
    ('${superAdminId}', 'super-test', 'Super', 'super_admin', true),
    ('${adminId}', 'admin-test', 'Admin', 'admin', true),
    ('${ownerId}', 'owner-test', 'Owner', 'member', true),
    ('${aliceId}', 'alice-test', 'Alice', 'member', true),
    ('${bobId}', 'bob-test', 'Bob', 'member', true),
    ('${carolId}', 'carol-test', 'Carol', 'member', true),
    ('${daveId}', 'same-name', 'Dave', 'member', true),
    ('${erinId}', 'same-name', 'Erin', 'member', true);

  create table public.profile_privacy(
    profile_id uuid primary key, show_name boolean not null default true,
    show_avatar boolean not null default true
  );
  insert into public.profile_privacy (profile_id) values
    ('${superAdminId}'), ('${adminId}'), ('${ownerId}'), ('${aliceId}'),
    ('${bobId}'), ('${carolId}'), ('${daveId}'), ('${erinId}');

  create table public.profile_notification_preferences(
    profile_id uuid primary key, preferences jsonb not null default '{}'::jsonb
  );

  create table public.site_settings(key text primary key, value text);

  create table public.friendships(
    requester uuid not null, addressee uuid not null, status text not null,
    primary key (requester, addressee)
  );
  -- owner 与 alice / bob 互为好友；carol、dave、erin 与任何人不是好友。
  insert into public.friendships values
    ('${ownerId}', '${aliceId}', 'accepted'),
    ('${ownerId}', '${bobId}', 'accepted');

  create table public.user_blocks(blocker_id uuid not null, blocked_id uuid not null,
    primary key (blocker_id, blocked_id));

  create table public.conversation_hides(profile_id uuid not null, conversation_id bigint not null,
    primary key (profile_id, conversation_id));

  create table public.conversations(
    id bigint generated always as identity primary key,
    created_at timestamptz not null default now(),
    conversation_type text not null default 'direct',
    group_name text, group_avatar_path text,
    created_by uuid, updated_at timestamptz not null default now(),
    disappearing_mode text not null default 'off',
    disappearing_seconds integer, disappearing_started_at timestamptz
  );

  create table public.conversation_members(
    conversation_id bigint not null,
    profile_id uuid not null,
    last_read_message_id bigint, last_receipt_message_id bigint,
    chat_background text, member_role text not null default 'member',
    joined_at timestamptz not null default now(),
    pinned_at timestamptz, muted boolean not null default false,
    primary key (conversation_id, profile_id)
  );

  create table public.messages(
    id bigint generated always as identity primary key,
    conversation_id bigint not null, sender_id uuid not null,
    body text not null, created_at timestamptz not null default now(),
    reply_to_id bigint, edited_at timestamptz, deleted_at timestamptz,
    expires_at timestamptz,
    forwarded_from_message_id bigint, forwarded_from_sender_id uuid,
    forwarded_from_name text
  );

  create table public.message_reactions(message_id bigint not null, profile_id uuid not null,
    primary key (message_id, profile_id));

  create table public.notifications(
    id bigint generated always as identity primary key,
    profile_id uuid not null, type text not null default 'comment',
    title text not null, body text, link text,
    is_read boolean not null default false,
    created_at timestamptz not null default now()
  );

  create table public.admin_audit_logs(
    id bigint generated always as identity primary key,
    actor uuid, action text, target uuid,
    detail jsonb, created_at timestamptz not null default now());

  create table admin_private.member_moderation_actions(
    id uuid primary key default gen_random_uuid(),
    target_user_id uuid not null, actor_id uuid, action_type text not null,
    reason text, expires_at timestamptz, revoked_at timestamptz,
    created_at timestamptz not null default now()
  );

  -- is_member：生产版 verbatim。
  create or replace function public.is_member()
  returns boolean language sql stable security definer set search_path to 'public' as $function$
    select coalesce((select joined from profiles where id = auth.uid()), false)
  $function$;

  -- site_feature_enabled：生产版 verbatim。
  create or replace function public.site_feature_enabled(p_feature text)
  returns boolean language sql stable set search_path to '' as $function$
    select case
      when p_feature is null or not (p_feature = any (array[
        'posts', 'comments', 'albums', 'album_photos', 'chat',
        'greetings', 'love_wall', 'songs', 'board_posts',
        'likes', 'media_uploads', 'video_uploads'
      ]::text[])) then false
      else coalesce(
        (select s.value = 'true'
         from public.site_settings as s
         where s.key = ('feature_' || p_feature)
         limit 1),
        true
      )
    end;
  $function$;

  -- my_role：生产二级 PIN 门版本 verbatim。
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

  -- member_moderation_allows：生产版 verbatim。
  create or replace function public.member_moderation_allows(p_scope text)
  returns boolean language sql stable security definer set search_path to '' as $function$
    select case
      when p_scope is null or p_scope not in ('community', 'chat', 'friendship') or auth.uid() is null then false
      else not exists (
        select 1
        from admin_private.member_moderation_actions a
        where a.target_user_id = auth.uid()
          and a.revoked_at is null
          and (a.expires_at is null or a.expires_at > now())
          and (
            a.action_type = 'interaction_suspend'
            or (p_scope = 'community' and a.action_type = 'community_mute')
            or (p_scope = 'chat' and a.action_type = 'chat_mute')
          )
      )
    end;
  $function$;

  -- chat_private.is_conversation_member：生产旧版 verbatim（好友 + 拉黑门）。
  -- 本批迁移负责把它改成群分支；测试覆盖改写前后的行为差。
  create or replace function chat_private.is_conversation_member(cid bigint)
  returns boolean language sql stable security definer set search_path to '' as $function$
    select auth.uid() is not null
      and public.is_member()
      and exists (
        select 1
        from public.conversation_members mine
        where mine.conversation_id = cid
          and mine.profile_id = auth.uid()
      )
      and exists (
        select 1
        from public.conversation_members peer
        join public.friendships f
          on f.status = 'accepted'
         and (
           (f.requester = auth.uid() and f.addressee = peer.profile_id)
           or (f.requester = peer.profile_id and f.addressee = auth.uid())
         )
        where peer.conversation_id = cid
          and peer.profile_id <> auth.uid()
      )
      and not exists (
        select 1
        from public.conversation_members peer
        join public.user_blocks b
          on (b.blocker_id = auth.uid() and b.blocked_id = peer.profile_id)
          or (b.blocker_id = peer.profile_id and b.blocked_id = auth.uid())
        where peer.conversation_id = cid
          and peer.profile_id <> auth.uid()
      );
  $function$;

  -- 基础 RLS 口径：生产版 verbatim（m_sel / m_ins / md_messages_insert_guard /
  -- c_sel / cm_sel）。本批迁移在其上加 md_room_send_guard。
  alter table public.messages enable row level security;
  alter table public.conversations enable row level security;
  alter table public.conversation_members enable row level security;
  alter table public.notifications enable row level security;

  create policy m_sel on public.messages for select to authenticated
    using (chat_private.is_conversation_member(conversation_id));
  create policy m_ins on public.messages for insert to authenticated
    with check ((sender_id = (select auth.uid()))
      and chat_private.is_conversation_member(conversation_id)
      and site_feature_enabled('chat')
      and ((reply_to_id is null) or (exists (
        select 1 from messages parent
        where parent.id = messages.reply_to_id
          and parent.conversation_id = messages.conversation_id))));
  create policy md_messages_insert_guard on public.messages as restrictive for insert to authenticated
    with check (member_moderation_allows('chat'));
  create policy c_sel on public.conversations for select to authenticated
    using (chat_private.is_conversation_member(id));
  create policy cm_sel on public.conversation_members for select to authenticated
    using (chat_private.is_conversation_member(conversation_id));
  create policy nt_sel on public.notifications for select to authenticated
    using (auth.uid() = profile_id);

  revoke all on function public.is_member() from public, anon;
  revoke all on function public.my_role() from public, anon;
  revoke all on function public.member_moderation_allows(text) from public, anon;
  revoke all on function chat_private.is_conversation_member(bigint) from public, anon;
  grant execute on function public.is_member() to authenticated, service_role;
  grant execute on function public.my_role() to authenticated, service_role;
  grant execute on function public.member_moderation_allows(text) to authenticated, service_role;
  grant execute on function chat_private.is_conversation_member(bigint) to authenticated;
  grant usage on schema auth to authenticated, service_role;
  grant usage on schema private to authenticated;
  grant execute on function auth.jwt(), auth.uid() to authenticated, service_role;
  grant select, insert, update, delete on public.profiles to authenticated;
  grant select, insert, update, delete on public.profile_privacy to authenticated;
  grant select, insert, update, delete on public.profile_notification_preferences to authenticated;
  grant select, insert, update, delete on public.site_settings to authenticated;
  grant select, insert, update, delete on public.friendships to authenticated;
  grant select, insert, update, delete on public.user_blocks to authenticated;
  grant select, insert, update, delete on public.conversation_hides to authenticated;
  grant select, insert, update, delete on public.conversations to authenticated;
  grant select, insert, update, delete on public.conversation_members to authenticated;
  grant select, insert, update, delete on public.messages to authenticated;
  grant select, insert, update, delete on public.message_reactions to authenticated;
  grant select, insert, update, delete on public.notifications to authenticated;
  grant select, insert, update, delete on public.admin_audit_logs to authenticated;
`);

const migration = 'supabase/migrations/20261220150000_wo55_big10_chat_rooms.sql';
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

async function rows(sql, params = []) {
  const result = await db.query(sql, params);
  return result.rows;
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

async function expectMessage(sql, params, code, snippet, label) {
  try {
    await db.query(sql, params);
  } catch (error) {
    assert.equal(error.code, code, `${label}: expected ${code}, got ${error.code}`);
    assert.ok(
      String(error.message).includes(snippet),
      `${label}: expected message containing '${snippet}', got '${error.message}'`,
    );
    return;
  }
  assert.fail(`${label}: expected error ${code}, call succeeded`);
}

async function asOwner(sql, params = []) {
  // 直接读表核对（绕过 RLS）：切回会话属主再读。
  await db.query('reset role');
  try {
    const result = await db.query(sql, params);
    return result.rows;
  } finally {
    await db.query('set role authenticated');
  }
}

async function asOwnerOne(sql, params = []) {
  const rs = await asOwner(sql, params);
  return rs[0];
}

// ---- Fixture 数据 ------------------------------------------------------------
await db.exec(`
  insert into private.admin_secondary_verified_sessions values
    ('${superAdminId}', '${superSession}', now() + interval '1 hour'),
    ('${adminId}', '${adminSession}', now() + interval '1 hour');
  set role authenticated;
`);

// ---- 迁移产物：表与列 --------------------------------------------------------
const migTables = await asOwner(`
  select table_name from information_schema.tables
  where table_schema = 'public'
    and table_name in ('chat_room_reads', 'chat_message_mentions', 'chat_room_mutes')
  order by table_name
`);
assert.deepEqual(migTables.map((r) => r.table_name), [
  'chat_message_mentions', 'chat_room_mutes', 'chat_room_reads',
]);
const migCols = await asOwner(`
  select table_name, column_name from information_schema.columns
  where table_schema = 'public' and (
    (table_name = 'conversations' and column_name in ('visibility', 'dissolved_at', 'dissolved_by'))
    or (table_name = 'messages' and column_name in ('recalled_by', 'recalled_at'))
  )
  order by table_name, column_name
`);
assert.deepEqual(migCols.map((r) => `${r.table_name}.${r.column_name}`), [
  'conversations.dissolved_at', 'conversations.dissolved_by', 'conversations.visibility',
  'messages.recalled_at', 'messages.recalled_by',
]);
const migRls = await asOwner(`
  select relname from pg_class
  where relnamespace = 'public'::regnamespace
    and relname in ('chat_room_reads', 'chat_message_mentions', 'chat_room_mutes')
    and relrowsecurity
  order by relname
`);
assert.deepEqual(migRls.map((r) => r.relname), [
  'chat_message_mentions', 'chat_room_mutes', 'chat_room_reads',
]);
console.log('PASS migration creates tables, columns, RLS');

// ---- 491：建群 ---------------------------------------------------------------
await claimsFor(ownerId, ownerSession);
let row = await call(
  `select public.create_group_conversation($1, $2) as id`,
  ['私人群', [aliceId, bobId]],
);
const roomPriv = Number(row.id);
assert.ok(roomPriv > 0, 'private group id returned');
row = await asOwnerOne('select visibility from public.conversations where id = $1', [roomPriv]);
assert.equal(row.visibility, 'private');

await claimsFor(ownerId, ownerSession);
row = await call(
  `select public.create_group_conversation($1, $2, $3) as id`,
  ['公开群', [aliceId], 'public'],
);
const roomPub = Number(row.id);
row = await asOwnerOne('select visibility from public.conversations where id = $1', [roomPub]);
assert.equal(row.visibility, 'public');

await expectMessage(
  'select public.create_group_conversation($1, $2, $3)',
  ['坏可见性', [aliceId], 'secret'], '22023', 'invalid visibility', 'bad visibility');
await expectMessage(
  'select public.create_group_conversation($1, $2)',
  ['', [aliceId]], '22023', 'group name must be between 1 and 40 characters', 'empty group name');
await expectMessage(
  'select public.create_group_conversation($1, $2)',
  ['拉陌生人', [carolId]], 'P0001', 'must be your friends', 'non-friend invite rejected');
console.log('PASS 491 create_group_conversation (private default, public opt-in, validation)');

// ---- 498：后台建群 -----------------------------------------------------------
await claimsFor(superAdminId, superSession);
row = await call(
  `select public.admin_create_room($1, $2, $3) as id`,
  ['后台公开频道', 'public', [aliceId, carolId]],
);
const roomAdmin = Number(row.id);
assert.ok(roomAdmin > 0, 'admin room id returned');
row = await asOwnerOne(
  'select visibility, created_by from public.conversations where id = $1', [roomAdmin]);
assert.equal(row.visibility, 'public');
assert.equal(row.created_by, superAdminId);

await claimsFor(aliceId, aliceSession);
await expectCode(
  'select public.admin_create_room($1, $2, $3)',
  ['成员建群', 'private', [bobId]], '42501', 'member admin_create_room');
await claimsFor(superAdminId, unverifiedSession);
await expectCode(
  'select public.admin_create_room($1, $2, $3)',
  ['未验 PIN 建群', 'private', [bobId]], '42501', 'super_admin without PIN verification');
await claimsFor(superAdminId, superSession);
await expectMessage(
  'select public.admin_create_room($1, $2, $3)',
  ['坏可见性', 'secret', [bobId]], '22023', 'invalid visibility', 'admin bad visibility');
console.log('PASS 498 admin_create_room (no friend gate, PIN gate, member rejected)');

// ---- 491：公开群发现与加入 ----------------------------------------------------
await claimsFor(carolId, carolSession);
let pubRooms = await rows('select * from public.list_public_rooms()');
assert.ok(pubRooms.some((r) => Number(r.room_id) === roomPub), 'public room listed');
assert.ok(pubRooms.some((r) => Number(r.room_id) === roomAdmin), 'admin public room listed');
assert.ok(!pubRooms.some((r) => Number(r.room_id) === roomPriv), 'private room not listed');
await claimsFor(undefined, undefined);
const anonRooms = await rows('select * from public.list_public_rooms()');
assert.equal(anonRooms.length, 0, 'anonymous list_public_rooms returns empty (same as my_group_conversations)');

await claimsFor(carolId, carolSession);
await call('select public.join_public_room($1)', [roomPub]);
await expectMessage(
  'select public.join_public_room($1)', [roomPub], '22023', 'already a member', 'join twice');
await expectMessage(
  'select public.join_public_room($1)', [roomPriv], '42501', 'public group not found', 'join private room');
await expectMessage(
  'select public.join_public_room($1)', [999999], '42501', 'public group not found', 'join missing room');
console.log('PASS 491 list_public_rooms / join_public_room');

// ---- 494：群发消息 ------------------------------------------------------------
await claimsFor(aliceId, aliceSession);
row = await call(
  `select public.send_room_message($1, $2) as id`,
  [roomPriv, '大家好'],
);
const msg1 = Number(row.id);
assert.ok(msg1 > 0, 'room message id returned');

// 群分支改写验证：carol 与任何人不是好友，仍能读能发（公开群成员）。
await claimsFor(carolId, carolSession);
row = await call(
  `select public.send_room_message($1, $2) as id`,
  [roomPub, '我是 carol，没有好友也能发言'],
);
assert.ok(Number(row.id) > 0, 'non-friend member can send in group');
const carolReads = await rows(
  'select * from public.messages where conversation_id = $1', [roomPub]);
assert.ok(carolReads.length >= 1, 'non-friend member can read group messages via RLS');

await claimsFor(erinId, erinSession);
await expectCode(
  'select public.send_room_message($1, $2)',
  [roomPriv, '陌生人发言'], '42501', 'non-member send');
await claimsFor(aliceId, aliceSession);
await expectMessage(
  'select public.send_room_message($1, $2)',
  [roomPriv, ''], '22023', 'invalid message content', 'empty body');
await expectMessage(
  'select public.send_room_message($1, $2)',
  [roomPriv, 'x'.repeat(2001)], '22023', 'invalid message content', 'too long body');
await expectMessage(
  'select public.send_room_message($1, $2)',
  [roomPriv, '[[im-image:1/x/y]]'], '22023', 'direct upload flow', 'media body rejected');
await expectMessage(
  'select public.send_room_message($1, $2, $3)',
  [roomPriv, '回复串群', 999999], '22023', 'reply target not found', 'reply to missing message');
row = await call(
  `select public.send_room_message($1, $2, $3) as id`,
  [roomPriv, '回复本群消息', msg1],
);
assert.ok(Number(row.id) > 0, 'reply within same room works');
console.log('PASS 494 send_room_message (member gate, body validation, group branch)');

// ---- 496：@ 提及 ---------------------------------------------------------------
await claimsFor(bobId, bobSession);
row = await call(
  `select public.send_room_message($1, $2) as id`,
  [roomPriv, '@alice-test 看一下'],
);
const msgMention = Number(row.id);
let mentions = await asOwner(
  'select * from public.chat_message_mentions where message_id = $1', [msgMention]);
assert.equal(mentions.length, 1);
assert.equal(mentions[0].mentioned_profile_id, aliceId);
let notes = await asOwner(
  "select * from public.notifications where profile_id = $1 and type = 'room_mention' order by id desc limit 1",
  [aliceId]);
assert.equal(notes.length, 1);
assert.ok(notes[0].link === `/chat/${roomPriv}`, `mention link is /chat/<room>, got ${notes[0].link}`);
assert.ok(notes[0].title.includes('@'), 'mention title marks @');

// @ 不存在的人名：不建提醒行、不报错。
await claimsFor(bobId, bobSession);
row = await call(
  `select public.send_room_message($1, $2) as id`,
  [roomPriv, '@nobody-here 你好'],
);
mentions = await asOwner(
  'select * from public.chat_message_mentions where message_id = $1', [Number(row.id)]);
assert.equal(mentions.length, 0);

// @all：除发信人外全体成员。
await claimsFor(ownerId, ownerSession);
row = await call(
  `select public.send_room_message($1, $2) as id`,
  [roomPriv, '@all 大家注意'],
);
mentions = await asOwner(
  'select mentioned_profile_id from public.chat_message_mentions where message_id = $1 order by 1',
  [Number(row.id)]);
assert.deepEqual(
  mentions.map((r) => r.mentioned_profile_id).sort(), [aliceId, bobId].sort());
console.log('PASS 496 @mention (exact match, unknown ignored, @all expands)');

// ---- 496：同名用户 @ 全部提醒 ---------------------------------------------------
await claimsFor(superAdminId, superSession);
await call('select public.admin_room_add_member($1, $2)', [roomAdmin, [daveId, erinId]]);
await claimsFor(aliceId, aliceSession);
row = await call(
  `select public.send_room_message($1, $2) as id`,
  [roomAdmin, '@same-name 两位都在吗'],
);
mentions = await asOwner(
  'select mentioned_profile_id from public.chat_message_mentions where message_id = $1 order by 1',
  [Number(row.id)]);
assert.deepEqual(
  mentions.map((r) => r.mentioned_profile_id).sort(), [daveId, erinId].sort());
notes = await asOwner(
  "select count(*)::bigint as n from public.notifications where type = 'room_mention' and body like '%same-name%'",
);
assert.ok(Number(notes[0].n) >= 2, 'duplicate username notifies both members');
console.log('PASS 496 duplicate username mentions both members');

// ---- 495：逐条已读回执 ---------------------------------------------------------
await claimsFor(bobId, bobSession);
row = await call('select public.mark_room_message_read($1) as n', [msg1]);
assert.equal(Number(row.n), 1, 'first reader count is 1');
await claimsFor(aliceId, aliceSession);
row = await call('select public.mark_room_message_read($1) as n', [msg1]);
assert.equal(Number(row.n), 1, 'sender self-read does not add a row');
await claimsFor(carolId, carolSession);
await expectCode(
  'select public.mark_room_message_read($1)', [msg1], '42501', 'non-member mark read');
await claimsFor(ownerId, ownerSession);
row = await call('select public.mark_room_message_read($1) as n', [msg1]);
assert.equal(Number(row.n), 2, 'second reader count is 2');
let readers = await rows('select * from public.get_room_message_reads($1)', [msg1]);
assert.equal(readers.length, 2);
assert.deepEqual(
  readers.map((r) => r.profile_id).sort(), [bobId, ownerId].sort());
assert.ok(readers.every((r) => r.username), 'reader rows carry username');
// 水位同步推进。
row = await asOwnerOne(
  'select last_read_message_id from public.conversation_members where conversation_id = $1 and profile_id = $2',
  [roomPriv, ownerId]);
assert.ok(Number(row.last_read_message_id) >= msg1, 'watermark advances with per-message read');

// sendReadReceipts 关着：不写回执行，但水位仍推进。
await asOwner(
  `insert into public.profile_notification_preferences (profile_id, preferences)
   values ($1, '{"chat": {"sendReadReceipts": false}}'::jsonb)`,
  [bobId]);
await claimsFor(aliceId, aliceSession);
row = await call(
  `select public.send_room_message($1, $2) as id`, [roomPriv, '回执偏好测试']);
const msgPref = Number(row.id);
await claimsFor(bobId, bobSession);
row = await call('select public.mark_room_message_read($1) as n', [msgPref]);
assert.equal(Number(row.n), 0, 'receipt opt-out writes no row');
row = await asOwnerOne(
  'select last_read_message_id from public.conversation_members where conversation_id = $1 and profile_id = $2',
  [roomPriv, bobId]);
assert.ok(Number(row.last_read_message_id) >= msgPref, 'watermark still advances when opted out');
await asOwner('delete from public.profile_notification_preferences where profile_id = $1', [bobId]);
console.log('PASS 495 per-message read receipts (+ receipt preference)');

// ---- 494：全站禁言（forward 漏掉的那道检查同款）--------------------------------
await asOwner(
  `insert into admin_private.member_moderation_actions
     (target_user_id, actor_id, action_type, reason, expires_at)
   values ($1, $2, 'chat_mute', '编造的全站禁言原因', null)`,
  [bobId, superAdminId]);
await claimsFor(bobId, bobSession);
await expectMessage(
  'select public.send_room_message($1, $2)',
  [roomPriv, '禁言了还发'], '42501', 'restricted by moderation', 'global chat_mute blocks room send');
// 全站禁言同样拦直接 INSERT（既有 restrictive 策略 md_messages_insert_guard）。
await expectCode(
  `insert into public.messages (conversation_id, sender_id, body)
   values ($1, $2, '全站禁言直接插也被拦')`,
  [roomPriv, bobId], '42501', 'direct insert blocked by md_messages_insert_guard');
await asOwner(
  "delete from admin_private.member_moderation_actions where target_user_id = $1 and action_type = 'chat_mute'",
  [bobId]);
await claimsFor(bobId, bobSession);
row = await call(
  `select public.send_room_message($1, $2) as id`, [roomPriv, '禁言解除后能发']);
assert.ok(Number(row.id) > 0, 'send works after global mute removed');
console.log('PASS 494 global chat_mute gate (member_moderation_allows)');

// ---- 498：群级禁言 -------------------------------------------------------------
await claimsFor(superAdminId, superSession);
row = await call(
  'select public.admin_room_mute_member($1, $2, $3, $4) as id',
  [roomPriv, bobId, '编造的群禁言原因，足够长', 24]);
assert.ok(row.id, 'mute id returned');
await claimsFor(bobId, bobSession);
await expectMessage(
  'select public.send_room_message($1, $2)',
  [roomPriv, '群禁言了还发'], '42501', 'muted in this group', 'room mute blocks send in this room');
// 只禁本群：先把 bob 加进公开群，他在别群仍能发。
await claimsFor(superAdminId, superSession);
await call('select public.admin_room_add_member($1, $2)', [roomPub, [bobId]]);
await claimsFor(bobId, bobSession);
row = await call(
  `select public.send_room_message($1, $2) as id`, [roomPub, '别群不受影响']);
assert.ok(Number(row.id) > 0, 'room mute does not affect other rooms');
// 直接 INSERT 也被新 RLS 策略拦住。
await expectCode(
  `insert into public.messages (conversation_id, sender_id, body)
   values ($1, $2, '直接插也被拦')`,
  [roomPriv, bobId], '42501', 'direct insert blocked by md_room_send_guard');
// 群成员能看到禁言行，本人也能看到自己的禁言行。
await claimsFor(aliceId, aliceSession);
let mutes = await rows('select * from public.chat_room_mutes where room_id = $1', [roomPriv]);
assert.equal(mutes.length, 1, 'member can read room mute list');
await claimsFor(bobId, bobSession);
mutes = await rows('select * from public.chat_room_mutes where room_id = $1', [roomPriv]);
assert.equal(mutes.length, 1, 'muted member can read own mute row');

await claimsFor(aliceId, aliceSession);
await expectCode(
  'select public.admin_room_mute_member($1, $2, $3, $4)',
  [roomPriv, bobId, '成员无权禁言他人，足够长', 24], '42501', 'member cannot mute');
await claimsFor(superAdminId, superSession);
await expectMessage(
  'select public.admin_room_mute_member($1, $2, $3, $4)',
  [roomPriv, bobId, '短', 24], '22023', 'invalid moderation request', 'short reason rejected');
await expectMessage(
  'select public.admin_room_mute_member($1, $2, $3, $4)',
  [roomPriv, erinId, '不在群里的人，足够长', 24], '22023', 'member not found in this group', 'mute non-member');
await expectMessage(
  'select public.admin_room_mute_member($1, $2, $3, $4)',
  [roomPriv, adminId, '禁管理员，足够长', 24], '22023', 'member not found in this group', 'mute admin profile not in room');
await expectMessage(
  'select public.admin_room_mute_member($1, $2, $3, $4)',
  [roomPriv, bobId, '时长不在白名单，足够长', 5], '22023', 'unsupported moderation duration', 'bad duration');
await expectMessage(
  'select public.admin_room_unmute_member($1, $2, $3)',
  [roomPub, bobId, '本来就没禁言'], '22023', 'not muted in this room', 'unmute when not muted');
await call('select public.admin_room_unmute_member($1, $2, $3)',
  [roomPriv, bobId, '编造的解禁原因']);
await claimsFor(bobId, bobSession);
row = await call(
  `select public.send_room_message($1, $2) as id`, [roomPriv, '解禁后能发']);
assert.ok(Number(row.id) > 0, 'send works after room unmute');
console.log('PASS 498 room mute / unmute (scoped, RLS guard, validation)');

// ---- 500：群消息撤回 -----------------------------------------------------------
await claimsFor(aliceId, aliceSession);
row = await call(
  `select public.send_room_message($1, $2) as id`, [roomPriv, '等下被群主撤回']);
const msgRecall = Number(row.id);
await claimsFor(bobId, bobSession);
await expectCode(
  'select public.recall_room_message($1)', [msgRecall], '42501', 'plain member cannot recall others');
await claimsFor(ownerId, ownerSession);
const auditBefore = Number((await asOwnerOne(
  "select count(*)::bigint as n from public.admin_audit_logs where action = 'room_message_recalled'")).n);
await call('select public.recall_room_message($1, $2)', [msgRecall, '群主撤回测试']);
let recalled = await asOwnerOne('select * from public.messages where id = $1', [msgRecall]);
assert.equal(recalled.body, '');
assert.ok(recalled.deleted_at, 'deleted_at set');
assert.equal(recalled.recalled_by, ownerId);
assert.ok(recalled.recalled_at, 'recalled_at set');
const auditAfter = Number((await asOwnerOne(
  "select count(*)::bigint as n from public.admin_audit_logs where action = 'room_message_recalled'")).n);
assert.equal(auditAfter, auditBefore + 1, 'moderator recall writes audit log');
const auditRow = await asOwnerOne(
  "select * from public.admin_audit_logs where action = 'room_message_recalled' order by id desc limit 1");
assert.equal(auditRow.target, aliceId);
assert.ok(String(auditRow.detail.excerpt).includes('等下被群主撤回'), 'audit keeps excerpt');
await expectCode(
  'select public.recall_room_message($1)', [msgRecall], '42501', 'recall twice');
// 本人撤自己的：行，不写审计。
await claimsFor(aliceId, aliceSession);
row = await call(
  `select public.send_room_message($1, $2) as id`, [roomPriv, '自己撤自己']);
const msgSelf = Number(row.id);
await call('select public.recall_room_message($1)', [msgSelf]);
const auditSelf = Number((await asOwnerOne(
  "select count(*)::bigint as n from public.admin_audit_logs where action = 'room_message_recalled'")).n);
assert.equal(auditSelf, auditAfter, 'self recall writes no audit row');
console.log('PASS 500 recall_room_message (owner recall, audit, self recall)');

// 私聊消息不走群撤回。
const dmConv = await asOwnerOne(
  `insert into public.conversations (conversation_type, group_name) values ('direct', null) returning id`);
await asOwner(
  `insert into public.conversation_members (conversation_id, profile_id, member_role)
   values ($1, $2, 'member'), ($1, $3, 'member')`,
  [dmConv.id, ownerId, aliceId]);
const dmMsg = await asOwnerOne(
  `insert into public.messages (conversation_id, sender_id, body)
   values ($1, $2, '私聊消息') returning id`,
  [dmConv.id, aliceId]);
await claimsFor(ownerId, ownerSession);
await expectMessage(
  'select public.recall_room_message($1)', [dmMsg.id],
  '22023', 'use delete_chat_message', 'direct message recall rejected');
console.log('PASS 500 direct messages stay on delete_chat_message');

// ---- 私聊分支不变：好友门与拉黑门仍在 ------------------------------------------
await claimsFor(carolId, carolSession);
let dmReads = await rows(
  'select * from public.messages where conversation_id = $1', [dmConv.id]);
assert.equal(dmReads.length, 0, 'non-member cannot read direct messages');
await claimsFor(ownerId, ownerSession);
dmReads = await rows(
  'select * from public.messages where conversation_id = $1', [dmConv.id]);
assert.equal(dmReads.length, 1, 'friend member can read direct messages');
await asOwner(
  'insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)',
  [ownerId, aliceId]);
await claimsFor(ownerId, ownerSession);
dmReads = await rows(
  'select * from public.messages where conversation_id = $1', [dmConv.id]);
assert.equal(dmReads.length, 0, 'blocked pair cannot read direct conversation');
await claimsFor(aliceId, aliceSession);
dmReads = await rows(
  'select * from public.messages where conversation_id = $1', [dmConv.id]);
assert.equal(dmReads.length, 0, 'blocked pair cannot read direct conversation (other side)');
await asOwner('delete from public.user_blocks where blocker_id = $1', [ownerId]);
console.log('PASS direct-conversation friend/block gates unchanged');

// ---- 498：后台群管理其余 RPC ----------------------------------------------------
await claimsFor(aliceId, aliceSession);
await expectCode('select * from public.admin_list_rooms()', [], '42501', 'member admin_list_rooms');
await claimsFor(superAdminId, unverifiedSession);
await expectCode('select * from public.admin_list_rooms()', [], '42501', 'unverified super admin_list_rooms');
await claimsFor(superAdminId, superSession);
let listRooms = (await call('select public.admin_list_rooms() as result')).result;
assert.ok(Number(listRooms.total) >= 3, 'admin list total covers created rooms');
assert.ok(listRooms.rooms.some((r) => Number(r.id) === roomPriv), 'admin list contains private room');
let roomMsgs = (await call('select public.admin_list_room_messages($1) as result', [roomPriv])).result;
assert.ok(roomMsgs.messages.length >= 5, 'admin can list room messages for audit');
assert.ok(roomMsgs.messages.some((m) => m.body === '' && m.recalled_by), 'recalled message visible to admin with marker');
await claimsFor(aliceId, aliceSession);
await expectCode(
  'select * from public.admin_list_room_messages($1)', [roomPriv], '42501', 'member admin_list_room_messages');

// admin_room_add_member / remove_member：站管口径，不限好友关系。
await claimsFor(superAdminId, superSession);
row = await call('select public.admin_room_add_member($1, $2) as n', [roomPriv, [carolId, daveId]]);
assert.equal(Number(row.n), 2, 'admin adds two members without friend gate');
row = await call('select public.admin_room_add_member($1, $2) as n', [roomPriv, [carolId]]);
assert.equal(Number(row.n), 0, 're-adding returns 0');
await expectMessage(
  'select public.admin_room_remove_member($1, $2)', [roomPriv, ownerId],
  '22023', 'transfer ownership', 'cannot remove group owner');
await call('select public.admin_room_remove_member($1, $2)', [roomPriv, daveId]);
row = await asOwnerOne(
  'select count(*)::bigint as n from public.conversation_members where conversation_id = $1 and profile_id = $2',
  [roomPriv, daveId]);
assert.equal(Number(row.n), 0, 'admin removed member');
await claimsFor(aliceId, aliceSession);
await expectCode(
  'select public.admin_room_add_member($1, $2)', [roomPriv, [daveId]], '42501', 'member admin_room_add_member');

// admin_set_room_visibility：站管或群主可改。
await claimsFor(ownerId, ownerSession);
await call('select public.admin_set_room_visibility($1, $2)', [roomPriv, 'public']);
row = await asOwnerOne('select visibility from public.conversations where id = $1', [roomPriv]);
assert.equal(row.visibility, 'public');
await call('select public.admin_set_room_visibility($1, $2)', [roomPriv, 'private']);
await claimsFor(aliceId, aliceSession);
await expectCode(
  'select public.admin_set_room_visibility($1, $2)', [roomPriv, 'public'], '42501', 'plain member cannot change visibility');
console.log('PASS 498 admin room management RPCs');

// ---- 499：解散软删 -------------------------------------------------------------
await claimsFor(aliceId, aliceSession);
await expectCode(
  'select public.admin_dissolve_room($1, $2)', [roomPub, '成员无权解散，足够长'], '42501', 'member cannot dissolve');
await claimsFor(superAdminId, superSession);
await expectMessage(
  'select public.admin_dissolve_room($1, $2)', [roomPub, '短'], '22023', 'invalid moderation request', 'short dissolve reason');
await call('select public.admin_dissolve_room($1, $2)', [roomPub, '编造的解散原因，足够长']);
row = await asOwnerOne(
  'select dissolved_at, dissolved_by from public.conversations where id = $1', [roomPub]);
assert.ok(row.dissolved_at, 'dissolved_at set');
assert.equal(row.dissolved_by, superAdminId);
// 解散后：发消息、加成员都拦住；消息留档仍可读。
await claimsFor(carolId, carolSession);
await expectMessage(
  'select public.send_room_message($1, $2)', [roomPub, '解散后发言'],
  '22023', 'group is dissolved', 'send after dissolve blocked');
await claimsFor(superAdminId, superSession);
await expectMessage(
  'select public.admin_room_add_member($1, $2)', [roomPub, [erinId]],
  '22023', 'group is dissolved', 'add member after dissolve blocked');
// 列表排除已解散群；详情仍可查（留档）；消息仍可读。
await claimsFor(carolId, carolSession);
let myGroups = await rows('select * from public.my_group_conversations()');
assert.ok(!myGroups.some((r) => Number(r.conversation_id) === roomPub), 'dissolved room hidden from list');
assert.ok(myGroups.some((r) => Number(r.conversation_id) === roomPriv), 'active room stays in list');
let details = await rows('select * from public.get_group_conversation_details($1)', [roomPub]);
assert.equal(details.length, 1, 'dissolved room details still readable by member');
assert.ok(details[0].dissolved_at, 'details expose dissolved_at');
const dissolvedReads = await rows(
  'select * from public.messages where conversation_id = $1', [roomPub]);
assert.ok(dissolvedReads.length >= 1, 'dissolved room messages retained and readable');
// 后台列表默认不含已解散，传参才含；备查仍能读消息。
await claimsFor(superAdminId, superSession);
listRooms = (await call('select public.admin_list_rooms() as result')).result;
assert.ok(!listRooms.rooms.some((r) => Number(r.id) === roomPub), 'admin list hides dissolved by default');
listRooms = (await call('select public.admin_list_rooms($1) as result', [true])).result;
assert.ok(listRooms.rooms.some((r) => Number(r.id) === roomPub), 'admin list includes dissolved on request');
roomMsgs = (await call('select public.admin_list_room_messages($1) as result', [roomPub])).result;
assert.ok(roomMsgs.messages.length >= 1, 'admin audit can read dissolved room messages');
// 恢复后能继续发言。
await call('select public.admin_restore_room($1)', [roomPub]);
await expectMessage(
  'select public.admin_restore_room($1)', [roomPub], '22023', 'not dissolved', 'restore active room rejected');
await claimsFor(carolId, carolSession);
row = await call(
  `select public.send_room_message($1, $2) as id`, [roomPub, '恢复后能发']);
assert.ok(Number(row.id) > 0, 'send works after restore');
// 群主也能解散自己的群。
await claimsFor(ownerId, ownerSession);
await call('select public.admin_dissolve_room($1, $2)', [roomPriv, '群主解散自己的群，足够长']);
row = await asOwnerOne('select dissolved_at from public.conversations where id = $1', [roomPriv]);
assert.ok(row.dissolved_at, 'owner can dissolve own group');
await claimsFor(superAdminId, superSession);
await call('select public.admin_restore_room($1)', [roomPriv]);
console.log('PASS 499 dissolve is soft-delete (messages retained, list hidden, restorable)');

// ---- RLS：非成员读不到群消息与新表 ----------------------------------------------
await claimsFor(erinId, erinSession);
let hidden = await rows(
  'select * from public.messages where conversation_id = $1', [roomPriv]);
assert.equal(hidden.length, 0, 'non-member cannot read group messages');
hidden = await rows('select * from public.chat_room_reads');
assert.equal(hidden.length, 0, 'non-member cannot read read receipts');
hidden = await rows(
  `select * from public.chat_message_mentions cmm
    where exists (select 1 from public.messages m
                  where m.id = cmm.message_id and m.conversation_id = $1)`,
  [roomPriv]);
assert.equal(hidden.length, 0, 'non-member cannot read mentions of a room they are not in');
hidden = await rows('select * from public.chat_room_mutes');
assert.equal(hidden.length, 0, 'non-member cannot read mute rows');
// 成员直读新表可见；直接写新表被拦（只走 RPC）。
await claimsFor(bobId, bobSession);
let visible = await rows(
  'select * from public.chat_room_reads where message_id = $1', [msg1]);
assert.ok(visible.length >= 1, 'member can read read receipts');
await expectCode(
  `insert into public.chat_room_reads (message_id, profile_id) values ($1, $2)`,
  [msg1, bobId], '42501', 'direct insert into chat_room_reads blocked');
await expectCode(
  `insert into public.messages (conversation_id, sender_id, body) values ($1, $2, 'x')`,
  [roomPriv, erinId], '42501', 'non-member direct insert blocked');
console.log('PASS RLS: non-members cannot read group data; new tables are RPC-write-only');

// ---- 详情 RPC 多返字段 -----------------------------------------------------------
await claimsFor(aliceId, aliceSession);
details = await rows('select * from public.get_group_conversation_details($1)', [roomPriv]);
assert.equal(details[0].visibility, 'private');
assert.equal(details[0].dissolved_at, null);
myGroups = await rows('select * from public.my_group_conversations()');
const mine = myGroups.find((r) => Number(r.conversation_id) === roomPriv);
assert.equal(mine.visibility, 'private');
assert.equal(mine.dissolved_at, null);
console.log('PASS details/list RPCs expose visibility + dissolved_at');

console.log('ALL GROUP CHAT TESTS PASSED');

