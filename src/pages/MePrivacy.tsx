import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import { withRetry } from '../lib/retry';
import { confirmDialog } from '../lib/dialog';
import { resolveApproximateRegion, resolveRegionByNetwork, revokeSharedRegion, saveSharedRegion } from '../lib/location';
import SettingsShell from '../components/SettingsShell';
import { RowSkeleton, useDelayedLoading } from '../components/fx/Skeleton';
import GlassSwitch from '../components/glass/GlassSwitch';
import { Switch } from '../components/liquid-glass/controls/Switch';

// 与编辑资料页隐私折叠栏同一批开关、同一张 profile_privacy 表（2026-11-07 从设置页拆成独立子页）。
const ROWS: [string, string][] = [
  ['show_avatar', '个人照片'], ['show_title', '社区荣誉'], ['show_name', '名字'], ['show_age', '年龄'],
  ['show_personality', '性格'], ['show_signature', '个性签名'], ['show_bio', '个人简介'],
  ['show_hobbies', '兴趣爱好'], ['show_game_profile', '游戏称号'], ['show_game_id', '游戏 ID'], ['show_contact', '联系方式'], ['show_social', '社交平台'],
];
const ALL_FLAGS = [...ROWS.map(([f]) => f), 'hide_love_wall_name'];

const locationButton: React.CSSProperties = {
  border: '1px solid var(--admin-border, #dbe2ea)', borderRadius: 10, padding: '10px 12px',
  background: 'var(--qz26-surface, #fff)', color: 'var(--qz26-ink, #243044)',
  fontSize: 13, fontWeight: 650, cursor: 'pointer',
};

