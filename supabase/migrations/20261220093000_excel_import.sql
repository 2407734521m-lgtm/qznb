-- 工单 #55 第 8 批（全站通用 Excel 导入导出，473~480）：导入后端
--
-- 本轮只做后端（qznb 仓）；前端由下一任按文末契约接 ExcelJS（MIT 4.4.0，
-- 用户已点头）做模板下载 / 解析 / 失败明细 CSV 导出。本批后端不引 ExcelJS。
--
-- 实查依据（2026-12-20 直接查生产库 information_schema / pg_proc /
-- pg_policies / pg_get_functiondef，不许凭空猜）：
--   * 活动报名：public.event_regs(event_id bigint, profile_id uuid,
--     created_at, status text default 'registered' check in
--     ('registered','cancelled'), checked_in_at)；主键 (event_id, profile_id)；
--     events(id, title, event_at, ends_at, capacity, ...)。
--     er_ins 策略只许本人插自己的行（profile_id = auth.uid()），管理员代
--     他人报名只能走 SECURITY DEFINER 函数——与 member_event_signup 同理。
--   * 招聘申请：public.recruit_applications(id, position_id, name,
--     qq_email, phone default '', intro default '', experience default '',
--     status default 'pending' check in ('pending','approved','rejected'),
--     admin_note, reviewed_at/by, email_sent_at/status, interview_at/note)；
--     recruit_positions(id, title, department, quota, is_open, holder_names
--     text[] 等)；现 15 个职位、标题无重名（实查 2026-12-20）。
--     recruit_applications 开了 RLS 但 0 条策略，直接写一律被拦，只能走
--     SECURITY DEFINER 函数。
--   * 现成写入函数（复用，不重建）：
--       submit_recruit_application(p_position_id, p_name, p_qq_email,
--         p_phone, p_intro, p_experience) returns bigint —— 招聘申请写入，
--         内含姓名≤20 / 邮箱正则 / 电话≤20 / 介绍经历≤2000 / 职位开放 /
--         名额（approved + holders >= quota）/ 同职位同邮箱 pending 或
--         approved 判重；无 QQ 头像校验（头像校验不在该函数里）。
--         但实查发现它邮箱正则里的反斜杠写成了双份（'^[^\\s@]+...'），
--         standard_conforming_strings=on 时等价于要求邮箱含反斜杠，
--         任何真实邮箱都匹配不上、恒报 'bad email'（生产实测单份匹配 true、
--         双份匹配 false）；公开投稿与本批招聘导入都写不进去，不修 478
--         没法工作。本批只把这一处正则改成单份，签名、判定、授权一字不动
--         （见文末附录；回归测试直接调 submit 断言能写进）。
--       member_event_signup(p_event_id) —— 只报自己（auth.uid()），导入
--         要代他人报名，无法复用；按其同一套判定（活动存在 / 未结束 /
--         名额 / ON CONFLICT 重报）新建内部函数 internal_event_reg_upsert。
--   * 成员导入 081~083（AdminAccountManagement.tsx，wo55-067/081/082/083）：
--     067 前端校验预览、081 干跑/正式开关（dry 只校验、real 逐行写）、
--     082 逐行结果（成功/失败/跳过）与汇总、083 完成后一次 log_admin_action
--     记 member_import。本批把同一套交互搬到后端：p_dry_run 开关（475）、
--     逐行结果（474/476）、log_admin_action_id 写审计（476/083 同款思路）。
--     081 所在页签 accounts 与 create_invite_code 都是只许 super_admin，
--     是因为它要发邀请码；不是“导入”本身的口径。
--   * 权限口径（480，逐域沿用、不放宽到 member；my_role() 自带二级 PIN 门，
--     未完成二级 PIN 的管理员会话 my_role() 返回 member，同样拦住）：
--       活动导入：admin / super_admin——与 admin_event_signups、
--         admin_event_checkin 同口径，且后台 events 页签对 admin 可见。
--       招聘导入：只许 super_admin——与 admin_list_recruit_applications、
--         admin_review_recruit_application 同口径，且后台 recruit 页签只对
--         超管可见。日后如要放开给 admin，改 internal_excel_assert_admin
--         里 recruit_application 那一支即可（一行）。
--   * 字段清单（473）存在库里：excel_import_field_specs 表，前后端同一份；
--     校验（474）直接读这张表做必填 / 长度 / 格式判定，不另写一份清单。
--   * 本批之前 excel / import 相关函数与表 0 个（实查 pg_proc /
--     information_schema，2026-12-20），全部新建，无撞名。
--
-- 契约（给前端下一任；另见 docs/wo55-big8-excel-import-contract.md）：
--   get_excel_import_spec(p_kind) -> {kind, title, fields:[{key, header,
--     required, format, options, max_length, note}]}；p_kind 为
--     'event_registration' | 'recruit_application'，其他 22023。
--   validate_import_rows(p_kind, p_rows, p_event_id default null) -> {kind,
--     total, valid, invalid, rows:[{row_no, ok, errors[], reason_code,
--     row, resolved}]}；row_no 为 p_rows 里的 1 起序号（Excel 行号 =
--     row_no + 1，表头占第 1 行）；reason_code 为 null | 'duplicate' |
--     'invalid'；失败行带完整原始 row 与失败原因（479，前端据此出 CSV）。
--     行数 1~500，超限 22023；p_rows 非数组 22023；活动导入须传 p_event_id，
--     活动不存在 22023。
--   import_event_registrations(p_event_id, p_rows, p_dry_run default true,
--     p_source_name default null) -> 干跑时返回 validate 同款 + dry_run:true
--     + audit_log_id:null，不写库；正式时返回 {kind, dry_run:false, total,
--     inserted, skipped, failed, audit_log_id, rows:[{row_no, status,
--     errors[], reason_code, row, inserted_id}]}；status 为 inserted |
--     skipped（仅重复类）| failed；写审计 action='excel_import'。
--   import_recruit_applications(p_rows, p_dry_run default true,
--     p_source_name default null) -> 同上，inserted_id 为申请 id；写入走现有
--     submit_recruit_application，名额/关闭/重复判定与公开投稿完全一致。
--   错误码：42501 未登录 / 非管理员（含未完成二级 PIN）；22023 参数或
--     业务校验失败（kind 不明、行数超限、活动不存在等）；逐行失败不抛错，
--     进 rows 里（status='failed' + errors[]）。
--   注意：招聘导入不校验 QQ 头像、不强制 @qq.com——与现有
--     submit_recruit_application 同口径（只验通用邮箱格式）；名额判定只计
--     approved + 任职人数，与公开投稿一致，同一批多行 pending 可能超名额，
--     审批环节再拦。
--
-- 回滚：drop 本批 4 个 RPC + 3 个内部函数 + excel_import_field_specs 表；
--   admin_audit_logs 历史行不受影响；不改任何现有行数据；不放宽任何现有 RLS。

