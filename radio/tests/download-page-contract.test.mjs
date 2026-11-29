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
  assert.match(html, /openDownloadOptions\(String\(t\.id\), dl\)/);
  assert.match(html, /downloadOptionsStart/);
  assert.doesNotMatch(html, /\b(?:alert|confirm|prompt)\s*\(/);
});


test('download page inline JavaScript remains syntactically valid', () => {
  const scripts = Array.from(html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi), match => match[1])
    .filter(source => source.trim());
  assert.ok(scripts.length > 0, 'expected at least one inline script');
  scripts.forEach(source => assert.doesNotThrow(() => new vm.Script(source)));
});
