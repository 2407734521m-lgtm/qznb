-- 工单 #55 第 13 批（520~528）多渠道通知路由后端。
--
-- 直接抄 novuhq/novu（https://github.com/novuhq/novu，MIT 核心；根目录
-- LICENSE-MIT 正文即 MIT 全文，Copyright (c) 2019 Noti-fire Apps Ltd.；
-- GitHub API 的 license 字段为 NOASSERTION（仓里另有 LICENSE-ENTERPRISE
-- 与 EE-PACKAGES-LICENSE，企业包另有许可证，本批不碰），见 THIRD_PARTY_NOTICES.md）。
-- Novu 是 TypeScript 栈（stateless lib + cloud API），没法原样跑在本站
-- Supabase 架构上，按原样逐行移植成 SQL + Edge Function，只改必须适配
-- 本站的地方（表名、列名、RPC 名、uuid 主键、渠道集合），不重新设计模型。
--
-- 逐项出处（上游 main 分支，2026-12-20 实查）：
--   * 模板 = 步骤列表：packages/stateless/src/lib/template/template.interface.ts
--     的 ITemplate {id, themeId?, messages: IMessage[]}——本批 notification_routes
--     即 messages 的移植：一行 = 模板（notification_type）里的一个步骤
--     （channel + priority 顺序）。
--   * 步骤：IMessage {subject?, providerId?, channel: ChannelTypeEnum,
--     template, textTemplate?, active?: boolean | fn, validator?}——本批
--     active 的移植：步骤是否参与本次分发 = 渠道已启用
--     （notification_channels.enabled）且成员未关掉该渠道（528 偏好）；
--     active 未定义即参与（template.store.ts getActiveMessages：active 为
--     undefined 时入选）。
--   * 渠道枚举：同上文件的 ChannelTypeEnum EMAIL / SMS / CHAT / PUSH。
--     本站渠道：in_app（站内信，Novu 云端 in-app 步骤的本站适配；stateless
--     库里没有 in-app 枚举）、email（EMAIL）、wechat（CHAT，Provider 为
--     LangBot 路线）、qq（CHAT，Provider 为官方机器人 webhook）。SMS 不做
--     （本站无短信通道），PUSH 不做（本站无推送通道）。
--   * 触发引擎：packages/stateless/src/lib/trigger/trigger.engine.ts 的
--     TriggerEngine.trigger(eventId, data)——取模板 → 取 active 步骤 →
--     按序处理每条步骤：providerId 指定 Provider，否则按渠道取 Provider
--     （getProviderByChannel）；缺变量保护（variableProtection）→ 校验
--     （validator）→ pre:send → 按 channelType 分发到 EmailHandler /
--     SmsHandler / ChatHandler → post:send。本批 Edge Function
--     dispatch_notification 的 dispatch 动作即此 trigger 的移植：按路由
--     顺序逐渠道尝试，先成功即停（任务书定的 fallback 语义：先推 A，失败
--     再推 B）；每步尝试都写 notification_deliveries 行（对应 pre:send /
--     post:send 的事件记录）；变量保护对应输入校验（标题/正文长度、
--     link 必须站内相对路径，与 admin_send_notification_campaign 同款口径）。
--   * Provider 注册表：packages/stateless/src/lib/provider/provider.store.ts
--     的 ProviderStore——addProvider / getProviderById / getProviderByChannel /
--     getProviders。本批 notification_channels 即 ProviderStore 的移植：
--     一行 = 一个已注册 Provider（channel + config）；getProviderByChannel
--     对应按 channel 查行；未注册（无行或 enabled=false）时上游 trigger
--     会抛错，本站改为跳过并记 skipped（见契约 §1——微信/QQ 依赖外部
--     机器人在线，离线时应降级而不是让整次分发失败）。
--   * Provider 接口：packages/stateless/src/lib/provider/provider.interface.ts
--     的 IProvider {id, channelType}、IEmailProvider.sendMessage(IEmailOptions)
--     → ISendMessageSuccessResponse {id?, ids?, date?}、IChatProvider.sendMessage
--     (IChatOptions)（IChatOptions 含 webhookUrl / content / blocks）。
--     本批 Edge Function 里的三个 Provider 即此接口的移植：email Provider
--     调现有 email-dispatch（Resend，复用其 event_key 幂等与 claim 机制，
--     需在 email-dispatch 的类别白名单里加 multi_channel、来源白名单里加
--     dispatch-notification）；wechat / qq Provider 按 config.webhook_url
--     POST 通用 JSON（IChatOptions 的 webhookUrl + content）；in_app Provider
--     直插 notifications 表（与 admin_send_notification_campaign 同款插行口径）。
--   * 发送记录：同上文件的 IEventBody {status, date, externalId?, attempts?,
--     response?}——本批 notification_deliveries 的 status / attempt_count /
--     error_code / provider_message_id 即此结构的移植；EmailEventStatusEnum /
--     SmsEventStatusEnum 的 sent / failed / delivered 状态收敛为 sent /
--     failed / skipped / pending（见契约 §1）。
--   * 未移植的上游能力（本批 9 项之外，以后另立项）：digest（聚合 digest
--     步骤）、delay（延迟步骤）、模板变量引擎（Handlebars 渲染）、订阅者
--     管理（SubscriberStore）、主题（ThemeStore）、多租户环境
--     （environment / organization）、SMS 与 PUSH 渠道。
--
-- 先实查生产库再定方案（2026-12-20，全部以 pg_catalog / information_schema /
-- pg_get_functiondef / pg_policies 实查为准，不凭空猜）：
--   * 三张新表在生产库均不存在，无命名冲突。
--   * 站内信插行口径：public.notifications（id bigint, profile_id uuid,
--     type text 默认 'comment', title/body/link text, is_read bool 默认 false,
--     created_at）；admin_send_notification_campaign 直接 insert
--     (profile_id, type='notice', title, body, link)，link 默认
--     '/me/notifications'，标题 1~120 字、正文 1~2000 字、link 须以 '/'
--     开头且不以 '//' 开头。本批 in_app Provider 同款插行、同款校验。
--   * 邮件收件人解析：public.profile_emails（profile_id uuid 主键, email text），
--     一人一行；邮件 Provider 读它。Resend 通道走现有 email-dispatch
--     Edge Function（内部调用，apikey = service key；类别/来源白名单制，
--     event_key 幂等 + claim 防并发重发）。
--   * 偏好落点：public.profile_notification_preferences（profile_id uuid 主键,
--     preferences jsonb，列默认值含 motion 与 notifications{like, notice,
--     comment, feedback, greeting, love_wall, admin_message, friend_request
--     全 true}；RLS 只许本人 insert/select/update）。528 不另建偏好表，
--     在 preferences.notifications 下加 channels 键 {email, wechat, qq}。
--   * 微信/QQ 在仓库与生产库里没有任何现成调用路径（无 wechat / qq /
--     langbot 相关的表或函数）：两 Provider 按 notification_channels.config
--     里的 webhook_url 通用 POST，不在代码里写死任何外部地址；未配 webhook
--     时该渠道跳过（skipped / not_configured），不记失败。
--   * 审计写 public.admin_audit_logs（actor 可空）直接插行（与
--     admin_apply_member_moderation 同款写法；log_admin_action_id 要求
--     auth.uid() 非空且 my_role() 为 admin / super_admin，service_role
--     调不动）。
--   * 角色口径：my_role()（SECURITY DEFINER + search_path ''）；admin /
--     super_admin 未完成二级 PIN 验证的会话返回 'member'，管理员 RPC 走
--     my_role() 即含 PIN 门，本批不绕。
--   * 生产是 PostgreSQL 17.11。
--
-- 默认值（播种进表与种子行，见 §0；改数值只改种子行 / 配置，不改代码）：
--   默认路由（type='default'）：wechat(1) → qq(2) → email(3) → in_app(4)，
--   站内信永远是最后的保底渠道；成员默认偏好 channels {email:false,
--   wechat:false, qq:false}（外部渠道须成员自己打开，见契约 §5）。

