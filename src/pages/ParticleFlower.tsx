import { errorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import PrimeAskCard, { CameraIcon, CameraPrimePreview } from '../components/PrimeAskCard';
import ElasticSlider from '../components/fx/ElasticSlider';
import '../styles-particle-flower.css';

// 手势变花形（2026-12-12）：思路借自 GitHub 项目 Rudra04-r/Hand-Gesture-Particle-System
// （https://github.com/Rudra04-r/Hand-Gesture-Particle-System，手指数量切粒子形状、
// 捏合缩放）与 camzymb/fire-in-hand（https://github.com/camzymb/fire-in-hand，
// 手势切花/爱心/土星等粒子造型）。只借思路自研实现，未复制两项目代码：形状目标点
// 由本站粒子自身的 seed/angle/depth 确定性算出，沿用现有粒子系统、主题配色与
// FPS 限制器，不另起 WebGL 引擎、不新增依赖、不增加粒子数。

type Point = { x: number; y: number; z: number };
type Particle = {
  seed: number; angle: number; depth: number; size: number; phase: number; tone: number; petalId: number;
  budX: number; budY: number; budZ: number; bloomX: number; bloomY: number; bloomZ: number;
  // 当前花形的实际目标位置：每帧向形状目标点 lerp（约 600–900ms 过渡），
  // 不重建粒子；花朵形时恒等于 bloom，切换形状中途再切也不跳变。
  morphX: number; morphY: number; morphZ: number;
  x: number; y: number; vx: number; vy: number; projectionScale: number; rim: boolean;
};
// 手指数量 → 粒子形状：0 花苞球、1 爱心、2 花朵、3 土星环、4 立方星、5 星系。
type MorphShape = 0 | 1 | 2 | 3 | 4 | 5;
const MORPH_SHAPES: { id: MorphShape; name: string; fingers: number; hint: string }[] = [
  { id: 0, name: '花苞球', fingers: 0, hint: '握拳' },
  { id: 1, name: '爱心', fingers: 1, hint: '伸 1 根手指' },
  { id: 2, name: '花朵', fingers: 2, hint: '伸 2 根手指' },
  { id: 3, name: '土星环', fingers: 3, hint: '伸 3 根手指' },
  { id: 4, name: '立方星', fingers: 4, hint: '伸 4 根手指' },
  { id: 5, name: '星系', fingers: 5, hint: '张开手掌' },
];
type Mode = 'gesture' | 'demo';
type ExperienceTool = 'flower' | 'write';
type InkPoint = { x: number; y: number };
type InkStroke = { points: InkPoint[]; liftedAt?: number };
type HanziCandidate = { hanzi: string; score: number };
type InkGlyph = { character: string; strokes: InkStroke[] };
type LayoutOrientation = 'portrait' | 'landscape';
type FpsLimit = 30 | 60 | 90 | 120 | 0;
type ArtTheme = 'sakura' | 'gold' | 'starsea' | 'glass';
type Artwork = { id: string; name: string; dataUrl: string; createdAt: number };
type FallingPetal = { x: number; y: number; vx: number; vy: number; rotation: number; spin: number; size: number; tone: number; life: number };
type ManagedHanziWorker = Worker & { revokeObjectUrl?: () => void };
const THEME_COLORS: Record<ArtTheme, number[][]> = {
  sakura: [[255,246,224],[255,215,224],[250,167,198],[238,126,177]],
  gold: [[255,248,207],[255,222,142],[246,184,89],[218,139,48]],
  starsea: [[225,250,255],[155,226,255],[83,178,232],[104,126,238]],
  glass: [[245,255,255],[204,239,238],[169,213,224],[195,178,236]]
};
const THEME_NAMES: Record<ArtTheme, string> = { sakura: '樱花', gold: '金色花园', starsea: '星海', glass: '玻璃花' };
const THEME_HALO_COLORS: Record<ArtTheme, string> = {
  sakura: '226,105,161', gold: '232,174,81', starsea: '94,180,235', glass: '175,213,222'
};
const THEME_CORE_COLORS: Record<ArtTheme, [string, string]> = {
  sakura: ['255,245,224', '255,205,205'], gold: ['255,249,207', '255,208,126'],
  starsea: ['231,252,255', '121,211,255'], glass: ['250,255,255', '181,226,237']
};
const THEME_CORE_DOT_COLORS: Record<ArtTheme, string> = {
  sakura: '255,242,219', gold: '255,239,190', starsea: '222,249,255', glass: '238,255,255'
};
const THEME_POLLEN_COLORS: Record<ArtTheme, string> = {
  sakura: '#ffe6ef', gold: '#ffe6a6', starsea: '#bdeeff', glass: '#dcfbff'
};

const HAND_CONNECTIONS: number[][] = [
  [0,1],[1,2],[2,3],[3,4], [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12], [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],[0,17]
];
// 固定 Tasks Vision 版本；GPU 不可用时使用 CPU 回退，避免旧版 Hands/WebGL 依赖导致无法启动。
const VISION_VERSION = '0.10.14';
const VISION_CDNS = [
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + VISION_VERSION,
  'https://unpkg.com/@mediapipe/tasks-vision@' + VISION_VERSION
];
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const MODEL_TIMEOUT_MS = 20000;

function clamp(v: number, min: number, max: number) { return Math.max(min, Math.min(max, v)); }
function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }
function distance(a: any, b: any) { return Math.hypot(a.x - b.x, a.y - b.y); }

// 数伸直的手指：食指/中指/无名指/小指看指尖到腕的距离是否明显大于近节指骨，
// 拇指阈值放严（1.25），握拳时拇指横搭掌心不会被误数。返回 0–5。
function countExtendedFingers(landmarks: any[]): number {
  if (!landmarks || landmarks.length < 21) return 0;
  const dist = (a: number, b: number) => Math.hypot(landmarks[a].x - landmarks[b].x, landmarks[a].y - landmarks[b].y);
  let count = 0;
  if (dist(4, 0) > dist(3, 0) * 1.25) count++;
  const pairs: [number, number][] = [[8, 6], [12, 10], [16, 14], [20, 18]];
  for (const [tip, pip] of pairs) {
    if (dist(tip, 0) > dist(pip, 0) * 1.08) count++;
  }
  return count;
}

// 形状目标点：由粒子自身的 seed/angle/depth 确定性算出，同一粒子每次算出同一点，
// 帧间不抖；与 bloom 同一套 3D 坐标系、同量级包围盒，缩放与相机不用另调。
// frac 取 seed 的小数部分（seed 为 0–1000 的随机数），每颗粒子固定。
function morphTarget(shape: MorphShape, p: Particle, out: Point): void {
  const frac = p.seed - Math.floor(p.seed);
  if (shape === 2) { out.x = p.bloomX; out.y = p.bloomY; out.z = p.bloomZ; return; }
  if (shape === 0 || shape === 3) {
    // 花苞球：球面均匀分布；土星环的核也是同款小球。
    const r = (shape === 0 ? 0.17 : 0.13) * Math.pow(shape === 0 ? frac : frac / 0.38, 1 / 3);
    const phi = Math.acos(clamp(p.depth, -1, 1));
    out.x = r * Math.sin(phi) * Math.cos(p.angle);
    out.y = r * Math.cos(phi) * 0.9;
    out.z = r * Math.sin(phi) * Math.sin(p.angle) * 0.8;
    if (shape === 0) return;
  }
  if (shape === 1) {
    // 爱心：经典心形参数曲线，外框乘填充系数铺满内部。
    const t = p.angle;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    const fill = 0.3 + 0.7 * Math.sqrt(frac);
    out.x = hx * 0.0165 * fill;
    out.y = -hy * 0.0165 * fill * 0.95 + 0.02;
    out.z = p.depth * 0.035 * fill;
    return;
  }
  if (shape === 3) {
    // 土星环：约 38% 粒子成核（上面已返回的是 frac < 0.38 的核），其余铺成倾斜圆环。
    if (frac < 0.38) return;
    const rr = 0.30 + ((frac - 0.38) / 0.62) * 0.14;
    const a = p.angle;
    const z0 = Math.sin(a) * rr;
    out.x = Math.cos(a) * rr;
    out.y = -z0 * 0.42 + p.depth * 0.012;
    out.z = z0 * 0.9;
    return;
  }
  if (shape === 4) {
    // 立方星：球面方向归一化到立方体表面（最大分量定边长）。
    const phi = Math.acos(clamp(p.depth, -1, 1));
    const dx = Math.sin(phi) * Math.cos(p.angle);
    const dy = Math.cos(phi);
    const dz = Math.sin(phi) * Math.sin(p.angle);
    const m = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz), 0.001);
    const s = 0.24 / m;
    out.x = dx * s; out.y = dy * s * 0.82; out.z = dz * s * 0.8;
    return;
  }
  // 星系：三条旋臂，半径越大旋得越开。
  const arm = Math.floor(frac * 3);
  const tau = Math.PI * 2;
  const angle01 = (((p.angle % tau) + tau) % tau) / tau;
  const r = 0.05 + 0.35 * Math.pow(angle01, 0.65);
  const armAngle = arm * (tau / 3) + r * 5 + p.depth * 0.15;
  out.x = Math.cos(armAngle) * r;
  out.y = p.depth * 0.03 * (1 - r * 1.5) + 0.01;
  out.z = Math.sin(armAngle) * r * 0.75;
}
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => window.setTimeout(() => reject(new Error(message)), ms))]);
}
async function loadVision(base: string) {
  const mod: any = await import(/* @vite-ignore */ base + '/vision_bundle.mjs');
  const fileset = await mod.FilesetResolver.forVisionTasks(base + '/wasm');
  return { HandLandmarker: mod.HandLandmarker, fileset };
}
function mapCoverPoint(point: any, video: HTMLVideoElement, width: number, height: number) {
  const videoWidth = video.videoWidth || width;
  const videoHeight = video.videoHeight || height;
  const scale = Math.max(width / videoWidth, height / videoHeight);
  const renderedWidth = videoWidth * scale;
  const renderedHeight = videoHeight * scale;
  const offsetX = (width - renderedWidth) / 2;
  const offsetY = (height - renderedHeight) / 2;
  return { x: (1 - point.x) * renderedWidth + offsetX, y: point.y * renderedHeight + offsetY };
}
function makeParticles(count: number): Particle[] {
  const out: Particle[] = [], TAU = Math.PI * 2;
  // 花心改用 Vogel 黄金角螺旋（phyllotaxis）生成——GitHub 上手势粒子花项目
  // （如 fuguther/gesture-christmas-tree-2）用的正是这套点阵模型：真实花心
  // 本就是 137.508° 黄金角排布，比原来的随机球状花苞更像一朵真花的心。
  // 心部粒子占约 16%，触摸槽位 21（24 个槽位里花瓣用到 0–20）。
  const heartCount = Math.round(count * 0.16);
  const GOLDEN_ANGLE = 2.399963229728653;
  for (let i = 0; i < count; i++) {
    if (i < heartCount) {
      const frac = (i + 0.5) / heartCount, r = Math.sqrt(frac), ang = i * GOLDEN_ANGLE;
      const cosA = Math.cos(ang), sinA = Math.sin(ang);
      out.push({
        seed: Math.random() * 1000, angle: ang, depth: r * 2 - 1,
        size: 0.5 + Math.pow(Math.random(), 1.5) * 0.55,
        phase: Math.random() * TAU,
        tone: r < 0.55 ? 0 : 1,
        petalId: 21,
        budX: cosA * r * 0.08, budY: 0.015 + (1 - r) * 0.03, budZ: sinA * r * 0.06,
        bloomX: cosA * r * 0.165, bloomY: -0.028 + (1 - r) * 0.02 - r * 0.006, bloomZ: sinA * r * 0.118,
        morphX: cosA * r * 0.165, morphY: -0.028 + (1 - r) * 0.02 - r * 0.006, morphZ: sinA * r * 0.118,
        x: 0, y: 0, vx: 0, vy: 0, projectionScale: 1, rim: false
      });
      continue;
    }
    const seed = Math.random() * 1000, angle = Math.random() * TAU, depth = Math.random() * 2 - 1;
    const budR = Math.pow(Math.random(), 1.55), budTheta = Math.acos(2 * Math.random() - 1);
    const budX = Math.sin(budTheta) * Math.cos(angle) * budR * 0.22;
    const budY = Math.cos(budTheta) * budR * 0.34;
    const budZ = Math.sin(budTheta) * Math.sin(angle) * budR * 0.18;

    // Three interleaved petal layers. Points fill individual petal surfaces,
    // rather than a uniform circular disk.
    const layerRoll = Math.random();
    const layer = layerRoll < 0.44 ? 0 : layerRoll < 0.8 ? 1 : 2;
    const layerScale = layer === 0 ? 1 : layer === 1 ? 0.88 : 0.76;
    const petalCount = layer === 0 ? 7 : layer === 1 ? 6 : 5;
    const petalIndex = Math.floor(Math.random() * petalCount);
    const petalPhase = layer === 0 ? 0 : layer === 1 ? Math.PI / 6 : Math.PI / 5;
    const along = 0.10 + Math.pow(Math.random(), 0.78) * 0.9;
    const widthProfile = Math.pow(Math.max(0, Math.sin(along * Math.PI)), 0.72);
    const across = (Math.random() * 2 - 1) * widthProfile * 0.105 * layerScale;
    const petalAngle = petalIndex * TAU / petalCount + petalPhase;
    const warpedAngle = petalAngle + (along - 0.5) * 0.12 + across * 0.24;
    const petalR = (0.13 + along * 0.78) * layerScale;
    const hanging = along > 0.82 && Math.random() < 0.12 ? Math.random() * 0.055 : 0;
    const layerLift = layer === 0 ? -0.035 : layer === 1 ? 0.008 : 0.052;
    const dome = Math.sin(along * Math.PI);
    const bloomX = Math.cos(warpedAngle) * petalR * 0.56 - Math.sin(warpedAngle) * across * 1.55;
    const bloomY = -dome * 0.095 + along * along * 0.11 + layerLift + hanging + across * 0.12;
    const bloomZ = Math.sin(warpedAngle) * petalR * 0.39 + Math.cos(warpedAngle) * across * 1.25
      + depth * 0.025 + (layer - 1) * 0.018;
    out.push({
      seed, angle: petalAngle, depth,
      size: 0.62 + Math.pow(Math.random(), 1.6) * 1.18,
      phase: Math.random() * TAU,
      tone: along < 0.35 ? 0 : layer === 0 ? 1 : layer === 1 ? 2 : 3,
      petalId: layer * 8 + petalIndex,
      budX, budY, budZ, bloomX, bloomY, bloomZ,
      morphX: bloomX, morphY: bloomY, morphZ: bloomZ,
      x: 0, y: 0, vx: 0, vy: 0, projectionScale: 1,
      rim: Math.abs(across) > widthProfile * 0.105 * layerScale * 0.68
    });
  }
  return out;
}

