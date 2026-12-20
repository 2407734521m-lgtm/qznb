-- 补档（审计第 9 批，2026-12-20）：生产已应用迁移 20261212211000_musicdl_v36_release
-- （version 20261212130901，应用时间 2026-12-12 13:09 UTC）的仓库记录。
-- 原始 SQL 未提交进仓库，不可考；本文件按生产库 2026-12-12 的发布行实测值重建
-- （musicdl_app_releases：version_name 3.6、version_code 14、force_update false、
-- min_code 0、published_by null、published_at 2026-12-12 13:09:01 UTC；
-- site_settings 三键已同步到 3.6 / 14），模式照旧版 20261121104500_musicdl_v122_release.sql。
-- 幂等：重复执行不会重复插行、不会重复改值。旧值守卫：3.5 / code 13；
-- 3.5 版 update_notes 原文按生产库上一行实测值给出。
-- 本文件只补仓库记录，绝不在已应用的生产库上重跑。
insert into public.musicdl_app_releases
  (version_name, version_code, apk_url, update_notes, force_update, min_code, published_by, published_at)
select '3.6', 14, 'https://qianzhi.pw/app/qianzhi-musicdl.apk',
  '新版本 3.6：一键登录修好了——点「一键登录」会跳到系统浏览器授权，授权后自动回到 App 完成登录，不用再手动输账号。覆盖安装旧版即可。',
  false, 0, null, '2026-12-12 13:09:01.874411+00'
where not exists (select 1 from public.musicdl_app_releases where version_code = 14);

update public.site_settings
set value = '3.6'
where key = 'musicdl_app_version_name' and value = '3.5';

update public.site_settings
set value = '14'
where key = 'musicdl_app_version_code' and value = '13';

update public.site_settings
set value = '新版本 3.6：一键登录修好了——点「一键登录」会跳到系统浏览器授权，授权后自动回到 App 完成登录，不用再手动输账号。覆盖安装旧版即可。'
where key = 'musicdl_app_update_notes' and value = '新版本 3.5：离线包版——网站代码打包进 App，网站更新自动同步，不用重装 APK；只改图标/权限才需重装。覆盖安装旧版即可。';