-- §0. 渠道表：ProviderStore 的移植（一行 = 一个已注册 Provider）。
create table if not exists public.notification_channels (
  channel text primary key check (channel in ('in_app', 'email', 'wechat', 'qq')),
  display_name text not null,
  enabled boolean not null default true,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.notification_channels enable row level security;
revoke all on table public.notification_channels from public, anon;
grant select on table public.notification_channels to authenticated;
drop policy if exists nc_sel on public.notification_channels;
create policy nc_sel on public.notification_channels
  for select to authenticated using (true);

insert into public.notification_channels (channel, display_name, enabled, config) values
  ('in_app', '站内信', true, '{}'::jsonb),
  ('email', '邮件', true, '{}'::jsonb),
  ('wechat', '微信', false, '{}'::jsonb),
  ('qq', 'QQ', false, '{}'::jsonb)
on conflict (channel) do nothing;

-- §0. 路由表：ITemplate.messages 的移植（一行 = 一个模板里的一个步骤）。
create table if not exists public.notification_routes (
  id bigint generated always as identity primary key,
  notification_type text not null check (notification_type ~ '^[a-z0-9_]{1,64}$'),
  channel text not null check (channel in ('in_app', 'email', 'wechat', 'qq')),
  priority smallint not null check (priority between 1 and 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (notification_type, channel),
  unique (notification_type, priority)
);
alter table public.notification_routes enable row level security;
revoke all on table public.notification_routes from public, anon;
grant select on table public.notification_routes to authenticated;
drop policy if exists nr_sel on public.notification_routes;
create policy nr_sel on public.notification_routes
  for select to authenticated using (true);

insert into public.notification_routes (notification_type, channel, priority) values
  ('default', 'wechat', 1),
  ('default', 'qq', 2),
  ('default', 'email', 3),
  ('default', 'in_app', 4)
on conflict (notification_type, channel) do nothing;

-- §0. 发送记录表：IEventBody 的移植（一次分发 = 一个 dispatch_id 下多行）。
create table if not exists public.notification_deliveries (
  id bigint generated always as identity primary key,
  dispatch_id uuid not null,
  notification_type text not null,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  channel text not null check (channel in ('in_app', 'email', 'wechat', 'qq')),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  error_code text,
  provider_message_id text,
  title text not null,
  body text not null,
  link text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists nd_dispatch_idx on public.notification_deliveries (dispatch_id);
create index if not exists nd_profile_idx on public.notification_deliveries (profile_id, created_at desc);
create index if not exists nd_status_idx on public.notification_deliveries (status, created_at);
alter table public.notification_deliveries enable row level security;
revoke all on table public.notification_deliveries from public, anon;
grant select on table public.notification_deliveries to authenticated;
drop policy if exists nd_sel on public.notification_deliveries;
create policy nd_sel on public.notification_deliveries
  for select to authenticated
  using ((auth.uid() = profile_id)
     or (coalesce(public.my_role(), '') = any (array['admin'::text, 'super_admin'::text])));

-- §1. 527：渠道配置读写 RPC（ProviderStore 的读写口）。
create or replace function public.admin_list_notification_channels()
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_role text := coalesce(public.my_role(), '');
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  return (
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'channel', c.channel,
          'display_name', c.display_name,
          'enabled', c.enabled,
          'config', c.config,
          'updated_at', c.updated_at
        ) order by c.channel
      ),
      '[]'::jsonb
    )
    from public.notification_channels c
  );
