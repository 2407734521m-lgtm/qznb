import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/index.mjs';

// 五平台共享账号 / 自己绑定 / 聚合搜歌 / 试听契约测试。
// 全程 mock fetch（Supabase Auth + PostgREST + music worker 上游），不打真网络。

const origin = 'https://radio.qianzhi.pw';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const env = {
  NETEASE_SYNC_KEY: Buffer.alloc(32, 7).toString('base64'),
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
};

function jsonRes(body, status = 200, extraHeaders = {}) {
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const [name, value] of Object.entries(extraHeaders)) {
    if (Array.isArray(value)) value.forEach(v => headers.append(name, v));
    else headers.set(name, value);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function installMock() {
  const store = { shared: new Map(), own: new Map(), calls: [] };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;
    store.calls.push({ url: url.toString(), method, body, headers: init.headers || {} });

    // Supabase Auth
    if (url.pathname === '/auth/v1/user') {
      const auth = (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';
      if (auth === 'Bearer admin-token') return jsonRes({ id: ADMIN_ID, email: 'admin@example.com' });
      if (auth === 'Bearer user-token') return jsonRes({ id: USER_ID, email: 'user@example.com' });
      return jsonRes({ message: 'invalid' }, 401);
    }

    // PostgREST
    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.slice('/rest/v1/'.length);
      if (table === 'profiles') {
        const isAdmin = url.searchParams.get('id') === 'eq.' + ADMIN_ID;
        return jsonRes([{ role: isAdmin ? 'admin' : 'member' }]);
      }
      if (table === 'netease_account_links') return jsonRes([]);
      if (table === 'music_shared_accounts') {
        if (method === 'GET') return jsonRes([...store.shared.values()]);
        if (method === 'POST') { store.shared.set(body.provider, { ...body }); return jsonRes([], 201); }
        if (method === 'PATCH') {
          const provider = (url.searchParams.get('provider') || '').replace('eq.', '');
          const row = store.shared.get(provider);
          if (row) Object.assign(row, body);
          return jsonRes([]);
        }
        if (method === 'DELETE') {
          const provider = (url.searchParams.get('provider') || '').replace('eq.', '');
          store.shared.delete(provider);
          return jsonRes([]);
        }
      }
      if (table === 'music_provider_links') {
        if (method === 'GET') {
          const site = (url.searchParams.get('site_user_id') || '').replace('eq.', '');
          return jsonRes([...store.own.values()].filter(r => r.site_user_id === site));
        }
        if (method === 'POST') {
          store.own.set(body.site_user_id + ':' + body.provider, { ...body });
          return jsonRes([], 201);
        }
        if (method === 'DELETE') {
          const site = (url.searchParams.get('site_user_id') || '').replace('eq.', '');
          const provider = (url.searchParams.get('provider') || '').replace('eq.', '');
          store.own.delete(site + ':' + provider);
          return jsonRes([]);
        }
      }
      return jsonRes({ message: 'unknown table' }, 404);
    }

    // music worker 上游
    const pn = url.pathname;
    if (pn === '/api/netease/cloudsearch') {
      return jsonRes({ result: { songs: [{
        id: 123, name: '晴天', ar: [{ id: 1, name: '周杰伦' }],
        al: { name: '叶惠美', picUrl: 'https://img.example/a.jpg' }, dt: 269000, fee: 1,
      }] } });
    }
    if (pn === '/api/kugou/login/qr/key') {
      return jsonRes({ status: 1, data: { qrcode: 'kg-key-1' } }, 200, {
        'set-cookie': ['KUGOU_API_GUID=guid-secret; Path=/api/kugou; Secure'],
      });
    }
    if (pn === '/api/kugou/login/qr/create') {
      return jsonRes({ code: 200, data: { base64: 'data:image/svg+xml;base64,AAAA' } });
    }
    if (pn === '/api/kugou/login/qr/check') {
      return jsonRes({ status: 1, data: { status: 4 } }, 200, {
        'set-cookie': ['token=kg-token-secret; Path=/api/kugou; Secure', 'userid=9001; Path=/api/kugou; Secure'],
      });
    }
    if (pn === '/api/kugou/user/detail') {
      return jsonRes({ status: 1, data: { nickname: '酷狗小明', pic: 'https://img.example/kg.jpg', userid: 9001 } });
    }
    if (pn === '/api/kugou/logout') return jsonRes({ status: 1 });
    if (pn === '/api/kugou/search') {
      return jsonRes({ status: 1, data: { lists: [{
        FileHash: 'ABC123', OriSongName: '晴天', SingerName: '周杰伦',
        AlbumName: '叶惠美', Duration: 269, Bitrate: 128,
        Image: 'http://img.example/{size}/a.jpg',
      }] } });
    }
    if (pn === '/api/kugou/song/url') {
      return jsonRes({ status: 1, data: { url: 'https://audio.example/kg-full.mp3', bitrate: 320 } });
    }
    if (pn === '/api/qq/login/qr/key') {
      return jsonRes({ code: 200, data: { unikey: 'qq-key-1' } });
    }
    if (pn === '/api/qq/login/qr/create') {
      return jsonRes({ code: 200, data: { qrimg: 'data:image/png;base64,AAAA' } });
    }
    if (pn === '/api/qq/login/qr/check') {
      return jsonRes({
        code: 803,
        cookie: 'qqmusic_session=qq-session-secret; qqmusic_uin=10001',
        data: {},
      });
    }
    if (pn === '/api/qq/login/status') {
      return jsonRes({ code: 200, data: { profile: { nickname: 'QQ小明', uin: '10001' } } });
    }
    if (pn === '/api/qq/search') {
      return jsonRes({ code: 200, items: [{
        mid: 'MID1', name: '晴天', singer: [{ name: '周杰伦' }],
        album: { mid: 'ALB1', name: '叶惠美' }, interval: 269,
        file: { media_mid: 'MM1', size_320mp3: 100 }, pay: { pay_play: 1 },
      }] });
    }
    if (pn === '/api/qq/getMusicPlay/MID1') {
      return jsonRes({ code: 200, data: { playUrl: { MID1: {
        url: 'https://audio.example/qq-preview.m4a',
        preview: 'https://audio.example/qq-preview.m4a',
        quality: '128k',
      } } } });
    }
    if (pn === '/api/qishui/request' || pn === '/api/bodian/request') {
      const provider = pn.includes('qishui') ? 'qishui' : 'bodian';
      const op = body && body.operation;
      if (op === 'login_qr_key') {
        return jsonRes({ ok: true, data: { key: provider + '-key-1' }, sessionToken: provider + '-pending-secret' });
      }
      if (op === 'login_qr_create') {
        return jsonRes({ ok: true, data: { imageUrl: 'data:image/png;base64,AAAA' }, sessionToken: provider + '-pending-secret' });
      }
      if (op === 'login_qr_check') {
        return jsonRes({ ok: true, data: { state: 'confirmed' }, sessionToken: provider + '-session-secret' });
      }
      if (op === 'login_status') {
        return jsonRes({ ok: true, data: { user: { nickname: provider + '用户', id: 'u-' + provider } }, sessionToken: provider + '-session-secret' });
      }
      if (op === 'logout') return jsonRes({ ok: true, data: {} });
      if (op === 'search' && provider === 'qishui') {
        return jsonRes({ ok: true, data: { items: [{
          id: '111', base_info: { name: '晴天', duration_ms: 269000 },
          related_info: { artist_links: [{ name: '周杰伦' }], album_link: { name: '叶惠美' } },
        }] }, sessionToken: 'anon' });
      }
      if (op === 'search' && provider === 'bodian') {
        return jsonRes({ ok: true, data: { resultList: [{
          id: 228908, name: '晴天', artist: '周杰伦', album: '叶惠美', duration: 269,
          albumPic: 'https://img.example/bd.jpg',
          payInfo: { listen_fragment: '1', feeType: { vip: '1' }, limitfree: 0 },
          audios: [{ format: 'mp3', bitrate: '320' }],
        }] }, sessionToken: 'anon' });
      }
      if (op === 'audio' && provider === 'bodian') {
        return jsonRes({ ok: true, data: {
          url: '/api/media/bodian?u=signed', quality: 'standard',
          preview: { startTime: 0, endTime: 29 },
        }, sessionToken: 'bodian-session-secret' });
      }
      return jsonRes({ ok: false, error: { code: 'unavailable', message: 'nope' } });
    }
    return jsonRes({ message: 'unmocked ' + pn }, 404);
  };
  return store;
}

