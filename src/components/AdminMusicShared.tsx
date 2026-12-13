import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { confirmDialog } from '../lib/dialog';
import AdminStatCard from './admin-pro/AdminStatCard';

/**
 * 音乐共享账号：管理员扫码绑定自己的五平台账号，
 * 供未绑自己账号的用户搜歌、试听。下载不走共享账号。
 * 接口在 radio worker（/api/shared/*），带本站 Supabase 登录令牌调用，
 * 管理员身份由服务端校验，前端不保存任何平台登录凭据。
 */

const API_BASE = 'https://radio.qianzhi.pw';
const POLL_MS = 2000;
// 二维码最长等 5 分钟，超时按已过期处理，避免无限轮询。
const QR_MAX_WAIT_MS = 5 * 60 * 1000;
// 轮询连续失败几次后停下报错（单次网络抖动不打断扫码）。
const POLL_MAX_FAILURES = 5;

type ProviderStatus = {
  provider: string;
  label?: string | null;
  bound: boolean;
  nickname?: string | null;
  avatar?: string | null;
  accountId?: string | number | null;
  enabled: boolean;
  usageSearch?: number | null;
  usagePreview?: number | null;
  boundAt?: string | null;
  lastUsedAt?: string | null;
};

type QrPhase = 'loading' | 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'error';

type QrSession = {
  provider: string;
  img: string;
  phase: QrPhase;
  message: string;
};

// 平台展示顺序与中文名兜底（优先用服务端返回的 label，id 以服务端为准）。
const PROVIDER_ORDER: Record<string, number> = {
  netease: 0, kugou: 1, qq: 2, qqmusic: 2, qishui: 3, bodian: 4, kuwo: 4,
};
const PROVIDER_LABELS: Record<string, string> = {
  netease: '网易云音乐',
  kugou: '酷狗音乐',
  qq: 'QQ 音乐',
  qqmusic: 'QQ 音乐',
  qishui: '汽水音乐',
  bodian: '波点音乐',
  kuwo: '波点音乐',
};

function labelOf(p: ProviderStatus): string {
  return p.label?.trim() || PROVIDER_LABELS[p.provider] || p.provider;
}

function fmtTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

function qrImageSrc(img: string): string {
  const value = img.trim();
  if (value.startsWith('data:') || value.startsWith('http://') || value.startsWith('https://')) return value;
  // 服务端若只回裸 base64，按 PNG 补上前缀。
  return `data:image/png;base64,${value}`;
}

// zero-locker 的“平台—账号卡片—掩码显示”版式（只借版式，不搬其 Prisma/Neon 后端与 BetterAuth）。
// 凭证详情只显示掩码后的账号 ID，密码/Token 永不明文展示、不进前端日志。
function maskAccountId(value: string | number | null | undefined): string {
  if (value == null) return '未提供';
  const text = String(value).trim();
  if (!text) return '未提供';
  if (text.length <= 4) return '••••';
  return text.slice(0, 2) + '••••' + text.slice(-2);
}

async function api<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('登录已失效，请重新登录后台后再试。');
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('连不上音乐服务，请检查网络后重试。');
  }
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string; message?: string })
    | null;
  if (!res.ok) {
    const serverText = data?.error || data?.message || '';
    // 服务端中文提示直接用；英文/代码类提示换成人话，不把原样甩给管理员。
    if (/[一-鿿]/.test(serverText)) throw new Error(serverText);
    if (res.status === 401) throw new Error('登录已失效，请重新登录后台后再试。');
    if (res.status === 403) throw new Error('没有权限操作共享账号，请确认当前是管理员账号。');
    if (res.status === 404) throw new Error('共享账号接口还没上线或地址不对，请稍后再试。');
    if (res.status >= 500) throw new Error('音乐服务暂时忙不过来，请稍后重试。');
    throw new Error('操作没成功，请稍后重试。');
  }
  if (!data) throw new Error('音乐服务返回的数据看不懂，请稍后重试。');
  return data;
}

const primaryBtn: React.CSSProperties = {
  border: 'none', borderRadius: 999, padding: '9px 18px', minHeight: 40,
  fontSize: 13.5, fontWeight: 650, color: '#fff', cursor: 'pointer',
  background: 'linear-gradient(135deg,#de8f3e,#bf671f)',
  boxShadow: '0 6px 16px rgba(191,103,31,.28)',
};
const ghostBtn: React.CSSProperties = {
  border: '1px solid #e2e8f0', borderRadius: 999,
  padding: '9px 16px', minHeight: 40, fontSize: 13.5,
  background: '#ffffff', color: '#2b2113', cursor: 'pointer',
};
const dangerBtn: React.CSSProperties = {
  ...ghostBtn, borderColor: 'rgba(176,64,79,.4)', color: '#b0404f',
};
const disabledStyle: React.CSSProperties = { opacity: 0.55, cursor: 'not-allowed' };

