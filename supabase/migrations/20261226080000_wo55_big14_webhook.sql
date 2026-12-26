-- 工单 #55 第 14 批（529~537）事件 Webhook 对外推送后端。
--
-- 直接抄 svix/svix-webhooks（https://github.com/svix/svix-webhooks，MIT；
-- GitHub API spdx_id MIT，2026-12-26 实查），见 THIRD_PARTY_NOTICES.md。
-- Svix 是 Rust 服务 + 多语言 SDK，没法原样跑在本站 Supabase 架构上，按原样
-- 逐行移植成 SQL + Edge Function，只改必须适配本站的地方（表名、列名、RPC 名、
-- 事件集合、Postgres 触发器代替 Svix 的应用层事件源），不重新设计模型。
--
-- 逐项出处（上游 main 分支，2026-12-26 实查）：
--   * 订阅模型：订阅 = 事件类型 + 目标 URL + 密钥——本批 webhook_subscriptions
--     即此模型（event_types 多选、target_url、secret_hash + secret_vault_id、
--     is_enabled）；Svix 的 endpoint 模型另有 version / filter / rate-limit，
--     本批不做（见契约 §8）。
--   * 签名：standard-webhooks（Svix JS SDK 直接委托它）：密钥去空白、去
--     `whsec_` 前缀、base64 解码得 key；待签串 = `{msgId}.{unix秒}.{payload}`；
--     签名 = `v1,{base64(HMAC-SHA256(key, 待签串))}`；头为 svix-id /
--     svix-timestamp / svix-signature；验签容差 5 分钟。本批 Edge Function
--     `emit-webhook` 的发送步骤即此签名的移植；密钥生成 `whsec_ + 32 字节
--     随机 base64` 与上游 `EndpointSecret` 同款格式。
--   * 重试：`server/svix-server/config.default.toml` 的 retry_schedule
--     `[5, 300, 1800, 7200, 18000, 36000, 36000]` 秒；本批最多 3 次重试，
--     取前 3 段（5 秒、300 秒、1800 秒），第 3 次重试失败后记 failed。
--   * 投递记录：Svix 每次事件生成一条 MessageAttempt（status / response
--     status code / response body 摘要 / next retry）——本批
--     webhook_deliveries 即此结构的移植（status / http_status /
--     response_summary / retry_count / next_retry_at）；Svix 的投递状态机
--     （pending / sending / success / failed）收敛为 pending / sending /
--     sent / failed（sending 为排空认领态，失联 5 分钟后自动回 pending）。
--
-- 先实查生产库再定方案（2026-12-26，全部以 pg_catalog / information_schema /
-- pg_extension 实查为准，不凭空猜）：
--   * 两张新表、7 个新 RPC 名均无冲突；生产最新登记迁移 20261220190000。
--   * 扩展 `supabase_vault` 已装；`vault.create_secret` /
--     `vault.update_secret` 与 `decrypted_secrets` 视图均存在；`delete_secret`
--     不存在（删密钥直接删 `vault.secrets` 行）；`decrypted_secrets` 的明文列
--     是 `decrypted_secret`（`secret` 列是加密体）；`digest` /
--     `gen_random_bytes` 在 `extensions` schema（pgcrypto 1.3）。
--   * 事件源写路径（只读调研，见契约 §4）：入班唯一 choke point 在注册触发器
--     `on_auth_user_created` → `handle_new_user()`；举报成立本仓无写入方，
--     由管理后台直接 UPDATE reports.status（第 12 批 `credit_reports_upheld`
--     触发器已挂在同一跃迁上）；活动满员只在 `member_event_signup` 内、成功
--     INSERT 后 `signup_count == capacity` 的那一次调用里可观测；广播发布
--     本仓无写入方，由管理后台直接 INSERT admin_broadcasts（INSERT 即发布，
--     无状态机）。migrations 里启用过的扩展只有 citext 与 pgcrypto；
--     `pg_net` / `http_post` 零先例，Vault 零先例。
--   * 角色口径：`my_role()`（SECURITY DEFINER + search_path ''）；admin /
--     super_admin 未完成二级 PIN 验证的会话返回 'member'，管理员 RPC 走
--     `my_role()` 即含 PIN 门，本批不绕。
--   * 审计写 `public.admin_audit_logs`（actor 可空）直接插行（与
--     `admin_apply_member_moderation` 同款写法；`log_admin_action_id` 要求
--     auth.uid() 非空且 my_role() 为 admin / super_admin，service_role
--     调不动）。
--   * 生产是 PostgreSQL 17.11。
--
-- 方案决定（用户长期口径：按更好的来、直接选；见契约 §1）：
--   * 触发链路：outbox 模式——`webhook_deliveries` 即投递队列，触发器/RPC
--     直接写 pending 行，`emit-webhook` 每分钟由 cron 排空；不选 pg_net
--     （仓库零先例、要新装扩展），不选写操作方直接调函数（举报与广播的写
--     操作方是独立管理后台，触发器是唯一能覆盖全部写方的观测点）。
--   * 密钥存放：Supabase Vault——`secret_vault_id` + `secret_hash`（SHA-256
--     hex 指纹），明文只经 `get_webhook_secret`（仅 service_role）读
--     `vault.decrypted_secrets`。
--
-- 回滚：drop trigger webhook_member_joined / webhook_report_upheld /
--   webhook_broadcast_published；`member_event_signup` 按
--   20261212150000_event_capacity.sql 原文重建；drop function 7 个 RPC +
--   2 个内部函数；drop table webhook_deliveries / webhook_subscriptions
--   （vault 里的密钥行随订阅删自动清理，无残留）。