export default function MePrivacy() {
  const uid = useAuth().session!.user.id;
  const [priv, setPriv] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState(false);
  const showPrivacySkeleton = useDelayedLoading(!loaded);
  const [status, setStatus] = useState('');
  const privRef = useRef<Record<string, boolean>>({});
  const [sharedLocation, setSharedLocation] = useState<string | null>(null);
  const [locationLoading, setLocationLoading] = useState(true);
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationInput, setLocationInput] = useState('');
  const [networkCandidate, setNetworkCandidate] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteRequest, setDeleteRequest] = useState<{ status: string; created_at: string; decision_note: string | null } | null>(null);

  useEffect(() => {
    let active = true;
    supabase.rpc('member_my_deletion_request').then(({ data, error }) => {
      if (active && !error && data) setDeleteRequest(data as { status: string; created_at: string; decision_note: string | null });
    });
    return () => { active = false; };
  }, [uid]);

  async function exportMyData() {
    setExportBusy(true); setExportStatus('');
    const { data, error } = await supabase.rpc('member_export_my_data');
    setExportBusy(false);
    if (error) { setExportStatus('导出失败：' + error.message); return; }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '我的班级数据-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
    setExportStatus('已导出。文件包含你的资料与投稿，请妥善保管，不要发给陌生人。');
  }

  async function requestDeletion() {
    const reason = deleteReason.trim();
    if (reason.length < 8) { setExportStatus('申请删除账号需要填写至少 8 个字的原因。'); return; }
    if (!(await confirmDialog('确定申请删除账号？管理员批准后账号将被删除且无法恢复。建议先点上面的「导出我的数据」留一份备份。', { danger: true, confirmText: '确认申请删除' }))) return;
    setDeleteBusy(true);
    const { data, error } = await supabase.rpc('member_request_account_deletion', { p_reason: reason });
    setDeleteBusy(false);
    if (error) { setExportStatus('提交失败：' + error.message); return; }
    const st = (data as { status?: string } | null)?.status;
    setExportStatus(st === 'already_pending' ? '你已有一条待处理的删除申请，管理员处理后会通知你。' : '删除申请已提交，管理员批准后账号将被删除。');
    const { data: mine } = await supabase.rpc('member_my_deletion_request');
    if (mine) setDeleteRequest(mine as { status: string; created_at: string; decision_note: string | null });
  }

  useEffect(() => {
    let active = true;
    // 收尾 stage 1 第 5 项：无行账号用 maybeSingle + 默认值初始化，
    // 首次拨开关即由 toggle 的 upsert 建行；以前 .single() 在无行时
    // 直接进“加载失败”分支，开关永远不可用。
    supabase.from('profile_privacy').select('*').eq('profile_id', uid).maybeSingle().then(({ data, error }) => {
      if (!active) return;
      if (error) { setStatus('隐私设置加载失败，请刷新重试'); return; }
      const next: Record<string, boolean> = {};
      if (data) {
        for (const f of ALL_FLAGS) next[f] = !!(data as Record<string, unknown>)[f];
        // 与编辑资料页一致：表白墙隐藏姓名缺省视为开启
        next.hide_love_wall_name = (data as Record<string, unknown>).hide_love_wall_name !== false;
      } else {
        for (const f of ALL_FLAGS) next[f] = false;
        next.hide_love_wall_name = true;
      }
      privRef.current = next; setPriv(next); setLoaded(true);
    });
    return () => { active = false; };
  }, [uid]);

  useEffect(() => {
    let active = true;
    supabase.rpc('get_my_shared_region')
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setLocationStatus('所在地区分享状态读取失败，请刷新重试。');
        } else {
          const row = Array.isArray(data) ? data[0] : null;
          setSharedLocation(row?.location_share_enabled && row.location ? row.location : null);
        }
        setLocationLoading(false);
      });
    return () => { active = false; };
  }, [uid]);

  async function toggle(flag: string) {
    if (!loaded) return;
    if (flag === 'show_game_id' && !privRef.current.show_game_profile) return;
    const prev = privRef.current;
    const next = { ...prev, [flag]: !prev[flag] };
    if (flag === 'show_game_profile' && !next.show_game_profile) next.show_game_id = false;
    privRef.current = next; setPriv(next);
    setStatus('保存中…');
    const payload = {
      show_avatar: !!next.show_avatar, show_name: !!next.show_name, show_age: !!next.show_age,
      show_personality: !!next.show_personality, show_signature: !!next.show_signature,
      show_bio: !!next.show_bio, show_hobbies: !!next.show_hobbies,
      show_contact: !!next.show_contact, show_social: !!next.show_social,
      show_title: !!next.show_title,
      show_game_profile: !!next.show_game_profile,
      show_game_id: !!next.show_game_profile && !!next.show_game_id,
      hide_love_wall_name: !!next.hide_love_wall_name,
    };
    // 收尾 stage 1 第 5 项：upsert（G-5 已补 pv_ins INSERT 策略），无行
    // 账号首次拨开关即建行；以前纯 update 在无行时影响 0 行却显示“已保存”。
    const { error } = await withRetry(() => supabase.from('profile_privacy').upsert({ profile_id: uid, ...payload }, { onConflict: 'profile_id' }));
    if (error) {
      // F5：保存失败回滚到翻转前的值，开关不停在未落库的状态。
      privRef.current = prev; setPriv(prev);
    }
    setStatus(error ? '保存失败：' + error.message : '已保存');
  }

  async function saveLocation(value: string) {
    setLocationBusy(true);
    setLocationStatus('正在保存…');
    try {
      const saved = await saveSharedRegion(value);
      setSharedLocation(saved);
      setLocationInput('');
      setLocationStatus('已保存。该地区仅超级管理员可见。');
    } catch (error) {
      setLocationStatus(error instanceof Error ? error.message : '保存失败，请稍后重试。');
    } finally {
      setLocationBusy(false);
    }
  }

  async function shareDeviceLocation() {
    setLocationBusy(true);
    setNetworkCandidate(null);
    setLocationStatus('正在定位并识别城市 / 地区…');
    try {
      const region = await resolveApproximateRegion(progress => {
        setLocationStatus(`正在定位…当前估算误差约 ${progress.totalErrorMeters} 米，达到 1000 米内才采用。`);
      });
      setLocationStatus('正在识别城市 / 地区…');
      const saved = await saveSharedRegion(region);
      setSharedLocation(saved);
      setLocationStatus('已保存。该地区仅超级管理员可见。');
    } catch (error) {
      setLocationStatus(error instanceof Error ? error.message : '获取失败，请手动填写城市或地区。');
    } finally {
      setLocationBusy(false);
    }
  }

  async function detectNetworkLocation() {
    setLocationBusy(true);
    setLocationStatus('正在用网络位置识别…');
    try {
      // 网络位置按上网地址估算，可能不准：先给本人看，确认了才保存。
      setNetworkCandidate(await resolveRegionByNetwork());
      setLocationStatus('请确认识别到的地区是否正确。');
    } catch (error) {
      setLocationStatus(error instanceof Error ? error.message : '网络位置识别失败，请手动填写城市或地区。');
    } finally {
      setLocationBusy(false);
    }
  }

  async function confirmNetworkLocation() {
    if (!networkCandidate) return;
    setLocationBusy(true);
    setLocationStatus('正在保存…');
    try {
      const saved = await saveSharedRegion(networkCandidate);
      setSharedLocation(saved);
      setNetworkCandidate(null);
      setLocationStatus('已保存。该地区仅超级管理员可见。');
    } catch (error) {
      setLocationStatus(error instanceof Error ? error.message : '保存失败，请稍后重试。');
    } finally {
      setLocationBusy(false);
    }
  }

  async function revokeLocation() {
    const confirmed = await confirmDialog('撤回后会立即删除已保存的城市 / 地区，管理员也将不再看到。确定撤回吗？', {
      danger: true, confirmText: '撤回并删除',
    });
    if (!confirmed) return;
    setLocationBusy(true);
    setLocationStatus('正在删除…');
    try {
      await revokeSharedRegion();
      setSharedLocation(null);
      setLocationStatus('已撤回，保存的地区已删除。');
    } catch (error) {
      setLocationStatus(error instanceof Error ? error.message : '撤回失败，请稍后重试。');
    } finally {
      setLocationBusy(false);
    }
  }

  const openCount = ROWS.filter(([f]) => priv[f]).length;

  return (
    <SettingsShell title="隐私设置">
      <p>哪些资料对其他成员公开，点一下开关就行{loaded ? `（${openCount}/${ROWS.length} 项公开）` : ''}</p>
      {showPrivacySkeleton ? <RowSkeleton count={4} /> : loaded ? ROWS.map(([flag, label], index) => {
        const idLocked = flag === 'show_game_id' && !priv.show_game_profile;
        const checked = flag === 'show_game_id' ? !!(priv.show_game_profile && priv.show_game_id) : !!priv[flag];
        return (
          <label key={flag} className="qz-sub-row" style={idLocked ? { opacity: 0.55 } : undefined}>
            <span>{label}{idLocked && <small style={{ display: 'block', fontSize: 11, opacity: 0.75 }}>先开启游戏称号公开</small>}</span>
            {/* 液态玻璃第二批：只换首屏第 1 行（个人照片）这 1 个开关；其余
                11 行仍用旧 GlassSwitch，避免同屏多个玻璃面超标。上游 Switch
                不画文字标签，行里的文字仍由外层 label 提供无障碍名称。 */}
            {index === 0
              ? <Switch checked={checked} disabled={!loaded || idLocked} onChange={() => void toggle(flag)} label="" />
              : <GlassSwitch checked={checked} disabled={!loaded || idLocked} onChange={() => void toggle(flag)} ariaLabel={label} />}
          </label>
        );
      }) : null}
      <div className="qz-settings-subsection">
        <p>表白墙：开启后，新发布的表白默认匿名；关闭后，新帖子显示你的昵称。只影响新帖子，老帖子保持原样。</p>
        <label className="qz-sub-row"><span>表白墙隐藏姓名</span>
          <GlassSwitch checked={priv.hide_love_wall_name !== false} disabled={!loaded} onChange={() => void toggle('hide_love_wall_name')} ariaLabel="表白墙隐藏姓名" />
        </label>
      </div>

      <div className="qz-settings-subsection" style={{ marginTop: 16 }}>
        <h3 style={{ margin: '0 0 7px', fontSize: 15 }}>所在地区分享</h3>
        <p style={{ margin: '0 0 10px', lineHeight: 1.7 }}>
          自愿分享城市 / 地区后，只有超级管理员能在后台成员管理中看到；普通成员看不到。这里只保存地区文字，不保存 GPS 坐标或街道门牌。
        </p>
        <div style={{ padding: 12, borderRadius: 12, border: '1px solid var(--qz26-border, #e4e8ee)', background: 'var(--qz26-surface, #fff)' }}>
          <div style={{ fontSize: 12, color: 'var(--qz26-muted, #697586)' }}>当前状态</div>
          <div style={{ marginTop: 4, fontSize: 14, fontWeight: 700, color: 'var(--qz26-ink, #243044)' }}>
            {locationLoading ? <span className="fx-skel-wrap" style={{ display: 'inline-block', width: 130, height: 15, verticalAlign: 'middle' }}><span className="fx-skel" style={{ display: 'block', width: '100%', height: '100%' }} /></span> : sharedLocation ? sharedLocation : '未分享所在地区'}
          </div>
        </div>
        {!sharedLocation && (
          <>
            <button type="button" style={{ ...locationButton, width: '100%', marginTop: 10 }}
              disabled={locationLoading || locationBusy} onClick={() => void shareDeviceLocation()}>
              {locationBusy ? '正在处理…' : '用设备定位获取并分享地区'}
            </button>
            {networkCandidate ? (
              <div style={{ marginTop: 10, padding: 12, borderRadius: 12, border: '1px solid var(--qz26-border, #e4e8ee)', background: 'var(--qz26-surface, #fff)' }}>
                <div style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--qz26-ink, #243044)' }}>
                  网络位置识别到：<b>{networkCandidate}</b>
                </div>
                <div style={{ marginTop: 3, fontSize: 12, color: 'var(--qz26-muted, #697586)' }}>
                  这是按上网地址估算的，可能不准。是你所在的地区吗？
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 9 }}>
                  <button type="button" style={{ ...locationButton, flex: 1 }}
                    disabled={locationBusy} onClick={() => void confirmNetworkLocation()}>
                    是，确认分享
                  </button>
                  <button type="button" style={{ ...locationButton, flex: '0 0 auto' }}
                    disabled={locationBusy} onClick={() => setNetworkCandidate(null)}>
                    不是
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" style={{ ...locationButton, width: '100%', marginTop: 8 }}
                disabled={locationLoading || locationBusy} onClick={() => void detectNetworkLocation()}>
                定位用不了？改用网络位置识别
              </button>
            )}
            <div style={{ marginTop: 10 }}>
              <label htmlFor="privacy-manual-region" style={{ display: 'block', fontSize: 12, fontWeight: 650, marginBottom: 6 }}>
                无法定位？也可以手动填写城市 / 地区
              </label>
              <input id="privacy-manual-region" value={locationInput} maxLength={80}
                onChange={event => setLocationInput(event.target.value)}
                placeholder="例如：四川省巴中市" autoComplete="off"
                style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10,
                  border: '1px solid var(--qz26-border, #dce2e9)', background: 'var(--qz26-surface, #fff)',
                  color: 'var(--qz26-ink, #243044)' }} />
              <button type="button" style={{ ...locationButton, width: '100%', marginTop: 8 }}
                disabled={locationBusy || locationInput.trim().length < 2}
                onClick={() => void saveLocation(locationInput)}>
                保存填写的地区
              </button>
            </div>
          </>
        )}
        {sharedLocation && (
          <button type="button" style={{ ...locationButton, marginTop: 10, borderColor: '#dc7777', color: '#a83f48' }}
            disabled={locationBusy} onClick={() => void revokeLocation()}>
            {locationBusy ? '正在处理…' : '撤回分享并删除地区'}
          </button>
        )}
        {locationStatus && <p role="status" style={{ margin: '9px 0 0', fontSize: 12, lineHeight: 1.6 }}>{locationStatus}</p>}
        <p style={{ margin: '8px 0 0', color: 'var(--qz26-muted, #7b8794)', fontSize: 11, lineHeight: 1.5 }}>
          设备定位会等估算误差不超过 1000 米才采用，坐标先粗化到约 1 公里级别，再由地区识别服务转换为镇级地区，网站只保存地区文字；网络位置识别按上网地址估算城市，误差可能超过 1000 米，结果会先让你确认。地区识别：BigDataCloud、<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>。
        </p>
      </div>
      <div className="qz-settings-subsection" style={{ marginTop: 16 }}>
        <h3 style={{ margin: '0 0 7px', fontSize: 15 }}>我的数据</h3>
        <p style={{ margin: '0 0 10px', lineHeight: 1.7 }}>
          你可以随时导出自己的资料与投稿（动态、表白、歌声、评论、心愿、申诉记录）。时光胶囊在开启时间前只导出标题与开启时间，内容开启后才能在站内查看。
        </p>
        <button type="button" style={{ ...locationButton, width: '100%' }} disabled={exportBusy} onClick={() => void exportMyData()}>
          {exportBusy ? '正在导出…' : '导出我的数据'}
        </button>
        <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--qz26-border, #e4e8ee)' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#a83f48' }}>申请删除账号</div>
          <p style={{ margin: '6px 0 10px', lineHeight: 1.7, fontSize: 13 }}>
            提交后进入管理员审批，批准后账号将被删除且无法恢复。删除前建议先导出一份数据备份。申请 14 天内未处理会自动过期。
          </p>
          {deleteRequest?.status === 'pending' ? (
            <p style={{ margin: 0, fontSize: 13 }}>你的删除申请已提交（{new Date(deleteRequest.created_at).toLocaleString()}），等待管理员处理。</p>
          ) : deleteRequest?.status === 'rejected' ? (
            <p style={{ margin: 0, fontSize: 13 }}>上次删除申请未被批准{deleteRequest.decision_note ? `：${deleteRequest.decision_note}` : ''}。如仍需删除，可以重新提交。</p>
          ) : null}
          {deleteRequest?.status !== 'pending' && (
            <>
              <textarea value={deleteReason} onChange={event => setDeleteReason(event.target.value)} rows={3} maxLength={300}
                placeholder="请简单说明删除原因（至少 8 个字）"
                style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--qz26-border, #dce2e9)', background: 'var(--qz26-surface, #fff)', color: 'var(--qz26-ink, #243044)' }} />
              <button type="button" style={{ ...locationButton, width: '100%', marginTop: 8, borderColor: '#dc7777', color: '#a83f48' }}
                disabled={deleteBusy} onClick={() => void requestDeletion()}>
                {deleteBusy ? '正在提交…' : '申请删除账号'}
              </button>
            </>
          )}
        </div>
        {exportStatus && <p role="status" style={{ margin: '9px 0 0', fontSize: 12, lineHeight: 1.6 }}>{exportStatus}</p>}
      </div>
      {status && <p role="status">{status}</p>}
    </SettingsShell>
  );
}
