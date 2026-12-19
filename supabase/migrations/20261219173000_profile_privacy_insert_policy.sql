-- 模块4第4批（隐私与账号设置）：补 profile_privacy 的 authenticated INSERT 策略（G-5）。
-- 背景：profile_privacy 只有 pv_sel / pv_upd 两条 RLS 策略，没有 INSERT 策略；
-- 新账号的行由注册触发器 handle_new_user 建行（on conflict do nothing），现存
-- 10/10 个账号都有行；但触发器之外建号、或触发器曾失败的账号会无行，此时网站
-- MePrivacy.tsx 的 update 影响 0 行、隐私开关保存静默失败（toggle 只按 error
-- 判，不查影响行数）。补 INSERT 策略后，原生用 upsert（onConflict=profile_id）
-- 保存隐私开关，无行时自动建行、不再静默失败；行级仍只放行本人行。
-- 另对现存无行的账号做一次性回填（默认值建行），当前生产库 10/10 已有行，
-- 回填影响 0 行，仅作防御。
-- 回滚：drop policy if exists pv_ins on public.profile_privacy;（回填行保留，
-- 不删数据）
drop policy if exists pv_ins on public.profile_privacy;
create policy pv_ins on public.profile_privacy
  for insert to authenticated
  with check (profile_id = auth.uid());

insert into public.profile_privacy (profile_id)
select p.id from public.profiles p
where not exists (
  select 1 from public.profile_privacy pp where pp.profile_id = p.id
);
