import { useEffect, useRef, useState } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { dgIsScrolling, dgShouldAdvance } from './dgLoop';
import './dg.css';

/**
 * 双液滴光学透镜（Dinggao 免费 MIT 成品 motion-dual-droplet，dinggao.design）：
 * 真 WebGL2 SDF 折射——两颗液滴（主滴绕中心轻晃、副滴沿闭合环路分离/融合），
 * 指针驱动副滴跟过去，触屏点按等价反馈。只落首页标题下方一处。
 *
 * 原版移植点（着色器与液滴物理一字未改）：
 * - 全屏三角 + SDF 平滑并集（smin）液滴造型，边缘折射 + 核心放大 + RGB 色散
 *   （1.12 / 1.00 / 0.88）、天蓝焦散、双向菲涅尔高光、光学轮廓描边。
 * - 底图在离屏 2D 画布上画好再上传为纹理：原版画 "Liquid"，本站改画站名
 *   "Class Memory"（首页标题彩蛋），微标 "OPTICAL SDF" 保留。
 * 本站适配：
 * - DPR 上限 1.5（原版 2）；离屏 / 隐藏 / 滚动中暂停绘制（dgLoop 门 +
 *   IntersectionObserver + visibilitychange，与波场同一套机制）。
 * - reduced-motion 只绘一帧静态画面，不建 rAF、不监听指针。
 * - WebGL2 不可用（或着色器编译失败）回退纯文字卡（.dg-droplet-lens-fallback），
 *   不留空白。
 * 注意：首页首屏已有 Iridescence 的 WebGL 上下文，本件是同一首屏第二个
 * WebGL 上下文——用户 2026-12-13 亲批破例接回（见 THIRD_PARTY_NOTICES）。
 */

const TWO_PI = Math.PI * 2;
const DURATION_S = 8;
const MAX_DPR = 1.5;
const SANS_FONT =
  "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif";
const MONO_FONT =
  "'JetBrains Mono', 'SF Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function dampFactor(k: number, dt: number): number {
  return 1 - Math.exp(-k * Math.min(dt, 0.05));
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  trackingPx: number,
): void {
  if (!text.length) return;
  const widths: number[] = [];
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    const w = ctx.measureText(text[i]).width;
    widths.push(w);
    total += w + (i < text.length - 1 ? trackingPx : 0);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let x = cx - total * 0.5;
  for (let i = 0; i < text.length; i++) {
    ctx.fillText(text[i], x, cy);
    x += widths[i] + trackingPx;
  }
}

const FULLSCREEN_VS = `#version 300 es
  const vec2 POS[3] = vec2[3](
    vec2(-1.0, -1.0),
    vec2( 3.0, -1.0),
    vec2(-1.0,  3.0)
  );
  out vec2 v_uv;
  void main() {
    vec2 p = POS[gl_VertexID];
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
  }
`;

