-- 私信 C 批：会话置顶/免打扰、已隐藏管理列表、会话内搜索（2026-12-06 用户点选一起做）。
-- 全部为加列/加函数 + 两个列表函数加返回列，纯增量，不改写既有消息数据。
-- 免打扰语义：消息照常接收、未读照常累计；前端 Dock 红点与新消息岛提醒排除 muted 会话
-- （私信提醒本就由 my_conversations 的 unread_count 驱动，无服务端通知行需拦截）。
-- 回滚：drop function set_conversation_pin/set_conversation_mute/my_hidden_conversations/
-- search_conversation_messages；drop column pinned_at/muted；my_conversations 用
-- 20261116125957 定义、my_group_conversations 用 20261116140000 定义 create or replace 还原
-- （改返回列需先 drop function）。
begin;

alter table public.conversation_members
  add column if not exists pinned_at timestamptz,
  add column if not exists muted boolean not null default false;

comment on column public.conversation_members.pinned_at is
  'Per-member pin time for the inbox list; null means not pinned.';
comment on column public.conversation_members.muted is
  'Per-member mute: messages still arrive and unread still counts, but Dock dot and island alerts skip muted conversations.';

create or replace function public.set_conversation_pin(
  p_conversation_id bigint,
  p_pinned boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authenticated or not a joined member' using errcode = '42501';
  end if;
  if p_conversation_id is null or p_pinned is null then
    raise exception 'invalid argument' using errcode = '22023';
  end if;
  if not public.site_feature_enabled('chat') then
    raise exception 'chat is currently unavailable';
  end if;
  if not chat_private.is_conversation_member(p_conversation_id) then
    raise exception 'conversation access denied' using errcode = '42501';
  end if;

  update public.conversation_members
     set pinned_at = case when p_pinned then pg_catalog.now() else null end
   where conversation_id = p_conversation_id
     and profile_id = auth.uid();
end;
$function$;

revoke all on function public.set_conversation_pin(bigint, boolean) from public, anon;
grant execute on function public.set_conversation_pin(bigint, boolean) to authenticated;

create or replace function public.set_conversation_mute(
  p_conversation_id bigint,
  p_muted boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authenticated or not a joined member' using errcode = '42501';
  end if;
  if p_conversation_id is null or p_muted is null then
    raise exception 'invalid argument' using errcode = '22023';
  end if;
  if not public.site_feature_enabled('chat') then
    raise exception 'chat is currently unavailable';
  end if;
  if not chat_private.is_conversation_member(p_conversation_id) then
    raise exception 'conversation access denied' using errcode = '42501';
  end if;

  update public.conversation_members
     set muted = p_muted
   where conversation_id = p_conversation_id
     and profile_id = auth.uid();
end;
$function$;

revoke all on function public.set_conversation_mute(bigint, boolean) from public, anon;
grant execute on function public.set_conversation_mute(bigint, boolean) to authenticated;

-- my_conversations: same as 20261116125957 plus pinned_at/muted columns and pin-first ordering.
drop function if exists public.my_conversations();
create function public.my_conversations()
returns table (
  conversation_id bigint,
  conversation_created_at timestamptz,
  other_profile_id uuid,
  username text,
  display_name text,
  avatar_path text,
  last_message_id bigint,
  last_message_body text,
  last_message_at timestamptz,
  last_message_sender_id uuid,
  last_message_deleted boolean,
  unread_count bigint,
  other_last_read_message_id bigint,
  pinned_at timestamptz,
  muted boolean
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    mine.conversation_id,
    c.created_at,
    peer.profile_id,
    p.username::text,
    case when pr.show_name then p.display_name else null end,
    case when pr.show_avatar then p.avatar_path else null end,
    latest.id,
    case when latest.deleted_at is null then latest.body else null end,
    latest.created_at,
    latest.sender_id,
    coalesce(latest.deleted_at is not null, false),
    (
      select count(*)::bigint
      from public.messages incoming
      where incoming.conversation_id = mine.conversation_id
        and incoming.sender_id <> auth.uid()
        and incoming.deleted_at is null
        and incoming.id > coalesce(mine.last_read_message_id, 0)
    ),
    peer.last_receipt_message_id,
    mine.pinned_at,
    mine.muted
  from public.conversation_members mine
  join public.conversation_members peer
    on peer.conversation_id = mine.conversation_id
   and peer.profile_id <> mine.profile_id
  join public.conversations c
    on c.id = mine.conversation_id
  join public.profiles p
    on p.id = peer.profile_id
   and p.joined = true
  join public.profile_privacy pr
    on pr.profile_id = p.id
  left join lateral (
    select m.id, m.body, m.created_at, m.sender_id, m.deleted_at
    from public.messages m
    where m.conversation_id = mine.conversation_id
    order by m.id desc
    limit 1
  ) latest on true
  where auth.uid() is not null
    and public.is_member()
    and public.site_feature_enabled('chat')
    and mine.profile_id = auth.uid()
    and chat_private.is_conversation_member(mine.conversation_id)
    and not exists (
      select 1
      from public.conversation_hides h
      where h.profile_id = auth.uid()
        and h.conversation_id = mine.conversation_id
    )
  order by mine.pinned_at desc nulls last,
           coalesce(latest.created_at, c.created_at) desc;
$function$;

revoke all on function public.my_conversations() from public, anon;
grant execute on function public.my_conversations() to authenticated;

-- my_group_conversations: same as 20261116140000 plus pinned_at/muted and pin-first ordering.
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
  muted boolean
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
         mine.muted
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

-- 已隐藏管理：列出本人隐藏的会话（恢复走既有 unhide_conversation）。
create or replace function public.my_hidden_conversations()
returns table (
  conversation_id bigint,
  is_group boolean,
  title text,
  avatar_path text,
  hidden_at timestamptz,
  last_message_body text,
  last_message_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select h.conversation_id,
         false,
         case when pr.show_name then p.display_name else p.username::text end,
         case when pr.show_avatar then p.avatar_path else null end,
         h.hidden_at,
         case when latest.deleted_at is null then latest.body else null end,
         latest.created_at
    from public.conversation_hides h
    join public.conversations c
      on c.id = h.conversation_id
     and c.conversation_type = 'direct'
    join public.conversation_members peer
      on peer.conversation_id = h.conversation_id
     and peer.profile_id <> auth.uid()
    join public.profiles p
      on p.id = peer.profile_id
     and p.joined = true
    join public.profile_privacy pr
      on pr.profile_id = p.id
    left join lateral (
      select m.body, m.created_at, m.deleted_at
        from public.messages m
       where m.conversation_id = h.conversation_id
       order by m.id desc limit 1
    ) latest on true
   where auth.uid() is not null
     and public.is_member()
     and public.site_feature_enabled('chat')
     and h.profile_id = auth.uid()
     and chat_private.is_conversation_member(h.conversation_id)
  union all
  select h.conversation_id,
         true,
         c.group_name,
         c.group_avatar_path,
         h.hidden_at,
         case when latest.deleted_at is null then latest.body else null end,
         latest.created_at
    from public.conversation_hides h
    join public.conversations c
      on c.id = h.conversation_id
     and c.conversation_type = 'group'
    left join lateral (
      select m.body, m.created_at, m.deleted_at
        from public.messages m
       where m.conversation_id = h.conversation_id
       order by m.id desc limit 1
    ) latest on true
   where auth.uid() is not null
     and public.is_member()
     and public.site_feature_enabled('chat')
     and h.profile_id = auth.uid()
     and chat_private.is_conversation_member(h.conversation_id)
   order by hidden_at desc;
$function$;

revoke all on function public.my_hidden_conversations() from public, anon;
grant execute on function public.my_hidden_conversations() to authenticated;

-- 会话内搜索：成员校验后按正文匹配，返回定位所需字段。
create or replace function public.search_conversation_messages(
  p_conversation_id bigint,
  p_query text,
  p_limit integer default 30
)
returns table (
  message_id bigint,
  body text,
  sender_id uuid,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_query text := pg_catalog.btrim(coalesce(p_query, ''));
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authenticated or not a joined member' using errcode = '42501';
  end if;
  if p_conversation_id is null or v_query = '' then
    raise exception 'invalid argument' using errcode = '22023';
  end if;
  if not public.site_feature_enabled('chat') then
    raise exception 'chat is currently unavailable';
  end if;
  if not chat_private.is_conversation_member(p_conversation_id) then
    raise exception 'conversation access denied' using errcode = '42501';
  end if;

  return query
    select m.id, m.body, m.sender_id, m.created_at
      from public.messages m
     where m.conversation_id = p_conversation_id
       and m.deleted_at is null
       and m.body ilike '%' || v_query || '%'
     order by m.id desc
     limit v_limit;
end;
$function$;

revoke all on function public.search_conversation_messages(bigint, text, integer) from public, anon;
grant execute on function public.search_conversation_messages(bigint, text, integer) to authenticated;

commit;
