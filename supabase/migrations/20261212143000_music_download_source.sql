-- 千栀音乐下载改造：下载记录标注来源平台（网易云/酷狗/QQ音乐/汽水/波点/本地转换）
alter table public.music_download_logs add column if not exists source text;
comment on column public.music_download_logs.source is '来源平台: netease/kugou/qq/qishui/bodian/local-convert';
