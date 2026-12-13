import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { downscaleImage } from '../../lib/media';
import { card, h3, mut, rowBtn, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';
import OptionSheet from '../../components/OptionSheet';
import { tableHasColumn } from '../../lib/dbColumns';
import AdminDateTimePicker, { defaultScheduleISO, formatShanghai } from '../../components/AdminDateTimePicker';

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
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'scheduled' | 'published' | 'expired'>('all');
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
  const shownList = list.filter(n => statusFilter === 'all' || boardStatus(n).key === statusFilter);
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
  return (
    <div className="admin-announcements-page" style={card}>
      <h3 style={h3}>首页 16:9 横幅</h3>
      {!isSuper && <p style={mut}>首页横幅只有超级管理员能修改，你可以查看当前设置。</p>}
      {isSuper && <>
      <p style={mut}>在这里设置首页横幅文字和图片；可以直接上传一张图片（建议横向 16:9、不超过 5MB），也可以粘贴图片的 HTTPS 地址。</p>
      <input value={bannerText} onChange={e=>setBannerText(e.target.value)} maxLength={100} placeholder="横幅标题文字" />
      <input value={bannerUrl} onChange={e=>setBannerUrl(e.target.value)} placeholder="图片 HTTPS 地址（可留空）" />
      <input ref={bannerFileRef} type="file" accept="image/*" style={{display:'none'}} onChange={e=>{ void uploadBanner(e.target.files?.[0]); e.target.value=''; }} />
      <div style={rowBtn}><button className="pri" style={{width:'auto',padding:'10px 20px'}} disabled={bannerBusy} onClick={()=>void saveBanner()}>{bannerBusy?'保存中…':'保存横幅'}</button><button className="mini ghost" disabled={bannerBusy || bannerUploading} onClick={()=>bannerFileRef.current?.click()}>{bannerUploading?'上传中…':'上传图片'}</button><button className="mini ghost" disabled={bannerBusy} onClick={()=>{ setBannerUrl(''); void saveBanner(''); }}>移除图片</button></div>
      </>}
      <hr style={{border:0,borderTop:'1px solid #e5e7eb',margin:'18px 0'}} />
      <h3 style={h3}>公告管理</h3>
      <input value={title} onChange={e => setTitle(e.target.value)} maxLength={60} placeholder="公告标题（可选）" style={{ marginBottom: 8 }} />
      <textarea value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={500} placeholder="写公告…" style={{ width: '100%' }} />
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
        <button className="mini" aria-pressed={audience === 'all'} style={audience === 'all' ? { borderColor: 'rgba(34,49,74,.4)', color: '#22314a', background: '#f3ead6' } : undefined} onClick={() => setAudience('all')}>全部</button>
        <button className="mini" aria-pressed={audience === 'app'} style={audience === 'app' ? { borderColor: 'rgba(34,49,74,.4)', color: '#22314a', background: '#f3ead6' } : undefined} onClick={() => setAudience('app')}>仅软件版</button>
        <span style={mut}>发布时间：</span>
        <button className="mini" aria-pressed={scheduleMode === 'now'} style={scheduleMode === 'now' ? { borderColor: 'rgba(34,49,74,.4)', color: '#22314a', background: '#f3ead6' } : undefined} onClick={() => setScheduleMode('now')}>立即发布</button>
        <button className="mini" aria-pressed={scheduleMode === 'later'} style={scheduleMode === 'later' ? { borderColor: 'rgba(34,49,74,.4)', color: '#22314a', background: '#f3ead6' } : undefined} onClick={() => setScheduleMode('later')}>定时发布</button>
      </div>
      {scheduleMode === 'later' && (
        <div style={{ marginTop: 8 }}>
          <AdminDateTimePicker value={scheduleAt} onChange={setScheduleAt} />
        </div>
      )}
      <div style={{ marginTop: 12 }}>
        <div className="rv-filter-row" style={{ marginBottom: 10 }}>
          {((draftReady
            ? [['all', '全部'], ['draft', '草稿'], ['scheduled', '定时中'], ['published', '已发布'], ['expired', '已过期']]
            : [['all', '全部'], ['scheduled', '定时中'], ['published', '已发布'], ['expired', '已过期']]) as Array<[typeof statusFilter, string]>).map(([v, l]) => (
            <button key={v} className={'mini' + (statusFilter === v ? '' : ' ghost')} aria-pressed={statusFilter === v} onClick={() => setStatusFilter(v)}>
              {l}{v === 'all' ? `（${list.length}）` : `（${list.filter(n => boardStatus(n).key === v).length}）`}
            </button>
          ))}
        </div>
        {shownList.map(n => {
          const scheduled = !n.is_draft && n.publish_at && new Date(n.publish_at).getTime() > Date.now();
          const st = boardStatus(n);
          return (
          <div key={n.id} style={{ padding: '8px 0', borderBottom: '1px solid #ffffff0c' }}>
            <div style={{ fontSize: 13.5 }}>
              {n.title && <b>{n.title} </b>}
              {(n.content || '').slice(0, 80)}
              <span className={'rv-badge ' + st.cls} style={{ marginLeft: 8 }}>{st.label}</span>
              {scheduled && <span className="admin-badge is-pending" style={{ marginLeft: 8 }}>定时中 · {formatShanghai(n.publish_at)}</span>}
            </div>
            <div style={mut}>{(n.created_at || '').slice(0, 16).replace('T', ' ')}
              {n.expires_at ? ` · 过期 ${n.expires_at.slice(0, 16).replace('T', ' ')}` : ' · 不过期'}
              {(n.popup_on_login || (n.popup_times ?? 0) > 0) ? ` · 弹窗${popLabel(n.popup_times)}` : ''}{n.audience === 'app' ? ' · 仅软件版' : ''}
              {scheduled ? ' · 到时前成员看不到' : ''}</div>
            <div style={rowBtn}>
              {st.key === 'draft' && <button className="mini" onClick={() => void publishDraft(n)}>发布</button>}
              <button className="mini ghost" onClick={() => togglePin(n)}>{n.is_pinned ? '取消置顶' : '置顶'}</button>
              <button className="mini ghost" onClick={() => cyclePopup(n)}>弹窗：{popLabel(n.popup_times ?? (n.popup_on_login ? 1 : 0))}</button>
              <button className="mini ghost" onClick={() => cycleAudience(n)}>受众：{n.audience === 'app' ? '仅软件版' : '全部'}</button>
              {scheduled
                ? <button className="mini ghost" onClick={() => setSchedule(n, null)}>取消定时，立即发布</button>
                : <button className="mini ghost" onClick={() => { setEditingId(n.id); setEditAt(defaultScheduleISO()); }}>改定时（下线待发）</button>}
              {scheduled && <button className="mini ghost" onClick={() => { setEditingId(n.id); setEditAt(n.publish_at); }}>改时间</button>}
              <button className="mini danger" onClick={() => del(n.id)}>撤下</button>
            </div>
            {editingId === n.id && (
              <div style={{ marginTop: 8 }}>
                <AdminDateTimePicker value={editAt} onChange={setEditAt} />
                <div style={rowBtn}>
                  <button className="mini" onClick={() => setSchedule(n, editAt)}>确认定时</button>
                  <button className="mini ghost" onClick={() => setEditingId(null)}>取消</button>
                </div>
                {!scheduled && <p style={mut}>确认后这条公告会先下线，到所选时间再自动发布。</p>}
              </div>
            )}
          </div>
          );
        })}
        {shownList.length === 0 && <p style={mut}>{list.length === 0 ? '暂无公告' : '这个状态下没有公告'}</p>}
      </div>
    </div>
  );
}

