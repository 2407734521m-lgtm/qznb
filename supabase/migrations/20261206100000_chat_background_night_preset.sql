-- 私聊壁纸「夜海」预设修复（2026-12-06）
--
-- 背景：前端预设含 night（夜海），但 set_chat_background 的预设白名单
-- 只有 default/sky/lavender/mint/sunset，点「夜海」必然报
-- unsupported chat background。本迁移把 night 加入白名单。
--
-- 其余行为与生产现状保持一致（2026-11-07 用户定，双方共享）：
-- 写入该会话全部成员行、后设置者覆盖；成员/会话成员/功能开关/
-- 长度/图片路径归属校验全部保留。本文件同时把生产已有的双方共享
-- 写入行为同步回仓库迁移，消除 20261107184500 只写本人行的漂移。
-- 回滚：把白名单去掉 'night' 重新 create or replace 即可，不动数据。

create or replace function public.set_chat_background(p_conversation_id bigint, p_background text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_path text;
begin
  if auth.uid() is null
     or not public.is_member()
     or not chat_private.is_conversation_member(p_conversation_id) then
    raise exception 'conversation access denied' using errcode = '42501';
  end if;

  if not public.site_feature_enabled('chat') then
    raise exception 'chat is currently unavailable';
  end if;

  if p_background is null or pg_catalog.char_length(p_background) > 600 then
    raise exception 'invalid chat background';
  end if;

  if p_background like 'image:%' then
    v_path := pg_catalog.substr(p_background, 7);
    if v_path not like p_conversation_id::text || '/' || auth.uid()::text || '/%'
       or pg_catalog.strpos(v_path, '..') > 0 then
      raise exception 'background image is not owned by this conversation member'
        using errcode = '42501';
    end if;
  elsif p_background not in ('default', 'sky', 'lavender', 'mint', 'sunset', 'night') then
    raise exception 'unsupported chat background';
  end if;

  -- 双方共享（2026-11-07 用户定）：写入该会话全部成员行，对方打开会话即同一背景；后设置者覆盖。
  update public.conversation_members
     set chat_background = p_background
   where conversation_id = p_conversation_id;

  if not found then
    raise exception 'conversation member not found' using errcode = '42501';
  end if;
end;
$function$;

revoke all on function public.set_chat_background(bigint, text) from public, anon;
grant execute on function public.set_chat_background(bigint, text) to authenticated;
