-- 20261205090000_admin_onboarding.sql
-- 批次1-A 迎新跟进：三份名单 RPC + 催回记录表。
-- 为什么需要 SQL：auth.users（email_confirmed_at / last_sign_in_at）前端 anon/authenticated
--   角色无权直读，必须经 SECURITY DEFINER 函数在后端门控后聚合返回；
--   催回冷却需要落库记录，前端 localStorage 不可靠且多管理员不共享。
-- 改什么：新增表 public.admin_nudges（仅管理员 RLS）+ 函数 admin_onboarding_lists()
--   + admin_record_nudge(uuid, text)。不改任何现有表/策略/函数，不动现有数据。
-- 回滚：drop function if exists public.admin_record_nudge(uuid, text);
--       drop function if exists public.admin_onboarding_lists();
--       drop table if exists public.admin_nudges;

begin;

create table if not exists public.admin_nudges (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('resend_confirm', 'nudge_dormant', 'nudge_no_first_post')),
  sent_by uuid not null references auth.users(id),
  sent_at timestamptz not null default now()
);

create index if not exists admin_nudges_profile_sent_idx
  on public.admin_nudges (profile_id, sent_at desc);

alter table public.admin_nudges enable row level security;

drop policy if exists admin_nudges_admin_all on public.admin_nudges;
create policy admin_nudges_admin_all on public.admin_nudges
  for all to authenticated
  using (public.my_role() in ('admin', 'super_admin'))
  with check (public.my_role() in ('admin', 'super_admin'));

grant select, insert on public.admin_nudges to authenticated;

create or replace function public.admin_onboarding_lists()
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
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;

  with nudge as (
    select profile_id, max(sent_at) as last_nudge_at
    from public.admin_nudges
    group by profile_id
  ),
  unconfirmed as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'profile_id', u.id,
      'display_name', p.display_name,
      'username', p.username,
      'email', u.email,
      'created_at', u.created_at,
      'has_profile', p.id is not null,
      'joined', coalesce(p.joined, false),
      'last_nudge_at', n.last_nudge_at
    ) order by u.created_at), '[]'::jsonb) as items
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join nudge n on n.profile_id = u.id
    where u.email_confirmed_at is null
  ),
  activity as (
    select p.id,
      (select count(*) from public.posts po where po.author_id = p.id) as posts_count,
      (select count(*) from public.comments c where c.author_id = p.id) as comments_count,
      (select count(*) from public.love_wall_posts l where l.author_id = p.id) as love_count,
      (select count(*) from public.song_posts s where s.author_id = p.id) as song_count
    from public.profiles p
  ),
  no_first_post as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'profile_id', p.id,
      'display_name', p.display_name,
      'username', p.username,
      'email', u.email,
      'created_at', p.created_at,
      'joined', p.joined,
      'posts_count', a.posts_count,
      'comments_count', a.comments_count,
      'love_count', a.love_count,
      'song_count', a.song_count,
      'last_nudge_at', n.last_nudge_at
    ) order by p.created_at), '[]'::jsonb) as items
    from public.profiles p
    join activity a on a.id = p.id
    left join auth.users u on u.id = p.id
    left join nudge n on n.profile_id = p.id
    where p.created_at < pg_catalog.now() - interval '3 days'
      and a.posts_count = 0
      and p.role = 'member'
  ),
  dormant as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'profile_id', p.id,
      'display_name', p.display_name,
      'username', p.username,
      'email', u.email,
      'created_at', p.created_at,
      'joined', p.joined,
      'last_sign_in_at', u.last_sign_in_at,
      'presence_updated_at', mp.updated_at,
      'last_nudge_at', n.last_nudge_at
    ) order by coalesce(u.last_sign_in_at, p.created_at)), '[]'::jsonb) as items
    from public.profiles p
    left join auth.users u on u.id = p.id
    left join public.member_presence mp on mp.profile_id = p.id
    left join nudge n on n.profile_id = p.id
    where p.role = 'member'
      and (u.last_sign_in_at is null or u.last_sign_in_at < pg_catalog.now() - interval '7 days')
  )
  select jsonb_build_object(
    'unconfirmed', (select items from unconfirmed),
    'no_first_post', (select items from no_first_post),
    'dormant', (select items from dormant)
  ) into v_result;

  return v_result;
end;
$$;

create or replace function public.admin_record_nudge(p_profile_id uuid, p_kind text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_id bigint;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden';
  end if;
  if p_kind not in ('resend_confirm', 'nudge_dormant', 'nudge_no_first_post') then
    raise exception 'invalid kind';
  end if;
  if not exists (select 1 from public.profiles where id = p_profile_id) then
    raise exception 'profile not found';
  end if;
  insert into public.admin_nudges (profile_id, kind, sent_by)
  values (p_profile_id, p_kind, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.admin_onboarding_lists() from public, anon;
revoke all on function public.admin_record_nudge(uuid, text) from public, anon;
grant execute on function public.admin_onboarding_lists() to authenticated;
grant execute on function public.admin_record_nudge(uuid, text) to authenticated;

commit;
