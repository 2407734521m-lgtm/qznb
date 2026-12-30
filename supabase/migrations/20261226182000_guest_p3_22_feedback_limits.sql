-- 游客端整改第 3 批 B 线：P3-22（反馈 feedbacks 匿名提交限流）。
-- 本迁移（只进仓库，不执行生产库）：
--   现状：fb_ins（029）只校验 user_id is not distinct from auth.uid()——
--   anon 只能 user_id is null、不可冒充他人身份是优点，保留不动；但内容
--   （<=1000 字）可被脚本批量刷，无任何限流。
--   RPC/表层做不到每 IP 限流（PostgREST 直插表，没有函数入口；Turnstile /
--   每 IP 须 Edge 层另做，见下）。只做最小可行的两道表层防线：
--   1. 同一分钟同内容去重：唯一索引 (md5(content), date_trunc('minute', created_at, 'UTC'))。
--      同一分钟内一字不差的重复提交直接报唯一冲突、插不进去，杀死“同一份
--      文案循环刷”的脚本；换内容、换分钟不受影响。
--      注意：date_trunc 两参数版对 timestamptz 是 STABLE（结果随 TimeZone
--      变），不能进索引表达式，故用三参数版显式 'UTC'；触发器的分钟桶
--      同样用 UTC，两边口径一致（生产库时区本就是 UTC，此举只为确定性）。
--      生产只读核对 2026-12-26：feedbacks 表当前 0 行、同分钟同内容重复组 0，
--      建唯一索引安全，不会因存量重复失败。
--   2. 全局分钟桶：BEFORE INSERT 触发器，每分钟全站最多 60 条，超限报
--      错拒绝（'反馈提交过于频繁，请稍后再试'）。60/分钟对正常反馈极宽松
--      （生产现存 0 条），只给刷量一个上界；参考 P2-18 的 advisory 锁 +
--      全局桶写法。
--   触发器另做一件事：new.created_at := now()（服务端时间戳为准）。
--   否则调用方可伪造 created_at 落到旧分钟，同时绕过分钟桶计数与去重索引
--   ——限流若能被一行参数绕过，等于没有。前端唯一写入方 FeedbackModal
--   本就不传 created_at（只传 user_id/name/contact/content/kind），故无
--   正常调用受影响；管理员后台不直接插 feedbacks。
--   触发器函数用 SECURITY DEFINER：feedbacks 开了 RLS 且 anon 无 SELECT
--   策略，非 definer 的触发器在 anon 插入时 count(*) 会被 RLS 挡成 0，
--   桶永远不触发；definer（属主 postgres）才能看到全表计数。
--   不改的：fb_ins 策略不动（user_id 校验保留）、列定义/长度 CHECK 不动、
--   status/kind 约束不动、不改 RLS、不改 Storage。
--   不做的：Turnstile / 每 IP 每小时上限须 Edge Function（dev-feedback
--   入口）或网关层另做；本迁移不假装实现。
-- 幂等：CREATE UNIQUE INDEX IF NOT EXISTS、CREATE OR REPLACE 函数、
-- DROP TRIGGER IF EXISTS + CREATE TRIGGER，可重复执行。
-- 回滚：drop index feedbacks_same_minute_content_uniq；
-- drop trigger feedbacks_minute_bucket_trigger on public.feedbacks；
-- drop function public.feedbacks_minute_bucket_guard()。

begin;

create unique index if not exists feedbacks_same_minute_content_uniq
  on public.feedbacks (md5(content), date_trunc('minute', created_at, 'UTC'));

create or replace function public.feedbacks_minute_bucket_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_bucket timestamptz := pg_catalog.date_trunc('minute', pg_catalog.now(), 'UTC');
  v_count integer;
begin
  -- Server timestamp wins: callers cannot forge created_at into an old
  -- minute to dodge the bucket count and the dedup index below.
  new.created_at := pg_catalog.now();

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('feedback-minute-bucket:' || v_bucket::text, 0));

  select count(*)::integer
    into v_count
    from public.feedbacks
   where created_at >= v_bucket;

  if v_count >= 60 then
    raise exception '反馈提交过于频繁，请稍后再试';
  end if;
  return new;
end;
$function$;

drop trigger if exists feedbacks_minute_bucket_trigger on public.feedbacks;
create trigger feedbacks_minute_bucket_trigger
  before insert on public.feedbacks
  for each row execute function public.feedbacks_minute_bucket_guard();

commit;
