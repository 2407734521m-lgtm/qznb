-- 工单 #55 第 9 批（问卷调查 / 投票系统，481~490）后端补丁：
-- 管理员问卷列表 admin_list_surveys。
--
-- 缺口（契约 docs/wo55-big9-survey-contract.md 已核实）：
--   list_surveys() 只返 open / closed，不返草稿；契约里没有任何管理
--   员列表 RPC。管理员在后台页签里看不到草稿、没法发布。
-- 本补丁只加一个只读 RPC，不改现有函数、不改表、不改任何策略。
--
-- 权限口径（与 create_survey / update_survey 同款）：
--   * 仅 admin / super_admin（走 my_role()，含二级 PIN 门；未完成
--     二级 PIN 的管理员会话按成员处理，报 42501 not authorized）。
--   * 游客（auth.uid() 为空）同样 42501。
--   * 返回全部状态（含草稿），字段与 list_surveys 一致，另加
--     created_by；绝不返 member_id / dedup_key（统计 490 硬要求同款，
--     聚合与列表都不暴露提交人身份）。
--   * SECURITY DEFINER、search_path ''；只授 authenticated。
--   * 排序：草稿在前（待发布最先看到），其次进行中，最后已截止，
--     各组内按创建时间倒序。

create or replace function public.admin_list_surveys()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_list jsonb;
begin
  if v_uid is null
    or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select pg_catalog.jsonb_agg(item order by ord) into v_list
  from (
    select pg_catalog.jsonb_build_object(
        'id', s.id,
        'title', s.title,
        'description', s.description,
        'kind', s.kind,
        'is_anonymous', s.is_anonymous,
        'status', s.status,
        'ends_at', s.ends_at,
        'created_at', s.created_at,
        'created_by', s.created_by,
        'response_count', (
          select pg_catalog.count(*)
          from public.survey_responses r where r.survey_id = s.id),
        'mine_submitted', exists (
          select 1 from public.survey_responses r
          where r.survey_id = s.id
            and r.dedup_key = public.internal_survey_dedup_key(s.id, v_uid))
      ) as item,
      case when s.status = 'draft' then 0
           when s.status = 'open' then 1
           else 2 end as ord,
      s.created_at as created_ord
    from public.surveys s
    order by ord, created_ord desc
  ) t;

  return pg_catalog.jsonb_build_object(
    'surveys', coalesce(v_list, '[]'::jsonb));
end;
$function$;

revoke all on function public.admin_list_surveys() from public, anon;
grant execute on function public.admin_list_surveys() to authenticated;
