-- 审计第 7 批：P2 安全/数据（C-02 / C-06 / C-07 / C-11 / C-13）
--
-- 核实结论（2026-12-20，生产库只读复核）：
-- - C-02：list_time_capsules / read_time_capsule RPC 与列级收紧生产已有，本批只补 tc_sel 的 open_at 门控。
-- - C-06：admin_send_member_message 生产已是仅 super_admin；本批收紧
--   admin_send_notification_campaign 的定向（指定收件人）路径；全体广播仍允许管理员。
-- - C-09：g_sel 留现状（公开墙），仅前端加“所有人可见”标注，不改库。
-- - C-12：假阳性。love_wall_posts 用 status 列（隐藏态 status='hidden'），生产
--   guest_api_private.love_wall_media_public_readable 已要求 status='published'，不改库。
-- - C-07 新增 admin_list_notifications / admin_set_notification_read；C-11 改两处外键；
--   C-13 新增三个带服务端审计的彻底删除 RPC。
-- 回滚：见 goals/qianzhi-pw/hidden_files/audit-batch7-pre-backup.sql。

-- ============ C-02：tc_sel 加 open_at 门控（作者 / 管理员豁免） ============
drop policy if exists tc_sel on public.time_capsules;
create policy tc_sel on public.time_capsules for select using (
  ((is_public = true) or (auth.uid() = author_id) or (my_role() = any (array['admin'::text, 'super_admin'::text])))
  and ((open_at <= current_date) or (auth.uid() = author_id) or (my_role() = any (array['admin'::text, 'super_admin'::text])))
  and ((hidden_at is null) or (auth.uid() = author_id) or (my_role() = any (array['admin'::text, 'super_admin'::text])))
  and ((deleted_at is null) or (auth.uid() = author_id) or (my_role() = any (array['admin'::text, 'super_admin'::text])))
);

-- ============ C-06：admin_send_notification_campaign 定向发送仅超管 ============
create or replace function public.admin_send_notification_campaign(p_title text, p_body text, p_link text default null::text, p_recipient_ids uuid[] default null::uuid[])
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_ids uuid[];
  v_count integer;
  v_sent integer;
  v_link text := nullif(pg_catalog.btrim(p_link), '');
begin
  if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  -- 审计第 7 批（C-06）：指定收件人的定向发送仅超级管理员；全体广播仍允许管理员。
  if p_recipient_ids is not null and coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'targeted notification requires super administrator' using errcode = '42501';
  end if;

  if p_title is null or pg_catalog.char_length(pg_catalog.btrim(p_title)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_title)) > 120
     or p_body is null or pg_catalog.char_length(pg_catalog.btrim(p_body)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_body)) > 2000
     or (v_link is not null and (
       pg_catalog.char_length(v_link) > 300
       or pg_catalog.left(v_link, 1) <> '/'
       or pg_catalog.left(v_link, 2) = '//'
     )) then
    raise exception 'invalid notification content or link';
  end if;

  if (
    select count(*) from public.admin_audit_logs l
    where l.actor = v_actor
      and l.action = 'notification_campaign_sent'
      and l.created_at >= pg_catalog.now() - interval '1 hour'
  ) >= 20 then
    raise exception 'notification campaign rate limit reached';
  end if;

  if p_recipient_ids is null then
    select count(*)::integer into v_count
      from public.profiles p
     where p.joined = true;
    if v_count > 1000 then
      raise exception 'joined member count exceeds 1000; use selected batches';
    end if;
    select array_agg(p.id order by p.created_at desc)
      into v_ids
      from public.profiles p
     where p.joined = true;
  else
    if cardinality(p_recipient_ids) < 1 or cardinality(p_recipient_ids) > 100 then
      raise exception 'selected recipient count must be 1 to 100';
    end if;

    select array_agg(distinct x.id)
      into v_ids
      from unnest(p_recipient_ids) as x(id);

    if coalesce(cardinality(v_ids), 0) <> (
      select count(*) from public.profiles p
      where p.id = any(v_ids) and p.joined = true
    ) then
      raise exception 'one or more recipients are unavailable or not joined';
    end if;
  end if;

  v_count := coalesce(cardinality(v_ids), 0);
  if v_count < 1 then
    raise exception 'no eligible recipients';
  end if;
  if v_count > 1000 then
    raise exception 'recipient limit exceeded';
  end if;

  insert into public.notifications(profile_id, type, title, body, link)
  select
    x.id,
    'notice',
    pg_catalog.btrim(p_title),
    pg_catalog.btrim(p_body),
    coalesce(v_link, '/me/notifications')
  from unnest(v_ids) as x(id);

  get diagnostics v_sent = row_count;

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    v_actor,
    'notification_campaign_sent',
    pg_catalog.jsonb_build_object(
      'recipient_count', v_sent,
      'title', pg_catalog.btrim(p_title),
      'scope', case when p_recipient_ids is null then 'all_joined' else 'selected' end
    )
  );

  return v_sent;
