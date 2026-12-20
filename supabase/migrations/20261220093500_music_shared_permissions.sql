-- 音乐共享账号试听/下载开关：allow_preview / allow_download / usage_download。
-- 文件名：supabase/migrations/20261220093500_music_shared_permissions.sql
-- 幂等、可重跑。回滚：alter table public.music_shared_accounts
--   drop column if exists allow_preview,
--   drop column if exists allow_download,
--   drop column if exists usage_download;
-- 设计要点：
--   * 默认试听开（allow_preview=true）、下载关（allow_download=false）：
--     开关上线前别人本来就下不了共享歌，默认关下载不扩大任何权限；
--     试听默认开，保持上线前“共享账号可搜歌/试听”的行为不变。
--   * 不改现有列、不动 RLS：表继续 anon/authenticated 无权限，仅 radio
--     Worker 用 service_role 经 PostgREST 读写；updated_at 触发器已在
--     20261212151000 建好，PATCH 两开关会自动刷新 updated_at。

alter table public.music_shared_accounts
  add column if not exists allow_preview boolean not null default true;
alter table public.music_shared_accounts
  add column if not exists allow_download boolean not null default false;
alter table public.music_shared_accounts
  add column if not exists usage_download int not null default 0 check (usage_download >= 0);

comment on column public.music_shared_accounts.allow_preview is
  '共享账号是否可供他人搜歌/试听；false 时他人不再走该共享账号搜歌与试听，自己绑定的账号不受影响';
comment on column public.music_shared_accounts.allow_download is
  '共享账号是否可供他人下载完整版；默认 false（上线前共享本来不可下载），管理员在后台打开后才放行，自己绑定的账号不受影响';
comment on column public.music_shared_accounts.usage_download is
  '经共享账号下载完整版的累计次数（仅成功下载计数），只增不减、仅供后台看用量';

comment on table public.music_shared_accounts is
  '五平台共享账号（管理员扫码绑定，全站借用搜歌/试听；下载默认关闭，管理员打开 allow_download 后才可借共享下载）；凭证 AES-GCM 密文，仅 radio Worker 用 service_role 读写，anon/authenticated 无任何权限';
