-- 20261231134000_recruit_verified_token_proxy_unsubscribe.sql
-- 功能 A：邮箱验一次、30 天内换职位免码。新建 recruit_verified_emails 表：
-- 验码成功后服务端签发验证 token（32 字节随机 hex，只存 SHA-256 哈希，
-- 不存明文），有效期 30 天、邮箱级（apply 与 position_request 通用；
-- quota_increase 扩招仍只走验证码，不动它）。前端把 token 存本设备
-- localStorage，换设备、清浏览器数据后要重新验码。
-- 功能 B：为别人聘请（代填应聘）。recruit_applications 加四列：
-- is_proxy（是否代填）、recommender_email / recommender_name（推荐人），
-- candidate_email_verified（候选人邮箱是否已验证：候选人收码为 true，
-- 推荐人代验自己邮箱为 false）。后台靠这四个字段区分代填。
-- 代填通知退订：新建 recruit_email_unsubscribes 表。代填提交成功后给
-- 候选人发通知邮件时生成退订 token（randomUUID，只存 SHA-256 哈希，
-- 有效期 7 天），链接由 recruit-unsubscribe 函数校验后置 unsubscribed_at。
-- 退订只停“有人帮你应聘”这类通知，录用/驳回的结果通知照常发。
-- 功能 C：应聘者账号（QQ 邮箱 + 专属代码登录）。新建
-- recruit_applicant_accounts（专属代码只存加盐 SHA-256 哈希）与
-- recruit_applicant_sessions（会话 token 只存 SHA-256 哈希，30 天有效）；
-- recruit_apply_challenges.purpose 的 CHECK 约束放宽一个值 'pin_reset'，
-- 供忘记代码时发重设验证码。
--
-- 影响：只新增四张空表、给 recruit_applications 加四列（均有默认值，
-- 现有行不受影响）、放宽一个 CHECK 的枚举；不动现有表、函数与授权。
-- 回滚：drop table public.recruit_verified_emails;
--   drop table public.recruit_email_unsubscribes;
--   drop table public.recruit_applicant_accounts;
--   drop table public.recruit_applicant_sessions;
--   alter table public.recruit_applications
--     drop column if exists is_proxy,
--     drop column if exists recommender_email,
--     drop column if exists recommender_name,
--     drop column if exists candidate_email_verified;
--   alter table public.recruit_apply_challenges
--     drop constraint if exists recruit_apply_challenges_purpose_check;
--   alter table public.recruit_apply_challenges
--     add constraint recruit_apply_challenges_purpose_check
--     check (purpose in ('apply', 'position_request', 'quota_increase'));
begin;

create table if not exists public.recruit_verified_emails (
  qq_email text primary key,
  token_hash text not null unique,
  verified_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (qq_email ~ '^[0-9]{5,12}@[[:alnum:]._-]+[.][[:alpha:]]+$')
);

create table if not exists public.recruit_email_unsubscribes (
  qq_email text primary key,
  token_hash text not null,
  token_expires_at timestamptz not null,
  unsubscribed_at timestamptz,
  check (qq_email ~ '^[0-9]{5,12}@[[:alnum:]._-]+[.][[:alpha:]]+$')
);

alter table public.recruit_applications
  add column if not exists is_proxy boolean not null default false;
alter table public.recruit_applications
  add column if not exists recommender_email text;
alter table public.recruit_applications
  add column if not exists recommender_name text;
alter table public.recruit_applications
  add column if not exists candidate_email_verified boolean not null default false;

alter table public.recruit_verified_emails enable row level security;
revoke all on table public.recruit_verified_emails from public, anon, authenticated;
grant all on table public.recruit_verified_emails to service_role;

alter table public.recruit_email_unsubscribes enable row level security;
revoke all on table public.recruit_email_unsubscribes from public, anon, authenticated;
grant all on table public.recruit_email_unsubscribes to service_role;

-- 功能 C：应聘者账号（QQ 邮箱 + 专属代码登录）。新建两张表：
-- recruit_applicant_accounts（qq_email 主键，pin_hash 加盐 SHA-256，
-- pin_salt，avatar_path 可空）：专属代码只存哈希，绝不明文；
-- recruit_applicant_sessions（token_hash 主键，会话 token 只存 SHA-256
-- 哈希，有效期 30 天）。另把 recruit_apply_challenges.purpose 的
-- CHECK 约束放宽一个值 'pin_reset'（旧的 apply / position_request /
-- quota_increase 三个值保留），供忘记代码时往 QQ 邮箱发重设验证码。
-- 影响：只新增两张空表、放宽一个 CHECK 的枚举；不动现有行与授权。
-- 回滚：drop table public.recruit_applicant_accounts;
--   drop table public.recruit_applicant_sessions;
--   alter table public.recruit_apply_challenges
--     drop constraint if exists recruit_apply_challenges_purpose_check;
--   alter table public.recruit_apply_challenges
--     add constraint recruit_apply_challenges_purpose_check
--     check (purpose in ('apply', 'position_request', 'quota_increase'));

create table if not exists public.recruit_applicant_accounts (
  qq_email text primary key,
  pin_hash text not null,
  pin_salt text not null,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (qq_email ~ '^[0-9]{5,12}@[[:alnum:]._-]+[.][[:alpha:]]+$')
);

create table if not exists public.recruit_applicant_sessions (
  token_hash text primary key,
  qq_email text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (qq_email ~ '^[0-9]{5,12}@[[:alnum:]._-]+[.][[:alpha:]]+$')
);

create index if not exists recruit_applicant_sessions_qq_email_idx
  on public.recruit_applicant_sessions (qq_email);

alter table public.recruit_apply_challenges
  drop constraint if exists recruit_apply_challenges_purpose_check;
alter table public.recruit_apply_challenges
  add constraint recruit_apply_challenges_purpose_check
  check (purpose in ('apply', 'position_request', 'quota_increase', 'pin_reset'));

alter table public.recruit_applicant_accounts enable row level security;
revoke all on table public.recruit_applicant_accounts from public, anon, authenticated;
grant all on table public.recruit_applicant_accounts to service_role;

alter table public.recruit_applicant_sessions enable row level security;
revoke all on table public.recruit_applicant_sessions from public, anon, authenticated;
grant all on table public.recruit_applicant_sessions to service_role;

comment on table public.recruit_applicant_accounts is
  'Applicant accounts: QQ email + salted SHA-256 PIN hash; PIN is never stored in plain text. service_role only.';
comment on table public.recruit_applicant_sessions is
  'Applicant login sessions: only the SHA-256 hash of a 30-day token is stored. service_role only.';
comment on table public.recruit_verified_emails is
  'Email addresses verified once for recruitment; holds only the SHA-256 hash of a 30-day token. service_role only.';
comment on table public.recruit_email_unsubscribes is
  'Opt-outs for proxy-application notices only; offer/rejection result emails are unaffected. service_role only.';

commit;