export default function AdminMusicShared({ setMsg }: { setMsg: (s: string) => void }) {
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState('');
  // 每个平台当前在跑的动作（toggle / unlink / qr），防重复点击。
  const [busy, setBusy] = useState<Record<string, string>>({});
  // 同一时刻只保留一个扫码会话：切到别的平台生成二维码时，旧的轮询先停掉。
  const [qr, setQr] = useState<QrSession | null>(null);
  // 凭证详情抽屉：同一时刻只展开一个平台的卡片。
  const [drawerProvider, setDrawerProvider] = useState<string | null>(null);

  const aliveRef = useRef(true);
  const pollTimerRef = useRef<number | null>(null);
  // 轮询代次：停轮询/切平台/卸载时递增，迟到的响应直接丢弃。
  const pollGenRef = useRef(0);

  const stopPolling = useCallback(() => {
    pollGenRef.current += 1;
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<{ providers: ProviderStatus[] }>('/api/shared/status');
      if (!aliveRef.current) return;
      const list = Array.isArray(data.providers) ? data.providers : [];
      setProviders([...list].sort(
        (a, b) => (PROVIDER_ORDER[a.provider] ?? 99) - (PROVIDER_ORDER[b.provider] ?? 99),
      ));
      setLoadErr('');
    } catch (error) {
      if (!aliveRef.current) return;
      setLoadErr(error instanceof Error ? error.message : '读取共享账号状态失败，请稍后重试。');
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void load();
    return () => {
      aliveRef.current = false;
      stopPolling();
    };
  }, [load, stopPolling]);

  function setBusyFor(provider: string, action: string | null) {
    setBusy(prev => {
      const next = { ...prev };
      if (action) next[provider] = action;
      else delete next[provider];
      return next;
    });
  }

  async function startQr(p: ProviderStatus) {
    stopPolling();
    const gen = pollGenRef.current;
    setBusyFor(p.provider, 'qr');
    setQr({ provider: p.provider, img: '', phase: 'loading', message: '正在生成二维码…' });
    try {
      const { key } = await api<{ provider: string; key: string }>('/api/shared/qr/key', { provider: p.provider });
      if (!aliveRef.current || gen !== pollGenRef.current) return;
      const { img } = await api<{ provider: string; img: string }>('/api/shared/qr/create', { provider: p.provider, key });
      if (!aliveRef.current || gen !== pollGenRef.current) return;
      if (!img) throw new Error('二维码没生成出来，请重新生成。');
      setQr({
        provider: p.provider, img: qrImageSrc(img), phase: 'waiting',
        message: `请用${labelOf(p)} App 扫码，并在手机上确认登录。`,
      });
      const startedAt = Date.now();
      let failures = 0;
      let checking = false;
      pollTimerRef.current = window.setInterval(() => {
        if (checking || gen !== pollGenRef.current) return;
        if (Date.now() - startedAt > QR_MAX_WAIT_MS) {
          stopPolling();
          if (aliveRef.current) {
            setQr(prev => (prev?.provider === p.provider
              ? { ...prev, phase: 'expired', message: '二维码已过期，请重新生成。' }
              : prev));
          }
          return;
        }
        checking = true;
        void (async () => {
          try {
            const result = await api<{
              provider: string;
              state: 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'error';
              message?: string;
              nickname?: string;
            }>('/api/shared/qr/check', { provider: p.provider, key });
            if (!aliveRef.current || gen !== pollGenRef.current) return;
            failures = 0;
            if (result.state === 'waiting') {
              setQr(prev => (prev?.provider === p.provider && prev.phase !== 'waiting'
                ? { ...prev, phase: 'waiting', message: `请用${labelOf(p)} App 扫码，并在手机上确认登录。` }
                : prev));
            } else if (result.state === 'scanned') {
              setQr(prev => (prev?.provider === p.provider
                ? { ...prev, phase: 'scanned', message: '已扫码，请在手机上点确认登录。' }
                : prev));
            } else if (result.state === 'confirmed') {
              stopPolling();
              setQr(prev => (prev?.provider === p.provider
                ? {
                  ...prev, phase: 'confirmed',
                  message: result.nickname ? `已绑定：${result.nickname}` : '已绑定成功。',
                }
                : prev));
              setMsg(`${labelOf(p)}共享账号已绑定${result.nickname ? `（${result.nickname}）` : ''}。`);
              await load();
            } else if (result.state === 'expired') {
              stopPolling();
              setQr(prev => (prev?.provider === p.provider
                ? { ...prev, phase: 'expired', message: '二维码已过期，请重新生成。' }
                : prev));
            } else {
              stopPolling();
              const text = result.message && /[一-鿿]/.test(result.message)
                ? result.message
                : '扫码登录没成功，请重新生成二维码再试。';
              setQr(prev => (prev?.provider === p.provider
                ? { ...prev, phase: 'error', message: text }
                : prev));
            }
          } catch {
            failures += 1;
            if (failures >= POLL_MAX_FAILURES && aliveRef.current && gen === pollGenRef.current) {
              stopPolling();
              setQr(prev => (prev?.provider === p.provider
                ? { ...prev, phase: 'error', message: '扫码状态查不到了（网络或服务异常），请重新生成二维码。' }
                : prev));
            }
          } finally {
            checking = false;
          }
        })();
      }, POLL_MS);
    } catch (error) {
      if (!aliveRef.current || gen !== pollGenRef.current) return;
      const text = error instanceof Error ? error.message : '二维码生成失败，请稍后重试。';
      setQr({ provider: p.provider, img: '', phase: 'error', message: text });
      setMsg(text);
    } finally {
      if (aliveRef.current) setBusyFor(p.provider, null);
    }
  }

  function cancelQr() {
    stopPolling();
    setQr(null);
  }

  async function toggle(p: ProviderStatus) {
    const next = !p.enabled;
    setBusyFor(p.provider, 'toggle');
    try {
      const result = await api<{ ok: boolean; provider: string; enabled: boolean }>(
        '/api/shared/toggle', { provider: p.provider, enabled: next },
      );
      if (!aliveRef.current) return;
      setProviders(prev => prev.map(item => (item.provider === p.provider
        ? { ...item, enabled: result.enabled }
        : item)));
      setMsg(result.enabled
        ? `${labelOf(p)}共享账号已启用，大家搜歌试听时会用到它。`
        : `${labelOf(p)}共享账号已停用，大家将不能再用它搜歌试听。`);
    } catch (error) {
      if (aliveRef.current) setMsg(error instanceof Error ? error.message : '开关没保存成功，请稍后重试。');
    } finally {
      if (aliveRef.current) setBusyFor(p.provider, null);
    }
  }

  async function unlink(p: ProviderStatus) {
    const ok = await confirmDialog(
      `解绑${labelOf(p)}共享账号${p.nickname ? `（${p.nickname}）` : ''}？解绑后，未绑自己账号的用户将不能再用它搜歌试听。之后可以重新扫码绑定。`,
      { confirmText: '确认解绑', danger: true },
    );
    if (!ok || !aliveRef.current) return;
    setBusyFor(p.provider, 'unlink');
    try {
      await api<{ ok: boolean; provider: string }>('/api/shared/unlink', { provider: p.provider });
      if (!aliveRef.current) return;
      if (qr?.provider === p.provider) cancelQr();
      setMsg(`${labelOf(p)}共享账号已解绑。`);
      await load();
    } catch (error) {
      if (aliveRef.current) setMsg(error instanceof Error ? error.message : '解绑没成功，请稍后重试。');
    } finally {
      if (aliveRef.current) setBusyFor(p.provider, null);
    }
  }

  return (
    <div style={{ boxSizing: 'border-box', maxWidth: '100%', display: 'grid', gap: 12 }}>
      <div className="admin-pro-panel">
        <h2 className="admin-pro-panel-title">音乐共享账号</h2>
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>
          共享账号只供大家搜歌试听，下载仍需登录本站且只下免费完整版。
          绑定时用你自己的平台账号扫码：点「生成二维码」，再用对应平台的 App 扫码确认。
          每个平台绑一个账号即可，停用或解绑后大家就用不了这个平台的共享搜歌试听。
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          <button type="button" style={ghostBtn} disabled={loading} onClick={() => { setMsg(''); void load(); }}>
            {loading ? '正在刷新…' : '刷新状态'}
          </button>
        </div>
        {!loading && providers.length > 0 && (
          <div className="admin-pro-stat-grid" style={{ marginTop: 12 }} aria-label="共享账号汇总">
            <AdminStatCard label="已绑定平台" value={`${providers.filter(p => p.bound).length} / ${providers.length}`} hint="五平台共享账号，按平台分组管理" />
            <AdminStatCard label="启用中" value={`${providers.filter(p => p.bound && p.enabled).length} 个`} hint="停用的平台不参与搜歌试听" />
          </div>
        )}
      </div>

      {loading && providers.length === 0 && (
        <div className="admin-pro-panel"><p className="admin-pro-panel-sub" style={{ margin: 0 }}>正在读取共享账号状态…</p></div>
      )}
      {!loading && loadErr && (
        <div className="admin-pro-panel">
          <p className="admin-pro-panel-sub" style={{ margin: 0, color: '#b0404f' }}>{loadErr}</p>
          <div style={{ marginTop: 10 }}>
            <button type="button" style={{ ...primaryBtn }} onClick={() => void load()}>重新读取</button>
          </div>
        </div>
      )}
      {!loading && !loadErr && providers.length === 0 && (
        <div className="admin-pro-panel"><p className="admin-pro-panel-sub" style={{ margin: 0 }}>服务端还没有返回可绑定的平台，请稍后刷新再看。</p></div>
      )}

      <div style={{
        display: 'grid', gap: 12,
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
      }}>
        {providers.map(p => {
          const action = busy[p.provider];
          const qrHere = qr?.provider === p.provider ? qr : null;
          const qrActive = qrHere !== null
            && (qrHere.phase === 'loading' || qrHere.phase === 'waiting' || qrHere.phase === 'scanned');
          return (
            <section key={p.provider} className="admin-pro-panel" style={{ marginBottom: 0, boxSizing: 'border-box', minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h3 className="admin-pro-panel-title" style={{ margin: 0, flex: '1 1 auto', minWidth: 0 }}>{labelOf(p)}</h3>
                <span className={'admin-pro-status-pill ' + (p.bound ? (p.enabled ? 'is-healthy' : 'is-waiting') : 'is-error')}>
                  {p.bound ? (p.enabled ? '已绑定 · 启用中' : '已绑定 · 已停用') : '未绑定'}
                </span>
              </div>

              {p.bound ? (
                <div style={{ marginTop: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    {p.avatar ? (
                      <img
                        src={p.avatar}
                        alt=""
                        width={44}
                        height={44}
                        referrerPolicy="no-referrer"
                        style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover', flex: '0 0 auto' }}
                      />
                    ) : (
                      <span aria-hidden="true" style={{
                        width: 44, height: 44, borderRadius: '50%', flex: '0 0 auto',
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        background: 'linear-gradient(135deg,#de8f3e,#bf671f)', color: '#fff',
                        fontSize: 17, fontWeight: 700,
                      }}>
                        {(p.nickname || labelOf(p)).slice(0, 1)}
                      </span>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 700, overflowWrap: 'anywhere' }}>
                        {p.nickname || '（平台未返回昵称）'}
                      </div>
                      <div className="admin-pro-panel-sub">绑定于 {fmtTime(p.boundAt)}</div>
                    </div>
                  </div>
                  <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>
                    用量：搜歌 {p.usageSearch ?? 0} 次 · 试听 {p.usagePreview ?? 0} 次
                    <br />
                    最近使用：{fmtTime(p.lastUsedAt)}
                  </p>
                </div>
              ) : (
                <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>
                  还没绑定。生成二维码后，用你自己的{labelOf(p)}账号扫码即可。
                </p>
              )}

              <div style={{
                display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 14,
              }}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={p.enabled}
                  aria-label={`${labelOf(p)}共享账号启用开关`}
                  className={`admin-setting-switch ${p.enabled && p.bound ? 'is-on' : ''}`}
                  disabled={!p.bound || action === 'toggle'}
                  title={p.bound ? undefined : '先绑定账号，才能启用'}
                  style={!p.bound ? disabledStyle : undefined}
                  onClick={() => void toggle(p)}
                >
                  <span className="admin-setting-switch-track"><i /></span>
                  <span>
                    {!p.bound ? '未绑定' : action === 'toggle' ? '保存中…' : p.enabled ? '已启用' : '已停用'}
                  </span>
                </button>
                {!qrActive && (
                  <button
                    type="button"
                    style={{ ...primaryBtn, ...(action === 'qr' ? disabledStyle : null) }}
                    disabled={action === 'qr'}
                    onClick={() => void startQr(p)}
                  >
                    {action === 'qr' ? '正在生成…' : p.bound ? '重新绑定' : '生成二维码'}
                  </button>
                )}
                {p.bound && !qrActive && (
                  <button
                    type="button"
                    style={{ ...dangerBtn, ...(action === 'unlink' ? disabledStyle : null) }}
                    disabled={action === 'unlink'}
                    onClick={() => void unlink(p)}
                  >
                    {action === 'unlink' ? '正在解绑…' : '解绑'}
                  </button>
                )}
                <button
                  type="button"
                  style={ghostBtn}
                  aria-expanded={drawerProvider === p.provider}
                  onClick={() => setDrawerProvider(drawerProvider === p.provider ? null : p.provider)}
                >
                  {drawerProvider === p.provider ? '收起凭证详情' : '凭证详情'}
                </button>
              </div>

              {/* 凭证详情抽屉：掩码显示，密码/Token 永不展示。 */}
              {drawerProvider === p.provider && (
                <dl className="admin-pro-detail-list" style={{ marginTop: 14 }}>
                  <div className="admin-pro-detail-row"><span>平台</span><span>{labelOf(p)}</span></div>
                  <div className="admin-pro-detail-row"><span>账号 ID（掩码）</span><span>{p.bound ? maskAccountId(p.accountId) : '未绑定'}</span></div>
                  <div className="admin-pro-detail-row"><span>账号昵称</span><span>{p.nickname || '（平台未返回昵称）'}</span></div>
                  <div className="admin-pro-detail-row"><span>绑定时间</span><span>{fmtTime(p.boundAt)}</span></div>
                  <div className="admin-pro-detail-row"><span>最近使用</span><span>{fmtTime(p.lastUsedAt)}</span></div>
                  <div className="admin-pro-detail-row"><span>用量</span><span>搜歌 {p.usageSearch ?? 0} 次 · 试听 {p.usagePreview ?? 0} 次</span></div>
                  <div className="admin-pro-detail-row"><span>双重验证（2FA）</span><span>平台未返回 2FA 状态，这里不作推断；以各平台 App 内设置为准。</span></div>
                  <div className="admin-pro-detail-row"><span>安全说明</span><span>共享账号凭证由服务端加密存储、经 Worker 代理使用；密码与 Token 永不明文展示，也不写入前端日志。</span></div>
                </dl>
              )}

              {qrHere && (
                <div style={{
                  marginTop: 14, padding: 14, borderRadius: 14, textAlign: 'center',
                  border: '1px solid #e2e8f0',
                  background: '#f8fafc',
                  boxSizing: 'border-box', maxWidth: '100%',
                }}>
                  {qrHere.img && qrHere.phase !== 'confirmed' && (
                    <img
                      src={qrHere.img}
                      alt={`${labelOf(p)}登录二维码`}
                      width={220}
                      height={220}
                      style={{
                        width: 'min(220px, 100%)', height: 'auto', aspectRatio: '1',
                        borderRadius: 12, background: '#fff', padding: 8,
                        boxSizing: 'border-box',
                        opacity: qrHere.phase === 'expired' || qrHere.phase === 'error' ? 0.35 : 1,
                      }}
                    />
                  )}
                  <p
                    role="status"
                    aria-live="polite"
                    style={{
                      margin: qrHere.img && qrHere.phase !== 'confirmed' ? '10px 0 0' : 0,
                      fontSize: 13.5, lineHeight: 1.6,
                      color: qrHere.phase === 'confirmed'
                        ? '#2e7d32'
                        : qrHere.phase === 'expired' || qrHere.phase === 'error'
                          ? '#b0404f'
                          : '#7a6a55',
                    }}
                  >
                    {qrHere.phase === 'waiting' && '等待扫码：'}
                    {qrHere.message}
                  </p>
                  <div style={{
                    display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 12,
                  }}>
                    {(qrHere.phase === 'expired' || qrHere.phase === 'error') && (
                      <button
                        type="button"
                        style={{ ...primaryBtn, ...(action === 'qr' ? disabledStyle : null) }}
                        disabled={action === 'qr'}
                        onClick={() => void startQr(p)}
                      >
                        重新生成二维码
                      </button>
                    )}
                    {qrHere.phase !== 'confirmed' && (
                      <button type="button" style={ghostBtn} onClick={cancelQr}>
                        {qrActive ? '取消扫码' : '关闭'}
                      </button>
                    )}
                    {qrHere.phase === 'confirmed' && (
                      <button type="button" style={ghostBtn} onClick={cancelQr}>知道了</button>
                    )}
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