async function req(path, { method = 'GET', token, body, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (token) init.headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  return worker.fetch(new Request(new URL(path, origin), init), env);
}

test('shared status requires admin and answers CORS preflight only for allowed origins', async () => {
  installMock();
  const preflight = await req('/api/shared/status', {
    method: 'OPTIONS', headers: { Origin: 'https://admin.qianzhi.pw' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://admin.qianzhi.pw');
  assert.match(preflight.headers.get('access-control-allow-headers') || '', /Authorization/);

  const evil = await req('/api/shared/status', {
    method: 'OPTIONS', headers: { Origin: 'https://evil.example' },
  });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);

  assert.equal((await req('/api/shared/status')).status, 401);
  const member = await req('/api/shared/status', { token: 'user-token' });
  assert.equal(member.status, 403);

  const ok = await req('/api/shared/status', {
    token: 'admin-token', headers: { Origin: 'https://qianzhi.pw' },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://qianzhi.pw');
  const data = await ok.json();
  assert.deepEqual(data.providers.map(p => p.provider), ['netease', 'kugou', 'qq', 'qishui', 'bodian']);
  assert.ok(data.providers.every(p => p.bound === false && p.label));
});

test('shared kugou QR bind seals pending cookie, stores encrypted credential, toggle/unlink work', async () => {
  const store = installMock();
  const keyRes = await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou' },
  });
  const { key } = await keyRes.json();
  assert.ok(key);
  assert.ok(!key.includes('guid-secret'), 'pending cookie must not leak in key');
  assert.ok(!key.includes('kg-key-1'), 'upstream key must not leak in key');

  const create = await req('/api/shared/qr/create', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', key },
  });
  const created = await create.json();
  assert.equal(created.provider, 'kugou');
  assert.match(created.img, /^data:image/);

  const check = await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', key },
  });
  const checked = await check.json();
  assert.deepEqual(checked, { provider: 'kugou', state: 'confirmed', nickname: '酷狗小明' });

  const row = store.shared.get('kugou');
  assert.ok(row, 'shared row saved');
  assert.equal(row.enabled, true);
  assert.equal(row.bound_by, ADMIN_ID);
  assert.equal(row.nickname, '酷狗小明');
  assert.ok(!JSON.stringify(row).includes('kg-token-secret'), 'credential must be encrypted at rest');
  assert.ok(!JSON.stringify(row).includes('guid-secret'));

  const status = await (await req('/api/shared/status', { token: 'admin-token' })).json();
  const kugou = status.providers.find(p => p.provider === 'kugou');
  assert.equal(kugou.bound, true);
  assert.equal(kugou.nickname, '酷狗小明');
  assert.equal(kugou.enabled, true);
  assert.ok(!JSON.stringify(status).includes('kg-token-secret'));

  const toggled = await (await req('/api/shared/toggle', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', enabled: false },
  })).json();
  assert.deepEqual(toggled, { ok: true, provider: 'kugou', enabled: false });
  assert.equal(store.shared.get('kugou').enabled, false);

  const unlinked = await (await req('/api/shared/unlink', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou' },
  })).json();
  assert.deepEqual(unlinked, { ok: true, provider: 'kugou' });
  assert.equal(store.shared.has('kugou'), false);
  assert.ok(store.calls.some(c => c.url.includes('/api/kugou/logout')), 'upstream logout attempted');
});