begin;

-- ---------------------------------------------------------------------------
-- 473 字段清单表：前后端同一份（表头、必填、格式、下拉校验规则）。
-- RLS 开启、无策略、无授权：只读路径是 get_excel_import_spec RPC。
-- ---------------------------------------------------------------------------
create table public.excel_import_field_specs (
  kind text not null,
  field_key text not null,
  header text not null,
  required boolean not null default false,
  format text not null default 'text',
  options jsonb not null default '[]'::jsonb,
  max_length integer,
  sort_order integer not null default 0,
  note text not null default '',
  primary key (kind, field_key)
);

alter table public.excel_import_field_specs enable row level security;
revoke all on table public.excel_import_field_specs from public, anon, authenticated;

insert into public.excel_import_field_specs
  (kind, field_key, header, required, format, options, max_length, sort_order, note)
values
  ('event_registration', 'username', '成员用户名', true, 'username', '[]'::jsonb, null, 1,
   '本站登录用户名（不区分大小写）；须为已注册成员'),
  ('event_registration', 'display_name', '显示名称', false, 'display_name', '[]'::jsonb, null, 2,
   '填了就须与该成员资料上的显示名称一致（为空不校验）'),
  ('recruit_application', 'position', '应聘职位', true, 'position', '[]'::jsonb, null, 1,
   '职位名称（须与招聘页职位名一致）；或填职位编号数字'),
  ('recruit_application', 'name', '姓名', true, 'text', '[]'::jsonb, 20, 2, ''),
  ('recruit_application', 'qq_email', 'QQ 邮箱', true, 'email', '[]'::jsonb, 254, 3, ''),
  ('recruit_application', 'phone', '电话', false, 'phone', '[]'::jsonb, 20, 4, ''),
  ('recruit_application', 'intro', '自我介绍', false, 'text', '[]'::jsonb, 2000, 5, ''),
  ('recruit_application', 'experience', '相关经历', false, 'text', '[]'::jsonb, 2000, 6, '');

