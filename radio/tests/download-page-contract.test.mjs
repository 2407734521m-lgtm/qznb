import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../public/download.html', import.meta.url), 'utf8');

test('music download page presents album artwork with a safe fallback', () => {
  assert.match(html, /class="track-cover"/);
  assert.match(html, /\/api\/cover\?url=/);
  assert.match(html, /track-art-fallback/);
  assert.match(html, /downloadOptionsCover/);
});

test('lyrics are an explicit per-download choice and export as a separate LRC file', () => {
  assert.match(html, /id="downloadLyricsCheckbox"/);
  assert.match(html, /同时下载歌词（LRC）/);
  assert.match(html, /function lyricFileName\(t\)/);
  assert.match(html, /function fetchLyrics\(id\)/);
  assert.match(html, /function downloadPendingLyrics\(id, btn\)/);
  assert.match(html, /includeLyrics/);
  assert.match(html, /\.lrc/);
});

test('the existing MP3 action opens the custom download options', () => {
  assert.match(html, /openDownloadOptions\(t, dl\)/);
  assert.match(html, /downloadOptionsStart/);
  assert.doesNotMatch(html, /\b(?:alert|confirm|prompt)\s*\(/);
});


test('download page inline JavaScript remains syntactically valid', () => {
  const scripts = Array.from(html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi), match => match[1])
    .filter(source => source.trim());
  assert.ok(scripts.length > 0, 'expected at least one inline script');
  scripts.forEach(source => assert.doesNotThrow(() => new vm.Script(source)));
});

test('songguo dock: four tabs 歌单/搜索/收藏/我的，扫描只在 App 内我的页出现', () => {
  assert.match(html, /lx-dock/);
  assert.match(html, /'lxView-' \+ name/);
  assert.match(html, /{ name: 'playlists', label: '歌单'/);
  assert.match(html, /{ name: 'search', label: '搜索'/);
  assert.match(html, /{ name: 'favorites', label: '收藏'/);
  assert.match(html, /{ name: 'me', label: '我的'/);
  assert.doesNotMatch(html, /{ name: 'scan', label: '扫描'/);
  // 历史与扫描入口在「我的」里；扫描转换只在 App 内渲染，网页版不出现、不做假按钮
  assert.match(html, /lxGoHistory/);
  assert.match(html, /lxGoScan/);
  assert.match(html, /\(inApp\s*\?/);
  assert.match(html, /lx-music-mobile/);
});

test('source filter, history segments and me settings are wired', () => {
  assert.match(html, /lx-srcfilter/);
  assert.match(html, /data-seg="download"/);
  assert.match(html, /qz_musicdl_download_history_v1/);
  assert.match(html, /qz_musicdl_preview_history_v1/);
  assert.match(html, /qz_musicdl_quality/);
  assert.match(html, /lx-preview-bar/);
  assert.match(html, /\/my-playlists\?provider=/);
  assert.match(html, /我的歌单/);
});

test('me page: avatar header, grouped menu rows and playlist rows, no inline login form', () => {
  assert.match(html, /me-profile-card/);
  assert.match(html, /me-profile-avatar/);
  assert.match(html, /meStatPlaylists/);
  assert.match(html, /meStatDownloads/);
  assert.match(html, /lxPlRows/);
  assert.match(html, /我的歌单/);
  assert.match(html, /下载记录/);
  assert.match(html, /默认音质/);
  assert.match(html, /下载目录/);
  assert.match(html, /关于/);
  assert.match(html, /siteLoginModal/);
  assert.doesNotMatch(html, /<h2>本站账号登录<\/h2>/);
});

test('shelf skin: light cover-wash player, lyrics highlight, playlist shelf', () => {
  assert.match(html, /清透唱片架风/);
  assert.match(html, /YesPlayMusic/);
  assert.match(html, /shelf-sheet/);
  assert.match(html, /shelf-lyric-line/);
  assert.match(html, /--shelf-rgb/);
  assert.match(html, /plist-art/);
  assert.match(html, /shelf-bar-cover/);
  // 播放页不用毛玻璃，避免与 Dock/试听条嵌套 backdrop-blur
  assert.doesNotMatch(html, /\.shelf-sheet \{[^}]*backdrop-filter/);
});
