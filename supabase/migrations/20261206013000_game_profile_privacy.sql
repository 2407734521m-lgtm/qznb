-- 游戏称号批次 2：隐私与公开修复
-- 1) profile_privacy 新增 show_game_profile（列默认 false；存量 approved 游戏资料回填 true，
--    保持现有公开徽章不变；无段位已发布游戏随 game_badges 去 rank 过滤立即变公开，属预期效果）
-- 2) show_game_id 列默认改 false（存量值不批量改；隐私行由注册触发器 insert(profile_id) 建行，
--    列默认决定新用户）
-- 3) game_badges 新签名 game_badges(p_as_visitor boolean default false)：
--    仅返回 approved 且 show_game_profile=true 的行（对所有查看者含本人；本人管理视图走
--    game_profiles 直查不受影响）；去掉 rank is not null 过滤（无段位行 rank 返回 null，
--    前端显示「X玩家」）；game_uid 需双开关，普通模式保留本人/管理员例外，
--    p_as_visitor=true 时无例外。旧前端 rpc('game_badges') 无参调用因参数带默认值仍可工作。
-- 4) member_detail 新签名 member_detail(uid uuid, p_as_visitor boolean default false)：
--    参数名 uid 与现行一致（前端按名传参）；仅改两处——profile_title 在访客模式只认
--    show_title；game_id 需双开关，普通模式保留本人/管理员例外。其余字段门控逐字不变。
-- 授权复刻现行 proacl {postgres, authenticated, service_role}：revoke public/anon 后
-- grant authenticated、service_role。新列受 profile_privacy 表级 grant 与既有 RLS 行策略
-- （pv_sel/pv_upd 本人行）覆盖，无需列级 grant。
-- 迁移前备份：workspace/backups/game-title-b2-privacy-backup-20261206.json
--   （profile_privacy 9 行 + game_profiles 1 行，2026-12-06 01:29 CST 导出并回读验证）
--
-- 回滚办法（按序执行）：
--   drop function public.game_badges(boolean);
--   drop function public.member_detail(uuid, boolean);
--   然后按本文件尾部注释中的旧定义原文重建 game_badges() 与 member_detail(uid uuid)，
--   并 revoke all ... from public, anon; grant execute ... to authenticated, service_role;
--   alter table public.profile_privacy alter column show_game_id set default true;
--   alter table public.profile_privacy drop column show_game_profile;
--   （回填值随列删除而丢失；需要时按备份 JSON 逐行恢复 show_game_id 等原值。）

alter table public.profile_privacy
  add column show_game_profile boolean not null default false;

-- 存量已发布游戏资料保持公开（与迁移前「approved 即对成员公开」的行为一致）
update public.profile_privacy pr
set show_game_profile = true
where exists (
  select 1 from public.game_profiles gp
  where gp.profile_id = pr.profile_id and gp.status = 'approved'
);

-- 兜底：有 approved 游戏资料但缺隐私行的成员补行（迁移前实查为 0，仍保留防漂移；
-- show_game_id=false 与旧 game_badges 对缺行 coalesce(show_game_id,false) 的行为一致）
insert into public.profile_privacy (profile_id, show_game_profile, show_game_id)
select gp.profile_id, true, false
from public.game_profiles gp
where gp.status = 'approved'
  and not exists (
    select 1 from public.profile_privacy pr where pr.profile_id = gp.profile_id
  );

alter table public.profile_privacy
  alter column show_game_id set default false;

drop function public.game_badges();

create function public.game_badges(p_as_visitor boolean default false)
returns table(profile_id uuid, game_name text, game_uid text, rank text)
language sql
stable security definer
set search_path to ''
as $function$
  select gp.profile_id,
         gp.game_name,
         case
           when (coalesce(pr.show_game_profile, false) and coalesce(pr.show_game_id, false))
             or (coalesce(p_as_visitor, false) = false
                 and (gp.profile_id = auth.uid()
                      or coalesce(public.my_role(), '') in ('admin', 'super_admin')))
           then gp.game_uid
           else null
         end as game_uid,
         gp.rank
  from public.game_profiles gp
  left join public.profile_privacy pr on pr.profile_id = gp.profile_id
  where public.is_member()
    and gp.status = 'approved'
    and coalesce(pr.show_game_profile, false);
