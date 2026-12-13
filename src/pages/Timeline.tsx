import { errorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import { useThumbSignedUrl, uploadMedia, uploadMediaWithProgress, downscaleImage, makeThumbFile, uploadThumbBestEffort, removeOwnedMedia } from '../lib/media';
import SmoothProgress from '../components/fx/SmoothProgress';
import BlurFade from '../components/fx3/BlurFade';
import FxTimeline from '../components/fx3/FxTimeline';
import { blurFadeDelay } from '../components/fx3/fx3Helpers';
import { timelineNodeState, timelineReveal } from '../components/fx3/fx3ScrollHelpers';
import BlurImg from '../components/fx/BlurImg';
import { useDelayedLoading } from '../components/fx/Skeleton';
import LatticeLoader from '../components/fx4/LatticeLoader';
import GradualSpacing from '../components/fx4/GradualSpacing';
import BackgroundLines from '../components/fx4/BackgroundLines';
import { StickyStackProItem } from '../components/fx5/StickyStackPro';
import { confirmDialog, alertDialog } from '../lib/dialog';
import DateTimeField from '../components/DateTimeField';
import AppealButton from '../components/AppealButton';
import './Timeline.starterblog.css';

type T = { id: number; profile_id: string; happened_on: string; title: string; content: string | null; media_url: string | null; hidden_at?: string | null; hidden_reason?: string | null };


function MediaView({ path }: { path: string }) {
  const { thumbUrl, fullUrl } = useThumbSignedUrl('media', path, '480');
  const url = thumbUrl ?? fullUrl;
  if (!url) return null;
  return /\.mp4$/i.test(path)
    ? <video src={fullUrl ?? url} controls playsInline />
    : <BlurImg src={url} fallbackSrc={fullUrl ?? undefined} alt="" />;
}

export default function Timeline() {
  const { uid } = useParams(); const nav = useNavigate(); const reduce = useReducedMotion();
  const me = useAuth().session!.user.id;
  const target = uid ?? me; const mine = target === me;
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [who, setWho] = useState('');
  const [show, setShow] = useState(false);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [title, setTitle] = useState(''); const [content, setContent] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [upPct, setUpPct] = useState<number | null>(null);
  const [loadError, setLoadError] = useState('');
  const [editId, setEditId] = useState<number | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editFile, setEditFile] = useState<File | null>(null);
  const [removeEditMedia, setRemoveEditMedia] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const editFref = useRef<HTMLInputElement>(null);
  const fref = useRef<HTMLInputElement>(null);
  // fx3 批次3（154）：当前阅读节点下标，由 FxTimeline 滚动跟踪回传，只影响节点/卡片高亮样式。
  const [activeIndex, setActiveIndex] = useState(-1);
  const handleActiveChange = useCallback((index: number) => setActiveIndex(index), []);
  const reveal = timelineReveal(Boolean(reduce));

  async function load() {
    const { data, error } = await supabase.from('timelines').select('*').eq('profile_id', target).is('deleted_at', null)
      .order('happened_on', { ascending: false }).order('id', { ascending: false });
    // 查询失败不要显示“还没有记录”空态，那会误导用户以为时间线是空的（审计 FIX-3-3）。
    if (error) { setLoadError('时间线暂时无法加载：' + error.message); setLoading(false); return; }
    setLoadError('');
    setRows((data ?? []) as T[]);
    if (!mine) {
      const { data: d } = await supabase.rpc('member_detail', { uid: target });
      setWho(d?.[0] ? (d[0].display_name ?? d[0].username ?? '这位同学') : '这位同学');
    }
    setLoading(false);
  }
  useEffect(() => { load(); }, [target]);

  async function add() {
    if (!title.trim() || !date) return setErr('请填写日期和标题');
    if (content.length > 2000) return setErr('正文最多 2000 字。');
    setBusy(true); setErr('');
    try {
      let media_url: string | null = null;
      if (file) {
        const f = file.type.startsWith('image/') ? await downscaleImage(file) : file;
        if (f.size > 10 * 1024 * 1024) throw new Error('文件不能超过 10MB');
        media_url = await uploadMediaWithProgress('media', f, undefined, pct => setUpPct(pct));
        // 列表小图尽力上传：失败不阻塞，列表回落原图。
        await uploadThumbBestEffort('media', media_url, await makeThumbFile(f, 480), '480');
      }
      const { error } = await supabase.from('timelines')
        .insert({ profile_id: me, happened_on: date, title: title.trim(), content: content.trim() || null, media_url });
      if (error) throw error;
      setTitle(''); setContent(''); setFile(null); setShow(false); load();
    } catch (e) { setErr('保存失败：' + errorMessage(e, '网络错误')); }
    finally { setBusy(false); setUpPct(null); }
  }

  function beginEdit(row: T) {
    setEditId(row.id);
    setEditDate(row.happened_on);
    setEditTitle(row.title);
    setEditContent(row.content ?? '');
    setEditFile(null);
    setRemoveEditMedia(false);
    setErr('');
  }

  async function saveEdit(row: T) {
    const title = editTitle.trim();
    if (!editDate || !title) { setErr('请填写日期和标题。'); return; }
    if (title.length > 80 || editContent.length > 2000) { setErr('标题最多 80 字，正文最多 2000 字。'); return; }
    setEditBusy(true); setErr('');
    let uploadedPath: string | null = null;
    let mediaUrl = removeEditMedia ? null : row.media_url;
    try {
      if (editFile) {
        const file = editFile.type.startsWith('image/') ? await downscaleImage(editFile) : editFile;
        if (file.size > 10 * 1024 * 1024) throw new Error('文件不能超过 10MB。');
        uploadedPath = await uploadMedia('media', file);
        // 列表小图尽力上传：失败不阻塞，列表回落原图。
        await uploadThumbBestEffort('media', uploadedPath, await makeThumbFile(file, 480), '480');
        mediaUrl = uploadedPath;
      }
      const { data, error } = await supabase.from('timelines').update({
        happened_on: editDate,
        title,
        content: editContent.trim() || null,
        media_url: mediaUrl,
      }).eq('id', row.id).eq('profile_id', me).select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('记录不存在或当前账号没有编辑权限。');
      setEditId(null); setEditFile(null); setRemoveEditMedia(false);
      await load();
      if (row.media_url && row.media_url !== mediaUrl) {
        const cleanupError = await removeOwnedMedia(row.media_url, me);
        if (cleanupError) alertDialog('记录已保存，但旧文件清理失败：' + cleanupError);
      }
    } catch (error) {
      if (uploadedPath) await removeOwnedMedia(uploadedPath, me);
      setErr('保存修改失败：' + (error instanceof Error ? error.message : '请稍后重试。'));
    } finally { setEditBusy(false); }
  }

  async function del(row: T) {
    if (!(await confirmDialog('删除这条时间线？关联的照片或视频也会一并清理。', { danger: true, confirmText: '确认删除' }))) return;
    const { data, error } = await supabase.from('timelines').delete()
      .eq('id', row.id).eq('profile_id', me).select('id').maybeSingle();
    if (error) { alertDialog('删除失败：' + error.message); return; }
    if (!data) { alertDialog('记录未删除：内容不存在或当前账号没有权限。'); return; }
    const cleanupError = await removeOwnedMedia(row.media_url, me);
    await load();
    if (cleanupError) alertDialog('记录已删除，但媒体文件清理失败：' + cleanupError);
  }

  const years = [...new Set(rows.map(r => r.happened_on.slice(0, 4)))];
  const activeYear = activeIndex >= 0 ? rows[activeIndex]?.happened_on.slice(0, 4) : undefined;
  let flatIndex = -1;

  return (
    <div className="page timeline-longform fx4-bg-lines-host kb2 kb2-timeline">
      {/* fx4 批次5（350）：背景线条层——SVG 长线虚线缓流，垫在内容之下不挡点击 */}
      <BackgroundLines />
      <button className="backbtn" onClick={() => nav(-1)}>← 返回</button>
      <div className="hero" style={{ paddingTop: 8 }}>
        {/* fx4 批次2：328 页标题渐进字距入场（文案不变，274/154 内容零改动） */}
        <h1 style={{ fontSize: 24 }}><GradualSpacing text="青春时间线" /></h1>
        <p>{mine ? '记录你的每一个闪光时刻' : `${who} 的青春印记`}</p>
      </div>
      {mine && <>
        <button className="pri" onClick={() => setShow(!show)}>{show ? '收起' : '＋ 添加时刻'}</button>
        {show && <div className="card" style={{ marginTop: 12 }}>
          <label>日期</label><DateTimeField mode="date" value={date} onChange={setDate} />
          <label>标题</label><input value={title} onChange={e => setTitle(e.target.value)} placeholder="如：第一次班级春游" maxLength={80} />
          <label>文字</label><textarea value={content} onChange={e => setContent(e.target.value)} placeholder="写下当时的心情…" rows={3} maxLength={2000} />
          <label>照片 / 视频（可选）</label>
          <div className="row" style={{ marginBottom: 10 }}>
            <button className="ghost" onClick={() => fref.current?.click()}>{file ? '已选：' + file.name.slice(0, 18) : '选择文件'}</button>
            <input ref={fref} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif,video/mp4" hidden onChange={e => setFile(e.target.files?.[0] ?? null)} />
          </div>
          {err && <p className="err">{err}</p>}
          {busy && upPct !== null && <div style={{ marginBottom: 10 }}><SmoothProgress value={upPct} label={`文件上传中 ${upPct}%`} /></div>}
          <button className="pri" disabled={busy} onClick={add}>{busy ? '保存中…' : '保存到时间线'}</button>
        </div>}
      </>}
      <div className="tl">
        {/* fx4 批次1（274）：点阵波纹加载替换骨架屏，延迟门控不变；154 时间线内容零改动 */}
        {showSkeleton && <LatticeLoader label="正在翻开时间线…" />}
        {!loading && loadError && <p className="mut" style={{ padding: '20px 0' }}>{loadError}</p>}
        {!loading && !loadError && rows.length === 0 && <p className="mut" style={{ padding: '20px 0' }}>还没有记录，去创造第一条吧</p>}
        {rows.length > 0 && (
        <FxTimeline onActiveChange={handleActiveChange}>
        {years.map(y => (
          <div key={y}>
            {/* fx5 批次1（452）：年份标题组内粘性吸顶，事件卡在其下逐张叠放 */}
            <div className={`tl-year fx5-tl-year-sticky${y === activeYear ? ' is-active' : ''}`}>{y}</div>
            {rows.filter(r => r.happened_on.startsWith(y)).map((r, yearIndex) => {
              flatIndex += 1;
              const globalIndex = flatIndex;
              const nodeState = timelineNodeState(globalIndex, activeIndex);
              return (
              <StickyStackProItem key={r.id} depth={yearIndex} expanded={editId === r.id}>
              <BlurFade delay={blurFadeDelay(globalIndex)} y={reveal.y} blur={reveal.blur} duration={reveal.duration}>
              <div className={`tl-item fx3-tl-item is-${nodeState}`} data-fx3-timeline-item>
                {mine && <div className="row" style={{ justifyContent: 'flex-end', gap: 8, marginBottom: 8 }}>
                  <button className="mini ghost" onClick={() => beginEdit(r)}>编辑</button>
                  <button className="tl-del" onClick={() => void del(r)} aria-label="删除时间线">✕</button>
                </div>}
                {mine && editId === r.id && <div className="card" style={{ marginBottom: 12 }}>
                  <label>日期</label><DateTimeField mode="date" value={editDate} onChange={setEditDate} />
                  <label>标题</label><input value={editTitle} onChange={e => setEditTitle(e.target.value)} maxLength={80} />
                  <label>文字</label><textarea value={editContent} onChange={e => setEditContent(e.target.value)} rows={3} maxLength={2000} />
                  <label>替换照片 / 视频（不选择则保留原文件）</label>
                  <div className="row" style={{ marginBottom: 8 }}>
                    <button className="ghost" disabled={editBusy} onClick={() => editFref.current?.click()}>{editFile ? '已选：' + editFile.name.slice(0, 18) : '选择文件'}</button>
                    <input ref={editFref} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/avif,video/mp4" hidden onChange={e => { setEditFile(e.target.files?.[0] ?? null); if (e.target.files?.[0]) setRemoveEditMedia(false); }} />
                  </div>
                  {r.media_url && <label><input type="checkbox" checked={removeEditMedia} onChange={e => setRemoveEditMedia(e.target.checked)} /> 移除现有媒体文件</label>}
                  {err && <p className="err">{err}</p>}
                  <div className="row" style={{ gap: 8, marginTop: 8 }}>
                    <button className="pri" disabled={editBusy} onClick={() => void saveEdit(r)}>{editBusy ? '保存中…' : '保存修改'}</button>
                    <button className="ghost" disabled={editBusy} onClick={() => { setEditId(null); setEditFile(null); setErr(''); }}>取消</button>
                  </div>
                </div>}
                <div className="d">{r.happened_on}</div>
                <h4>{r.title}</h4>
                {r.hidden_at && (
                  <p style={{ fontSize: 12, fontWeight: 700, color: '#92400e', background: 'rgba(254,243,199,.85)', borderRadius: 8, padding: '4px 8px', margin: '0 0 8px' }}>
                    已被管理员隐藏{r.hidden_reason ? `：${r.hidden_reason}` : ''}（只有你能看到这条）
                    {r.profile_id === me && (
                      <span style={{ display: 'inline-block', marginLeft: 8, verticalAlign: 'middle' }}>
                        <AppealButton targetType="timeline" targetId={String(r.id)} />
                      </span>
                    )}
                  </p>
                )}
                {r.content && <p>{r.content}</p>}
                {r.media_url && <MediaView path={r.media_url} />}
              </div>
              </BlurFade>
              </StickyStackProItem>
              );
            })}
          </div>
        ))}
        </FxTimeline>
        )}
      </div>
    </div>
  );
}
