-- 工单 #55 第 17 批补丁 2（2026-12-26 第三轮端到端实测根因）：
-- email_delivery_logs 表的 category / source 两条 CHECK 约束还是旧白名单，
-- 与 email-dispatch 函数内的 ALLOWED_CATEGORIES / ALLOWED_SOURCES 脱节：
-- 函数白名单在第 13 批加了 'multi_channel' / 'dispatch-notification'、
-- 在本批加了 'sla_notice' / 'sla-patrol'，但表 CHECK 从没跟进。
-- 于是 email-dispatch 的 claim insert 一律报 23514 check_violation，
-- 函数回 503 email_log_unavailable，升级邮件 4 封全失败、日志无行。
-- 第 13 批的 dispatch-notification 邮件腿同病（从未端到端验过邮件送达）。
-- 修法：两条 CHECK 各加 2 个值（其余值一字不动）；函数侧白名单已对，
-- 不动。以后函数白名单再加类别/来源时，必须同步改这两条 CHECK。
alter table public.email_delivery_logs
  drop constraint email_delivery_logs_category_check;
alter table public.email_delivery_logs
  add constraint email_delivery_logs_category_check
  check (category = any (array[
    'admin_broadcast'::text, 'maintenance_recovery'::text,
    'maintenance_confirm'::text, 'support_feedback'::text,
    'security_notice'::text, 'friend_notification'::text,
    'product_update'::text, 'system_notice'::text,
    'recruit_notice'::text, 'report_digest'::text,
    'multi_channel'::text, 'sla_notice'::text
  ]));
alter table public.email_delivery_logs
  drop constraint email_delivery_logs_source_check;
alter table public.email_delivery_logs
  add constraint email_delivery_logs_source_check
  check (source = any (array[
    'admin-bulk-email'::text, 'maintenance-notify'::text,
    'dev-feedback'::text, 'friend-request-email'::text,
    'recruit-notify'::text, 'admin-account'::text,
    'maintenance-subscribe'::text, 'login-alert'::text,
    'report-scheduler'::text, 'dispatch-notification'::text,
    'sla-patrol'::text
  ]));
