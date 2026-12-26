-- 自毁消息（Telegram 式）：after_read 倒计时可设，不再写死 30 秒。
--
-- 背景：网站的消失消息已有 after_read / timed 两档（迁移
-- 20261116235500、20261117142303），但 after_read 的倒计时在
-- mark_conversation_read 里写死 `now() + interval '30 seconds'`，
-- set_disappearing_mode 接到 after_read 时直接把秒数置 null，
-- CHECK 约束也只允许 timed 存秒数。本迁移只改这三处，让 after_read
-- 的秒数可设 1..604800（1 秒～1 周），空 = 沿用默认 30 秒。
--
-- 兼容：网站现有调用不受影响——网站设 after_read 时不传秒数
-- （null），仍按 30 秒走；timed 的 30..2592000 校验一字不动；
-- 已开启 after_read 的会话（秒数 null）继续按 30 秒走，无需回填。
-- 触发器 messages_disappearing_insert 只处理 timed，不动。
-- 读后起算、群聊等所有其他收件人读完才起算、关闭后已开始倒计时的
-- 消息继续按各自 expires_at 到期，均沿用现有逻辑，只改时长来源。
--
-- 删除仍是现有链路：expires_at 到了由 cleanup_expired_messages
-- 置 deleted_at（与撤回同一软删形态），客户端过滤 + 补调该 RPC；
-- 不新开删除路径、不新表。
--
-- 回滚：把下面三处恢复成迁移前定义（set_disappearing_mode /
-- mark_conversation_read 的旧函数体见迁移 20261117142303 与
-- 20261212191000，约束恢复成 timed-only 的旧 CHECK）。
begin;

-- 1. 约束：after_read 允许存秒数（1..604800，空 = 30 秒默认）。
alter table public.conversations
  drop constraint if exists conversations_disappearing_seconds_check;
alter table public.conversations
  add constraint conversations_disappearing_seconds_check check (
    (disappearing_mode = 'timed' and disappearing_seconds is not null
      and disappearing_seconds >= 30 and disappearing_seconds <= 2592000)
    or (disappearing_mode = 'after_read'
      and (disappearing_seconds is null
        or (disappearing_seconds >= 1 and disappearing_seconds <= 604800)))
    or (disappearing_mode = 'off' and disappearing_seconds is null)
  );

-- 2. set_disappearing_mode：after_read 接受秒数（空 = 默认 30 秒）。
create or replace function public.set_disappearing_mode(
  p_conversation_id bigint,
  p_mode text,
  p_seconds integer default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_mode is null or p_mode not in ('off', 'after_read', 'timed') then
    raise exception 'unknown disappearing mode: %', p_mode;
  end if;

  if p_mode = 'timed'
     and (p_seconds is null or p_seconds < 30 or p_seconds > 2592000) then
    raise exception 'timed disappearing needs 30..2592000 seconds';
  end if;

  -- 自毁（after_read）：计时 1 秒～1 周；不传秒数时沿用默认 30 秒。
  if p_mode = 'after_read'
     and p_seconds is not null
     and (p_seconds < 1 or p_seconds > 604800) then
    raise exception 'after_read disappearing needs 1..604800 seconds';
  end if;

  if auth.uid() is null
     or not public.is_member()
     or not chat_private.is_conversation_member(p_conversation_id) then
    raise exception 'conversation access denied' using errcode = '42501';
  end if;

  if not public.site_feature_enabled('chat') then
    raise exception 'chat is currently unavailable';
  end if;

  update public.conversations
     set disappearing_mode = p_mode,
         disappearing_seconds = case
           when p_mode in ('timed', 'after_read') then p_seconds
           else null
         end,
         disappearing_started_at = case when p_mode = 'off' then null else now() end
   where id = p_conversation_id;

  return p_mode;
end;
$function$;

revoke all on function public.set_disappearing_mode(bigint, text, integer) from public, anon;
grant execute on function public.set_disappearing_mode(bigint, text, integer) to authenticated;

-- 3. mark_conversation_read：读后倒计时改用会话配置的秒数（空 = 30 秒）。
-- 其余一字不动（签名、回执 AND 逻辑、群聊等所有其他收件人读完才起算）。
create or replace function public.mark_conversation_read(p_conversation_id bigint, p_send_receipt boolean DEFAULT true)
returns bigint
language plpgsql
security definer
set search_path = ''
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
     set expires_at = now() + pg_catalog.make_interval(secs => coalesce(c.disappearing_seconds, 30))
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

revoke all on function public.mark_conversation_read(bigint, boolean) from public, anon;
grant execute on function public.mark_conversation_read(bigint, boolean) to authenticated;

commit;
