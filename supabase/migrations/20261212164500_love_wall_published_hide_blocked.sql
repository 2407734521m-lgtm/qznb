-- 20261212164500: love_wall_published() 藏掉调用者拉黑的人的表白（子线 A 审计 A2）。
-- 表白墙公开列表不返回 author_id，前端无法自行过滤，只能在服务端过滤。
-- 动态/日常侧已在客户端用 my_blocked_members() 过滤（PostList/Home）；首页墙同理。
-- 返回列与授权均不变（CREATE OR REPLACE 不动已有授权）；无表结构变更、无数据变更。
-- 回滚：用 008 版的函数体重新 CREATE OR REPLACE（去掉下面 not exists 子句）即可。
create or replace function public.love_wall_published()
returns table (
  id uuid,
  recipient_name text,
  category text,
  content text,
  is_anonymous boolean,
  author_display_name text,
  status text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select p.id, p.recipient_name, p.category, p.content, p.is_anonymous,
    case when p.is_anonymous then null
      else coalesce(nullif(btrim(pr.display_name), ''), pr.username::text)::text end,
    p.status, p.created_at
  from public.love_wall_posts p
  left join public.profiles pr on pr.id = p.author_id
  where auth.uid() is not null
    and p.status = 'published'
    and not exists (
      select 1 from public.user_blocks b
      where b.blocker_id = auth.uid() and b.blocked_id = p.author_id
    )
  order by p.created_at desc
  limit 100;
$function$;