test('shared QR check maps waiting state and rejects bad provider / oversized key', async () => {
  installMock();
  const bad = await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'spotify' },
  });
  assert.equal(bad.status, 400);

  // qq key 需要上游 mock；这里直接用超长 key 验证校验先于上游
  const oversized = await (await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'qq', key: 'x'.repeat(9000) },
  })).json();
  assert.equal(oversized.state, 'error');
});

test('own providers: netease uses existing flow, qishui bind/status/unlink', async () => {
  const store = installMock();
  const netease = await req('/api/dl/providers/qr/key', {
    method: 'POST', token: 'user-token', body: { provider: 'netease' },
  });
  assert.equal(netease.status, 400);
  assert.equal((await netease.json()).error, 'USE_EXISTING_NETEASE_FLOW');

  const { key } = await (await req('/api/dl/providers/qr/key', {
    method: 'POST', token: 'user-token', body: { provider: 'qishui' },
  })).json();
  assert.ok(key && !key.includes('qishui-pending-secret'));
  const created = await (await req('/api/dl/providers/qr/create', {
    method: 'POST', token: 'user-token', body: { provider: 'qishui', key },
  })).json();
  assert.match(created.img, /^data:image/);
  const checked = await (await req('/api/dl/providers/qr/check', {
    method: 'POST', token: 'user-token', body: { provider: 'qishui', key },
  })).json();
  assert.equal(checked.state, 'confirmed');
  assert.equal(checked.nickname, 'qishui用户');
  const row = store.own.get(USER_ID + ':qishui');
  assert.ok(row && !JSON.stringify(row).includes('qishui-session-secret'));

  const status = await (await req('/api/dl/providers/status', { token: 'user-token' })).json();
  assert.deepEqual(status.providers.map(p => p.provider), ['netease', 'kugou', 'qq', 'qishui', 'bodian']);
  const qishui = status.providers.find(p => p.provider === 'qishui');
  assert.deepEqual(
    { bound: qishui.bound, nickname: qishui.nickname, sharedAvailable: qishui.sharedAvailable },
    { bound: true, nickname: 'qishui用户', sharedAvailable: false },
  );

  const unlinked = await (await req('/api/dl/providers/unlink', {
    method: 'POST', token: 'user-token', body: { provider: 'qishui' },
  })).json();
  assert.deepEqual(unlinked, { ok: true, provider: 'qishui' });
  assert.equal(store.own.size, 0);
});

