-- 工单 #55 第 10 批（班级群聊 491~500）后端：Rocket.Chat 群聊模型落地。
--
-- 先实查生产库再定方案（2026-12-20，全部以 pg_catalog / information_schema /
-- pg_get_functiondef 实查为准，不凭空猜）：
--   * 私信消息表是 public.messages（id, conversation_id, sender_id, body,
--     created_at, reply_to_id, edited_at, deleted_at, expires_at,
--     forwarded_from_*）。无 room_id、无 recalled_* 列。
--   * 会话表是 public.conversations（id, created_at, conversation_type
--     direct/group, group_name, group_avatar_path, created_by, updated_at,
--     disappearing_*）。无 visibility、无 dissolved_* 列。
--   * 成员表是 public.conversation_members（conversation_id, profile_id,
--     last_read_message_id, last_receipt_message_id, chat_background,
--     member_role owner/admin/member, joined_at, pinned_at, muted）。
--     注意 muted 是“本会话消息免打扰”开关，不是禁言。
--   * 群聊早已存在（迁移 20261116140000_group_chat_phase1，生产库逐个核实）：
--     create_group_conversation / add-remove-rename-leave-transfer /
--     my_group_conversations / get_group_conversation_details。
--     因此本批不另建 chat_rooms / chat_room_members 平行表——那会造成两套
--     群系统、现有群聊拿不到新功能，且违反“优先复用现有结构，不重复建表”
--     的规矩。映射关系：chat_rooms ≡ conversations（type='group'），
--     chat_room_members ≡ conversation_members（群行）；491/492 以扩展列实现。
--   * 493：messages 不加 room_id、不建 chat_room_messages——
--     messages.conversation_id 已是房间 id，直接复用 m_sel / m_ins 口径。
--   * 禁言口径是 public.member_moderation_allows('chat')：查
--     admin_private.member_moderation_actions 里未撤销未过期的 chat_mute /
--     interaction_suspend。直发靠 RLS 策略 md_messages_insert_guard，
--     edit_chat_message 有同款检查；forward_chat_message 生产版已含这道
--     检查（审计第 3 批 C-04，迁移 20261219185113_forward_chat_mute_guard），
--     任务所说的“漏掉”是修复前的状态，本批 send_room_message 照抄同款，
--     另加群级禁言（新表 chat_room_mutes，不动全站 chat_mute）。
--   * 已读：mark_conversation_read 是水位式（last_read_message_id /
--     last_receipt_message_id，遵 sendReadReceipts 偏好）；无逐条回执表，
--     本批新建 chat_room_reads。
--   * 撤回：delete_chat_message 只许本人（body 清空 + deleted_at + 删
--     reactions）；无管理员撤回、无 recalled 标记，本批补。
--   * 通知：public.notifications（profile_id, type, title, body, link,
--     is_read, created_at）；link 以 '/' 开头才会被前端当跳转用，聊天路由
--     是 /chat/<conversation_id>；@ 提醒用新 type 'room_mention'。
--   * my_role()：admin / super_admin 未完成二级 PIN 验证的会话返回
--     'member'，管理员 RPC 走 my_role() 即含 PIN 门。
--   * 用户名不唯一：profiles.username 无唯一约束，生产有 1 组重名。
--     @ 解析按用户名精确匹配，同名成员全部提醒。
--   * chat_private.is_conversation_member 本批改群分支（见下）：原实现
--     要求调用者与至少一位群成员是好友且与任何群成员无拉黑关系——公开频道
--     / 后台建群的成员之间未必互为好友，按原口径他们读不到群消息、发不出
--     消息，491 的“公开”根本跑不通。群分支改为“成员身份即准入”，私聊
--     分支一字不动；拉黑只作用于私聊与好友关系，不屏蔽群内消息（群内违规
--     走群禁言 / 撤回 / 举报）。
--
-- 本批新增 / 改动一览（491~500）：
--   491  conversations 加 visibility（public/private，默认 private）+
--        dissolved_at / dissolved_by；list_public_rooms / join_public_room；
--        create_group_conversation 加可选 p_visibility 参数（向后兼容）。
--   492  conversation_members 不动（角色 / 加入时间已有）；管理侧新增
--        admin_room_add_member / admin_room_remove_member（站管口径）。
--   493  messages 不加 room_id；新增 INSERT 策略 md_room_send_guard
--        （已解散群 + 群内禁言拦直接 INSERT，必须是 RESTRICTIVE——多个
--        PERMISSIVE 策略是 OR 关系，写成 permissive 会被 m_ins 直接放行；
--        生产 md_messages_insert_guard 同样是 restrictive，已查
--        pg_policy polpermissive=false 核实）；messages 加
--        recalled_by / recalled_at。
--   494  send_room_message（成员 + 解散 + 全站禁言 + 群禁言检查）。
--   495  新表 chat_room_reads + mark_room_message_read（返已读人数，遵
--        sendReadReceipts 偏好）+ get_room_message_reads。
--   496  新表 chat_message_mentions；send 内解析 @（精确用户名匹配，
--        @all / @全体成员 提醒除发信人外全体成员）+ notifications
--        （type='room_mention'，link='/chat/<room_id>'）。
--   498  admin_create_room / admin_set_room_visibility /
--        admin_list_rooms / admin_list_room_messages /
--        admin_room_add_member / admin_room_remove_member /
--        admin_room_mute_member / admin_room_unmute_member
--        （my_role() admin/super_admin，含二级 PIN 门）。
--   499  admin_dissolve_room（站管或群主）+ admin_restore_room；
--        my_group_conversations 排除已解散群；消息保留，只软删标记。
--   500  recall_room_message（本人 / 群主 / 群管 / 站管；行不删，body
--        清空 + recalled_by/at + 删 reactions；非本人撤回写
--        admin_audit_logs，含原文前 200 字摘要备查）。
--
-- 权限与安全：
--   * 全部函数 SECURITY DEFINER + SET search_path TO ''；revoke public,
--     anon 后只 grant execute 给 authenticated。
--   * 新表显式 grant select 给 authenticated（写操作只走 SECURITY DEFINER
--     RPC，不授 insert/update/delete）；RLS 启用，非群成员绝不能读到群消息。
--   * 生产库不写任何测试行或测试群；回归只在 PGlite 编造数据上跑
--     （scripts/test-group-chat-sql.mjs）。
begin;

-- ---------------------------------------------------------------------------
-- 491 / 499：房间扩展列
-- ---------------------------------------------------------------------------
alter table public.conversations
  add column if not exists visibility text not null default 'private',
  add column if not exists dissolved_at timestamptz,
  add column if not exists dissolved_by uuid references public.profiles(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'conversations_visibility_check'
      and conrelid = 'public.conversations'::regclass
  ) then
    alter table public.conversations
      add constraint conversations_visibility_check
      check (visibility in ('public', 'private'));
  end if;
end $$;

create index if not exists conversations_public_rooms_idx
  on public.conversations (visibility, updated_at desc)
  where conversation_type = 'group' and dissolved_at is null;

