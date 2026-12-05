-- 批次1-B 自动防护：敏感词命中隐藏/拒绝 + 连发限流（后端强制，前端绕不过）
--
-- 必要性：先发后审上线后，广告/刷单类内容要等 5 分钟巡查才下架，窗口期内全班可见。
--   本迁移在数据库层加自动防护：BEFORE INSERT 触发器对帖子/评论/表白/歌声做敏感词
--   检查（hide 级命中即隐藏、block 级直接拒绝并返回中文提示），并对短时间连发做限流
--   隐藏。管理员在安全防护中心维护词表、开关与限流参数，命中记录可一键放行恢复。
--   GitHub 现成候选（gaohuifeng/sensitive-word-filter 等）均为纯前端 JS 过滤库，
--   无法满足 RLS 级后端拦截，故自实现（Postgres 触发器 + 自维护词表），不加新依赖。
-- 影响：
--   - posts/comments 新增 moderation_status/hidden_reason/hidden_at/hidden_by 四列
--     （存量默认 visible，现有内容可见性不变）；p_sel/c_sel 改为「成员且（可见或
--     作者本人或管理员）」，被隐藏内容只有作者与管理员能看到。
--   - 新表 sensitive_words（仅管理员可读写）、moderation_hits（仅管理员可读/改），
--     成员对两表无任何策略；触发器以 definer 身份读取词表、写入命中记录。
--   - love_wall_posts/song_posts 复用既有 status='hidden'（约束本就允许）；
--     两表 INSERT 策略的 status 白名单新增 'hidden'（触发器在 BEFORE 阶段改写
--     status，RLS WITH CHECK 按改写后的行校验，不加白名单命中隐藏会被误拒）。
--     成员直插 status='hidden' 会被触发器归一为 'pending'，无提权风险。
--   - admin_moderate_content 扩展 post/comment/love/song 分支（既有四分支原样保留）；
--     love/song 无 deleted_at 列，delete 映射 status='rejected'、undelete 按审计
--     记录的 prev 状态恢复（UI 文案写明「删除（驳回）」）。
--   - block 级命中：触发器 RAISE 中文错误拦截插入；该事务回滚会连带回滚触发器内
--     写入的命中记录，故前端在插入前先调 moderation_precheck（独立事务写入
--     blocked 命中并返回命中词），触发器 RAISE 作为直连 API 的兜底拦截。
-- 回滚：drop 四个 moderation_insert_guard 触发器与 guard 触发器、drop 新函数与
--   两张新表、p_sel/c_sel 按迁移前原文（is_member()）重建、love/song INSERT 策略
--   按迁移前原文重建、admin_moderate_content 按 20261205090000 版重建、删除
--   site_settings 四个 moderation_* 键；posts/comments 新列可保留（默认 visible
--   无副作用）或 drop column。审计与命中历史行不受影响。

begin;

-- 1) posts/comments 新增审核列（与 deleted_at 回收站语义并存：deleted=回收站，
--    moderation_status='hidden'=审核隐藏）。
alter table public.posts
  add column if not exists moderation_status text not null default 'visible',
  add column if not exists hidden_reason text,
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_by uuid;

alter table public.comments
  add column if not exists moderation_status text not null default 'visible',
  add column if not exists hidden_reason text,
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_by uuid;

alter table public.posts drop constraint if exists posts_moderation_status_check;
alter table public.posts add constraint posts_moderation_status_check
  check (moderation_status in ('visible', 'hidden'));

alter table public.comments drop constraint if exists comments_moderation_status_check;
alter table public.comments add constraint comments_moderation_status_check
  check (moderation_status in ('visible', 'hidden'));

-- 2) RLS：隐藏内容仅作者本人与管理员可见（迁移前原文：p_sel = is_member()，
--    c_sel = is_member()）。
drop policy if exists p_sel on public.posts;
create policy p_sel on public.posts for select using (
  is_member() and (
    moderation_status = 'visible'
    or author_id = auth.uid()
    or my_role() = any (array['admin', 'super_admin'])
  )
);

drop policy if exists c_sel on public.comments;
create policy c_sel on public.comments for select using (
  is_member() and (
    moderation_status = 'visible'
    or author_id = auth.uid()
    or my_role() = any (array['admin', 'super_admin'])
  )
);

