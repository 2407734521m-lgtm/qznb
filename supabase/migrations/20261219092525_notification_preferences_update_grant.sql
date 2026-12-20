-- 补档（审计第 9 批，2026-12-20）：生产已应用迁移 notification_preferences_update_grant
-- 的仓库记录。同一登记名在生产应用过两次：version 20261219092525 与 20261219173100；
-- 两次内容相同（幂等授权），本文件以第一次的 version 作文件名前缀。
-- 目标表实际是 public.profile_notification_preferences（生产库并无
-- notification_preferences 表）。现行 UPDATE 列授权（生产实测）：
-- authenticated 拥有 (profile_id, preferences, updated_at) 三列。
-- 本文件只补仓库记录，绝不在已应用的生产库上重跑。
grant update (profile_id, preferences, updated_at)
  on public.profile_notification_preferences to authenticated;
