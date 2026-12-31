-- 工单 #55 第 15 批（538~546）开放 API + 第 16 批（547~555）回收站后端。
--
-- 直接抄 Kong（https://github.com/Kong/kong，Apache-2.0；2026-12-31 实查，
-- 多源确认 OSS 核心为 Apache-2.0）与 Directus（https://github.com/directus/directus，
-- 自 v12.0.0 起 MSCL-1.0-GPL，source-available、四周年后转 GPL-3.0；2026-12-31
-- 实查确认，任务清单写的 MSCL-1.0-GPL 与实查一致）的模型，见 THIRD_PARTY_NOTICES.md。
-- Kong 是 OpenResty/Nginx 网关 + Lua 插件，没法原样跑在本站 Supabase 架构上；
-- Directus 是 Node 服务 + 自有 App，同样没法原样跑。按第 14 批 Svix 的先例，
-- 把模型按原样逐行移植成 SQL + Edge Function，只改必须适配本站的地方
-- （表名、列名、RPC 名、事件/接口集合、Postgres 代替网关进程），不重新设计模型。
--
-- 逐项出处（上游 main 分支，2026-12-31 实查）：
--   * Kong 实体：Consumer（消费者）+ key-auth credential（一行 = 一个 Key）
--     + rate-limiting 插件（per-consumer 限额、超限 429）。本批 api_consumers /
--     api_keys 即此模型（consumer_id、key_hash、scopes、per_minute_limit、
--     expires_at、revoked_at）；Kong 的 key-auth 认 `X-API-Key` 头或 `apikey`
--     查询参数，本批 Edge Function `public-api` 同款认法；Kong 的 rate-limiting
--     超限回 429 + `RateLimit-Limit` / `RateLimit-Remaining` / `RateLimit-Reset`
--     头，本批同款（见 public-api/index.ts）。
--   * Kong 的 key-auth 默认把 Key 明文存库；本批按任务清单 539 收紧为只存
--     SHA-256 hex（验签时对传入 Key 同款哈希再比对），明文只在发 Key 那一次返回。
--   * Directus 修订（revisions）模型：每次内容变动记一条快照（revision 行含
--     collection、item、data 快照、activity），删改可按快照恢复。本批 trash_items
--     即此模型的回收站版（一行 = 一次删除：原表名、原记录 id、删除人、删除时间、
--     快照 JSONB、恢复状态、30 天过期）；Directus 本身没有回收站页，本批的恢复
--     RPC / 每日清理 / 后台页签 / 成员端找回是任务清单 550~553 的本站实现。
--
-- 先实查生产库再定方案（2026-12-31，全部以 information_schema / pg_policies
-- 实查为准，不凭空猜）：
--   * api_consumers / api_keys / api_key_usage / trash_items 四张新表、全部新
--     RPC 名均无冲突；生产最新登记迁移 20261226193000。
--   * deleted_at 列：posts 与 album_photos 已有；love_wall_posts 与
--     app_announcements 没有（本批补）。posts 的 p_sel 生产实况是
--     is_member() AND (moderation_status='visible' OR 作者 OR 管理员)，仓库
--     004_v2 的 is_member() 是旧快照——本批按生产实况收紧。
--   * 删动态 / 删表白 / 删照片今天全是前端直接 `.delete()` 硬删（无删除 RPC）；
--     公告（app_announcements）今天没有任何删除入口（无删除 RPC、无前端删除钮）。
--     本批新增 trash_delete_content 一个 RPC 统管四类：快照 + 置 deleted_at，
--     前端四处删除入口改调它；PostList 第 471 行的失败回滚删（刚建的帖子发图失败
--     后清理）不是用户删除，不动，仍走硬删。
--   * 公开读路径：动态列表走 PostList 等前端直接 select（已按 deleted_at 过滤）；
--     表白公开列表走 love_wall_published()（20261212164500 版，status='published'
--     + 拉黑过滤）；App 公告弹窗走 public_app_announcements()（is_published +
--     show_popup + 未过期 + 未读）；后台公告列表走 admin_list_app_announcements()。
--     本批给后三者各加 `deleted_at is null` 一行；posts 的 p_sel 按 20261205
--     批次的同款写法收紧（软删内容只对作者本人与管理员可见）。
--   * 扩展 `supabase_vault` 已装（第 14 批实查）；本批 API Key 只需哈希比对，
--     不需 Vault、不存明文。`digest` / `gen_random_bytes` 在 `extensions`
--     schema（pgcrypto，第 14 批实查）。
--   * 角色口径：`my_role()`（SECURITY DEFINER + search_path ''）；admin /
--     super_admin 未完成二级 PIN 验证的会话返回 'member'，管理员 RPC 走
--     `my_role()` 即含 PIN 门，本批不绕。开放 API 的管理操作只许 super_admin
--     （Key 能读全站公开数据，与改邮件发件域同级风险）；回收站恢复只许本人或
--     超管（任务清单 554）；回收站列表 admin / super_admin。
--   * 审计写 `public.admin_audit_logs`（actor 可空）直接插行（与第 14 批同款）。
--   * 生产是 PostgreSQL 17.11。
--
-- 方案决定（用户长期口径：按更好的来、直接选）：
--   * 开放 API 不部署 Kong 网关进程：验签 + 限流 + 记调用全部收进 Edge
--     Function `public-api`（Kong key-auth + rate-limiting 插件的移植），
--     verify_jwt=false（调用方没有本站 JWT，Key 本身就是凭证；同款先例
--     recruit-apply 公开入口 --no-verify-jwt）。公开读只开放只读类两项
--     （543）：公开动态列表、成员统计；不开放写接口。
--   * 回收站不硬删改软删：删 = 快照 + 置 deleted_at（关联的评论/点赞/附件行
--     留在库里，恢复时一并回来）；30 天后每日清理才真删行。照片/动态的存储
--     文件删除时不删（恢复要它），只在每日清理真删行时由 trash-cleanup
--     Edge Function 顺手清存储文件（尽力而为，失败不阻断）。
--   * 公告的删除入口今天不存在：后端先支持 announcement 一种（超管删公告进
--     回收站）；后台公告列表里的删除按钮随本批前端一起补（见 qznb-admin PR）。
--
-- 影响：只加 4 张表、2 列、收紧 1 条 SELECT 策略、给 3 个公开读函数各加一行
--   deleted_at 过滤。不改任何现有行数据；新列全为 NULL 时成员端可见性与改前
--   完全一致（posts 的 p_sel 收紧只影响 deleted_at 非空的行，今天生产库
--   posts.deleted_at 是否有非空行见下——实查时 posts 已有 deleted_at 列但
--   旧硬删路径从不写它，预期全 NULL；若有非空行，那些行本就只对作者/管理员可见，
--   与 20261205 批次对 album_photos 的处理一致）。
-- 回滚：drop function 全部新 RPC + internal_verify_api_key；
--   love_wall_published() / public_app_announcements() /
--   admin_list_app_announcements() 按迁移前原文重建（见本文件末尾注释）；
--   p_sel 按生产实况原文重建；drop table api_key_usage / api_keys /
--   api_consumers / trash_items；新列可保留（NULL 无副作用）或 alter table
--   drop column。审计日志 admin_audit_logs 的历史行不受影响。
--   Edge Function public-api / trash-cleanup 下线：supabase functions delete。

