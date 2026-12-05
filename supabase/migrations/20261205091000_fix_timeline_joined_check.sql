-- 批次1-C 跟进修复：t_sel 的入班判断此前永远为假
--
-- 根因：t_sel 原策略用 EXISTS (select 1 from profiles p where p.id = timelines.profile_id
--   and p.joined) 判断作者是否入班，但 profiles 的 p_sel 只许看自己一行（或管理员），
--   子查询在成员视角下查不到作者行，EXISTS 恒为假——成员从来查不到别人的时间线
--   （时间线页「TA 的青春印记」与内容日历的时间线部分一直是空的）。批次1-C 的
--   20261205090000 原样保留了这个 EXISTS，验证时发现。
-- 修法：新增 SECURITY DEFINER 辅助函数 profile_joined(uuid)（与 is_member 同模式，
--   只回布尔、不泄露 profiles 任何字段），t_sel 改用它。隐藏/软删过滤与 090000 一致。
-- 影响：成员恢复可见已入班同学的正常时间线（策略本意）；隐藏/软删仍仅作者与管理员可见。
-- 回滚：t_sel 换回 EXISTS 版（即回到「别人时间线不可见」的旧行为）；函数可保留无副作用。

begin;

create or replace function public.profile_joined(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.joined from public.profiles p where p.id = p_id), false);
$$;

revoke execute on function public.profile_joined(uuid) from public;
grant execute on function public.profile_joined(uuid) to authenticated, service_role;

drop policy if exists t_sel on public.timelines;
create policy t_sel on public.timelines for select using (
  profile_id = auth.uid()
  or my_role() = any (array['admin', 'super_admin'])
  or (
    is_member()
    and public.profile_joined(timelines.profile_id)
    and hidden_at is null
    and deleted_at is null
  )
);

commit;
