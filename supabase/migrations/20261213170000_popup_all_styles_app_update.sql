-- 弹窗大改 C 线：数据库迁移（2026-12-13，用户 16:31 点选“同意，继续做数据库迁移”后执行）
-- 目的：
--   1. admin_broadcasts：visual_style 从 3 值扩到 8 值、kind 增加 app_update、加 release_id 关联 app_releases；
--   2. app_announcements：加 visual_style / image_url / action_url / action_label / starts_at；
--   3. member_active_broadcasts：返回 release_* 与 is_forced，app_update 只推给未更新的手机端；
--   4. admin_create_app_announcement：新签名（样式/图片/动作/开始时间），写入新字段；
--   5. admin_list_app_announcements：返回新字段；
--   6. public_app_announcements：返回新字段，加 starts_at 过滤。
-- 回滚办法（本迁移尚未在生产库执行；若已执行、需回退，按以下顺序手动处理）：
--   - 按本文件第 3/4/5/6 节的原版定义（分别见 20261117002730_admin_communication_center.sql
--     与 20261108003905_app_release_management.sql）drop 后重建
--     member_active_broadcasts(text)、admin_create_app_announcement(text, text, boolean, timestamptz)、
--     admin_list_app_announcements()、public_app_announcements()；
--   - alter table public.app_announcements drop column visual_style, image_url, action_url, action_label, starts_at；
--   - alter table public.admin_broadcasts drop column release_id，并把 kind / visual_style 约束恢复为旧集合
--     （kind：popup/location/vote/form/signup/refresh；visual_style：standard/highlight/compact）。
-- 注意：本文件只改结构与函数，不动前端代码、不改“稍后”回执口径、不写任何密钥。

-- 1. admin_broadcasts：样式 8 值、kind 加 app_update、关联 app_releases。
alter table public.admin_broadcasts
  drop constraint if exists admin_broadcasts_visual_style_check,
  drop constraint if exists admin_broadcasts_kind_check;

alter table public.admin_broadcasts
  add constraint admin_broadcasts_visual_style_check
    check (visual_style = any (array['standard','highlight','compact','update','hero','urgent','celebration','glass']::text[])),
  add constraint admin_broadcasts_kind_check
    check (kind = any (array['popup','location','vote','form','signup','refresh','app_update']::text[]));

alter table public.admin_broadcasts
  add column if not exists release_id bigint references public.app_releases(id) on delete set null;

