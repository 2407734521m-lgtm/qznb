-- Run against a disposable LOCAL database after the migration, never production.
-- B-F3 回归：mark_conversation_read(p_conversation_id, p_send_receipt)
-- 必须始终清调用者未读（last_read_message_id），只在“调用方参数 AND 账号偏好”
-- 均为真时才写回执位（last_receipt_message_id）。
begin;
set local role service_role;

do $test$
declare
  me uuid := '11111111-1111-1111-1111-111111111111';
  peer uuid := '22222222-2222-2222-2222-222222222222';
  v_read bigint;
  v_receipt bigint;
begin
  insert into public.conversation_members(conversation_id, profile_id, last_read_message_id, last_receipt_message_id)
    values (1, me, 0, 0), (1, peer, 0, 0);
  insert into public.messages(id, conversation_id, sender_id, created_at)
    values (1, 1, peer, now()), (2, 1, peer, now()), (3, 1, peer, now());

  -- 情况 A：偏好开（默认）+ 不传参（老调用方）：未读清、回执写。
  v_read := public.mark_conversation_read(1);
  assert v_read = 3, 'case A: returns last read id 3';
  select last_read_message_id, last_receipt_message_id into v_read, v_receipt
    from public.conversation_members where conversation_id = 1 and profile_id = me;
  assert v_read = 3, 'case A: last_read advances to 3';
  assert v_receipt = 3, 'case A: receipt advances to 3';

  -- 情况 B：偏好关：未读照常清、回执不动。
  insert into public.messages(id, conversation_id, sender_id, created_at)
    values (4, 1, peer, now());
  insert into public.profile_notification_preferences(profile_id, preferences)
    values (me, '{"chat":{"sendReadReceipts":false}}'::jsonb)
    on conflict (profile_id) do update set preferences = excluded.preferences;
  v_read := public.mark_conversation_read(1);
  assert v_read = 4, 'case B: returns last read id 4';
  select last_read_message_id, last_receipt_message_id into v_read, v_receipt
    from public.conversation_members where conversation_id = 1 and profile_id = me;
  assert v_read = 4, 'case B: last_read advances to 4 even with receipts off';
  assert v_receipt = 3, 'case B: receipt stays at 3 with receipts off';

  -- 情况 C：偏好开但调用方传 false（关开关后立即打开聊天的竞态）：
  -- 未读清、回执不动。
  insert into public.messages(id, conversation_id, sender_id, created_at)
    values (5, 1, peer, now());
  update public.profile_notification_preferences
     set preferences = '{"chat":{"sendReadReceipts":true}}'::jsonb where profile_id = me;
  v_read := public.mark_conversation_read(1, false);
  assert v_read = 5, 'case C: returns last read id 5';
  select last_read_message_id, last_receipt_message_id into v_read, v_receipt
    from public.conversation_members where conversation_id = 1 and profile_id = me;
  assert v_read = 5, 'case C: last_read advances to 5';
  assert v_receipt = 3, 'case C: caller false withholds receipt even with stored pref on';

  -- 情况 D：偏好关但调用方传 true（旧客户端/脏缓存不能绕过用户开关）：
  -- 未读清、回执不动。
  insert into public.messages(id, conversation_id, sender_id, created_at)
    values (6, 1, peer, now());
  update public.profile_notification_preferences
     set preferences = '{"chat":{"sendReadReceipts":false}}'::jsonb where profile_id = me;
  v_read := public.mark_conversation_read(1, true);
  assert v_read = 6, 'case D: returns last read id 6';
  select last_read_message_id, last_receipt_message_id into v_read, v_receipt
    from public.conversation_members where conversation_id = 1 and profile_id = me;
  assert v_read = 6, 'case D: last_read advances to 6';
  assert v_receipt = 3, 'case D: stored pref off withholds receipt even with caller true';

  -- 情况 E：偏好开 + 调用方传 true：回执恢复写。
  insert into public.messages(id, conversation_id, sender_id, created_at)
    values (7, 1, peer, now());
  update public.profile_notification_preferences
     set preferences = '{"chat":{"sendReadReceipts":true}}'::jsonb where profile_id = me;
  v_read := public.mark_conversation_read(1, true);
  assert v_read = 7, 'case E: returns last read id 7';
  select last_read_message_id, last_receipt_message_id into v_read, v_receipt
    from public.conversation_members where conversation_id = 1 and profile_id = me;
  assert v_read = 7, 'case E: last_read advances to 7';
  assert v_receipt = 7, 'case E: receipt advances to 7 when both are on';
end;
$test$;
rollback;
