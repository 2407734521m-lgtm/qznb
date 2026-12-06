import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import SlideToConfirm from '../components/SlideToConfirm';
import {
  MODAL_SPRING, MODAL_SPRING_REDUCED, springOffset, springOrigin,
  type TriggerPoint,
} from '../components/fx3/fx3Dialog2';
import '../components/fx3/fx3-dialog.css';
import '../components/fx3/fx3-dialog2.css';

// 站内弹窗：替代浏览器原生 confirm / alert / prompt（原生弹窗样式不受控、与站点风格不符）。
// 用法：import { confirmDialog, alertDialog, promptDialog } from '.../lib/dialog';
//   if (!(await confirmDialog('删除这条？'))) return;
// 并在 main.tsx 根部挂一次 <DialogHost />（主站与管理后台共用）。

type ConfirmReq = {
  kind: 'confirm'; id: number; message: string;
  confirmText: string; cancelText: string; danger: boolean;
  origin: TriggerPoint | null;
  resolve: (v: boolean) => void;
};
/**
 * 滑动确认：和 confirm 同样的文案与取消路径，确认动作从“点按钮”
 * 改成“把滑块拖到底”。只在 Dock 退出登录一处用，其他确认框不动。
 */
type SlideConfirmReq = {
  kind: 'slide-confirm'; id: number; message: string;
  confirmText: string; cancelText: string; danger: boolean;
  origin: TriggerPoint | null;
  resolve: (v: boolean) => void;
};
type AlertReq = {
  kind: 'alert'; id: number; message: string; confirmText: string;
  origin: TriggerPoint | null;
  resolve: () => void;
};
type PromptReq = {
  kind: 'prompt'; id: number; title: string; placeholder: string;
  confirmText: string; cancelText: string;
  origin: TriggerPoint | null;
  resolve: (v: string | null) => void;
};
type Req = ConfirmReq | SlideConfirmReq | AlertReq | PromptReq;

let seq = 0;
let current: Req | null = null;
const queue: Req[] = [];
const listeners = new Set<() => void>();

// 138 SpringModal：最近一次按下位置（DialogHost 常驻监听写入），
// 弹窗入队时据此算「从触发点缩放」的原点；只动呈现，不碰确认/队列逻辑。
let lastPointer: { x: number; y: number; t: number } | null = null;

/**
 * 捕获触发点：优先取当前聚焦的交互元素中心（点击/回车触发时焦点通常在触发按钮上），
 * 其次取 1.5 秒内最近一次按下位置；都没有则返回 null（居中弹簧）。
 */
function captureTriggerPoint(): TriggerPoint | null {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) {
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
  }
  if (lastPointer && Date.now() - lastPointer.t < 1500) {
    return { x: lastPointer.x, y: lastPointer.y };
  }
  return null;
}

function emit() { listeners.forEach(l => l()); }
function enqueue(req: Req) {
  if (current) queue.push(req);
  else current = req;
  emit();
}
function advance() {
  current = queue.shift() ?? null;
  emit();
}
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
function getSnapshot() { return current; }

export function confirmDialog(message: string, opts?: {
  confirmText?: string; cancelText?: string; danger?: boolean;
}): Promise<boolean> {
  return new Promise<boolean>(resolve => {
    enqueue({
      kind: 'confirm', id: ++seq, message, origin: captureTriggerPoint(),
      confirmText: opts?.confirmText ?? '确定',
      cancelText: opts?.cancelText ?? '取消',
      danger: opts?.danger ?? false,
      resolve,
    });
  });
}

/** 滑动确认框：文案与取消路径和 confirmDialog 相同，确认靠滑到底。 */
export function slideConfirmDialog(message: string, opts?: {
  confirmText?: string; cancelText?: string; danger?: boolean;
}): Promise<boolean> {
  return new Promise<boolean>(resolve => {
    enqueue({
      kind: 'slide-confirm', id: ++seq, message, origin: captureTriggerPoint(),
      confirmText: opts?.confirmText ?? '确定',
      cancelText: opts?.cancelText ?? '取消',
      danger: opts?.danger ?? false,
      resolve,
    });
  });
}