-- §0. 订阅表：Svix endpoint 模型的移植（一行 = 一个订阅）。
create table if not exists public.webhook_subscriptions (
  id bigint generated always as identity primary key,
  event_types text[] not null check (pg_catalog.cardinality(event_types) between 1 and 4),
  target_url text not null check (pg_catalog.char_length(target_url) between 1 and 1000 and pg_catalog.left(target_url, 8) = 'https://'),
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  secret_vault_id uuid not null,
  is_enabled boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint webhook_subscriptions_event_types_subset_check check (
    event_types <@ array['member_joined', 'report_upheld', 'event_full', 'broadcast_published']
  )
);
alter table public.webhook_subscriptions enable row level security;
revoke all on table public.webhook_subscriptions from public, anon;
grant select on table public.webhook_subscriptions to authenticated;
drop policy if exists ws_sel on public.webhook_subscriptions;
create policy ws_sel on public.webhook_subscriptions
  for select to authenticated
  using (coalesce(public.my_role(), '') = 'super_admin');

-- §0. 投递表：Svix MessageAttempt 的移植（一行 = 一次投递尝试的记录；
-- 同时是 outbox 队列：pending 行即待排空调度）。
create table if not exists public.webhook_deliveries (
  id bigint generated always as identity primary key,
  subscription_id bigint not null references public.webhook_subscriptions(id) on delete cascade,
  event_id text not null,
  event_type text not null check (event_type in ('member_joined', 'report_upheld', 'event_full', 'broadcast_published')),
  payload jsonb not null,
  payload_text text not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  http_status integer,
  response_summary text,
  retry_count integer not null default 0 check (retry_count between 0 and 3),
  next_retry_at timestamptz not null default pg_catalog.now(),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
create index if not exists wd_pending_idx on public.webhook_deliveries (status, next_retry_at);
create index if not exists wd_sub_idx on public.webhook_deliveries (subscription_id, created_at desc);
create index if not exists wd_event_idx on public.webhook_deliveries (event_id);
alter table public.webhook_deliveries enable row level security;
revoke all on table public.webhook_deliveries from public, anon;
grant select on table public.webhook_deliveries to authenticated;
drop policy if exists wd_sel on public.webhook_deliveries;
create policy wd_sel on public.webhook_deliveries
  for select to authenticated
  using (coalesce(public.my_role(), '') in ('admin', 'super_admin'));

-- §1. 内部函数：事件入队（触发器/RPC 调；不对外 grant）。
create or replace function public.internal_record_webhook_event(
  p_event_type text, p_event_id text, p_data jsonb
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_msg_id text := pg_catalog.gen_random_uuid()::text;
  v_envelope jsonb;
begin
  if p_event_type not in ('member_joined', 'report_upheld', 'event_full', 'broadcast_published') then
    return;
  end if;
  v_envelope := pg_catalog.jsonb_build_object(
    'id', v_msg_id,
    'type', p_event_type,
    'timestamp', pg_catalog.to_char((pg_catalog.now() at time zone 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'data', coalesce(p_data, '{}'::jsonb)
  );
  insert into public.webhook_deliveries (
    subscription_id, event_id, event_type, payload, payload_text,
    status, retry_count, next_retry_at
  )
  select s.id, v_msg_id, p_event_type, v_envelope, v_envelope::text,
    'pending', 0, pg_catalog.now()
  from public.webhook_subscriptions s
  where s.is_enabled and p_event_type = any (s.event_types);
end;
$function$;
revoke all on function public.internal_record_webhook_event(text, text, jsonb) from public, anon, authenticated;

-- §1. 内部函数：取订阅密钥明文（只供 Edge Function 的 service_role 调）。
create or replace function public.get_webhook_secret(p_subscription_id bigint)
returns text
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_vault_id uuid;
  v_secret text;
begin
  select s.secret_vault_id into v_vault_id
  from public.webhook_subscriptions s
  where s.id = p_subscription_id;
  if v_vault_id is null then
    raise exception 'webhook secret not found';
  end if;
  select d.decrypted_secret into v_secret
  from vault.decrypted_secrets d
  where d.id = v_vault_id;
  if v_secret is null then
    raise exception 'webhook secret not found';
  end if;
  return v_secret;
end;
$function$;
revoke all on function public.get_webhook_secret(bigint) from public, anon, authenticated;
grant execute on function public.get_webhook_secret(bigint) to service_role;

-- §2. 529/534/537：创建订阅（密钥只返回这一次；库里只存哈希 + vault 引用）。
create or replace function public.admin_create_webhook_subscription(
  p_event_types text[], p_target_url text, p_is_enabled boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_secret text;
  v_vault_id uuid;
  v_row public.webhook_subscriptions%rowtype;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_event_types is null or pg_catalog.cardinality(p_event_types) < 1
     or pg_catalog.cardinality(p_event_types) > 4 then
    raise exception 'event types must contain 1 to 4 types';
  end if;
  if exists (select 1 from pg_catalog.unnest(p_event_types) as t(v)
             where v not in ('member_joined', 'report_upheld', 'event_full', 'broadcast_published')) then
    raise exception 'invalid event type';
  end if;
  if (select pg_catalog.count(distinct v) from pg_catalog.unnest(p_event_types) as v)
     <> pg_catalog.cardinality(p_event_types) then
    raise exception 'duplicate event type';
  end if;
  if p_target_url is null or pg_catalog.char_length(p_target_url) < 1
     or pg_catalog.char_length(p_target_url) > 1000
     or pg_catalog.left(p_target_url, 8) <> 'https://' then
    raise exception 'target_url must be an https url';
  end if;
  if p_is_enabled is null then
    raise exception 'invalid enabled flag';
  end if;

  v_secret := 'whsec_' || pg_catalog.encode(extensions.gen_random_bytes(32), 'base64');
  v_vault_id := vault.create_secret(v_secret, 'webhook-sub-' || pg_catalog.gen_random_uuid()::text, 'webhook subscription secret');

  insert into public.webhook_subscriptions (event_types, target_url, secret_hash, secret_vault_id, is_enabled, created_by)
  values (
    p_event_types, p_target_url,
    pg_catalog.encode(extensions.digest(v_secret, 'sha256'), 'hex'),
    v_vault_id, p_is_enabled, v_actor
  )
  returning * into v_row;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'webhook_subscription_created',
    pg_catalog.jsonb_build_object('subscription_id', v_row.id, 'target_url', p_target_url));

  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'event_types', v_row.event_types,
    'target_url', v_row.target_url,
    'secret', v_secret,
    'secret_fingerprint', pg_catalog.left(v_row.secret_hash, 12),
    'is_enabled', v_row.is_enabled,
    'created_by', v_row.created_by,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at
  );
end;
$function$;
revoke all on function public.admin_create_webhook_subscription(text[], text, boolean) from public, anon;
grant execute on function public.admin_create_webhook_subscription(text[], text, boolean) to authenticated;

-- §2. 534：订阅列表（不含明文、不含完整哈希，只有指纹）。
create or replace function public.admin_list_webhook_subscriptions()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  return (
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', s.id,
          'event_types', s.event_types,
          'target_url', s.target_url,
          'secret_fingerprint', pg_catalog.left(s.secret_hash, 12),
          'is_enabled', s.is_enabled,
          'created_by', s.created_by,
          'created_at', s.created_at,
          'updated_at', s.updated_at
        ) order by s.created_at desc, s.id desc
      ),
      '[]'::jsonb
    )
    from public.webhook_subscriptions s
  );