-- §0. 538：消费者表：Kong Consumer 的移植（一行 = 一个调用方）。
create table if not exists public.api_consumers (
  id bigint generated always as identity primary key,
  name text not null check (pg_catalog.char_length(pg_catalog.btrim(name)) between 1 and 100),
  purpose text not null default '' check (pg_catalog.char_length(purpose) <= 500),
  created_by uuid,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now()
);
alter table public.api_consumers enable row level security;
revoke all on table public.api_consumers from public, anon;
grant select on table public.api_consumers to authenticated;
drop policy if exists ac_sel on public.api_consumers;
create policy ac_sel on public.api_consumers
  for select to authenticated
  using (coalesce(public.my_role(), '') = 'super_admin');

-- §0. 539：Key 表：Kong key-auth credential 的移植（一行 = 一个 Key；库里只存哈希）。
create table if not exists public.api_keys (
  id bigint generated always as identity primary key,
  consumer_id bigint not null references public.api_consumers(id) on delete cascade,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  key_prefix text not null check (pg_catalog.char_length(key_prefix) between 1 and 12),
  scopes text[] not null check (pg_catalog.cardinality(scopes) between 1 and 2),
  per_minute_limit integer not null default 60 check (per_minute_limit between 1 and 1000),
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint api_keys_scopes_subset_check check (
    scopes <@ array['posts.read', 'members.stats']
  )
);
create index if not exists ak_consumer_idx on public.api_keys (consumer_id, created_at desc);
create index if not exists ak_hash_idx on public.api_keys (key_hash);
alter table public.api_keys enable row level security;
revoke all on table public.api_keys from public, anon;
grant select on table public.api_keys to authenticated;
drop policy if exists ak_sel on public.api_keys;
create policy ak_sel on public.api_keys
  for select to authenticated
  using (coalesce(public.my_role(), '') = 'super_admin');

-- §0. 540：用量表：Kong rate-limiting 计数 + 调用日志的移植（一行 = 一次调用）。
create table if not exists public.api_key_usage (
  id bigint generated always as identity primary key,
  key_id bigint not null references public.api_keys(id) on delete cascade,
  endpoint text not null check (endpoint in ('posts', 'members.stats')),
  status_code integer not null,
  created_at timestamptz not null default pg_catalog.now()
);
create index if not exists aku_key_time_idx on public.api_key_usage (key_id, created_at desc);
create index if not exists aku_time_idx on public.api_key_usage (created_at);
alter table public.api_key_usage enable row level security;
revoke all on table public.api_key_usage from public, anon;
grant select on table public.api_key_usage to authenticated;
drop policy if exists aku_sel on public.api_key_usage;
create policy aku_sel on public.api_key_usage
  for select to authenticated
  using (coalesce(public.my_role(), '') = 'super_admin');

