-- 工单 #55 第 7 批（附件/图片管理，464~472）：Storage 文件管理后端
--
-- 概念来源：FileBrowser Quantum（gtsteffaniak/filebrowser，Apache-2.0）——
--   只借“按桶浏览文件 / 查引用 / 找重复 / 删孤儿”的界面思路，后端全部是
--   本站自有的 Postgres / Supabase 实现，未抄上游代码。
--
-- 实查依据（2026-12-20 直接查生产库 storage.buckets / storage.objects /
--   information_schema，不许凭空猜）：
--   * 桶 8 个：avatars、chat-media、db-backups、media、site-assets、
--     song-audio、videos（0 个对象）、x-media；对象合计 274 个、约 281MB。
--     p_bucket 只接受这 8 个名字，其他一律 22023。
--   * 引用列（public schema，全部 text 列，实查存在）：
--     profiles.avatar_path、profiles.intro_video_path、
--     album_photos.photo_url、albums.cover_url、posts.image_url、
--     timelines.media_url、conversations.group_avatar_path、
--     conversation_members.chat_background、admin_broadcasts.image_url、
--     app_announcements.image_url、love_wall_media.path、
--     song_audio_uploads.path、song_posts.audio_path；
--     另 messages.body、board_messages.content 用子串匹配嵌在文本里的路径/URL。
--     messages 表没有媒体列（只有 body 文本）。
--   * conversation_members 没有 id 列（主键 conversation_id + profile_id），
--     song_audio_uploads 也没有 id 列（只有 path / profile_id / created_at），
--     这两张表的 row_id 用复合键拼成字符串返回，并在函数注释里写明。
--   * storage.objects 列：id uuid、bucket_id text、name text（桶内相对路径）、
--     owner uuid、created_at timestamptz、metadata jsonb（含 size / mimetype /
--     eTag）。metadata->>'eTag' 的值自带一对双引号，如 "\"f35586...\""，
--     分组前必须先 btrim 掉引号。
--   * 去重原理：同桶同 eTag 即同一份内容（eTag 是 S3 的 MD5）。实测 media 桶
--     5 个不同时间戳文件名、同一 eTag、同一大小 57927 字节，就是真重复。
--     eTag 为空的按 (bucket_id, 大小, 后缀) 归为“疑似重复”并标明 kind。
--     _128/_480 派生小图（PR #1048 规则）：实查库里有 1 个 _480 文件
--     （media 桶 1797126816796_480.jpg）；成组时剥掉后缀后的基础名算进同一组。
--   * 上传人：storage.objects.owner 常为空（avatars、x-media 全空），为空时
--     取路径首段是 UUID 的那段当上传人，否则为空。
--   * 本批之前 storage / file / orphan / duplicate 相关函数 0 个，全部新建。
--
-- 诚实说明（删行 ≠ 删 S3 实体）：
--   delete_storage_files 只删 storage.objects 的元数据行；行删后文件经
--   Storage API 不可访问，但 S3 里的实体字节仍在，需另调 Storage API 的
--   remove 才算删干净。本函数与汇报里都不谎称“删干净了”。
--   备份说明：清单备份到 ~/workspace/backups/ 是代理执行真实删除时的动作，
--   函数内做不到写本地文件；函数把完整删除清单写进审计行（detail 含全部
--   paths），前端删除流程须在确认弹窗前提供“下载备份清单 JSON”。
--
-- 467 孤儿文件列表：不另建 RPC——本迁移提供 list_orphan_files 做服务端一次
--   算出（SQL 内做 NOT EXISTS 引用检查）。取舍：464 分页拉清单 + 逐个调 465
--   是 N+1 次调用（274 个对象最坏 274 次往返），手机端太慢；服务端一次算出
--   只需一次往返，所以加了这个 RPC；前端交接：直接调 list_orphan_files，
--   不要自己拼 464+465 循环。
--
-- 权限口径（与第 6 批一致）：全部 RPC 均为 SECURITY DEFINER +
--   set search_path to ''；revoke public/anon 后 grant execute 给
--   authenticated；函数内用 public.my_role() 校验只许 super_admin——
--   未完成二级 PIN 的管理员会话 my_role() 返回 member，同样拦住（42501）。
--   内部工具函数 internal_storage_* 不对外授权，只供本批 RPC 内部调用。
--
-- 审计：468 与 469 都走现有 public.log_admin_action_id（第 6 批同款复用，
--   不另建表）；前端“删除记录可在日志页签查看”指 admin_audit_logs 里能查到
--   action='delete_storage_files' / 'reassign_file_reference' 的行。
--
-- 回滚：drop 本批 6 个 RPC + 5 个内部函数；admin_audit_logs 历史行不受影响。
--   不改任何现有行数据；不放宽任何现有 RLS；delete/reassign 只在超管显式
--   调用时才写数据。

