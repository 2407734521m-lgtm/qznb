-- 成员详情里的“最近登录”不准：auth.users.last_sign_in_at 只在凭据登录时更新，
-- 登录后长期不退出、只靠会话续期打开站点的成员一直显示旧日期。
-- 给 admin_member_stats() 加 presence_updated_at（站内/后台心跳每分钟续期），
-- 前端取两者较晚者当“最近上线”。只加一个返回字段，不改角色门控与现有字段；
-- 回滚：删掉 'presence_updated_at' 这一行即可。
begin;

create or replace function public.admin_member_stats(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_result jsonb;
begin
  v_role := public.my_role();
  if v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;

  select jsonb_build_object(
    'posts_count', (select count(*) from public.posts where author_id = p_user_id and deleted_at is null),
    'comments_count', (select count(*) from public.comments where author_id = p_user_id),
    'love_count', (select count(*) from public.love_wall_posts where author_id = p_user_id),
    'song_count', (select count(*) from public.song_posts where author_id = p_user_id),
    'hits_total', (select count(*) from public.moderation_hits where author_id = p_user_id),
    'hits_unresolved', (select count(*) from public.moderation_hits where author_id = p_user_id and resolved_at is null),
    'reports_against', (
      select count(*) from public.reports r
      where (r.target_type = 'post' and r.target_id in (select id::text from public.posts where author_id = p_user_id))
         or (r.target_type = 'love' and r.target_id in (select id::text from public.love_wall_posts where author_id = p_user_id))
         or (r.target_type = 'song' and r.target_id in (select id::text from public.song_posts where author_id = p_user_id))
         or (r.target_type = 'comment' and r.target_id in (select id::text from public.comments where author_id = p_user_id))
    ),
    'reports_filed', (select count(*) from public.reports where reporter_id = p_user_id),
    'appeals_count', (select count(*) from public.appeals where profile_id = p_user_id),
    'last_sign_in_at', (select last_sign_in_at from auth.users where id = p_user_id),
    'presence_updated_at', (select updated_at from public.member_presence where profile_id = p_user_id),
    'email_confirmed', (select email_confirmed_at is not null from auth.users where id = p_user_id),
    'registered_at', (select created_at from auth.users where id = p_user_id)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_member_stats(uuid) from public;
revoke all on function public.admin_member_stats(uuid) from anon;
grant execute on function public.admin_member_stats(uuid) to authenticated;

commit;