-- §0. 547：回收站表：Directus 修订快照模型的回收站版（一行 = 一次删除）。
create table if not exists public.trash_items (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('post', 'confession', 'announcement', 'photo')),
  original_table text not null,
  original_id text not null,
  deleted_by uuid,
  snapshot jsonb not null,
  status text not null default 'trashed' check (status in ('trashed', 'restored', 'purged')),
  deleted_at timestamptz not null default pg_catalog.now(),
  expires_at timestamptz not null,
  restored_at timestamptz,
  purged_at timestamptz
);
-- 同一条记录同时只能有一行活着的 trashed 行（恢复/彻底删除后可再次进回收站，
-- 所以不能对 (kind, original_id, status) 建全量唯一约束——第二次恢复会撞上
-- 第一次恢复留下的 restored 行；只对 trashed 状态建部分唯一索引）。
create unique index if not exists ti_one_live_trashed_idx
  on public.trash_items (kind, original_id) where status = 'trashed';
create index if not exists ti_deleted_by_idx on public.trash_items (deleted_by, deleted_at desc);
create index if not exists ti_expires_idx on public.trash_items (status, expires_at);
create index if not exists ti_kind_idx on public.trash_items (kind, deleted_at desc);
alter table public.trash_items enable row level security;
revoke all on table public.trash_items from public, anon;
grant select on table public.trash_items to authenticated;
drop policy if exists ti_sel on public.trash_items;
create policy ti_sel on public.trash_items
  for select to authenticated
  using (
    coalesce(public.my_role(), '') in ('admin', 'super_admin')
    or deleted_by = auth.uid()
  );

-- §1. 547/548/549：补 deleted_at 列（posts 与 album_photos 生产库已有，不动）。
alter table public.love_wall_posts
  add column if not exists deleted_at timestamptz;
alter table public.app_announcements
  add column if not exists deleted_at timestamptz;
grant select (deleted_at) on public.love_wall_posts to authenticated;

-- §2. 548/549：posts 的 p_sel 按生产实况收紧——软删内容只对作者本人与管理员可见
--    （20261205 批次对 album_photos / timelines / wishes 的同款写法）。
--    生产实况原文（pg_policies，2026-12-31 实查）：
--    is_member() AND (moderation_status='visible' OR 作者 OR 管理员)。
drop policy if exists p_sel on public.posts;
create policy p_sel on public.posts for select to authenticated using (
  public.is_member()
  and (
    (moderation_status = 'visible' and deleted_at is null)
    or author_id = auth.uid()
    or public.my_role() = any (array['admin', 'super_admin'])
  )
);