end;
$function$;

-- ============ C-07：管理员全站通知聚合读取 + 标记已读 ============
create or replace function public.admin_list_notifications(p_limit integer default 200, p_offset integer default 0)
returns table (
  id bigint,
  profile_id uuid,
  type text,
  title text,
  body text,
  link text,
  is_read boolean,
  created_at timestamp with time zone
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  return query
  select n.id, n.profile_id, n.type, n.title, n.body, n.link, n.is_read, n.created_at
    from public.notifications n
   order by n.created_at desc
   limit least(coalesce(p_limit, 200), 500)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

revoke all on function public.admin_list_notifications(integer, integer) from public;
grant execute on function public.admin_list_notifications(integer, integer) to authenticated;

create or replace function public.admin_set_notification_read(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_found boolean;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  update public.notifications
     set is_read = true
   where id = p_id
  returning true into v_found;

  return coalesce(v_found, false);
end;
$function$;

revoke all on function public.admin_set_notification_read(bigint) from public;
grant execute on function public.admin_set_notification_read(bigint) to authenticated;

-- ============ C-11：删号不再被两处无级联外键阻塞 ============
alter table public.admin_broadcasts drop constraint admin_broadcasts_created_by_fkey;
alter table public.admin_broadcasts
  add constraint admin_broadcasts_created_by_fkey
  foreign key (created_by) references public.profiles(id) on delete set null;

-- admin_nudges.sent_by 原为 NOT NULL，SET NULL 前先放开可空（代码中无处依赖其非空）。
alter table public.admin_nudges alter column sent_by drop not null;
alter table public.admin_nudges drop constraint admin_nudges_sent_by_fkey;
alter table public.admin_nudges
  add constraint admin_nudges_sent_by_fkey
  foreign key (sent_by) references auth.users(id) on delete set null;

-- ============ C-13：彻底删除走带服务端审计的 RPC（删除与审计同一事务） ============
create or replace function public.admin_purge_post(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_author uuid;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  select author_id into v_author from public.posts where id = p_id;
  if not found then
    return false;
  end if;

  -- comments / post_likes / post_impression_polls 均 ON DELETE CASCADE，随帖子一并删除。
  delete from public.posts where id = p_id;

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    auth.uid(),
    'post_purge',
    pg_catalog.jsonb_build_object('id', p_id, 'author_id', v_author)
  );

  return true;
end;
$function$;

revoke all on function public.admin_purge_post(bigint) from public;
grant execute on function public.admin_purge_post(bigint) to authenticated;

create or replace function public.admin_purge_comment(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_author uuid;
  v_post bigint;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  select author_id, post_id into v_author, v_post from public.comments where id = p_id;
  if not found then
    return false;
  end if;

  delete from public.comments where id = p_id;

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    auth.uid(),
    'comment_purge',
    pg_catalog.jsonb_build_object('id', p_id, 'post_id', v_post, 'author_id', v_author)
  );

  return true;
end;
$function$;

revoke all on function public.admin_purge_comment(bigint) from public;
grant execute on function public.admin_purge_comment(bigint) to authenticated;

create or replace function public.admin_purge_board_message(p_id bigint)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_author uuid;
  v_title text;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  select author_id, title into v_author, v_title from public.board_messages where id = p_id;
  if not found then
    return false;
  end if;

  delete from public.board_messages where id = p_id;

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    auth.uid(),
    'notice_purge',
    pg_catalog.jsonb_build_object('id', p_id, 'author_id', v_author, 'title', v_title)
  );

  return true;
end;
$function$;

revoke all on function public.admin_purge_board_message(bigint) from public;
grant execute on function public.admin_purge_board_message(bigint) to authenticated;
