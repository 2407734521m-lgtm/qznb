-- 20261231150000_trash_guard_author_deleted_at.sql
-- 回收站与审核列触发器对账（2026-12-31）：
-- trash_delete_content('post', …) 给作者本人删动态进回收站时，在
-- update posts set deleted_at … 这一步撞上 guard_post_moderation_columns
--（20261205120000），报 42501 moderation columns are admin-only；
-- restore_trash_item 恢复时清 deleted_at 同样会撞。根因是该触发器把
-- deleted_at 与四列审核列（moderation_status / hidden_reason / hidden_at /
-- hidden_by）一视同仁、非管理员一律拦，而回收站设计（20261231020000）
-- 本就是作者本人可删可恢复。
-- 修法（只改触发器函数，不动 trash 函数与前端）：
--   * 四列审核列：非管理员任何改动仍报 42501，一字不动；
--   * deleted_at：作者本人路径放行——进回收站（置 deleted_at）只许行作者；
--     恢复（清 deleted_at）只许当初把这条动态删进回收站的那个人
--     （与 restore_trash_item 的 deleted_by 校验同口径），防止作者用
--     直连 SQL 恢复管理员删掉的动态；评论表没有回收站入口，保持旧口径。
--   * 管理员 / 超管与 service_role 上下文仍按原口径直接放行。
-- 回滚：用 20261205120000 版的函数体重建（恢复旧口径，回收站作者路径
-- 再次报 42501）。
begin;

create or replace function public.guard_post_moderation_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 直接数据库 / service_role 上下文（auth.uid() 为空）放行。
  if auth.uid() is null then
    return new;
  end if;
  if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.moderation_status := 'visible';
    new.hidden_reason := null;
    new.hidden_at := null;
    new.hidden_by := null;
    new.deleted_at := null;
    return new;
  end if;

  -- 审核四列始终只有管理员能改。
  if new.moderation_status is distinct from old.moderation_status
     or new.hidden_reason is distinct from old.hidden_reason
     or new.hidden_at is distinct from old.hidden_at
     or new.hidden_by is distinct from old.hidden_by then
    raise exception 'moderation columns are admin-only' using errcode = '42501';
  end if;

  -- deleted_at：回收站 / 作者本人路径。
  if new.deleted_at is distinct from old.deleted_at then
    if tg_table_name = 'posts'
       and old.author_id = auth.uid()
       and (
         -- 进回收站：作者本人置 deleted_at。
         (old.deleted_at is null and new.deleted_at is not null)
         -- 恢复：只许当初删进回收站的那个人（与 restore_trash_item 同口径）。
         or (
           old.deleted_at is not null and new.deleted_at is null
           and exists (
             select 1 from public.trash_items t
             where t.original_table = 'posts'
               and t.original_id = old.id::text
               and t.status = 'trashed'
               and t.deleted_by = auth.uid()
           )
         )
       ) then
      return new;
    end if;
    raise exception 'moderation columns are admin-only' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_post_moderation_columns on public.posts;
create trigger guard_post_moderation_columns before insert or update on public.posts
  for each row execute function public.guard_post_moderation_columns();

drop trigger if exists guard_post_moderation_columns on public.comments;
create trigger guard_post_moderation_columns before insert or update on public.comments
  for each row execute function public.guard_post_moderation_columns();

commit;