-- §2. 548：表白公开列表不再返回已进回收站的投稿（20261212164500 版原文 + 一行）。
create or replace function public.love_wall_published()
returns table (
  id uuid,
  recipient_name text,
  category text,
  content text,
  is_anonymous boolean,
  author_display_name text,
  status text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path to ''
as $function$
  select p.id, p.recipient_name, p.category, p.content, p.is_anonymous,
    case when p.is_anonymous then null
      else coalesce(nullif(btrim(pr.display_name), ''), pr.username::text)::text end,
    p.status, p.created_at
  from public.love_wall_posts p
  left join public.profiles pr on pr.id = p.author_id
  where auth.uid() is not null
    and p.status = 'published'
    and p.deleted_at is null
    and not exists (
      select 1 from public.user_blocks b
      where b.blocker_id = auth.uid() and b.blocked_id = p.author_id
    )
  order by p.created_at desc
  limit 100;
$function$;

-- §2. 549：App 公告弹窗不再弹已进回收站的公告（生产实况版原文 + 一行；旧版只返 4 列，生产现返 9 列，照旧版会报 42P13）。
create or replace function public.public_app_announcements()
returns table(
  id bigint,
  title text,
  body text,
  created_at timestamptz,
  visual_style text,
  image_url text,
  action_url text,
  action_label text,
  starts_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select a.id, a.title, a.body, a.created_at,
         a.visual_style, a.image_url, a.action_url, a.action_label, a.starts_at
    from public.app_announcements a
   where auth.uid() is not null
     and exists (
       select 1 from public.profiles p
        where p.id = auth.uid() and p.joined = true
     )
     and exists (
       select 1 from public.member_presence mp
        where mp.profile_id = auth.uid() and mp.client_platform = 'mobile'
     )
     and a.is_published = true
     and a.show_popup = true
     and a.deleted_at is null
     and (a.expires_at is null or a.expires_at > now())
     and (a.starts_at is null or a.starts_at <= now())
     and not exists (
       select 1 from public.app_announcement_reads rd
        where rd.announcement_id = a.id and rd.profile_id = auth.uid()
     )
   order by a.published_at desc
   limit 5;
$function$;

-- §2. 549：后台公告列表不再列出已进回收站的公告（生产实况版原文 + 一行过滤；旧版只返 8 列，生产现返 13 列，照旧版会报 42P13）。
create or replace function public.admin_list_app_announcements()
returns table(
  id bigint,
  title text,
  body text,
  show_popup boolean,
  is_published boolean,
  published_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz,
  visual_style text,
  image_url text,
  action_url text,
  action_label text,
  starts_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  return query
  select a.id, a.title, a.body, a.show_popup, a.is_published,
         a.published_at, a.expires_at, a.created_at,
         a.visual_style, a.image_url, a.action_url, a.action_label, a.starts_at
    from public.app_announcements a
   where a.deleted_at is null
   order by a.created_at desc
   limit 50;
end;
$function$;

-- §3. 541：内部验签（只供 Edge Function `public-api` 的 service_role 调；
--    Key 明文绝不进库、不进日志：函数只收 SHA-256 hex，返回 Key 元数据与限额）。
create or replace function public.internal_verify_api_key(p_key_hash text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row public.api_keys%rowtype;
  v_count bigint;
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    return pg_catalog.jsonb_build_object('valid', false, 'reason', 'invalid key format');
  end if;
  select * into v_row from public.api_keys where key_hash = p_key_hash;
  if not found then
    return pg_catalog.jsonb_build_object('valid', false, 'reason', 'unknown key');
  end if;
  if v_row.revoked_at is not null then
    return pg_catalog.jsonb_build_object('valid', false, 'reason', 'revoked');
  end if;
  if v_row.expires_at is not null and v_row.expires_at <= pg_catalog.now() then
    return pg_catalog.jsonb_build_object('valid', false, 'reason', 'expired');
  end if;
  select pg_catalog.count(*) into v_count
  from public.api_key_usage u
  where u.key_id = v_row.id
    and u.created_at > pg_catalog.now() - interval '1 minute';
  if v_count >= v_row.per_minute_limit then
    return pg_catalog.jsonb_build_object(
      'valid', false, 'reason', 'rate limited',
      'key_id', v_row.id,
      'per_minute_limit', v_row.per_minute_limit,
      'used_in_window', v_count
    );
  end if;
  return pg_catalog.jsonb_build_object(
    'valid', true,
    'key_id', v_row.id,
    'consumer_id', v_row.consumer_id,
    'scopes', v_row.scopes,
    'per_minute_limit', v_row.per_minute_limit,
    'used_in_window', v_count
  );
end;
$function$;
revoke all on function public.internal_verify_api_key(text) from public, anon, authenticated;
grant execute on function public.internal_verify_api_key(text) to service_role;

-- §3. 541：记一次调用（只供 Edge Function `public-api` 的 service_role 调）。
create or replace function public.internal_log_api_key_usage(
  p_key_id bigint, p_endpoint text, p_status_code integer
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_endpoint not in ('posts', 'members.stats') then
    raise exception 'invalid endpoint';
  end if;
  insert into public.api_key_usage (key_id, endpoint, status_code)
  values (p_key_id, p_endpoint, p_status_code);
end;
$function$;
revoke all on function public.internal_log_api_key_usage(bigint, text, integer) from public, anon, authenticated;
grant execute on function public.internal_log_api_key_usage(bigint, text, integer) to service_role;

-- §3. 538：新建消费者（只许超管）。
create or replace function public.admin_create_api_consumer(
  p_name text, p_purpose text default ''
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_row public.api_consumers%rowtype;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_name is null or pg_catalog.char_length(pg_catalog.btrim(p_name)) < 1
     or pg_catalog.char_length(pg_catalog.btrim(p_name)) > 100 then
    raise exception 'name must contain 1 to 100 characters';
  end if;
  if p_purpose is null or pg_catalog.char_length(p_purpose) > 500 then
    raise exception 'purpose must be at most 500 characters';
  end if;

  insert into public.api_consumers (name, purpose, created_by)
  values (pg_catalog.btrim(p_name), p_purpose, v_actor)
  returning * into v_row;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'api_consumer_created',
    pg_catalog.jsonb_build_object('consumer_id', v_row.id, 'name', v_row.name));

  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'purpose', v_row.purpose,
    'created_by', v_row.created_by,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at
  );
end;
$function$;
revoke all on function public.admin_create_api_consumer(text, text) from public, anon;
grant execute on function public.admin_create_api_consumer(text, text) to authenticated;

-- §3. 538：消费者列表（只许超管；附每个消费者的 Key 数）。
create or replace function public.admin_list_api_consumers()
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
          'id', c.id,
          'name', c.name,
          'purpose', c.purpose,
          'key_count', (
            select pg_catalog.count(*) from public.api_keys k where k.consumer_id = c.id
          ),
          'created_by', c.created_by,
          'created_at', c.created_at,
          'updated_at', c.updated_at
        ) order by c.created_at desc, c.id desc
      ),
      '[]'::jsonb
    )
    from public.api_consumers c
  );
end;
$function$;
revoke all on function public.admin_list_api_consumers() from public, anon;
grant execute on function public.admin_list_api_consumers() to authenticated;

