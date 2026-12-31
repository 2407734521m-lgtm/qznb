-- 删应聘者账号系统（2026-12-31 用户定）：/jobs/account 个人中心、
-- 登录/注册弹窗、专属代码与本人辞职随账号系统一起取消。
-- 两表数据已先全量备份到 workspace/backups/recruit-applicant-accounts-20261231-1556.json
-- （accounts 2 条、sessions 1 条），并回读验证。
-- 两表之间没有外键（只有主键与邮箱格式 CHECK），可直接删。
-- 不动：recruit_verified_emails（扩招还在用）、recruit-verify 函数、
-- recruit_applications / recruit_positions（真实申请与任职数据不动）。
drop table if exists public.recruit_applicant_sessions;
drop table if exists public.recruit_applicant_accounts;