const DROPLET_FS = `#version 300 es
  precision highp float;
  in vec2 v_uv;
  out vec4 outColor;

  uniform sampler2D u_tex;
  uniform vec2 u_res;
  uniform vec3 u_drop1; // xy center, z radius
  uniform vec3 u_drop2; // xy center, z radius
  uniform float u_smoothK;
  uniform float u_scale;

  float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / max(k, 1e-4);
    return min(a, b) - h * h * k * 0.25;
  }

  float mapDrops(vec2 px) {
    float d1 = length(px - u_drop1.xy) - u_drop1.z;
    float d2 = length(px - u_drop2.xy) - u_drop2.z;
    return smin(d1, d2, u_smoothK);
  }

  void main() {
    vec2 px = v_uv * u_res;
    float d = mapDrops(px);

    vec3 bg = texture(u_tex, v_uv).rgb;

    // Soft offset drop shadow matching the merged liquid droplet silhouette
    vec2 shadowShift = vec2(3.5, -12.5) * u_scale;
    float dShadow = mapDrops(px - shadowShift) + 2.5 * u_scale;
    float softShadow = 1.0 - smoothstep(-6.0 * u_scale, 28.0 * u_scale, dShadow);
    float contactShadow = 1.0 - smoothstep(-2.0 * u_scale, 9.0 * u_scale, dShadow + 3.0 * u_scale);
    vec3 shadowedBg = mix(bg, bg * vec3(0.75, 0.83, 0.94), softShadow * 0.34 + contactShadow * 0.14);

    float aa = 1.15 * u_scale;
    float inside = 1.0 - smoothstep(-aa, aa, d);
    if (inside <= 0.001) {
      outColor = vec4(shadowedBg, 1.0);
      return;
    }

    // Smooth analytical-quality SDF normal & gradient across both droplets & liquid neck
    float eps = 0.85 * u_scale;
    vec2 grad = normalize(vec2(
      mapDrops(px + vec2(eps, 0.0)) - mapDrops(px - vec2(eps, 0.0)),
      mapDrops(px + vec2(0.0, eps)) - mapDrops(px - vec2(0.0, eps))
    ) + vec2(1e-5));

    float maxR = max(u_drop1.z, u_drop2.z);
    float edgeT = clamp(1.0 + d / (maxR * 0.82), 0.0, 1.0);

    // Weighted local center for interior convex magnification
    float w1 = 1.0 / max(length(px - u_drop1.xy) / u_drop1.z, 0.25);
    float w2 = 1.0 / max(length(px - u_drop2.xy) / u_drop2.z, 0.25);
    vec2 localCenter = (u_drop1.xy * w1 + u_drop2.xy * w2) / (w1 + w2);

    float rimProfile = pow(edgeT, 2.15);
    vec2 rimRefract = -grad * rimProfile * (30.0 * u_scale) / u_res;
    vec2 coreMag = -(px - localCenter) * 0.145 / u_res;
    vec2 baseDisp = rimRefract + coreMag;

    // Exact RGB chromatic dispersion: 1.12 / 1.00 / 0.88
    vec2 uvR = clamp(v_uv + baseDisp * 1.12, 0.001, 0.999);
    vec2 uvG = clamp(v_uv + baseDisp * 1.00, 0.001, 0.999);
    vec2 uvB = clamp(v_uv + baseDisp * 0.88, 0.001, 0.999);

    vec3 refracted;
    refracted.r = texture(u_tex, uvR).r;
    refracted.g = texture(u_tex, uvG).g;
    refracted.b = texture(u_tex, uvB).b;

    vec2 dirA = normalize(vec2(-0.60, 0.80));
    vec2 dirB = normalize(vec2( 0.60, -0.80));

    // Bottom-right internal sky-blue caustic bounce
    float caustic = pow(edgeT, 2.4) * max(0.0, dot(grad, dirB));
    vec3 glass = refracted + vec3(0.220, 0.741, 0.973) * caustic * 0.24;

    // Crisp crystalline dome sheen
    float sheen = smoothstep(0.65, -0.35, dot(grad, -dirA)) * (1.0 - edgeT * 0.45);
    glass = mix(glass, vec3(1.0), sheen * 0.15);

    // Dual-direction Fresnel specular rim highlights
    float rimBand = pow(edgeT, 3.4);
    float fresnelA = pow(max(0.0, dot(grad, dirA)), 1.5) * rimBand;
    float fresnelB = pow(max(0.0, dot(grad, dirB)), 1.85) * rimBand;

    glass = mix(glass, vec3(0.99, 0.995, 1.0), clamp(fresnelA * 0.95, 0.0, 1.0));
    glass += vec3(0.220, 0.741, 0.973) * fresnelB * 0.56;

    // Crisp optical contour
    float strokeBand = smoothstep(0.91, 0.995, edgeT);
    float lightBias = clamp(dot(grad, dirA) * 0.5 + 0.5, 0.0, 1.0);
    vec3 contourCol = mix(vec3(0.58, 0.70, 0.85), vec3(1.0), lightBias);
    glass = mix(glass, contourCol, strokeBand * 0.58);

    outColor = vec4(mix(shadowedBg, clamp(glass, 0.0, 1.0), inside), 1.0);
  }
`;

function createShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = createShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = createShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const p = gl.createProgram();
  if (!p) return null;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    gl.deleteProgram(p);
    return null;
  }
  return p;
}

export default function DualDropletLens() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    ensureFxScrollPause();
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return undefined;
    const reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true });
    } catch {
      gl = null;
    }
    if (!gl) {
      setFailed(true);
      return undefined;
    }
    const program = createProgram(gl, FULLSCREEN_VS, DROPLET_FS);
    if (!program) {
      setFailed(true);
      return undefined;
    }
    const uTex = gl.getUniformLocation(program, 'u_tex');
    const uRes = gl.getUniformLocation(program, 'u_res');
    const uDrop1 = gl.getUniformLocation(program, 'u_drop1');
    const uDrop2 = gl.getUniformLocation(program, 'u_drop2');
    const uSmoothK = gl.getUniformLocation(program, 'u_smoothK');
    const uScale = gl.getUniformLocation(program, 'u_scale');
    const vao = gl.createVertexArray();

    let width = 2;
    let height = 2;
    let bgTex: WebGLTexture | null = null;
    let phase = 0.15;
    let pointerActive = false;
    let ptrX = 0.5;
    let ptrY = 0.5;
    let curX = 0.5;
    let curY = 0.5;
    let interactBlend = 0;
    let visible = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    let lastMs = performance.now();
    let disposed = false;

    const buildBackdrop = (w: number, h: number): HTMLCanvasElement => {
      const off = document.createElement('canvas');
      off.width = Math.max(2, Math.round(w));
      off.height = Math.max(2, Math.round(h));
      const ctx = off.getContext('2d');
      if (!ctx) return off;
      const sc = off.width / 640;
      const cx = off.width * 0.5;
      const cy = off.height * 0.5;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, off.width, off.height);

      // 标题后柔和的天蓝光晕（原版同款）
      const auraR = 132 * sc;
      const aura = ctx.createRadialGradient(cx, cy - 6 * sc, 8 * sc, cx, cy - 6 * sc, auraR);
      aura.addColorStop(0, 'rgba(56, 189, 248, 0.52)');
      aura.addColorStop(0.45, 'rgba(96, 165, 250, 0.28)');
      aura.addColorStop(0.8, 'rgba(96, 165, 250, 0.08)');
      aura.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy - 6 * sc, auraR, 0, TWO_PI);
      ctx.fill();

      // 站名（原版此处是 "Liquid"）
      const titleSz = Math.round(72 * sc);
      ctx.font = `700 ${titleSz}px ${SANS_FONT}`;
      ctx.fillStyle = '#0b0c10';
      drawTrackedText(ctx, 'Class Memory', cx, cy - 4 * sc, -titleSz * 0.042);

      // 微标
      const microSz = Math.max(8, 10 * sc);
      ctx.font = `600 ${microSz}px ${MONO_FONT}`;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.40)';
      drawTrackedText(ctx, 'OPTICAL SDF', cx, cy + 56 * sc, microSz * 0.16);

      return off;
    };

    const uploadStaticTexture = (sourceCanvas: HTMLCanvasElement, oldTex: WebGLTexture | null): WebGLTexture | null => {
      if (oldTex) gl.deleteTexture(oldTex);
      const tex = gl.createTexture();
      if (!tex) return null;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
      return tex;
    };

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      width = Math.max(2, Math.round(rect.width * dpr));
      height = Math.max(2, Math.round(rect.height * dpr));
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
      bgTex = uploadStaticTexture(buildBackdrop(width, height), bgTex);
    };

    const renderAt = (ph: number, dt: number, deterministic: boolean) => {
      const a = ph * TWO_PI;
      const sc = width / 640;

      // 主滴：绕中心轻晃
      const d1x = (0.5 - 0.032 * Math.sin(a)) * width;
      const d1y = (0.515 + 0.028 * Math.cos(a)) * height;
      const d1r = 52.0 * sc;

      // 副滴：闭合周期环路——右分离（t≈0.15..0.30）、中部融合（t≈0.40..0.55）、
      // 左分离（t≈0.65..0.80）、t=1.0 回合
      const auto2x = 0.5 + 0.22 * Math.sin(a);
      const auto2y = 0.515 - 0.085 * Math.sin(2.0 * a) + 0.045 * Math.cos(a);

      let d2NormX: number;
      let d2NormY: number;
      if (deterministic) {
        d2NormX = auto2x;
        d2NormY = auto2y;
      } else {
        interactBlend = lerp(interactBlend, pointerActive ? 1 : 0, dampFactor(7.5, dt));
        const tx = lerp(auto2x, ptrX, interactBlend);
        const ty = lerp(auto2y, ptrY, interactBlend);
        curX = lerp(curX, tx, dampFactor(13.5, dt));
        curY = lerp(curY, ty, dampFactor(13.5, dt));
        d2NormX = curX;
        d2NormY = curY;
      }

      const d2x = d2NormX * width;
      const d2y = d2NormY * height;
      const d2r = 35.0 * sc;

      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bgTex);
      gl.uniform1i(uTex, 0);
      gl.uniform2f(uRes, width, height);
      gl.uniform3f(uDrop1, d1x, d1y, d1r);
      gl.uniform3f(uDrop2, d2x, d2y, d2r);
      gl.uniform1f(uSmoothK, 38.0 * sc);
      gl.uniform1f(uScale, sc);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const frame = (now: number) => {
      raf = 0;
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) * 0.001));
      lastMs = now;
      if (dgShouldAdvance({ visible, hidden: document.hidden, scrolling: dgIsScrolling() })) {
        phase = (phase + dt / DURATION_S) % 1;
        renderAt(phase, dt, false);
      }
      if (visible && !document.hidden) raf = window.requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf) {
        lastMs = performance.now();
        raf = window.requestAnimationFrame(frame);
      }
    };

    const updatePointer = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      ptrX = clamp((e.clientX - rect.left) / rect.width, 0.12, 0.88);
      ptrY = clamp(1.0 - (e.clientY - rect.top) / rect.height, 0.16, 0.84);
    };
    const onPointerEnter = (e: PointerEvent) => {
      pointerActive = true;
      updatePointer(e);
    };
    const onPointerMove = (e: PointerEvent) => {
      pointerActive = true;
      updatePointer(e);
    };
    const onPointerDown = (e: PointerEvent) => {
      pointerActive = true;
      updatePointer(e);
    };
    const onPointerLeave = () => {
      pointerActive = false;
    };
    const onPointerUp = () => {
      pointerActive = false;
    };

    resize();
    if (typeof document.fonts !== 'undefined' && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!disposed) bgTex = uploadStaticTexture(buildBackdrop(width, height), bgTex);
      });
    }
    if (reducedMotion) {
      renderAt(0.15, 0.016, true);
    } else {
      host.addEventListener('pointerenter', onPointerEnter);
      host.addEventListener('pointermove', onPointerMove);
      host.addEventListener('pointerdown', onPointerDown);
      host.addEventListener('pointerleave', onPointerLeave);
      host.addEventListener('pointerup', onPointerUp);
      kick();
    }

    const ro =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            resize();
            if (reducedMotion) renderAt(0.15, 0.016, true);
          });
    ro?.observe(host);
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(entries => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible && !reducedMotion) kick();
      });
      io.observe(host);
    }
    const onVisibility = () => {
      if (!document.hidden && visible && !reducedMotion) kick();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      if (raf) window.cancelAnimationFrame(raf);
      ro?.disconnect();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      host.removeEventListener('pointerenter', onPointerEnter);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointerleave', onPointerLeave);
      host.removeEventListener('pointerup', onPointerUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="dg-droplet-lens"
      ref={hostRef}
      role="img"
      aria-label="双液滴光学透镜：移动指针或点按，水滴会跟过去"
    >
      {failed ? (
        <div className="dg-droplet-lens-fallback">
          <strong>Class Memory</strong>
          <span>OPTICAL SDF</span>
        </div>
      ) : (
        <canvas ref={canvasRef} aria-hidden="true" />
      )}
    </div>
  );
}