export function alertDialog(message: string, opts?: { confirmText?: string }): Promise<void> {
  return new Promise<void>(resolve => {
    enqueue({
      kind: 'alert', id: ++seq, message, origin: captureTriggerPoint(),
      confirmText: opts?.confirmText ?? '好的',
      resolve,
    });
  });
}

export function promptDialog(title: string, opts?: {
  placeholder?: string; confirmText?: string; cancelText?: string;
}): Promise<string | null> {
  return new Promise<string | null>(resolve => {
    enqueue({
      kind: 'prompt', id: ++seq, title, origin: captureTriggerPoint(),
      placeholder: opts?.placeholder ?? '',
      confirmText: opts?.confirmText ?? '确定',
      cancelText: opts?.cancelText ?? '取消',
      resolve,
    });
  });
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 1000,
  background: 'rgba(4,6,12,.6)', backdropFilter: 'blur(3px)', WebkitBackdropFilter: 'blur(3px)',
  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
};
const cardStyle: React.CSSProperties = {
  width: 'min(92vw, 400px)', borderRadius: 18, padding: '20px 18px 16px',
  background: 'var(--qz-surface, #ffffff)', border: '1px solid var(--qz-line, #e7eaee)',
  boxShadow: 'var(--qz-shadow-float, 0 12px 34px rgba(28,39,55,.12))', color: 'var(--qz-ink, #202733)',
};
const msgStyle: React.CSSProperties = {
  fontSize: 15, lineHeight: 1.65, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
};
const rowStyle: React.CSSProperties = { display: 'flex', gap: 10, marginTop: 18 };

// 169 呈现升级：按钮视觉走 fx3-dialog.css（主按钮浅暖橙渐变、danger 莓红、取消描边），
// 这里只保留语义 class（admin-dialog-* 供既有样式层识别）+ fx3 class。
const CANCEL_CLASS = 'admin-dialog-cancel fx3-dialog-btn fx3-dialog-btn-cancel';
const PRIMARY_CLASS = 'admin-dialog-primary fx3-dialog-btn fx3-dialog-btn-primary';
const DANGER_CLASS = 'admin-dialog-danger fx3-dialog-btn fx3-dialog-btn-danger';

/** 危险操作图标区：莓红浅底 + 警告三角，只在 danger 时出现。 */
function DangerIcon() {
  return (
    <div className="fx3-dialog-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
        <path d="M12 9v4" />
        <path d="M12 17h.01" />
      </svg>
    </div>
  );
}

function PromptBody({ req }: { req: PromptReq }) {
  const [text, setText] = useState('');
  function done(v: string | null) { req.resolve(v); advance(); }
  return (
    <>
      <div style={msgStyle}>{req.title}</div>
      <textarea
        autoFocus value={text} rows={3} maxLength={500} placeholder={req.placeholder}
        onChange={e => setText(e.target.value)}
        style={{
          width: '100%', marginTop: 12, padding: '10px 12px', borderRadius: 12, resize: 'vertical',
          border: '1px solid var(--qz-line-strong, #d9dee5)', background: '#ffffff',
          color: 'var(--qz-ink, #202733)', font: 'inherit', fontSize: 16, boxSizing: 'border-box',
        }}
      />
      <div style={rowStyle}>
        <button type="button" className={CANCEL_CLASS} onClick={() => done(null)}>{req.cancelText}</button>
        <button type="button" className={PRIMARY_CLASS} onClick={() => done(text)}>{req.confirmText}</button>
      </div>
    </>
  );
}