-- §3. 542/543：发 Key（只许超管；Key 明文只在这一次返回，库里只存 SHA-256 hex）。
create or replace function public.admin_issue_api_key(
  p_consumer_id bigint, p_scopes text[],
  p_per_minute_limit integer default 60, p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_key text;
  v_hash text;
  v_row public.api_keys%rowtype;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.api_consumers c where c.id = p_consumer_id) then
    raise exception 'consumer not found';
  end if;
  if p_scopes is null or pg_catalog.cardinality(p_scopes) < 1
     or pg_catalog.cardinality(p_scopes) > 2 then
    raise exception 'scopes must contain 1 to 2 scopes';
  end if;
  if exists (select 1 from pg_catalog.unnest(p_scopes) as t(v)
             where v not in ('posts.read', 'members.stats')) then
    raise exception 'invalid scope';
  end if;
  if (select pg_catalog.count(distinct v) from pg_catalog.unnest(p_scopes) as v)
     <> pg_catalog.cardinality(p_scopes) then
    raise exception 'duplicate scope';
  end if;
  if p_per_minute_limit is null or p_per_minute_limit < 1 or p_per_minute_limit > 1000 then
    raise exception 'per minute limit must be between 1 and 1000';
  end if;
  if p_expires_at is not null and p_expires_at <= pg_catalog.now() then
    raise exception 'expires_at must be in the future';
  end if;

  -- Kong key-auth 同款：调用方传整串 Key；本站前缀固定 cm_live_ 以便识别。
  v_key := 'cm_live_' || pg_catalog.encode(extensions.gen_random_bytes(24), 'hex');
  v_hash := pg_catalog.encode(extensions.digest(v_key, 'sha256'), 'hex');

  insert into public.api_keys (
    consumer_id, key_hash, key_prefix, scopes,
    per_minute_limit, expires_at, created_by
  )
  values (
    p_consumer_id, v_hash, pg_catalog.left(v_key, 12), p_scopes,
    p_per_minute_limit, p_expires_at, v_actor
  )
  returning * into v_row;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'api_key_issued',
    pg_catalog.jsonb_build_object(
      'key_id', v_row.id, 'consumer_id', p_consumer_id,
      'scopes', p_scopes, 'key_prefix', v_row.key_prefix));

  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'consumer_id', v_row.consumer_id,
    'key', v_key,
    'key_prefix', v_row.key_prefix,
    'key_fingerprint', pg_catalog.left(v_row.key_hash, 12),
    'scopes', v_row.scopes,
    'per_minute_limit', v_row.per_minute_limit,
    'expires_at', v_row.expires_at,
    'revoked_at', v_row.revoked_at,
    'created_at', v_row.created_at
  );
end;
$function$;
revoke all on function public.admin_issue_api_key(bigint, text[], integer, timestamptz) from public, anon;
grant execute on function public.admin_issue_api_key(bigint, text[], integer, timestamptz) to authenticated;

-- §3. 542：Key 列表（只许超管；不含明文、不含完整哈希，只有前缀与指纹）。
create or replace function public.admin_list_api_keys(p_consumer_id bigint default null)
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
          'id', k.id,
          'consumer_id', k.consumer_id,
          'key_prefix', k.key_prefix,
          'key_fingerprint', pg_catalog.left(k.key_hash, 12),
          'scopes', k.scopes,
          'per_minute_limit', k.per_minute_limit,
          'expires_at', k.expires_at,
          'revoked_at', k.revoked_at,
          'created_by', k.created_by,
          'created_at', k.created_at,
          'updated_at', k.updated_at
        ) order by k.created_at desc, k.id desc
      ),
      '[]'::jsonb
    )
    from public.api_keys k
    where p_consumer_id is null or k.consumer_id = p_consumer_id
  );
end;
$function$;
revoke all on function public.admin_list_api_keys(bigint) from public, anon;
grant execute on function public.admin_list_api_keys(bigint) to authenticated;

-- §3. 545：吊销（只许超管；吊销立即生效，验签时校验 revoked_at）。
create or replace function public.admin_revoke_api_key(p_key_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_row public.api_keys%rowtype;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  update public.api_keys k set
    revoked_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  where k.id = p_key_id and k.revoked_at is null
  returning * into v_row;
  if not found then
    raise exception 'key not found or already revoked';
  end if;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'api_key_revoked',
    pg_catalog.jsonb_build_object('key_id', p_key_id, 'consumer_id', v_row.consumer_id));

  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'consumer_id', v_row.consumer_id,
    'revoked_at', v_row.revoked_at
  );
end;
$function$;
revoke all on function public.admin_revoke_api_key(bigint) from public, anon;
grant execute on function public.admin_revoke_api_key(bigint) to authenticated;

-- §3. 544：用量统计（只许超管；按 Key、按天汇总；429 次数单列）。
create or replace function public.admin_list_api_key_usage(
  p_key_id bigint default null, p_days integer default 7
)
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
  if p_days is null or p_days < 1 or p_days > 90 then
    raise exception 'days must be between 1 and 90';
  end if;
  return (
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'day', to_char(d.day, 'YYYY-MM-DD'),
          'key_id', d.key_id,
          'endpoint', d.endpoint,
          'calls', d.calls,
          'ok', d.ok,
          'rate_limited', d.rate_limited
        ) order by d.day desc, d.key_id, d.endpoint
      ),
      '[]'::jsonb
    )
    from (
      select date_trunc('day', u.created_at) as day,
        u.key_id, u.endpoint,
        pg_catalog.count(*)::bigint as calls,
        pg_catalog.count(*) filter (where u.status_code between 200 and 299)::bigint as ok,
        pg_catalog.count(*) filter (where u.status_code = 429)::bigint as rate_limited
      from public.api_key_usage u
      where (p_key_id is null or u.key_id = p_key_id)
        and u.created_at >= pg_catalog.now() - (p_days::text || ' days')::interval
      group by date_trunc('day', u.created_at), u.key_id, u.endpoint
    ) d
  );
