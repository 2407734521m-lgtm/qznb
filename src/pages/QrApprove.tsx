import { Suspense, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { supabase } from '../lib/supabase';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import { approveQrLoginRequest, denyQrLoginRequest, parseQrApproveReqId } from '../lib/qrLogin';

// 扫码登录的确认页（网站支持扫码，2026-12-31）。
// 手机扫登录页的二维码后打开的就是这一页，地址形如
// https://qianzhi.pw/#/auth/qr-approve?req=<一次性请求 id>
// （HashRouter，query 在 # 后面，useSearchParams 能拿到。）
//
// 安全要点（与 /auth/authorize 同款做法）：
// - 只认合法的 req id；不合法就地报错，绝不跳转、绝不透露请求是否存在。
// - 全程 URL 里不带任何 token；refresh_token 只放 POST body。
// - 未登录时页内内嵌本站 <Login>：Login 成功后不做任何 navigate，只靠 auth
//   状态变化，同一地址直接变成确认页，请求 id 不丢失（Login.tsx 全文无
//   navigate 调用，已核实；因此不需要 /login?next= 回跳，也不动 Login.tsx）。
// - 点「允许」才由服务端生成一次性授权码（120 秒有效、一次兑换即删）；
//   点「拒绝」会让扫码端停下轮询。确认页本身不直接登录任何设备。
const Login = lazyWithRetry(() => import('./Login'));

const INVALID_REQUEST_TEXT = '这个扫码请求不对，请在扫码的那台设备上重新生成二维码';
const EXPIRED_REQUEST_TEXT = '这个二维码已过期，请在扫码的那台设备上重新生成二维码';

function ApproveCard({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: '72vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="login-card">
        {children}
      </div>
    </div>
  );
}

export default function QrApprove() {
  const { session, loading } = useAuth();
  const [searchParams] = useSearchParams();
  const nav = useNavigate();
  const reqId = parseQrApproveReqId(searchParams.get('req') ?? '');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);
  const [done, setDone] = useState<'approved' | 'denied' | null>(null);

  // 账号显示：profile 昵称优先，拿不到就只显示邮箱；有什么显示什么，不编。
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) { setDisplayName(''); return; }
    let alive = true;
    supabase.from('profiles').select('display_name').eq('id', uid).maybeSingle()
      .then(({ data }) => {
        if (!alive) return;
        const name = (data as { display_name?: unknown } | null)?.display_name;
        setDisplayName(typeof name === 'string' ? name.trim() : '');
      }, () => { /* 昵称拿不到不影响确认，只显示邮箱 */ });
    return () => { alive = false; };
  }, [session?.user.id]);

  if (loading) {
    return (
      <ApproveCard>
        <h1 style={{ fontSize: 20 }}>扫码登录</h1>
        <p className="sub">Class Memory</p>
        <p className="priv-note" style={{ textAlign: 'center', margin: '18px 0 4px' }}>正在确认登录状态…</p>
      </ApproveCard>
    );
  }

  // 请求 id 不合法：就地报错，绝不跳转、绝不透露更多信息。
  if (!reqId) {
    return (
      <ApproveCard>
        <h1 style={{ fontSize: 20 }}>扫码登录</h1>
        <p className="sub">Class Memory</p>
        <p className="err" role="alert">{INVALID_REQUEST_TEXT}</p>
        <button className="pri" onClick={() => nav('/home')}>回首页</button>
      </ApproveCard>
    );
  }

  const validReqId = reqId;

  // 未登录：页内直接显示本站登录页；登录成功后会话一到，本页自动变成确认卡。
  if (!session) {
    return (
      <Suspense fallback={
        <ApproveCard>
          <h1 style={{ fontSize: 20 }}>扫码登录</h1>
          <p className="sub">Class Memory</p>
          <p className="priv-note" style={{ textAlign: 'center', margin: '18px 0 4px' }}>正在打开登录页…</p>
        </ApproveCard>
      }>
        <Login />
      </Suspense>
    );
  }

  const email = session.user.email ?? '';
  const accountLabel = displayName ? (email ? `${displayName}（${email}）` : displayName) : (email || '本站账号');

  async function handleAllow() {
    if (busy) return;
    setBusy(true);
    setError('');
    setSessionExpired(false);
    try {
      const { data } = await supabase.auth.getSession();
      if (!data?.session?.refresh_token) {
        setSessionExpired(true);
        return;
      }
      await approveQrLoginRequest(validReqId);
      setDone('approved');
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (code === 'session_expired') {
        setSessionExpired(true);
        return;
      }
      // 请求已过期或已被用掉：服务端只给通用码，不区分，避免探活。
      setError(code === 'invalid_request' ? EXPIRED_REQUEST_TEXT : '确认没办下来，请在扫码的设备上重新生成二维码');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeny() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await denyQrLoginRequest(validReqId);
      setDone('denied');
    } catch {
      // 拒绝失败也不挡：扫码端 120 秒后自然过期，顶多多等一会儿。
      setDone('denied');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ApproveCard>
      <h1 style={{ fontSize: 20 }}>扫码登录</h1>
      <p className="sub">Class Memory</p>
      {done === 'approved' ? (
        <>
          <p style={{ fontSize: 15, lineHeight: 1.8, margin: '14px 0 4px', fontWeight: 700 }}>
            已确认，回到扫码的那台设备上继续吧。
          </p>
          <p className="priv-note" style={{ margin: '4px 0 14px', lineHeight: 1.8 }}>
            那台设备现在应该已经登录了你的账号。如果它还没动静，二维码可能已过期，重新扫一次就行。
          </p>
          <button className="pri" onClick={() => nav('/home')}>回首页</button>
        </>
      ) : done === 'denied' ? (
        <>
          <p style={{ fontSize: 15, lineHeight: 1.8, margin: '14px 0 4px', fontWeight: 700 }}>
            已拒绝，这次没有登录。
          </p>
          <p className="priv-note" style={{ margin: '4px 0 14px', lineHeight: 1.8 }}>
            扫码的那台设备不会登录你的账号。如果你不认识这次扫码，请检查账号安全。
          </p>
          <button className="pri" onClick={() => nav('/home')}>回首页</button>
        </>
      ) : (
        <>
          <p style={{ fontSize: 14, lineHeight: 1.8, margin: '6px 0 4px', overflowWrap: 'anywhere' }}>
            本站账号：{accountLabel}
          </p>
          <p style={{ fontSize: 15, lineHeight: 1.8, margin: '10px 0 4px', fontWeight: 700 }}>
            允许另一台设备用你的账号登录吗？
          </p>
          <p className="priv-note" style={{ margin: '4px 0 14px', lineHeight: 1.8 }}>
            只把登录传给扫码的那台设备，不会把密码给它。扫码的设备登录后和你用的是同一个账号；不是你本人扫的就点拒绝。
          </p>
          {sessionExpired ? (
            <>
              <p className="err" role="alert">登录已过期，请重新登录后再确认。</p>
              <button
                className="pri"
                onClick={() => void supabase.auth.signOut({ scope: 'local' })}
              >
                重新登录
              </button>
            </>
          ) : (
            <>
              {error && <p className="err" role="alert">{error}</p>}
              <button className="pri" disabled={busy} onClick={() => void handleAllow()}>
                {busy ? '正在确认…' : '允许'}
              </button>
              <button className="ghost" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={() => void handleDeny()}>
                拒绝
              </button>
            </>
          )}
        </>
      )}
    </ApproveCard>
  );
}
