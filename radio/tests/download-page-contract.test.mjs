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

test('lx-style dock shell: four tabs in app, scan tab absent on web', () => {
  assert.match(html, /lx-dock/);
  assert.match(html, /'lxView-' \+ name/);
  assert.match(html, /appOnly: true/);
  assert.match(html, /if \(tab\.appOnly && !inApp\) return;/);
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
