-- 游客端整改第 3 批 B 线：P3-21（维护通行码 max_uses 上限收至 5 次）。
-- 本迁移（只进仓库，不执行生产库）：
--   1. 表约束：maintenance_private.access_codes 的
--      access_codes_max_uses_check 由 between 1 and 100 改为 between 1 and 5。
--      生产只读核对 2026-12-26：现存 7 个码，max(max_uses)=100，其中
--      max_uses > 5 的有 1 个，且当前无任何未撤销未过期码（live 0），即该
--      100 次码已死、但行仍在——若用普通 ADD CONSTRAINT 全表校验会直接失败，
--      故新约束用 NOT VALID：只约束新增行，存量行一字不动（已发码不受影响）。
--      该行已不可用（redeem 要求 revoked_at is null 且未过期且
--      used_count < max_uses），不存在“旧码仍能用 100 次”的残留风险。
--   2. 发码函数：maintenance_private.admin_create_maintenance_code 的入参
--      校验由 p_max_uses not between 1 and 100 改为 1 and 5（函数体其余一字
--      未动，原文取自 20261031075937_022；031 只改了 redeem 函数，未动本函数）。
--   不动的：6 位数字码长不升；有效期默认 15 分钟不动（p_valid_minutes
--   5–1440 校验不动）；新码发码即吊销旧码的逻辑不动；public 包装器不动。
-- 幂等：DROP CONSTRAINT IF EXISTS + ADD CONSTRAINT、可重复执行；
-- CREATE OR REPLACE 函数可重复执行。
-- 回滚：约束改回 between 1 and 100（NOT VALID 或全表校验均可，存量行
-- 最大 100 本就满足）；函数校验改回 1 and 100。

begin;

alter table maintenance_private.access_codes
  drop constraint if exists access_codes_max_uses_check;
alter table maintenance_private.access_codes
  add constraint access_codes_max_uses_check
  check (max_uses between 1 and 5) not valid;

create or replace function maintenance_private.admin_create_maintenance_code(
  p_valid_minutes integer default 15,
  p_max_uses integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, maintenance_private, extensions
as $fn$
declare
  v_code text;
  v_bytes bytea;
  v_expires timestamptz;
  v_uid uuid := auth.uid();
begin
  if v_uid is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception '管理员权限不足' using errcode = '42501';
  end if;
  if p_valid_minutes not between 5 and 1440 or p_max_uses not between 1 and 5 then  -- P3-21: max_uses cap 100 -> 5
    raise exception '有效期或使用次数超出允许范围' using errcode = '22023';
  end if;

  update maintenance_private.access_codes set revoked_at = now() where revoked_at is null;
  update maintenance_private.access_sessions set revoked_at = now() where revoked_at is null;

  loop
    v_bytes := extensions.gen_random_bytes(4);
    v_code := lpad((
      (get_byte(v_bytes, 0)::bigint * 16777216
       + get_byte(v_bytes, 1)::bigint * 65536
       + get_byte(v_bytes, 2)::bigint * 256
       + get_byte(v_bytes, 3)::bigint) % 1000000
    )::text, 6, '0');
    exit when not exists (
      select 1 from maintenance_private.access_codes
      where code_hash = encode(extensions.digest(convert_to(v_code, 'UTF8'), 'sha256'), 'hex')
    );
  end loop;

  v_expires := now() + make_interval(mins => p_valid_minutes);
  insert into maintenance_private.access_codes(code_hash, created_by, expires_at, max_uses)
  values (encode(extensions.digest(convert_to(v_code, 'UTF8'), 'sha256'), 'hex'), v_uid, v_expires, p_max_uses);

  return jsonb_build_object('code', v_code, 'expires_at', v_expires, 'max_uses', p_max_uses);
end;
$fn$;

commit;
