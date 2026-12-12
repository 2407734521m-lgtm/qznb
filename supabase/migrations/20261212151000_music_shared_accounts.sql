-- 千栀音乐下载五平台账号绑定：共享账号（管理员绑定、全站借用搜歌/试听）
-- 与自己绑定（每本站账号绑自己的平台账号）。
-- 文件名：supabase/migrations/20261212151000_music_shared_accounts.sql
-- 幂等、可重跑。回滚：drop table public.music_shared_accounts, public.music_provider_links;
-- （只删绑定行，不影响任何现有数据；网易云旧绑定 netease_account_links 不动。）
-- 设计要点（沿用 20261114120000_netease_account_link.sql 的规矩）：
--   * 平台 provider 只认 netease/kugou/qq/qishui/bodian 五个值，check 约束兜底。
--   * 只存 AES-GCM 密文（base64）+ IV（base64），绝不存明文凭证；
--     密钥放 Cloudflare Worker secret NETEASE_SYNC_KEY，不进仓库、不进 SQL。
--     AAD：共享账号 'shared:'||provider；自己绑定 site_user_id||':'||provider。
--   * 直连 Supabase 的 anon/authenticated 一律无权读写两表（不建任何
--     permissive policy、revoke 全部 grant）；只有 radio Worker 用
--     service_role 经 PostgREST 读写（service_role 天然绕过 RLS），且
--     Worker 每次先验本站 token，共享账号接口再查 profiles.role 限管理员。
--   * 共享账号每平台最多 1 行（provider 主键）；enabled=false 时全站不用；
--     usage_search/usage_preview 是借用计数，只增不减、仅供后台看用量。

create table if not exists public.music_shared_accounts (
  provider text primary key check (provider in ('netease', 'kugou', 'qq', 'qishui', 'bodian')),
  nickname text,
  avatar_url text,
  account_id text,
  credential_ciphertext text not null check (credential_ciphertext <> ''),
  credential_iv text not null check (credential_iv <> ''),
  key_version int not null default 1 check (key_version >= 1),
  enabled boolean not null default true,
  usage_search int not null default 0 check (usage_search >= 0),
  usage_preview int not null default 0 check (usage_preview >= 0),
  bound_by uuid references auth.users (id) on delete set null,
  bound_at timestamptz,
  last_used_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.music_provider_links (
  site_user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('netease', 'kugou', 'qq', 'qishui', 'bodian')),
  nickname text,
  avatar_url text,
  account_id text,
  credential_ciphertext text not null check (credential_ciphertext <> ''),
  credential_iv text not null check (credential_iv <> ''),
  key_version int not null default 1 check (key_version >= 1),
  bound_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (site_user_id, provider)
);

alter table public.music_shared_accounts enable row level security;
alter table public.music_provider_links enable row level security;

-- 拒绝一切直连访问：不建 permissive policy；service_role 绕过 RLS。
-- 不要给这两表补“authenticated 可读自己行”的策略，否则任何登了本站的
-- 浏览器都能直接调 PostgREST 读走密文行（虽仍加密，但扩大了面）。
revoke all on table public.music_shared_accounts from anon, authenticated;
revoke all on table public.music_provider_links from anon, authenticated;
grant all on table public.music_shared_accounts to service_role;
grant all on table public.music_provider_links to service_role;

comment on table public.music_shared_accounts is
  '五平台共享账号（管理员扫码绑定，全站借用搜歌/试听，下载不走共享）；凭证 AES-GCM 密文，仅 radio Worker 用 service_role 读写，anon/authenticated 无任何权限';
comment on table public.music_provider_links is
  '本站账号自己绑定的五平台账号；凭证 AES-GCM 密文，仅 radio Worker 用 service_role 读写，anon/authenticated 无任何权限。网易云自己绑定仍走旧表 netease_account_links';

-- updated_at 自动维护（沿用 netease_account_links 的 touch_* 写法，函数名加表前缀防撞）。
create or replace function public.touch_music_shared_accounts_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.touch_music_shared_accounts_updated_at() from public, anon, authenticated;

drop trigger if exists music_shared_accounts_touch_updated_at
  on public.music_shared_accounts;
create trigger music_shared_accounts_touch_updated_at
  before update on public.music_shared_accounts
  for each row execute function public.touch_music_shared_accounts_updated_at();

create or replace function public.touch_music_provider_links_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.touch_music_provider_links_updated_at() from public, anon, authenticated;

drop trigger if exists music_provider_links_touch_updated_at
  on public.music_provider_links;
create trigger music_provider_links_touch_updated_at
  before update on public.music_provider_links
  for each row execute function public.touch_music_provider_links_updated_at();
