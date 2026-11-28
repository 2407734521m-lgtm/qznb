-- 20261129090000_secure_recruit_application_access.sql
-- 招聘安全修复：申请进度与申请提交 RPC 仅允许服务端调用，进度查询使用邮箱验证码。
begin;

create table if not exists public.recruit_progress_challenges (
  qq_email text primary key,
  code_hash text not null,
  last_sent_at timestamptz not null,
  expires_at timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count between 0 and 5),
  send_count integer not null default 0 check (send_count between 0 and 5),
  send_window_started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (qq_email ~ '^[0-9]{5,12}@[[:alnum:]._-]+[.][[:alpha:]]+$')
);

create index if not exists recruit_progress_challenges_expires_idx
  on public.recruit_progress_challenges(expires_at);

alter table public.recruit_progress_challenges enable row level security;
revoke all on table public.recruit_progress_challenges from public, anon, authenticated;
grant all on table public.recruit_progress_challenges to service_role;

revoke all on function public.recruit_my_applications(text) from public, anon, authenticated;
grant execute on function public.recruit_my_applications(text) to service_role;

revoke all on function public.submit_recruit_application(bigint, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_recruit_application(bigint, text, text, text, text, text)
  to service_role;

comment on table public.recruit_progress_challenges is
  'Private one-time email verification challenges for recruitment progress lookup; service_role only.';

commit;
