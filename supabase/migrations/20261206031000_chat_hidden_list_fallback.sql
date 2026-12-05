-- 已隐藏列表兜底：对方未入班或缺隐私行时也列出隐藏会话（标题回退「同学」），
-- 避免隐藏后无入口恢复。仅替换 my_hidden_conversations 的 direct 分支连接方式。
begin;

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
         coalesce(case when pr.show_name then p.display_name end, p.username::text, '同学'),
         case when pr.show_avatar then p.avatar_path else null end,
         h.hidden_at,
         case when latest.deleted_at is null then latest.body else null end,
         latest.created_at
    from public.conversation_hides h
    join public.conversations c
      on c.id = h.conversation_id
     and c.conversation_type = 'direct'
    left join public.conversation_members peer
      on peer.conversation_id = h.conversation_id
     and peer.profile_id <> auth.uid()
    left join public.profiles p
      on p.id = peer.profile_id
    left join public.profile_privacy pr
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

commit;