test('aggregate search covers five providers with via labels and shared usage counting', async () => {
  const store = installMock();
  // 先绑共享酷狗，搜歌应走 shared 并计数；其余平台匿名
  const { key } = await (await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou' },
  })).json();
  await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', key },
  });

  const res = await req('/api/dl/aggregate-search?keywords=' + encodeURIComponent('晴天'), { token: 'user-token' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data.providers.map(p => p.source), ['netease', 'kugou', 'qq', 'qishui', 'bodian']);
  assert.ok(data.providers.every(p => p.ok && p.count === 1));
  const bySource = Object.fromEntries(data.songs.map(s => [s.source, s]));
  assert.equal(bySource.netease.id, 123);
  assert.equal(bySource.netease.via, 'anon');
  assert.equal(bySource.kugou.id, 'kugou:ABC123');
  assert.equal(bySource.kugou.hash, 'ABC123');
  assert.equal(bySource.kugou.via, 'shared');
  assert.equal(bySource.kugou.cover, 'http://img.example/240/a.jpg');
  assert.equal(bySource.qq.id, 'qq:MID1');
  assert.equal(bySource.qq.songmid, 'MID1');
  assert.equal(bySource.qq.mediaId, 'MM1');
  assert.equal(bySource.qishui.id, 'qishui:111');
  assert.equal(bySource.bodian.id, 'bodian:228908');
  assert.equal(bySource.bodian.trial, true);
  assert.equal(store.shared.get('kugou').usage_search, 1);
  assert.ok(store.shared.get('kugou').last_used_at);
  // 共享凭证只出现在服务端上游请求里，不进响应
  assert.ok(!JSON.stringify(data).includes('kg-token-secret'));
  const kugouSearch = store.calls.find(c => c.url.includes('/api/kugou/search'));
  assert.ok(decodeURIComponent(kugouSearch.url).includes('kg-token-secret'));
});

