-- 审计第 3 批 C-05：收回 maintenance_notify_emails 的匿名直接插入。
--
-- 现状：mne_ins 是 `for insert to anon, authenticated with check (true)`，
-- 任何人可插任意行。token 列已是 NOT NULL 无默认值（wo55-407），
-- 直接插表不带 token 会失败，但攻击者可自选 token 插入，再调公开确认 RPC
-- public_confirm_maintenance_subscription 自行确认，全程不用收确认邮件，
-- 恢复时受害邮箱仍会收到站方邮件。
--
-- 前端早已不走直插：维护页订阅表单调 maintenance-subscribe Edge Function，
-- 该函数调 submit_maintenance_subscription RPC（SECURITY DEFINER，服务端生成
-- token 并经 email-dispatch 发确认邮件）；确认/退订走公开 RPC；后台只读。
-- 因此把直插收紧为仅管理员，不影响任何现有流程。
begin;

drop policy if exists mne_ins on public.maintenance_notify_emails;
create policy mne_ins on public.maintenance_notify_emails
  for insert to authenticated
  with check (public.my_role() = any (array['admin'::text, 'super_admin'::text]));

commit;