-- 2. app_announcements：加样式/图片/动作/开始时间列（与 admin_broadcasts 同口径的 check）。
alter table public.app_announcements
  add column if not exists visual_style text not null default 'standard',
  add column if not exists image_url text,
  add column if not exists action_url text,
  add column if not exists action_label text not null default '查看详情',
  add column if not exists starts_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.app_announcements'::regclass
       and conname = 'app_announcements_visual_style_check'
  ) then
    alter table public.app_announcements
      add constraint app_announcements_visual_style_check
        check (visual_style = any (array['standard','highlight','compact','update','hero','urgent','celebration','glass']::text[]));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.app_announcements'::regclass
       and conname = 'app_announcements_image_url_check'
  ) then
    alter table public.app_announcements
      add constraint app_announcements_image_url_check
        check (image_url is null or (char_length(image_url) <= 1000 and image_url like 'https://%'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.app_announcements'::regclass
       and conname = 'app_announcements_action_url_check'
  ) then
    alter table public.app_announcements
      add constraint app_announcements_action_url_check
        check (action_url is null or (char_length(action_url) <= 300 and left(action_url, 1) = '/' and left(action_url, 2) <> '//'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.app_announcements'::regclass
       and conname = 'app_announcements_action_label_check'
  ) then
    alter table public.app_announcements
      add constraint app_announcements_action_label_check
        check (char_length(action_label) between 1 and 20);
  end if;
end $$;

-- 3. member_active_broadcasts：原版字段与过滤不变（见 20261117002730_admin_communication_center.sql），
--    末尾加 release_version_name / release_version_code / release_apk_url / release_notes / is_forced。
--    app_update 只返回给 client_platform='mobile' 且（无版本号记录或版本号 < release.version_code）的收件人；
--    非 app_update 时 release 字段为 null、is_forced 为 false。
drop function if exists public.member_active_broadcasts(text);
create function public.member_active_broadcasts(p_client_platform text)
returns table (
  id bigint, kind text, title text, body text, button_label text, audience text,
  created_at timestamptz, expires_at timestamptz, options jsonb,
  starts_at timestamptz, poke_at timestamptz, poke_count integer,
  poke_target_matches boolean,
  image_url text, action_url text, action_label text, visual_style text,
  max_impressions smallint, repeat_interval_hours integer,
  delivery_view_count smallint, delivery_last_viewed_at timestamptz,
  release_version_name text, release_version_code integer, release_apk_url text,
  release_notes text, is_forced boolean
)
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_app_code integer;
begin
  if auth.uid() is null or coalesce(p_client_platform, '') not in ('mobile','web')
     or not exists (select 1 from public.profiles p where p.id = auth.uid() and p.joined = true) then
    raise exception 'joined member required' using errcode = '42501';
  end if;
  select mp.app_version_code into v_app_code
    from public.member_presence mp
   where mp.profile_id = auth.uid()
   order by mp.updated_at desc nulls last
   limit 1;
  return query
  select b.id, b.kind, b.title, b.body, b.button_label, b.audience, b.created_at,
         b.expires_at, b.options, b.starts_at, b.poke_at, b.poke_count,
         case
           when jsonb_typeof(b.poke_target_ids) = 'array' and jsonb_array_length(b.poke_target_ids) > 0
             then b.poke_target_ids ? auth.uid()::text
           else true
         end,
         b.image_url, b.action_url, b.action_label, b.visual_style,
         b.max_impressions, b.repeat_interval_hours, d.view_count, d.last_viewed_at,
         case when b.kind = 'app_update' then r.version_name else null end,
         case when b.kind = 'app_update' then r.version_code else null end,
         case when b.kind = 'app_update' then r.apk_url else null end,
         case when b.kind = 'app_update' then r.update_notes else null end,
         case
           when b.kind = 'app_update' and r.id is not null
             then coalesce(r.force_update, false)
               or (coalesce(r.min_code, 0) > 0 and v_app_code is not null and v_app_code < r.min_code)
           else false
         end
    from public.admin_broadcasts b
    join public.broadcast_deliveries d on d.broadcast_id = b.id and d.user_id = auth.uid()
    left join public.app_releases r on r.id = b.release_id
   where b.revoked = false
     and (b.expires_at is null or b.expires_at > pg_catalog.now())
     and (b.starts_at is null or b.starts_at <= pg_catalog.now())
     and (b.audience in ('all','selected')
       or (b.audience = 'app' and p_client_platform = 'mobile')
       or (b.audience = 'web' and p_client_platform = 'web'))
     and (b.kind <> 'app_update'
       or (p_client_platform = 'mobile'
         and r.id is not null
         and (v_app_code is null or v_app_code < r.version_code)))
   order by b.created_at desc limit 10;
end;
$function$;
revoke all on function public.member_active_broadcasts(text) from public, anon;
grant execute on function public.member_active_broadcasts(text) to authenticated;

-- 4. admin_create_app_announcement：新签名（原版见 20261108003905_app_release_management.sql）。
--    保留 admin 校验、标题 1-100 / 正文 1-3000 校验、1 小时 20 条速率限制、只向 mobile 成员发 notifications、audit 日志；
--    新增样式/图片/动作/开始时间校验与写入；published_at 仍写 now()（未来开始的公告由 public_app_announcements 的 starts_at 过滤控制可见性）。
drop function if exists public.admin_create_app_announcement(text, text, boolean, timestamptz);
create or replace function public.admin_create_app_announcement(
  p_title text,
  p_body text,
  p_show_popup boolean default true,
  p_expires_at timestamptz default null,
  p_visual_style text default 'standard',
  p_image_url text default null,
  p_action_url text default null,
  p_action_label text default '查看详情',
  p_starts_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_id bigint;
  v_recipients integer := 0;
  v_title text := pg_catalog.btrim(coalesce(p_title, ''));
  v_body text := pg_catalog.btrim(coalesce(p_body, ''));
  v_style text := coalesce(p_visual_style, 'standard');
  v_image_url text := nullif(pg_catalog.btrim(coalesce(p_image_url, '')), '');
  v_action_url text := nullif(pg_catalog.btrim(coalesce(p_action_url, '')), '');
  v_action_label text := pg_catalog.btrim(coalesce(p_action_label, '查看详情'));
begin
  if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  if pg_catalog.char_length(v_title) not between 1 and 100
     or pg_catalog.char_length(v_body) not between 1 and 3000
     or (p_expires_at is not null and p_expires_at <= now())
     or (p_expires_at is not null and p_starts_at is not null and p_expires_at <= p_starts_at) then
    raise exception 'invalid announcement content or expiry' using errcode = '22023';
  end if;

  if v_style not in ('standard','highlight','compact','update','hero','urgent','celebration','glass')
     or (v_image_url is not null and (v_image_url not like 'https://%' or pg_catalog.char_length(v_image_url) > 1000))
     or (v_action_url is not null and (pg_catalog.char_length(v_action_url) > 300 or pg_catalog.left(v_action_url, 1) <> '/' or pg_catalog.left(v_action_url, 2) = '//'))
     or pg_catalog.char_length(v_action_label) not between 1 and 20
     or (p_starts_at is not null and p_starts_at <= now()) then
    raise exception 'invalid announcement style, link or start time' using errcode = '22023';
  end if;

  if (
    select count(*) from public.admin_audit_logs l
     where l.actor = v_actor
       and l.action = 'app_announcement_published'
       and l.created_at >= now() - interval '1 hour'
  ) >= 20 then
    raise exception 'announcement rate limit reached' using errcode = 'P0001';
  end if;

  insert into public.app_announcements(
    title, body, show_popup, is_published, published_at, expires_at, created_by,
    visual_style, image_url, action_url, action_label, starts_at
  ) values (
    v_title, v_body, coalesce(p_show_popup, true), true, now(), p_expires_at, v_actor,
    v_style, v_image_url, v_action_url, v_action_label, p_starts_at
  ) returning id into v_id;

  -- Only accounts whose latest authenticated client heartbeat identifies the
  -- installed app receive the app-specific inbox notification.
  insert into public.notifications(profile_id, type, title, body, link, is_read)
  select p.id, 'app_announcement', v_title, v_body, '/me/notifications?app_announcement=' || v_id::text, false
    from public.profiles p
    join public.member_presence mp on mp.profile_id = p.id
   where p.role = 'member'
     and p.joined = true
     and mp.client_platform = 'mobile';

  get diagnostics v_recipients = row_count;

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    v_actor,
    'app_announcement_published',
    pg_catalog.jsonb_build_object(
      'announcement_id', v_id,
      'recipient_count', v_recipients,
      'show_popup', coalesce(p_show_popup, true),
      'visual_style', v_style,
      'image_url', v_image_url,
      'action_url', v_action_url,
      'starts_at', p_starts_at
    )
  );

  return pg_catalog.jsonb_build_object(
    'id', v_id,
    'recipient_count', v_recipients
  );
end;
$function$;

revoke all on function public.admin_create_app_announcement(text, text, boolean, timestamptz, text, text, text, text, timestamptz) from public, anon;
grant execute on function public.admin_create_app_announcement(text, text, boolean, timestamptz, text, text, text, text, timestamptz) to authenticated;

-- 5. admin_list_app_announcements：原版字段 + visual_style / image_url / action_url / action_label / starts_at。
--    返回类型变了，须先 drop 再建（create or replace 不能改返回类型）。
drop function if exists public.admin_list_app_announcements();
create function public.admin_list_app_announcements()
returns table(
  id bigint,
  title text,
  body text,
  show_popup boolean,
  is_published boolean,
  published_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz,
  visual_style text,
  image_url text,
  action_url text,
  action_label text,
  starts_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  return query
  select a.id, a.title, a.body, a.show_popup, a.is_published,
         a.published_at, a.expires_at, a.created_at,
         a.visual_style, a.image_url, a.action_url, a.action_label, a.starts_at
    from public.app_announcements a
   order by a.created_at desc
   limit 50;
end;
$function$;

revoke all on function public.admin_list_app_announcements() from public, anon;
grant execute on function public.admin_list_app_announcements() to authenticated;

-- 6. public_app_announcements：原版字段 + visual_style / image_url / action_url / action_label / starts_at；
--    加过滤 (starts_at is null or starts_at <= now())，其余原版过滤不变。
drop function if exists public.public_app_announcements();
create function public.public_app_announcements()
returns table(
  id bigint,
  title text,
  body text,
  created_at timestamptz,
  visual_style text,
  image_url text,
  action_url text,
  action_label text,
  starts_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select a.id, a.title, a.body, a.created_at,
         a.visual_style, a.image_url, a.action_url, a.action_label, a.starts_at
    from public.app_announcements a
   where auth.uid() is not null
     and exists (
       select 1 from public.profiles p
        where p.id = auth.uid() and p.joined = true
     )
     and exists (
       select 1 from public.member_presence mp
        where mp.profile_id = auth.uid() and mp.client_platform = 'mobile'
     )
     and a.is_published = true
     and a.show_popup = true
     and (a.expires_at is null or a.expires_at > now())
     and (a.starts_at is null or a.starts_at <= now())
     and not exists (
       select 1 from public.app_announcement_reads rd
        where rd.announcement_id = a.id and rd.profile_id = auth.uid()
     )
   order by a.published_at desc
   limit 5;
$function$;

revoke all on function public.public_app_announcements() from public, anon;
grant execute on function public.public_app_announcements() to authenticated;