test('preview uses shared bodian/qq accounts, marks trial, counts usage', async () => {
  const store = installMock();
  const { key } = await (await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'bodian' },
  })).json();
  await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'bodian', key },
  });
  assert.ok(store.shared.has('bodian'));

  const preview = await (await req('/api/dl/preview', {
    method: 'POST', token: 'user-token', body: { provider: 'bodian', id: 'bodian:228908' },
  })).json();
  assert.equal(preview.ok, true);
  assert.equal(preview.url, 'https://music.qianzhi.pw/api/media/bodian?u=signed');
  assert.equal(preview.trial, true);
  assert.equal(preview.source, 'bodian');
  assert.equal(preview.via, 'shared');
  assert.equal(store.shared.get('bodian').usage_preview, 1);

  // 绑共享 QQ，试听应走 getMusicPlay/<songmid>，会话走 X-QQ-Session 头、不进 URL
  const { key: qqKey } = await (await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'qq' },
  })).json();
  await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'qq', key: qqKey },
  });
  assert.ok(store.shared.has('qq'));

  const qqPreview = await (await req('/api/dl/preview', {
    method: 'POST', token: 'user-token',
    body: { provider: 'qq', id: 'qq:MID1', songmid: 'MID1', mediaId: 'MM1' },
  })).json();
  assert.equal(qqPreview.ok, true);
  assert.equal(qqPreview.url, 'https://audio.example/qq-preview.m4a');
  assert.equal(qqPreview.trial, true);
  assert.equal(qqPreview.source, 'qq');
  assert.equal(qqPreview.via, 'shared');
  assert.equal(store.shared.get('qq').usage_preview, 1);
  const playCall = store.calls.find(c => c.url.includes('/api/qq/getMusicPlay/'));
  assert.ok(playCall, 'must call getMusicPlay route');
  assert.ok(playCall.url.includes('/api/qq/getMusicPlay/MID1'));
  assert.ok(playCall.url.includes('preview=1'));
  assert.ok(playCall.url.includes('mediaId=MM1'));
  assert.ok(!playCall.url.includes('qq-session-secret'), 'sealed token must not leak into URL');
  assert.equal(playCall.headers['X-QQ-Session'], 'qq-session-secret');

  const badProvider = await req('/api/dl/preview', {
    method: 'POST', token: 'user-token', body: { provider: 'spotify', id: 'x' },
  });
  assert.equal(badProvider.status, 400);
});

test('shared status returns permission fields with defaults; permissions endpoint validates and patches', async () => {
  installMock();
  // 未绑定：默认值 allowPreview true / allowDownload false / usageDownload 0
  let status = await (await req('/api/shared/status', { token: 'admin-token' })).json();
  assert.ok(status.providers.every(p => p.allowPreview === true && p.allowDownload === false && p.usageDownload === 0));

  // 非管理员 / 未登录被拒
  assert.equal((await req('/api/shared/permissions', {
    method: 'POST', token: 'user-token', body: { provider: 'kugou', allowDownload: true },
  })).status, 403);
  assert.equal((await req('/api/shared/permissions', {
    method: 'POST', body: { provider: 'kugou', allowDownload: true },
  })).status, 401);

  // 绑共享酷狗
  const { key } = await (await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou' },
  })).json();
  await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', key },
  });

  // 非法 provider / 非 boolean / 一项都没给被拒
  assert.equal((await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'spotify', allowDownload: true },
  })).status, 400);
  assert.equal((await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', allowDownload: 'yes' },
  })).status, 400);
  assert.equal((await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou' },
  })).status, 400);

  // 未绑定平台 404
  assert.equal((await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'qq', allowDownload: true },
  })).status, 404);

  // 只改一项，另一项保持；回值与 status 一致
  const patched = await (await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', allowDownload: true },
  })).json();
  assert.deepEqual(patched, { ok: true, provider: 'kugou', allowPreview: true, allowDownload: true });
  status = await (await req('/api/shared/status', { token: 'admin-token' })).json();
  const kugou = status.providers.find(p => p.provider === 'kugou');
  assert.equal(kugou.allowPreview, true);
  assert.equal(kugou.allowDownload, true);
  assert.equal(kugou.usageDownload, 0);
});

test('providers status exposes sharedAllowPreview/sharedAllowDownload and hides shared when preview off', async () => {
  installMock();
  const { key } = await (await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou' },
  })).json();
  await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', key },
  });

  let st = await (await req('/api/dl/providers/status', { token: 'user-token' })).json();
  let kg = st.providers.find(p => p.provider === 'kugou');
  assert.deepEqual(
    { sharedAvailable: kg.sharedAvailable, sharedAllowPreview: kg.sharedAllowPreview, sharedAllowDownload: kg.sharedAllowDownload },
    { sharedAvailable: true, sharedAllowPreview: true, sharedAllowDownload: false },
  );

  await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', allowPreview: false, allowDownload: true },
  });
  st = await (await req('/api/dl/providers/status', { token: 'user-token' })).json();
  kg = st.providers.find(p => p.provider === 'kugou');
  assert.deepEqual(
    { sharedAvailable: kg.sharedAvailable, sharedAllowPreview: kg.sharedAllowPreview, sharedAllowDownload: kg.sharedAllowDownload },
    { sharedAvailable: false, sharedAllowPreview: false, sharedAllowDownload: true },
  );
});