end;
$function$;
revoke all on function public.admin_list_api_key_usage(bigint, integer) from public, anon;
grant execute on function public.admin_list_api_key_usage(bigint, integer) to authenticated;

-- §4. 548/549：删进回收站（四类统一入口；快照 + 置 deleted_at；不真删行、不清存储文件）。
--    p_original_id 用 text：动态/公告/照片是 bigint，表白是 uuid。
create or replace function public.trash_delete_content(p_kind text, p_original_id text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_uid uuid := auth.uid();
  v_table text;
  v_snapshot jsonb;
  v_owner uuid;
  v_deleted_at timestamptz;
  v_id_bigint bigint;
  v_id_uuid uuid;
  v_trash_id bigint;
  v_expires_at timestamptz := pg_catalog.now() + interval '30 days';
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  if p_kind not in ('post', 'confession', 'announcement', 'photo') then
    raise exception 'invalid kind';
  end if;
  if p_original_id is null or pg_catalog.btrim(p_original_id) = '' then
    raise exception 'invalid id';
  end if;

  if p_kind = 'post' then
    v_table := 'posts';
    begin v_id_bigint := p_original_id::bigint;
    exception when others then raise exception 'invalid id'; end;
    select to_jsonb(p), p.author_id, p.deleted_at
      into v_snapshot, v_owner, v_deleted_at
      from public.posts p where p.id = v_id_bigint;
    if not found then raise exception 'content not found'; end if;
    if v_deleted_at is not null then raise exception 'already in trash'; end if;
    if v_owner <> v_uid and v_role not in ('admin', 'super_admin') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    update public.posts set deleted_at = pg_catalog.now() where id = v_id_bigint;
  elsif p_kind = 'confession' then
    v_table := 'love_wall_posts';
    begin v_id_uuid := p_original_id::uuid;
    exception when others then raise exception 'invalid id'; end;
    select to_jsonb(p), p.author_id, p.deleted_at
      into v_snapshot, v_owner, v_deleted_at
      from public.love_wall_posts p where p.id = v_id_uuid;
    if not found then raise exception 'content not found'; end if;
    if v_deleted_at is not null then raise exception 'already in trash'; end if;
    if v_owner <> v_uid and v_role not in ('admin', 'super_admin') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    update public.love_wall_posts set deleted_at = pg_catalog.now() where id = v_id_uuid;
  elsif p_kind = 'announcement' then
    v_table := 'app_announcements';
    begin v_id_bigint := p_original_id::bigint;
    exception when others then raise exception 'invalid id'; end;
    -- 公告只许管理员删：created_by 是管理员本人，成员没有删除入口。
    if v_role not in ('admin', 'super_admin') then
      raise exception 'administrator required' using errcode = '42501';
    end if;
    select to_jsonb(a), a.created_by, a.deleted_at
      into v_snapshot, v_owner, v_deleted_at
      from public.app_announcements a where a.id = v_id_bigint;
    if not found then raise exception 'content not found'; end if;
    if v_deleted_at is not null then raise exception 'already in trash'; end if;
    update public.app_announcements set deleted_at = pg_catalog.now() where id = v_id_bigint;
  else
    v_table := 'album_photos';
    begin v_id_bigint := p_original_id::bigint;
    exception when others then raise exception 'invalid id'; end;
    select to_jsonb(p), p.uploaded_by, p.deleted_at
      into v_snapshot, v_owner, v_deleted_at
      from public.album_photos p where p.id = v_id_bigint;
    if not found then raise exception 'content not found'; end if;
    if v_deleted_at is not null then raise exception 'already in trash'; end if;
    if v_owner is distinct from v_uid and v_role not in ('admin', 'super_admin') then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    update public.album_photos set deleted_at = pg_catalog.now() where id = v_id_bigint;
  end if;

  insert into public.trash_items (
    kind, original_table, original_id, deleted_by, snapshot, status, expires_at
  )
  values (
    p_kind, v_table, p_original_id, v_uid, v_snapshot, 'trashed', v_expires_at
  )
  returning id into v_trash_id;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_uid, 'trash_deleted',
    pg_catalog.jsonb_build_object(
      'trash_id', v_trash_id, 'kind', p_kind,
      'original_table', v_table, 'original_id', p_original_id));

  return pg_catalog.jsonb_build_object(
    'trash_id', v_trash_id,
    'kind', p_kind,
    'original_table', v_table,
    'original_id', p_original_id,
    'expires_at', v_expires_at
  );
end;
$function$;
revoke all on function public.trash_delete_content(text, text) from public, anon;
grant execute on function public.trash_delete_content(text, text) to authenticated;

