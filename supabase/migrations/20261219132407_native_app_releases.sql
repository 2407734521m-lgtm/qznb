-- Native (Compose) app release channel, mirroring the main / admin / musicdl
-- release channels (see 20261108003905_app_release_management.sql).
--
-- Adds a fourth, fully independent channel for the native Compose App:
--   * table public.native_app_releases (same 9 columns as app_releases,
--     plus apk_sha256 + file_size_bytes, both required)
--   * 8 site_settings mirror keys (native_app_*; the 6 keys of the existing
--     pattern plus native_app_sha256 / native_app_file_size, because the
--     public RPC must also return the APK hash and size so the client can
--     verify the download before installing)
--   * public_native_app_update()            (anon + authenticated, read-only)
--   * admin_publish_native_app_release()    (admin/super_admin, dual-write + audit)
--   * admin_list_native_app_releases()      (admin/super_admin, latest 30)
--
-- Additive only: no existing table, key or function is touched.
--
-- Initial state: no version rows are inserted and no native_app_* mirror
-- keys are written. public_native_app_update() therefore returns the
-- placeholder structure (version_code '0', empty apk_url), which can never
-- trigger an update prompt (latestCode 0 is never > any installed code).
-- The first real native release must be published through
-- admin_publish_native_app_release() once a signed release APK exists.
begin;

create table if not exists public.native_app_releases (
  id bigint generated always as identity primary key,
  version_name text not null check (char_length(btrim(version_name)) between 1 and 40),
  version_code integer not null unique check (version_code > 0),
  apk_url text not null check (apk_url ~ '^https://'),
  update_notes text not null default '' check (char_length(update_notes) <= 4000),
  force_update boolean not null default false,
  min_code integer not null default 0 check (min_code >= 0),
  apk_sha256 text not null check (apk_sha256 ~ '^[0-9a-f]{64}$'),
  file_size_bytes bigint not null check (file_size_bytes > 0),
  published_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz not null default now()
);

alter table public.native_app_releases enable row level security;
revoke all on table public.native_app_releases from public, anon, authenticated;

-- Public update check: anon-callable, reads only the 8 native_app_* mirror
-- keys in site_settings, returns all values as strings (same convention as
-- public_app_update()). Missing keys return placeholders, never an error.
create or replace function public.public_native_app_update()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select pg_catalog.jsonb_build_object(
    'native_app_version_name', coalesce((select value from public.site_settings where key = 'native_app_version_name' limit 1), ''),
    'native_app_version_code', coalesce((select value from public.site_settings where key = 'native_app_version_code' limit 1), '0'),
    'native_app_update_notes', coalesce((select value from public.site_settings where key = 'native_app_update_notes' limit 1), ''),
    'native_app_apk_url', coalesce((select value from public.site_settings where key = 'native_app_apk_url' limit 1), ''),
    'native_app_force_update', coalesce((select value from public.site_settings where key = 'native_app_force_update' limit 1), 'false'),
    'native_app_min_code', coalesce((select value from public.site_settings where key = 'native_app_min_code' limit 1), '0'),
    'native_app_sha256', coalesce((select value from public.site_settings where key = 'native_app_sha256' limit 1), ''),
    'native_app_file_size', coalesce((select value from public.site_settings where key = 'native_app_file_size' limit 1), '0')
  );
$function$;

-- Admin publish: one transaction inserts the release row, mirrors all 8 keys
-- into site_settings, and writes the audit log. Any validation failure rolls
-- back the whole transaction, so the table and the mirror can never diverge.
create or replace function public.admin_publish_native_app_release(
  p_version_name text,
  p_version_code integer,
  p_apk_url text,
  p_update_notes text,
  p_force_update boolean,
  p_min_code integer,
  p_apk_sha256 text,
  p_file_size_bytes bigint
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_current_code integer;
  v_release_id bigint;
  v_url text := pg_catalog.btrim(coalesce(p_apk_url, ''));
  v_name text := pg_catalog.btrim(coalesce(p_version_name, ''));
  v_notes text := coalesce(p_update_notes, '');
  v_sha256 text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_apk_sha256, '')));
begin
  if v_actor is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  if pg_catalog.char_length(v_name) not between 1 and 40
     or p_version_code is null or p_version_code < 1
     or pg_catalog.char_length(v_notes) > 4000
     or v_url !~ '^https://'
     or pg_catalog.char_length(v_url) > 1000
     or p_min_code is null or p_min_code < 0
     or p_min_code > p_version_code
     or v_sha256 !~ '^[0-9a-f]{64}$'
     or p_file_size_bytes is null or p_file_size_bytes < 1 then
    raise exception 'invalid release information' using errcode = '22023';
  end if;

  select coalesce(nullif(s.value, '')::integer, 0)
    into v_current_code
    from public.site_settings s
   where s.key = 'native_app_version_code';
  v_current_code := coalesce(v_current_code, 0);

  if p_version_code <= v_current_code then
    raise exception 'new version code must be greater than the current version (%)', v_current_code
      using errcode = '22023';
  end if;

  insert into public.native_app_releases(
    version_name, version_code, apk_url, update_notes, force_update, min_code,
    apk_sha256, file_size_bytes, published_by
  ) values (
    v_name, p_version_code, v_url, v_notes, coalesce(p_force_update, false), p_min_code,
    v_sha256, p_file_size_bytes, v_actor
  )
  returning id into v_release_id;

  insert into public.site_settings(key, value)
  values
    ('native_app_version_name', v_name),
    ('native_app_version_code', p_version_code::text),
    ('native_app_apk_url', v_url),
    ('native_app_update_notes', v_notes),
    ('native_app_force_update', coalesce(p_force_update, false)::text),
    ('native_app_min_code', p_min_code::text),
    ('native_app_sha256', v_sha256),
    ('native_app_file_size', p_file_size_bytes::text)
  on conflict (key) do update
    set value = excluded.value, updated_at = now();

  insert into public.admin_audit_logs(actor, action, detail)
  values (
    v_actor,
    'native_app_release_published',
    pg_catalog.jsonb_build_object(
      'release_id', v_release_id,
      'version_name', v_name,
      'version_code', p_version_code,
      'force_update', coalesce(p_force_update, false),
      'min_code', p_min_code,
      'apk_sha256', v_sha256,
      'file_size_bytes', p_file_size_bytes
    )
  );

  return v_release_id;
end;
$function$;

create or replace function public.admin_list_native_app_releases()
returns table(
  id bigint,
  version_name text,
  version_code integer,
  apk_url text,
  update_notes text,
  force_update boolean,
  min_code integer,
  apk_sha256 text,
  file_size_bytes bigint,
  published_at timestamptz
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
  select r.id, r.version_name, r.version_code, r.apk_url, r.update_notes,
         r.force_update, r.min_code, r.apk_sha256, r.file_size_bytes, r.published_at
    from public.native_app_releases r
   order by r.published_at desc
   limit 30;
end;
$function$;

revoke all on function public.public_native_app_update() from public;
revoke all on function public.admin_publish_native_app_release(text, integer, text, text, boolean, integer, text, bigint) from public, anon;
revoke all on function public.admin_list_native_app_releases() from public, anon;

grant execute on function public.public_native_app_update() to anon, authenticated;
grant execute on function public.admin_publish_native_app_release(text, integer, text, text, boolean, integer, text, bigint) to authenticated;
grant execute on function public.admin_list_native_app_releases() to authenticated;

commit;