begin;

-- ---------------------------------------------------------------------------
-- 内部工具 1：校验桶名在实查的 8 个桶内，否则 22023。
-- ---------------------------------------------------------------------------
create or replace function public.internal_storage_assert_bucket(p_bucket text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if p_bucket is null
     or p_bucket not in ('avatars', 'chat-media', 'db-backups', 'media',
                         'site-assets', 'song-audio', 'videos', 'x-media') then
    raise exception 'unknown storage bucket' using errcode = '22023';
  end if;
end;
$function$;

revoke all on function public.internal_storage_assert_bucket(text) from public, anon;

-- ---------------------------------------------------------------------------
-- 内部工具 2：归一化引用值 -> 桶内相对路径；不是该桶的 Storage 引用返回 null。
--   接受的格式（实查混用，见文件头）：
--   * 桶内相对路径：`uuid/1796962212600.jpg` -> 原样；
--   * 完整 API 地址：`https://api.qianzhi.pw/storage/v1/object/public/x-media/2129..._v.mp4`
--     -> 取 `/object/public/<桶>/` 之后的部分，并去掉 ?query / #fragment；
--     同理 /object/authenticated/、/object/sign/、/object/ 直连形式；
--   * 带 `<桶>/` 前缀的相对路径 -> 剥掉前缀；
--   * 站外 URL（如 https://qianzhi.pw/x-avatar.png）-> null，不算引用；
--   * 空值 / 空白 -> null。
-- ---------------------------------------------------------------------------
create or replace function public.internal_storage_normalize_path(p_value text, p_bucket text)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v text := pg_catalog.btrim(coalesce(p_value, ''));
  v_marker text;
  v_pos integer;
begin
  if v = '' then
    return null;
  end if;

  foreach v_marker in array array[
    '/storage/v1/object/public/' || p_bucket || '/',
    '/storage/v1/object/authenticated/' || p_bucket || '/',
    '/storage/v1/object/sign/' || p_bucket || '/',
    '/storage/v1/object/' || p_bucket || '/'
  ] loop
    v_pos := pg_catalog.strpos(v, v_marker);
    if v_pos > 0 then
      v := pg_catalog.substr(v, v_pos + pg_catalog.length(v_marker));
      v := pg_catalog.split_part(v, '?', 1);
      v := pg_catalog.split_part(v, '#', 1);
      return nullif(pg_catalog.btrim(v), '');
    end if;
  end loop;

  -- 绝对 URL 但没命中上面任一 Storage 标记：站外地址，不是 Storage 对象。
  if v like 'http://%' or v like 'https://%' then
    return null;
  end if;

  v := pg_catalog.split_part(v, '?', 1);
  v := pg_catalog.split_part(v, '#', 1);
  v := pg_catalog.ltrim(v, '/');
  if pg_catalog.starts_with(v, p_bucket || '/') then
    v := pg_catalog.substr(v, pg_catalog.length(p_bucket) + 2);
  end if;
  return nullif(pg_catalog.btrim(v), '');
end;
$function$;

revoke all on function public.internal_storage_normalize_path(text, text) from public, anon;

-- ---------------------------------------------------------------------------
-- 内部工具 3：剥掉 _128 / _480 派生后缀，得到基础文件名（PR #1048 规则）。
--   `uuid/1797126816796_480.jpg` -> `uuid/1797126816796.jpg`；无后缀原样返回。
-- ---------------------------------------------------------------------------
create or replace function public.internal_storage_base_name(p_path text)
returns text
language sql
stable
security definer
set search_path to ''
as $$
  select case
    when p_path ~ '_(128|480)(\.[^./]+)$'
      then pg_catalog.regexp_replace(p_path, '_(128|480)(\.[^./]+)$', '\2')
    else p_path
  end;
$$;

revoke all on function public.internal_storage_base_name(text) from public, anon;

-- ---------------------------------------------------------------------------
-- 内部工具 4：该文件是否被引用。13 个精确引用列归一化后比对；
--   messages.body / board_messages.content 用 position() 子串匹配
--   （不用 LIKE，避免路径里的 % / _ 被当成通配符）。
-- ---------------------------------------------------------------------------
create or replace function public.internal_storage_is_referenced(p_bucket text, p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  return exists (select 1 from public.profiles p
                  where public.internal_storage_normalize_path(p.avatar_path, p_bucket) = p_path)
      or exists (select 1 from public.profiles p
                  where public.internal_storage_normalize_path(p.intro_video_path, p_bucket) = p_path)
      or exists (select 1 from public.album_photos a
                  where public.internal_storage_normalize_path(a.photo_url, p_bucket) = p_path)
      or exists (select 1 from public.albums a
                  where public.internal_storage_normalize_path(a.cover_url, p_bucket) = p_path)
      or exists (select 1 from public.posts p
                  where public.internal_storage_normalize_path(p.image_url, p_bucket) = p_path)
      or exists (select 1 from public.timelines t
                  where public.internal_storage_normalize_path(t.media_url, p_bucket) = p_path)
      or exists (select 1 from public.conversations c
                  where public.internal_storage_normalize_path(c.group_avatar_path, p_bucket) = p_path)
      or exists (select 1 from public.conversation_members m
                  where public.internal_storage_normalize_path(m.chat_background, p_bucket) = p_path)
      or exists (select 1 from public.admin_broadcasts b
                  where public.internal_storage_normalize_path(b.image_url, p_bucket) = p_path)
      or exists (select 1 from public.app_announcements a
                  where public.internal_storage_normalize_path(a.image_url, p_bucket) = p_path)
      or exists (select 1 from public.love_wall_media m
                  where public.internal_storage_normalize_path(m.path, p_bucket) = p_path)
      or exists (select 1 from public.song_audio_uploads u
                  where public.internal_storage_normalize_path(u.path, p_bucket) = p_path)
      or exists (select 1 from public.song_posts s
                  where public.internal_storage_normalize_path(s.audio_path, p_bucket) = p_path)
      or exists (select 1 from public.messages m
                  where pg_catalog.strpos(m.body, p_path) > 0
                     or pg_catalog.strpos(m.body, '/' || p_bucket || '/' || p_path) > 0)
      or exists (select 1 from public.board_messages b
                  where pg_catalog.strpos(b.content, p_path) > 0
                     or pg_catalog.strpos(b.content, '/' || p_bucket || '/' || p_path) > 0);
end;
$function$;

revoke all on function public.internal_storage_is_referenced(text, text) from public, anon;

-- ---------------------------------------------------------------------------
-- 内部工具 5：找出引用该文件的所有行，返回 {table, column, row_id, value}。
--   row_id 一律转 text；conversation_members 用 `conversation_id:profile_id`，
--   song_audio_uploads 用 `profile_id:path`（这两张表没有 id 列，实查确认）。
-- ---------------------------------------------------------------------------
create or replace function public.internal_storage_find_references(p_bucket text, p_path text)
returns setof jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select pg_catalog.jsonb_build_object('table', 'profiles', 'column', 'avatar_path', 'row_id', p.id::text, 'value', p.avatar_path)
    from public.profiles p where public.internal_storage_normalize_path(p.avatar_path, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'profiles', 'column', 'intro_video_path', 'row_id', p.id::text, 'value', p.intro_video_path)
    from public.profiles p where public.internal_storage_normalize_path(p.intro_video_path, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'album_photos', 'column', 'photo_url', 'row_id', a.id::text, 'value', a.photo_url)
    from public.album_photos a where public.internal_storage_normalize_path(a.photo_url, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'albums', 'column', 'cover_url', 'row_id', a.id::text, 'value', a.cover_url)
    from public.albums a where public.internal_storage_normalize_path(a.cover_url, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'posts', 'column', 'image_url', 'row_id', p.id::text, 'value', p.image_url)
    from public.posts p where public.internal_storage_normalize_path(p.image_url, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'timelines', 'column', 'media_url', 'row_id', t.id::text, 'value', t.media_url)
    from public.timelines t where public.internal_storage_normalize_path(t.media_url, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'conversations', 'column', 'group_avatar_path', 'row_id', c.id::text, 'value', c.group_avatar_path)
    from public.conversations c where public.internal_storage_normalize_path(c.group_avatar_path, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'conversation_members', 'column', 'chat_background', 'row_id', m.conversation_id::text || ':' || m.profile_id::text, 'value', m.chat_background)
    from public.conversation_members m where public.internal_storage_normalize_path(m.chat_background, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'admin_broadcasts', 'column', 'image_url', 'row_id', b.id::text, 'value', b.image_url)
    from public.admin_broadcasts b where public.internal_storage_normalize_path(b.image_url, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'app_announcements', 'column', 'image_url', 'row_id', a.id::text, 'value', a.image_url)
    from public.app_announcements a where public.internal_storage_normalize_path(a.image_url, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'love_wall_media', 'column', 'path', 'row_id', m.id::text, 'value', m.path)
    from public.love_wall_media m where public.internal_storage_normalize_path(m.path, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'song_audio_uploads', 'column', 'path', 'row_id', coalesce(u.profile_id::text, '') || ':' || u.path, 'value', u.path)
    from public.song_audio_uploads u where public.internal_storage_normalize_path(u.path, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'song_posts', 'column', 'audio_path', 'row_id', s.id::text, 'value', s.audio_path)
    from public.song_posts s where public.internal_storage_normalize_path(s.audio_path, p_bucket) = p_path
  union all
  select pg_catalog.jsonb_build_object('table', 'messages', 'column', 'body', 'row_id', m.id::text, 'value', m.body)
    from public.messages m
   where pg_catalog.strpos(m.body, p_path) > 0
      or pg_catalog.strpos(m.body, '/' || p_bucket || '/' || p_path) > 0
  union all
  select pg_catalog.jsonb_build_object('table', 'board_messages', 'column', 'content', 'row_id', b.id::text, 'value', b.content)
    from public.board_messages b
   where pg_catalog.strpos(b.content, p_path) > 0
      or pg_catalog.strpos(b.content, '/' || p_bucket || '/' || p_path) > 0;
$$;

revoke all on function public.internal_storage_find_references(text, text) from public, anon;

-- ---------------------------------------------------------------------------
-- 464 list_storage_files：按桶返回文件清单。
--   返回 {"total","rows","limit","offset"}；每行含 bucket、path、name（文件
--   名）、size（metadata->>'size'，非数字/缺失为 null）、mimetype、owner
--   （storage.objects.owner 原值）、uploader（owner 为空时取路径首段是 UUID
--   的那段，否则 null）、created_at。
--   错误：42501 非超管；22023 桶名不在 8 个实查桶内。p_limit 夹在 1~200。
-- ---------------------------------------------------------------------------
create or replace function public.list_storage_files(p_bucket text, p_prefix text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint;
  v_rows jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  perform public.internal_storage_assert_bucket(p_bucket);

  select pg_catalog.count(*) into v_total
    from storage.objects o
   where o.bucket_id = p_bucket
     and (p_prefix is null or pg_catalog.starts_with(o.name, p_prefix));

  select coalesce(pg_catalog.jsonb_agg(r.row), '[]'::jsonb) into v_rows
    from (
      select pg_catalog.jsonb_build_object(
        'bucket', o.bucket_id,
        'path', o.name,
        'name', pg_catalog.regexp_replace(o.name, '^.*/', ''),
        'size', case when (o.metadata ->> 'size') ~ '^[0-9]+$'
                     then (o.metadata ->> 'size')::bigint end,
        'mimetype', o.metadata ->> 'mimetype',
        'owner', o.owner::text,
        'uploader', case
          when o.owner is not null then o.owner::text
          when pg_catalog.split_part(o.name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then pg_catalog.split_part(o.name, '/', 1)
          else null end,
        'created_at', o.created_at
      ) as row
      from storage.objects o
     where o.bucket_id = p_bucket
       and (p_prefix is null or pg_catalog.starts_with(o.name, p_prefix))
     order by o.created_at desc, o.name
     limit v_limit offset v_offset
    ) r;

  return pg_catalog.jsonb_build_object(
    'total', v_total, 'rows', v_rows, 'limit', v_limit, 'offset', v_offset);
end;
$function$;

revoke all on function public.list_storage_files(text, text, integer, integer) from public, anon;
grant execute on function public.list_storage_files(text, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 465 check_file_references：返回该文件被哪些表/行引用。
--   返回 {"bucket","path","referenced","references":[{"table","column",
--   "row_id","value"}]}；无引用时 references=[] 且 referenced=false。
--   传入完整 API 地址也可（先归一化）；站外 URL 会报 22023（不是该桶的
--   Storage 引用）。对象本身不在 storage.objects 里也不报错——仍算引用，
--   悬空引用同样要能被查到。
--   错误：42501 非超管；22023 桶名非法 / 路径为空或不是该桶的 Storage 引用。
-- ---------------------------------------------------------------------------
create or replace function public.check_file_references(p_bucket text, p_path text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_norm text;
  v_refs jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  perform public.internal_storage_assert_bucket(p_bucket);

  v_norm := public.internal_storage_normalize_path(p_path, p_bucket);
  if v_norm is null then
    raise exception 'path is empty or not a storage reference for this bucket' using errcode = '22023';
  end if;

  select coalesce(pg_catalog.jsonb_agg(r), '[]'::jsonb) into v_refs
    from public.internal_storage_find_references(p_bucket, v_norm) r;

  return pg_catalog.jsonb_build_object(
    'bucket', p_bucket,
    'path', v_norm,
    'referenced', pg_catalog.jsonb_array_length(v_refs) > 0,
    'references', v_refs);
end;
$function$;

revoke all on function public.check_file_references(text, text) from public, anon;
grant execute on function public.check_file_references(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 466 find_duplicate_files：返回重复分组。
--   返回 {"groups":[...],"group_count":n}；每组含 bucket、kind、etag、size、
--   file_count、files:[{path,size,created_at,is_derived,referenced}]。
--   kind='duplicate'：同桶同 eTag（真重复，eTag 已去引号）；kind='suspected'：
--   eTag 为空时按 (bucket, 大小, 后缀) 归组。_128/_480 派生文件按基础名并入
--   其原文件的组（基础文件不存在时派生文件按自身 eTag/大小归组）。
--   错误：42501 非超管；22023 桶名非法（p_bucket 为 null 时查全部桶）。
-- ---------------------------------------------------------------------------
create or replace function public.find_duplicate_files(p_bucket text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_groups jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_bucket is not null then
    perform public.internal_storage_assert_bucket(p_bucket);
  end if;

  with files as (
    select o.bucket_id,
           o.name,
           nullif(pg_catalog.btrim(o.metadata ->> 'eTag', '"'), '') as etag_norm,
           case when (o.metadata ->> 'size') ~ '^[0-9]+$'
                then (o.metadata ->> 'size')::bigint end as size_bytes,
           pg_catalog.lower(substring(o.name from '\.([^./]+)$')) as ext,
           (o.name ~ '_(128|480)(\.[^./]+)$') as is_derived,
           public.internal_storage_base_name(o.name) as base_name,
           o.created_at
      from storage.objects o
     where (p_bucket is null or o.bucket_id = p_bucket)
  ),
  keyed as (
    select f.*,
           case
             -- 派生文件：基础文件在同一桶里存在时，并入基础文件的组。
             when f.is_derived and b.name is not null then
               case when b.etag_norm is not null
                    then 'etag:' || f.bucket_id || ':' || b.etag_norm
                    else 'suspect:' || f.bucket_id || ':' || coalesce(b.size_bytes::text, '') || ':' || coalesce(b.ext, '')
               end
             when f.etag_norm is not null
               then 'etag:' || f.bucket_id || ':' || f.etag_norm
             else 'suspect:' || f.bucket_id || ':' || coalesce(f.size_bytes::text, '') || ':' || coalesce(f.ext, '')
           end as group_key
      from files f
      left join files b
        on f.is_derived
       and b.bucket_id = f.bucket_id
       and b.name = f.base_name
  ),
  groups as (
    select k.group_key,
           pg_catalog.min(k.bucket_id) as bucket,
           case when k.group_key like 'etag:%' then 'duplicate' else 'suspected' end as kind,
           case when k.group_key like 'etag:%'
                then pg_catalog.substr(k.group_key, pg_catalog.length(pg_catalog.min(k.bucket_id)) + 7)
                else null end as etag,
           pg_catalog.max(k.size_bytes) as size_bytes,
           pg_catalog.count(*) as file_count,
           pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'path', k.name,
               'size', k.size_bytes,
               'created_at', k.created_at,
               'is_derived', k.is_derived,
               'referenced', public.internal_storage_is_referenced(k.bucket_id, k.name)
             ) order by k.created_at
           ) as files
      from keyed k
     group by k.group_key
    having pg_catalog.count(*) > 1
  )
  select coalesce(
           pg_catalog.jsonb_agg(
             pg_catalog.jsonb_build_object(
               'bucket', g.bucket,
               'kind', g.kind,
               'etag', g.etag,
               'size', g.size_bytes,
               'file_count', g.file_count,
               'files', g.files
             ) order by g.file_count desc, g.bucket
           ), '[]'::jsonb)
    into v_groups
    from groups g;

  return pg_catalog.jsonb_build_object(
    'groups', v_groups,
    'group_count', pg_catalog.jsonb_array_length(v_groups));
end;
$function$;

revoke all on function public.find_duplicate_files(text) from public, anon;
grant execute on function public.find_duplicate_files(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 467 list_orphan_files：服务端一次算出孤儿文件（无任何表/行引用）。
--   返回 {"total","rows","limit","offset"}，行结构与 464 完全一致。
--   取舍见文件头：不用 464+465 的 N+1 组合调用，手机端一次往返拿完。
--   错误：42501 非超管；22023 桶名非法。p_limit 夹在 1~200。
-- ---------------------------------------------------------------------------
create or replace function public.list_orphan_files(p_bucket text, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint;
  v_rows jsonb;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  perform public.internal_storage_assert_bucket(p_bucket);

  select pg_catalog.count(*) into v_total
    from storage.objects o
   where o.bucket_id = p_bucket
     and not public.internal_storage_is_referenced(o.bucket_id, o.name);

  select coalesce(pg_catalog.jsonb_agg(r.row), '[]'::jsonb) into v_rows
    from (
      select pg_catalog.jsonb_build_object(
        'bucket', o.bucket_id,
        'path', o.name,
        'name', pg_catalog.regexp_replace(o.name, '^.*/', ''),
        'size', case when (o.metadata ->> 'size') ~ '^[0-9]+$'
                     then (o.metadata ->> 'size')::bigint end,
        'mimetype', o.metadata ->> 'mimetype',
        'owner', o.owner::text,
        'uploader', case
          when o.owner is not null then o.owner::text
          when pg_catalog.split_part(o.name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            then pg_catalog.split_part(o.name, '/', 1)
          else null end,
        'created_at', o.created_at
      ) as row
      from storage.objects o
     where o.bucket_id = p_bucket
       and not public.internal_storage_is_referenced(o.bucket_id, o.name)
     order by o.created_at desc, o.name
     limit v_limit offset v_offset
    ) r;

  return pg_catalog.jsonb_build_object(
    'total', v_total, 'rows', v_rows, 'limit', v_limit, 'offset', v_offset);
end;
$function$;

revoke all on function public.list_orphan_files(text, integer, integer) from public, anon;
grant execute on function public.list_orphan_files(text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 468 delete_storage_files：只删孤儿文件。逐个复核引用：被引用的拒绝并逐个
--   返回原因，不静默跳过；不存在的拒绝 not_found；不是该桶 Storage 路径的
--   拒绝 not_a_storage_path_for_bucket。
--   返回 {"deleted":[...],"rejected":[{"path","reason","referenced_by"?}],
--   "audit_id":...}；referenced_by 只在 reason='referenced' 时出现，形如
--   ["posts.image_url"]。每删一个都进同一条审计（detail 含 bucket、全部
--   requested/deleted/rejected paths，前端可凭 audit_id 到日志页签查）。
--   诚实说明：这里只删 storage.objects 行；S3 实体字节仍在，需前端随后调
--   Storage API remove 清理，不要向用户谎称已删干净。
--   错误：42501 非超管；22023 桶名非法 / paths 为空。
-- ---------------------------------------------------------------------------
create or replace function public.delete_storage_files(p_bucket text, p_paths text[])
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_path text;
  v_norm text;
  v_deleted text[] := '{}';
  v_rejected jsonb := '[]'::jsonb;
  v_refs jsonb;
  v_n integer;
  v_audit_id bigint;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  perform public.internal_storage_assert_bucket(p_bucket);
  if p_paths is null or pg_catalog.array_length(p_paths, 1) is null then
    raise exception 'paths must not be empty' using errcode = '22023';
  end if;

  foreach v_path in array p_paths loop
    v_norm := public.internal_storage_normalize_path(v_path, p_bucket);
    if v_norm is null then
      v_rejected := v_rejected || pg_catalog.jsonb_build_object(
        'path', v_path, 'reason', 'not_a_storage_path_for_bucket');
      continue;
    end if;

    if not exists (select 1 from storage.objects o
                    where o.bucket_id = p_bucket and o.name = v_norm) then
      v_rejected := v_rejected || pg_catalog.jsonb_build_object(
        'path', v_norm, 'reason', 'not_found');
      continue;
    end if;

    select coalesce(pg_catalog.jsonb_agg(r), '[]'::jsonb) into v_refs
      from public.internal_storage_find_references(p_bucket, v_norm) r;
    if pg_catalog.jsonb_array_length(v_refs) > 0 then
      v_rejected := v_rejected || pg_catalog.jsonb_build_object(
        'path', v_norm,
        'reason', 'referenced',
        'referenced_by', (
          select coalesce(pg_catalog.jsonb_agg(distinct (x ->> 'table') || '.' || (x ->> 'column')), '[]'::jsonb)
            from pg_catalog.jsonb_array_elements(v_refs) x
        ));
      continue;
    end if;

    delete from storage.objects o where o.bucket_id = p_bucket and o.name = v_norm;
    get diagnostics v_n = row_count;
    if v_n = 0 then
      v_rejected := v_rejected || pg_catalog.jsonb_build_object(
        'path', v_norm, 'reason', 'not_found');
    else
      v_deleted := v_deleted || v_norm;
    end if;
  end loop;

  v_audit_id := public.log_admin_action_id('delete_storage_files',
    pg_catalog.jsonb_build_object(
      'bucket', p_bucket,
      'requested', p_paths,
      'deleted', v_deleted,
      'rejected', v_rejected,
      'note', 'storage.objects rows deleted only; S3 object bytes remain until Storage API remove'
    )::text);

  return pg_catalog.jsonb_build_object(
    'deleted', pg_catalog.to_jsonb(v_deleted),
    'rejected', v_rejected,
    'audit_id', v_audit_id);
end;
$function$;

revoke all on function public.delete_storage_files(text, text[]) from public, anon;
grant execute on function public.delete_storage_files(text, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 469 reassign_file_reference：把全部已知引用列里等于旧路径（归一化后相等）
--   的引用值改成新路径（存为桶内相对路径的规范形式），配合 468 实现
--   “保留一份、其余改引用或删除”。
--   返回 {"updated":[{"table","column","row_id"}],"audit_id":...}。
--   messages.body / board_messages.content 里嵌的路径/URL 用子串替换。
--   新路径必须已在该桶存在（否则引用会悬空）；旧路径不必是现存对象
--   （悬空引用同样可以被修好）。
--   错误：42501 非超管；22023 桶名非法 / 旧/新路径为空或不是该桶引用 /
--   新旧相同 / 新路径在桶里不存在。
-- ---------------------------------------------------------------------------
create or replace function public.reassign_file_reference(p_bucket text, p_old_path text, p_new_path text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_old text;
  v_new text;
  v_updated jsonb := '[]'::jsonb;
  v_one jsonb;
  v_audit_id bigint;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  perform public.internal_storage_assert_bucket(p_bucket);

  v_old := public.internal_storage_normalize_path(p_old_path, p_bucket);
  v_new := public.internal_storage_normalize_path(p_new_path, p_bucket);
  if v_old is null or v_new is null then
    raise exception 'old and new paths must be storage references for this bucket' using errcode = '22023';
  end if;
  if v_old = v_new then
    raise exception 'old and new paths are the same' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o
                  where o.bucket_id = p_bucket and o.name = v_new) then
    raise exception 'new path does not exist in bucket' using errcode = '22023';
  end if;

  -- profiles.avatar_path
  with u as (
    update public.profiles p set avatar_path = v_new
     where public.internal_storage_normalize_path(p.avatar_path, p_bucket) = v_old
     returning p.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'profiles', 'column', 'avatar_path', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- profiles.intro_video_path
  with u as (
    update public.profiles p set intro_video_path = v_new
     where public.internal_storage_normalize_path(p.intro_video_path, p_bucket) = v_old
     returning p.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'profiles', 'column', 'intro_video_path', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- album_photos.photo_url
  with u as (
    update public.album_photos a set photo_url = v_new
     where public.internal_storage_normalize_path(a.photo_url, p_bucket) = v_old
     returning a.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'album_photos', 'column', 'photo_url', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- albums.cover_url
  with u as (
    update public.albums a set cover_url = v_new
     where public.internal_storage_normalize_path(a.cover_url, p_bucket) = v_old
     returning a.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'albums', 'column', 'cover_url', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- posts.image_url
  with u as (
    update public.posts p set image_url = v_new
     where public.internal_storage_normalize_path(p.image_url, p_bucket) = v_old
     returning p.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'posts', 'column', 'image_url', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- timelines.media_url
  with u as (
    update public.timelines t set media_url = v_new
     where public.internal_storage_normalize_path(t.media_url, p_bucket) = v_old
     returning t.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'timelines', 'column', 'media_url', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- conversations.group_avatar_path
  with u as (
    update public.conversations c set group_avatar_path = v_new
     where public.internal_storage_normalize_path(c.group_avatar_path, p_bucket) = v_old
     returning c.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'conversations', 'column', 'group_avatar_path', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- conversation_members.chat_background（无 id 列，row_id 用复合键）
  with u as (
    update public.conversation_members m set chat_background = v_new
     where public.internal_storage_normalize_path(m.chat_background, p_bucket) = v_old
     returning m.conversation_id, m.profile_id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'conversation_members', 'column', 'chat_background', 'row_id', conversation_id::text || ':' || profile_id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- admin_broadcasts.image_url
  with u as (
    update public.admin_broadcasts b set image_url = v_new
     where public.internal_storage_normalize_path(b.image_url, p_bucket) = v_old
     returning b.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'admin_broadcasts', 'column', 'image_url', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- app_announcements.image_url
  with u as (
    update public.app_announcements a set image_url = v_new
     where public.internal_storage_normalize_path(a.image_url, p_bucket) = v_old
     returning a.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'app_announcements', 'column', 'image_url', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- love_wall_media.path
  with u as (
    update public.love_wall_media m set path = v_new
     where public.internal_storage_normalize_path(m.path, p_bucket) = v_old
     returning m.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'love_wall_media', 'column', 'path', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- song_audio_uploads.path（无 id 列，row_id 用 profile_id:新 path）
  with u as (
    update public.song_audio_uploads s set path = v_new
     where public.internal_storage_normalize_path(s.path, p_bucket) = v_old
     returning s.profile_id, s.path
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'song_audio_uploads', 'column', 'path', 'row_id', coalesce(profile_id::text, '') || ':' || path))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- song_posts.audio_path
  with u as (
    update public.song_posts s set audio_path = v_new
     where public.internal_storage_normalize_path(s.audio_path, p_bucket) = v_old
     returning s.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'song_posts', 'column', 'audio_path', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- messages.body（子串替换：先换 /<桶>/<旧路径> 的 URL 形式，再换裸路径）
  with u as (
    update public.messages m
       set body = pg_catalog.replace(
                    pg_catalog.replace(m.body, '/' || p_bucket || '/' || v_old, '/' || p_bucket || '/' || v_new),
                    v_old, v_new)
     where pg_catalog.strpos(m.body, v_old) > 0
        or pg_catalog.strpos(m.body, '/' || p_bucket || '/' || v_old) > 0
     returning m.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'messages', 'column', 'body', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  -- board_messages.content（同上）
  with u as (
    update public.board_messages b
       set content = pg_catalog.replace(
                       pg_catalog.replace(b.content, '/' || p_bucket || '/' || v_old, '/' || p_bucket || '/' || v_new),
                       v_old, v_new)
     where pg_catalog.strpos(b.content, v_old) > 0
        or pg_catalog.strpos(b.content, '/' || p_bucket || '/' || v_old) > 0
     returning b.id
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('table', 'board_messages', 'column', 'content', 'row_id', id::text))
    into v_one from u;
  if v_one is not null then v_updated := v_updated || v_one; end if;

  v_audit_id := public.log_admin_action_id('reassign_file_reference',
    pg_catalog.jsonb_build_object(
      'bucket', p_bucket,
      'old_path', v_old,
      'new_path', v_new,
      'updated', v_updated
    )::text);

  return pg_catalog.jsonb_build_object('updated', v_updated, 'audit_id', v_audit_id);
end;
$function$;

revoke all on function public.reassign_file_reference(text, text, text) from public, anon;
grant execute on function public.reassign_file_reference(text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 470 get_storage_usage：每桶 {bucket, file_count, total_bytes} + 合计。
--   0 对象桶（videos）也返回一行 file_count=0。只许超管；错误 42501。
-- ---------------------------------------------------------------------------
create or replace function public.get_storage_usage()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_buckets jsonb;
  v_total_files bigint;
  v_total_bytes bigint;
begin
  if auth.uid() is null or coalesce(public.my_role(), '') <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;

  -- 先在子查询里按桶聚合（count/sum），外层再 jsonb_agg：聚合函数不能嵌套
  -- 在另一个聚合的参数里（jsonb_agg(jsonb_build_object(..., count(...)))
  -- 会报 42803 aggregate function calls cannot be nested）。
  select pg_catalog.jsonb_agg(
           pg_catalog.jsonb_build_object(
             'bucket', s.bucket,
             'file_count', s.file_count,
             'total_bytes', s.total_bytes
           ) order by s.bucket
         ),
         pg_catalog.sum(s.file_count),
         pg_catalog.sum(s.total_bytes)
    into v_buckets, v_total_files, v_total_bytes
    from (
      select b.id as bucket,
             pg_catalog.count(o.id) as file_count,
             coalesce(
               pg_catalog.sum(case when (o.metadata ->> 'size') ~ '^[0-9]+$'
                                  then (o.metadata ->> 'size')::bigint end), 0) as total_bytes
        from storage.buckets b
        left join storage.objects o on o.bucket_id = b.id
       group by b.id
    ) s;

  return pg_catalog.jsonb_build_object(
    'buckets', coalesce(v_buckets, '[]'::jsonb),
    'total_files', v_total_files,
    'total_bytes', v_total_bytes);
end;
$function$;

revoke all on function public.get_storage_usage() from public, anon;
grant execute on function public.get_storage_usage() to authenticated;

commit;