// 光晕收紧（2026-11-07 真机反馈）：原来的宽光尾在加色混合下把整朵花糊成
// 一团白光，单颗粒子显不出来。渐变衰减改陡、绘制直径同步缩小，
// 让每颗粒子回到「亮核 + 小光晕」，花的形由颗粒本身排出来。
function drawParticleSprites(colors: number[][] = THEME_COLORS.sakura): HTMLCanvasElement[] {
  return colors.map(([r,g,b], index) => {
    const sprite = document.createElement('canvas'); sprite.width = 48; sprite.height = 48;
    const ctx = sprite.getContext('2d')!;
    const glow = ctx.createRadialGradient(24,24,0.5,24,24,23);
    glow.addColorStop(0,'rgba(255,255,246,.95)');
    glow.addColorStop(0.10,'rgba('+r+','+g+','+b+',.85)');
    glow.addColorStop(0.30,'rgba('+r+','+g+','+b+',.30)');
    glow.addColorStop(0.65,'rgba('+r+','+g+','+b+',.05)');
    glow.addColorStop(1,'rgba('+r+','+g+','+b+',0)');
    ctx.fillStyle=glow; ctx.fillRect(0,0,48,48);
    ctx.globalCompositeOperation='lighter';
    const core=ctx.createRadialGradient(24,24,0,24,24,index===0?4.8:3.8);
    core.addColorStop(0,'rgba(255,255,248,.98)');
    core.addColorStop(0.45,'rgba('+r+','+g+','+b+',.72)');
    core.addColorStop(1,'rgba('+r+','+g+','+b+',0)');
    ctx.fillStyle=core; ctx.beginPath(); ctx.arc(24,24,5,0,Math.PI*2); ctx.fill();
    if(index===0||index===2){ctx.globalAlpha=.24;ctx.fillStyle='rgba(255,245,231,.9)';ctx.fillRect(23.6,10,.8,28);ctx.fillRect(10,23.6,28,.8)}
    return sprite;
  });
}

// 花瓣形精灵：给花瓣边缘（rim）粒子用。圆点光斑看起来像灰尘，
// 带尖带弧的花瓣剪影才读得出「这是花瓣」；形状比例与飘落花瓣的路径一致。
function drawPetalSprites(colors: number[][] = THEME_COLORS.sakura): HTMLCanvasElement[] {
  return colors.map(([r, g, b]) => {
    const sprite = document.createElement('canvas'); sprite.width = 64; sprite.height = 64;
    const ctx = sprite.getContext('2d')!;
    ctx.translate(32, 32);
    ctx.beginPath();
    ctx.moveTo(0, -21);
    ctx.bezierCurveTo(13.5, -14, 15.5, 6, 0, 22);
    ctx.bezierCurveTo(-15.5, 6, -13.5, -14, 0, -21);
    ctx.closePath();
    const fill = ctx.createRadialGradient(0, 2, 1, 0, 2, 24);
    fill.addColorStop(0, 'rgba(255,255,248,.95)');
    fill.addColorStop(0.35, 'rgba(' + r + ',' + g + ',' + b + ',.85)');
    fill.addColorStop(0.8, 'rgba(' + r + ',' + g + ',' + b + ',.38)');
    fill.addColorStop(1, 'rgba(' + r + ',' + g + ',' + b + ',0)');
    ctx.fillStyle = fill; ctx.fill();
    ctx.globalAlpha = .3; ctx.strokeStyle = 'rgba(255,250,244,.8)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -17); ctx.quadraticCurveTo(1.5, 0, 0, 18); ctx.stroke();
    return sprite;
  });
}