-- 3) 防篡改触发器（沿批次1-C guard_moderation_columns 模式）：普通成员不能改
--    审核列与 deleted_at；成员删帖走 DELETE 硬删，不受影响。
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

  if new.moderation_status is distinct from old.moderation_status
     or new.hidden_reason is distinct from old.hidden_reason
     or new.hidden_at is distinct from old.hidden_at
     or new.hidden_by is distinct from old.hidden_by
     or new.deleted_at is distinct from old.deleted_at then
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

-- 4) 敏感词表：仅管理员全操作，成员无策略（触发器 definer 读取不受 RLS 限）。
create table if not exists public.sensitive_words (
  id bigint generated always as identity primary key,
  word text not null,
  level text not null check (level in ('hide', 'block')),
  enabled boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists sensitive_words_word_lower_key
  on public.sensitive_words (lower(word));

alter table public.sensitive_words enable row level security;

drop policy if exists sw_admin_all on public.sensitive_words;
create policy sw_admin_all on public.sensitive_words for all
  using (my_role() = any (array['admin', 'super_admin']))
  with check (my_role() = any (array['admin', 'super_admin']));

grant select, insert, update, delete on public.sensitive_words to authenticated;

-- 5) 命中记录表：仅管理员读/改；写入只走 definer 触发器与 precheck RPC。
--    prev_status 记录 love/song 被隐藏前的 status，restore 时据此恢复
--    （published/pending），无记录时回退审计 detail，再回退 'published'。
create table if not exists public.moderation_hits (
  id bigint generated always as identity primary key,
  source_kind text not null check (source_kind in ('post', 'comment', 'love', 'song')),
  source_id text,
  author_id uuid,
  matched_word text,
  action text not null check (action in ('hidden', 'blocked', 'rate_limited')),
  prev_status text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid
);

create index if not exists moderation_hits_source_idx
  on public.moderation_hits (source_kind, source_id);
create index if not exists moderation_hits_created_idx
  on public.moderation_hits (created_at desc);

alter table public.moderation_hits enable row level security;

drop policy if exists mh_admin_select on public.moderation_hits;
create policy mh_admin_select on public.moderation_hits for select
  using (my_role() = any (array['admin', 'super_admin']));

drop policy if exists mh_admin_update on public.moderation_hits;
create policy mh_admin_update on public.moderation_hits for update
  using (my_role() = any (array['admin', 'super_admin']))
  with check (my_role() = any (array['admin', 'super_admin']));

grant select, update on public.moderation_hits to authenticated;

-- 6) 归一化与检查函数：文本与词同法归一化（小写 + 只保留字母数字与汉字，
--    去掉空白与常见分隔符），再做子串匹配（如「加 微 信」命中「加微信」）。
create or replace function public.moderation_normalize(p_text text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select pg_catalog.regexp_replace(
    pg_catalog.lower(coalesce(p_text, '')),
    '[^a-z0-9一-鿿㐀-䶿]+', '', 'g');
$$;

revoke execute on function public.moderation_normalize(text) from public;
grant execute on function public.moderation_normalize(text) to service_role;

create or replace function public.moderation_check_text(p_text text)
returns table(word text, level text)
language sql
stable
security definer
set search_path = ''
as $$
  select w.word, w.level
  from public.sensitive_words w
  where w.enabled
    and public.moderation_normalize(w.word) <> ''
    and pg_catalog.strpos(public.moderation_normalize(p_text), public.moderation_normalize(w.word)) > 0
  order by case w.level when 'block' then 0 else 1 end, w.id;
$$;

revoke execute on function public.moderation_check_text(text) from public;
grant execute on function public.moderation_check_text(text) to service_role;

-- 配置读取助手：site_settings.value 为 text（沿 Settings.tsx 既有格式）。
create or replace function public.moderation_setting_bool(p_key text, p_default boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.value = 'true' from public.site_settings s where s.key = p_key limit 1),
    p_default);
$$;

revoke execute on function public.moderation_setting_bool(text, boolean) from public;
grant execute on function public.moderation_setting_bool(text, boolean) to service_role;

create or replace function public.moderation_setting_int(p_key text, p_default int, p_min int, p_max int)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_raw text;
  v_val int;
begin
  select s.value into v_raw from public.site_settings s where s.key = p_key limit 1;
  begin
    v_val := nullif(pg_catalog.btrim(coalesce(v_raw, '')), '')::int;
  exception when others then
    v_val := null;
  end;
  return least(p_max, greatest(p_min, coalesce(v_val, p_default)));
