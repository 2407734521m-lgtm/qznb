import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { confirmDialog } from '../lib/dialog';
import {
  NATIVE_APP_SETTINGS_KEYS,
  formatFileSize,
  normalizeSha256,
  validateNativeReleaseForm,
  type NativeAppRelease,
} from '../lib/nativeAppRelease';

// Android 原生版（Compose）发布管理：与「应用管理」主站/管理版两栏同款写法，
// 再加原生线独有的两项——APK 的 SHA-256 与文件大小，供客户端安装前校验。
// 发布调 admin_publish_native_app_release()、历史调
// admin_list_native_app_releases()；权限由函数内的 my_role() 检查，
// 前端只做展示与调用，不写死管理员名单。
// 注意：不要在这里发测试发布——一次发布就会写 native_app_releases 表与
// 8 个 native_app_* 镜像键。真实发布等正式签名 APK 就绪后再做。
export default function AdminNativeAppCenter({ setMsg }: { setMsg: (s: string) => void }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [releases, setReleases] = useState<NativeAppRelease[]>([]);
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data } = await supabase.from('site_settings').select('key, value').in('key', [...NATIVE_APP_SETTINGS_KEYS]);
    const o: Record<string, string> = {};
    (data ?? []).forEach((x: any) => { o[x.key] = x.value; });
    setVals(o);
    setSaved(o);
    const { data: history, error: historyError } = await (supabase as any).rpc('admin_list_native_app_releases');
    if (!historyError) setReleases(Array.isArray(history) ? history as NativeAppRelease[] : []);
  }
  useEffect(() => { void load(); }, []);

  // 回滚：本站没有“把序号改回旧值”的接口，回滚 = 用旧版内容（安装包地址、
  // 更新说明、强制策略、SHA-256、文件大小）填好发布表单，序号自动取当前
  // 序号 +1，再走正常发布流程。历史记录本身不删除。
  function prefillRollback(release: NativeAppRelease) {
    const currentCode = Number(saved.native_app_version_code || 0) || 0;
    setVals(prev => ({
      ...prev,
      native_app_version_name: release.version_name,
      native_app_version_code: String(currentCode + 1),
      native_app_apk_url: release.apk_url,
      native_app_update_notes: release.update_notes,
      native_app_force_update: String(release.force_update),
      native_app_min_code: String(release.min_code),
      native_app_sha256: release.apk_sha256,
      native_app_file_size: String(release.file_size_bytes),
    }));
    setMsg('已用 ' + release.version_name + '（#' + release.version_code + '）的内容填好原生版发布表单，序号已自动填为 ' + (currentCode + 1)
      + '。确认无误后点「确认发布原生版」即可回滚到该版本内容。');
  }

  async function publishRelease() {
    const currentCode = Number(saved.native_app_version_code || 0) || 0;
    const formError = validateNativeReleaseForm({
      versionName: vals.native_app_version_name ?? '',
      versionCodeText: vals.native_app_version_code ?? '',
      apkUrl: vals.native_app_apk_url ?? '',
      updateNotes: vals.native_app_update_notes ?? '',
      forceUpdate: vals.native_app_force_update === 'true',
      minCodeText: vals.native_app_min_code ?? '',
      apkSha256: vals.native_app_sha256 ?? '',
      fileSizeText: vals.native_app_file_size ?? '',
    }, currentCode);
    if (formError) { setMsg(formError); return; }
    const name = (vals.native_app_version_name ?? '').trim();
    const code = Number((vals.native_app_version_code ?? '').trim());
    const url = (vals.native_app_apk_url ?? '').trim();
    const notes = vals.native_app_update_notes ?? '';
    const minCode = Number((vals.native_app_min_code ?? '').trim());
    const sha256 = normalizeSha256(vals.native_app_sha256 ?? '');
    const fileSize = Number((vals.native_app_file_size ?? '').trim());
    setBusy(true);
    try {
      const { error } = await (supabase as any).rpc('admin_publish_native_app_release', {
        p_version_name: name,
        p_version_code: code,
        p_apk_url: url,
        p_update_notes: notes,
        p_force_update: vals.native_app_force_update === 'true',
        p_min_code: minCode,
        p_apk_sha256: sha256,
        p_file_size_bytes: fileSize,
      });
      if (error) throw error;
      setMsg('已发布原生版 ' + name + '，原生 App 下次启动或切回前台时会检查更新。');
      await load();
    } catch (error) {
      setMsg('原生版发布失败：' + (adminErrorMessage(error, '请稍后重试。')));
    } finally {
      setBusy(false);
    }
  }

  const draftForce = vals.native_app_force_update === 'true';
  const savedCode = Number(saved.native_app_version_code || 0) || 0;
  const savedUrl = (saved.native_app_apk_url ?? '').trim();
  const savedSha = (saved.native_app_sha256 ?? '').trim();
  const savedSize = Number(saved.native_app_file_size || 0) || 0;

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <h3 className="admin-pro-panel-title" style={{ margin: 0 }}>原生版 · 线上状态</h3>
          <button className="mini ghost" onClick={() => void load()}>刷新</button>
        </div>
        <dl className="admin-pro-detail-list">
          <div className="admin-pro-detail-row"><span>线上最新版本</span><span><b>{saved.native_app_version_name || '（未设置）'}</b>（序号 {savedCode || '0'}）</span></div>
          <div className="admin-pro-detail-row"><span>强制更新</span><span>{saved.native_app_force_update === 'true' ? '开（所有旧版必须更新）' : '关'}</span></div>
          <div className="admin-pro-detail-row"><span>最低可用序号</span><span>{saved.native_app_min_code && saved.native_app_min_code !== '0' ? `${saved.native_app_min_code}（低于它的版本打开就必须更新）` : '不限'}</span></div>
          <div className="admin-pro-detail-row"><span>下载地址</span><span>{savedUrl || '（未设置）'}</span></div>
          <div className="admin-pro-detail-row"><span>SHA-256</span><span style={{ overflowWrap: 'anywhere' }}>{savedSha || '（未设置）'}</span></div>
          <div className="admin-pro-detail-row"><span>文件大小</span><span>{savedSize > 0 ? `${formatFileSize(savedSize)}（${savedSize} 字节）` : '（未设置）'}</span></div>
        </dl>
        {savedCode === 0 && (
          <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>尚未发布过原生版，原生 App 不会收到更新提示。第一次发布请用正式签名 APK 的真实 SHA-256 与文件大小，不要发测试版本。</p>
        )}
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">版本推送 · 原生版</h3>
        <p className="admin-pro-panel-sub">原生 App 打开时拿自己的序号和这里比：这里更大就弹更新框；安装前还会用 SHA-256 与文件大小校验下载到的安装包。填写完成后点击下方「确认发布原生版」，系统会保存并生成版本记录。</p>
        <div className="admin-pro-field">
          <label htmlFor="nac-version-name">最新版本号（如 1.0）</label>
          <input id="nac-version-name" value={vals.native_app_version_name ?? ''} onChange={e => setVals({ ...vals, native_app_version_name: e.target.value })} placeholder="1.0" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="nac-version-code">版本序号（整数，必须比上一版大，推送只认序号）</label>
          <input id="nac-version-code" value={vals.native_app_version_code ?? ''} inputMode="numeric" onChange={e => setVals({ ...vals, native_app_version_code: e.target.value.replace(/[^0-9]/g, '') })} placeholder="1" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="nac-apk-url">安装包下载地址（HTTPS）</label>
          <input id="nac-apk-url" value={vals.native_app_apk_url ?? ''} onChange={e => setVals({ ...vals, native_app_apk_url: e.target.value })} placeholder="https://qianzhi.pw/app/qingchun-dangan-native.apk" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="nac-update-notes">更新说明（显示在更新框里，可多行）</label>
          <textarea id="nac-update-notes" value={vals.native_app_update_notes ?? ''} onChange={e => setVals({ ...vals, native_app_update_notes: e.target.value })} rows={5} style={{ width: '100%', marginBottom: 8 }} placeholder={'比如：\n新增了……\n修复了……'} />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="nac-min-code">最低可用序号（低于它的应用打开就必须更新，填 0 表示不限）</label>
          <input id="nac-min-code" value={vals.native_app_min_code ?? ''} inputMode="numeric" onChange={e => setVals({ ...vals, native_app_min_code: e.target.value.replace(/[^0-9]/g, '') })} placeholder="0" />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="nac-sha256">SHA-256（64 位十六进制，安装前校验用）</label>
          <input id="nac-sha256" value={vals.native_app_sha256 ?? ''} onChange={e => setVals({ ...vals, native_app_sha256: e.target.value.trim() })} placeholder="64 位十六进制，如 a1b2……（共 64 位）" style={{ fontFamily: 'monospace' }} />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="nac-file-size">文件大小（字节，必须大于 0）</label>
          <input id="nac-file-size" value={vals.native_app_file_size ?? ''} inputMode="numeric" onChange={e => setVals({ ...vals, native_app_file_size: e.target.value.replace(/[^0-9]/g, '') })} placeholder="如 17825792" />
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 13.5 }}>强制更新（所有旧版都不能忽略）</span>
          <button className={'mini' + (draftForce ? '' : ' ghost')}
            onClick={async () => {
              const next = draftForce ? 'false' : 'true';
              if (next === 'true' && !(await confirmDialog('开启强制更新后，所有旧版原生 App 一打开就被更新框挡住，只能更新、不能忽略。确定开启？', { confirmText: '确认开启', danger: true }))) return;
              setVals({ ...vals, native_app_force_update: next });
            }}>
            {draftForce ? '开' : '关'}
          </button>
        </div>
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">发布此版本</h3>
        <p className="admin-pro-panel-sub">版本号、序号、安装包地址、更新说明、强制更新配置、SHA-256 与文件大小会作为一次完整发布保存，并写入版本历史。发布后只向原生版 App 成员推送。</p>
        <button className="mini" disabled={busy} onClick={() => void publishRelease()}>{busy ? '发布中…' : '确认发布原生版'}</button>
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">原生版发布历史</h3>
        {releases.length ? releases.slice(0, 10).map(item => (
          <div key={item.id} style={{ padding: '9px 0', borderBottom: '1px solid rgba(0,0,0,.08)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong>{item.version_name} · #{item.version_code}</strong>
              <span className="admin-pro-panel-sub" style={{ flexShrink: 0, margin: 0 }}>{item.force_update ? '强制更新' : '普通更新'}</span>
            </div>
            <div className="admin-pro-panel-sub">{new Date(item.published_at).toLocaleString()} · 最低序号 {item.min_code} · {formatFileSize(item.file_size_bytes)}</div>
            <div className="admin-pro-panel-sub" style={{ overflowWrap: 'anywhere' }}>{item.apk_url}</div>
            <div className="admin-pro-panel-sub" style={{ overflowWrap: 'anywhere', fontFamily: 'monospace', fontSize: 11.5 }}>SHA-256：{item.apk_sha256}</div>
            {item.update_notes && <div className="admin-pro-panel-sub" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{item.update_notes}</div>}
          </div>
        )) : <p className="admin-pro-panel-sub">暂无原生版发布记录。首次发布后会自动显示在这里。</p>}
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">回滚</h3>
        <p className="admin-pro-panel-sub">点“用此版本填表”，会把该版本的内容（版本号、安装包地址、更新说明、强制策略、SHA-256、文件大小）填进上方发布表单，序号自动填为当前序号 +1；确认后点「确认发布原生版」即完成回滚。不会删除任何历史记录。</p>
        {releases.length ? releases.slice(1, 6).map(item => (
          <div key={item.id} className="opsx-task-row">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>{item.version_name} · #{item.version_code}</div>
              <div className="admin-pro-panel-sub">{new Date(item.published_at).toLocaleString()}</div>
            </div>
            <button type="button" className="mini ghost" style={{ flexShrink: 0 }} onClick={() => prefillRollback(item)}>用此版本填表</button>
          </div>
        )) : <p className="admin-pro-panel-sub">暂无可回滚的原生版旧版（至少发布两版后这里才有上一版）。</p>}
      </div>

      <div className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">发新版的步骤</h3>
        <div style={{ fontSize: 13.5, lineHeight: 1.9 }}>
          <div>1. 先拿到正式签名 APK 并放好下载地址（替换网站里的安装包文件，或拿到新的直链）。</div>
          <div>2. 在本机算出它的 SHA-256 与文件大小（字节数），原样填进上面两项，填错会导致客户端校验失败、装不上。</div>
          <div>3. 在上面把版本号和版本序号一起改大，序号必须比现在的大。</div>
          <div>4. 发布后立即生效并写入版本历史，序号改不回旧值，只能再发更高序号的版本。</div>
          <div>5. 重要版本可以打开强制更新，或把最低可用序号设成新版序号，老版本就必须更了。</div>
        </div>
      </div>
    </div>
  );
}
