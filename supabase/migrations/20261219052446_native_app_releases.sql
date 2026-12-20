-- 补档（审计第 9 批，2026-12-20）：生产已应用迁移 native_app_releases
-- （version 20261219052446，应用时间 2026-12-19 05:24 UTC）的仓库记录。
-- 原始 SQL 未提交进仓库，不可考；本文件按生产库 2026-12-20 的表结构实测值重建
-- （列、约束、RLS 开启状态均与生产一致；生产无任何 policy、无 authenticated/anon
-- grant，表权限只有 postgres / service_role，故本文件不加 policy、不授 grant）。
-- 本文件只补仓库记录，绝不在已应用的生产库上重跑。
create table if not exists public.native_app_releases (
  id bigint generated always as identity primary key,
  version_name text not null,
  version_code integer not null,
  apk_url text not null,
  update_notes text not null default '',
  force_update boolean not null default false,
  min_code integer not null default 0,
  apk_sha256 text not null,
  file_size_bytes bigint not null,
  published_by uuid,
  published_at timestamptz not null default now(),
  constraint native_app_releases_version_code_key unique (version_code),
  constraint native_app_releases_published_by_fkey foreign key (published_by)
    references public.profiles (id) on delete set null,
  constraint native_app_releases_apk_sha256_check check (apk_sha256 ~ '^[0-9a-f]{64}$'),
  constraint native_app_releases_apk_url_check check (apk_url ~ '^https://'),
  constraint native_app_releases_file_size_bytes_check check (file_size_bytes > 0),
  constraint native_app_releases_min_code_check check (min_code >= 0),
  constraint native_app_releases_update_notes_check check (char_length(update_notes) <= 4000),
  constraint native_app_releases_version_code_check check (version_code > 0),
  constraint native_app_releases_version_name_check check (char_length(btrim(version_name)) between 1 and 40)
);

alter table public.native_app_releases enable row level security;