end;
$$;

revoke execute on function public.moderation_setting_int(text, int, int, int) from public;
grant execute on function public.moderation_setting_int(text, int, int, int) to service_role;

-- 7) BEFORE INSERT 自动防护触发器（四表共用，按 TG_TABLE_NAME 分派）。
--    顺序：guard_post_moderation_columns（g 开头）先于本触发器（m 开头）执行，
--    先把成员自带审核列归零，再由本触发器决定是否隐藏。
--    限流计数不含当前行（BEFORE 阶段当前行尚未入库）：窗口内已有 >= 上限条时
--    隐藏当前行，即第 max+1 条起隐藏。
create or replace function public.moderation_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_text text;
  v_source_id text;
  v_prev_status text;
  v_block_word text;
  v_hide_word text;
  v_rate_limited boolean := false;
  v_window int;
  v_max int;
  v_count int;
  v_now timestamptz := pg_catalog.now();
begin
  -- 直接数据库 / service_role 上下文放行；管理员本人发帖不拦截。
  if auth.uid() is null then
    return new;
  end if;
  if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
    return new;
  end if;
  -- 总开关：site_settings 'moderation_enabled'，缺失按开处理（种子已写入开启值）。
  if not public.moderation_setting_bool('moderation_enabled', true) then
    return new;
  end if;

  if tg_table_name = 'posts' then
    v_kind := 'post';
    v_text := new.content;
    v_source_id := new.id::text;
  elsif tg_table_name = 'comments' then
    v_kind := 'comment';
    v_text := new.content;
    v_source_id := new.id::text;
  elsif tg_table_name = 'love_wall_posts' then
    v_kind := 'love';
    v_text := coalesce(new.recipient_name, '') || ' ' || new.content;
    v_source_id := new.id::text;
    -- 成员直插 status='hidden' 归一为待审，隐藏只能由本触发器或管理员产生。
    if new.status = 'hidden' then
      new.status := 'pending';
    end if;
    v_prev_status := new.status;
  elsif tg_table_name = 'song_posts' then
    v_kind := 'song';
    v_text := new.title || ' ' || coalesce(new.description, '');
    v_source_id := new.id::text;
    if new.status = 'hidden' then
      new.status := 'pending';
    end if;
    v_prev_status := new.status;
  else
    return new;
  end if;

  select c.word into v_block_word
  from public.moderation_check_text(v_text) c
  where c.level = 'block'
  limit 1;

  if v_block_word is not null then
    -- 尽力记录命中；RAISE 会回滚本事务，该行随之回滚。前端走
    -- moderation_precheck 时命中已在独立事务落库，本 RAISE 为直连兜底。
    insert into public.moderation_hits (source_kind, source_id, author_id, matched_word, action)
    values (v_kind, v_source_id, new.author_id, v_block_word, 'blocked');
    raise exception '内容包含敏感词「%」，请修改后重试', v_block_word using errcode = 'P0001';
  end if;

  select c.word into v_hide_word
  from public.moderation_check_text(v_text) c
  where c.level = 'hide'
  limit 1;

  if public.moderation_setting_bool('moderation_rate_enabled', true) then
    v_window := public.moderation_setting_int('moderation_rate_window_minutes', 10, 1, 1440);
    v_max := public.moderation_setting_int('moderation_rate_max', 5, 1, 1000);
    select
      (select pg_catalog.count(*) from public.posts p
        where p.author_id = new.author_id and p.created_at > v_now - pg_catalog.make_interval(mins => v_window))
      + (select pg_catalog.count(*) from public.comments c
        where c.author_id = new.author_id and c.created_at > v_now - pg_catalog.make_interval(mins => v_window))
      + (select pg_catalog.count(*) from public.love_wall_posts l
        where l.author_id = new.author_id and l.created_at > v_now - pg_catalog.make_interval(mins => v_window))
      + (select pg_catalog.count(*) from public.song_posts s
        where s.author_id = new.author_id and s.created_at > v_now - pg_catalog.make_interval(mins => v_window))
    into v_count;
    v_rate_limited := v_count >= v_max;
  end if;

  if v_hide_word is null and not v_rate_limited then
    return new;
  end if;

  if tg_table_name in ('posts', 'comments') then
    new.moderation_status := 'hidden';
    new.hidden_reason := case when v_hide_word is not null
      then '敏感词命中：' || v_hide_word else '连发限流' end;
    new.hidden_at := v_now;
    new.hidden_by := null;
  else
    new.status := 'hidden';
  end if;

  insert into public.moderation_hits (source_kind, source_id, author_id, matched_word, action, prev_status)
  values (
    v_kind, v_source_id, new.author_id, v_hide_word,
    case when v_hide_word is not null then 'hidden' else 'rate_limited' end,
    v_prev_status);

  return new;