function drawSkeleton(ctx: CanvasRenderingContext2D, landmarks: any[], w: number, h: number) {
  ctx.save(); ctx.lineWidth = 1.15; ctx.strokeStyle = 'rgba(255,255,255,.64)';
  ctx.fillStyle = 'rgba(255,255,255,.82)';
  for (const [a,b] of HAND_CONNECTIONS) {
    const p = landmarks[a], q = landmarks[b];
    ctx.beginPath(); ctx.moveTo((1-p.x)*w,p.y*h); ctx.lineTo((1-q.x)*w,q.y*h); ctx.stroke();
  }
  for (const p of landmarks) {
    ctx.beginPath(); ctx.arc((1-p.x)*w,p.y*h,2.1,0,Math.PI*2); ctx.fill();
  }
  ctx.restore();
}
function drawSkeletonPreview(canvas: HTMLCanvasElement | null, landmarks: any[] | null) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const width = canvas.width, height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  if (!landmarks || landmarks.length < 21) return;

  // Fit the visible hand bounds into the small preview instead of showing a tiny full-camera coordinate map.
  const points = landmarks.map(point => ({ x: 1 - point.x, y: point.y }));
  const minX = Math.min(...points.map(point => point.x));
  const maxX = Math.max(...points.map(point => point.x));
  const minY = Math.min(...points.map(point => point.y));
  const maxY = Math.max(...points.map(point => point.y));
  const rangeX = Math.max(0.08, maxX - minX);
  const rangeY = Math.max(0.08, maxY - minY);
  const scale = Math.min((width - 44) / rangeX, (height - 34) / rangeY);
  const offsetX = (width - rangeX * scale) / 2 - minX * scale;
  const offsetY = (height - rangeY * scale) / 2 - minY * scale;
  const project = (point: { x: number; y: number }) => ({ x: offsetX + point.x * scale, y: offsetY + point.y * scale });

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,220,236,.66)';
  ctx.lineWidth = Math.max(2.2, width * 0.009);
  ctx.shadowColor = 'rgba(240,151,194,.45)';
  ctx.shadowBlur = 7;
  for (const [a, b] of HAND_CONNECTIONS) {
    const start = project(points[a]), end = project(points[b]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  for (let i = 0; i < points.length; i++) {
    const point = project(points[i]);
    const isIndexTip = i === 8;
    ctx.beginPath();
    ctx.arc(point.x, point.y, isIndexTip ? Math.max(4.2, width * 0.016) : Math.max(2.4, width * 0.009), 0, Math.PI * 2);
    ctx.fillStyle = isIndexTip ? '#f5b3d0' : 'rgba(255,245,249,.92)';
    ctx.shadowColor = isIndexTip ? 'rgba(245,157,197,.9)' : 'rgba(255,255,255,.25)';
    ctx.shadowBlur = isIndexTip ? 12 : 4;
    ctx.fill();
  }
  ctx.restore();
}


const HANZI_LOOKUP_BASE = 'https://cdn.jsdelivr.net/gh/gugray/hanzi_lookup@01f90c3ab99a8fadf0696c28e5eb097223c500db/web_demo';

function makeHanziLookupWorker(): ManagedHanziWorker {
  const source = `
    const base = '${HANZI_LOOKUP_BASE}';
    self.onmessage = async (event) => {
      const data = event.data || {};
      try {
        if (data.type === 'init') {
          importScripts(base + '/hanzi_lookup.js');
          await self.wasm_bindgen(base + '/hanzi_lookup_bg.wasm');
          self.postMessage({ type: 'ready' });
        } else if (data.type === 'lookup') {
          const raw = self.wasm_bindgen.lookup(data.strokes, 8);
          self.postMessage({ type: 'matches', requestId: data.requestId, candidates: JSON.parse(raw) });
        }
      } catch (error) {
        self.postMessage({ type: 'error', message: String(error && error.message || error) });
      }
    };
  `;
  const url = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
  const worker = new Worker(url) as ManagedHanziWorker;
  let revoked = false;
  const revokeObjectUrl = () => {
    if (revoked) return;
    URL.revokeObjectURL(url);
    revoked = true;
  };
  worker.revokeObjectUrl = revokeObjectUrl;
  worker.addEventListener('message', event => {
    if (event.data?.type === 'ready' || event.data?.type === 'error') revokeObjectUrl();
  });
  worker.addEventListener('error', revokeObjectUrl, { once: true });
  return worker;
}

function disposeHanziLookupWorker(worker: Worker | null) {
  if (!worker) return;
  (worker as ManagedHanziWorker).revokeObjectUrl?.();
  worker.terminate();
}

function normalizeInkForRecognition(strokes: InkStroke[]) {
  const points = strokes.flatMap(stroke => stroke.points);
  if (points.length < 3) return [];
  const minX = Math.min(...points.map(point => point.x));
  const maxX = Math.max(...points.map(point => point.x));
  const minY = Math.min(...points.map(point => point.y));
  const maxY = Math.max(...points.map(point => point.y));
  const span = Math.max(1, maxX - minX, maxY - minY);
  const scale = 220 / span;
  const offsetX = (256 - (maxX - minX) * scale) * 0.5;
  const offsetY = (256 - (maxY - minY) * scale) * 0.5;
  return strokes
    .filter(stroke => stroke.points.length > 1)
    .map(stroke => stroke.points.map(point => [
      Math.round(offsetX + (point.x - minX) * scale),
      Math.round(offsetY + (point.y - minY) * scale)
    ]));
}

function drawAirInkScene(ctx:CanvasRenderingContext2D,strokes:InkStroke[],committed:InkGlyph[],time:number,sizeMultiplier:number,glowMultiplier:number){
  ctx.save();ctx.globalCompositeOperation='lighter';
  const drawStroke=(stroke:InkStroke)=>{
    const points=stroke.points;if(!points.length)return;
    if(stroke.liftedAt===undefined){
      if(points.length>1){
        const first=points[0],last=points[points.length-1];
        const gradient=ctx.createLinearGradient(first.x,first.y,last.x,last.y);
        gradient.addColorStop(0,'rgba(255,229,205,.28)');
        gradient.addColorStop(.52,'rgba(247,173,206,.48)');
        gradient.addColorStop(1,'rgba(240,128,179,.26)');
        ctx.strokeStyle=gradient;ctx.lineWidth=Math.max(1.1,1.7*sizeMultiplier);
        ctx.shadowColor='rgba(244,145,190,.36)';ctx.shadowBlur=8*glowMultiplier;
        ctx.beginPath();ctx.moveTo(first.x,first.y);
        for(let i=1;i<points.length-1;i++){const p=points[i],n=points[i+1];ctx.quadraticCurveTo(p.x,p.y,(p.x+n.x)*.5,(p.y+n.y)*.5)}
        ctx.lineTo(last.x,last.y);ctx.stroke();ctx.shadowBlur=0;
      }
      return;
    }
    // 笔迹定在原地成形（用户定：写出的字不要飘）：缓动只用于透明度沉稳，
    // 不再上升 10px、不再左右摇摆，也不再生成向上飘的微尘。
    // 松开后保持连贯线条（用户定 2026-11-08）：与书写中同一条平滑曲线，
    // 改为实色发光，不再把整笔转成粒子点；亮点只沿线原地闪烁。
    const progress=clamp((time-stroke.liftedAt)/1.35,0,1),eased=progress*progress*(3-2*progress);
    if(points.length>1){
      const first=points[0],last=points[points.length-1];
      const gradient=ctx.createLinearGradient(first.x,first.y,last.x,last.y);
      gradient.addColorStop(0,'rgba(255,229,205,.92)');
      gradient.addColorStop(.52,'rgba(247,173,206,.96)');
      gradient.addColorStop(1,'rgba(240,128,179,.9)');
      ctx.save();
      ctx.globalAlpha=clamp((.78+eased*.22)*glowMultiplier,.15,1);
      ctx.strokeStyle=gradient;ctx.lineWidth=Math.max(1.6,2.4*sizeMultiplier);
      ctx.lineCap='round';ctx.lineJoin='round';
      ctx.shadowColor='rgba(244,145,190,.72)';ctx.shadowBlur=13*glowMultiplier;
      ctx.beginPath();ctx.moveTo(first.x,first.y);
      for(let i=1;i<points.length-1;i++){const p=points[i],n=points[i+1];ctx.quadraticCurveTo(p.x,p.y,(p.x+n.x)*.5,(p.y+n.y)*.5)}
      ctx.lineTo(last.x,last.y);ctx.stroke();ctx.shadowBlur=0;
      for(let i=0;i<points.length;i+=3){
        const p=points[i],phase=time*1.2+i*.37;
        ctx.globalAlpha=(.25+(0.5+0.5*Math.sin(phase))*.42)*glowMultiplier;
        ctx.fillStyle='rgba(255,231,241,.95)';ctx.beginPath();
        ctx.arc(p.x,p.y,.7+(i%4)*.15,0,Math.PI*2);ctx.fill();
      }
      ctx.restore();
    }
  };
  committed.forEach((glyph)=>glyph.strokes.forEach((stroke)=>drawStroke(stroke)));
  strokes.forEach((stroke)=>drawStroke(stroke));
  ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.restore();
}




export default function ParticleFlower() {
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handPreviewCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkStrokesRef = useRef<InkStroke[]>([]);
  const currentInkStrokeRef = useRef<InkStroke | null>(null);
  const pinchingRef = useRef(false);
  const smoothedInkPointRef = useRef<InkPoint | null>(null);
  const experienceToolRef = useRef<ExperienceTool>('flower');
  const [experienceTool, setExperienceTool] = useState<ExperienceTool>('flower');
  const [isWriting, setIsWriting] = useState(false);
  const recognitionWorkerRef = useRef<Worker | null>(null);
  const recognitionTimerRef = useRef<number>(0);
  const recognitionReadyRef = useRef(false);
  const recognitionBusyRef = useRef(false);
  const recognitionRequestIdRef = useRef(0);
  const recognizedCandidateRef = useRef('');
  const committedGlyphsRef = useRef<InkGlyph[]>([]);
  const [recognitionStatus, setRecognitionStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [recognitionCandidates, setRecognitionCandidates] = useState<HanziCandidate[]>([]);
  const [recognizedCandidate, setRecognizedCandidate] = useState('');
  const [recognizedText, setRecognizedText] = useState('');
  const [inkPhase, setInkPhase] = useState<'idle' | 'drawing' | 'lifting' | 'recognizing' | 'candidate' | 'unmatched'>('idle');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<any>(null);
  const delegateRef = useRef<'GPU' | 'CPU'>('GPU');
  const lastInferenceRef = useRef(0);
  const activeCdnRef = useRef(VISION_CDNS[0]);
  const rafRef = useRef<number>(0);
  const initialFpsLimit: FpsLimit = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 30
    : window.matchMedia('(max-width: 700px)').matches ? 60 : 0;
  const fpsLimitRef = useRef<FpsLimit>(initialFpsLimit);
  const startGuardRef = useRef(false);
  const cameraRafRef = useRef<number>(0);
  const cameraProcessRef = useRef<FrameRequestCallback | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const targetRef = useRef(0.72);
  const currentRef = useRef(0.72);
  const velocityRef = useRef(0);
  const fingerRef = useRef<Point | null>(null);
  const gestureRotationRef = useRef(0);
  const fingerTrailRef = useRef<Array<{ x: number; y: number; t: number }>>([]);
  const gestureLiftRef = useRef(0);
  // 手势变花形：当前形状（ref 供渲染循环与手势回调读，state 供界面显示）。
  const morphShapeRef = useRef<MorphShape>(2);
  // 捏合缩放：当前倍率（松开后保持）；pinchEngagedRef 为迟滞开关，防临界抖动。
  const pinchScaleRef = useRef(1);
  const pinchEngagedRef = useRef(false);
  // 手指计数去抖：候选数连续 5 帧一致才切换。
  const fingerCandidateRef = useRef<number | null>(null);
  const fingerStableFramesRef = useRef(0);
  // 自动演示轮播形状用：上一次已应用的形状下标。
  const autoMorphShapeRef = useRef(-1);
  const twoHandBoostRef = useRef(0);
  const autoDemoRef = useRef(false);
  const autoDemoStartedAtRef = useRef(0);
  const lastPetalReleaseRef = useRef(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number>(0);
  const recordingDiscardRef = useRef(false);
  const landmarksRef = useRef<any[] | null>(null);
  const hasHandRef = useRef(false);
  const experienceStartedRef = useRef(false);
  const pointerRef = useRef<Point | null>(null);
  const pointerDownRef = useRef(false);
  const modeRef = useRef<Mode>('demo');
  const [mode, setMode] = useState<Mode>('demo');
  const [layoutOrientation, setLayoutOrientation] = useState<LayoutOrientation>(() => window.matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait');
  const [fpsLimit, setFpsLimit] = useState<FpsLimit>(initialFpsLimit);
  const [qualityPreset, setQualityPreset] = useState<'auto' | 'soft' | 'standard' | 'ultra' | 'custom'>('auto');
  const [focusMode, setFocusMode] = useState(false);
  const [performanceNotice, setPerformanceNotice] = useState('设备自适应已开启');
  const [artTheme, setArtTheme] = useState<ArtTheme>('sakura');
  const artThemeRef = useRef<ArtTheme>('sakura');
  const [autoDemo, setAutoDemo] = useState(false);
  const [bloomPhase, setBloomPhase] = useState('花苞');
  const [morphShape, setMorphShape] = useState<MorphShape>(2);
  const [fingerCount, setFingerCount] = useState<number | null>(null);
  const [pinchScaleDisplay, setPinchScaleDisplay] = useState(1);
  const [signature, setSignature] = useState('');
  const [savedArtworks, setSavedArtworks] = useState<Artwork[]>(() => {
    try { return JSON.parse(window.localStorage.getItem('qznb-bloom-artworks') || '[]').slice(0, 8); }
    catch { return []; }
  });
  const [isRecording, setIsRecording] = useState(false);
  const [mediaMessage, setMediaMessage] = useState('');
  const autoFpsLowSamplesRef = useRef(0);
  const [actualFps, setActualFps] = useState(0);
  const [openness, setOpenness] = useState(18);
  const [status, setStatus] = useState('等待手掌');
  const [cameraLive, setCameraLive] = useState(false);
  const [experienceStarted, setExperienceStarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [primeOpen, setPrimeOpen] = useState(false);
  const [pendingTool, setPendingTool] = useState<ExperienceTool>('flower');
  const [loadingStage, setLoadingStage] = useState('准备手势模型');
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingElapsed, setLoadingElapsed] = useState(0);
  const loadingStartedAtRef = useRef(0);
  const [orientationFallback, setOrientationFallback] = useState(false);
  const layoutOrientationRef = useRef<LayoutOrientation>(layoutOrientation);
  const orientationFullscreenRef = useRef(false);
  const viewportRef = useRef({ width: window.innerWidth, height: window.innerHeight });
  const [error, setError] = useState('');
  const [particleCount, setParticleCount] = useState(() => {
    const mobile = window.matchMedia('(max-width: 700px)').matches;
    const cores = navigator.hardwareConcurrency || 4;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 4;
    const constrained = cores <= 4 || memory <= 4;
    return mobile ? (constrained ? 1200 : 1700) : (constrained ? 2400 : 3200);
  });
  const particleCountRef = useRef(particleCount);
  const particleRebuildTimerRef = useRef<number>(0);
  const [particleSize, setParticleSize] = useState(1);
  const particleSizeRef = useRef(1);
  const [glowIntensity, setGlowIntensity] = useState(1);
  const glowIntensityRef = useRef(1);
  // ElasticSlider 数值标签（拖动中直写 DOM，零重渲染）
  const countOutRef = useRef<HTMLOutputElement>(null);
  const sizeOutRef = useRef<HTMLOutputElement>(null);
  const glowOutRef = useRef<HTMLOutputElement>(null);
  const [hasHand, setHasHand] = useState(false);
  const lastHudRef = useRef(0);

  useEffect(() => {
    const syncCameraVisibility = () => {
      const enabled = !document.hidden;
      streamRef.current?.getVideoTracks().forEach(track => { track.enabled = enabled; });
      if (!enabled) {
        if (cameraRafRef.current) cancelAnimationFrame(cameraRafRef.current);
        cameraRafRef.current = 0;
      } else if (streamRef.current && landmarkerRef.current && cameraProcessRef.current && !cameraRafRef.current) {
        cameraRafRef.current = requestAnimationFrame(cameraProcessRef.current);
      }
    };
    document.addEventListener('visibilitychange', syncCameraVisibility);
    return () => document.removeEventListener('visibilitychange', syncCameraVisibility);
  }, []);

  const scheduleInkRecognition = useCallback(() => {
    if (recognitionTimerRef.current) window.clearTimeout(recognitionTimerRef.current);
    setInkPhase('lifting');
    recognitionTimerRef.current = window.setTimeout(() => {
      if (!recognitionReadyRef.current || recognitionBusyRef.current) {
        if (!recognitionReadyRef.current) setInkPhase('unmatched');
        return;
      }
      const normalizedStrokes = normalizeInkForRecognition(inkStrokesRef.current);
      if (!normalizedStrokes.length) {
        setInkPhase('idle');
        return;
      }
      recognitionBusyRef.current = true;
      setInkPhase('recognizing');
      const requestId = ++recognitionRequestIdRef.current;
      recognitionWorkerRef.current?.postMessage({ type: 'lookup', requestId, strokes: normalizedStrokes, limit: 8 });
    }, 1550);
  }, []);

  const stopCamera = useCallback(() => {
    if (cameraRafRef.current) cancelAnimationFrame(cameraRafRef.current);
    cameraRafRef.current = 0;
    cameraProcessRef.current = null;
    if (recognitionTimerRef.current) window.clearTimeout(recognitionTimerRef.current);
    if (recordingTimerRef.current) window.clearTimeout(recordingTimerRef.current);
    if (mediaRecorderRef.current?.state === 'recording') {
      recordingDiscardRef.current = true;
      mediaRecorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (landmarkerRef.current) {
      try { void landmarkerRef.current.close(); } catch {}
      landmarkerRef.current = null;
    }
    disposeHanziLookupWorker(recognitionWorkerRef.current);
    recognitionWorkerRef.current = null;
    recognitionReadyRef.current = false;
    recognitionBusyRef.current = false;
    setRecognitionStatus('idle');
    setInkPhase('idle');
    setCameraLive(false);
    setHasHand(false); hasHandRef.current = false;
    landmarksRef.current = null;
    fingerRef.current = null;
    pinchingRef.current = false;
    currentInkStrokeRef.current = null;
    smoothedInkPointRef.current = null;
    setIsWriting(false);
  }, []);

  // 切形状：手势、按钮、自动演示三路共用同一入口；只改目标形状，
  // 粒子在渲染循环里自行 lerp 过渡，不重建粒子。
  const applyMorphShape = useCallback((next: MorphShape) => {
    if (morphShapeRef.current === next) return;
    morphShapeRef.current = next;
    setMorphShape(next);
  }, []);

  const resetPinchScale = useCallback(() => {
    pinchScaleRef.current = 1;
    setPinchScaleDisplay(1);
  }, []);

  const setExperienceMode = useCallback((next: Mode) => {
    experienceStartedRef.current = true;
    setExperienceStarted(true);
    modeRef.current = next; setMode(next);
    if (next === 'demo') {
      autoDemoRef.current = false; setAutoDemo(false);
      experienceToolRef.current = 'flower';
      setExperienceTool('flower');
      stopCamera();
      targetRef.current = 0.18;
      setStatus('演示模式');
    } else {
      targetRef.current = 0.18;
      setStatus('等待手掌');
    }
  }, [stopCamera]);

  const startCamera = useCallback(async (tool: ExperienceTool = 'flower') => {
    if (loading || startGuardRef.current) return;
    // “进入全屏互动”不只是沉浸布局：尽量调浏览器全屏 API，失败（不支持或
    // 被拒）就继续用沉浸布局，不报错不拦截（审计 FIX-3-10）。
    if (!document.fullscreenElement) {
      try { await document.documentElement.requestFullscreen(); orientationFullscreenRef.current = true; } catch { /* 全屏不可用时继续沉浸布局 */ }
    }
    experienceToolRef.current = tool;
    setExperienceTool(tool);
    autoDemoRef.current = false; setAutoDemo(false);
    setFocusMode(false);
    targetRef.current = 0.18;
    currentRef.current = 0.18;
    velocityRef.current = 0;
    pinchingRef.current = false;
    currentInkStrokeRef.current = null;
    smoothedInkPointRef.current = null;
    setIsWriting(false);
    if (recognitionTimerRef.current) window.clearTimeout(recognitionTimerRef.current);
    disposeHanziLookupWorker(recognitionWorkerRef.current);
    recognitionWorkerRef.current = null;
    recognitionReadyRef.current = false;
    recognitionBusyRef.current = false;
    recognitionRequestIdRef.current += 1;
    recognizedCandidateRef.current = '';
    committedGlyphsRef.current = [];
    setRecognitionCandidates([]);
    setRecognizedCandidate('');
    setRecognizedText('');
    setInkPhase('idle');
    setRecognitionStatus(tool === 'write' ? 'loading' : 'idle');
    if (tool === 'write') {
      inkStrokesRef.current = [];
      try {
        const worker = makeHanziLookupWorker();
        recognitionWorkerRef.current = worker;
        worker.onmessage = (event: MessageEvent) => {
          const message = event.data || {};
          if (message.type === 'ready') {
            recognitionReadyRef.current = true;
            setRecognitionStatus('ready');
          } else if (message.type === 'matches') {
            recognitionBusyRef.current = false;
            if (message.requestId !== recognitionRequestIdRef.current) return;
            const matches = (message.candidates || [])
              .filter((item: any) => item && typeof item.hanzi === 'string')
              .slice(0, 5) as HanziCandidate[];
            setRecognitionCandidates(matches);
            const best = matches[0]?.hanzi || '';
            recognizedCandidateRef.current = best;
            setRecognizedCandidate(best);
            setInkPhase(best ? 'candidate' : 'unmatched');
          } else if (message.type === 'error') {
            recognitionBusyRef.current = false;
            recognitionReadyRef.current = false;
            setRecognitionStatus('error');
            setInkPhase('unmatched');
          }
        };
        worker.onerror = () => {
          recognitionReadyRef.current = false;
          recognitionBusyRef.current = false;
          setRecognitionStatus('error');
          setInkPhase('unmatched');
        };
        worker.postMessage({ type: 'init' });
      } catch {
        setRecognitionStatus('error');
      }
    }
    startGuardRef.current = true;
    loadingStartedAtRef.current = Date.now();
    setLoadingElapsed(0);
    setLoadingStage('正在准备手势识别');
    setLoadingProgress(8);
    setError('');
    setLoading(true);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('当前浏览器不支持摄像头，或页面不是 HTTPS 安全连接。');
      }

      // Tasks Vision 支持 GPU / CPU 双路径，并在 GPU 不可用时自动回退。
      let landmarker: any = null;
      let lastVisionError: any = null;
      for (const base of VISION_CDNS) {
        try {
          setLoadingStage('正在下载手势识别模块');
          setLoadingProgress(base === VISION_CDNS[0] ? 18 : 30);
          const vision = await withTimeout(loadVision(base), MODEL_TIMEOUT_MS, '识别库加载超时');
          for (const delegate of ['GPU', 'CPU'] as const) {
            try {
              setLoadingStage(delegate === 'GPU' ? '正在初始化图形加速' : '正在启动兼容识别模式');
              setLoadingProgress(delegate === 'GPU' ? 42 : 52);
              landmarker = await withTimeout(vision.HandLandmarker.createFromOptions(vision.fileset, {
                baseOptions: { modelAssetPath: MODEL_URL, delegate },
                runningMode: 'VIDEO',
                numHands: 2,
                minHandDetectionConfidence: 0.62,
                minHandPresenceConfidence: 0.55,
                minTrackingConfidence: 0.58
              }), MODEL_TIMEOUT_MS, '识别器初始化超时');
              delegateRef.current = delegate;
              activeCdnRef.current = base;
              break;
            } catch (error) {
              lastVisionError = error;
            }
          }
          if (landmarker) break;
        } catch (error) {
          lastVisionError = error;
        }
      }
      if (!landmarker) {
        const detail = lastVisionError instanceof Error ? lastVisionError.message : '';
        throw new Error('手部识别初始化失败' + (detail ? '：' + detail : '') + '。请检查网络后重试。');
      }
      landmarkerRef.current = landmarker;

      setLoadingStage('等待摄像头授权');
      setLoadingProgress(64);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640, max: 960 },
          height: { ideal: 480, max: 540 },
          frameRate: { ideal: 30, max: 30 }
        }
      });
      streamRef.current = stream;
      const cameraTrack = stream.getVideoTracks()[0];
      cameraTrack?.addEventListener('ended', () => {
        if (streamRef.current !== stream) return;
        stopCamera();
        setStatus('摄像头已断开');
        setError('摄像头连接已中断。请检查系统摄像头权限后重新进入体验。');
      }, { once: true });

      const video = videoRef.current;
      if (!video) throw new Error('摄像头画面容器尚未准备好。');
      setLoadingStage('正在启动摄像头');
      setLoadingProgress(78);
      video.srcObject = stream;
      await video.play();

      const handleResults = (results: any) => {
        const detectedHands = results.multiHandLandmarks || [];
        const hand = detectedHands[0];
        const secondHand = detectedHands[1];
        const firstPalm = hand?.[0] && hand?.[9] ? {
          x: (hand[0].x + hand[9].x) * 0.5,
          y: (hand[0].y + hand[9].y) * 0.5
        } : null;
        const secondPalm = secondHand?.[0] && secondHand?.[9] ? {
          x: (secondHand[0].x + secondHand[9].x) * 0.5,
          y: (secondHand[0].y + secondHand[9].y) * 0.5
        } : null;
        twoHandBoostRef.current = firstPalm && secondPalm
          ? lerp(twoHandBoostRef.current, clamp(1 - distance(firstPalm, secondPalm) / 0.72, 0, 1), 0.16)
          : lerp(twoHandBoostRef.current, 0, 0.08);
        if (!hand) {
          landmarksRef.current = null; fingerRef.current = null;
          fingerCandidateRef.current = null;
          fingerStableFramesRef.current = 0;
          pinchEngagedRef.current = false;
          setFingerCount(null);
          if (pinchingRef.current) {
            pinchingRef.current = false;
            if (currentInkStrokeRef.current) currentInkStrokeRef.current.liftedAt = performance.now() / 1000;
            currentInkStrokeRef.current = null;
            smoothedInkPointRef.current = null;
            setIsWriting(false);
            scheduleInkRecognition();
          }
          targetRef.current = 0.18; hasHandRef.current = false; setHasHand(false);
          gestureRotationRef.current = lerp(gestureRotationRef.current, 0, 0.06);
          gestureLiftRef.current = lerp(gestureLiftRef.current, 0, 0.06);
          return;
        }
        landmarksRef.current = hand;
        const wrist = hand[0], middleBase = hand[9];
        const tips = [4,8,12,16,20].map(i => hand[i]);
        const base = Math.max(0.001, distance(wrist, middleBase));
        const ratio = tips.reduce((sum, p) => sum + distance(wrist,p), 0) / tips.length / base;
        const raw = clamp((ratio - 1.02) / 1.12, 0, 1);
        targetRef.current = lerp(targetRef.current, raw, 0.2);
        if (experienceToolRef.current === 'flower') {
          // 捏合缩放：拇指食指距离（以掌宽归一化）映射整体倍率。
          // 迟滞开关：捏到 0.75 以下才接管，张到 1.0 以上才放手，松开保持倍率。
          // 只有拇指与食指都伸直时才接管——握拳时两指尖也很近，不加这道门
          // 会把闭合花的动作误认成捏合，花越捏越小。捏合接管期间暂停手指计数。
          const pinchRatio = distance(hand[4], hand[8]) / base;
          const thumbExtended = distance(hand[4], hand[0]) > distance(hand[3], hand[0]) * 1.25;
          const indexExtended = distance(hand[8], hand[0]) > distance(hand[6], hand[0]) * 1.08;
          const pinchGated = thumbExtended && indexExtended;
          if (pinchGated && (pinchEngagedRef.current ? pinchRatio < 1.0 : pinchRatio < 0.75)) {
            pinchEngagedRef.current = true;
            const targetScale = clamp(0.65 + ((pinchRatio - 0.15) / 0.6) * 0.85, 0.6, 1.6);
            pinchScaleRef.current = lerp(pinchScaleRef.current, targetScale, 0.25);
            fingerCandidateRef.current = null;
            fingerStableFramesRef.current = 0;
          } else {
            pinchEngagedRef.current = false;
            // 手指数量数形状：候选数连续 5 帧一致才切换，防抖动乱跳。
            const counted = countExtendedFingers(hand);
            if (counted === fingerCandidateRef.current) fingerStableFramesRef.current += 1;
            else { fingerCandidateRef.current = counted; fingerStableFramesRef.current = 1; }
            if (fingerStableFramesRef.current >= 5) {
              setFingerCount(counted);
              applyMorphShape(counted as MorphShape);
            }
          }
        }
        const index = hand[8];
        const mapped = mapCoverPoint(index, video, viewportRef.current.width, viewportRef.current.height);
        const screenPoint = { x: mapped.x, y: mapped.y };
        fingerRef.current = { ...screenPoint, z: index.z || 0 };
        gestureLiftRef.current = lerp(gestureLiftRef.current, clamp((0.5 - hand[9].y) * 0.42, -0.18, 0.18), 0.075);
        if (experienceToolRef.current === 'flower') {
          const horizontalOffset = screenPoint.x / Math.max(1, viewportRef.current.width) - 0.5;
          gestureRotationRef.current = lerp(gestureRotationRef.current, clamp(horizontalOffset * 0.3, -0.14, 0.14), 0.08);
          fingerTrailRef.current.push({ x: screenPoint.x, y: screenPoint.y, t: performance.now() });
          if (fingerTrailRef.current.length > 12) fingerTrailRef.current.shift();
        }

        if (experienceToolRef.current === 'write') {
          // 以掌宽归一化拇指与食指指尖距离；双阈值迟滞可减少笔尖临界抖动。
          const pinchRatio = distance(hand[4], hand[8]) / base;
          const drawNow = pinchingRef.current ? pinchRatio < 0.48 : pinchRatio < 0.34;
          if (drawNow) {
            // If the user adds another stroke, treat it as continuation of this character,
            // dismiss the provisional guess and recognize the combined original strokes again.
            if (recognizedCandidateRef.current) {
              recognizedCandidateRef.current = '';
              setRecognizedCandidate('');
              setRecognitionCandidates([]);
            }
            const previous = smoothedInkPointRef.current;
            const smooth = previous
              ? { x: lerp(previous.x, screenPoint.x, 0.48), y: lerp(previous.y, screenPoint.y, 0.48) }
              : screenPoint;
            if (!pinchingRef.current) {
              pinchingRef.current = true;
              recognitionRequestIdRef.current += 1;
              recognitionBusyRef.current = false;
              if (recognitionTimerRef.current) window.clearTimeout(recognitionTimerRef.current);
              setInkPhase('drawing');
              setRecognitionCandidates([]);
              const stroke: InkStroke = { points: [smooth] };
              inkStrokesRef.current.push(stroke);
              currentInkStrokeRef.current = stroke;
              setIsWriting(true);
            } else if (currentInkStrokeRef.current) {
              const points = currentInkStrokeRef.current.points;
              const last = points[points.length - 1];
              if (!last || Math.hypot(smooth.x - last.x, smooth.y - last.y) > 1.2) points.push(smooth);
            }
            smoothedInkPointRef.current = smooth;
                } else if (pinchingRef.current) {
            pinchingRef.current = false;
            if (currentInkStrokeRef.current) currentInkStrokeRef.current.liftedAt = performance.now() / 1000;
            currentInkStrokeRef.current = null;
            smoothedInkPointRef.current = null;
            setIsWriting(false);
            scheduleInkRecognition();
          }
        }
        hasHandRef.current = true; setHasHand(true);
      };

      // 第一帧完成模型预热后再撤下加载遮罩。
      const firstResults = landmarkerRef.current.detectForVideo(video, performance.now());
      handleResults({ multiHandLandmarks: firstResults?.landmarks || [] });
      setLoadingStage('手势识别已就绪');
      setLoadingProgress(100);
      modeRef.current = 'gesture';
      setMode('gesture');
      setCameraLive(true);
      setStatus(tool === 'write' ? '捏合拇指与食指开始书写' : '等待手掌');
      experienceStartedRef.current = true;
      setExperienceStarted(true);
      setPerformanceNotice(delegateRef.current === 'CPU'
        ? '兼容识别模式已启用，帧率自动优化'
        : 'GPU 手势识别已启用');
      setLoading(false);
      startGuardRef.current = false;

      let lastVideoTime = -1;
      let failures = 0;
      const process: FrameRequestCallback = () => {
        if (document.hidden) {
          cameraRafRef.current = 0;
          return;
        }
        const currentVideo = videoRef.current;
        if (!streamRef.current || !currentVideo || !landmarkerRef.current) return;
        const interval = delegateRef.current === 'CPU' ? 1000 / 20 : 1000 / 24;
        const now = performance.now();
        if (!document.hidden && currentVideo.readyState >= 2
          && currentVideo.currentTime !== lastVideoTime
          && now - lastInferenceRef.current >= interval) {
          lastVideoTime = currentVideo.currentTime;
          lastInferenceRef.current = now;
          try {
            const results = landmarkerRef.current.detectForVideo(currentVideo, now);
            handleResults({ multiHandLandmarks: results?.landmarks || [] });
            failures = 0;
          } catch {
            failures++;
            if (failures >= 3) {
              setError('手部识别连续失败，请重新开启手势。');
              stopCamera();
              return;
            }
          }
        }
        if (streamRef.current && !document.hidden) cameraRafRef.current = requestAnimationFrame(process);
      };
      cameraProcessRef.current = process;
      if (!document.hidden) cameraRafRef.current = requestAnimationFrame(process);
    } catch (error) {
      stopCamera();
      const inWeChat = /MicroMessenger/i.test(navigator.userAgent || '');
      setError(inWeChat
        ? '微信内置浏览器可能限制摄像头。请点右上角菜单，选择“在浏览器打开”，再允许摄像头权限。'
        : errorMessage(error, '摄像头启动失败。请检查浏览器权限。'));
      setLoading(false);
      startGuardRef.current = false;
    }
  }, [loading, stopCamera, scheduleInkRecognition, applyMorphShape]);

  useEffect(() => {
    if (!loading) return;
    const timer = window.setInterval(() => {
      setLoadingElapsed(Math.max(0, (Date.now() - loadingStartedAtRef.current) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [loading]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    return () => window.cancelAnimationFrame(frame);
  }, [layoutOrientation, orientationFallback]);

  const changeOrientation = useCallback(async (next: LayoutOrientation) => {
    // Choosing a layout in the settings panel must not enter fullscreen by itself.
    layoutOrientationRef.current = next;
    setLayoutOrientation(next);
    setOrientationFallback(next === 'landscape' && !window.matchMedia('(orientation: landscape)').matches);
    // “横屏”不只是布局 class：已在全屏时顺手锁方向，锁不住就只用布局横屏（审计 FIX-3-10）。
    try {
      if (next === 'landscape') await (screen as any).orientation?.lock?.('landscape');
      else (screen as any).orientation?.unlock?.();
    } catch { /* 方向锁不可用时继续用布局横屏 */ }
  }, []);

  const applyQualityPreset = useCallback((preset: 'auto' | 'soft' | 'standard' | 'ultra') => {
    const mobile = window.matchMedia('(max-width: 700px)').matches;
    const cores = navigator.hardwareConcurrency || 4;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory || 4;
    const limitedDevice = cores <= 4 || memory <= 4;
    const config = preset === 'soft'
      ? { count: mobile ? 1000 : 2000, size: 0.9, glow: 0.78, fps: 30 as FpsLimit }
      : preset === 'standard'
        ? { count: mobile ? 1600 : 3000, size: 1, glow: 1, fps: (mobile ? 60 : 0) as FpsLimit }
        : preset === 'ultra'
          ? { count: mobile ? 2800 : 5200, size: 1.1, glow: 1.22, fps: 0 as FpsLimit }
          : { count: mobile ? (limitedDevice ? 1200 : 1800) : (limitedDevice ? 2400 : 3600), size: 1, glow: 1, fps: (mobile ? (limitedDevice ? 45 : 60) : 0) as FpsLimit };
    setQualityPreset(preset);
    particleCountRef.current = config.count; setParticleCount(config.count);
    particleSizeRef.current = config.size; setParticleSize(config.size);
    glowIntensityRef.current = config.glow; setGlowIntensity(config.glow);
    fpsLimitRef.current = config.fps; setFpsLimit(config.fps);
    autoFpsLowSamplesRef.current = 0;
    setPerformanceNotice(preset === 'auto' ? '已按设备能力自动配置' : '已应用画质预设');
    if (particleRebuildTimerRef.current) window.clearTimeout(particleRebuildTimerRef.current);
    particleRebuildTimerRef.current = window.setTimeout(() => { particlesRef.current = makeParticles(config.count); }, 140);
  }, []);

  const exitExperience = useCallback(async () => {
    stopCamera();
    try { (screen as any).orientation?.unlock?.(); } catch {}
    if (orientationFullscreenRef.current && document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch {}
    }
    orientationFullscreenRef.current = false;
    navigate('/explore');
  }, [navigate, stopCamera]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    if (!ctx) return;
    let width = 0, height = 0, dpr = 1, lastTime = 0, lastRenderedTime = 0, fpsWindowStart = 0, fpsFrames = 0;
    const mobile = window.matchMedia('(max-width: 700px)').matches;
    const cores = navigator.hardwareConcurrency || 4;
    const memory = (navigator as any).deviceMemory || 4;
    const lowEnd = cores <= 4 || memory <= 4;
    const count = particleCountRef.current;
    particlesRef.current = makeParticles(count);
    const spritePalettes: Record<ArtTheme, HTMLCanvasElement[]> = {
      sakura: drawParticleSprites(THEME_COLORS.sakura),
      gold: drawParticleSprites(THEME_COLORS.gold),
      starsea: drawParticleSprites(THEME_COLORS.starsea),
      glass: drawParticleSprites(THEME_COLORS.glass)
    };
    const petalPalettes: Record<ArtTheme, HTMLCanvasElement[]> = {
      sakura: drawPetalSprites(THEME_COLORS.sakura),
      gold: drawPetalSprites(THEME_COLORS.gold),
      starsea: drawPetalSprites(THEME_COLORS.starsea),
      glass: drawPetalSprites(THEME_COLORS.glass)
    };
    const fallingPetals: FallingPetal[] = [];
    // 形状过渡的复用暂存点与时间常数（每帧每粒子复用同一对象，不分配新对象）。
    const morphTmp: Point = { x: 0, y: 0, z: 0 };
    const morphTau = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.35 : mobile ? 0.3 : 0.22;
    const pollen = Array.from({ length: mobile ? 26 : 54 }, () => ({ x: Math.random(), y: Math.random(), speed: 5 + Math.random() * 12, phase: Math.random() * Math.PI * 2, size: 0.5 + Math.random() * 1.5 }));
    const petalTouchTargets = new Float32Array(24);
    const petalTouchCurrent = new Float32Array(24);
    const resize = () => {
      const forcedLandscape = layoutOrientationRef.current === 'landscape' && window.innerWidth < window.innerHeight;
      width = forcedLandscape ? window.innerHeight : window.innerWidth;
      height = forcedLandscape ? window.innerWidth : window.innerHeight;
      viewportRef.current = { width, height };
      dpr = Math.min(window.devicePixelRatio || 1, mobile ? (lowEnd ? 1 : 1.25) : 1.6);
      canvas.width = Math.round(width*dpr); canvas.height = Math.round(height*dpr);
      canvas.style.width = width + 'px'; canvas.style.height = height + 'px';
      ctx.setTransform(dpr,0,0,dpr,0,0);
      const previewCanvas = handPreviewCanvasRef.current;
      if (previewCanvas) {
        const previewWidth = Math.round(280 * Math.min(dpr, 2));
        const previewHeight = Math.round(190 * Math.min(dpr, 2));
        if (previewCanvas.width !== previewWidth || previewCanvas.height !== previewHeight) {
          previewCanvas.width = previewWidth;
          previewCanvas.height = previewHeight;
        }
      }
    };
    resize();
    const render = (time: number) => {
      if (document.hidden) {
        rafRef.current = 0;
        return;
      }
      rafRef.current = requestAnimationFrame(render);
      const targetFps = fpsLimitRef.current;
      const frameInterval = targetFps > 0 ? 1000 / targetFps : 0;
      if (frameInterval && time - lastRenderedTime < frameInterval - 0.5) return;
      const elapsed = lastTime ? (time-lastTime)/1000 : 1/60;
      const dt = Math.min(0.05, Math.max(0.001, elapsed));
      lastRenderedTime = time;
      lastTime = time;
      if (autoDemoRef.current && modeRef.current === 'demo' && experienceToolRef.current === 'flower') {
        const cycle = Math.max(0, time - autoDemoStartedAtRef.current) * 0.001 * 0.42;
        targetRef.current = 0.18 + 0.78 * (0.5 - 0.5 * Math.cos(cycle));
        // 自动演示每 4 秒轮播一个形状：花苞球 → 爱心 → 花朵 → 土星环 → 立方星 → 星系。
        const autoShape = Math.floor(Math.max(0, time - autoDemoStartedAtRef.current) / 4000) % 6 as MorphShape;
        if (autoShape !== autoMorphShapeRef.current) {
          autoMorphShapeRef.current = autoShape;
          morphShapeRef.current = autoShape;
          setMorphShape(autoShape);
        }
      }
      const spring = 18, damping = 8.5;
      const accel = (targetRef.current-currentRef.current)*spring - velocityRef.current*damping;
      velocityRef.current += accel*dt;
      currentRef.current = clamp(currentRef.current + velocityRef.current*dt, 0, 1);
      const opennessNow = currentRef.current;
      const now = time * 0.001;
      const cx = width * 0.5;
      const cy = height * (!experienceStartedRef.current && mobile ? 0.53 : 0.5) - gestureLiftRef.current * height;
      // 捏合缩放乘到整体 scale；松开后 pinchScaleRef 保持，大小不变。
      const scale = Math.min(width * 0.88, height * 1.05) * pinchScaleRef.current;

      const finger = modeRef.current === 'gesture' ? fingerRef.current : pointerRef.current;
      // 清屏后重绘，保证高刷下没有叠帧过曝或拖影残留。
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation='source-over';

      if (experienceToolRef.current === 'flower') {
        const ps = particlesRef.current;
        const yaw = now*.085 + Math.sin(now*.17)*.025 + gestureRotationRef.current;
        const cosYaw=Math.cos(yaw),sinYaw=Math.sin(yaw);
        const pitch=.2+Math.sin(now*.13)*.018;
        const cosPitch=Math.cos(pitch),sinPitch=Math.sin(pitch);
        const cameraDistance=2.65,breathing=1+Math.sin(now*.68)*.006;
        const halo=ctx.createRadialGradient(cx,cy,scale*.08,cx,cy,scale*.82);
        const haloBoost = twoHandBoostRef.current * 0.055;
        halo.addColorStop(0,'rgba('+THEME_HALO_COLORS[artThemeRef.current]+','+(.05+opennessNow*.05+haloBoost)+')');
        halo.addColorStop(1,'rgba(120,50,105,0)');
        ctx.fillStyle=halo;ctx.fillRect(0,0,width,height);
        // A warm inner light gives the layered flower a visible centre and a gentle breathing pulse.
        const corePulse = 0.92 + Math.sin(now * 1.15) * 0.08;
        const coreRadius = scale * (0.025 + opennessNow * 0.012) * corePulse;
        const coreGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreRadius * 4.2);
        coreGlow.addColorStop(0, 'rgba('+THEME_CORE_COLORS[artThemeRef.current][0]+','+(.26+haloBoost)+')');
        coreGlow.addColorStop(.18, 'rgba('+THEME_CORE_COLORS[artThemeRef.current][1]+',.12)');
        coreGlow.addColorStop(1, 'rgba(244,144,190,0)');
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = coreGlow; ctx.beginPath(); ctx.arc(cx, cy, coreRadius * 4.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba('+THEME_CORE_DOT_COLORS[artThemeRef.current]+',.30)'; ctx.beginPath(); ctx.arc(cx, cy, coreRadius * .55, 0, Math.PI * 2); ctx.fill();
        ctx.restore();

        // Additive prebuilt sprites avoid per-frame sorting and per-particle canvas paths.
        // Detect the touched petal first; then pull that entire petal gently toward the bloom centre.
        petalTouchTargets.fill(0);
        const contactRadius = scale * 0.072;
        const contactRadiusSquared = contactRadius * contactRadius;
        for(let i=0;i<ps.length;i++){
          const p=ps[i];
          // 形状过渡：每颗粒子向当前形状目标点 lerp；时间常数约 0.22s，
          // 约 600–900ms 到位。手机与减弱动效降一档（0.30–0.35s），防卡顿。
          morphTarget(morphShapeRef.current, p, morphTmp);
          const morphK = 1 - Math.exp(-dt / morphTau);
          p.morphX = lerp(p.morphX, morphTmp.x, morphK);
          p.morphY = lerp(p.morphY, morphTmp.y, morphK);
          p.morphZ = lerp(p.morphZ, morphTmp.z, morphK);
          let worldX=lerp(p.budX,p.morphX,opennessNow)*breathing;
          let worldY=lerp(p.budY,p.morphY,opennessNow)*breathing;
          let worldZ=lerp(p.budZ,p.morphZ,opennessNow);
          const flow=Math.sin(now*.38+p.seed*.013+p.phase)*.0058+Math.cos(now*.23+p.seed*.009)*.0034;
          worldX+=Math.cos(p.angle+now*.12)*flow;
          worldY+=Math.sin(now*.31+p.phase)*.004;
          worldZ+=Math.sin(p.angle*1.4+now*.29+p.phase)*.005;
          const rotatedX=worldX*cosYaw-worldZ*sinYaw,rotatedZ=worldX*sinYaw+worldZ*cosYaw;
          const cameraY=worldY*cosPitch-rotatedZ*sinPitch,cameraZ=worldY*sinPitch+rotatedZ*cosPitch;
          const perspective=clamp(cameraDistance/(cameraDistance-cameraZ),.78,1.28);
          p.x=cx+rotatedX*scale*perspective;
          p.y=cy+cameraY*scale*perspective;
          p.projectionScale=perspective;

          if(finger&&opennessNow>.25){
            const dx=finger.x-p.x,dy=finger.y-p.y,d2=dx*dx+dy*dy;
            if(d2<contactRadiusSquared){
              const touch=1-d2/contactRadiusSquared;
              const strength=touch*touch*(3-2*touch);
              if(strength>petalTouchTargets[p.petalId])petalTouchTargets[p.petalId]=strength;
            }
          }
        }
        // Fast response on contact, slower release for a soft elastic return.
        for(let petal=0;petal<petalTouchCurrent.length;petal++){
          const target=petalTouchTargets[petal];
          const speed = target > petalTouchCurrent[petal] ? 0.34 : 0.095;
          petalTouchCurrent[petal]=lerp(petalTouchCurrent[petal],target,speed);
        }

        ctx.globalCompositeOperation='lighter';
        for(let i=0;i<ps.length;i++){
          const p=ps[i];
          const touch=petalTouchCurrent[p.petalId];
          const contraction=touch*.48;
          // The petal folds radially toward its own flower centre, not toward the fingertip.
          const x=cx+(p.x-cx)*(1-contraction);
          const y=cy+(p.y-cy)*(1-contraction);
          const twinkle=.78+Math.sin(p.phase+now*(.75+p.tone*.08))*.12;
          const depthScale=.82+p.projectionScale*.2;
          const size=p.size*particleSizeRef.current*depthScale*(1+touch*.14);
          const alpha=clamp((.34+opennessNow*.16)*twinkle*glowIntensityRef.current*(1+touch*.42),0,.96);
          const sprite=spritePalettes[artThemeRef.current][p.tone],diameter=size*5.1;
          ctx.globalAlpha=alpha;
          ctx.drawImage(sprite,x-diameter*.5,y-diameter*.5,diameter,diameter);
          if (p.rim) {
            // Rim particles wear a petal silhouette over their glow, swaying
            // with the same phase that drives their twinkle.
            const petalSprite = petalPalettes[artThemeRef.current][p.tone];
            const pd = diameter * 1.18;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(p.angle + Math.sin(now * .6 + p.phase) * .35);
            ctx.globalAlpha = Math.min(.85, alpha * .95);
            ctx.drawImage(petalSprite, -pd * .5, -pd * .5, pd, pd);
            ctx.restore();
          }
        }
        ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        for (const mote of pollen) {
          const x = mote.x * width + Math.sin(now * 0.22 + mote.phase) * 8;
          const y = (mote.y * height + now * mote.speed) % Math.max(1, height);
          const alpha = 0.12 + 0.1 * (0.5 + 0.5 * Math.sin(now + mote.phase));
          ctx.globalAlpha = alpha * (0.65 + opennessNow * 0.55) * glowIntensityRef.current;
          ctx.fillStyle = THEME_POLLEN_COLORS[artThemeRef.current];
          ctx.beginPath(); ctx.arc(x, y, mote.size, 0, Math.PI * 2); ctx.fill();
        }
        if (opennessNow > 0.72 && now - lastPetalReleaseRef.current > 3.4 && fallingPetals.length < 14) {
          lastPetalReleaseRef.current = now;
          for (let i = 0; i < 3; i++) fallingPetals.push({
            x: cx + (Math.random() - 0.5) * scale * 0.52, y: cy + (Math.random() - 0.5) * scale * 0.28,
            vx: (Math.random() - 0.5) * 22, vy: 10 + Math.random() * 18,
            rotation: Math.random() * Math.PI * 2, spin: (Math.random() - 0.5) * 1.2,
            size: 4 + Math.random() * 7, tone: 1 + Math.floor(Math.random() * 3), life: 0
          });
        }
        const petalColors = THEME_COLORS[artThemeRef.current];
        for (let i = fallingPetals.length - 1; i >= 0; i--) {
          const petal = fallingPetals[i];
          petal.life += dt; petal.x += petal.vx * dt; petal.y += petal.vy * dt;
          petal.vx += Math.sin(now * 1.4 + i) * 3 * dt; petal.vy += 5 * dt; petal.rotation += petal.spin * dt;
          if (petal.life > 5.5 || petal.y > height + 30) { fallingPetals.splice(i, 1); continue; }
          const fade = clamp(1 - petal.life / 5.5, 0, 1), color = petalColors[petal.tone];
          ctx.save(); ctx.translate(petal.x, petal.y); ctx.rotate(petal.rotation);
          ctx.globalAlpha = clamp(fade * 0.72 * glowIntensityRef.current, 0, 1);
          ctx.fillStyle = 'rgba('+color[0]+','+color[1]+','+color[2]+',.88)';
          ctx.shadowColor = 'rgba('+color[0]+','+color[1]+','+color[2]+',.7)'; ctx.shadowBlur = 10 * glowIntensityRef.current;
          ctx.beginPath(); ctx.moveTo(0, -petal.size);
          ctx.bezierCurveTo(petal.size * .9, -petal.size * .65, petal.size * .9, petal.size * .55, 0, petal.size);
          ctx.bezierCurveTo(-petal.size * .9, petal.size * .55, -petal.size * .9, -petal.size * .65, 0, -petal.size);
          ctx.fill(); ctx.restore();
        }
        ctx.restore();
      }
      if (experienceToolRef.current !== 'write' && landmarksRef.current && modeRef.current==='gesture') {
        drawSkeleton(ctx,landmarksRef.current,width,height);
      }
      if (experienceToolRef.current === 'write') {
        drawAirInkScene(
          ctx,
          inkStrokesRef.current,
          committedGlyphsRef.current,
          now,
          particleSizeRef.current,
          glowIntensityRef.current
        );
        drawSkeletonPreview(handPreviewCanvasRef.current, landmarksRef.current && modeRef.current === 'gesture' ? landmarksRef.current : null);
      }
      // 花朵模式才在主画布显示食指牵引光点；书写模式把手势骨骼独立收纳到角落预览窗。
      if (experienceToolRef.current !== 'write' && finger && modeRef.current === 'gesture') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const tipGlow = ctx.createRadialGradient(finger.x, finger.y, 0, finger.x, finger.y, 34);
        tipGlow.addColorStop(0, 'rgba(255,238,224,.92)');
        tipGlow.addColorStop(0.16, 'rgba(255,164,204,.48)');
        tipGlow.addColorStop(1, 'rgba(231,84,154,0)');
        ctx.fillStyle = tipGlow;
        ctx.beginPath();
        ctx.arc(finger.x, finger.y, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,247,235,.95)';
        ctx.beginPath();
        ctx.arc(finger.x, finger.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (experienceToolRef.current === 'flower' && fingerTrailRef.current.length > 1) {
        const trail = fingerTrailRef.current.filter(point => time - point.t < 260);
        fingerTrailRef.current = trail;
        if (trail.length > 1) {
          ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          for (let i = 1; i < trail.length; i++) {
            const age = clamp(1 - (time - trail[i].t) / 260, 0, 1);
            ctx.strokeStyle = 'rgba(255,190,216,' + (age * 0.2) + ')';
            ctx.lineWidth = 1 + age * 2.2;
            ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
          }
          ctx.restore();
        }
      }
      if (modeRef.current==='demo' && !autoDemoRef.current) {
        const p=pointerRef.current || {x:cx,y:cy};
        ctx.save(); ctx.strokeStyle='rgba(255,244,235,.75)'; ctx.lineWidth=1;
        ctx.beginPath(); ctx.moveTo(p.x-8,p.y); ctx.lineTo(p.x+8,p.y); ctx.moveTo(p.x,p.y-8); ctx.lineTo(p.x,p.y+8); ctx.stroke();
        ctx.beginPath(); ctx.arc(p.x,p.y,13,0,Math.PI*2); ctx.strokeStyle='rgba(255,244,235,.22)'; ctx.stroke(); ctx.restore();
      }
      fpsFrames++;
      if (!fpsWindowStart) fpsWindowStart = time;
      if (time - fpsWindowStart >= 1000) {
        setActualFps(Math.round(fpsFrames * 1000 / (time - fpsWindowStart)));
        fpsFrames = 0; fpsWindowStart = time;
      }
      if (time-lastHudRef.current>500) {
        lastHudRef.current=time;
        const percent=Math.round(opennessNow*100);
        setOpenness(percent);
        setPinchScaleDisplay(pinchScaleRef.current);
        setBloomPhase(fallingPetals.length > 0 && opennessNow > 0.62 ? '花瓣飘散' : percent > 68 ? '盛放' : percent > 30 ? '初绽' : '花苞');
        if (modeRef.current==='gesture') setStatus(!hasHandRef.current ? '等待手掌' : percent<28 ? '花苞' : percent>68 ? '绽放' : '舒展中');
        else setStatus('演示模式');
      }
    };
    const syncRenderVisibility = () => {
      if (document.hidden) {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      } else if (!rafRef.current) {
        lastTime = 0;
        lastRenderedTime = 0;
        fpsWindowStart = 0;
        fpsFrames = 0;
        rafRef.current = requestAnimationFrame(render);
      }
    };
    if (!document.hidden) rafRef.current = requestAnimationFrame(render);
    window.addEventListener('resize',resize);
    document.addEventListener('visibilitychange',syncRenderVisibility);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('resize',resize);
      document.removeEventListener('visibilitychange',syncRenderVisibility);
    };
  }, []);

  useEffect(() => {
    modeRef.current=mode;
    if (mode==='demo') {
      targetRef.current=0.18;
      setStatus('演示模式');
    }
  }, [mode]);

  // Auto quality only steps down after several consecutive slow samples; it never
  // oscillates upward mid-session or overrides a manually selected preset.
  useEffect(() => {
    if (!experienceStarted || qualityPreset !== 'auto' || actualFps <= 0) {
      autoFpsLowSamplesRef.current = 0;
      return;
    }
    const mobile = window.matchMedia('(max-width: 700px)').matches;
    const floor = fpsLimit === 0 ? (mobile ? 42 : 48) : Math.max(22, Math.min(48, fpsLimit * 0.68));
    if (actualFps < floor) autoFpsLowSamplesRef.current += 1;
    else autoFpsLowSamplesRef.current = 0;
    if (autoFpsLowSamplesRef.current >= 4 && particleCountRef.current > 800) {
      const next = Math.max(800, Math.round((particleCountRef.current * 0.82) / 200) * 200);
      autoFpsLowSamplesRef.current = 0;
      particleCountRef.current = next; setParticleCount(next);
      setPerformanceNotice('帧率偏低，已自动降低粒子密度');
      if (particleRebuildTimerRef.current) window.clearTimeout(particleRebuildTimerRef.current);
      particleRebuildTimerRef.current = window.setTimeout(() => { particlesRef.current = makeParticles(next); }, 160);
    }
  }, [actualFps, experienceStarted, mode, qualityPreset, fpsLimit]);

  const saveArtworkImage = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return '';
    const output = document.createElement('canvas');
    const scale = Math.min(1, 1200 / Math.max(canvas.width, canvas.height));
    output.width = Math.max(1, Math.round(canvas.width * scale));
    output.height = Math.max(1, Math.round(canvas.height * scale));
    const ctx = output.getContext('2d');
    if (!ctx) return '';
    ctx.fillStyle = '#100b16'; ctx.fillRect(0, 0, output.width, output.height);
    ctx.drawImage(canvas, 0, 0, output.width, output.height);
    if (signature.trim()) {
      ctx.font = '18px sans-serif'; ctx.fillStyle = 'rgba(255,235,244,.82)';
      ctx.textAlign = 'right'; ctx.fillText(signature.trim().slice(0, 24), output.width - 18, output.height - 18);
    }
    return output.toDataURL('image/png');
  }, [signature]);

  const saveArtworkToDevice = useCallback(() => {
    const dataUrl = saveArtworkImage();
    if (!dataUrl) return;
    const link = document.createElement('a'); link.href = dataUrl;
    link.download = '指尖生花-' + THEME_NAMES[artThemeRef.current] + '.png'; link.click();
    setMediaMessage('作品图片已在本地生成');
  }, [saveArtworkImage]);

  const collectArtwork = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const thumbnail = document.createElement('canvas');
    const scale = Math.min(1, 420 / Math.max(canvas.width, canvas.height));
    thumbnail.width = Math.max(1, Math.round(canvas.width * scale));
    thumbnail.height = Math.max(1, Math.round(canvas.height * scale));
    const ctx = thumbnail.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#100b16'; ctx.fillRect(0, 0, thumbnail.width, thumbnail.height);
    ctx.drawImage(canvas, 0, 0, thumbnail.width, thumbnail.height);
    if (signature.trim()) {
      ctx.font = '11px sans-serif'; ctx.fillStyle = 'rgba(255,235,244,.82)';
      ctx.textAlign = 'right'; ctx.fillText(signature.trim().slice(0, 24), thumbnail.width - 8, thumbnail.height - 8);
    }
    const dataUrl = thumbnail.toDataURL('image/jpeg', 0.68);
    const item: Artwork = {
      id: String(Date.now()),
      name: signature.trim().slice(0, 24) || (THEME_NAMES[artThemeRef.current] + '作品'),
      dataUrl, createdAt: Date.now()
    };
    const next = [item, ...savedArtworks].slice(0, 8);
    try {
      window.localStorage.setItem('qznb-bloom-artworks', JSON.stringify(next));
      setSavedArtworks(next); setMediaMessage('已收藏到本机作品集（轻量缩略图）');
    } catch { setMediaMessage('本地空间不足，请先删除旧作品'); }
  }, [savedArtworks, signature]);

  const shareArtwork = useCallback(async () => {
    const dataUrl = saveArtworkImage();
    if (!dataUrl) return;
    try {
      const response = await fetch(dataUrl); const blob = await response.blob();
      const file = new File([blob], '指尖生花.png', { type: 'image/png' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: '我的粒子花作品', files: [file] });
      } else {
        saveArtworkToDevice();
        setMediaMessage('当前浏览器不支持文件分享，已改为保存 PNG 图片');
      }
    } catch (error) {
      if ((error as { name?: string } | null)?.name !== 'AbortError') setMediaMessage('分享暂不可用，请先保存作品图片');
    }
  }, [saveArtworkImage]);

  const toggleRecording = useCallback(() => {
    const current = mediaRecorderRef.current;
    if (current && current.state === 'recording') {
      if (recordingTimerRef.current) window.clearTimeout(recordingTimerRef.current);
      current.stop(); return;
    }
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      setMediaMessage('当前浏览器不支持动画录制'); return;
    }
    let captureStream: MediaStream | null = null;
    try {
      captureStream = canvas.captureStream(30);
      const supportedTypes = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
      const mimeType = typeof MediaRecorder.isTypeSupported === 'function'
        ? supportedTypes.find(type => MediaRecorder.isTypeSupported(type))
        : undefined;
      const recorder = new MediaRecorder(captureStream, mimeType ? { mimeType } : undefined);
      recordingDiscardRef.current = false;
      mediaRecorderRef.current = recorder; recordingChunksRef.current = [];
      recorder.ondataavailable = event => { if (event.data.size) recordingChunksRef.current.push(event.data); };
      recorder.onstop = () => {
        if (recordingTimerRef.current) window.clearTimeout(recordingTimerRef.current);
        const discard = recordingDiscardRef.current;
        recordingDiscardRef.current = false;
        const outputType = recorder.mimeType || mimeType || 'video/webm';
        const blob = new Blob(recordingChunksRef.current, { type: outputType });
        if (blob.size && !discard) {
          const extension = outputType.includes('mp4') ? 'mp4' : 'webm';
          const url = URL.createObjectURL(blob); const link = document.createElement('a');
          link.href = url; link.download = '指尖生花-动态作品.' + extension; link.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 30000);
          setMediaMessage('动态作品已导出');
        }
        captureStream?.getTracks().forEach(track => track.stop());
        mediaRecorderRef.current = null; setIsRecording(false);
      };
      recorder.onerror = () => setMediaMessage('录制出现问题，请尝试降低画质后重试');
      recorder.start(250); setIsRecording(true); setMediaMessage('正在录制，最长 15 秒');
      recordingTimerRef.current = window.setTimeout(() => {
        if (recorder.state === 'recording') recorder.stop();
      }, 15000);
    } catch {
      captureStream?.getTracks().forEach(track => track.stop());
      mediaRecorderRef.current = null;
      setMediaMessage('启动录制失败，可能是浏览器编码器不支持'); setIsRecording(false);
    }
  }, []);

  const getLocalPointer = (clientX: number, clientY: number): Point => {
    const forcedLandscape = layoutOrientationRef.current === 'landscape' && window.innerWidth < window.innerHeight;
    return forcedLandscape
      ? { x: clientY, y: window.innerWidth - clientX, z: 0 }
      : { x: clientX, y: clientY, z: 0 };
  };
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (modeRef.current!=='demo' || autoDemoRef.current || (e.target as HTMLElement).closest('button')) return;
    pointerDownRef.current=true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const point = getLocalPointer(e.clientX, e.clientY);
    pointerRef.current=point;
    targetRef.current=clamp(1-(point.y/viewportRef.current.height),0,1);
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (modeRef.current!=='demo' || autoDemoRef.current || (e.target as HTMLElement).closest('button')) return;
    const point = getLocalPointer(e.clientX, e.clientY);
    pointerRef.current=point;
    if (pointerDownRef.current) targetRef.current=clamp(1-(point.y/viewportRef.current.height),0,1);
  };
  const handlePointerUp = () => {
    if (modeRef.current!=='demo') return;
    pointerDownRef.current=false;
    targetRef.current=0.18;
  };

  useEffect(() => () => {
    stopCamera();
    if (particleRebuildTimerRef.current) window.clearTimeout(particleRebuildTimerRef.current);
    if (recordingTimerRef.current) window.clearTimeout(recordingTimerRef.current);
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
  }, [stopCamera]);

  const statusEnglish = mode==='demo' ? 'DEMO EXPERIENCE' : !hasHand ? 'WAITING FOR HAND' : openness<28 ? 'CLOSED · FIST' : openness>68 ? 'BLOOM · OPEN' : 'OPENING · FLOW';
  const statusChinese = mode==='demo' ? '演示模式' : !hasHand ? '等待手掌' : openness<28 ? '花苞' : openness>68 ? '绽放' : '舒展中';

  // 先弹说明卡讲清用途，点「好的」才真正调起系统摄像头询问；已授权过则直接开
  async function askStart(tool: ExperienceTool) {
    try {
      const p = await navigator.permissions?.query({ name: 'camera' as PermissionName });
      if (p?.state === 'granted') { void startCamera(tool); return; }
    } catch { /* 查不到权限状态就走说明卡 */ }
    setPendingTool(tool);
    setPrimeOpen(true);
  }

  return (
    <main className={'bloom-page theme-' + artTheme + ' ' + (layoutOrientation === 'landscape' ? 'orientation-landscape ' : 'orientation-portrait ') + (orientationFallback ? 'orientation-fallback ' : '') + (experienceTool === 'write' ? 'tool-write ' : '') + (experienceStarted ? 'is-active ' : '') + (focusMode ? 'is-focused' : '')} onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onPointerCancel={handlePointerUp}>
      <video ref={videoRef} className={'bloom-camera' + (cameraLive ? ' is-live' : '')} playsInline muted />
      <button type="button" className="bloom-exit" onClick={() => void exitExperience()} aria-label="退出指尖生花体验">× <span>退出</span></button>
      {experienceStarted && <button type="button" className="bloom-focus-toggle" aria-pressed={focusMode} onClick={() => setFocusMode(value => !value)}>{focusMode ? '恢复界面' : '专注模式'}</button>}
      {experienceStarted && <aside className="bloom-telemetry" aria-live="off"><span>{actualFps} FPS</span><i /> <span>{particleCount.toLocaleString()} 粒子</span><i /> <span>{twoHandBoostRef.current > 0.08 ? '双手联动' : hasHand ? '手势已连接' : autoDemo ? '自动演示' : mode === 'demo' ? '触屏演示' : '等待手势'}</span></aside>}
      {experienceStarted && experienceTool === 'write' && (
        <div className="bloom-ink-tools">
          <div className={'bloom-ink-status' + (isWriting ? ' drawing' : '')}>
            <i />{isWriting ? '正在书写 · 松开让笔迹定住' : hasHand ? '捏合开始书写' : '请将手掌放入镜头'}
            <small>{inkPhase === 'drawing' ? '松开后，笔迹会停在原地成形' : inkPhase === 'lifting' ? '笔迹正在定形…' : inkPhase === 'recognizing' ? '正在根据笔迹整体形状推断…' : inkPhase === 'candidate' ? '请判断候选字是否符合你的笔迹' : inkPhase === 'unmatched' ? '暂时没有合适候选，可以重新书写' : recognitionStatus === 'ready' ? '笔迹先成形，再分析字形' : recognitionStatus === 'loading' ? '识字模型准备中' : recognitionStatus === 'error' ? '识字暂不可用，仍可书写' : ''}</small>
          </div>
          {recognitionCandidates.length > 0 && (
            <div className="bloom-ink-candidates">
              <span>像是</span>
              {recognitionCandidates.slice(0, 4).map(item => (
                <button type="button" key={item.hanzi} className={recognizedCandidate === item.hanzi ? 'selected' : ''} onClick={() => {
                  recognizedCandidateRef.current = item.hanzi;
                  setRecognizedCandidate(item.hanzi);
                  setInkPhase('candidate');
                }}>{item.hanzi}</button>
              ))}
            </div>
          )}
          {(recognizedCandidate || inkPhase === 'unmatched') && (
            <>
              {recognizedCandidate && (
                <button type="button" className="bloom-ink-confirm" onClick={() => {
                  const confirmedStrokes = inkStrokesRef.current.map(stroke => ({
                    points: stroke.points.map(point => ({ ...point })),
                    liftedAt: stroke.liftedAt ?? performance.now() / 1000
                  }));
                  if (confirmedStrokes.length) {
                    committedGlyphsRef.current.push({ character: recognizedCandidate, strokes: confirmedStrokes });
                    setRecognizedText(committedGlyphsRef.current.map(glyph => glyph.character).join(''));
                    inkStrokesRef.current = [];
                    currentInkStrokeRef.current = null;
                    recognizedCandidateRef.current = '';
                    setRecognizedCandidate('');
                    setRecognitionCandidates([]);
                    setInkPhase('idle');
                  }
                }}>确认这个字</button>
              )}
              <button type="button" className="bloom-ink-rewrite" onClick={() => {
                if (recognitionTimerRef.current) window.clearTimeout(recognitionTimerRef.current);
                recognitionRequestIdRef.current += 1;
                recognitionBusyRef.current = false;
                inkStrokesRef.current = [];
                recognizedCandidateRef.current = '';
                setRecognizedCandidate('');
                setRecognitionCandidates([]);
                currentInkStrokeRef.current = null;
                pinchingRef.current = false;
                smoothedInkPointRef.current = null;
                setIsWriting(false);
                setInkPhase('idle');
              }}>重新书写</button>
            </>
          )}
          {recognizedText && <span className="bloom-ink-word">{recognizedText}</span>}
          <button type="button" className="bloom-ink-save" onClick={() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const link = document.createElement('a');
            link.href = canvas.toDataURL('image/png');
            link.download = '指尖生花-空中书写作品.png';
            link.click();
          }}>保存作品</button>
          <button type="button" onClick={() => {
            if (recognitionTimerRef.current) window.clearTimeout(recognitionTimerRef.current);
            recognitionRequestIdRef.current += 1;
            recognitionBusyRef.current = false;
            if (inkStrokesRef.current.length) inkStrokesRef.current.pop();
            else committedGlyphsRef.current.pop();
            setRecognizedText(committedGlyphsRef.current.map(glyph => glyph.character).join(''));
            recognizedCandidateRef.current = '';
            setRecognizedCandidate('');
            setRecognitionCandidates([]);
            setInkPhase('idle');
            currentInkStrokeRef.current = null;
            pinchingRef.current = false;
            smoothedInkPointRef.current = null;
            setIsWriting(false);
                }}>撤销</button>
          <button type="button" onClick={() => {
            if (recognitionTimerRef.current) window.clearTimeout(recognitionTimerRef.current);
            recognitionRequestIdRef.current += 1;
            recognitionBusyRef.current = false;
            inkStrokesRef.current = [];
            committedGlyphsRef.current = [];
            recognizedCandidateRef.current = '';
            setRecognizedCandidate('');
            setRecognitionCandidates([]);
            setRecognizedText('');
            setInkPhase('idle');
            currentInkStrokeRef.current = null;
            pinchingRef.current = false;
            smoothedInkPointRef.current = null;
            setIsWriting(false);
                }}>清空</button>
        </div>
      )}
      <canvas ref={canvasRef} className="bloom-canvas" aria-label="互动粒子与手势画面" />
      <div className="bloom-vignette" />
      {experienceStarted && experienceTool === 'write' && (
        <section className="bloom-hand-preview" aria-label="手部骨骼预览">
          <div className="bloom-hand-preview-heading">
            <span>手势骨骼</span>
            <small>21 POINTS</small>
          </div>
          <canvas ref={handPreviewCanvasRef} className="bloom-hand-preview-canvas" aria-label="实时手部骨骼模型" />
          <div className={'bloom-hand-preview-state' + (hasHand ? ' detected' : '')}>
            <i />{hasHand ? '已识别 · 食指追踪中' : '等待手部进入画面'}
          </div>
        </section>
      )}
      {!experienceStarted&&<header className="bloom-header">
        <button className="bloom-brand" onClick={() => navigate('/explore')} aria-label="返回探索空间">
          <span className="bloom-brand-cn">指尖生花</span><span className="bloom-brand-en">BLOOM AT YOUR FINGERTIPS</span>
        </button>
        <div className={'bloom-pill' + (cameraLive ? ' live' : '')}><i />{cameraLive ? 'CAMERA LIVE' : 'STANDBY ｜ NO.01'}</div>
      </header>}
      {!experienceStarted && (
        <section className="bloom-intro bloom-control-panel" aria-label="粒子效果设置">
          <div className="bloom-kicker">BLOOM STUDIO / 光粒子工作台</div>
          <h1>让花，在指尖醒来。</h1>
          <p>调节花冠粒子的密度、大小与光感，然后进入独立的沉浸式生花体验。</p>
          <div className="bloom-quality-presets" role="group" aria-label="画质预设">
            <span>画质方案</span>
            {([{ value: 'auto', label: '自动推荐' }, { value: 'soft', label: '柔和' }, { value: 'standard', label: '标准' }, { value: 'ultra', label: '极致' }] as const).map(item => (
              <button type="button" key={item.value} className={qualityPreset === item.value ? 'active' : ''} onClick={() => applyQualityPreset(item.value)}>{item.label}</button>
            ))}
          </div>
          <div className="bloom-theme-picker" role="group" aria-label="艺术主题">
            <span>艺术主题</span>
            {([{ value: 'sakura', label: '樱花', tone: 'pink' }, { value: 'gold', label: '金色花园', tone: 'gold' }, { value: 'starsea', label: '星海', tone: 'blue' }, { value: 'glass', label: '玻璃花', tone: 'glass' }] as const).map(item => (
              <button type="button" key={item.value} className={'theme-'+item.tone+(artTheme===item.value?' active':'')} onClick={() => { artThemeRef.current=item.value; setArtTheme(item.value); }}>{item.label}</button>
            ))}
          </div>
          <div className="bloom-settings-grid">
            <label className="bloom-setting">
              <span><b>粒子密度</b><output ref={countOutRef}>{particleCount.toLocaleString()}</output></span>
              <ElasticSlider ariaLabel="粒子密度" min={800} max={6000} step={200} value={particleCount}
                labelRef={countOutRef} formatLabel={value => value.toLocaleString()}
                onPreview={next => {
                  particleCountRef.current = next;
                  if (particleRebuildTimerRef.current) window.clearTimeout(particleRebuildTimerRef.current);
                  particleRebuildTimerRef.current = window.setTimeout(() => { particlesRef.current = makeParticles(next); }, 160);
                }}
                onCommit={next => { setParticleCount(next); setQualityPreset('custom'); }} />
              <small>同时影响花冠与书写粒子的密度</small>
            </label>
            <label className="bloom-setting">
              <span><b>粒子大小</b><output ref={sizeOutRef}>{`${particleSize.toFixed(1)}×`}</output></span>
              <ElasticSlider ariaLabel="粒子大小" min={0.5} max={2.0} step={0.1} value={particleSize}
                labelRef={sizeOutRef} formatLabel={value => `${value.toFixed(1)}×`}
                onPreview={next => { particleSizeRef.current = next; }}
                onCommit={next => { setParticleSize(next); setQualityPreset('custom'); }} />
              <small>控制光点颗粒感和扩散范围</small>
            </label>
            <label className="bloom-setting">
              <span><b>光晕强度</b><output ref={glowOutRef}>{`${glowIntensity.toFixed(1)}×`}</output></span>
              <ElasticSlider ariaLabel="光晕强度" min={0.4} max={1.6} step={0.1} value={glowIntensity}
                labelRef={glowOutRef} formatLabel={value => `${value.toFixed(1)}×`}
                onPreview={next => { glowIntensityRef.current = next; }}
                onCommit={next => { setGlowIntensity(next); setQualityPreset('custom'); }} />
              <small>调整柔光、亮点与层次感</small>
            </label>
          </div>
          <div className="bloom-settings-footer">
            <span>刷新上限</span>
            <div className="bloom-setting-fps" role="group" aria-label="刷新上限">
              {([30,60,90,120,0] as FpsLimit[]).map(value=><button type="button" key={value} className={fpsLimit===value?'active':''} onClick={()=>{fpsLimitRef.current=value;setFpsLimit(value);setQualityPreset('custom')}}>{value===0?'自动':value}</button>)}
            </div>
            <small>{actualFps} FPS</small>
          </div>
          <div className="bloom-settings-footer bloom-orientation-row">
            <span>画面构图</span>
            <div className="bloom-setting-fps" role="group" aria-label="画面构图">
              <button type="button" className={layoutOrientation==='portrait'?'active':''} onClick={()=>void changeOrientation('portrait')}>竖屏</button>
              <button type="button" className={layoutOrientation==='landscape'?'active':''} onClick={()=>void changeOrientation('landscape')}>横屏</button>
            </div>
          </div>
          <label className="bloom-signature-field"><span>作品签名</span><input maxLength={24} value={signature} onChange={event=>setSignature(event.target.value)} placeholder="为作品留下名字或一句话" /></label>
          {/* 四个进入按钮贴在面板底部：面板内容超出视口要内部滚动时，入口按钮始终可见，不用翻到底才找得到。 */}
          <div className="bloom-entry-sticky">
          <div className="bloom-start-actions">
            <button className="bloom-primary bloom-immersive-start" onClick={()=>void askStart('flower')} disabled={loading}>
              {loading?'正在准备沉浸空间…':'沉浸式开始'}<span>进入全屏互动</span>
            </button>
            <button className="bloom-secondary bloom-preview-start" onClick={()=>setExperienceMode('demo')} disabled={loading}>先看粒子预览</button>
          </div>
          <button type="button" className="bloom-air-ink-launch" onClick={()=>void askStart('write')} disabled={loading}>
            <span className="bloom-air-ink-icon">✧</span>
            <span><b>单独进入空中书写</b><small>独立书写空间 · 不与花苞动画联动</small></span>
            <span className="bloom-air-ink-arrow">↗</span>
          </button>
          <button type="button" className="bloom-auto-demo" onClick={() => { setExperienceMode('demo'); autoDemoStartedAtRef.current=performance.now(); autoDemoRef.current=true; setAutoDemo(true); setStatus('自动演示'); }}>✦ 自动演示完整花期</button>
          </div>
          <div className="bloom-privacy">摄像头与手势数据只在本地浏览器处理，不会上传；作品收藏仅保存在本机</div>
          {savedArtworks.length>0 && <section className="bloom-artwork-library"><div className="bloom-artwork-library-title">本机作品集 <small>{savedArtworks.length}/8</small></div><div className="bloom-artwork-grid">{savedArtworks.map(item=><div className="bloom-artwork-card" key={item.id}><a href={item.dataUrl} download={item.name+'.jpg'}><img src={item.dataUrl} alt={item.name}/><span>{item.name}</span></a><button type="button" aria-label={'删除'+item.name} onClick={()=>{const next=savedArtworks.filter(saved=>saved.id!==item.id);setSavedArtworks(next);try{window.localStorage.setItem('qznb-bloom-artworks',JSON.stringify(next));}catch{setMediaMessage('删除失败，请检查浏览器存储权限');}}}>删除</button></div>)}</div></section>}
          {error&&<div className="bloom-error" role="alert">{error}</div>}
        </section>
      )}
      {experienceStarted&&<div className="bloom-side-note">循光而行 · LET THE LIGHT BLOOM</div>}
      {experienceStarted&&experienceTool==='flower'&&<footer className="bloom-steps bloom-gesture-guide">
        <div><b>01</b><span>握拳·闭合</span></div><i />
        <div><b>02</b><span>张掌·绽放</span></div><i />
        <div><b>03</b><span>左右移动·旋转</span></div><i />
        <div><b>04</b><span>上下移动·升降</span></div><i />
        <div><b>05</b><span>双手靠近·增强光效</span></div>
      </footer>}
      {experienceStarted && experienceTool === 'flower' && <div className="bloom-art-actions">
        <button type="button" onClick={saveArtworkToDevice}>保存图片</button>
        <button type="button" onClick={collectArtwork}>收藏作品</button>
        <button type="button" onClick={shareArtwork}>分享</button>
        <button type="button" className={isRecording?'recording':''} onClick={toggleRecording}>{isRecording?'结束录制':'录制 15 秒'}</button>
        <small>{mediaMessage}</small>
      </div>}
      {experienceStarted && experienceTool === 'flower' && <aside className="bloom-morph-picker" aria-label="花形切换">
        <div className="bloom-morph-current">
          <span>花形</span>
          <strong>{MORPH_SHAPES[morphShape].name}</strong>
          <small>{mode === 'gesture' ? (fingerCount === null ? '把手放进镜头，伸几根手指切换' : `已数到 ${fingerCount} 根手指`) : autoDemo ? '自动演示轮播中' : '点下面切换，没摄像头也能玩'}</small>
        </div>
        <div className="bloom-morph-buttons" role="group" aria-label="选择花形">
          {MORPH_SHAPES.map(item => (
            <button type="button" key={item.id} className={morphShape === item.id ? 'active' : ''} aria-pressed={morphShape === item.id} onClick={() => { autoDemoRef.current = false; setAutoDemo(false); autoMorphShapeRef.current = -1; applyMorphShape(item.id); }}>
              <b>{item.fingers}</b><span>{item.name}</span>
            </button>
          ))}
        </div>
        <div className="bloom-morph-scale">
          <span>缩放 {Math.round(pinchScaleDisplay * 100)}%</span>
          <small>{mode === 'gesture' ? '捏合拇指与食指缩放，松开保持' : '手势模式下捏合缩放'}</small>
          <button type="button" onClick={resetPinchScale}>复位</button>
        </div>
      </aside>}
      {experienceStarted && experienceTool === 'flower' && <aside className="bloom-hud bloom-bloom-progress">
        <div className="bloom-hud-label">BLOOM PROGRESS <span>/ 花苞绽放</span></div>
        <div className="bloom-hud-state">{bloomPhase}</div>
        <div className="bloom-hud-en">{statusEnglish}</div>
        <div className="bloom-hud-number">{openness}<small>%</small></div>
        <div className="bloom-progress"><span style={{width:openness+'%'}} /></div>
        <div className="bloom-hud-meta">{particleCount.toLocaleString()} LIGHT PARTICLES · {THEME_NAMES[artTheme]} · {MORPH_SHAPES[morphShape].name}</div>
      </aside>}
      {loading && (
        <div className="bloom-loading" role="status" aria-live="polite">
          <div className="bloom-loader-flower">✿</div>
          <span>{loadingStage}</span>
          <div className="bloom-load-track" role="progressbar" aria-label="手势模型加载进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={loadingProgress}>
            <span style={{ width: loadingProgress + '%' }} />
          </div>
          <small>
            {loadingStage === '等待摄像头授权'
              ? '请在浏览器弹窗中选择允许'
              : loadingStage === '正在初始化手势模型'
                ? '预计剩余约 2–6 秒 · 设备不同会有差异'
                : loadingStage === '正在下载手势识别脚本'
                  ? '预计剩余约 1–3 秒'
                  : '已用时 ' + loadingElapsed.toFixed(1) + ' 秒'}
          </small>
          <em>首次加载需要准备识别模型，请保持页面打开</em>
        </div>
      )}
      <PrimeAskCard
        open={primeOpen}
        icon={<CameraIcon />}
        title={pendingTool === 'write' ? '空中书写要用一下摄像头' : '指尖生花要用一下摄像头'}
        desc="摄像头只用来认你的手势，画面就在这台手机上处理——不录像、不上传。点「好的」之后，浏览器会再正式问你一次。"
        preview={<CameraPrimePreview />}
        confirmText="好的，开启摄像头"
        onConfirm={() => { setPrimeOpen(false); void startCamera(pendingTool); }}
        onCancel={() => setPrimeOpen(false)}
      />
    </main>
  );
}