end;
$function$;
revoke all on function public.admin_list_webhook_subscriptions() from public, anon;
grant execute on function public.admin_list_webhook_subscriptions() to authenticated;

-- §2. 534：更新订阅（只改传了的字段，null = 不改）。
create or replace function public.admin_update_webhook_subscription(
  p_id bigint, p_event_types text[] default null,
  p_target_url text default null, p_is_enabled boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_row public.webhook_subscriptions%rowtype;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_event_types is not null then
    if pg_catalog.cardinality(p_event_types) < 1 or pg_catalog.cardinality(p_event_types) > 4 then
      raise exception 'event types must contain 1 to 4 types';
    end if;
    if exists (select 1 from pg_catalog.unnest(p_event_types) as t(v)
               where v not in ('member_joined', 'report_upheld', 'event_full', 'broadcast_published')) then
      raise exception 'invalid event type';
    end if;
    if (select pg_catalog.count(distinct v) from pg_catalog.unnest(p_event_types) as v)
       <> pg_catalog.cardinality(p_event_types) then
      raise exception 'duplicate event type';
    end if;
  end if;
  if p_target_url is not null then
    if pg_catalog.char_length(p_target_url) < 1 or pg_catalog.char_length(p_target_url) > 1000
       or pg_catalog.left(p_target_url, 8) <> 'https://' then
      raise exception 'target_url must be an https url';
    end if;
  end if;

  update public.webhook_subscriptions s set
    event_types = coalesce(p_event_types, s.event_types),
    target_url = coalesce(p_target_url, s.target_url),
    is_enabled = coalesce(p_is_enabled, s.is_enabled),
    updated_at = pg_catalog.now()
  where s.id = p_id
  returning * into v_row;
  if not found then
    raise exception 'subscription not found';
  end if;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'webhook_subscription_updated',
    pg_catalog.jsonb_build_object('subscription_id', p_id));

  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'event_types', v_row.event_types,
    'target_url', v_row.target_url,
    'secret_fingerprint', pg_catalog.left(v_row.secret_hash, 12),
    'is_enabled', v_row.is_enabled,
    'created_by', v_row.created_by,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at
  );