comment on column public.conversations.visibility is 'Group visibility: public (any joined member may list and join) or private (invite only). Direct conversations stay private.';
comment on column public.conversations.dissolved_at is 'Soft-delete marker for a dissolved group; null means active. Messages are retained for audit.';
comment on column public.conversations.dissolved_by is 'Who dissolved the group (site admin or group owner).';

-- ---------------------------------------------------------------------------
-- 493 / 500：消息扩展列（撤回留痕）
-- ---------------------------------------------------------------------------
alter table public.messages
  add column if not exists recalled_by uuid references public.profiles(id) on delete set null,
  add column if not exists recalled_at timestamptz;

comment on column public.messages.recalled_by is 'Who recalled this message (sender, group owner/admin, or site admin). Null when never recalled.';
comment on column public.messages.recalled_at is 'When this message was recalled; null when never recalled.';

-- ---------------------------------------------------------------------------
-- 495：逐条已读回执表
-- ---------------------------------------------------------------------------
create table if not exists public.chat_room_reads (
  message_id bigint not null references public.messages(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default pg_catalog.now(),
  primary key (message_id, profile_id)
);

comment on table public.chat_room_reads is 'Per-message read receipts for group messages (item 495). One row per member per message; the sender is never recorded. Watermark reads stay on conversation_members.last_read_message_id.';
comment on column public.chat_room_reads.message_id is 'Group message that was read.';
comment on column public.chat_room_reads.profile_id is 'Member who read the message.';
comment on column public.chat_room_reads.read_at is 'When the member read the message.';

-- ---------------------------------------------------------------------------
-- 496：@ 提及表
-- ---------------------------------------------------------------------------
create table if not exists public.chat_message_mentions (
  message_id bigint not null references public.messages(id) on delete cascade,
  mentioned_profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  primary key (message_id, mentioned_profile_id)
);

create index if not exists chat_message_mentions_mentioned_idx
  on public.chat_message_mentions (mentioned_profile_id, created_at desc);

comment on table public.chat_message_mentions is 'Parsed @mentions of a group message (item 496). One row per mentioned member; @all expands to every other member. Usernames are not unique in production, so every room member sharing the mentioned username gets a row.';
comment on column public.chat_message_mentions.mentioned_profile_id is 'Member who was @mentioned in the message.';

-- ---------------------------------------------------------------------------
-- 498：群级禁言表（只禁本群，不动全站 chat_mute）
-- ---------------------------------------------------------------------------
create table if not exists public.chat_room_mutes (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  room_id bigint not null references public.conversations(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  muted_by uuid references public.profiles(id) on delete set null,
  reason text not null,
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default pg_catalog.now()
);

create unique index if not exists chat_room_mutes_active_unique
  on public.chat_room_mutes (room_id, profile_id)
  where revoked_at is null;

create index if not exists chat_room_mutes_profile_idx
  on public.chat_room_mutes (profile_id, created_at desc);

comment on table public.chat_room_mutes is 'Room-scoped mutes (item 498). A muted member cannot send into this room only; global chat_mute (member_moderation_allows) is untouched. At most one unrevoked row per (room, member); muting again revokes the old row first. expires_at null means permanent until revoked.';
comment on column public.chat_room_mutes.reason is 'Mute reason, 8..500 chars (same bar as global moderation).';
comment on column public.chat_room_mutes.expires_at is 'Mute expiry; null means permanent until revoked.';

-- ---------------------------------------------------------------------------
-- 新表授权 + RLS（读只限群成员，写只走 SECURITY DEFINER RPC）
-- ---------------------------------------------------------------------------
alter table public.chat_room_reads enable row level security;
alter table public.chat_message_mentions enable row level security;
alter table public.chat_room_mutes enable row level security;

revoke all on table public.chat_room_reads from public, anon;
revoke all on table public.chat_message_mentions from public, anon;
revoke all on table public.chat_room_mutes from public, anon;
grant select on table public.chat_room_reads to authenticated;
grant select on table public.chat_message_mentions to authenticated;
grant select on table public.chat_room_mutes to authenticated;

drop policy if exists crr_sel on public.chat_room_reads;
create policy crr_sel on public.chat_room_reads
for select to authenticated
using (
  exists (
    select 1 from public.messages m
    where m.id = chat_room_reads.message_id
      and chat_private.is_conversation_member(m.conversation_id)
  )
);

drop policy if exists cmm_sel on public.chat_message_mentions;
create policy cmm_sel on public.chat_message_mentions
for select to authenticated
using (
  exists (
    select 1 from public.messages m
    where m.id = chat_message_mentions.message_id
      and chat_private.is_conversation_member(m.conversation_id)
  )
);

drop policy if exists crm_sel on public.chat_room_mutes;
create policy crm_sel on public.chat_room_mutes
for select to authenticated
using (
  chat_private.is_conversation_member(room_id)
  or profile_id = auth.uid()
);

-- ---------------------------------------------------------------------------
-- 群禁言判断助手（SECURITY DEFINER，供 RLS 策略与 RPC 共用，避免策略里
-- 直查受 RLS 保护的 chat_room_mutes 产生策略嵌套）
-- ---------------------------------------------------------------------------
create or replace function public.is_room_muted(p_room_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1 from public.chat_room_mutes m
    where m.room_id = p_room_id
      and m.profile_id = auth.uid()
      and m.revoked_at is null
      and (m.expires_at is null or m.expires_at > pg_catalog.now())
  );
$function$;

revoke all on function public.is_room_muted(bigint) from public, anon;
grant execute on function public.is_room_muted(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 493：messages 新增 INSERT 策略——已解散群与群内禁言拦直接 INSERT。
-- 必须是 RESTRICTIVE：多个 PERMISSIVE 策略是 OR 关系，写成 permissive 会
-- 被 m_ins 直接放行、等于没设（已在 PGlite 实测验证）。生产
-- md_messages_insert_guard 同样是 restrictive（已查 pg_policy
-- polpermissive=false），本策略与它同款。SECURITY DEFINER 的转发 / RPC
-- 不走 RLS，各自在函数内做同款检查。私聊（非群会话）两道子查询恒真，
-- 不影响现有流程。
-- ---------------------------------------------------------------------------
drop policy if exists md_room_send_guard on public.messages;
create policy md_room_send_guard on public.messages
as restrictive for insert to authenticated
with check (
  not exists (
    select 1 from public.conversations c
    where c.id = messages.conversation_id
      and c.conversation_type = 'group'
      and c.dissolved_at is not null
  )
  and not public.is_room_muted(messages.conversation_id)
);

-- ---------------------------------------------------------------------------
-- chat_private.is_conversation_member：群分支改为“成员身份即准入”。
-- 私聊分支一字不动（仍要求与至少一位成员是好友、与任何成员无拉黑关系）。
-- 群分支：只要求登录 + 已入班 + 成员行存在。理由见文件头：公开频道 /
-- 后台建群的成员之间未必互为好友，原口径下他们读不到群消息、发不出消息，
-- 491 的“公开”根本跑不通；且原口径下群里任意两人拉黑会导致双方都看不
-- 见整个群。拉黑仍作用于私聊与好友关系，不屏蔽群内消息。
-- ---------------------------------------------------------------------------
create or replace function chat_private.is_conversation_member(cid bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null
    and public.is_member()
    and exists (
      select 1
      from public.conversation_members mine
      where mine.conversation_id = cid
        and mine.profile_id = auth.uid()
    )
    and (
      -- 群组：成员身份即准入。
      exists (
        select 1 from public.conversations c
        where c.id = cid and c.conversation_type = 'group'
      )
      or (
        exists (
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
        )
      )
    );
$function$;

revoke all on function chat_private.is_conversation_member(bigint) from public, anon;
grant execute on function chat_private.is_conversation_member(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 491：create_group_conversation 加可选 p_visibility 参数（默认 private，
-- 旧的双参调用不受影响）。函数体与 20261116140000 版一致，只多 visibility
-- 校验与写入。返回值与好友门保持不变。
-- ---------------------------------------------------------------------------
drop function if exists public.create_group_conversation(text, uuid[]);
create function public.create_group_conversation(
  p_group_name text,
  p_member_ids uuid[],
  p_visibility text default 'private'
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cid bigint;
  v_ids uuid[];
  v_count integer;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authenticated or not a joined member' using errcode = '42501';
  end if;
  if not public.site_feature_enabled('chat') then
    raise exception 'chat is currently unavailable';
  end if;
  if p_group_name is null or pg_catalog.char_length(pg_catalog.btrim(p_group_name)) not between 1 and 40 then
    raise exception 'group name must be between 1 and 40 characters' using errcode = '22023';
  end if;
  if coalesce(p_visibility, 'private') not in ('public', 'private') then
    raise exception 'invalid visibility' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.array_agg(distinct x), array[]::uuid[])
    into v_ids
    from pg_catalog.unnest(coalesce(p_member_ids, array[]::uuid[])) x
   where x is not null and x <> auth.uid();
  v_count := coalesce(pg_catalog.cardinality(v_ids), 0);
  if v_count < 1 or v_count > 49 then
    raise exception 'a group must contain 2 to 50 members including you' using errcode = '22023';
  end if;

  if exists (
    select 1
      from pg_catalog.unnest(v_ids) requested(id)
      left join public.profiles p on p.id = requested.id and p.joined = true
     where p.id is null
  ) then
    raise exception 'one or more members are unavailable';
  end if;

  if exists (
    select 1
      from pg_catalog.unnest(v_ids) requested(id)
     where not exists (
       select 1 from public.friendships f
        where f.status = 'accepted'
          and ((f.requester = auth.uid() and f.addressee = requested.id)
            or (f.requester = requested.id and f.addressee = auth.uid()))
     )

  ) then
    raise exception 'all invited members must be your friends and not blocked';
  end if;

  insert into public.conversations
    (conversation_type, group_name, created_by, updated_at, visibility)
  values ('group', pg_catalog.btrim(p_group_name), auth.uid(), pg_catalog.now(), coalesce(p_visibility, 'private'))
  returning id into v_cid;

  insert into public.conversation_members (conversation_id, profile_id, member_role)
  values (v_cid, auth.uid(), 'owner');

  insert into public.conversation_members (conversation_id, profile_id, member_role)
  select v_cid, x, 'member' from pg_catalog.unnest(v_ids) x;

  return v_cid;
end;
$function$;

revoke all on function public.create_group_conversation(text, uuid[], text) from public, anon;
grant execute on function public.create_group_conversation(text, uuid[], text) to authenticated;

-- ---------------------------------------------------------------------------
-- add_group_members：只加一道已解散拦截，其余与 20261116140000 版一致。
-- ---------------------------------------------------------------------------
create or replace function public.add_group_members(p_conversation_id bigint, p_member_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ids uuid[];
  v_added integer := 0;
begin
  if auth.uid() is null or not public.is_member()
     or not public.site_feature_enabled('chat')
     or not exists (
       select 1 from public.conversations c
       join public.conversation_members mine on mine.conversation_id = c.id
       where c.id = p_conversation_id and c.conversation_type = 'group'
         and mine.profile_id = auth.uid() and mine.member_role in ('owner', 'admin')
     ) then
    raise exception 'not authorized to add group members' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.conversations c
    where c.id = p_conversation_id and c.dissolved_at is not null
  ) then
    raise exception 'group is dissolved' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.array_agg(distinct x), array[]::uuid[])
    into v_ids from pg_catalog.unnest(coalesce(p_member_ids, array[]::uuid[])) x
   where x is not null and x <> auth.uid();

  if pg_catalog.cardinality(v_ids) = 0 then return 0; end if;
  if exists (
    select 1 from pg_catalog.unnest(v_ids) requested(id)
    left join public.profiles p on p.id = requested.id and p.joined = true
    where p.id is null
  ) then raise exception 'one or more members are unavailable'; end if;
  if exists (
    select 1 from pg_catalog.unnest(v_ids) requested(id)
    where not exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester = auth.uid() and f.addressee = requested.id)
          or (f.requester = requested.id and f.addressee = auth.uid()))
    )

  ) then raise exception 'you can only invite friends who are not blocked'; end if;

  if (select count(*) from public.conversation_members cm where cm.conversation_id = p_conversation_id)
      + (select count(*) from pg_catalog.unnest(v_ids) x where not exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = p_conversation_id and cm.profile_id = x
        )) > 50 then
    raise exception 'group member limit is 50';
  end if;

  insert into public.conversation_members (conversation_id, profile_id, member_role)
  select p_conversation_id, x, 'member'
    from pg_catalog.unnest(v_ids) x
   where not exists (
     select 1 from public.conversation_members cm
      where cm.conversation_id = p_conversation_id and cm.profile_id = x
   );
  get diagnostics v_added = row_count;
  update public.conversations set updated_at = pg_catalog.now() where id = p_conversation_id;
  return v_added;