end;
$function$;
revoke all on function public.admin_list_notification_channels() from public, anon;
grant execute on function public.admin_list_notification_channels() to authenticated;

create or replace function public.admin_upsert_notification_channel(
  p_channel text, p_enabled boolean, p_config jsonb default null
)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_key text;
  v_url text;
  v_row public.notification_channels%rowtype;
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  -- 敏感渠道（微信/QQ）的配置改动只许超管：webhook_url 一旦被改就能把通知
  -- 引到外部地址，与改邮件发件域同级风险。
  if p_channel in ('wechat', 'qq') and p_config is not null and v_role <> 'super_admin' then
    raise exception 'sensitive channel config requires super administrator' using errcode = '42501';
  end if;
  if p_channel is null or p_channel not in ('in_app', 'email', 'wechat', 'qq') then
    raise exception 'invalid channel';
  end if;
  if p_enabled is null then
    raise exception 'invalid enabled flag';
  end if;
  if p_config is not null then
    if pg_catalog.jsonb_typeof(p_config) <> 'object' then
      raise exception 'invalid channel config';
    end if;
    -- config 只许 webhook_url 一个键；密钥类值一律不许进 config（Provider
    -- 需要鉴权时走服务端 secret，不走库里配置）。
    for v_key in select pg_catalog.jsonb_object_keys(p_config) loop
      if v_key <> 'webhook_url' then
        raise exception 'unsupported channel config key';
      end if;
    end loop;
    v_url := p_config ->> 'webhook_url';
    if v_url is not null then
      if pg_catalog.char_length(v_url) < 1 or pg_catalog.char_length(v_url) > 500
         or pg_catalog.left(v_url, 8) <> 'https://' then
        raise exception 'webhook_url must be an https url';
      end if;
    end if;
  end if;

  insert into public.notification_channels (channel, display_name, enabled, config)
  values (
    p_channel,
    case p_channel
      when 'in_app' then '站内信'
      when 'email' then '邮件'
      when 'wechat' then '微信'
      when 'qq' then 'QQ'
    end,
    p_enabled,
    coalesce(p_config, '{}'::jsonb)
  )
  on conflict (channel) do update set
    enabled = excluded.enabled,
    config = coalesce(p_config, public.notification_channels.config),
    updated_at = pg_catalog.now()
  returning * into v_row;

  insert into public.admin_audit_logs (actor, action, detail)
  values (
    v_actor,
    'notification_channel_updated',
    pg_catalog.jsonb_build_object('channel', p_channel, 'enabled', p_enabled)
  );

  return pg_catalog.jsonb_build_object(
    'channel', v_row.channel,
    'display_name', v_row.display_name,
    'enabled', v_row.enabled,
    'config', v_row.config,
    'updated_at', v_row.updated_at
  );