-- §4. 550/554/555：恢复（只许本人或超管；恢复前检查关联数据还在不在）。
create or replace function public.restore_trash_item(p_trash_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_uid uuid := auth.uid();
  v_row public.trash_items%rowtype;
  v_exists boolean;
  v_id_bigint bigint;
  v_id_uuid uuid;
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  select * into v_row from public.trash_items where id = p_trash_id;
  if not found then
    raise exception 'trash item not found';
  end if;
  if v_row.status <> 'trashed' then
    raise exception 'trash item is not restorable';
  end if;
  if v_row.deleted_by is distinct from v_uid and v_role <> 'super_admin' then
    raise exception 'only the owner or a super administrator can restore' using errcode = '42501';
  end if;

  -- 555：恢复前检查关联数据。原行被真删过（管理员硬删/清理）则恢复失败，给明确提示。
  if v_row.kind = 'post' then
    begin v_id_bigint := v_row.original_id::bigint;
    exception when others then raise exception 'original record no longer exists'; end;
    select exists (select 1 from public.posts p where p.id = v_id_bigint) into v_exists;
    if not v_exists then raise exception 'original post no longer exists'; end if;
    -- 作者账号还在不在：作者被删号时 posts 行随 FK 级联已无，上面已拦住；这里只作二次确认。
    select exists (
      select 1 from public.posts p
      join public.profiles pr on pr.id = p.author_id
      where p.id = v_id_bigint
    ) into v_exists;
    if not v_exists then raise exception 'original author no longer exists'; end if;
    update public.posts set deleted_at = null where id = v_id_bigint;
  elsif v_row.kind = 'confession' then
    begin v_id_uuid := v_row.original_id::uuid;
    exception when others then raise exception 'original record no longer exists'; end;
    select exists (select 1 from public.love_wall_posts p where p.id = v_id_uuid) into v_exists;
    if not v_exists then raise exception 'original confession no longer exists'; end if;
    select exists (
      select 1 from public.love_wall_posts p
      join auth.users u on u.id = p.author_id
      where p.id = v_id_uuid
    ) into v_exists;
    if not v_exists then raise exception 'original author no longer exists'; end if;
    update public.love_wall_posts set deleted_at = null where id = v_id_uuid;
  elsif v_row.kind = 'announcement' then
    begin v_id_bigint := v_row.original_id::bigint;
    exception when others then raise exception 'original record no longer exists'; end;
    select exists (select 1 from public.app_announcements a where a.id = v_id_bigint) into v_exists;
    if not v_exists then raise exception 'original announcement no longer exists'; end if;
    update public.app_announcements set deleted_at = null where id = v_id_bigint;
  else
    begin v_id_bigint := v_row.original_id::bigint;
    exception when others then raise exception 'original record no longer exists'; end;
    select exists (select 1 from public.album_photos p where p.id = v_id_bigint) into v_exists;
    if not v_exists then raise exception 'original photo no longer exists'; end if;
    -- 555：照片的关联引用是所属相册：相册没了，照片恢复后无处显示，给明确提示。
    select exists (
      select 1 from public.album_photos p
      join public.albums a on a.id = p.album_id
      where p.id = v_id_bigint
    ) into v_exists;
    if not v_exists then raise exception 'original album no longer exists'; end if;
    update public.album_photos set deleted_at = null where id = v_id_bigint;
  end if;

  update public.trash_items set
    status = 'restored',
    restored_at = pg_catalog.now()
  where id = p_trash_id;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_uid, 'trash_restored',
    pg_catalog.jsonb_build_object(
      'trash_id', p_trash_id, 'kind', v_row.kind,
      'original_table', v_row.original_table, 'original_id', v_row.original_id));

  return pg_catalog.jsonb_build_object(
    'restored', true,
    'trash_id', p_trash_id,
    'kind', v_row.kind,
    'original_table', v_row.original_table,
    'original_id', v_row.original_id
  );
end;
$function$;
revoke all on function public.restore_trash_item(bigint) from public, anon;
grant execute on function public.restore_trash_item(bigint) to authenticated;

-- §4. 553：成员端找回——本人读自己的回收站项（30 天内的 trashed 行）。
create or replace function public.list_my_trash_items()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated';
  end if;
  return (
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', t.id,
          'kind', t.kind,
          'original_table', t.original_table,
          'original_id', t.original_id,
          'preview', pg_catalog.left(
            coalesce(
              t.snapshot ->> 'content',
              t.snapshot ->> 'title',
              t.snapshot ->> 'caption',
              ''
            ), 100),
          'deleted_at', t.deleted_at,
          'expires_at', t.expires_at
        ) order by t.deleted_at desc, t.id desc
      ),
      '[]'::jsonb
    )
    from public.trash_items t
    where t.deleted_by = v_uid and t.status = 'trashed'
  );
end;
$function$;
revoke all on function public.list_my_trash_items() from public, anon;
grant execute on function public.list_my_trash_items() to authenticated;