end;
$$;

drop trigger if exists moderation_insert_guard on public.posts;
create trigger moderation_insert_guard before insert on public.posts
  for each row execute function public.moderation_before_insert();

drop trigger if exists moderation_insert_guard on public.comments;
create trigger moderation_insert_guard before insert on public.comments
  for each row execute function public.moderation_before_insert();

drop trigger if exists moderation_insert_guard on public.love_wall_posts;
create trigger moderation_insert_guard before insert on public.love_wall_posts
  for each row execute function public.moderation_before_insert();

drop trigger if exists moderation_insert_guard on public.song_posts;
create trigger moderation_insert_guard before insert on public.song_posts
  for each row execute function public.moderation_before_insert();

-- 8) love/song INSERT 策略 status 白名单新增 'hidden'（其余条件与迁移前一致）。
drop policy if exists love_wall_insert on public.love_wall_posts;
create policy love_wall_insert on public.love_wall_posts for insert with check (
  author_id = (select auth.uid())
  and status = any (array['pending', 'published', 'hidden'])
  and recipient_notified_at is null
  and site_feature_enabled('love_wall')
);

drop policy if exists song_posts_insert on public.song_posts;
create policy song_posts_insert on public.song_posts for insert with check (
  author_id = (select auth.uid())
  and status = any (array['pending', 'published', 'hidden'])
  and exists (
    select 1 from public.song_audio_uploads u
    where u.path = song_posts.audio_path
      and u.profile_id = (select auth.uid())
      and u.created_at > pg_catalog.now() - interval '15 minutes'
  )
  and site_feature_enabled('songs')
);

