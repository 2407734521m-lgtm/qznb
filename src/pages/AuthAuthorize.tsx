import { Suspense, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth';
import { supabase } from '../lib/supabase';
import { lazyWithRetry } from '../lib/lazyWithRetry';

// 音乐下载 App 一键登录的浏览器授权确认页。
// 地址形如 https://qianzhi.pw/#/auth/authorize?client_id=musicdl&...
// （HashRouter，query 在 # 后面，useSearchParams 能拿到。）
//
// 安全要点：
// - 只认下面白名单里的参数；任一不合法就地显示错误，绝不跳转到参数里的 redirect_uri。
// - 全程 URL 里不带任何 token；refresh_token 只放 POST body。
// - 未登录时页内内嵌本站 <Login>：Login 成功后不做任何 navigate，只靠 auth
//   状态变化，同一地址直接变成授权确认页，授权参数不丢失（Login.tsx 全文
//   无 navigate 调用，已核实；因此不需要 /login?next= 回跳，也不动 Login.tsx）。
const Login = lazyWithRetry(() => import('./Login'));

const RADIO_AUTHORIZE_URL = 'https://radio.qianzhi.pw/api/dl/authorize';
const EXPECTED_CLIENT_ID = 'musicdl';
const EXPECTED_REDIRECT_URI = 'pw.qianzhi.musicdl://auth/callback';
const EXPECTED_SCOPE = 'musicdl:read';

const INVALID_REQUEST_TEXT = '这个授权请求不对，请从 App 里重新点一键登录';
const CODE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

type AuthorizeParams = {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: 'S256';
  state: string;
  scope: string;
};

function parseAuthorizeParams(search: URLSearchParams): AuthorizeParams | null {
  const clientId = search.get('client_id');
  const redirectUri = search.get('redirect_uri');
  const codeChallenge = search.get('code_challenge');
  const codeChallengeMethod = search.get('code_challenge_method');
  const state = search.get('state');
  const scope = search.get('scope') ?? EXPECTED_SCOPE;
  if (clientId !== EXPECTED_CLIENT_ID) return null;
  if (redirectUri !== EXPECTED_REDIRECT_URI) return null;
  if (codeChallengeMethod !== 'S256') return null;
  if (!codeChallenge || !CODE_CHALLENGE_RE.test(codeChallenge)) return null;
  if (!state || state.length > 128) return null;
  if (scope !== EXPECTED_SCOPE) return null;
  return {
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
    scope,
  };
}

function AuthorizeCard({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: '72vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="login-card">
        {children}
      </div>
    </div>
  );
}

export default function AuthAuthorize() {
  const { session, loading } = useAuth();
  const [searchParams] = useSearchParams();
  const nav = useNavigate();
  const params = parseAuthorizeParams(searchParams);
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);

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
      }, () => { /* 昵称拿不到不影响授权，只显示邮箱 */ });
    return () => { alive = false; };
  }, [session?.user.id]);

  if (loading) {
    return (
      <AuthorizeCard>
        <h1 style={{ fontSize: 20 }}>授权登录</h1>
        <p className="sub">千 栀 音 乐 下 载</p>
        <p className="priv-note" style={{ textAlign: 'center', margin: '18px 0 4px' }}>正在确认登录状态…</p>
      </AuthorizeCard>
    );
  }

  // 参数不合法：就地报错，绝不跳转到参数里的 redirect_uri。
  if (!params) {
    return (
      <AuthorizeCard>
        <h1 style={{ fontSize: 20 }}>授权登录</h1>
        <p className="sub">千 栀 音 乐 下 载</p>
        <p className="err" role="alert">{INVALID_REQUEST_TEXT}</p>
        <button className="pri" onClick={() => nav('/home')}>回首页</button>
      </AuthorizeCard>
    );
  }

  // 经过上面的早退，params 在此后必为合法值；另取一个非空别名，
  // 让闭包（handleAllow/handleDeny）里不再出现 possibly-null。
  const validParams = params;

  // 未登录：页内直接显示本站登录页；登录成功后会话一到，本页自动变成确认卡。
  if (!session) {
    return (
      <Suspense fallback={
        <AuthorizeCard>
          <h1 style={{ fontSize: 20 }}>授权登录</h1>
          <p className="sub">千 栀 音 乐 下 载</p>
          <p className="priv-note" style={{ textAlign: 'center', margin: '18px 0 4px' }}>正在打开登录页…</p>
        </AuthorizeCard>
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
      const { data, error: sessionError } = await supabase.auth.getSession();
      const current = data?.session;
      if (sessionError || !current?.access_token) {
        setSessionExpired(true);
        return;
      }
      if (!current.refresh_token) {
        setSessionExpired(true);
        return;
      }
      let res: Response;
      try {
        res = await fetch(RADIO_AUTHORIZE_URL, {
          method: 'POST',
          mode: 'cors',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${current.access_token}`,
          },
          body: JSON.stringify({
            client_id: validParams.client_id,
            redirect_uri: validParams.redirect_uri,
            code_challenge: validParams.code_challenge,
            code_challenge_method: validParams.code_challenge_method,
            state: validParams.state,
            scope: validParams.scope,
            refresh_token: current.refresh_token,
          }),
        });
      } catch {
        setError('网络连不上，请检查网络后重试');
        return;
      }
      const payload = (await res.json().catch(() => null)) as { code?: unknown; error?: unknown } | null;
      const code = typeof payload?.code === 'string' ? payload.code : '';
      if (!res.ok || !code) {
        // Worker 的错误码只用来分流提示，不向用户展示原始错误。
        setError('授权没办下来，请回 App 重新点一键登录');
        return;
      }
      window.location.replace(
        `${validParams.redirect_uri}?code=${encodeURIComponent(code)}&state=${encodeURIComponent(validParams.state)}`,
      );
    } finally {
      setBusy(false);
    }
  }

  function handleDeny() {
    window.location.replace(
      `${validParams.redirect_uri}?error=access_denied&state=${encodeURIComponent(validParams.state)}`,
    );
  }

  return (
    <AuthorizeCard>
      <h1 style={{ fontSize: 20 }}>授权登录</h1>
      <p className="sub">千 栀 音 乐 下 载</p>
      <p style={{ fontSize: 14, lineHeight: 1.8, margin: '6px 0 4px', overflowWrap: 'anywhere' }}>
        本站账号：{accountLabel}
      </p>
      <p style={{ fontSize: 15, lineHeight: 1.8, margin: '10px 0 4px', fontWeight: 700 }}>
        允许千栀音乐下载用你的本站账号登录吗？
      </p>
      <p className="priv-note" style={{ margin: '4px 0 14px', lineHeight: 1.8 }}>
        只把登录传给 App，不会把密码给它。App 只能用这个登录搜歌、试听、下载你自己的免费完整版。
      </p>
      {sessionExpired ? (
        <>
          <p className="err" role="alert">登录已过期，请重新登录后再授权。</p>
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
            {busy ? '正在授权…' : '允许'}
          </button>
          <button className="ghost" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={handleDeny}>
            拒绝
          </button>
        </>
      )}
    </AuthorizeCard>
  );
}