-- ---------------------------------------------------------------------------
-- 内部工具 1：按导入类型校验调用者权限（480）。未知 kind 报 22023。
-- ---------------------------------------------------------------------------
create or replace function public.internal_excel_assert_admin(p_kind text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_kind = 'event_registration' then
    if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
      raise exception 'not authorized' using errcode = '42501';
    end if;
  elsif p_kind = 'recruit_application' then
    if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
      raise exception 'not authorized' using errcode = '42501';
    end if;
  else
    raise exception 'unknown import kind' using errcode = '22023';
  end if;
end;
$function$;

revoke all on function public.internal_excel_assert_admin(text) from public, anon;

-- ---------------------------------------------------------------------------
-- 内部工具 2：活动报名代他人写入（476）。member_event_signup 只报自己，
-- 导入要代他人报名，按同一套判定（存在 / 未结束 / 名额 / ON CONFLICT 重报）
-- 新建；不对 authenticated 开放，只供 import_event_registrations 内部调用。
-- ---------------------------------------------------------------------------
create or replace function public.internal_event_reg_upsert(p_event_id bigint, p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_event_at timestamptz;
  v_ends_at timestamptz;
  v_capacity integer;
  v_my_status text;
  v_count bigint;
begin
  -- 锁活动行：同一活动的并发报名在此串行化，满员判定与写入不竞态。
  select e.event_at, e.ends_at, e.capacity into v_event_at, v_ends_at, v_capacity
  from public.events e where e.id = p_event_id for update;
  if not found then
    raise exception 'event not found';
  end if;
  if coalesce(v_ends_at, v_event_at) is not null and coalesce(v_ends_at, v_event_at) < pg_catalog.now() then
    raise exception 'event ended';
  end if;
  if v_capacity is not null then
    select r.status into v_my_status
    from public.event_regs r
    where r.event_id = p_event_id and r.profile_id = p_profile_id;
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
  values (p_event_id, p_profile_id, 'registered', null)
  on conflict (event_id, profile_id) do update
    set status = 'registered',
        checked_in_at = null,
        created_at = case
          when public.event_regs.status = 'cancelled' then pg_catalog.now()
          else public.event_regs.created_at
        end;
end;
$function$;

revoke all on function public.internal_event_reg_upsert(bigint, uuid) from public, anon;

-- ---------------------------------------------------------------------------
-- 内部工具 3：逐行解析校验（474 的核心；validate_import_rows 与两个导入
-- RPC 共用同一份实现）。只读不写库。返回 {kind, total, valid, invalid,
-- rows:[{row_no, ok, errors[], reason_code, row, resolved}]}。
-- reason_code：null（通过）| 'duplicate'（失败原因全是重复类）| 'invalid'。
-- resolved：校验通过的行带上解析出的 profile_id / position_id，导入写库时
-- 直接用，不再二次解析，保证“校验通过的一定能按同一份解析写进去”。
-- ---------------------------------------------------------------------------
create or replace function public.internal_excel_validate_rows(
  p_kind text, p_event_id bigint, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_total integer;
  v_valid integer := 0;
  v_invalid integer := 0;
  v_rows jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_errors text[];
  v_has_non_dup boolean;
  v_reason text;
  v_resolved jsonb;
  -- 活动类状态
  v_event_at timestamptz;
  v_ends_at timestamptz;
  v_capacity integer;
  v_event_ended boolean := false;
  v_registered_count bigint := 0;
  -- 行内解析值
  v_username text;
  v_display text;
  v_profile_id uuid;
  v_profile_display text;
  v_position_raw text;
  v_position_id bigint;
  v_position_open boolean;
  v_position_quota integer;
  v_holders integer;
  v_pos_count bigint;
  v_approved bigint;
  v_name text;
  v_email text;
  v_email_ok boolean;
  v_seen_usernames text[] := '{}';
  v_seen_apps text[] := '{}';
  v_key text;
  v_spec_row record;
  v_val text;
  i integer;
begin
  if p_kind not in ('event_registration', 'recruit_application') then
    raise exception 'unknown import kind' using errcode = '22023';
  end if;
  if p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array' then
    raise exception 'rows must be a json array' using errcode = '22023';
  end if;
  v_total := pg_catalog.jsonb_array_length(p_rows);
  if v_total = 0 then
    raise exception 'no rows' using errcode = '22023';
  end if;
  if v_total > 500 then
    raise exception 'too many rows (max 500)' using errcode = '22023';
  end if;
  if not exists (select 1 from public.excel_import_field_specs s where s.kind = p_kind) then
    raise exception 'no field spec for kind' using errcode = '22023';
  end if;

  if p_kind = 'event_registration' then
    if p_event_id is null then
      raise exception 'event_id required' using errcode = '22023';
    end if;
    select e.event_at, e.ends_at, e.capacity into v_event_at, v_ends_at, v_capacity
    from public.events e where e.id = p_event_id;
    if not found then
      raise exception 'event not found' using errcode = '22023';
    end if;
    v_event_ended := coalesce(v_ends_at, v_event_at) is not null
      and coalesce(v_ends_at, v_event_at) < pg_catalog.now();
    select pg_catalog.count(*) into v_registered_count
    from public.event_regs r
    where r.event_id = p_event_id and r.status = 'registered';
  end if;

  for i in 1..v_total loop
    v_elem := p_rows -> (i - 1);
    v_errors := '{}';
    v_has_non_dup := false;
    v_reason := null;
    v_resolved := '{}'::jsonb;
    v_profile_id := null;
    v_position_id := null;

    if pg_catalog.jsonb_typeof(v_elem) <> 'object' then
      v_errors := pg_catalog.array_append(v_errors, '行数据不是对象');
      v_has_non_dup := true;
    else
      -- 通用清单校验：必填 / 长度 / 邮箱 / 电话（直接读字段清单表）。
      for v_spec_row in
        select s.field_key, s.header, s.required, s.format, s.max_length
        from public.excel_import_field_specs s
        where s.kind = p_kind order by s.sort_order
      loop
        v_val := pg_catalog.btrim(coalesce(v_elem ->> v_spec_row.field_key, ''));
        if v_spec_row.required and v_val = '' then
          v_errors := pg_catalog.array_append(v_errors, '「' || v_spec_row.header || '」必填');
          v_has_non_dup := true;
        elsif v_val <> '' then
          if v_spec_row.max_length is not null
             and pg_catalog.char_length(v_val) > v_spec_row.max_length then
            v_errors := pg_catalog.array_append(v_errors,
              '「' || v_spec_row.header || '」不能超过 ' || v_spec_row.max_length || ' 字');
            v_has_non_dup := true;
          elsif v_spec_row.format = 'email'
                and v_val !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
            v_errors := pg_catalog.array_append(v_errors, '「' || v_spec_row.header || '」邮箱格式不正确');
            v_has_non_dup := true;
          elsif v_spec_row.format = 'phone'
                and v_val !~ '^[0-9+() -]+$' then
            v_errors := pg_catalog.array_append(v_errors, '「' || v_spec_row.header || '」电话格式不正确');
            v_has_non_dup := true;
          end if;
        end if;
      end loop;

      if p_kind = 'event_registration' then
        v_username := pg_catalog.btrim(coalesce(v_elem ->> 'username', ''));
        v_display := pg_catalog.btrim(coalesce(v_elem ->> 'display_name', ''));
        if v_event_ended then
          v_errors := pg_catalog.array_append(v_errors, '活动已结束');
          v_has_non_dup := true;
        elsif v_username <> '' then
          if pg_catalog.lower(v_username) = any (v_seen_usernames) then
            v_errors := pg_catalog.array_append(v_errors, '与文件内其他行用户名重复');
          else
            v_seen_usernames := pg_catalog.array_append(v_seen_usernames, pg_catalog.lower(v_username));
          end if;
          select p.id, p.display_name into v_profile_id, v_profile_display
          from public.profiles p
          where pg_catalog.lower(p.username::text) = pg_catalog.lower(v_username);
          if not found then
            v_errors := pg_catalog.array_append(v_errors, '成员用户名不存在');
            v_has_non_dup := true;
            v_profile_id := null;
          else
            if v_display <> '' and v_display <> coalesce(v_profile_display, '') then
              v_errors := pg_catalog.array_append(v_errors, '显示名称与该成员资料不符');
              v_has_non_dup := true;
            end if;
            if exists (select 1 from public.event_regs r
                       where r.event_id = p_event_id and r.profile_id = v_profile_id
                         and r.status = 'registered') then
              v_errors := pg_catalog.array_append(v_errors, '该成员已报名');
            elsif pg_catalog.cardinality(v_errors) = 0 then
              -- 取消后重报也要占一个名额（registered 计数会 +1，与
              -- member_event_signup / internal_event_reg_upsert 的判定一致）；
              -- 只有本行到此为止无错才占名额，已有错的行不占、也不再报满员。
              if v_capacity is not null and v_registered_count >= v_capacity then
                v_errors := pg_catalog.array_append(v_errors, '活动名额已满');
                v_has_non_dup := true;
              else
                v_registered_count := v_registered_count + 1;
              end if;
            end if;
            v_resolved := pg_catalog.jsonb_build_object('profile_id', v_profile_id);
          end if;
        end if;
      else
        -- recruit_application
        v_position_raw := pg_catalog.btrim(coalesce(v_elem ->> 'position', ''));
        v_email := pg_catalog.lower(pg_catalog.btrim(coalesce(v_elem ->> 'qq_email', '')));
        v_email_ok := v_email <> '' and v_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$';
        if v_position_raw <> '' then
          if v_position_raw ~ '^[0-9]+$' and pg_catalog.char_length(v_position_raw) <= 15 then
            select p.id, p.is_open, p.quota, coalesce(pg_catalog.array_length(p.holder_names, 1), 0)
              into v_position_id, v_position_open, v_position_quota, v_holders
            from public.recruit_positions p where p.id = v_position_raw::bigint;
            if not found then
              v_errors := pg_catalog.array_append(v_errors, '应聘职位不存在');
              v_has_non_dup := true;
              v_position_id := null;
            end if;
          else
            select pg_catalog.count(*) into v_pos_count
            from public.recruit_positions p
            where pg_catalog.lower(pg_catalog.btrim(p.title)) = pg_catalog.lower(v_position_raw);
            if v_pos_count = 0 then
              v_errors := pg_catalog.array_append(v_errors, '应聘职位不存在');
              v_has_non_dup := true;
            elsif v_pos_count > 1 then
              v_errors := pg_catalog.array_append(v_errors, '应聘职位不唯一，请填职位编号');
              v_has_non_dup := true;
            else
              select p.id, p.is_open, p.quota, coalesce(pg_catalog.array_length(p.holder_names, 1), 0)
                into v_position_id, v_position_open, v_position_quota, v_holders
              from public.recruit_positions p
              where pg_catalog.lower(pg_catalog.btrim(p.title)) = pg_catalog.lower(v_position_raw);
            end if;
          end if;
          if v_position_id is not null then
            v_resolved := pg_catalog.jsonb_build_object('position_id', v_position_id);
            if not v_position_open then
              v_errors := pg_catalog.array_append(v_errors, '该职位已关闭');
              v_has_non_dup := true;
            elsif v_email_ok then
              v_key := v_position_id::text || '|' || v_email;
              if v_key = any (v_seen_apps) then
                v_errors := pg_catalog.array_append(v_errors, '与文件内其他行重复申请');
              else
                v_seen_apps := pg_catalog.array_append(v_seen_apps, v_key);
              end if;
              if exists (select 1 from public.recruit_applications a
                         where a.position_id = v_position_id
                           and pg_catalog.lower(a.qq_email) = v_email
                           and a.status in ('pending', 'approved')) then
                v_errors := pg_catalog.array_append(v_errors, '该 QQ 邮箱已申请过该职位');
              else
                select pg_catalog.count(*) into v_approved
                from public.recruit_applications a
                where a.position_id = v_position_id and a.status = 'approved';
                if v_approved + v_holders >= v_position_quota then
                  v_errors := pg_catalog.array_append(v_errors, '该职位名额已满');
                  v_has_non_dup := true;
                end if;
              end if;
            end if;
          end if;
        end if;
      end if;
    end if;

    if pg_catalog.cardinality(v_errors) = 0 then
      v_valid := v_valid + 1;
    else
      v_invalid := v_invalid + 1;
      v_reason := case when v_has_non_dup then 'invalid' else 'duplicate' end;
    end if;
    v_rows := v_rows || pg_catalog.jsonb_build_object(
      'row_no', i,
      'ok', pg_catalog.cardinality(v_errors) = 0,
      'errors', pg_catalog.to_jsonb(v_errors),
      'reason_code', v_reason,
      'row', v_elem,
      'resolved', v_resolved);
  end loop;

  return pg_catalog.jsonb_build_object(
    'kind', p_kind, 'total', v_total, 'valid', v_valid, 'invalid', v_invalid, 'rows', v_rows);
end;
$function$;

revoke all on function public.internal_excel_validate_rows(text, bigint, jsonb) from public, anon;

-- ---------------------------------------------------------------------------
-- 473 字段清单读取：前端用 ExcelJS 生成模板的同一份清单。
-- ---------------------------------------------------------------------------
create or replace function public.get_excel_import_spec(p_kind text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_fields jsonb;
begin
  perform public.internal_excel_assert_admin(p_kind);
  select pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
             'key', s.field_key, 'header', s.header, 'required', s.required,
             'format', s.format, 'options', s.options, 'max_length', s.max_length,
             'note', s.note)
           order by s.sort_order)
    into v_fields
  from public.excel_import_field_specs s where s.kind = p_kind;
  if v_fields is null then
    raise exception 'no field spec for kind' using errcode = '22023';
  end if;
  return pg_catalog.jsonb_build_object(
    'kind', p_kind,
    'title', case p_kind when 'event_registration' then '活动报名导入'
                         when 'recruit_application' then '招聘申请导入' end,
    'fields', v_fields);
end;
$function$;

revoke all on function public.get_excel_import_spec(text) from public, anon;
grant execute on function public.get_excel_import_spec(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 474 上传后逐行解析校验（只校验不入库）。活动导入须传 p_event_id。
-- ---------------------------------------------------------------------------
create or replace function public.validate_import_rows(
  p_kind text, p_rows jsonb, p_event_id bigint default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.internal_excel_assert_admin(p_kind);
  return public.internal_excel_validate_rows(p_kind, p_event_id, p_rows);
end;
$function$;

revoke all on function public.validate_import_rows(text, jsonb, bigint) from public, anon;
grant execute on function public.validate_import_rows(text, jsonb, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 477 活动报名导入（475 干跑开关 + 476 正式写入）。
-- p_dry_run 默认 true：只跑校验、不写库。正式导入逐行走
-- internal_event_reg_upsert，单行失败不中断整批；完成后写一条审计
-- （action='excel_import'，走 log_admin_action_id）；审计写失败不回滚导入。
-- ---------------------------------------------------------------------------
create or replace function public.import_event_registrations(
  p_event_id bigint, p_rows jsonb, p_dry_run boolean default true, p_source_name text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_validation jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_total integer;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_audit_id bigint := null;
  v_r jsonb;
  v_status text;
  v_errs jsonb;
  v_profile_id uuid;
  v_rc text;
  i integer;
begin
  perform public.internal_excel_assert_admin('event_registration');
  v_validation := public.internal_excel_validate_rows('event_registration', p_event_id, p_rows);
  v_total := (v_validation ->> 'total')::integer;
  if coalesce(p_dry_run, true) then
    return v_validation || pg_catalog.jsonb_build_object('dry_run', true, 'audit_log_id', null);
  end if;
  for i in 0..v_total - 1 loop
    v_r := v_validation -> 'rows' -> i;
    if (v_r ->> 'ok')::boolean then
      v_profile_id := (v_r -> 'resolved' ->> 'profile_id')::uuid;
      begin
        perform public.internal_event_reg_upsert(p_event_id, v_profile_id);
        v_status := 'inserted';
        v_errs := '[]'::jsonb;
        v_inserted := v_inserted + 1;
      exception when others then
        v_status := 'failed';
        v_errs := pg_catalog.jsonb_build_array(sqlerrm);
        v_failed := v_failed + 1;
      end;
      v_rows := v_rows || pg_catalog.jsonb_build_object(
        'row_no', v_r -> 'row_no', 'status', v_status, 'errors', v_errs,
        'reason_code', null, 'row', v_r -> 'row',
        'inserted_id', case when v_status = 'inserted' then v_profile_id::text else null end);
    else
      v_rc := v_r ->> 'reason_code';
      v_status := case when v_rc = 'duplicate' then 'skipped' else 'failed' end;
      if v_status = 'skipped' then v_skipped := v_skipped + 1; else v_failed := v_failed + 1; end if;
      v_rows := v_rows || pg_catalog.jsonb_build_object(
        'row_no', v_r -> 'row_no', 'status', v_status, 'errors', v_r -> 'errors',
        'reason_code', v_rc, 'row', v_r -> 'row', 'inserted_id', null);
    end if;
  end loop;
  begin
    v_audit_id := public.log_admin_action_id('excel_import',
      pg_catalog.jsonb_build_object('kind', 'event_registration', 'event_id', p_event_id,
        'source_name', p_source_name, 'total', v_total,
        'inserted', v_inserted, 'skipped', v_skipped, 'failed', v_failed)::text);
  exception when others then
    v_audit_id := null;
  end;
  return pg_catalog.jsonb_build_object(
    'kind', 'event_registration', 'dry_run', false, 'total', v_total,
    'inserted', v_inserted, 'skipped', v_skipped, 'failed', v_failed,
    'audit_log_id', v_audit_id, 'rows', v_rows);
end;
$function$;

revoke all on function public.import_event_registrations(bigint, jsonb, boolean, text) from public, anon;
grant execute on function public.import_event_registrations(bigint, jsonb, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 478 招聘申请导入（475 干跑开关 + 476 正式写入）。
-- 正式导入逐行走现有 submit_recruit_application（与公开投稿同一套判定）；
-- 单行失败不中断整批；完成后写一条审计（action='excel_import'）。
-- ---------------------------------------------------------------------------
create or replace function public.import_recruit_applications(
  p_rows jsonb, p_dry_run boolean default true, p_source_name text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_validation jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_total integer;
  v_inserted integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_audit_id bigint := null;
  v_r jsonb;
  v_row jsonb;
  v_status text;
  v_errs jsonb;
  v_position_id bigint;
  v_app_id bigint;
  v_rc text;
  i integer;
begin
  perform public.internal_excel_assert_admin('recruit_application');
  v_validation := public.internal_excel_validate_rows('recruit_application', null, p_rows);
  v_total := (v_validation ->> 'total')::integer;
  if coalesce(p_dry_run, true) then
    return v_validation || pg_catalog.jsonb_build_object('dry_run', true, 'audit_log_id', null);
  end if;
  for i in 0..v_total - 1 loop
    v_r := v_validation -> 'rows' -> i;
    if (v_r ->> 'ok')::boolean then
      v_row := v_r -> 'row';
      v_position_id := (v_r -> 'resolved' ->> 'position_id')::bigint;
      begin
        v_app_id := public.submit_recruit_application(
          v_position_id,
          pg_catalog.btrim(coalesce(v_row ->> 'name', '')),
          pg_catalog.lower(pg_catalog.btrim(coalesce(v_row ->> 'qq_email', ''))),
          pg_catalog.btrim(coalesce(v_row ->> 'phone', '')),
          pg_catalog.btrim(coalesce(v_row ->> 'intro', '')),
          pg_catalog.btrim(coalesce(v_row ->> 'experience', '')));
        v_status := 'inserted';
        v_errs := '[]'::jsonb;
        v_inserted := v_inserted + 1;
      exception when others then
        v_app_id := null;
        v_status := 'failed';
        v_errs := pg_catalog.jsonb_build_array(sqlerrm);
        v_failed := v_failed + 1;
      end;
      v_rows := v_rows || pg_catalog.jsonb_build_object(
        'row_no', v_r -> 'row_no', 'status', v_status, 'errors', v_errs,
        'reason_code', null, 'row', v_r -> 'row',
        'inserted_id', case when v_status = 'inserted' then v_app_id::text else null end);
    else
      v_rc := v_r ->> 'reason_code';
      v_status := case when v_rc = 'duplicate' then 'skipped' else 'failed' end;
      if v_status = 'skipped' then v_skipped := v_skipped + 1; else v_failed := v_failed + 1; end if;
      v_rows := v_rows || pg_catalog.jsonb_build_object(
        'row_no', v_r -> 'row_no', 'status', v_status, 'errors', v_r -> 'errors',
        'reason_code', v_rc, 'row', v_r -> 'row', 'inserted_id', null);
    end if;
  end loop;
  begin
    v_audit_id := public.log_admin_action_id('excel_import',
      pg_catalog.jsonb_build_object('kind', 'recruit_application',
        'source_name', p_source_name, 'total', v_total,
        'inserted', v_inserted, 'skipped', v_skipped, 'failed', v_failed)::text);
  exception when others then
    v_audit_id := null;
  end;
  return pg_catalog.jsonb_build_object(
    'kind', 'recruit_application', 'dry_run', false, 'total', v_total,
    'inserted', v_inserted, 'skipped', v_skipped, 'failed', v_failed,
    'audit_log_id', v_audit_id, 'rows', v_rows);
end;
$function$;

revoke all on function public.import_recruit_applications(jsonb, boolean, text) from public, anon;
grant execute on function public.import_recruit_applications(jsonb, boolean, text) to authenticated;


-- ---------------------------------------------------------------------------
-- 附：修复 submit_recruit_application 的邮箱正则（478 的前置条件）。
-- 生产库现行函数体里的正则是双反斜杠 '^[^\\s@]+@...'：
-- standard_conforming_strings=on 时它等价于“邮箱里须含反斜杠”，任何真实
-- 邮箱都匹配不上，!~ 恒真、恒报 'bad email'，公开投稿与本批招聘导入都
-- 写不进去（实测：生产库单反斜杠版匹配 true、双反斜杠版匹配 false；
-- 库里现有的 6 条申请应是在该函数上线前或其他路径写入的）。
-- 本批只改这一处正则（单反斜杠），签名、判定、授权一字不动；同款双反斜杠
-- 还留在 submit_recruit_position_request 与 recruit_position_holders 的
-- 邮箱校验里（不属本批依赖），见汇报，不在此处顺手改。
-- ---------------------------------------------------------------------------
create or replace function public.submit_recruit_application(
  p_position_id bigint, p_name text, p_qq_email text,
  p_phone text default ''::text, p_intro text default ''::text,
  p_experience text default ''::text)
returns bigint
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_quota integer;
  v_is_open boolean;
  v_approved bigint;
  v_holders integer;
  v_id bigint;
begin
  if p_position_id is null then raise exception 'bad position'; end if;
  p_name := pg_catalog.btrim(coalesce(p_name, ''));
  p_qq_email := pg_catalog.lower(pg_catalog.btrim(coalesce(p_qq_email, '')));
  p_phone := pg_catalog.btrim(coalesce(p_phone, ''));
  p_intro := pg_catalog.btrim(coalesce(p_intro, ''));
  p_experience := pg_catalog.btrim(coalesce(p_experience, ''));
  if p_name = '' or pg_catalog.char_length(p_name) > 20 then raise exception 'bad name'; end if;
  if p_qq_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or pg_catalog.char_length(p_qq_email) > 254 then raise exception 'bad email'; end if;
  if pg_catalog.char_length(p_phone) > 20 then raise exception 'bad phone'; end if;
  if pg_catalog.char_length(p_intro) > 2000 or pg_catalog.char_length(p_experience) > 2000 then raise exception 'bad text'; end if;
  select quota, is_open, coalesce(pg_catalog.array_length(holder_names, 1), 0)
    into v_quota, v_is_open, v_holders
  from public.recruit_positions where id = p_position_id;
  if not found or not v_is_open then raise exception 'position closed'; end if;
  select pg_catalog.count(*) into v_approved
  from public.recruit_applications
  where position_id = p_position_id and status = 'approved';
  if v_approved + v_holders >= v_quota then raise exception 'position full'; end if;
  if exists (
    select 1 from public.recruit_applications
    where position_id = p_position_id and qq_email = p_qq_email and status in ('pending', 'approved')
  ) then raise exception 'already applied'; end if;
  insert into public.recruit_applications(position_id, name, qq_email, phone, intro, experience)
  values (p_position_id, p_name, p_qq_email, p_phone, p_intro, p_experience)
  returning id into v_id;
  return v_id;
end;
$function$;

revoke all on function public.submit_recruit_application(bigint, text, text, text, text, text) from public;
grant execute on function public.submit_recruit_application(bigint, text, text, text, text, text) to anon, authenticated;

commit;