end;
$function$;
revoke all on function public.admin_upsert_notification_channel(text, boolean, jsonb) from public, anon;
grant execute on function public.admin_upsert_notification_channel(text, boolean, jsonb) to authenticated;

-- §2. 527：路由读写 RPC（ITemplate 的读写口）。
create or replace function public.admin_list_notification_routes()
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_role text := coalesce(public.my_role(), '');
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  return (
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'notification_type', r.notification_type,
          'channel', r.channel,
          'priority', r.priority
        ) order by r.notification_type, r.priority
      ),
      '[]'::jsonb
    )
    from public.notification_routes r
  );
end;
$function$;
revoke all on function public.admin_list_notification_routes() from public, anon;
grant execute on function public.admin_list_notification_routes() to authenticated;

create or replace function public.admin_set_notification_route(
  p_notification_type text, p_channels text[]
)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_ch text;
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_notification_type is null
     or p_notification_type !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid notification type';
  end if;
  if p_channels is null or pg_catalog.cardinality(p_channels) < 1
     or pg_catalog.cardinality(p_channels) > 4 then
    raise exception 'channel list must contain 1 to 4 channels';
  end if;
  -- 站内信是保底渠道：路由里必须有它，否则通知可能一个渠道都落不下。
  if not ('in_app' = any (p_channels)) then
    raise exception 'route must include in_app channel';
  end if;
  foreach v_ch in array p_channels loop
    if v_ch is null or v_ch not in ('in_app', 'email', 'wechat', 'qq') then
      raise exception 'invalid channel in route';
    end if;
  end loop;
  if (select pg_catalog.count(distinct c) from pg_catalog.unnest(p_channels) as c)
     <> pg_catalog.cardinality(p_channels) then
    raise exception 'duplicate channel in route';
  end if;

  delete from public.notification_routes
  where notification_type = p_notification_type;
  insert into public.notification_routes (notification_type, channel, priority)
  select p_notification_type, c.channel, c.priority
  from pg_catalog.unnest(p_channels) with ordinality as c(channel, priority);

  insert into public.admin_audit_logs (actor, action, detail)
  values (
    v_actor,
    'notification_route_updated',
    pg_catalog.jsonb_build_object(
      'notification_type', p_notification_type,
      'channels', pg_catalog.to_jsonb(p_channels)
    )
  );

  return public.admin_list_notification_routes();
end;
$function$;
revoke all on function public.admin_set_notification_route(text, text[]) from public, anon;
grant execute on function public.admin_set_notification_route(text, text[]) to authenticated;

