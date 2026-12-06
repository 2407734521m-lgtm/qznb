// 回归测试：下载页试听切歌竞态。
// 旧逻辑下，上一首 play() 还在等待时切到下一首，pause() 会打断它并以
// AbortError 拒绝，页面把英文原报错（play() request was interrupted...）
// 贴到旧歌上；取源慢的旧歌还会反过来盖掉新歌的音源。本测试把
// download.html 里的试听函数抽出来，用假 audio/fetch 重放这些时序。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, '..', 'public', 'download.html'), 'utf8');
const start = html.indexOf('function detachPreviewHandlers');
const end = html.indexOf('// 下载日志走同源代理');
assert.ok(start >= 0 && end > start, 'preview functions not found in download.html');
const code = html.slice(start, end);

let statuses = {};
let countdown = { textContent: '' };
let title = { textContent: '' };
let panel = { hidden: true };

function makeAudio() {
  return {
    _src: '', paused: true, ended: false, seeking: false, currentTime: 0,
    onplay: null, onpause: null, onseeking: null, onseeked: null, onended: null, onerror: null,
    _pending: null, playMode: 'resolve',
    set src(v) { this._src = v; },
    get src() { return this._src; },
    removeAttribute() { this._src = ''; },
    load() {},
    pause() {
      this.paused = true;
      if (this._pending) {
        const p = this._pending; this._pending = null;
        const e = new Error('The play() request was interrupted by a call to pause(). https://goo.gl/LdLk22');
        e.name = 'AbortError'; p.reject(e);
      }
      if (this.onpause) this.onpause();
    },
    play() {
      if (this.playMode === 'notsupported') {
        const e = new Error('Failed to load because no supported source was found.');
        e.name = 'NotSupportedError';
        return Promise.reject(e);
      }
      if (this.playMode === 'pending') {
        return new Promise((resolve, reject) => { this._pending = { resolve, reject }; });
      }
      this.paused = false;
      const p = Promise.resolve();
      p.then(() => { if (this.onplay) this.onplay(); });
      return p;
    },
    resolvePendingPlay() {
      if (this._pending) {
        const p = this._pending; this._pending = null;
        this.paused = false; p.resolve();
        if (this.onplay) this.onplay();
      }
    },
  };
}

let audio = makeAudio();
globalThis.$ = (id) => id === 'previewAudio' ? audio
  : id === 'previewCountdown' ? countdown
  : id === 'previewTitle' ? title
  : id === 'previewPanel' ? panel
  : { textContent: '' };
globalThis.setTrackStatus = (id, text) => { statuses[String(id)] = text; };
globalThis.tracks = [
  { id: 1, name: 'Beat It', artist: 'Michael Jackson' },
  { id: 2, name: 'sweets parade', artist: '花澤香菜' },
];
globalThis.siteSession = {};
globalThis.loggedIn = true;
let fetchDelays = {};
let fetchFail = {};
globalThis.apiFetch = (url) => {
  const id = new URLSearchParams(url.split('?')[1]).get('id');
  return new Promise((resolve, reject) => setTimeout(() => {
    if (fetchFail[id]) return reject(fetchFail[id]);
    resolve({ json: () => Promise.resolve({ url: 'https://cdn.example/' + id + '.mp3', playable: true, trial: false }) });
  }, fetchDelays[id] || 0));
};
globalThis.previewTimer = null;
globalThis.previewRemaining = 30;
globalThis.previewPlayedSeconds = 0;
globalThis.previewLastCurrentTime = 0;
globalThis.previewSeq = 0;
globalThis.previewTrackId = '';

const { previewTrack, stopPreview } = new Function(
  code + '\nreturn { previewTrack, stopPreview };',
)();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const btn = () => ({ disabled: false });

test('切歌打断旧歌 play() 时不报失败，旧歌提示被清掉', async () => {
  statuses = {}; audio = makeAudio(); audio.playMode = 'pending';
  fetchDelays = { 1: 5, 2: 5 }; fetchFail = {};
  previewTrack(1, btn());
  await sleep(20);
  assert.ok(audio._pending, '旧歌 play() 应处于等待中');
  previewTrack(2, btn());
  await sleep(20);
  assert.equal(statuses['1'], '', '旧歌不应出现播放失败');
  audio.resolvePendingPlay();
  await sleep(10);
  assert.match(statuses['2'], /正在试听/);
  assert.ok(audio.src.includes('2.mp3'));
  stopPreview(true);
});

test('旧歌取源迟到时不盖掉新歌音源', async () => {
  statuses = {}; audio = makeAudio(); audio.playMode = 'resolve';
  fetchDelays = { 1: 40, 2: 5 }; fetchFail = {};
  previewTrack(1, btn());
  previewTrack(2, btn());
  await sleep(80);
  assert.ok(audio.src.includes('2.mp3'), '音源应保持新歌');
  assert.equal(statuses['1'], '');
  assert.match(statuses['2'], /正在试听/);
  stopPreview(true);
});

test('当前歌被暂停打断时提示点播放键，不贴英文原报错', async () => {
  statuses = {}; audio = makeAudio(); audio.playMode = 'pending';
  fetchDelays = { 1: 5 }; fetchFail = {};
  previewTrack(1, btn());
  await sleep(20);
  audio.pause();
  await sleep(10);
  assert.match(statuses['1'], /音源已准备好/);
  assert.doesNotMatch(statuses['1'], /play\(\)/);
  stopPreview(true);
});

test('音源不支持与网络失败都只显示中文原因', async () => {
  statuses = {}; audio = makeAudio(); audio.playMode = 'notsupported';
  fetchDelays = { 1: 5 }; fetchFail = {};
  previewTrack(1, btn());
  await sleep(20);
  assert.match(statuses['1'], /这个音源暂时放不了/);
  stopPreview(true);

  statuses = {}; audio = makeAudio();
  fetchFail = { 1: new TypeError('Failed to fetch') };
  previewTrack(1, btn());
  await sleep(20);
  assert.equal(statuses['1'], '无法试听：网络错误，请稍后重试');
  fetchFail = {}; stopPreview(true);
});

test('30 秒到限后结束状态不被迟到 error 事件覆盖', async () => {
  statuses = {}; audio = makeAudio(); audio.playMode = 'resolve';
  fetchDelays = { 1: 5 }; fetchFail = {};
  previewTrack(1, btn());
  await sleep(20);
  audio.currentTime = 31;
  await sleep(400);
  assert.equal(statuses['1'], '试听结束（30 秒）');
  assert.equal(audio.onerror, null, '到限后应已摘除事件处理');
});
