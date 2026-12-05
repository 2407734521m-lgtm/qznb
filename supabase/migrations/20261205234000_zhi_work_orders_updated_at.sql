-- zhi_work_orders 补 updated_at：工单巡查（zhi-work-orders-5m 两段式）用 updated_at
-- 做 blocked 变更检测（站长改过工单后清 blocked 重试），但建表时没有这一列，
-- 巡查 SQL 每轮报 42703。补列 + 回填 + BEFORE UPDATE 触发器，与既有
-- touch_*_updated_at 模式一致。纯增列，不影响现有读写与 RLS。
alter table public.zhi_work_orders
  add column if not exists updated_at timestamptz not null default now();

update public.zhi_work_orders
set updated_at = coalesce(handled_at, confirmed_at, created_at);

create or replace function public.touch_zhi_work_orders_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_zhi_work_orders_updated_at on public.zhi_work_orders;
create trigger trg_zhi_work_orders_updated_at
  before update on public.zhi_work_orders
  for each row
  execute function public.touch_zhi_work_orders_updated_at();
