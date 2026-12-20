-- 补档（审计第 9 批，2026-12-20）：生产已应用迁移 profiles_authenticated_update_grant
-- 的仓库记录。同一授权在生产应用过两次：version 20261219084305
-- （登记名 20261219_profiles_authenticated_update_grant）与 version 20261219170000
-- （登记名 profiles_authenticated_update_grant）；两次内容相同，本文件以第一次的
-- version 作文件名前缀。
--
-- ⚠️ 重要：这条授权就是审计 P0（C-01）的漂移来源——它把 profiles 表的 UPDATE
-- 授给了 authenticated，且一共 18 列（含 role、joined、id、created_at、
-- intro_video_status、username、real_name、profile_title、intro_video_path），
-- 而仓库设计（001_init.sql:63-67）只授 8 列自助列；RLS 策略 p_upd 只限 id = auth.uid()
-- 不限列，于是任意注册成员可把自己改成 super_admin。
-- 该漂移已被 P0 修复迁移 20261220_profiles_self_promotion_fix（version 20261219180741，
-- 仓库文件 20261219180741_profiles_self_promotion_fix.sql）取代：先 revoke 再只授
-- 9 列自助列，并加 guard_profile_role_change 触发器。按时间戳顺序执行时
-- （20261219084305 < 20261219170000 < 20261219180741），终态仍为 9 列，安全。
-- 本文件只补仓库记录、留作漂移证据，绝不在已应用的生产库上重跑；
-- 更不要在修复迁移之后单独重跑本文件，那会把 18 列授权重新打开。
grant update
  (display_name, age, personality, signature, bio, hobbies, avatar_path, theme, phone,
   role, joined, id, created_at, intro_video_status, username, real_name,
   profile_title, intro_video_path)
  on public.profiles to authenticated;
