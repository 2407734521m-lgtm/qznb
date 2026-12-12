-- B-F3：mark_conversation_read 增加 p_send_receipt 显式开关（默认 true，老调用方行为不变）。
--
-- 背景：服务端自 20261107060354 起就按账号偏好
-- profile_notification_preferences.preferences -> chat -> sendReadReceipts
-- 决定是否写 last_receipt_message_id（对方可见的回执），而未读清零
-- （last_read_message_id）始终执行，两者早已分离。审计 F3 称“开关是假功能”
-- 并不准确：稳态下关开关确实不发回执，生产库实测的函数定义与
-- 20261117142303 一致。但开关写入云端有约 300ms 防抖 + 网络往返，
-- 用户关开关后立即打开聊天，RPC 可能读到旧的 true 而漏发一次回执。
-- 本迁移加一个调用方参数，与库里存的开关做 AND：任一为 false 都不写回执位，
-- 未读照常清零。前端 Chat / Friends 调用时传入本地最新偏好值，堵住这条竞态。
--
-- 回滚：重跑 supabase/migrations/20261117142303_fix_disappearing_messages_scope.sql
-- 中的单参版定义即可（函数签名恢复为 mark_conversation_read(bigint)，
-- 本次新增的 p_send_receipt 参数随之消失；前端随之上线前不传该参数）。
begin;

-- 新签名带默认参数，老调用方（只传 p_conversation_id）仍能解析到新函数；
-- 先删旧的单参重载，避免库里同时留两个 mark_conversation_read。
drop function if exists public.mark_conversation_read(bigint);

create or replace function public.mark_conversation_read(p_conversation_id bigint, p_send_receipt boolean default true)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_last_message_id bigint;
  v_saved_message_id bigint;
  v_send_read_receipts boolean := true;
begin
  if auth.uid() is null
     or not public.is_member()
     or not chat_private.is_conversation_member(p_conversation_id) then
    raise exception 'conversation access denied' using errcode = '42501';
  end if;

  if not public.site_feature_enabled('chat') then
    raise exception 'chat is currently unavailable';
  end if;

  select coalesce(
    p.preferences #> '{chat,sendReadReceipts}' <> 'false'::jsonb,
    true
  )
    into v_send_read_receipts
    from public.profile_notification_preferences p
   where p.profile_id = auth.uid();
  -- 调用方参数与库里存的开关做 AND，任一为 false 都不发回执：
  -- 库里开关关着时，旧客户端/脏缓存传 true 也绕不过用户开关；
  -- 调用方传 false 时，云端还没同步到的旧 true 也不会漏发一次回执。
  v_send_read_receipts := coalesce(p_send_receipt, true) and coalesce(v_send_read_receipts, true);

  select max(m.id)
    into v_last_message_id
    from public.messages m
   where m.conversation_id = p_conversation_id;

  if v_last_message_id is null then
    select cm.last_read_message_id
      into v_saved_message_id
      from public.conversation_members cm
     where cm.conversation_id = p_conversation_id
       and cm.profile_id = auth.uid();
    return v_saved_message_id;
  end if;

  -- 未读清零（last_read_message_id）始终执行，与回执开关无关；
  -- 回执位（last_receipt_message_id）只在 v_send_read_receipts 为真时推进。
  update public.conversation_members cm
     set last_read_message_id = greatest(coalesce(cm.last_read_message_id, 0), v_last_message_id),
         last_receipt_message_id = case
           when v_send_read_receipts
             then greatest(coalesce(cm.last_receipt_message_id, 0), v_last_message_id)
           else cm.last_receipt_message_id
         end
   where cm.conversation_id = p_conversation_id
     and cm.profile_id = auth.uid()
     and (
       coalesce(cm.last_read_message_id, 0) < v_last_message_id
       or (v_send_read_receipts and coalesce(cm.last_read_message_id, 0) < v_last_message_id)
     )
  returning cm.last_read_message_id into v_saved_message_id;

  if v_saved_message_id is null then
    select cm.last_read_message_id
      into v_saved_message_id
      from public.conversation_members cm
     where cm.conversation_id = p_conversation_id
       and cm.profile_id = auth.uid();
  end if;

  update public.messages m
     set expires_at = now() + interval '30 seconds'
    from public.conversations c
   where m.conversation_id = p_conversation_id
     and m.sender_id <> auth.uid()
     and m.deleted_at is null
     and m.expires_at is null
     and c.id = p_conversation_id
     and c.disappearing_mode = 'after_read'
     and c.disappearing_started_at is not null
     and m.created_at >= c.disappearing_started_at
     and not exists (
       select 1
       from public.conversation_members rcpt
       where rcpt.conversation_id = p_conversation_id
         and rcpt.profile_id <> m.sender_id
         and rcpt.profile_id <> auth.uid()
         and coalesce(rcpt.last_read_message_id, 0) < m.id
     );

  return v_saved_message_id;
end;
$function$;

comment on function public.mark_conversation_read(bigint, boolean) is
  '标记会话已读：始终推进调用者 last_read_message_id（清未读）；仅当调用方传入的 p_send_receipt 与账号偏好 chat.sendReadReceipts 均为真时才推进 last_receipt_message_id（发回执）。';

revoke all on function public.mark_conversation_read(bigint, boolean) from public, anon;
grant execute on function public.mark_conversation_read(bigint, boolean) to authenticated;

commit;
