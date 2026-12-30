-- 游客端整改第 3 批 B 线：P3-19（bump_page_view / get_page_views 显式授权）。
-- 本迁移（只进仓库，不执行生产库）：
--   只补授权，不改任何函数体、不改计数逻辑。
--   20261121103000 建这两个函数时全文无 GRANT/REVOKE，授权一直靠新建函数时
--   PostgreSQL 默认的 PUBLIC EXECUTE 授权。生产只读核对 2026-12-26（proacl 实读）：
--     bump_page_view：{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
--     get_page_views：同上
--   即 anon/authenticated 现在能调，靠的是默认 PUBLIC 授权（=X），不是迁移里
--   写明的授权——授权来源无法从迁移自证，P3-19 成立。
--   本迁移先 revoke 掉 PUBLIC 默认授权，再显式 grant execute 给 anon 与
--   authenticated，使授权可审计、与 log_app_click 等同款写法一致。
--   service_role 的显式授权条目（service_role=X）不受 REVOKE FROM PUBLIC 影响，
--   仍保留；调用方只有前端 VisitCounter（get/bump 各一处），授权集合不变，
--   故对现有调用零影响。
--   计数防刷每 IP 去重本次不做：P2-18 已定论 RPC 层拿不到调用方 IP（见
--   20261226171000 迁移注释）；逐 IP 去重须在 Edge Function / 网关层另做，
--   不要在 RPC 里假装做。注意：同一批 P3-20 证实了另一条路——PostgREST 会把
--   请求头放进 request.headers GUC，维护通行码（031）已用 cf-connecting-ip
--   在生产跑通；但 bump_page_view 的计数语义（每次访问 +1、VisitCounter
--   已在浏览器侧用 localStorage 去重）与遥测桶不同，是否改用该机制做
--   每 IP 每日去重、以及访客 IP 入库的隐私口径，须另行定夺，不在本迁移里顺带改。
-- 幂等：REVOKE/GRANT 可重复执行。
-- 回滚：恢复默认 PUBLIC 授权即可（grant execute ... to public），或重建
-- 20261121103000 版函数（建函数时默认即带 PUBLIC EXECUTE）。

revoke all on function public.bump_page_view(text) from public, anon, authenticated;
grant execute on function public.bump_page_view(text) to anon, authenticated;

revoke all on function public.get_page_views(text) from public, anon, authenticated;
grant execute on function public.get_page_views(text) to anon, authenticated;
