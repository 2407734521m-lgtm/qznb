-- 模块4第3批（资料编辑）：补 profiles 的 authenticated UPDATE 表授权。
-- 背景：p_upd RLS 策略早已存在（仅本人行，id = auth.uid()），RLS 已开启；
-- 但 authenticated 角色缺 UPDATE 表授权，网站 MyProfile.tsx 的直写与原生
-- 资料编辑都会报 42501。补授权后 RLS 仍只放行本人行，不放宽任何行级权限。
-- profile_contacts / profile_privacy / avatars 桶的授权已核实齐全，无需改动。
-- 回滚：revoke update on public.profiles from authenticated;
grant update on public.profiles to authenticated;
