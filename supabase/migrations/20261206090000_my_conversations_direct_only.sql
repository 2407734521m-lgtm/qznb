-- Migration: restrict my_conversations() to direct conversations only.
--
-- Why: my_conversations() joined peer members without filtering
-- conversation_type, so group conversations leaked into the direct list
-- (one row per peer). The client merges this with my_group_conversations(),
-- producing duplicate conversation_id rows (duplicate React keys, group
-- chats rendered with a member's name/avatar).
--
-- Rollback: remove the condition
--   and c.conversation_type = 'direct'
-- from the WHERE clause below, then reapply this function definition.
-- No table data or schema is changed.

create or replace function public.my_conversations()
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
    and c.conversation_type = 'direct'
  order by mine.pinned_at desc nulls last,
           coalesce(latest.created_at, c.created_at) desc;
$function$;

revoke all on function public.my_conversations() from public, anon;
grant execute on function public.my_conversations() to authenticated;
