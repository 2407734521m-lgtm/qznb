-- 自毁消息硬删（Telegram 式）：after_read 过期行真删，不留墓碑。
--
-- 背景：§11 的自毁只做到软删——cleanup_expired_messages 把过期行
-- 置 deleted_at，不清 body；撤回才清 body。官方 Telegram 的秘密聊天
-- TTL 是服务端到点删整行（messageOwner.destroyTime 到点即删）。
-- 本迁移新开一个最小 RPC，只删 after_read 会话里已过期、未撤回的行，
-- 连同 reactions / message_deletions 里的关联行；timed 消息的清理路径
-- （cleanup_expired_messages）一字不动，网站 timed 消息继续走它。
--
-- 边界（见 PROGRESS.md §12.5）：
-- 只删当前 disappearing_mode='after_read' 的会话里的行；开关关闭后
-- 已武装的消息仍走软删路径，不硬删。
-- 只删 deleted_at is null 的行；已撤回的占位行不动。
-- 没有服务端定时清扫：本 RPC 只在客户端到点（scheduleExpiryCheck）
-- 与加载时（首屏发现过期行）调；没人打开会话就没人触发，过期行留到
-- 下次加载时过滤 + 补删（与 cleanup 同款触发方式）。
-- 外键已核实：所有引用 messages(id) 的外键都是 ON DELETE CASCADE
-- （chat_message_mentions / chat_room_reads / message_deletions /
-- message_reactions）或 ON DELETE SET NULL（conversation_members
-- last_read/last_receipt、messages.reply_to_id /
-- forwarded_from_message_id），硬删不会被拦；RPC 里仍显式先删
-- reactions / deletions 两表，让意图可见。
--
-- 鉴权：照抄 cleanup_expired_messages——auth.uid() 非空 +
-- public.is_member() + chat_private.is_conversation_member()。
-- 授权：EXECUTE 只授 authenticated + service_role，PUBLIC revoke。
--
-- 回滚：drop function public.hard_delete_expired_self_destruct_messages(bigint)。
-- 客户端在硬删失败时自动退回软删路径（cleanup_expired_messages），
-- 删了本函数只会回到 §11 的软删形态，不丢数据、不影响 timed。
begin;

create or replace function public.hard_delete_expired_self_destruct_messages(
  p_conversation_id bigint default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_ids bigint[];
  v_count bigint := 0;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'conversation access denied' using errcode = '42501';
  end if;

  select array_agg(m.id)
    into v_ids
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
   where m.deleted_at is null
     and m.expires_at is not null
     and m.expires_at <= now()
     and c.disappearing_mode = 'after_read'
     and (p_conversation_id is null or m.conversation_id = p_conversation_id)
     and chat_private.is_conversation_member(m.conversation_id);

  if v_ids is null or coalesce(array_length(v_ids, 1), 0) = 0 then
    return 0;
  end if;

  -- Reactions / per-user deletions reference these rows; the FKs are
  -- ON DELETE CASCADE, but delete explicitly so the intent is visible
  -- and the counts stay right even if a constraint changes.
  delete from public.message_reactions where message_id = any (v_ids);
  delete from public.message_deletions where message_id = any (v_ids);
  delete from public.messages where id = any (v_ids);
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.hard_delete_expired_self_destruct_messages(bigint) from public;
grant execute on function public.hard_delete_expired_self_destruct_messages(bigint) to authenticated, service_role;

commit;
