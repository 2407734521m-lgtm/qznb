-- 20261231150002_guard_moderation_columns_photo_trash.sql
-- guard_moderation_columns（album_photos / time_capsules / timelines / wishes）与
-- 回收站冲突：成员删自己照片进回收站时，trash_delete_content 的
-- update album_photos set deleted_at … 撞上该触发器“任何 deleted_at 改动都 42501”
-- 的兜底分支（2026-12-31 生产实测：成员删自己照片 photo id 8 报 42501，
-- CONTEXT 为 guard_moderation_columns() line 30）。与 20261231150000（posts，
-- guard_post_moderation_columns）同口径：只给 album_photos 的作者本人路径放行
-- （进回收站 + 按回收站行恢复），其余表与 time_capsules 的已隐藏胶囊禁恢复规则
-- 一字不动；hidden_* 三列仍只有管理员能改。time_capsules / timelines / wishes
-- 不是回收站种类（trash kinds 只有 post / confession / announcement / photo），
-- 不动它们的 deleted_at 门控。
-- 本迁移只替换函数体，不动触发器（触发器按函数 OID 引用，替换后即生效）。
begin;
create or replace function public.guard_moderation_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  -- 直接数据库 / service_role 上下文（auth.uid() 为空）放行：PostgREST 登录请求必有 uid。
  if auth.uid() is null then
    return new;
  end if;
  if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.hidden_at := null;
    new.hidden_reason := null;
    new.hidden_by := null;
    new.deleted_at := null;
    return new;
  end if;

  if new.hidden_at is distinct from old.hidden_at
     or new.hidden_reason is distinct from old.hidden_reason
     or new.hidden_by is distinct from old.hidden_by then
    raise exception 'moderation columns are admin-only' using errcode = '42501';
  end if;

  if tg_table_name = 'time_capsules' then
    if old.hidden_at is not null and new.deleted_at is distinct from old.deleted_at then
      raise exception 'moderated capsule cannot be restored by author' using errcode = '42501';
    end if;
  elsif tg_table_name = 'album_photos' and new.deleted_at is distinct from old.deleted_at then
    -- 回收站 / 作者本人路径（与 guard_post_moderation_columns 的 posts 分支同口径；
    -- 照片的作者列是 uploaded_by）。
    if old.uploaded_by = auth.uid()
       and (
         -- 进回收站：作者本人置 deleted_at。
         (old.deleted_at is null and new.deleted_at is not null)
         -- 恢复：只许当初删进回收站的那个人（与 restore_trash_item 同口径）。
         or (
           old.deleted_at is not null and new.deleted_at is null
           and exists (
             select 1 from public.trash_items t
             where t.original_table = 'album_photos'
               and t.original_id = old.id::text
               and t.status = 'trashed'
               and t.deleted_by = auth.uid()
           )
         )
       ) then
      return new;
    end if;
    raise exception 'moderation columns are admin-only' using errcode = '42501';
  elsif new.deleted_at is distinct from old.deleted_at then
    raise exception 'moderation columns are admin-only' using errcode = '42501';
  end if;

  return new;
end;
$function$;
commit;