end;
$function$;
revoke all on function public.admin_update_webhook_subscription(bigint, text[], text, boolean) from public, anon;
grant execute on function public.admin_update_webhook_subscription(bigint, text[], text, boolean) to authenticated;

-- §2. 534/537：删除订阅（同时清 vault 里的密钥行；清失败不阻断，记进审计）。
create or replace function public.admin_delete_webhook_subscription(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_vault_id uuid;
  v_cleaned boolean := false;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  select s.secret_vault_id into v_vault_id
  from public.webhook_subscriptions s
  where s.id = p_id;
  if v_vault_id is null then
    raise exception 'subscription not found';
  end if;

  begin
    delete from vault.secrets where id = v_vault_id;
    v_cleaned := true;
  exception when others then
    v_cleaned := false;
  end;

  delete from public.webhook_subscriptions where id = p_id;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'webhook_subscription_deleted',
    pg_catalog.jsonb_build_object('subscription_id', p_id, 'vault_cleanup', v_cleaned));

  return pg_catalog.jsonb_build_object('deleted', true, 'vault_cleanup', v_cleaned);
end;
$function$;
revoke all on function public.admin_delete_webhook_subscription(bigint) from public, anon;
grant execute on function public.admin_delete_webhook_subscription(bigint) to authenticated;

