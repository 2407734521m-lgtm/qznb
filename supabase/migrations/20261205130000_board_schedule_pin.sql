-- 批次2-B 公告定时发布 + 动态精选置顶（后端强制，前端绕不过）
--
-- 必要性：管理员要能提前写好公告、到点自动公开（活动预告、假期通知），且不能
--   靠前端隐藏——成员直连 API 也不能提前看到。动态流需要把重要帖子钉在顶部
--   （最多 3 条）并标记精选，置顶/精选状态只能由管理员改，成员改自己帖子时
--   不能顺带把自己顶上去。
--   GitHub 现成候选：scheduled posts supabase 搜到的 postbasehq/postbase 是
--   独立的社媒调度产品（发 X/LinkedIn 等），与本站 board_messages/posts
--   强绑定结构无关；pinned posts react supabase 0 结果；日期选择器有
--   gpbl/react-day-picker（约 6743 星，MIT）等候选，但本站定规禁用原生
--   选择器、站内选择统一走 OptionSheet，为一个后台时间选择引入新依赖不
--   划算，故自实现（OptionSheet 五段拼装），不加新依赖。
-- 影响：
--   - board_messages 新增 publish_at（NULL=立即发布，存量行全部 NULL，
--     现有公告可见性不变）。bm_sel 由迁移前原文 is_member() 收紧为
--     「成员且（publish_at 为空或已到时，或作者本人，或管理员）」；
--     迁移前策略本就没有 deleted_at/audience 条件（那是前端过滤），本次
--     不动这两项语义。成员留言 publish_at 由新触发器强制归 NULL，
--     只有管理员公告能定时。
--   - posts 新增 pinned_at / is_featured（存量默认未置顶、非精选）与
--     部分索引 posts_pinned_at_idx。
--   - 新 RPC admin_set_post_pin：管理员专用，置顶上限 3 条（只数未删除
--     且 visible 的置顶帖），满员返回中文错误；已隐藏帖不能置顶；
--     每次操作写 log_admin_action 审计（prev/new）。并发置顶用事务级
--     advisory lock 串行化计数，避免两个管理员同时置顶突破上限。
--   - guard_post_moderation_columns 扩展：成员 INSERT 时 pinned_at/
--     is_featured 强制归零，UPDATE 时改这两列直接拒绝（与审核列同模式，
--     管理员与 service_role 上下文照常放行）。
-- 回滚：drop function admin_set_post_pin、drop trigger
--   guard_board_publish_at 与函数、guard_post_moderation_columns 按
--   20261205120000 版重建、bm_sel 按迁移前原文 is_member() 重建、
--   drop index posts_pinned_at_idx；publish_at/pinned_at/is_featured
--   三列可保留（默认 NULL/false 无副作用）或 drop column。审计历史行
--   不受影响。

begin;

-- 1) 新列与索引
alter table public.board_messages
  add column if not exists publish_at timestamptz;

alter table public.posts
  add column if not exists pinned_at timestamptz,
  add column if not exists is_featured boolean not null default false;

create index if not exists posts_pinned_at_idx
  on public.posts (pinned_at desc)
  where pinned_at is not null and deleted_at is null;

-- 2) 公告定时可见性：未到 publish_at 的公告只有作者本人与管理员能读。
--    迁移前原文：bm_sel = is_member()。
drop policy if exists bm_sel on public.board_messages;
create policy bm_sel on public.board_messages for select using (
  public.is_member() and (
    publish_at is null
    or publish_at <= now()
    or author_id = (select auth.uid())
    or public.my_role() in ('admin', 'super_admin')
  )
);

-- 3) 成员留言不许带 publish_at（定时只属于管理员公告）。
--    bm_upd 本就是管理员专用，这里主要堵 INSERT 直连带定时时间。
create or replace function public.guard_board_publish_at()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.publish_at := null;
    return new;
  end if;
  if new.publish_at is distinct from old.publish_at then
    raise exception 'publish_at is admin-only' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_board_publish_at on public.board_messages;
create trigger guard_board_publish_at
  before insert or update on public.board_messages
  for each row execute function public.guard_board_publish_at();

-- 4) 帖子防篡改扩展：pinned_at/is_featured 纳入审核列同类保护。
--    函数体与 20261205120000 版一致，仅新增置顶/精选两列。
create or replace function public.guard_post_moderation_columns()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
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
    new.pinned_at := null;
    new.is_featured := false;
    return new;
  end if;

  if new.moderation_status is distinct from old.moderation_status
     or new.hidden_reason is distinct from old.hidden_reason
     or new.hidden_at is distinct from old.hidden_at
     or new.hidden_by is distinct from old.hidden_by
     or new.deleted_at is distinct from old.deleted_at
     or new.pinned_at is distinct from old.pinned_at
     or new.is_featured is distinct from old.is_featured then
    raise exception 'moderation columns are admin-only' using errcode = '42501';
  end if;

  return new;
end;
$$;

-- 5) 置顶/精选 RPC：管理员专用，置顶上限 3 条（未删除且 visible）。
create or replace function public.admin_set_post_pin(
  p_id bigint,
  p_pinned boolean,
  p_featured boolean
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_role text;
  v_post public.posts%rowtype;
  v_count integer;
  v_prev_pinned timestamptz;
  v_prev_featured boolean;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- 串行化置顶计数，避免两个管理员并发置顶突破 3 条上限。
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('posts_pin_slots'));

  select * into v_post from public.posts where id = p_id for update;
  if not found then
    raise exception 'not found';
  end if;
  if v_post.deleted_at is not null then
    raise exception '帖子已删除，不能置顶或精选';
  end if;

  v_prev_pinned := v_post.pinned_at;
  v_prev_featured := v_post.is_featured;

  if coalesce(p_pinned, false) and v_post.pinned_at is null then
    if v_post.moderation_status = 'hidden' then
      raise exception '已隐藏的帖子不能置顶，请先恢复显示';
    end if;
    select count(*) into v_count
    from public.posts
    where pinned_at is not null
      and deleted_at is null
      and moderation_status = 'visible';
    if v_count >= 3 then
      raise exception '置顶已满 3 条，请先取消一条';
    end if;
  end if;

  update public.posts
  set pinned_at = case
        when coalesce(p_pinned, false) then coalesce(pinned_at, pg_catalog.now())
        else null
      end,
      is_featured = coalesce(p_featured, false)
  where id = p_id
  returning * into v_post;

  select count(*) into v_count
  from public.posts
  where pinned_at is not null
    and deleted_at is null
    and moderation_status = 'visible';

  perform public.log_admin_action(
    'post_pin_set',
    pg_catalog.jsonb_build_object(
      'id', p_id,
      'prev_pinned_at', v_prev_pinned,
      'pinned_at', v_post.pinned_at,
      'prev_featured', v_prev_featured,
      'featured', v_post.is_featured,
      'pinned_count', v_count
    )::text
  );

  return pg_catalog.jsonb_build_object(
    'id', v_post.id,
    'pinned_at', v_post.pinned_at,
    'is_featured', v_post.is_featured,
    'pinned_count', v_count
  );
end;
$$;

revoke execute on function public.admin_set_post_pin(bigint, boolean, boolean) from public;
grant execute on function public.admin_set_post_pin(bigint, boolean, boolean) to authenticated, service_role;

commit;
