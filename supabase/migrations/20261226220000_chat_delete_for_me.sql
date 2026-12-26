-- 20261226220000_chat_delete_for_me.sql
-- 私聊仅自己删除他人消息（Pingogram 私聊补齐批第 2 项）：
-- 长按别人消息出现"删除（仅自己可见）"，只删自己这边，对方那边还在。
-- 1) 新表 public.message_deletions：(message_id, profile_id) 主键，
--    conversation_id 冗余存一份（列表/会话页直接按会话读自己的删除集，
--    不用跨表 join）；message 撤回/删除时行随之级联消失。
--    只授 select 给 authenticated（客户端直接读自己的行，RLS 只放行
--    profile_id = auth.uid() 的行）；写只走下面的 SECURITY DEFINER
--    RPC，不给客户端直写，不设 update/delete 策略（本批没有取消删除）。
-- 2) 新 RPC public.delete_chat_message_for_me(p_message_id)：
--    仅校验调用方是会话成员（不必是发送方，别人的消息也能删），
--    幂等（on conflict do nothing，重复点不报错）。
-- 回滚：drop function public.delete_chat_message_for_me(bigint);
--      drop table public.message_deletions;（行是"仅自己删除"的记录，
--      删表即恢复显示，消息本体一字未动）。

begin;

create table if not exists public.message_deletions (
  message_id bigint not null references public.messages(id) on delete cascade,
  conversation_id bigint not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  deleted_at timestamptz not null default now(),
  primary key (message_id, profile_id)
);

alter table public.message_deletions enable row level security;
revoke all on table public.message_deletions from public, anon;
grant select on table public.message_deletions to authenticated;

drop policy if exists message_deletions_sel_own on public.message_deletions;
create policy message_deletions_sel_own on public.message_deletions
for select to authenticated
using (profile_id = auth.uid());

create index if not exists message_deletions_profile_conversation_idx
  on public.message_deletions (profile_id, conversation_id);

create or replace function public.delete_chat_message_for_me(p_message_id bigint)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_conversation_id bigint;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'not authenticated or not a joined member' using errcode = '42501';
  end if;

  select m.conversation_id
    into v_conversation_id
    from public.messages m
   where m.id = p_message_id;

  if not found
     or not chat_private.is_conversation_member(v_conversation_id) then
    raise exception 'message cannot be deleted for me' using errcode = '42501';
  end if;

  insert into public.message_deletions (message_id, conversation_id, profile_id)
  values (p_message_id, v_conversation_id, auth.uid())
  on conflict (message_id, profile_id) do nothing;
end;
$$;

revoke execute on function public.delete_chat_message_for_me(bigint) from public;
grant execute on function public.delete_chat_message_for_me(bigint) to authenticated, service_role;

commit;