export function DialogHost() {
  const req = useSyncExternalStore(subscribe, getSnapshot);
  const reduceMotion = Boolean(useReducedMotion());
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState<{ width: number; height: number } | null>(null);
  // 138：常驻记录最近一次按下位置，供 captureTriggerPoint 取触发点（只读坐标，不拦截事件）。
  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      lastPointer = { x: e.clientX, y: e.clientY, t: Date.now() };
    }
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, []);
  // 138：量卡片未缩放尺寸（offsetWidth 不受 transform 影响），算缩放原点用。
  useLayoutEffect(() => {
    if (!req || !cardRef.current) { setCardSize(null); return; }
    setCardSize({ width: cardRef.current.offsetWidth, height: cardRef.current.offsetHeight });
  }, [req?.id]);
  useEffect(() => {
    if (!req) return;
    const r = req;
    function dismiss() {
      if (r.kind === 'confirm' || r.kind === 'slide-confirm') r.resolve(false);
      else if (r.kind === 'prompt') r.resolve(null);
      else r.resolve();
      advance();
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && r.kind !== 'prompt') dismiss(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [req]);
  const r = req;
  // 138：从触发点缩放——原点/位移由纯函数算，量不到卡片时先用估算尺寸（首帧前 layout effect 会校正）。
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const origin = springOrigin(
    r?.origin,
    cardSize ?? { width: Math.min(400, Math.max(200, viewport.width - 40)), height: 220 },
    viewport,
  );
  const offset = springOffset(r?.origin, viewport);

  function backdrop() {
    if (!r || r.kind === 'prompt') return; // 输入型弹窗：点蒙层不丢已输入内容，只能点取消/确认
    if (r.kind === 'confirm' || r.kind === 'slide-confirm') r.resolve(false);
    else r.resolve();
    advance();
  }

  const isAdminHost = window.location.hostname.toLowerCase() === 'admin.qianzhi.pw';

  return (
    <AnimatePresence initial={false}>
      {r && (
        <motion.div
          key={r.id}
          className={isAdminHost ? 'admin-dialog-overlay qz-ios26-dialog-overlay' : 'qz-ios26-dialog-overlay'}
          style={overlayStyle}
          onClick={backdrop}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0.01 : 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          <motion.div
            ref={cardRef}
            className={isAdminHost ? 'admin-dialog-card qz-ios26-dialog-card' : 'qz-ios26-dialog-card'}
            style={{ ...cardStyle, transformOrigin: origin.css }}
            onClick={e => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            initial={reduceMotion
              ? { opacity: 0, x: Math.round(offset.x * 0.3), y: Math.round(offset.y * 0.3) + 2, scale: 0.985, filter: 'blur(2px)' }
              : { opacity: 0, x: offset.x, y: offset.y + 8, scale: 0.9, filter: 'blur(6px)' }}
            animate={{ opacity: 1, x: 0, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={reduceMotion
              ? { opacity: 0, x: Math.round(offset.x * 0.2), y: Math.round(offset.y * 0.2) + 1, scale: 0.99, filter: 'blur(1px)' }
              : { opacity: 0, x: Math.round(offset.x * 0.6), y: Math.round(offset.y * 0.6) + 4, scale: 0.95, filter: 'blur(4px)' }}
            transition={reduceMotion ? MODAL_SPRING_REDUCED : MODAL_SPRING}
          >
            {r.kind === 'prompt' ? (
              <PromptBody key={r.id} req={r} />
            ) : r.kind === 'slide-confirm' ? (
              <>
                {r.danger && <DangerIcon />}
                <div style={msgStyle}>{r.message}</div>
                <div style={{ marginTop: 18 }}>
                  <SlideToConfirm
                    label={r.confirmText}
                    danger={r.danger}
                    onConfirm={() => { r.resolve(true); advance(); }}
                  />
                </div>
                <div style={rowStyle}>
                  <button type="button" className={CANCEL_CLASS}
                    onClick={() => { r.resolve(false); advance(); }}>{r.cancelText}</button>
                </div>
              </>
            ) : r.kind === 'confirm' ? (
              <>
                {r.danger && <DangerIcon />}
                <div style={msgStyle}>{r.message}</div>
                <div style={rowStyle}>
                  <button type="button" className={CANCEL_CLASS}
                    onClick={() => { r.resolve(false); advance(); }}>{r.cancelText}</button>
                  <button type="button" className={r.danger ? DANGER_CLASS : PRIMARY_CLASS}
                    onClick={() => { r.resolve(true); advance(); }}>{r.confirmText}</button>
                </div>
              </>
            ) : (
              <>
                <div style={msgStyle}>{r.message}</div>
                <div style={rowStyle}>
                  <button type="button" className={PRIMARY_CLASS}
                    onClick={() => { r.resolve(); advance(); }}>{r.confirmText}</button>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
