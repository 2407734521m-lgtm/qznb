-- 20261231143000_recruit_register_purpose.sql
-- 应聘者账号注册入口：recruit_apply_challenges.purpose 的 CHECK 约束放宽一个值
-- 'register'，供注册时发 6 位验证码（recruit-verify 的 register 用途；验码成功
-- 后签发免码 token，注册完直接去应聘不用再收码）。旧值全部保留。
--
-- 影响：只放宽一个 CHECK 的枚举；不动现有表、函数与授权。
-- 回滚：按下面把约束改回不含 'register' 的版本。
begin;

alter table public.recruit_apply_challenges
  drop constraint if exists recruit_apply_challenges_purpose_check;
alter table public.recruit_apply_challenges
  add constraint recruit_apply_challenges_purpose_check
  check (purpose in ('apply', 'position_request', 'quota_increase', 'pin_reset', 'register'));

commit;
