-- 20261231040000_recruit_apply_email_verify.sql
-- （原 20261231030000，2026-12-31 rebase 时改号：main 上 PR #1235 的扩招迁移
-- 已占 20261231030000，Supabase 迁移版本号不可重复，改成本号避让。）
-- 招聘邮箱验证码（应聘提交 + 申请新增岗位 + 扩招申请）：新建 recruit_apply_challenges 表，
-- 照抄 recruit_progress_challenges 的字段与权限，加 purpose 列区分用途，
-- 主键改为 (qq_email, purpose)；同时把 submit_recruit_position_request 的
-- anon/authenticated 授权收回为仅 service_role，新增岗位申请以后只能走
-- recruit-position-request Edge Function（先验码再调 RPC），直调 RPC 绕过
-- 验证码的口子就此堵上。
--
-- 为什么需要新表（不复用 recruit_progress_challenges）：
-- 进度挑战表主键只有 qq_email，且验证码由进度查询消费；应聘提交与新增岗位
-- 申请是匿名游客在“写库之前”的验证，若共用一张表，同一邮箱的进度验证码
-- 会被拿来提交申请（反之亦然），且两种用途的限流计数会互相干扰。
-- 新表 purpose 有 'apply'（应聘提交）、'position_request'（新增岗位申请）与
-- 'quota_increase'（扩招申请，PR #1235 的 recruit-quota 调 recruit-verify 的
-- verify_code 复用，须在 CHECK 里放行，否则扩招的码发不出去也验不过）。
--
-- 为什么需要新函数授权改动：submit_recruit_position_request 目前授 anon
-- 直接执行，任何人直调 RPC 就能绕过验证码；收回后只有 service_role 能调，
-- 唯一入口是 recruit-position-request 函数内的验码后调用。
--
-- 影响：不改任何现有数据、不动现有表与函数体；只新增一张空表、改一个函数
-- 的授权。未部署 recruit-verify / recruit-position-request 之前，旧的直调
-- RPC 路径已收回——新增岗位申请前端与 recruit-position-request 同批上线，
-- 上线前该入口会暂时报权限错（部署与上线必须同一批做完，见 PR 说明）。
-- 回滚：drop table public.recruit_apply_challenges；再执行
-- grant execute on function public.submit_recruit_position_request(text, text,
-- integer, integer, text, text) to anon, authenticated; 恢复旧授权。
begin;

create table if not exists public.recruit_apply_challenges (
  qq_email text not null,
  purpose text not null check (purpose in ('apply', 'position_request', 'quota_increase')),
  code_hash text not null,
  last_sent_at timestamptz not null,
  expires_at timestamptz not null,
  attempt_count integer not null default 0 check (attempt_count between 0 and 5),
  send_count integer not null default 0 check (send_count between 0 and 5),
  send_window_started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (qq_email, purpose),
  check (qq_email ~ '^[0-9]{5,12}@[[:alnum:]._-]+[.][[:alpha:]]+$')
);

create index if not exists recruit_apply_challenges_expires_idx
  on public.recruit_apply_challenges(expires_at);

alter table public.recruit_apply_challenges enable row level security;
revoke all on table public.recruit_apply_challenges from public, anon, authenticated;
grant all on table public.recruit_apply_challenges to service_role;

-- 新增岗位申请 RPC 只许服务端调：验码在 recruit-position-request 里做完才调它。
revoke all on function public.submit_recruit_position_request(text, text, integer, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_recruit_position_request(text, text, integer, integer, text, text)
  to service_role;

comment on table public.recruit_apply_challenges is
  'Private one-time email verification challenges for recruitment application and position requests; service_role only.';

commit;
