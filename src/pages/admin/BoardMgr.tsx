import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { downscaleImage } from '../../lib/media';
import { mut, rowBtn, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';
import OptionSheet from '../../components/OptionSheet';
import { tableHasColumn } from '../../lib/dbColumns';
import AdminDateTimePicker, { defaultScheduleISO, formatShanghai } from '../../components/AdminDateTimePicker';
import AdminProTable from '../../components/admin-pro/AdminProTable';
import AdminStatCard from '../../components/admin-pro/AdminStatCard';

const EXP_OPTIONS = [
  { value: '0', label: '不过期' },
  { value: '1', label: '1 天' },
  { value: '3', label: '3 天' },
  { value: '7', label: '7 天' },
  { value: '30', label: '30 天' },
];
const POPUP_OPTIONS = [
  { value: '0', label: '不弹窗' },
  { value: '1', label: '弹1次' },
  { value: '2', label: '弹2次' },
  { value: '3', label: '弹3次' },
  { value: '999', label: '每次都弹' },
];
const SHEET_BTN = { padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5 } as const;

// Pro 重做：公告是内容发布流（编辑 + 定时 + 状态队列），不用旧 card 布局；
// 版式借 TryGhost/Ghost 的发布流程（约 56.0k stars，MIT）：草稿 / 定时 /
// 已发布 / 已过期四态 + 顶部汇总卡，列表照 react-admin List（约 27.0k★）
// 排成搜索 + 状态筛选 + 行内操作；改定时走 B3 同款底部 sheet。数据查询、
// 发布/置顶/弹窗/受众/定时与软删口径一字不动。
const BOARD_STATUS_PILL: Record<string, string> = {
  draft: 'is-waiting',
  scheduled: 'is-info',
  published: 'is-healthy',
  expired: 'is-warning',
};

/* ---------------- 内容审核 ---------------- */
export default function BoardMgr({ me, setMsg, isSuper }: { me: string; setMsg: (s: string) => void; isSuper: boolean }) {
  const [bannerText, setBannerText] = useState('把我们的青春，留在这里');
  const [bannerUrl, setBannerUrl] = useState('');
  const [bannerBusy, setBannerBusy] = useState(false);
  const [bannerUploading, setBannerUploading] = useState(false);
  const bannerFileRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [exp, setExp] = useState('0');
  const [popupTimes, setPopupTimes] = useState('1');
  const [audience, setAudience] = useState('all');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now');
  const [scheduleAt, setScheduleAt] = useState(defaultScheduleISO);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editAt, setEditAt] = useState(defaultScheduleISO);
  const [list, setList] = useState<any[]>([]);
  // 草稿字段随迁移上线：迁移前列不存在，草稿入口先隐藏（探测到列才显示），
  // 避免按不存在的列写库；后端 bm_sel 与触发器是真正的强制点。
  const [draftReady, setDraftReady] = useState(false);
  // 发布状态（wepublish/wepublish 的定时发布与发布状态管理思路，MIT，
  // 只借「草稿/定时/已发布/已下线」的状态划分，不搬 NestJS/GraphQL）。
  function boardStatus(n: any): { key: 'draft' | 'scheduled' | 'published' | 'expired'; label: string; cls: string } {
    if (n.is_draft) return { key: 'draft', label: '草稿', cls: 'is-muted' };
    if (n.publish_at && new Date(n.publish_at).getTime() > Date.now()) return { key: 'scheduled', label: '定时中', cls: 'is-warn' };
    if (n.expires_at && new Date(n.expires_at).getTime() <= Date.now()) return { key: 'expired', label: '已过期', cls: 'is-muted' };
    return { key: 'published', label: '已发布', cls: 'is-ok' };
  }
  const POP_CYCLE = ['0', '1', '2', '3', '999'];
  const popLabel = (v: any) => ({ '0': '关', '1': '1次', '2': '2次', '3': '3次', '999': '每次' } as any)[String(v ?? '0')] ?? '关';
  async function load() {
    // select('*')：is_draft 列随迁移上线，迁移前行里没有该字段也能正常读。
    const { data } = await supabase.from('board_messages')
      .select('*').eq('is_admin_msg', true).is('deleted_at', null)
      .order('is_pinned', { ascending: false }).order('created_at', { ascending: false }).limit(20);
    setList(data ?? []);
  }
  useEffect(() => { load(); void tableHasColumn('board_messages', 'is_draft').then(setDraftReady); supabase.from('site_settings').select('key,value').in('key',['home_banner_text','home_banner_url']).then(({data}) => { (data ?? []).forEach((x:any) => { if(x.key==='home_banner_text') setBannerText(x.value || '把我们的青春，留在这里'); if(x.key==='home_banner_url') setBannerUrl(x.value || ''); }); }); }, []);
  async function saveBanner(urlOverride?: string) {
    setBannerBusy(true); let failure = '';
    for (const item of [{key:'home_banner_text',value:bannerText.trim().slice(0,100) || '把我们的青春，留在这里'},{key:'home_banner_url',value:(urlOverride ?? bannerUrl).trim()}]) {
      const {data: found,error: readError} = await supabase.from('site_settings').select('key').eq('key',item.key).maybeSingle();
      if(readError) { failure=adminErrorMessage(readError); break; }
      const result = found ? await supabase.from('site_settings').update({value:item.value}).eq('key',item.key) : await supabase.from('site_settings').insert(item);
      if(result.error) { failure=adminErrorMessage(result.error); break; }
    }
    setBannerBusy(false); setMsg(failure ? '横幅保存失败：'+failure : '首页横幅设置已保存');
  }
  // 直接上传图片做横幅：传到公开桶 site-assets（仅管理员可写），拿到
  // 公开地址后自动填入并保存，不用再去别处找图床链接。
  async function uploadBanner(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setMsg('请选择图片文件。'); return; }
    if (file.size > 5 * 1024 * 1024) { setMsg('图片不能超过 5MB，请压缩后再传。'); return; }
    setBannerUploading(true);
    // 首页横幅在手机上打开：上传前压到最宽 1600，避免原图拖慢首页。
    const uploadFile = await downscaleImage(file, 1600, 0.85);
    const ext = (uploadFile.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = `banner/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('site-assets').upload(path, uploadFile, { contentType: uploadFile.type, upsert: false });
    if (error) { setBannerUploading(false); setMsg('图片上传失败：' + adminErrorMessage(error)); return; }
    const { data } = supabase.storage.from('site-assets').getPublicUrl(path);
    setBannerUploading(false);
    setBannerUrl(data.publicUrl);
    await saveBanner(data.publicUrl);
  }
  async function post(asDraft = false) {
    const c = text.trim(); if (!c) return setMsg('先写点公告内容');
    const days = parseInt(exp, 10);
    const pt = parseInt(popupTimes, 10);
    // 草稿不带发布时间：publish_at 留空，发布时再按所选时间发布。
    const publishAt = asDraft ? null : (scheduleMode === 'later' ? scheduleAt : null);
    const { error } = await supabase.from('board_messages').insert({
      author_id: me, title: title.trim().slice(0, 60) || null, content: c.slice(0, 500), is_admin_msg: true,
      expires_at: days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null,
      publish_at: publishAt,
      popup_on_login: pt > 0, popup_times: pt, audience,
      ...(asDraft ? { is_draft: true } : {}),
    });
    if (!error) {
      await alog(asDraft ? 'notice_draft_save' : 'notice_post', { len: c.length, popup_times: pt, audience, publish_at: publishAt });
      setTitle(''); setText(''); setExp('0'); setPopupTimes('1'); setAudience('all'); setScheduleMode('now'); setScheduleAt(defaultScheduleISO()); load();
      setMsg(asDraft ? '草稿已保存（只有管理员能看到，发布后成员才看得到）' : (publishAt && new Date(publishAt).getTime() > Date.now() ? `公告已定时，将于 ${formatShanghai(publishAt)} 自动发布` : '公告已发布'));
    }
    else setMsg('发布失败：' + adminErrorMessage(error));
  }
  async function publishDraft(n: any) {
    // 草稿改发布：只清 is_draft；若之前设了定时时间，保留它（到时自动发布）。
    const { error } = await supabase.from('board_messages').update({ is_draft: false }).eq('id', n.id);
    if (!error) {
      await alog('notice_draft_publish', { id: n.id });
      load();
      setMsg(n.publish_at && new Date(n.publish_at).getTime() > Date.now() ? `已发布（定时，将于 ${formatShanghai(n.publish_at)} 公开）` : '草稿已发布');
    }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  async function setSchedule(n: any, iso: string | null) {
    const { error } = await supabase.from('board_messages').update({ publish_at: iso }).eq('id', n.id);
    if (!error) {
      await alog('notice_schedule_set', { id: n.id, publish_at: iso });
      setEditingId(null); load();
      setMsg(iso && new Date(iso).getTime() > Date.now() ? `已定时，将于 ${formatShanghai(iso)} 发布（到时前成员看不到）` : '已立即发布');
    }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  async function togglePin(n: any) {
    const { error } = await supabase.from('board_messages').update({ is_pinned: !n.is_pinned }).eq('id', n.id);
    if (!error) { await alog(n.is_pinned ? 'notice_unpin' : 'notice_pin', { id: n.id }); load(); }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  async function cyclePopup(n: any) {
    const cur = String(n.popup_times ?? (n.popup_on_login ? 1 : 0));
    const next = POP_CYCLE[(POP_CYCLE.indexOf(cur) + 1) % POP_CYCLE.length];
    const pt = parseInt(next, 10);
    const { error } = await supabase.from('board_messages').update({ popup_on_login: pt > 0, popup_times: pt }).eq('id', n.id);
    if (!error) { await alog('notice_popup_set', { id: n.id, times: pt }); load(); }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  async function cycleAudience(n: any) {
    const next = n.audience === 'app' ? 'all' : 'app';
    const { error } = await supabase.from('board_messages').update({ audience: next }).eq('id', n.id);
    if (!error) { await alog('notice_audience_set', { id: n.id, audience: next }); load(); }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  async function del(id: number) {
    if (!(await confirmDialog('删除这条公告？', { danger: true, confirmText: '确认删除' }))) return;
    // 软删除进回收站
    const { error } = await supabase.from('board_messages').update({ deleted_at: new Date().toISOString() }).eq('id', id);
    if (!error) { await alog('notice_hide', { id }); load(); }
    else setMsg('失败：' + adminErrorMessage(error));
  }
  const counts = {
    draft: list.filter(n => boardStatus(n).key === 'draft').length,
    scheduled: list.filter(n => boardStatus(n).key === 'scheduled').length,
    published: list.filter(n => boardStatus(n).key === 'published').length,
    expired: list.filter(n => boardStatus(n).key === 'expired').length,
  };
  type BoardRow = any & { status: 'draft' | 'scheduled' | 'published' | 'expired' };
  const rows: BoardRow[] = list.map(n => ({ ...n, status: boardStatus(n).key }));
  const editingRow = editingId === null ? null : list.find(n => n.id === editingId) ?? null;
  const editingScheduled = !!editingRow && !editingRow.is_draft && editingRow.publish_at && new Date(editingRow.publish_at).getTime() > Date.now();
  const statusFilterOptions = draftReady
    ? [{ value: 'draft', label: '草稿' }, { value: 'scheduled', label: '定时中' }, { value: 'published', label: '已发布' }, { value: 'expired', label: '已过期' }]
    : [{ value: 'scheduled', label: '定时中' }, { value: 'published', label: '已发布' }, { value: 'expired', label: '已过期' }];
  return (
    <div className="admin-announcements-page">
      <div className="admin-pro-stat-grid">
        <AdminStatCard label="草稿" value={counts.draft} unit="条" hint="只有管理员能看到" />
        <AdminStatCard label="定时中" value={counts.scheduled} unit="条" hint="到时自动发布" />
        <AdminStatCard label="已发布" value={counts.published} unit="条" hint="成员正在看到" />
        <AdminStatCard label="已过期" value={counts.expired} unit="条" hint="过期后不再展示" />
      </div>

      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">首页 16:9 横幅</h3><p className="admin-pro-panel-sub">设置首页横幅文字和图片；可以直接上传一张图片（建议横向 16:9、不超过 5MB），也可以粘贴图片的 HTTPS 地址。</p></div>
          <span className="admin-pro-panel-count">{isSuper ? '仅超级管理员可修改' : '仅超级管理员可修改，你可以查看当前设置'}</span>
        </div>
        {isSuper && <>
        <div className="admin-pro-field"><label>横幅标题文字</label><input value={bannerText} onChange={e=>setBannerText(e.target.value)} maxLength={100} placeholder="横幅标题文字" /></div>
        <div className="admin-pro-field"><label>图片 HTTPS 地址（可留空）</label><input value={bannerUrl} onChange={e=>setBannerUrl(e.target.value)} placeholder="图片 HTTPS 地址（可留空）" /></div>
        <input ref={bannerFileRef} type="file" accept="image/*" style={{display:'none'}} onChange={e=>{ void uploadBanner(e.target.files?.[0]); e.target.value=''; }} />
        <div className="admin-pro-actions-row"><button className="pri" style={{width:'auto',padding:'10px 20px'}} disabled={bannerBusy} onClick={()=>void saveBanner()}>{bannerBusy?'保存中…':'保存横幅'}</button><button className="mini ghost" disabled={bannerBusy || bannerUploading} onClick={()=>bannerFileRef.current?.click()}>{bannerUploading?'上传中…':'上传图片'}</button><button className="mini ghost" disabled={bannerBusy} onClick={()=>{ setBannerUrl(''); void saveBanner(''); }}>移除图片</button></div>
        </>}
      </section>

      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">公告管理</h3><p className="admin-pro-panel-sub">发布后成员可见；草稿只有管理员能看到，定时到点自动发布。</p></div>
          <span className="admin-pro-panel-count">共 {list.length} 条</span>
        </div>
        <div className="admin-pro-field"><label>公告标题（可选）</label><input value={title} onChange={e => setTitle(e.target.value)} maxLength={60} placeholder="公告标题（可选）" /></div>
        <div className="admin-pro-field"><label>公告内容</label><textarea value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={500} placeholder="写公告…" style={{ width: '100%' }} /></div>
        <div className="row" style={{ gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="pri" style={{ width: 'auto', padding: '10px 26px' }} onClick={() => void post(false)}>发布公告</button>
          {draftReady && <button className="mini ghost" style={{ minHeight: 44, padding: '10px 18px' }} onClick={() => void post(true)}>存草稿</button>}
          {draftReady && <span style={mut}>草稿只有管理员能看到，发布后成员才看得到。</span>}
          <span style={mut}>过期：</span>
          <OptionSheet title="公告过期" value={exp} options={EXP_OPTIONS} onChange={setExp}
            buttonText={EXP_OPTIONS.find(o => o.value === exp)?.label ?? '不过期'} buttonStyle={SHEET_BTN} />
          <span style={mut}>登录弹窗：</span>
          <OptionSheet title="登录弹窗次数" value={popupTimes} options={POPUP_OPTIONS} onChange={setPopupTimes}
            buttonText={POPUP_OPTIONS.find(o => o.value === popupTimes)?.label ?? '不弹窗'} buttonStyle={SHEET_BTN} />
          <span style={mut}>可见：</span>
          <button className="mini" aria-pressed={audience === 'all'} style={audience === 'all' ? { borderColor: 'rgba(22,119,255,.4)', color: '#1677ff', background: '#e6f4ff' } : undefined} onClick={() => setAudience('all')}>全部</button>
          <button className="mini" aria-pressed={audience === 'app'} style={audience === 'app' ? { borderColor: 'rgba(22,119,255,.4)', color: '#1677ff', background: '#e6f4ff' } : undefined} onClick={() => setAudience('app')}>仅软件版</button>
          <span style={mut}>发布时间：</span>
          <button className="mini" aria-pressed={scheduleMode === 'now'} style={scheduleMode === 'now' ? { borderColor: 'rgba(22,119,255,.4)', color: '#1677ff', background: '#e6f4ff' } : undefined} onClick={() => setScheduleMode('now')}>立即发布</button>
          <button className="mini" aria-pressed={scheduleMode === 'later'} style={scheduleMode === 'later' ? { borderColor: 'rgba(22,119,255,.4)', color: '#1677ff', background: '#e6f4ff' } : undefined} onClick={() => setScheduleMode('later')}>定时发布</button>
        </div>
        {scheduleMode === 'later' && (
          <div style={{ marginTop: 8 }}>
            <AdminDateTimePicker value={scheduleAt} onChange={setScheduleAt} />
          </div>
        )}
      </section>

      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">公告列表</h3><p className="admin-pro-panel-sub">最近 20 条管理员公告；撤下是软删除，进回收站。</p></div>
        </div>
        <AdminProTable<BoardRow>
          columns={[
            { key: 'content', label: '公告', render: n => {
              const scheduled = !n.is_draft && n.publish_at && new Date(n.publish_at).getTime() > Date.now();
              return <>
                <div className="admin-pro-cell-text">{n.title && <b>{n.title} </b>}{(n.content || '').slice(0, 80)}</div>
                <div className="admin-pro-cell-sub">{(n.created_at || '').slice(0, 16).replace('T', ' ')}
                  {n.expires_at ? ` · 过期 ${n.expires_at.slice(0, 16).replace('T', ' ')}` : ' · 不过期'}
                  {(n.popup_on_login || (n.popup_times ?? 0) > 0) ? ` · 弹窗${popLabel(n.popup_times)}` : ''}{n.audience === 'app' ? ' · 仅软件版' : ''}
                  {scheduled ? ' · 到时前成员看不到' : ''}</div>
              </>;
            } },
            { key: 'status', label: '状态', render: n => {
              const st = boardStatus(n);
              const scheduled = !n.is_draft && n.publish_at && new Date(n.publish_at).getTime() > Date.now();
              return <>
                <span className={['admin-pro-status-pill', BOARD_STATUS_PILL[st.key] ?? 'is-waiting'].join(' ')}>{st.label}</span>
                {scheduled && <div className="admin-pro-cell-sub">定时 · {formatShanghai(n.publish_at)}</div>}
              </>;
            } },
            { key: 'actions', label: '操作', render: n => {
              const scheduled = !n.is_draft && n.publish_at && new Date(n.publish_at).getTime() > Date.now();
              const st = boardStatus(n);
              return <div style={rowBtn}>
                {st.key === 'draft' && <button className="mini" onClick={() => void publishDraft(n)}>发布</button>}
                <button className="mini ghost" onClick={() => togglePin(n)}>{n.is_pinned ? '取消置顶' : '置顶'}</button>
                <button className="mini ghost" onClick={() => cyclePopup(n)}>弹窗：{popLabel(n.popup_times ?? (n.popup_on_login ? 1 : 0))}</button>
                <button className="mini ghost" onClick={() => cycleAudience(n)}>受众：{n.audience === 'app' ? '仅软件版' : '全部'}</button>
                {scheduled
                  ? <button className="mini ghost" onClick={() => setSchedule(n, null)}>取消定时，立即发布</button>
                  : <button className="mini ghost" onClick={() => { setEditingId(n.id); setEditAt(defaultScheduleISO()); }}>改定时（下线待发）</button>}
                {scheduled && <button className="mini ghost" onClick={() => { setEditingId(n.id); setEditAt(n.publish_at); }}>改时间</button>}
                <button className="mini danger" onClick={() => del(n.id)}>撤下</button>
              </div>;
            } },
          ]}
          rows={rows}
          rowKey={n => n.id}
          searchKeys={n => `${n.title ?? ''} ${n.content ?? ''}`}
          searchPlaceholder="搜索公告标题或内容"
          filters={[{ key: 'status', label: '状态', options: statusFilterOptions }]}
          pageSize={10}
          emptyText="暂无公告"
          ariaLabel="公告列表"
        />
      </section>

      {editingRow && (
        <div role="dialog" aria-modal="true" aria-label="修改发布时间" className="admin-pro-sheet-backdrop" onClick={() => setEditingId(null)}>
          <div className="admin-pro-sheet" onClick={event => event.stopPropagation()}>
            <div className="admin-pro-sheet-head">
              <div className="admin-pro-sheet-title">修改发布时间</div>
              <button type="button" className="mini ghost" onClick={() => setEditingId(null)}>关闭</button>
            </div>
            <div className="admin-pro-sheet-meta">
              {editingRow.title && <><b>{editingRow.title}</b><br /></>}{(editingRow.content || '').slice(0, 80)}
            </div>
            <div style={{ marginTop: 10 }}>
              <AdminDateTimePicker value={editAt} onChange={setEditAt} />
            </div>
            <div className="admin-pro-inline-editor">
              <button className="mini" onClick={() => setSchedule(editingRow, editAt)}>确认定时</button>
              <button className="mini ghost" onClick={() => setEditingId(null)}>取消</button>
            </div>
            {!editingScheduled && <p className="admin-pro-warn">确认后这条公告会先下线，到所选时间再自动发布。</p>}
          </div>
        </div>
      )}
    </div>
  );
}