-- 9) 发布前预检 RPC：命中 block 级词时在独立事务写入命中记录并回命中词，
--    前端据此提示并中止插入；hide 级与限流不在此暴露，仍由触发器静默处理。
create or replace function public.moderation_precheck(p_text text, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_word text;
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_kind not in ('post', 'comment', 'love', 'song') then
    raise exception 'invalid kind' using errcode = '22023';
  end if;
  if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
    return pg_catalog.jsonb_build_object('blocked', false);
  end if;
  if not public.moderation_setting_bool('moderation_enabled', true) then
    return pg_catalog.jsonb_build_object('blocked', false);
  end if;

  select c.word into v_word
  from public.moderation_check_text(coalesce(p_text, '')) c
  where c.level = 'block'
  limit 1;

  if v_word is null then
    return pg_catalog.jsonb_build_object('blocked', false);
  end if;

  insert into public.moderation_hits (source_kind, source_id, author_id, matched_word, action)
  values (p_kind, null, auth.uid(), v_word, 'blocked');

  return pg_catalog.jsonb_build_object('blocked', true, 'word', v_word);
end;
$$;

revoke execute on function public.moderation_precheck(text, text) from public;
grant execute on function public.moderation_precheck(text, text) to authenticated, service_role;

-- 10) 扩展统一审核 RPC：新增 post/comment/love/song 分支（既有四分支原样保留）。
--     restore 时把该来源未解决的命中记录置为已解决。
create or replace function public.admin_moderate_content(
  p_kind text,
  p_id text,
  p_action text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_id bigint;
  v_uuid uuid;
  v_prev jsonb;
  v_new jsonb;
  v_prev_status text;
  v_now timestamptz := pg_catalog.now();
  v_reason text := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_role := public.my_role();
  if v_role is null or v_role not in ('admin', 'super_admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_action not in ('hide', 'restore', 'delete', 'undelete') then
    raise exception 'invalid action' using errcode = '22023';
  end if;
  if p_kind in ('album_photo', 'timeline', 'wish', 'capsule', 'post', 'comment') then
    begin
      v_id := p_id::bigint;
    exception when others then
      raise exception 'invalid id' using errcode = '22023';
    end;
  elsif p_kind in ('love', 'song') then
    begin
      v_uuid := p_id::uuid;
    exception when others then
      raise exception 'invalid id' using errcode = '22023';
    end;
  end if;

  if p_kind = 'album_photo' then
    select pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.album_photos where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.album_photos set
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_reason = case when p_action = 'hide' then v_reason when p_action = 'restore' then null else hidden_reason end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'timeline' then
    select pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.timelines where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.timelines set
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_reason = case when p_action = 'hide' then v_reason when p_action = 'restore' then null else hidden_reason end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'wish' then
    select pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.wishes where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.wishes set
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_reason = case when p_action = 'hide' then v_reason when p_action = 'restore' then null else hidden_reason end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'capsule' then
    select pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.time_capsules where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    -- 胶囊删除同时置隐藏：作者有回收站自助恢复通道，若只写 deleted_at，
    -- 作者可自行撤销管理员的删除。撤销删除后仍为隐藏状态，管理员再点「恢复」才完全可见。
    update public.time_capsules set
      hidden_at = case
        when p_action = 'hide' then v_now
        when p_action = 'restore' then null
        when p_action = 'delete' then coalesce(hidden_at, v_now)
        else hidden_at end,
      hidden_reason = case
        when p_action = 'hide' then v_reason
        when p_action = 'restore' then null
        when p_action = 'delete' then coalesce(hidden_reason, v_reason, '管理员删除')
        else hidden_reason end,
      hidden_by = case
        when p_action = 'hide' then auth.uid()
        when p_action = 'restore' then null
        when p_action = 'delete' then coalesce(hidden_by, auth.uid())
        else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'hidden_at', hidden_at, 'hidden_reason', hidden_reason,
      'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'post' then
    select pg_catalog.jsonb_build_object(
      'moderation_status', moderation_status, 'hidden_reason', hidden_reason,
      'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.posts where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.posts set
      moderation_status = case when p_action = 'hide' then 'hidden' when p_action = 'restore' then 'visible' else moderation_status end,
      hidden_reason = case when p_action = 'hide' then coalesce(v_reason, '管理员隐藏') when p_action = 'restore' then null else hidden_reason end,
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'moderation_status', moderation_status, 'hidden_reason', hidden_reason,
      'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'comment' then
    select pg_catalog.jsonb_build_object(
      'moderation_status', moderation_status, 'hidden_reason', hidden_reason,
      'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_prev from public.comments where id = v_id;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    update public.comments set
      moderation_status = case when p_action = 'hide' then 'hidden' when p_action = 'restore' then 'visible' else moderation_status end,
      hidden_reason = case when p_action = 'hide' then coalesce(v_reason, '管理员隐藏') when p_action = 'restore' then null else hidden_reason end,
      hidden_at = case when p_action = 'hide' then v_now when p_action = 'restore' then null else hidden_at end,
      hidden_by = case when p_action = 'hide' then auth.uid() when p_action = 'restore' then null else hidden_by end,
      deleted_at = case when p_action = 'delete' then v_now when p_action = 'undelete' then null else deleted_at end
    where id = v_id
    returning pg_catalog.jsonb_build_object(
      'moderation_status', moderation_status, 'hidden_reason', hidden_reason,
      'hidden_at', hidden_at, 'hidden_by', hidden_by, 'deleted_at', deleted_at)
    into v_new;

  elsif p_kind = 'love' then
    select pg_catalog.jsonb_build_object('status', status)
    into v_prev from public.love_wall_posts where id = v_uuid;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    -- love 无 deleted_at 列：delete 映射 status='rejected'（UI 文案「删除（驳回）」）；
    -- restore/undelete 按命中记录 prev_status → 审计 prev → 'published' 顺序恢复。
    if p_action = 'restore' then
      select h.prev_status into v_prev_status
      from public.moderation_hits h
      where h.source_kind = 'love' and h.source_id = p_id and h.resolved_at is null
        and h.prev_status in ('published', 'pending')
      order by h.created_at desc limit 1;
      if v_prev_status is null then
        select a.detail -> 'prev' ->> 'status' into v_prev_status
        from public.admin_audit_logs a
        where a.action = 'moderate_content'
          and a.detail ->> 'kind' = 'love' and a.detail ->> 'id' = p_id
          and a.detail ->> 'action' = 'hide'
        order by a.created_at desc limit 1;
      end if;
      if v_prev_status not in ('published', 'pending') then
        v_prev_status := 'published';
      end if;
    elsif p_action = 'undelete' then
      select a.detail -> 'prev' ->> 'status' into v_prev_status
      from public.admin_audit_logs a
      where a.action = 'moderate_content'
        and a.detail ->> 'kind' = 'love' and a.detail ->> 'id' = p_id
        and a.detail ->> 'action' = 'delete'
      order by a.created_at desc limit 1;
      if v_prev_status not in ('published', 'pending', 'hidden') then
        v_prev_status := 'published';
      end if;
    end if;
    update public.love_wall_posts set
      status = case
        when p_action = 'hide' then 'hidden'
        when p_action = 'restore' then v_prev_status
        when p_action = 'delete' then 'rejected'
        when p_action = 'undelete' then v_prev_status
        else status end,
      updated_at = v_now
    where id = v_uuid
    returning pg_catalog.jsonb_build_object('status', status)
    into v_new;

  elsif p_kind = 'song' then
    select pg_catalog.jsonb_build_object('status', status)
    into v_prev from public.song_posts where id = v_uuid;
    if not found then raise exception 'not found' using errcode = 'P0002'; end if;
    -- song 无 deleted_at 列：delete 映射 status='rejected'（UI 文案「删除（驳回）」）；
    -- restore/undelete 按命中记录 prev_status → 审计 prev → 'published' 顺序恢复。
    if p_action = 'restore' then
      select h.prev_status into v_prev_status
      from public.moderation_hits h
      where h.source_kind = 'song' and h.source_id = p_id and h.resolved_at is null
        and h.prev_status in ('published', 'pending')
      order by h.created_at desc limit 1;
      if v_prev_status is null then
        select a.detail -> 'prev' ->> 'status' into v_prev_status
        from public.admin_audit_logs a
        where a.action = 'moderate_content'
          and a.detail ->> 'kind' = 'song' and a.detail ->> 'id' = p_id
          and a.detail ->> 'action' = 'hide'
        order by a.created_at desc limit 1;
      end if;
      if v_prev_status not in ('published', 'pending') then
        v_prev_status := 'published';
      end if;
    elsif p_action = 'undelete' then
      select a.detail -> 'prev' ->> 'status' into v_prev_status
      from public.admin_audit_logs a
      where a.action = 'moderate_content'
        and a.detail ->> 'kind' = 'song' and a.detail ->> 'id' = p_id
        and a.detail ->> 'action' = 'delete'
      order by a.created_at desc limit 1;
      if v_prev_status not in ('published', 'pending', 'hidden') then
        v_prev_status := 'published';
      end if;
    end if;
    update public.song_posts set
      status = case
        when p_action = 'hide' then 'hidden'
        when p_action = 'restore' then v_prev_status
        when p_action = 'delete' then 'rejected'
        when p_action = 'undelete' then v_prev_status
        else status end,
      updated_at = v_now
    where id = v_uuid
    returning pg_catalog.jsonb_build_object('status', status)
    into v_new;

  else
    raise exception 'invalid kind' using errcode = '22023';
  end if;

  if p_action = 'restore' and p_kind in ('post', 'comment', 'love', 'song') then
    update public.moderation_hits
    set resolved_at = v_now, resolved_by = auth.uid()
    where source_kind = p_kind and source_id = p_id and resolved_at is null;
  end if;

  perform public.log_admin_action('moderate_content',
    pg_catalog.jsonb_build_object(
      'kind', p_kind, 'id', p_id, 'action', p_action,
      'reason', v_reason, 'prev', v_prev, 'new', v_new)::text);

  return pg_catalog.jsonb_build_object(
    'kind', p_kind, 'id', p_id, 'action', p_action, 'state', v_new);
end;
$$;

revoke execute on function public.admin_moderate_content(text, text, text, text) from public;
grant execute on function public.admin_moderate_content(text, text, text, text) to authenticated, service_role;

-- 11) 种子配置与种子词（管理员可在安全防护中心增删改等级与开关）。
insert into public.site_settings (key, value) values
  ('moderation_enabled', 'true'),
  ('moderation_rate_enabled', 'true'),
  ('moderation_rate_window_minutes', '10'),
  ('moderation_rate_max', '5')
on conflict (key) do nothing;

insert into public.sensitive_words (word, level, enabled) values
  ('加微信', 'hide', true),
  ('刷单', 'hide', true),
  ('兼职日结', 'hide', true),
  ('日赚千元', 'hide', true),
  ('免费领取', 'hide', true)
on conflict do nothing;

commit;