$function$;

revoke all on function public.game_badges(boolean) from public;
revoke all on function public.game_badges(boolean) from anon;
grant execute on function public.game_badges(boolean) to authenticated, service_role;

drop function public.member_detail(uuid);

create function public.member_detail(uid uuid, p_as_visitor boolean default false)
returns table(id uuid, username text, display_name text, age integer, personality text, signature text, bio text, hobbies text, avatar_path text, theme jsonb, contact text, social text, game_id text, profile_title text)
language sql
stable security definer
set search_path to 'public'
as $function$
  select
    p.id,
    p.username::text,
    case when pr.show_name then p.display_name end,
    case when pr.show_age then p.age end,
    case when pr.show_personality then p.personality end,
    case when pr.show_signature then p.signature end,
    case when pr.show_bio then p.bio end,
    case when pr.show_hobbies then p.hobbies end,
    case when pr.show_avatar then p.avatar_path end,
    p.theme,
    case when pr.show_contact then c.contact end,
    case when pr.show_social then c.social end,
    case
      when (pr.show_game_profile and pr.show_game_id)
        or (coalesce(p_as_visitor, false) = false
            and (p.id = auth.uid() or coalesce(public.my_role(), '') in ('admin', 'super_admin')))
      then c.game_id
    end,
    case
      when pr.show_title
        or (coalesce(p_as_visitor, false) = false and p.id = auth.uid())
      then p.profile_title
    end
  from public.profiles p
  join public.profile_privacy pr on pr.profile_id = p.id
  join public.profile_contacts c on c.profile_id = p.id
  where p.id = uid
    and public.is_member()
    and p.joined;
$function$;

revoke all on function public.member_detail(uuid, boolean) from public;
revoke all on function public.member_detail(uuid, boolean) from anon;
grant execute on function public.member_detail(uuid, boolean) to authenticated, service_role;

-- ===== 回滚用旧定义原文（2026-12-06 迁移前 pg_get_functiondef 实查） =====
-- CREATE OR REPLACE FUNCTION public.game_badges()
--  RETURNS TABLE(profile_id uuid, game_name text, game_uid text, rank text)
--  LANGUAGE sql
--  STABLE SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
--   select gp.profile_id,
--          gp.game_name,
--          case
--            when coalesce(pr.show_game_id, false)
--              or gp.profile_id = auth.uid()
--              or coalesce(public.my_role(), '') in ('admin', 'super_admin')
--            then gp.game_uid
--            else null
--          end as game_uid,
--          gp.rank
--   from public.game_profiles gp
--   left join public.profile_privacy pr on pr.profile_id = gp.profile_id
--   where public.is_member()
--     and gp.status = 'approved'
--     and gp.rank is not null;
-- $function$
--
-- CREATE OR REPLACE FUNCTION public.member_detail(uid uuid)
--  RETURNS TABLE(id uuid, username text, display_name text, age integer, personality text, signature text, bio text, hobbies text, avatar_path text, theme jsonb, contact text, social text, game_id text, profile_title text)
--  LANGUAGE sql
--  STABLE SECURITY DEFINER
--  SET search_path TO 'public'
-- AS $function$
--   select
--     p.id,
--     p.username::text,
--     case when pr.show_name then p.display_name end,
--     case when pr.show_age then p.age end,
--     case when pr.show_personality then p.personality end,
--     case when pr.show_signature then p.signature end,
--     case when pr.show_bio then p.bio end,
--     case when pr.show_hobbies then p.hobbies end,
--     case when pr.show_avatar then p.avatar_path end,
--     p.theme,
--     case when pr.show_contact then c.contact end,
--     case when pr.show_social then c.social end,
--     case when pr.show_game_id then c.game_id end,
--     case when pr.show_title or p.id = auth.uid() then p.profile_title end
--   from public.profiles p
--   join public.profile_privacy pr on pr.profile_id = p.id
--   join public.profile_contacts c on c.profile_id = p.id
--   where p.id = uid
--     and public.is_member()
--     and p.joined;
-- $function$
