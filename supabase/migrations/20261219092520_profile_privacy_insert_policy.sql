-- 补档（审计第 9 批，2026-12-20）：生产已应用迁移 profile_privacy_insert_policy
-- 的仓库记录。同一登记名在生产应用过两次：version 20261219092520 与 20261219173000；
-- 两次内容相同（先删后建，幂等），本文件以第一次的 version 作文件名前缀。
-- 现行策略（生产实测）：pv_ins（INSERT，仅 authenticated，
-- with_check profile_id = auth.uid()）；另有 pv_sel 与 pv_upd 同口径，不属本次。
-- 本文件只补仓库记录，绝不在已应用的生产库上重跑。
drop policy if exists pv_ins on public.profile_privacy;
create policy pv_ins on public.profile_privacy
  for insert to authenticated
  with check (profile_id = auth.uid());
