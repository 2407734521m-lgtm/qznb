-- 补档（审计第 9 批，2026-12-20）：生产已应用迁移 admin_insights_and_member_export_fix
-- （version 20261205161306，应用时间 2026-12-05 16:13 UTC）的仓库记录。
-- 原始 SQL 未提交进仓库，不可考；本文件按生产库 2026-12-20 的函数定义重述
-- post-fix 形态，与仓库文件 20261206002000_admin_insights_and_member_export.sql
-- （2026-12-06 00:20 著，晚于本次修复、已折入修复效果）的 4 个函数定义逐字一致。
-- 注意：生产现行 admin_member_stats 体内另有一行
--   'presence_updated_at', (select updated_at from public.member_presence where profile_id = p_user_id),
-- 该行来自后来的独立迁移 admin_member_stats_presence（version 20261213032325，
-- 仓库文件 20261213113000_admin_member_stats_presence.sql 已存在），不属于本次修复，
-- 故本文件不含该行；按时间戳顺序执行时终态与生产一致。
-- 本文件只补仓库记录，绝不在已应用的生产库上重跑。
--
-- GPT 后台审查第二批（2026-12-06）：成员档案统计、成员异常视图、免费额度用量、成员自助导出。
-- 全部 SECURITY DEFINER + 后端角色门控；成员导出严格只回本人数据。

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
    'email_confirmed', (select email_confirmed_at is not null from auth.users where id = p_user_id),
    'registered_at', (select created_at from auth.users where id = p_user_id)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_member_stats(uuid) from public;
revoke all on function public.admin_member_stats(uuid) from anon;
grant execute on function public.admin_member_stats(uuid) to authenticated;

create or replace function public.admin_member_risk_list()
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

  select coalesce(jsonb_agg(to_jsonb(x) order by x.hits_unresolved desc, x.reports_against desc, x.posts_24h desc), '[]'::jsonb)
  into v_result
  from (
    select
      p.id as user_id,
      coalesce(nullif(p.display_name, ''), p.username, '') as name,
      p.username,
      coalesce(h.hits_unresolved, 0) as hits_unresolved,
      coalesce(h.hits_total, 0) as hits_total,
      h.last_hit_at,
      coalesce(r.reports_against, 0) as reports_against,
      coalesce(pp.posts_24h, 0) as posts_24h
    from public.profiles p
    left join (
      select author_id,
             count(*) filter (where resolved_at is null) as hits_unresolved,
             count(*) as hits_total,
             max(created_at) as last_hit_at
      from public.moderation_hits group by author_id
    ) h on h.author_id = p.id
    left join (
      select author_id, count(*) as posts_24h
      from public.posts
      where created_at > now() - interval '24 hours' and deleted_at is null
      group by author_id
    ) pp on pp.author_id = p.id
    left join (
      select author_id, count(*) as reports_against from (
        select po.author_id from public.reports r join public.posts po on r.target_type = 'post' and r.target_id = po.id::text
        union all
        select lo.author_id from public.reports r join public.love_wall_posts lo on r.target_type = 'love' and r.target_id = lo.id::text
        union all
        select so.author_id from public.reports r join public.song_posts so on r.target_type = 'song' and r.target_id = so.id::text
        union all
        select co.author_id from public.reports r join public.comments co on r.target_type = 'comment' and r.target_id = co.id::text
      ) t group by author_id
    ) r on r.author_id = p.id
    where coalesce(h.hits_unresolved, 0) > 0
       or coalesce(r.reports_against, 0) >= 2
       or coalesce(pp.posts_24h, 0) >= 10
    limit 30
  ) x;

  return v_result;
end;
$$;

revoke all on function public.admin_member_risk_list() from public;
revoke all on function public.admin_member_risk_list() from anon;
grant execute on function public.admin_member_risk_list() to authenticated;

create or replace function public.admin_resource_usage()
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
  if v_role <> 'super_admin' then
    raise exception 'forbidden';
  end if;

  select jsonb_build_object(
    'db_size_bytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'tables', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'name', c.relname,
        'bytes', pg_catalog.pg_total_relation_size(c.oid),
        'rows_estimate', greatest(c.reltuples, 0)::bigint
      ) order by pg_catalog.pg_total_relation_size(c.oid) desc), '[]'::jsonb)
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
    ),
    'storage', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'bucket', bucket_id,
        'objects', cnt,
        'bytes', bytes
      ) order by bytes desc), '[]'::jsonb)
      from (
        select bucket_id, count(*) as cnt,
               coalesce(sum((metadata->>'size')::bigint), 0) as bytes
        from storage.objects group by bucket_id
      ) s
    ),
    'members_total', (select count(*) from public.profiles where joined),
    'posts_total', (select count(*) from public.posts where deleted_at is null)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_resource_usage() from public;
revoke all on function public.admin_resource_usage() from anon;
grant execute on function public.admin_resource_usage() to authenticated;

create or replace function public.member_export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'not_signed_in';
  end if;

  select jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select jsonb_build_object(
        'username', username, 'display_name', display_name, 'age', age,
        'personality', personality, 'signature', signature, 'bio', bio,
        'hobbies', hobbies, 'theme', theme, 'created_at', created_at
      ) from public.profiles where id = v_uid
    ),
    'posts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'content', content, 'section', section, 'created_at', created_at
      ) order by created_at), '[]'::jsonb)
      from (select * from public.posts where author_id = v_uid and deleted_at is null order by created_at limit 200) t
    ),
    'love_wall_posts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'recipient_name', recipient_name, 'content', content, 'is_anonymous', is_anonymous, 'created_at', created_at
      ) order by created_at), '[]'::jsonb)
      from (select * from public.love_wall_posts where author_id = v_uid order by created_at limit 200) t
    ),
    'song_posts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'title', title, 'description', description, 'created_at', created_at
      ) order by created_at), '[]'::jsonb)
      from (select * from public.song_posts where author_id = v_uid order by created_at limit 200) t
    ),
    'comments', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'content', content, 'created_at', created_at
      ) order by created_at), '[]'::jsonb)
      from (select * from public.comments where author_id = v_uid order by created_at limit 200) t
    ),
    'wishes', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'content', content, 'created_at', created_at
      ) order by created_at), '[]'::jsonb)
      from (select * from public.wishes where author_id = v_uid and deleted_at is null order by created_at limit 200) t
    ),
    'capsules', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'title', title, 'open_at', open_at, 'is_public', is_public, 'created_at', created_at,
        'note', '时光胶囊内容在开启时间前不导出，开启后可在站内查看'
      ) order by created_at), '[]'::jsonb)
      from (select * from public.time_capsules where author_id = v_uid and deleted_at is null order by created_at limit 200) t
    ),
    'appeals', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'status', status, 'created_at', created_at
      ) order by created_at), '[]'::jsonb)
      from (select * from public.appeals where profile_id = v_uid order by created_at limit 200) t
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.member_export_my_data() from public;
revoke all on function public.member_export_my_data() from anon;
grant execute on function public.member_export_my_data() to authenticated;