-- §3. 527：发送记录查询 RPC（IEventBody 日志的读口）。
create or replace function public.admin_list_notification_deliveries(
  p_limit integer default 50, p_offset integer default 0,
  p_channel text default null, p_status text default null
)
returns jsonb language plpgsql security definer set search_path to '' as $function$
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
  if p_channel is not null and p_channel not in ('in_app', 'email', 'wechat', 'qq') then
    raise exception 'invalid channel filter';
  end if;
  if p_status is not null and p_status not in ('pending', 'sent', 'failed', 'skipped') then
    raise exception 'invalid status filter';
  end if;

  select pg_catalog.count(*) into v_total
  from public.notification_deliveries d
  where (p_channel is null or d.channel = p_channel)
    and (p_status is null or d.status = p_status);

  -- 分页必须在聚合前对源行生效：内层先 limit / offset，jsonb_agg 只聚合
  -- 已是标量的 jsonb 列（直接对复合行聚合会包一层列名，见回归第 2 组）。
  select coalesce(pg_catalog.jsonb_agg(t.v), '[]'::jsonb) into v_rows
  from (
    select pg_catalog.jsonb_build_object(
      'id', d.id,
      'dispatch_id', d.dispatch_id,
      'notification_type', d.notification_type,
      'profile_id', d.profile_id,
      'username', p.username,
      'display_name', p.display_name,
      'channel', d.channel,
      'status', d.status,
      'attempt_count', d.attempt_count,
      'error_code', d.error_code,
      'provider_message_id', d.provider_message_id,
      'title', d.title,
      'body', d.body,
      'link', d.link,
      'created_at', d.created_at,
      'updated_at', d.updated_at
    ) as v
    from public.notification_deliveries d
    left join public.profiles p on p.id = d.profile_id
    where (p_channel is null or d.channel = p_channel)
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
revoke all on function public.admin_list_notification_deliveries(integer, integer, text, text) from public, anon;
grant execute on function public.admin_list_notification_deliveries(integer, integer, text, text) to authenticated;

-- §4. 528：成员通知偏好读写 RPC（只改自己；in_app 是保底渠道，不进偏好开关）。
--
-- 偏好默认值照抄 profile_notification_preferences.preferences 列的默认值
-- （2026-12-20 实查）：{"motion": "system", "notifications": {like, notice,
-- comment, feedback, greeting, love_wall, admin_message, friend_request 全 true}}。
-- channels 键默认不存在 = 三个外部渠道全关；in_app 永远 true（保底，不可关）。
create or replace function public.get_my_notification_preferences()
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_uid uuid := auth.uid();
  v_channels jsonb;
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  select p.preferences #> '{notifications,channels}' into v_channels
  from public.profile_notification_preferences p
  where p.profile_id = v_uid;
  return pg_catalog.jsonb_build_object(
    'email', coalesce((v_channels ->> 'email')::boolean, false),
    'wechat', coalesce((v_channels ->> 'wechat')::boolean, false),
    'qq', coalesce((v_channels ->> 'qq')::boolean, false),
    'in_app', true
  );
end;
$function$;
revoke all on function public.get_my_notification_preferences() from public, anon;
grant execute on function public.get_my_notification_preferences() to authenticated;

create or replace function public.update_my_notification_preferences(p_channels jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_uid uuid := auth.uid();
  v_key text;
  v_default jsonb := '{"motion": "system", "notifications": {"like": true, "notice": true, "comment": true, "feedback": true, "greeting": true, "love_wall": true, "admin_message": true, "friend_request": true}}'::jsonb;
begin
  if v_uid is null then
    raise exception 'login required' using errcode = '42501';
  end if;
  if p_channels is null or pg_catalog.jsonb_typeof(p_channels) <> 'object' then
    raise exception 'invalid channels';
  end if;
  -- 只许 email / wechat / qq 三个开关；值必须是布尔值。
  for v_key in select pg_catalog.jsonb_object_keys(p_channels) loop
    if v_key not in ('email', 'wechat', 'qq') then
      raise exception 'unsupported channel preference';
    end if;
    if pg_catalog.jsonb_typeof(p_channels -> v_key) <> 'boolean' then
      raise exception 'channel preference must be boolean';
    end if;
  end loop;

  insert into public.profile_notification_preferences (profile_id, preferences)
  values (
    v_uid,
    pg_catalog.jsonb_set(
      v_default,
      '{notifications,channels}',
      coalesce(v_default #> '{notifications,channels}', '{}'::jsonb) || p_channels,
      true
    )
  )
  on conflict (profile_id) do update set
    preferences = pg_catalog.jsonb_set(
      public.profile_notification_preferences.preferences,
      '{notifications,channels}',
      coalesce(
        public.profile_notification_preferences.preferences #> '{notifications,channels}',
        '{}'::jsonb
      ) || p_channels,
      true
    ),
    updated_at = pg_catalog.now();

  return public.get_my_notification_preferences();
end;
$function$;
revoke all on function public.update_my_notification_preferences(jsonb) from public, anon;
grant execute on function public.update_my_notification_preferences(jsonb) to authenticated;