-- §4. 552：后台回收站列表（admin / super_admin；按类型与状态筛选）。
create or replace function public.admin_list_trash_items(
  p_kind text default null, p_status text default null,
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
  if p_kind is not null and p_kind not in ('post', 'confession', 'announcement', 'photo') then
    raise exception 'invalid kind filter';
  end if;
  if p_status is not null and p_status not in ('trashed', 'restored', 'purged') then
    raise exception 'invalid status filter';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid limit';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'invalid offset';
  end if;

  select pg_catalog.count(*) into v_total
  from public.trash_items t
  where (p_kind is null or t.kind = p_kind)
    and (p_status is null or t.status = p_status);

  select coalesce(pg_catalog.jsonb_agg(x.v), '[]'::jsonb) into v_rows
  from (
    select pg_catalog.jsonb_build_object(
      'id', t.id,
      'kind', t.kind,
      'original_table', t.original_table,
      'original_id', t.original_id,
      'deleted_by', t.deleted_by,
      'preview', pg_catalog.left(
        coalesce(
          t.snapshot ->> 'content',
          t.snapshot ->> 'title',
          t.snapshot ->> 'caption',
          ''
        ), 100),
      'status', t.status,
      'deleted_at', t.deleted_at,
      'expires_at', t.expires_at,
      'restored_at', t.restored_at,
      'purged_at', t.purged_at
    ) as v
    from public.trash_items t
    where (p_kind is null or t.kind = p_kind)
      and (p_status is null or t.status = p_status)
    order by t.deleted_at desc, t.id desc
    limit p_limit offset p_offset
  ) x;

  return pg_catalog.jsonb_build_object(
    'total', v_total,
    'rows', v_rows,
    'limit', p_limit,
    'offset', p_offset
  );
end;
$function$;
revoke all on function public.admin_list_trash_items(text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_trash_items(text, text, integer, integer) to authenticated;

-- §4. 552：彻底删除（只许超管；真删原行，回收站行记 purged 留审计；
--    存储文件由 trash-cleanup Edge Function 在每日清理时清，本函数清不了 storage）。
create or replace function public.admin_purge_trash_item(p_trash_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_row public.trash_items%rowtype;
  v_id_bigint bigint;
  v_id_uuid uuid;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  select * into v_row from public.trash_items where id = p_trash_id;
  if not found then
    raise exception 'trash item not found';
  end if;
  if v_row.status <> 'trashed' then
    return pg_catalog.jsonb_build_object('purged', false, 'reason', 'trash item status is ' || v_row.status);
  end if;

  if v_row.kind = 'post' then
    v_id_bigint := v_row.original_id::bigint;
    delete from public.posts where id = v_id_bigint;
  elsif v_row.kind = 'confession' then
    v_id_uuid := v_row.original_id::uuid;
    delete from public.love_wall_posts where id = v_id_uuid;
  elsif v_row.kind = 'announcement' then
    v_id_bigint := v_row.original_id::bigint;
    delete from public.app_announcements where id = v_id_bigint;
  else
    v_id_bigint := v_row.original_id::bigint;
    delete from public.album_photos where id = v_id_bigint;
  end if;

  update public.trash_items set
    status = 'purged',
    purged_at = pg_catalog.now()
  where id = p_trash_id;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'trash_purged',
    pg_catalog.jsonb_build_object(
      'trash_id', p_trash_id, 'kind', v_row.kind,
      'original_table', v_row.original_table, 'original_id', v_row.original_id));

  return pg_catalog.jsonb_build_object('purged', true, 'trash_id', p_trash_id);
end;
$function$;
revoke all on function public.admin_purge_trash_item(bigint) from public, anon;
grant execute on function public.admin_purge_trash_item(bigint) to authenticated;

-- §4. 552：批量清空（只许超管；逐个调单条彻底删除，失败的行跳过并记进返回）。
create or replace function public.admin_purge_trash_items(p_trash_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_id bigint;
  v_res jsonb;
  v_purged bigint := 0;
  v_skipped bigint := 0;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_trash_ids is null or pg_catalog.cardinality(p_trash_ids) < 1
     or pg_catalog.cardinality(p_trash_ids) > 100 then
    raise exception 'ids must contain 1 to 100 items';
  end if;
  foreach v_id in array p_trash_ids loop
    begin
      v_res := public.admin_purge_trash_item(v_id);
      if coalesce((v_res ->> 'purged')::boolean, false) then
        v_purged := v_purged + 1;
      else
        v_skipped := v_skipped + 1;
      end if;
    exception when others then
      v_skipped := v_skipped + 1;
    end;
  end loop;
  return pg_catalog.jsonb_build_object('purged', v_purged, 'skipped', v_skipped);
end;
$function$;
revoke all on function public.admin_purge_trash_items(bigint[]) from public, anon;
grant execute on function public.admin_purge_trash_items(bigint[]) to authenticated;

-- §5. 回滚备忘（不执行，仅供回滚时复制）：
--   p_sel 原文（生产实况，2026-12-31）：
--     create policy p_sel on public.posts for select to authenticated using (
--       public.is_member() and (
--         moderation_status = 'visible'
--         or author_id = auth.uid()
--         or public.my_role() = any (array['admin', 'super_admin'])));
--   love_wall_published() 原文：20261212164500 版（去掉 `and p.deleted_at is null` 一行）。
--   public_app_announcements() 原文：20261108003905 版（去掉 `and a.deleted_at is null` 一行）。
--   admin_list_app_announcements() 原文：20261108003905 版（去掉 `where a.deleted_at is null` 一行）。