-- §2. 535：测试推送（建一条测试投递；前端随后调 emit-webhook 的 send 动作立即发出）。
create or replace function public.admin_test_webhook_subscription(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_row public.webhook_subscriptions%rowtype;
  v_type text;
  v_msg_id text := 'test-' || pg_catalog.gen_random_uuid()::text;
  v_envelope jsonb;
  v_delivery_id bigint;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  select * into v_row from public.webhook_subscriptions where id = p_id;
  if not found then
    raise exception 'subscription not found';
  end if;
  if not v_row.is_enabled then
    raise exception 'subscription disabled';
  end if;
  v_type := v_row.event_types[1];
  v_envelope := pg_catalog.jsonb_build_object(
    'id', v_msg_id,
    'type', v_type,
    'timestamp', pg_catalog.to_char((pg_catalog.now() at time zone 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'data', pg_catalog.jsonb_build_object('test', true)
  );
  insert into public.webhook_deliveries (
    subscription_id, event_id, event_type, payload, payload_text,
    status, retry_count, next_retry_at
  )
  values (p_id, v_msg_id, v_type, v_envelope, v_envelope::text, 'pending', 0, pg_catalog.now())
  returning id into v_delivery_id;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'webhook_subscription_tested',
    pg_catalog.jsonb_build_object('subscription_id', p_id, 'delivery_id', v_delivery_id));

  return pg_catalog.jsonb_build_object(
    'delivery_id', v_delivery_id,
    'event_type', v_type,
    'status', 'pending'
  );
end;
$function$;
revoke all on function public.admin_test_webhook_subscription(bigint) from public, anon;
grant execute on function public.admin_test_webhook_subscription(bigint) to authenticated;

-- §2. 536：投递记录查询（按订阅 / 状态筛选）。
create or replace function public.admin_list_webhook_deliveries(
  p_subscription_id bigint default null, p_status text default null,
  p_limit integer default 50, p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_total bigint;
  v_rows jsonb;
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid limit';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'invalid offset';
  end if;
  if p_status is not null and p_status not in ('pending', 'sending', 'sent', 'failed') then
    raise exception 'invalid status filter';
  end if;

  select pg_catalog.count(*) into v_total
  from public.webhook_deliveries d
  where (p_subscription_id is null or d.subscription_id = p_subscription_id)
    and (p_status is null or d.status = p_status);

  -- 分页必须在聚合前对源行生效：内层先 limit / offset，jsonb_agg 只聚合
  -- 已是标量的 jsonb 列（直接对复合行聚合会包一层列名，见第 13 批回归第 2 组）。
  select coalesce(pg_catalog.jsonb_agg(t.v), '[]'::jsonb) into v_rows
  from (
    select pg_catalog.jsonb_build_object(
      'id', d.id,
      'subscription_id', d.subscription_id,
      'target_url', s.target_url,
      'event_id', d.event_id,
      'event_type', d.event_type,
      'payload', d.payload,
      'status', d.status,
      'http_status', d.http_status,
      'response_summary', d.response_summary,
      'retry_count', d.retry_count,
      'next_retry_at', d.next_retry_at,
      'created_at', d.created_at,
      'updated_at', d.updated_at
    ) as v
    from public.webhook_deliveries d
    left join public.webhook_subscriptions s on s.id = d.subscription_id
    where (p_subscription_id is null or d.subscription_id = p_subscription_id)
      and (p_status is null or d.status = p_status)
    order by d.created_at desc, d.id desc
    limit p_limit offset p_offset
  ) t;

  return pg_catalog.jsonb_build_object(
    'total', v_total,
    'rows', v_rows,
    'limit', p_limit,
    'offset', p_offset
  );
end;
$function$;
revoke all on function public.admin_list_webhook_deliveries(bigint, text, integer, integer) from public, anon;
grant execute on function public.admin_list_webhook_deliveries(bigint, text, integer, integer) to authenticated;

-- §2. 536：手动重推（只许 failed 的行；重置后前端调 emit-webhook 的 send 立即发出）。
create or replace function public.admin_retry_webhook_delivery(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_row public.webhook_deliveries%rowtype;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  select * into v_row from public.webhook_deliveries where id = p_id;
  if not found then
    raise exception 'delivery not found';
  end if;
  if v_row.status <> 'failed' then
    return pg_catalog.jsonb_build_object(
      'retried', false,
      'reason', 'delivery status is ' || v_row.status
    );
  end if;

  update public.webhook_deliveries set
    status = 'pending',
    retry_count = 0,
    http_status = null,
    response_summary = null,
    next_retry_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  where id = p_id;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'webhook_delivery_retried',
    pg_catalog.jsonb_build_object('delivery_id', p_id, 'subscription_id', v_row.subscription_id));

  return pg_catalog.jsonb_build_object('retried', true, 'delivery_id', p_id, 'status', 'pending');
end;
$function$;
revoke all on function public.admin_retry_webhook_delivery(bigint) from public, anon;
grant execute on function public.admin_retry_webhook_delivery(bigint) to authenticated;

-- §3. 532：新成员入班（注册触发器 on_auth_user_created → handle_new_user
-- 写 profiles 行时 INSERT joined=true；set_joined 等改 joined 的 UPDATE 同款）。
create or replace function public.webhook_member_joined()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_total bigint;
begin
  if TG_OP = 'UPDATE' and coalesce(old.joined, false) then
    return new;
  end if;
  if not coalesce(new.joined, false) then
    return new;
  end if;
  begin
    select pg_catalog.count(*) into v_total from public.profiles where joined;
    perform public.internal_record_webhook_event(
      'member_joined', new.id::text,
      pg_catalog.jsonb_build_object('total_members', v_total)
    );
  exception when others then
    null;
  end;
  return new;
end;
$function$;
revoke all on function public.webhook_member_joined() from public, anon, authenticated;
drop trigger if exists webhook_member_joined on public.profiles;
create trigger webhook_member_joined
  after insert or update of joined on public.profiles
  for each row execute function public.webhook_member_joined();

-- §3. 532：举报成立（pending → done；第 12 批 credit_reports_upheld() 同款条件）。
create or replace function public.webhook_report_upheld()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if old.status = 'pending' and new.status = 'done' then
    begin
      perform public.internal_record_webhook_event(
        'report_upheld', new.id::text,
        pg_catalog.jsonb_build_object('report_id', new.id)
      );
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$function$;
revoke all on function public.webhook_report_upheld() from public, anon, authenticated;
drop trigger if exists webhook_report_upheld on public.reports;
create trigger webhook_report_upheld
  after update of status on public.reports
  for each row execute function public.webhook_report_upheld();

-- §3. 533：广播发布（管理后台直接 INSERT admin_broadcasts，INSERT 即发布）。
create or replace function public.webhook_broadcast_published()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  begin
    perform public.internal_record_webhook_event(
      'broadcast_published', new.id::text,
      pg_catalog.jsonb_build_object('broadcast_id', new.id, 'title', new.title)
    );
  exception when others then
    null;
  end;
  return new;
end;
$function$;
revoke all on function public.webhook_broadcast_published() from public, anon, authenticated;
drop trigger if exists webhook_broadcast_published on public.admin_broadcasts;
create trigger webhook_broadcast_published
  after insert on public.admin_broadcasts
  for each row execute function public.webhook_broadcast_published();

-- §3. 533：活动满员（member_event_signup 内、成功 INSERT 后 signup_count
-- 刚好等于 capacity 的那一次调用；其余一字不动，只加触发段）。
create or replace function public.member_event_signup(p_event_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_event_at timestamptz;
  v_capacity integer;
  v_my_status text;
  v_count bigint;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if not (public.is_member() or public.my_role() in ('admin', 'super_admin')) then
    raise exception 'forbidden';
  end if;
  -- 锁活动行：同一活动的并发报名在此串行化，满员判定与写入不竞态。
  select e.event_at, e.capacity into v_event_at, v_capacity
  from public.events e where e.id = p_event_id
  for update;
  if not found then
    raise exception 'event not found';
  end if;
  if v_event_at is not null and v_event_at < pg_catalog.now() then
    raise exception 'event already started';
  end if;
  if v_capacity is not null then
    select r.status into v_my_status
    from public.event_regs r
    where r.event_id = p_event_id and r.profile_id = v_uid;
    if coalesce(v_my_status, '') <> 'registered' then
      select pg_catalog.count(*) into v_count
      from public.event_regs r
      where r.event_id = p_event_id and r.status = 'registered';
      if v_count >= v_capacity then
        raise exception 'event full';
      end if;
    end if;
  end if;
  insert into public.event_regs (event_id, profile_id, status, checked_in_at)
  values (p_event_id, v_uid, 'registered', null)
  on conflict (event_id, profile_id) do update
    set status = 'registered',
        checked_in_at = null,
        created_at = case
          when public.event_regs.status = 'cancelled' then pg_catalog.now()
          else public.event_regs.created_at
        end;
  select pg_catalog.count(*) into v_count
  from public.event_regs r
  where r.event_id = p_event_id and r.status = 'registered';
  -- 工单 #55 第 14 批（533）：刚满员的那一次报名顺手触发 webhook 投递。
  -- 包在异常块里：投递写失败绝不破坏报名。
  if v_capacity is not null and v_count = v_capacity then
    begin
      perform public.internal_record_webhook_event(
        'event_full',
        p_event_id::text,
        pg_catalog.jsonb_build_object(
          'event_id', p_event_id,
          'title', (select e.title from public.events e where e.id = p_event_id)
        )
      );
    exception when others then
      null;
    end;
  end if;
  return pg_catalog.jsonb_build_object(
    'event_id', p_event_id,
    'signup_count', v_count,
    'my_status', 'registered',
    'my_checked_in_at', null
  );
end;
$function$;

revoke execute on function public.member_event_signup(bigint) from public;
grant execute on function public.member_event_signup(bigint) to authenticated, service_role;