end;
$function$;

revoke all on function public.add_group_members(bigint, uuid[]) from public, anon;
grant execute on function public.add_group_members(bigint, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 499：my_group_conversations 排除已解散群，并多返 visibility / dissolved_at。
-- 基底是 20261206030000 版（含 pinned_at / muted 与置顶优先排序），只加
-- 两列与一道 dissolved 过滤；其余一字不动。
-- ---------------------------------------------------------------------------
drop function if exists public.my_group_conversations();
create function public.my_group_conversations()
returns table (
  conversation_id bigint,
  conversation_created_at timestamptz,
  group_name text,
  group_avatar_path text,
  member_count bigint,
  last_message_id bigint,
  last_message_body text,
  last_message_at timestamptz,
  last_message_sender_id uuid,
  last_message_deleted boolean,
  unread_count bigint,
  pinned_at timestamptz,
  muted boolean,
  visibility text,
  dissolved_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select c.id,
         c.created_at,
         c.group_name,
         c.group_avatar_path,
         (select count(*)::bigint from public.conversation_members count_members
           where count_members.conversation_id = c.id),
         latest.id,
         case when latest.deleted_at is null then latest.body else null end,
         latest.created_at,
         latest.sender_id,
         coalesce(latest.deleted_at is not null, false),
         (select count(*)::bigint
            from public.messages incoming
           where incoming.conversation_id = c.id
             and incoming.sender_id <> auth.uid()
             and incoming.deleted_at is null
             and incoming.id > coalesce(mine.last_read_message_id, 0)),
         mine.pinned_at,
         mine.muted,
         c.visibility,
         c.dissolved_at
    from public.conversations c
    join public.conversation_members mine
      on mine.conversation_id = c.id and mine.profile_id = auth.uid()
    left join lateral (
      select m.id, m.body, m.created_at, m.sender_id, m.deleted_at
        from public.messages m
       where m.conversation_id = c.id
       order by m.id desc limit 1
    ) latest on true
   where auth.uid() is not null
     and public.is_member()
     and public.site_feature_enabled('chat')
     and c.conversation_type = 'group'
     and c.dissolved_at is null
     and chat_private.is_conversation_member(c.id)
     and not exists (
       select 1 from public.conversation_hides h
        where h.profile_id = auth.uid() and h.conversation_id = c.id
     )
   order by mine.pinned_at desc nulls last,
            coalesce(latest.created_at, c.created_at) desc;
$function$;

revoke all on function public.my_group_conversations() from public, anon;
grant execute on function public.my_group_conversations() to authenticated;

-- ---------------------------------------------------------------------------
-- get_group_conversation_details：多返 visibility / dissolved_at。
-- 已解散群仍可查详情（成员读历史留档），列表入口由 my_group_conversations
-- 排除。其余与 20261116140000 版一致。
-- ---------------------------------------------------------------------------
drop function if exists public.get_group_conversation_details(bigint);
create function public.get_group_conversation_details(p_conversation_id bigint)
returns table (
  conversation_id bigint,
  group_name text,
  group_avatar_path text,
  created_by uuid,
  member_count bigint,
  my_role text,
  members jsonb,
  visibility text,
  dissolved_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select c.id, c.group_name, c.group_avatar_path, c.created_by,
         (select count(*)::bigint from public.conversation_members cm
           where cm.conversation_id = c.id),
         mine.member_role,
         coalesce((
           select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'id', p.id,
             'username', p.username::text,
             'display_name', case when privacy.show_name then p.display_name else null end,
             'avatar_path', case when privacy.show_avatar then p.avatar_path else null end,
             'role', cm.member_role,
             'joined_at', cm.joined_at
           ) order by case cm.member_role when 'owner' then 0 when 'admin' then 1 else 2 end, cm.joined_at)
             from public.conversation_members cm
             join public.profiles p on p.id = cm.profile_id and p.joined = true
             join public.profile_privacy privacy on privacy.profile_id = p.id
            where cm.conversation_id = c.id
         ), '[]'::jsonb),
         c.visibility,
         c.dissolved_at
    from public.conversations c
    join public.conversation_members mine
      on mine.conversation_id = c.id and mine.profile_id = auth.uid()
   where c.id = p_conversation_id
     and c.conversation_type = 'group'
     and auth.uid() is not null
     and public.is_member()
     and public.site_feature_enabled('chat')
     and chat_private.is_conversation_member(c.id);
$function$;

revoke all on function public.get_group_conversation_details(bigint) from public, anon;
grant execute on function public.get_group_conversation_details(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 494 + 496：群发消息（含 @ 解析与提醒）。
-- 检查顺序：登录/入班 → chat 开关 → 群存在且是群 → 未解散 → 群成员 →
-- 全站禁言（与 forward_chat_message 审计第 3 批 C-04 同款）→ 群禁言 →
-- 正文 1..2000 字 → 拒媒体体（媒体仍走直接 INSERT，受 md_room_send_guard
-- 约束）→ 回复目标须在本群。
-- @ 格式：@用户名（精确匹配；用户名不唯一，同名群成员全部提醒；@ 后须用
-- 空格或标点分隔，@千栀你好 这种无分隔写法匹配不到）。@all / @全体成员
-- 提醒除发信人外全体成员。提醒走 public.notifications，type='room_mention'，
-- link='/chat/<room_id>'（前端聊天路由）；被 @ 者即使把本群设了免打扰
-- （conversation_members.muted）仍会收到这条提醒。
-- ---------------------------------------------------------------------------
create or replace function public.send_room_message(
  p_room_id bigint,
  p_body text,
  p_reply_to_id bigint default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
  v_room public.conversations%rowtype;
  v_message_id bigint;
  v_sender_name text;
  v_tok text;
  v_name text;
  v_all boolean := false;
  v_mentioned uuid[] := array[]::uuid[];
  v_mid uuid;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authenticated or not a joined member' using errcode = '42501';
  end if;
  if not public.site_feature_enabled('chat') then
    raise exception 'chat is currently unavailable';
  end if;

  select * into v_room
    from public.conversations c
   where c.id = p_room_id
   for share;
  if not found or v_room.conversation_type <> 'group' then
    raise exception 'group not found' using errcode = '42501';
  end if;
  if v_room.dissolved_at is not null then
    raise exception 'group is dissolved' using errcode = '22023';
  end if;
  if not chat_private.is_conversation_member(p_room_id) then
    raise exception 'not a group member' using errcode = '42501';
  end if;
  -- 审计第 3 批 C-04 同款：SECURITY DEFINER 直插表、绕过 RLS，不加这一行
  -- 禁言者仍可经群发消息发言。
  if not public.member_moderation_allows('chat') then
    raise exception 'chat messaging is restricted by moderation' using errcode = '42501';
  end if;
  if public.is_room_muted(p_room_id) then
    raise exception 'you are muted in this group' using errcode = '42501';
  end if;
  if v_body is null or pg_catalog.char_length(v_body) < 1 or pg_catalog.char_length(v_body) > 2000 then
    raise exception 'invalid message content' using errcode = '22023';
  end if;
  if pg_catalog.left(v_body, 5) = '[[im-' then
    raise exception 'media messages use the direct upload flow' using errcode = '22023';
  end if;
  if p_reply_to_id is not null and not exists (
    select 1 from public.messages m
    where m.id = p_reply_to_id and m.conversation_id = p_room_id
  ) then
    raise exception 'reply target not found in this group' using errcode = '22023';
  end if;

  insert into public.messages (conversation_id, sender_id, body, reply_to_id)
  values (p_room_id, auth.uid(), v_body, p_reply_to_id)
  returning id into v_message_id;

  -- @ 解析：用户名精确匹配；@all / @全体成员 展开为除发信人外全体成员。
  for v_tok in
    select (pg_catalog.regexp_matches(v_body, '@([^@\s　]{1,30})', 'g'))[1]
  loop
    v_name := pg_catalog.rtrim(v_tok, '，。、；：！？!?,;:.)]}>）】」~…—"　');
    if v_name = 'all' or v_name = '全体成员' then
      v_all := true;
    elsif v_name <> '' then
      for v_mid in
        select cm.profile_id
          from public.conversation_members cm
          join public.profiles p on p.id = cm.profile_id
         where cm.conversation_id = p_room_id
           and p.username = v_name
           and cm.profile_id <> auth.uid()
      loop
        if not (v_mid = any (v_mentioned)) then
          v_mentioned := pg_catalog.array_append(v_mentioned, v_mid);
        end if;
      end loop;
    end if;
  end loop;
  if v_all then
    for v_mid in
      select profile_id from public.conversation_members
      where conversation_id = p_room_id and profile_id <> auth.uid()
    loop
      if not (v_mid = any (v_mentioned)) then
        v_mentioned := pg_catalog.array_append(v_mentioned, v_mid);
      end if;
    end loop;
  end if;

  if coalesce(pg_catalog.cardinality(v_mentioned), 0) > 0 then
    select case when coalesce(pr.show_name, true) and p.display_name is not null
                then p.display_name else p.username end
      into v_sender_name
      from public.profiles p
      left join public.profile_privacy pr on pr.profile_id = p.id
     where p.id = auth.uid();

    insert into public.chat_message_mentions (message_id, mentioned_profile_id)
    select v_message_id, x from pg_catalog.unnest(v_mentioned) x
    on conflict do nothing;

    insert into public.notifications (profile_id, type, title, body, link, is_read)
    select x, 'room_mention', '群聊 @提醒',
           coalesce(v_sender_name, '') || ' 在「' ||
           coalesce(v_room.group_name, '群聊') || '」@了你：' ||
           pg_catalog.left(v_body, 100),
           '/chat/' || p_room_id::text, false
      from pg_catalog.unnest(v_mentioned) x;
  end if;

  return v_message_id;
end;
$function$;

revoke all on function public.send_room_message(bigint, text, bigint) from public, anon;
grant execute on function public.send_room_message(bigint, text, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 495：逐条已读回执。mark 返该消息当前已读人数。
-- 隐私口径与 mark_conversation_read 一致：profile_notification_preferences
-- 里 chat.sendReadReceipts 关着时不写回执行（也不计入已读人数）；未读水位
-- last_read_message_id 始终推进（清未读与回执开关无关）。发信人读自己
-- 的消息不写行。
-- ---------------------------------------------------------------------------
create or replace function public.mark_room_message_read(p_message_id bigint)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_conversation_id bigint;
  v_sender_id uuid;
  v_send boolean := true;
  v_count bigint;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authenticated or not a joined member' using errcode = '42501';
  end if;

  select m.conversation_id, m.sender_id
    into v_conversation_id, v_sender_id
    from public.messages m
   where m.id = p_message_id;
  if not found then
    raise exception 'message not found' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = v_conversation_id and c.conversation_type = 'group'
  ) then
    raise exception 'not a group message' using errcode = '42501';
  end if;
  if not chat_private.is_conversation_member(v_conversation_id) then
    raise exception 'not a group member' using errcode = '42501';
  end if;

  select coalesce(
    p.preferences #> '{chat,sendReadReceipts}' <> 'false'::jsonb,
    true
  )
    into v_send
    from public.profile_notification_preferences p
   where p.profile_id = auth.uid();
  v_send := coalesce(v_send, true);

  if v_send and v_sender_id <> auth.uid() then
    insert into public.chat_room_reads (message_id, profile_id)
    values (p_message_id, auth.uid())
    on conflict do nothing;
  end if;

  update public.conversation_members cm
     set last_read_message_id = greatest(coalesce(cm.last_read_message_id, 0), p_message_id)
   where cm.conversation_id = v_conversation_id
     and cm.profile_id = auth.uid()
     and coalesce(cm.last_read_message_id, 0) < p_message_id;

  select count(*)::bigint into v_count
    from public.chat_room_reads r
   where r.message_id = p_message_id;
  return v_count;
end;
$function$;

revoke all on function public.mark_room_message_read(bigint) from public, anon;
grant execute on function public.mark_room_message_read(bigint) to authenticated;

create or replace function public.get_room_message_reads(p_message_id bigint)
returns table (
  profile_id uuid,
  username text,
  display_name text,
  read_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select r.profile_id, p.username::text,
         case when coalesce(pr.show_name, true) then p.display_name else null end,
         r.read_at
    from public.chat_room_reads r
    join public.messages m on m.id = r.message_id
    join public.profiles p on p.id = r.profile_id
    left join public.profile_privacy pr on pr.profile_id = p.id
   where r.message_id = p_message_id
     and auth.uid() is not null
     and public.is_member()
     and chat_private.is_conversation_member(m.conversation_id)
   order by r.read_at;
$function$;

revoke all on function public.get_room_message_reads(bigint) from public, anon;
grant execute on function public.get_room_message_reads(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 491：公开群发现与加入。公开群任何已入班成员都可列表与加入，不限好友关系
-- （与 create_group_conversation 的好友门不同，这是公开频道的本意）。
-- ---------------------------------------------------------------------------
create or replace function public.list_public_rooms()
returns table (
  room_id bigint,
  group_name text,
  member_count bigint,
  created_at timestamptz,
  last_message_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select c.id, c.group_name,
         (select count(*)::bigint from public.conversation_members cm where cm.conversation_id = c.id),
         c.created_at,
         (select pg_catalog.max(m.created_at) from public.messages m where m.conversation_id = c.id)
    from public.conversations c
   where auth.uid() is not null
     and public.is_member()
     and public.site_feature_enabled('chat')
     and c.conversation_type = 'group'
     and c.visibility = 'public'
     and c.dissolved_at is null
   order by (select pg_catalog.max(m.created_at) from public.messages m where m.conversation_id = c.id) desc nulls last,
            c.created_at desc;
$function$;

revoke all on function public.list_public_rooms() from public, anon;
grant execute on function public.list_public_rooms() to authenticated;

create or replace function public.join_public_room(p_room_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count bigint;
begin
  if auth.uid() is null or not public.is_member() or not public.site_feature_enabled('chat') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.conversation_type = 'group'
      and c.visibility = 'public' and c.dissolved_at is null
  ) then
    raise exception 'public group not found' using errcode = '42501';
  end if;
  if chat_private.is_conversation_member(p_room_id) then
    raise exception 'already a member' using errcode = '22023';
  end if;
  select count(*) into v_count
    from public.conversation_members where conversation_id = p_room_id;
  if v_count >= 50 then
    raise exception 'group member limit is 50' using errcode = '22023';
  end if;
  insert into public.conversation_members (conversation_id, profile_id, member_role)
  values (p_room_id, auth.uid(), 'member');
end;
$function$;

revoke all on function public.join_public_room(bigint) from public, anon;
grant execute on function public.join_public_room(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 498：后台群管理 RPC（站管口径，走 my_role()，含二级 PIN 门；未完成
-- 二级 PIN 的管理员会话按成员处理，报 42501 not authorized）。
-- admin_audit_logs.target 是 uuid，放不下 bigint 的 room id，房间级操作
-- 一律 target = null、room_id 写进 detail；针对成员的操作（禁言 / 移出）
-- target 仍放成员 uuid。
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_room(
  p_group_name text,
  p_visibility text default 'private',
  p_member_ids uuid[] default '{}'::uuid[]
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rid bigint;
  v_ids uuid[];
  v_count integer;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not public.site_feature_enabled('chat') then
    raise exception 'chat is currently unavailable';
  end if;
  if p_group_name is null or pg_catalog.char_length(pg_catalog.btrim(p_group_name)) not between 1 and 40 then
    raise exception 'group name must be between 1 and 40 characters' using errcode = '22023';
  end if;
  if coalesce(p_visibility, 'private') not in ('public', 'private') then
    raise exception 'invalid visibility' using errcode = '22023';
  end if;

  -- 后台建群不限好友关系（班级频道用），只要求对方已入班；创建者本人
  -- 单独成群也可以（公开频道先建后加人），上限仍是 50 人。
  select coalesce(pg_catalog.array_agg(distinct x), array[]::uuid[])
    into v_ids
    from pg_catalog.unnest(coalesce(p_member_ids, array[]::uuid[])) x
   where x is not null and x <> auth.uid();
  v_count := coalesce(pg_catalog.cardinality(v_ids), 0);
  if v_count > 49 then
    raise exception 'a group must contain at most 50 members including you' using errcode = '22023';
  end if;
  if exists (
    select 1
      from pg_catalog.unnest(v_ids) requested(id)
      left join public.profiles p on p.id = requested.id and p.joined = true
     where p.id is null
  ) then
    raise exception 'one or more members are unavailable';
  end if;

  insert into public.conversations
    (conversation_type, group_name, created_by, updated_at, visibility)
  values ('group', pg_catalog.btrim(p_group_name), auth.uid(), pg_catalog.now(), coalesce(p_visibility, 'private'))
  returning id into v_rid;

  insert into public.conversation_members (conversation_id, profile_id, member_role)
  values (v_rid, auth.uid(), 'owner');

  insert into public.conversation_members (conversation_id, profile_id, member_role)
  select v_rid, x, 'member' from pg_catalog.unnest(v_ids) x;

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (auth.uid(), 'admin_room_created', null,
    pg_catalog.jsonb_build_object(
      'room_id', v_rid,
      'group_name', pg_catalog.btrim(p_group_name),
      'visibility', coalesce(p_visibility, 'private'),
      'member_count', v_count + 1
    ));
  return v_rid;
end;
$function$;

revoke all on function public.admin_create_room(text, text, uuid[]) from public, anon;
grant execute on function public.admin_create_room(text, text, uuid[]) to authenticated;

create or replace function public.admin_set_room_visibility(p_room_id bigint, p_visibility text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_role text;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if coalesce(p_visibility, '') not in ('public', 'private') then
    raise exception 'invalid visibility' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.conversation_type = 'group'
  ) then
    raise exception 'group not found' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.dissolved_at is not null
  ) then
    raise exception 'group is dissolved' using errcode = '22023';
  end if;
  select member_role into v_actor_role
    from public.conversation_members
   where conversation_id = p_room_id and profile_id = auth.uid();
  if coalesce(public.my_role(), '') not in ('admin', 'super_admin')
     and coalesce(v_actor_role, '') <> 'owner' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.conversations
     set visibility = p_visibility, updated_at = pg_catalog.now()
   where id = p_room_id;
  insert into public.admin_audit_logs (actor, action, target, detail)
  values (auth.uid(), 'admin_room_visibility_changed', null,
    pg_catalog.jsonb_build_object('room_id', p_room_id, 'visibility', p_visibility));
end;
$function$;

revoke all on function public.admin_set_room_visibility(bigint, text) from public, anon;
grant execute on function public.admin_set_room_visibility(bigint, text) to authenticated;

-- 499：解散只软删（置 dissolved_at / dissolved_by），消息与成员行一律保留。
-- 站管或群主可解散；已解散的群再解散报 22023。
create or replace function public.admin_dissolve_room(p_room_id bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_role text;
  v_name text;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_reason is null or pg_catalog.char_length(v_reason) < 8 or pg_catalog.char_length(v_reason) > 500 then
    raise exception 'invalid moderation request' using errcode = '22023';
  end if;
  select c.group_name into v_name
    from public.conversations c
   where c.id = p_room_id and c.conversation_type = 'group';
  if not found then
    raise exception 'group not found' using errcode = '42501';
  end if;
  select member_role into v_actor_role
    from public.conversation_members
   where conversation_id = p_room_id and profile_id = auth.uid();
  if coalesce(public.my_role(), '') not in ('admin', 'super_admin')
     and coalesce(v_actor_role, '') <> 'owner' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.conversations
     set dissolved_at = pg_catalog.now(), dissolved_by = auth.uid(), updated_at = pg_catalog.now()
   where id = p_room_id and dissolved_at is null;
  if not found then
    raise exception 'group is already dissolved' using errcode = '22023';
  end if;
  insert into public.admin_audit_logs (actor, action, target, detail)
  values (auth.uid(), 'admin_room_dissolved', null,
    pg_catalog.jsonb_build_object('room_id', p_room_id, 'group_name', v_name, 'reason', v_reason));
  insert into public.notifications (profile_id, type, title, body, link, is_read)
  select cm.profile_id, 'notice', '群聊已解散',
         '「' || coalesce(v_name, '群聊') || '」已解散，消息已留档备查。',
         null, false
    from public.conversation_members cm
   where cm.conversation_id = p_room_id and cm.profile_id <> auth.uid();
end;
$function$;

revoke all on function public.admin_dissolve_room(bigint, text) from public, anon;
grant execute on function public.admin_dissolve_room(bigint, text) to authenticated;

-- 499 配套：恢复已解散的群（清掉软删标记）。同一批人才有“只软删”的意义。
create or replace function public.admin_restore_room(p_room_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_role text;
  v_name text;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select c.group_name into v_name
    from public.conversations c
   where c.id = p_room_id and c.conversation_type = 'group';
  if not found then
    raise exception 'group not found' using errcode = '42501';
  end if;
  select member_role into v_actor_role
    from public.conversation_members
   where conversation_id = p_room_id and profile_id = auth.uid();
  if coalesce(public.my_role(), '') not in ('admin', 'super_admin')
     and coalesce(v_actor_role, '') <> 'owner' then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.conversations
     set dissolved_at = null, dissolved_by = null, updated_at = pg_catalog.now()
   where id = p_room_id and dissolved_at is not null;
  if not found then
    raise exception 'group is not dissolved' using errcode = '22023';
  end if;
  insert into public.admin_audit_logs (actor, action, target, detail)
  values (auth.uid(), 'admin_room_restored', null,
    pg_catalog.jsonb_build_object('room_id', p_room_id, 'group_name', v_name));
  insert into public.notifications (profile_id, type, title, body, link, is_read)
  select cm.profile_id, 'notice', '群聊已恢复',
         '「' || coalesce(v_name, '群聊') || '」已恢复，可以继续发言。',
         '/chat/' || p_room_id::text, false
    from public.conversation_members cm
   where cm.conversation_id = p_room_id and cm.profile_id <> auth.uid();
end;
$function$;

revoke all on function public.admin_restore_room(bigint) from public, anon;
grant execute on function public.admin_restore_room(bigint) to authenticated;

create or replace function public.admin_room_add_member(p_room_id bigint, p_member_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ids uuid[];
  v_added integer := 0;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.conversation_type = 'group'
  ) then
    raise exception 'group not found' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.dissolved_at is not null
  ) then
    raise exception 'group is dissolved' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.array_agg(distinct x), array[]::uuid[])
    into v_ids from pg_catalog.unnest(coalesce(p_member_ids, array[]::uuid[])) x
   where x is not null;
  if pg_catalog.cardinality(v_ids) = 0 then return 0; end if;
  if exists (
    select 1 from pg_catalog.unnest(v_ids) requested(id)
    left join public.profiles p on p.id = requested.id and p.joined = true
    where p.id is null
  ) then raise exception 'one or more members are unavailable'; end if;
  if (select count(*) from public.conversation_members cm where cm.conversation_id = p_room_id)
      + (select count(*) from pg_catalog.unnest(v_ids) x where not exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = p_room_id and cm.profile_id = x
        )) > 50 then
    raise exception 'group member limit is 50';
  end if;

  insert into public.conversation_members (conversation_id, profile_id, member_role)
  select p_room_id, x, 'member'
    from pg_catalog.unnest(v_ids) x
   where not exists (
     select 1 from public.conversation_members cm
      where cm.conversation_id = p_room_id and cm.profile_id = x
   );
  get diagnostics v_added = row_count;
  update public.conversations set updated_at = pg_catalog.now() where id = p_room_id;
  if v_added > 0 then
    insert into public.admin_audit_logs (actor, action, target, detail)
    values (auth.uid(), 'admin_room_members_added', null,
      pg_catalog.jsonb_build_object('room_id', p_room_id, 'added_count', v_added,
        'member_ids', pg_catalog.to_jsonb(v_ids)));
  end if;
  return v_added;
end;
$function$;

revoke all on function public.admin_room_add_member(bigint, uuid[]) from public, anon;
grant execute on function public.admin_room_add_member(bigint, uuid[]) to authenticated;

create or replace function public.admin_room_remove_member(p_room_id bigint, p_target_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_target_role text;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.conversation_type = 'group'
  ) then
    raise exception 'group not found' using errcode = '42501';
  end if;
  select member_role into v_target_role
    from public.conversation_members
   where conversation_id = p_room_id and profile_id = p_target_profile_id;
  if v_target_role is null then
    raise exception 'member not found in this group' using errcode = '22023';
  end if;
  if v_target_role = 'owner' then
    raise exception 'transfer ownership before removing the group owner' using errcode = '22023';
  end if;
  delete from public.conversation_members
   where conversation_id = p_room_id and profile_id = p_target_profile_id;
  update public.conversations set updated_at = pg_catalog.now() where id = p_room_id;
  insert into public.admin_audit_logs (actor, action, target, detail)
  values (auth.uid(), 'admin_room_member_removed', p_target_profile_id,
    pg_catalog.jsonb_build_object('room_id', p_room_id));
end;
$function$;

revoke all on function public.admin_room_remove_member(bigint, uuid) from public, anon;
grant execute on function public.admin_room_remove_member(bigint, uuid) to authenticated;

-- 498：群级禁言。口径与全站 admin_apply_member_moderation 对齐：
-- 理由 8..500 字、时长 1/24/72/168 小时或永久（null）；只针对普通成员
-- （role='member' 的 profile），不禁管理员；写审计 + 通知被禁言人。
-- 与全站禁言的区别：只禁本群，member_moderation_allows('chat') 不受影响。
create or replace function public.admin_room_mute_member(
  p_room_id bigint,
  p_target_profile_id uuid,
  p_reason text,
  p_duration_hours integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_target_role text;
  v_expires_at timestamptz;
  v_mute_id uuid;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_target_profile_id is null
     or p_target_profile_id = v_actor
     or v_reason is null
     or pg_catalog.char_length(v_reason) < 8
     or pg_catalog.char_length(v_reason) > 500 then
    raise exception 'invalid moderation request' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.conversation_type = 'group'
  ) then
    raise exception 'group not found' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = p_room_id and cm.profile_id = p_target_profile_id
  ) then
    raise exception 'member not found in this group' using errcode = '22023';
  end if;

  select p.role into v_target_role
    from public.profiles p where p.id = p_target_profile_id;
  if not found then
    raise exception 'target member not found' using errcode = '22023';
  end if;
  if v_target_role <> 'member' then
    raise exception 'moderation actions can only target regular members' using errcode = '42501';
  end if;

  if p_duration_hours is not null and p_duration_hours not in (1, 24, 72, 168) then
    raise exception 'unsupported moderation duration' using errcode = '22023';
  end if;
  v_expires_at := case
    when p_duration_hours is null then null
    else pg_catalog.now() + pg_catalog.make_interval(hours => p_duration_hours)
  end;

  -- 同群同人同时只留一条未撤销禁言：先撤销旧的，再插新的。
  update public.chat_room_mutes
     set revoked_at = pg_catalog.now(), revoked_by = v_actor
   where room_id = p_room_id and profile_id = p_target_profile_id and revoked_at is null;

  insert into public.chat_room_mutes (room_id, profile_id, muted_by, reason, expires_at)
  values (p_room_id, p_target_profile_id, v_actor, v_reason, v_expires_at)
  returning id into v_mute_id;

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (v_actor, 'admin_room_mute_applied', p_target_profile_id,
    pg_catalog.jsonb_build_object(
      'room_id', p_room_id, 'mute_id', v_mute_id,
      'duration_hours', p_duration_hours, 'expires_at', v_expires_at,
      'reason', v_reason
    ));

  insert into public.notifications (profile_id, type, title, body, link, is_read)
  values (
    p_target_profile_id, 'notice', '你在群聊中被禁言',
    '处理原因：' || v_reason || E'\n' ||
    case
      when v_expires_at is null then '限制期限：长期，直到管理员手动解除。'
      else '限制截止：' || pg_catalog.to_char(v_expires_at, 'YYYY-MM-DD HH24:MI:SS')
    end,
    '/chat/' || p_room_id::text, false
  );

  return v_mute_id;
end;
$function$;

revoke all on function public.admin_room_mute_member(bigint, uuid, text, integer) from public, anon;
grant execute on function public.admin_room_mute_member(bigint, uuid, text, integer) to authenticated;

create or replace function public.admin_room_unmute_member(p_room_id bigint, p_target_profile_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_revoked integer := 0;
begin
  if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_target_profile_id is null
     or v_reason is null
     or pg_catalog.char_length(v_reason) < 1
     or pg_catalog.char_length(v_reason) > 500 then
    raise exception 'invalid moderation request' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.conversation_type = 'group'
  ) then
    raise exception 'group not found' using errcode = '42501';
  end if;

  update public.chat_room_mutes
     set revoked_at = pg_catalog.now(), revoked_by = v_actor
   where room_id = p_room_id and profile_id = p_target_profile_id and revoked_at is null;
  get diagnostics v_revoked = row_count;
  if v_revoked = 0 then
    raise exception 'member is not muted in this room' using errcode = '22023';
  end if;

  insert into public.admin_audit_logs (actor, action, target, detail)
  values (v_actor, 'admin_room_mute_revoked', p_target_profile_id,
    pg_catalog.jsonb_build_object('room_id', p_room_id, 'reason', v_reason));

  insert into public.notifications (profile_id, type, title, body, link, is_read)
  values (
    p_target_profile_id, 'notice', '群聊禁言已解除',
    '处理原因：' || v_reason,
    '/chat/' || p_room_id::text, false
  );
end;
$function$;

revoke all on function public.admin_room_unmute_member(bigint, uuid, text) from public, anon;
grant execute on function public.admin_room_unmute_member(bigint, uuid, text) to authenticated;

create or replace function public.admin_list_rooms(
  p_include_dissolved boolean default false,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_list jsonb;
  v_total bigint;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select count(*)::bigint into v_total
    from public.conversations c
   where c.conversation_type = 'group'
     and (coalesce(p_include_dissolved, false) or c.dissolved_at is null);

  select pg_catalog.jsonb_agg(item order by last_active desc nulls last, created_ord desc) into v_list
  from (
    select pg_catalog.jsonb_build_object(
        'id', c.id,
        'group_name', c.group_name,
        'visibility', c.visibility,
        'member_count', (
          select count(*) from public.conversation_members cm where cm.conversation_id = c.id),
        'created_by', c.created_by,
        'created_at', c.created_at,
        'dissolved_at', c.dissolved_at,
        'dissolved_by', c.dissolved_by,
        'last_message_at', (
          select pg_catalog.max(m.created_at) from public.messages m where m.conversation_id = c.id)
      ) as item,
      (select pg_catalog.max(m.created_at) from public.messages m where m.conversation_id = c.id) as last_active,
      c.created_at as created_ord
    from public.conversations c
    where c.conversation_type = 'group'
      and (coalesce(p_include_dissolved, false) or c.dissolved_at is null)
    order by last_active desc nulls last, created_ord desc
    limit v_limit offset v_offset
  ) t;

  return pg_catalog.jsonb_build_object(
    'rooms', coalesce(v_list, '[]'::jsonb),
    'total', v_total);
end;
$function$;

revoke all on function public.admin_list_rooms(boolean, integer, integer) from public, anon;
grant execute on function public.admin_list_rooms(boolean, integer, integer) to authenticated;

-- 499 备查：管理员可读任意群（含已解散）的消息原文。撤回过的消息 body
-- 已按 delete_chat_message 同款清空，原文摘要只在 admin_audit_logs 里。
create or replace function public.admin_list_room_messages(
  p_room_id bigint,
  p_limit integer default 50,
  p_before_id bigint default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_list jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.conversations c
    where c.id = p_room_id and c.conversation_type = 'group'
  ) then
    raise exception 'group not found' using errcode = '42501';
  end if;

  select pg_catalog.jsonb_agg(item order by id desc) into v_list
  from (
    select pg_catalog.jsonb_build_object(
        'id', m.id,
        'sender_id', m.sender_id,
        'sender_username', p.username::text,
        'body', m.body,
        'created_at', m.created_at,
        'deleted_at', m.deleted_at,
        'recalled_by', m.recalled_by,
        'recalled_at', m.recalled_at,
        'reply_to_id', m.reply_to_id,
        'forwarded_from_message_id', m.forwarded_from_message_id
      ) as item,
      m.id as id
    from public.messages m
    left join public.profiles p on p.id = m.sender_id
    where m.conversation_id = p_room_id
      and (p_before_id is null or m.id < p_before_id)
    order by m.id desc
    limit v_limit
  ) t;

  return pg_catalog.jsonb_build_object('messages', coalesce(v_list, '[]'::jsonb));
end;
$function$;

revoke all on function public.admin_list_room_messages(bigint, integer, bigint) from public, anon;
grant execute on function public.admin_list_room_messages(bigint, integer, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 500：群消息撤回（管理员版）。delete_chat_message 只许本人撤自己的消息；
-- 本函数另许群主 / 群管 / 站管撤群内任何人的消息。私聊消息不走这里
-- （仍用 delete_chat_message）。行不删：body 清空 + deleted_at +
-- recalled_by/at + 删 reactions；非本人撤回写 admin_audit_logs，含原文
-- 前 200 字摘要备查。解散群里的消息也可撤回（备查清理）。
-- ---------------------------------------------------------------------------
create or replace function public.recall_room_message(p_message_id bigint, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_msg public.messages%rowtype;
  v_room_type text;
  v_actor_role text;
  v_my_role text;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authenticated or not a joined member' using errcode = '42501';
  end if;

  select * into v_msg
    from public.messages m
   where m.id = p_message_id
   for update;
  if not found or v_msg.deleted_at is not null then
    raise exception 'message cannot be withdrawn' using errcode = '42501';
  end if;

  select c.conversation_type into v_room_type
    from public.conversations c where c.id = v_msg.conversation_id;
  if v_room_type is null or v_room_type <> 'group' then
    raise exception 'use delete_chat_message for direct messages' using errcode = '22023';
  end if;
  if not chat_private.is_conversation_member(v_msg.conversation_id) then
    raise exception 'not a group member' using errcode = '42501';
  end if;

  select member_role into v_actor_role
    from public.conversation_members
   where conversation_id = v_msg.conversation_id and profile_id = auth.uid();
  v_my_role := public.my_role();
  if v_msg.sender_id <> auth.uid()
     and coalesce(v_actor_role, '') not in ('owner', 'admin')
     and coalesce(v_my_role, '') not in ('admin', 'super_admin') then
    raise exception 'insufficient permissions' using errcode = '42501';
  end if;

  update public.messages
     set body = '',
         deleted_at = pg_catalog.now(),
         edited_at = null,
         recalled_by = auth.uid(),
         recalled_at = pg_catalog.now()
   where id = p_message_id;

  delete from public.message_reactions
   where message_id = p_message_id;

  if v_msg.sender_id <> auth.uid() then
    insert into public.admin_audit_logs (actor, action, target, detail)
    values (auth.uid(), 'room_message_recalled', v_msg.sender_id,
      pg_catalog.jsonb_build_object(
        'room_id', v_msg.conversation_id,
        'message_id', p_message_id,
        'reason', nullif(pg_catalog.btrim(coalesce(p_reason, '')), ''),
        'excerpt', pg_catalog.left(v_msg.body, 200)
      ));
  end if;
end;
$function$;

revoke all on function public.recall_room_message(bigint, text) from public, anon;
grant execute on function public.recall_room_message(bigint, text) to authenticated;

commit;
