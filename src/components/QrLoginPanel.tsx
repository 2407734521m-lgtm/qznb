import { useEffect, useRef, useState } from 'react';
import QrCodeImage from './QrCodeImage';
import {
  buildQrApproveUrl,
  createQrLoginRequest,
  exchangeQrLoginCode,
  fetchQrLoginStatus,
  finishQrLoginWithRefreshToken,
  generatePkcePair,
  QR_LOGIN_POLL_MS,
  QR_LOGIN_TTL_SECONDS,
} from '../lib/qrLogin';

// 扫码登录面板（挂在登录页右卡「扫码登录」方法块里）。
// 二维码是真的：编的是本站确认页地址 + 一次性请求 id，扫码后由用户本人在
// 手机上确认授权；不是装饰图、不画假码。
// 流程：建请求 → 展示二维码 → 每 2 秒轮询 → 对方确认后凭一次性授权码 +
// PKCE 换会话 → 会话一到，App 层自动进站（和密码登录同一条路）。
type PanelState =
  | { kind: 'creating' }
  | { kind: 'waiting'; reqId: string; url: string; remain: number }
  | { kind: 'exchanging' }
  | { kind: 'done' }
  | { kind: 'denied' }
  | { kind: 'expired' }
  | { kind: 'error'; message: string };

const FRIENDLY_ERROR: Record<string, string> = {
  rate_limited: '扫码请求太频繁了，等一会儿再试',
  invalid_request: '这个二维码不对，重新生成一个吧',
  exchange_failed: '登录没办下来，重新扫一次吧',
  create_failed: '二维码没生成出来，检查网络后重试',
};

export default function QrLoginPanel({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<PanelState>({ kind: 'creating' });
  const verifierRef = useRef('');
  const deadlineRef = useRef(0);
  const cancelledRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  async function start() {
    setState({ kind: 'creating' });
    try {
      const { verifier, challenge } = await generatePkcePair();
      if (cancelledRef.current) return;
      verifierRef.current = verifier;
      const { reqId, expiresIn } = await createQrLoginRequest(challenge);
      if (cancelledRef.current) return;
      deadlineRef.current = Date.now() + (expiresIn || QR_LOGIN_TTL_SECONDS) * 1000;
      setState({
        kind: 'waiting',
        reqId,
        url: buildQrApproveUrl(window.location.origin, reqId),
        remain: expiresIn || QR_LOGIN_TTL_SECONDS,
      });
    } catch (e) {
      if (cancelledRef.current) return;
      const code = e instanceof Error ? e.message : '';
      setState({ kind: 'error', message: FRIENDLY_ERROR[code] ?? '二维码没生成出来，检查网络后重试' });
    }
  }

  useEffect(() => {
    cancelledRef.current = false;
    void start();
    return () => { cancelledRef.current = true; };
    // 只在挂载时建一次请求；刷新走 start() 手动触发。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 倒计时（每秒）与轮询（每 2 秒）共用一个 tick：到期自动变过期态。
  useEffect(() => {
    const current = stateRef.current;
    if (current.kind !== 'waiting') return;
    const reqId = current.reqId;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      const remain = Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000));
      if (remain <= 0) { setState({ kind: 'expired' }); return; }
      const s = stateRef.current;
      if (s.kind === 'waiting') setState({ ...s, remain });
      try {
        const res = await fetchQrLoginStatus(reqId);
        if (stopped) return;
        if (res.status === 'approved' && res.authCode) {
          setState({ kind: 'exchanging' });
          try {
            const refreshToken = await exchangeQrLoginCode(reqId, res.authCode, verifierRef.current);
            await finishQrLoginWithRefreshToken(refreshToken);
            if (!stopped) setState({ kind: 'done' });
          } catch {
            if (!stopped) setState({ kind: 'error', message: FRIENDLY_ERROR.exchange_failed });
          }
          return;
        }
        if (res.status === 'denied') { setState({ kind: 'denied' }); return; }
        if (res.status === 'expired' || res.status === 'invalid') { setState({ kind: 'expired' }); return; }
      } catch {
        // 轮询一次失败不打断：网络抖动很常见，下一次 tick 再试；到期仍会变过期态。
      }
    };
    void tick();
    const timer = window.setInterval(() => { void tick(); }, QR_LOGIN_POLL_MS);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [state.kind === 'waiting' ? (state as { kind: 'waiting'; reqId: string }).reqId : '']);

  return (
    <div className="starfind-qr" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center', width: '100%' }}>
      <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>扫码登录</h2>
      {state.kind === 'creating' && (
        <p className="starfind-guest-note">正在生成二维码…</p>
      )}
      {state.kind === 'waiting' && (
        <>
          <QrCodeImage text={state.url} size={196} />
          <p className="starfind-guest-intro" style={{ margin: 0 }}>
            用已登录的手机浏览器扫一扫，<br />在手机上点「允许」就能登录这台设备。
          </p>
          <p className="starfind-guest-note" style={{ margin: 0 }}>
            二维码 {state.remain} 秒后过期 · 只认你本人确认，别人扫了也没用
          </p>
          <div className="starfind-methods">
            <button type="button" className="starfind-btn-guest" onClick={() => void start()}>刷新二维码</button>
            <button type="button" className="starfind-btn-guest" onClick={onClose}>返回</button>
          </div>
        </>
      )}
      {state.kind === 'exchanging' && (
        <p className="starfind-guest-intro">对方已确认，正在登录…</p>
      )}
      {state.kind === 'done' && (
        <p className="starfind-guest-intro">登录成功，正在进入…</p>
      )}
      {state.kind === 'denied' && (
        <>
          <p className="starfind-guest-intro">对方点了拒绝，这次没有登录。</p>
          <div className="starfind-methods">
            <button type="button" className="starfind-btn-guest" onClick={() => void start()}>重新生成二维码</button>
            <button type="button" className="starfind-btn-guest" onClick={onClose}>返回</button>
          </div>
        </>
      )}
      {state.kind === 'expired' && (
        <>
          <p className="starfind-guest-intro">二维码已过期，重新生成一个再扫。</p>
          <div className="starfind-methods">
            <button type="button" className="starfind-btn-guest" onClick={() => void start()}>重新生成二维码</button>
            <button type="button" className="starfind-btn-guest" onClick={onClose}>返回</button>
          </div>
        </>
      )}
      {state.kind === 'error' && (
        <>
          <p className="err" role="alert">{state.message}</p>
          <div className="starfind-methods">
            <button type="button" className="starfind-btn-guest" onClick={() => void start()}>重试</button>
            <button type="button" className="starfind-btn-guest" onClick={onClose}>返回</button>
          </div>
        </>
      )}
    </div>
  );
}
