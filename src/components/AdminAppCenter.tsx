import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { logAppClick } from '../lib/appClicks';
import AdminSoftwareOperations from './AdminSoftwareOperations';
import AdminStatCard from './admin-pro/AdminStatCard';
import { confirmDialog } from '../lib/dialog';
import { toast } from 'sonner';

const KEYS = ['app_version_name', 'app_version_code', 'app_apk_url', 'app_update_notes', 'app_force_update', 'app_min_code',
  'admin_app_version_name', 'admin_app_version_code', 'admin_app_apk_url', 'admin_app_update_notes', 'admin_app_force_update', 'admin_app_min_code'];

type AdminAppRelease = {
  id: number;
  version_name: string;
  version_code: number;
  apk_url: string;
  update_notes: string;
  force_update: boolean;
  min_code: number;
  published_at: string;
};

// 应用管理：安卓 App 的版本推送独立成栏（原先在设置页里，现已移出）。
// 功能：线上状态概览、版本推送六项设置、更新框实时预览、下载链接与二维码分享、发版步骤。
// 数据仍是 site_settings 的 app_* 键，应用端经 public_app_update() 读取，保存即生效。
// 管理版「青春管理」另有一套 admin_app_* 键，管理版壳经 public_admin_app_update() 读取，两边分开推送、互不影响。
export default function AdminAppCenter({ setMsg }: { setMsg: (s: string) => void }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [reach, setReach] = useState<'idle' | 'checking' | 'ok' | 'fail'>('idle');
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [adminReleaseBusy, setAdminReleaseBusy] = useState(false);
  const [adminReleases, setAdminReleases] = useState<AdminAppRelease[]>([]);
  // xavia-ota 的“应用—版本—发布历史—回滚”四段式版式（只借版式，不接其 Expo OTA 协议；
  // 本站是 H5 离线包 + APK 分发，后端仍走现有 version.json/离线包与 site_settings）。
  const [appReleases, setAppReleases] = useState<AdminAppRelease[]>([]);

  function scrollToId(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // 回滚：本站没有“把序号改回旧值”的接口，回滚 = 用旧版内容（安装包地址、更新说明、
  // 强制策略）填好发布表单，序号自动取当前序号 +1，再走正常发布流程。
  function prefillRollback(release: AdminAppRelease, kind: 'main' | 'admin') {
    const p = kind === 'main' ? 'app_' : 'admin_app_';
    const currentCode = Number(saved[p + 'version_code'] || 0) || 0;
    setVals(prev => ({
      ...prev,
      [p + 'version_name']: release.version_name,
      [p + 'version_code']: String(currentCode + 1),
      [p + 'apk_url']: release.apk_url,
      [p + 'update_notes']: release.update_notes,
      [p + 'force_update']: String(release.force_update),
      [p + 'min_code']: String(release.min_code),
    }));
    setMsg('已用 ' + release.version_name + '（#' + release.version_code + '）的内容填好'
      + (kind === 'main' ? '主站' : '管理版') + '发布表单，序号已自动填为 ' + (currentCode + 1)
      + '。确认无误后点对应的「确认发布」即可回滚到该版本内容。');
  }

  async function load() {
    const { data } = await supabase.from('site_settings').select('key, value').in('key', KEYS);
    const o: Record<string, string> = {};
    (data ?? []).forEach((x: any) => { o[x.key] = x.value; });
    setVals(o);
    setSaved(o);
    const { data: history, error: historyError } = await (supabase as any).rpc('admin_list_admin_app_releases');
    if (!historyError) setAdminReleases(Array.isArray(history) ? history as AdminAppRelease[] : []);
    const { data: mainHistory, error: mainHistoryError } = await (supabase as any).rpc('admin_list_app_releases');
    if (!mainHistoryError) setAppReleases(Array.isArray(mainHistory) ? mainHistory as AdminAppRelease[] : []);
  }
  useEffect(() => { void load(); }, []);

  async function publishAdminRelease() {
    const name = (vals.admin_app_version_name ?? '').trim();
    const codeText = (vals.admin_app_version_code ?? '').trim();
    const code = Number(codeText);
    const currentCode = Number(saved.admin_app_version_code || 0) || 0;
    const url = (vals.admin_app_apk_url ?? '').trim();
    const notes = vals.admin_app_update_notes ?? '';
    const minCode = Number(vals.admin_app_min_code || 0) || 0;
    if (!name || name.length > 40) { setMsg('请填写管理版 1～40 个字符的版本名称。'); return; }
    if (!/^\d+$/.test(codeText) || !Number.isSafeInteger(code) || code <= currentCode) {
      setMsg('管理版新版本序号必须是大于当前版本的正整数。'); return;
    }
    if (!/^https:\/\//i.test(url) || url.length > 1000) { setMsg('管理版安装包地址必须使用 HTTPS。'); return; }
    if (!Number.isSafeInteger(minCode) || minCode < 0 || minCode > code) { setMsg('管理版最低可用序号必须在 0 到新版本序号之间。'); return; }
    if (notes.length > 4000) { setMsg('管理版更新说明不能超过 4000 个字符。'); return; }
    setAdminReleaseBusy(true);
    try {
      const { error } = await (supabase as any).rpc('admin_publish_admin_app_release', {
        p_version_name: name,
        p_version_code: code,
        p_apk_url: url,
        p_notes: notes,
        p_force_update: vals.admin_app_force_update === 'true',
        p_min_code: minCode,
      });
      if (error) throw error;
      setMsg('已发布青春管理 ' + name + '，管理版下次启动或切回前台时会检查更新。');
      await load();
    } catch (error) {
      setMsg('管理版发布失败：' + (adminErrorMessage(error, '请稍后重试。')));
    } finally {
      setAdminReleaseBusy(false);
    }
  }

  async function publishRelease() {
    const name = (vals.app_version_name ?? '').trim();
    const codeText = (vals.app_version_code ?? '').trim();
    const code = Number(codeText);
    const currentCode = Number(saved.app_version_code || 0) || 0;
    const url = (vals.app_apk_url ?? '').trim();
    const notes = vals.app_update_notes ?? '';
    const minCode = Number(vals.app_min_code || 0) || 0;
    if (!name || name.length > 40) { setMsg('请填写 1～40 个字符的版本名称。'); return; }
    if (!/^\d+$/.test(codeText) || !Number.isSafeInteger(code) || code <= currentCode) { setMsg('新版本序号必须是大于当前版本的正整数。'); return; }
    if (!/^https:\/\//i.test(url) || url.length > 1000) { setMsg('安装包地址必须使用 HTTPS。'); return; }
    if (!Number.isSafeInteger(minCode) || minCode < 0 || minCode > code) { setMsg('最低可用序号必须是 0 到新版本序号之间的整数。'); return; }
    if (notes.length > 4000) { setMsg('更新说明不能超过 4000 个字符。'); return; }
    setReleaseBusy(true);
    const { error } = await supabase.rpc('admin_publish_app_release', {
      p_version_name: name,
      p_version_code: code,
      p_apk_url: url,
      p_notes: notes,
      p_force_update: vals.app_force_update === 'true',
      p_min_code: minCode,
    });
    setReleaseBusy(false);
    if (error) { setMsg('版本发布失败：' + adminErrorMessage(error)); return; }
    setMsg('已发布 ' + name + '，移动端软件成员下次打开或切回应用时会检查更新。');
    await load();
  }

  async function checkReach() {
    const url = (saved.app_apk_url ?? '').trim();
    if (!url) { setMsg('还没填下载地址。'); return; }
    setReach('checking');
    try {
      await fetch(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store' });
      setReach('ok');
    } catch {
      setReach('fail');
    }
  }

  async function copyUrl() {
    const url = (saved.app_apk_url ?? '').trim();
    if (!url) { setMsg('还没填下载地址。'); return; }
    // 管理员复制一次下载链接记一次（软件点击统计）；扫码本身无法统计，
    // 只能记管理员点开二维码那一下，见下面二维码 onClick。
    logAppClick('main', 'copy_link', 'admin_app_center', {
      appVersionName: saved.app_version_name,
      appVersionCode: saved.app_version_code ? Number(saved.app_version_code) : undefined,
    });
    try {
      await navigator.clipboard.writeText(url);
      toast.success('下载链接已复制，去班群粘贴发送即可。');
    } catch {
      toast.error('自动复制失败，链接在上面，长按就能复制。');
    }
  }

  const draftForce = vals.app_force_update === 'true';
  const draftAdminForce = vals.admin_app_force_update === 'true';
  const draftMin = Number(vals.app_min_code || 0) || 0;
  const previewNotes = (vals.app_update_notes ?? '').trim() || '修复了一些问题，体验更流畅了。';
  const savedUrl = (saved.app_apk_url ?? '').trim();

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {/* 应用列表：多应用一览 + 四段式导航。 */}
      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">应用列表</h3>
        <div className="admin-pro-stat-grid" aria-label="应用一览">
          <AdminStatCard
            label="主站 App"
            value={saved.app_version_name || '未设置'}
            hint={`序号 ${saved.app_version_code || '0'} · ${saved.app_force_update === 'true' ? '强制更新开' : '强制更新关'} · 点卡片去发布`}
            onClick={() => scrollToId('opsx-app-publish')}
          />
          <AdminStatCard
            label="管理版 App · 青春管理"
            value={saved.admin_app_version_name || '未设置'}
            hint={`序号 ${saved.admin_app_version_code || '0'} · ${saved.admin_app_force_update === 'true' ? '强制更新开' : '强制更新关'} · 点卡片去发布`}
            onClick={() => scrollToId('opsx-app-admin')}
          />
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
          <button type="button" className="admin-pro-chip" onClick={() => scrollToId('opsx-app-publish')}>版本推送</button>
          <button type="button" className="admin-pro-chip" onClick={() => scrollToId('opsx-app-history')}>发布历史</button>
          <button type="button" className="admin-pro-chip" onClick={() => scrollToId('opsx-app-rollback')}>回滚</button>
          <button type="button" className="admin-pro-chip" onClick={() => scrollToId('opsx-app-ops')}>软件公告与成员</button>
        </div>
        <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>专属公告与网页版/移动端成员列表沿用本站现有结构，统一在本页签下方（软件运营区）。</p>
      </div>

      <div className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <h3 className="admin-pro-panel-title" style={{ margin: 0 }}>应用管理 · 线上状态</h3>
          <button className="mini ghost" onClick={() => void load()}>刷新</button>
        </div>
        <dl className="admin-pro-detail-list">
          <div className="admin-pro-detail-row"><span>线上最新版本</span><span><b>{saved.app_version_name || '（未设置）'}</b>（序号 {saved.app_version_code || '0'}）</span></div>
          <div className="admin-pro-detail-row"><span>强制更新</span><span>{saved.app_force_update === 'true' ? '开（所有旧版必须更新）' : '关'}</span></div>
          <div className="admin-pro-detail-row"><span>最低可用序号</span><span>{saved.app_min_code && saved.app_min_code !== '0' ? `${saved.app_min_code}（低于它的版本打开就必须更新）` : '不限'}</span></div>
          <div className="admin-pro-detail-row"><span>下载地址</span><span>{savedUrl || '（未设置）'}</span></div>
        </dl>
        <div className="row" style={{ gap: 8, marginTop: 8, alignItems: 'center' }}>
          <button className="mini ghost" disabled={reach === 'checking'} onClick={() => void checkReach()}>
            {reach === 'checking' ? '检测中…' : '检测下载地址'}
          </button>
          {reach === 'ok' && <span style={{ fontSize: 12.5, color: '#16835d' }}>能连上（粗略检测，不保证文件就是最新包）</span>}
          {reach === 'fail' && <span style={{ fontSize: 12.5, color: '#d24545' }}>连不上，请检查地址是否填错</span>}
        </div>
      </div>

      <div className="admin-pro-panel" id="opsx-app-publish">
        <h3 className="admin-pro-panel-title">版本推送</h3>
        <p className="admin-pro-panel-sub">同学打开应用时，应用拿自己的序号和这里比：这里更大就弹更新框。填写完成后点击下方「确认发布移动端版本」，系统会保存并生成版本记录。</p>
        <div className="admin-pro-field">
          <label htmlFor="ac-version-name">最新版本号（如 1.1）</label>
          <input id="ac-version-name" value={vals.app_version_name ?? ''} onChange={e => setVals({ ...vals, app_version_name: e.target.value })} placeholder="1.1" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="ac-version-code">版本序号（整数，必须比上一版大，推送只认序号）</label>
          <input id="ac-version-code" value={vals.app_version_code ?? ''} inputMode="numeric" onChange={e => setVals({ ...vals, app_version_code: e.target.value.replace(/[^0-9]/g, '') })} placeholder="2" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="ac-apk-url">安装包下载地址</label>
          <input id="ac-apk-url" value={vals.app_apk_url ?? ''} onChange={e => setVals({ ...vals, app_apk_url: e.target.value })} placeholder="https://qianzhi.pw/app/qingchun-dangan.apk" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="ac-update-notes">更新说明（显示在更新框里，可多行）</label>
          <textarea id="ac-update-notes" value={vals.app_update_notes ?? ''} onChange={e => setVals({ ...vals, app_update_notes: e.target.value })} rows={5} style={{ width: '100%', marginBottom: 8 }} placeholder={'比如：\n新增了……\n修复了……'} />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="ac-min-code">最低可用序号（低于它的应用打开就必须更新，填 0 表示不限）</label>
          <input id="ac-min-code" value={vals.app_min_code ?? ''} inputMode="numeric" onChange={e => setVals({ ...vals, app_min_code: e.target.value.replace(/[^0-9]/g, '') })} placeholder="0" />
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 13.5 }}>强制更新（所有旧版都不能忽略）</span>
          <button className={'mini' + (draftForce ? '' : ' ghost')}
            onClick={async () => {
              const next = draftForce ? 'false' : 'true';
              if (next === 'true' && !(await confirmDialog('开启强制更新后，所有旧版应用一打开就被更新框挡住，只能更新、不能忽略。确定开启？', { confirmText: '确认开启', danger: true }))) return;
              setVals({ ...vals, app_force_update: next });
            }}>
            {draftForce ? '开' : '关'}
          </button>
        </div>
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">发布此版本</h3>
        <p className="admin-pro-panel-sub">版本号、序号、安装包地址、更新说明和强制更新配置会作为一次完整发布保存，并写入版本历史。发布后只向移动端软件成员推送。</p>
        <button className="mini" disabled={releaseBusy} onClick={() => void publishRelease()}>{releaseBusy ? '发布中…' : '确认发布移动端版本'}</button>
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">更新框预览</h3>
        <p className="admin-pro-panel-sub">按左边正在填的内容实时预览，同学在应用里看到的就是这样（旧版本号 1.0 为示意）。</p>
        <div style={{ maxWidth: 340, margin: '0 auto', background: '#eef1f6', borderRadius: 22, padding: 18 }}>
          <div style={{ background: '#fff', borderRadius: 20, padding: '16px 16px 14px', boxShadow: '0 14px 34px rgba(10,25,50,.16)', color: '#1c2733' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <span style={{ width: 34, height: 34, borderRadius: 11, display: 'grid', placeItems: 'center', background: 'linear-gradient(140deg,#e8f1ff,#d3e4fd)', color: '#2456c8', fontWeight: 800, fontSize: 15 }}>↑</span>
              <span style={{ fontSize: 16, fontWeight: 700, flex: 1 }}>版本更新</span>
              {!(draftForce || draftMin > 0) && <span style={{ color: '#98a2b3', fontSize: 20, lineHeight: 1 }}>×</span>}
            </div>
            <div style={{ margin: '9px 0 10px', fontSize: 12.5, color: '#7a8494' }}>1.0 → {(vals.app_version_name ?? '').trim() || '（未填）'}</div>
            <div style={{ background: '#f4f6f9', borderRadius: 13, padding: '11px 12px', fontSize: 12.5, lineHeight: 1.7, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 130, overflowY: 'auto' }}>{previewNotes}</div>
            <div style={{ display: 'flex', gap: 9, marginTop: 13 }}>
              <span style={{ flex: 1, height: 42, borderRadius: 999, background: 'linear-gradient(135deg,#de8f3e,#bf671f)', color: '#fff', fontSize: 14.5, fontWeight: 650, display: 'grid', placeItems: 'center' }}>更新</span>
              {!(draftForce || draftMin > 0) && <span style={{ flex: 1, height: 42, borderRadius: 999, background: '#fff', border: '1px solid #dbe2ec', color: '#5d6575', fontSize: 14.5, display: 'grid', placeItems: 'center' }}>忽略</span>}
            </div>
            {(draftForce || draftMin > 0) && <p style={{ fontSize: 11.5, color: '#c23a3a', margin: '9px 0 0' }}>当前设置下是强制更新，框上没有忽略和关闭。</p>}
          </div>
        </div>
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">下载与分享</h3>
        <p className="admin-pro-panel-sub">把链接或二维码发到班群，同学点开/扫码就能装最新版；已经装了旧版的直接覆盖安装，不用卸载。</p>
        <div className="admin-pro-note-block" style={{ fontSize: 13, overflowWrap: 'anywhere', userSelect: 'text' }}>{savedUrl || '（先在上面填写下载地址并发布版本）'}</div>
        <div className="row" style={{ gap: 8, marginTop: 10, alignItems: 'flex-start' }}>
          <button className="mini" onClick={() => void copyUrl()}>复制链接</button>
          {savedUrl && (
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=176x176&margin=8&data=${encodeURIComponent(savedUrl)}`}
              alt="应用下载二维码"
              title="点一下记一次二维码查看（软件点击统计）"
              width={176}
              height={176}
              style={{ borderRadius: 12, border: '1px solid #e5eaf2', background: '#fff', cursor: 'pointer' }}
              onClick={() => logAppClick('main', 'qr_view', 'admin_app_center', {
                appVersionName: saved.app_version_name,
                appVersionCode: saved.app_version_code ? Number(saved.app_version_code) : undefined,
              })}
            />
          )}
        </div>
        <p className="admin-pro-panel-sub" style={{ margin: '8px 0 0' }}>注意：低于最低可用序号的旧版收不到推送，得靠这个链接/二维码手动装一次 {saved.app_version_name || '最新版'}；装上新版后就能在上面收到推送了。</p>
      </div>

      <div className="admin-pro-panel" id="opsx-app-admin">
        <h3 className="admin-pro-panel-title">管理版应用 · 青春管理</h3>
        <p className="admin-pro-panel-sub">管理版使用独立版本号、安装包、更新说明和强制更新策略，不会影响学生版。填写完毕后统一发布，系统会保存版本历史。</p>
        <dl className="admin-pro-detail-list" style={{ marginBottom: 10 }}>
          <div className="admin-pro-detail-row"><span>线上最新版本</span><span><b>{saved.admin_app_version_name || '（未设置）'}</b>（序号 {saved.admin_app_version_code || '0'}）</span></div>
          <div className="admin-pro-detail-row"><span>强制更新</span><span>{saved.admin_app_force_update === 'true' ? '开启' : '关闭'}</span></div>
          <div className="admin-pro-detail-row"><span>下载地址</span><span>{(saved.admin_app_apk_url ?? '').trim() || '（未设置）'}</span></div>
        </dl>
        <div className="admin-pro-field">
          <label htmlFor="ac-admin-version-name">最新版本号（如 1.1）</label>
          <input id="ac-admin-version-name" value={vals.admin_app_version_name ?? ''} onChange={e => setVals({ ...vals, admin_app_version_name: e.target.value })} placeholder="1.1" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="ac-admin-version-code">版本序号（必须大于线上版本）</label>
          <input id="ac-admin-version-code" value={vals.admin_app_version_code ?? ''} inputMode="numeric" onChange={e => setVals({ ...vals, admin_app_version_code: e.target.value.replace(/[^0-9]/g, '') })} placeholder="2" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="ac-admin-apk-url">安装包下载地址（HTTPS）</label>
          <input id="ac-admin-apk-url" value={vals.admin_app_apk_url ?? ''} onChange={e => setVals({ ...vals, admin_app_apk_url: e.target.value })} placeholder="https://qianzhi.pw/app/qingchun-dangan-admin.apk" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="ac-admin-update-notes">更新说明（显示在管理版更新弹窗中）</label>
          <textarea id="ac-admin-update-notes" value={vals.admin_app_update_notes ?? ''} onChange={e => setVals({ ...vals, admin_app_update_notes: e.target.value })} rows={4} style={{ width: '100%', marginBottom: 10 }} placeholder={'例如：\n修复后台问题\n优化更新体验'} />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="ac-admin-min-code">最低可用序号（低于此序号必须更新，0 表示不限）</label>
          <input id="ac-admin-min-code" value={vals.admin_app_min_code ?? ''} inputMode="numeric" onChange={e => setVals({ ...vals, admin_app_min_code: e.target.value.replace(/[^0-9]/g, '') })} placeholder="0" />
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 13.5 }}>强制更新（旧版不能忽略）</span>
          <button className={'mini' + (draftAdminForce ? '' : ' ghost')}
            onClick={async () => {
              const next = draftAdminForce ? 'false' : 'true';
              if (next === 'true' && !(await confirmDialog('开启强制更新后，所有旧版管理版一打开就会被更新框挡住，只能更新、不能忽略。确定开启？', { confirmText: '确认开启', danger: true }))) return;
              setVals({ ...vals, admin_app_force_update: next });
            }}>
            {draftAdminForce ? '开' : '关'}
          </button>
        </div>
        <button className="mini" disabled={adminReleaseBusy} onClick={() => void publishAdminRelease()}>
          {adminReleaseBusy ? '发布中…' : '确认发布管理版'}
        </button>
        <p className="admin-pro-panel-sub" style={{ margin: '9px 0 0' }}>发布会一次性保存版本号、序号、APK 地址、更新说明和强制更新策略，并写入独立版本历史。不会修改学生版配置。</p>
      </div>

      <div className="admin-pro-panel" id="opsx-app-history">
        <h3 className="admin-pro-panel-title">主站发布历史</h3>
        {appReleases.length ? appReleases.slice(0, 10).map(item => (
          <div key={item.id} style={{ padding: '9px 0', borderBottom: '1px solid rgba(43,33,19,.08)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong>{item.version_name} · #{item.version_code}</strong>
              <span className="admin-pro-panel-sub" style={{ flexShrink: 0, margin: 0 }}>{item.force_update ? '强制更新' : '普通更新'}</span>
            </div>
            <div className="admin-pro-panel-sub">{new Date(item.published_at).toLocaleString()} · 最低序号 {item.min_code}</div>
            <div className="admin-pro-panel-sub" style={{ overflowWrap: 'anywhere' }}>{item.apk_url}</div>
            {item.update_notes && <div className="admin-pro-panel-sub" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{item.update_notes}</div>}
          </div>
        )) : <p className="admin-pro-panel-sub">暂无主站发布记录。首次发布后会自动显示在这里。</p>}
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">管理版发布历史</h3>
        {adminReleases.length ? adminReleases.slice(0, 10).map(item => (
          <div key={item.id} style={{ padding: '9px 0', borderBottom: '1px solid rgba(43,33,19,.08)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong>{item.version_name} · #{item.version_code}</strong>
              <span className="admin-pro-panel-sub" style={{ flexShrink: 0, margin: 0 }}>{item.force_update ? '强制更新' : '普通更新'}</span>
            </div>
            <div className="admin-pro-panel-sub">{new Date(item.published_at).toLocaleString()} · 最低序号 {item.min_code}</div>
            <div className="admin-pro-panel-sub" style={{ overflowWrap: 'anywhere' }}>{item.apk_url}</div>
          </div>
        )) : <p className="admin-pro-panel-sub">暂无管理版发布记录。首次发布后会自动显示在这里。</p>}
      </div>

      {/* 回滚：用旧版内容填表再发布；序号不能改回旧值，只能发更高序号的新版。 */}
      <div className="admin-pro-panel" id="opsx-app-rollback">
        <h3 className="admin-pro-panel-title">回滚</h3>
        <p className="admin-pro-panel-sub">点“用此版本填表”，会把该版本的内容（版本号、安装包地址、更新说明、强制策略）填进上方发布表单，序号自动填为当前序号 +1；确认后点对应的「确认发布」即完成回滚。不会删除任何历史记录。</p>
        <h4 style={{ fontSize: 13, margin: '0 0 6px' }}>主站 App</h4>
        {appReleases.length ? appReleases.slice(1, 6).map(item => (
          <div key={item.id} className="opsx-task-row">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>{item.version_name} · #{item.version_code}</div>
              <div className="admin-pro-panel-sub">{new Date(item.published_at).toLocaleString()}</div>
            </div>
            <button type="button" className="mini ghost" style={{ flexShrink: 0 }} onClick={() => prefillRollback(item, 'main')}>用此版本填表</button>
          </div>
        )) : <p className="admin-pro-panel-sub">暂无可回滚的主站旧版（至少发布两版后这里才有上一版）。</p>}
        <h4 style={{ fontSize: 13, margin: '12px 0 6px' }}>管理版 App</h4>
        {adminReleases.length ? adminReleases.slice(1, 6).map(item => (
          <div key={item.id} className="opsx-task-row">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>{item.version_name} · #{item.version_code}</div>
              <div className="admin-pro-panel-sub">{new Date(item.published_at).toLocaleString()}</div>
            </div>
            <button type="button" className="mini ghost" style={{ flexShrink: 0 }} onClick={() => prefillRollback(item, 'admin')}>用此版本填表</button>
          </div>
        )) : <p className="admin-pro-panel-sub">暂无可回滚的管理版旧版（至少发布两版后这里才有上一版）。</p>}
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">发新版的步骤</h3>
        <div style={{ fontSize: 13.5, lineHeight: 1.9 }}>
          <div>1. 先把新版安装包放好（替换网站里的安装包文件，或拿到新的直链）。</div>
          <div>2. 在「版本推送」里把版本号和版本序号一起改大，序号必须比现在的大。</div>
          <div>3. 学生版和管理版分别使用各自的发布按钮，发布后会生成对应版本记录。</div>
          <div>4. 想先自己验一遍：把序号临时再多加 1，打开自己的应用（装的得是旧一版）看弹不弹框；发布后立即生效并写入版本历史，序号改不回旧值，只能再发更高序号的版本。</div>
          <div>5. 重要版本可以打开强制更新，或把最低可用序号设成新版序号，老版本就必须更了。</div>
        </div>
      </div>
      <div id="opsx-app-ops">
        <AdminSoftwareOperations setMsg={setMsg} />
      </div>
    </div>
  );
}
