-- 统一待办计数（GPT 后台审查第一批，2026-12-06）：总览待办条与审核中心汇总行共用。
-- 只回计数，不回内容；管理员（admin/super_admin）可调，普通成员调用直接报错。
create or replace function public.admin_todo_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_reports int;
  v_appeals int;
  v_feedbacks int;
  v_approvals int;
  v_contact int;
  v_hits int;
  v_hidden_posts int;
  v_love int;
  v_song int;
  v_game int;
begin
  v_role := public.my_role();
  if v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;

  select count(*) into v_reports from public.reports where status = 'pending';
  select count(*) into v_appeals from public.appeals where status = 'pending';
  select count(*) into v_feedbacks from public.feedbacks where status = 'open';
  select count(*) into v_approvals from admin_private.sensitive_action_requests where status = 'pending';
  select count(*) into v_contact from public.authorized_request_queue where status = 'selected';
  select count(*) into v_hits from public.moderation_hits where resolved_at is null;
  select count(*) into v_hidden_posts from public.posts where moderation_status = 'hidden';
  select count(*) into v_love from public.love_wall_posts where status = 'pending';
  select count(*) into v_song from public.song_posts where status = 'pending';
  select count(*) into v_game from public.game_profiles where status = 'pending';

  return jsonb_build_object(
    'reports', v_reports,
    'appeals', v_appeals,
    'feedbacks', v_feedbacks,
    'approvals', v_approvals,
    'contact_requests', v_contact,
    'moderation_hits', v_hits,
    'hidden_posts', v_hidden_posts,
    'love_pending', v_love,
    'song_pending', v_song,
    'game_pending', v_game,
    'total', v_reports + v_appeals + v_feedbacks + v_approvals + v_contact
      + v_hits + v_hidden_posts + v_love + v_song + v_game
  );
end;
$$;

revoke all on function public.admin_todo_counts() from public;
revoke all on function public.admin_todo_counts() from anon;
grant execute on function public.admin_todo_counts() to authenticated;