test('allow_preview=false keeps shared credentials out of search and preview', async () => {
  const store = installMock();
  const { key: kgKey } = await (await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou' },
  })).json();
  await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', key: kgKey },
  });
  const { key: bdKey } = await (await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'bodian' },
  })).json();
  await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'bodian', key: bdKey },
  });

  await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', allowPreview: false },
  });
  await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'bodian', allowPreview: false },
  });

  const res = await req('/api/dl/aggregate-search?keywords=' + encodeURIComponent('晴天'), { token: 'user-token' });
  const data = await res.json();
  const bySource = Object.fromEntries(data.songs.map(s => [s.source, s]));
  assert.equal(bySource.kugou.via, 'anon');
  assert.equal(store.shared.get('kugou').usage_search, 0);

  const preview = await (await req('/api/dl/preview', {
    method: 'POST', token: 'user-token', body: { provider: 'bodian', id: 'bodian:228908' },
  })).json();
  assert.equal(preview.via, 'anon');
  assert.equal(store.shared.get('bodian').usage_preview, 0);
});

test('shared download: disabled by default, allowed when switched on, trial refused', async () => {
  const store = installMock();
  assert.equal((await req('/api/dl/download', {
    method: 'POST', body: { provider: 'kugou', id: 'kugou:ABC123' },
  })).status, 401);
  assert.equal((await req('/api/dl/download', {
    method: 'POST', token: 'user-token', body: { provider: 'spotify', id: 'x' },
  })).status, 400);

  const { key } = await (await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou' },
  })).json();
  await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', key },
  });

  // 默认 allow_download=false：拒
  const denied = await req('/api/dl/download', {
    method: 'POST', token: 'user-token', body: { provider: 'kugou', id: 'kugou:ABC123', hash: 'ABC123' },
  });
  assert.equal(denied.status, 403);
  const deniedBody = await denied.json();
  assert.equal(deniedBody.ok, false);
  assert.equal(deniedBody.error, 'SHARED_DOWNLOAD_DISABLED');
  assert.match(deniedBody.message, /共享下载/);

  // 打开开关：放行（酷狗 mock 回完整版地址、trial=false），记 usage_download
  await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', allowDownload: true },
  });
  const ok = await (await req('/api/dl/download', {
    method: 'POST', token: 'user-token', body: { provider: 'kugou', id: 'kugou:ABC123', hash: 'ABC123' },
  })).json();
  assert.equal(ok.ok, true);
  assert.equal(ok.url, 'https://audio.example/kg-full.mp3');
  assert.equal(ok.trial, false);
  assert.equal(ok.via, 'shared');
  assert.equal(ok.source, 'kugou');
  assert.equal(store.shared.get('kugou').usage_download, 1);

  // 再关掉：又拒
  await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'kugou', allowDownload: false },
  });
  assert.equal((await req('/api/dl/download', {
    method: 'POST', token: 'user-token', body: { provider: 'kugou', id: 'kugou:ABC123', hash: 'ABC123' },
  })).status, 403);

  // trial=true 拒绝：绑共享波点并打开下载，audio 只给试听片段
  const { key: bdKey } = await (await req('/api/shared/qr/key', {
    method: 'POST', token: 'admin-token', body: { provider: 'bodian' },
  })).json();
  await req('/api/shared/qr/check', {
    method: 'POST', token: 'admin-token', body: { provider: 'bodian', key: bdKey },
  });
  await req('/api/shared/permissions', {
    method: 'POST', token: 'admin-token', body: { provider: 'bodian', allowDownload: true },
  });
  const trial = await (await req('/api/dl/download', {
    method: 'POST', token: 'user-token', body: { provider: 'bodian', id: 'bodian:228908' },
  })).json();
  assert.equal(trial.ok, false);
  assert.match(trial.message, /试听/);
  assert.equal(store.shared.get('bodian').usage_download, undefined);
});

test('shared download: anonymous cannot download even when upstream would serve a free song', async () => {
  installMock();
  // 未绑任何共享账号、也未绑自己账号：上游 mock 会回完整版地址，
  // 但下载必须有账号凭证，匿名直接 403，不走到取地址那步。
  const res = await req('/api/dl/download', {
    method: 'POST', token: 'user-token', body: { provider: 'kugou', id: 'kugou:ABC123', hash: 'ABC123' },
  });
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.error, 'DOWNLOAD_LOGIN_REQUIRED');
});
