import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useScrollLock } from './useScrollLock';
// 审计第 4 批：弹窗壳（GlassDialog / GlassSlideToConfirm，连同液态玻璃 engine）
// 只在第一次打开弹窗时才下载。DialogHost 常驻根部，但首屏没有任何弹窗请求，
// 之前静态 import 让 glass-dialog + engine 进了首屏 preload。懒加载后首屏不再
// 预加载它们；第一次打开时 Suspense 补取一次分块（本地文件，瞬时完成），
// 之后常驻缓存，队列、文案、回调、Esc/点蒙层关闭行为一字不动。
const GlassDialog = lazy(() => import('../components/liquid-glass/glass-dialog').then(m => ({ default: m.GlassDialog })));
const GlassDialogClose = lazy(() => import('../components/liquid-glass/glass-dialog').then(m => ({ default: m.GlassDialogClose })));
const GlassDialogContent = lazy(() => import('../components/liquid-glass/glass-dialog').then(m => ({ default: m.GlassDialogContent })));
const GlassDialogFooter = lazy(() => import('../components/liquid-glass/glass-dialog').then(m => ({ default: m.GlassDialogFooter })));
const GlassSlideToConfirm = lazy(() => import('../components/liquid-glass/glass-slide-to-confirm'));
import '../components/fx3/fx3-dialog.css';
import '../components/fx3/fx3-dialog2.css';

// 站内弹窗：替代浏览器原生 confirm / alert / prompt（原生弹窗样式不受控、与站点风格不符）。
// 用法：import { confirmDialog, alertDialog, promptDialog } from '.../lib/dialog';
//   if (!(await confirmDialog('删除这条？'))) return;
// 并在 main.tsx 根部挂一次 <DialogHost />（主站与管理后台共用）。
//
// 液态玻璃第三批：弹窗壳换成上游 GlassDialog（@ui-sdk/react Dialog 封装）。
// 只换呈现：队列、文案、回调、Esc/点蒙层关闭、prompt 不丢输入、
// 暖橙主按钮/莓红危险按钮配色（fx3-dialog.css 的 !important 规则压过
// GlassDialogClose 自带的 Apple 蓝/红）一字不动。MorphCard 的触发点
// 弹簧变形动画随旧壳一起退役，换成 GlassDialog 自身的 92% 过冲入场。

type ConfirmReq = {
  kind: 'confirm'; id: number; message: string;
  confirmText: string; cancelText: string; danger: boolean;
  resolve: (v: boolean) => void;
};
/**
 * 滑动确认：和 confirm 同样的文案与取消路径，确认动作从“点按钮”
 * 改成“把滑块拖到底”。只在 Dock 退出登录一处用，其他确认框不动。
 */
type SlideConfirmReq = {
  kind: 'slide-confirm'; id: number; message: string;
  confirmText: string; cancelText: string; danger: boolean;
  resolve: (v: boolean) => void;
};
type AlertReq = {
  kind: 'alert'; id: number; message: string; confirmText: string;
  resolve: () => void;
};
type PromptReq = {
  kind: 'prompt'; id: number; title: string; placeholder: string;
  confirmText: string; cancelText: string;
  resolve: (v: string | null) => void;
};
type Req = ConfirmReq | SlideConfirmReq | AlertReq | PromptReq;

let seq = 0;
let current: Req | null = null;
const queue: Req[] = [];
const listeners = new Set<() => void>();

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
      kind: 'confirm', id: ++seq, message,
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
      kind: 'slide-confirm', id: ++seq, message,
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
      kind: 'alert', id: ++seq, message,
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
      kind: 'prompt', id: ++seq, title,
      placeholder: opts?.placeholder ?? '',
      confirmText: opts?.confirmText ?? '确定',
      cancelText: opts?.cancelText ?? '取消',
      resolve,
    });
  });
}

const msgStyle: React.CSSProperties = {
  fontSize: 15, lineHeight: 1.65, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
};
const rowStyle: React.CSSProperties = { display: 'flex', gap: 10, marginTop: 18 };

// 169 呈现升级：按钮视觉走 fx3-dialog.css（主按钮浅暖橙渐变、danger 莓红、取消描边），
// 这里只保留语义 class（admin-dialog-* 供既有样式层识别）+ fx3 class。
const CANCEL_CLASS = 'admin-dialog-cancel fx3-dialog-btn fx3-dialog-btn-cancel';
// 取消按钮行内样式（与 fx3-dialog.css 的取消规则同值，双保险）：
// 用户手机 App 里的离线包可能比当前仓库旧、缺那条 CSS 规则，行内样式
// 不依赖样式表版本也能保证深字配不透明白底；新鲜包里两者一致、不打架。
const CANCEL_STYLE: React.CSSProperties = { color: '#1f2a3a', background: '#eef1f5', border: '1px solid #d9dee5' };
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
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  function done(v: string | null) { req.resolve(v); advance(); }
  return (
    <>
      <div style={msgStyle}>{req.title}</div>
      <textarea
        ref={inputRef}
        autoFocus value={text} rows={3} maxLength={500} placeholder={req.placeholder}
        onChange={e => setText(e.target.value)}
        style={{
          width: '100%', marginTop: 12, padding: '10px 12px', borderRadius: 12, resize: 'vertical',
          border: '1px solid var(--qz-line-strong, #d9dee5)', background: '#ffffff',
          color: 'var(--qz-ink, #202733)', font: 'inherit', fontSize: 16, boxSizing: 'border-box',
        }}
      />
      <div style={rowStyle}>
        <button type="button" className={CANCEL_CLASS} style={CANCEL_STYLE} onClick={() => done(null)}>{req.cancelText}</button>
        <button type="button" className={PRIMARY_CLASS} onClick={() => done(text)}>{req.confirmText}</button>
      </div>
    </>
  );
}

export function DialogHost() {
  const req = useSyncExternalStore(subscribe, getSnapshot);
  // 确认/输入弹窗打开时锁住背后页面滚动（html+body 双锁，见 useScrollLock）。
  useScrollLock(req !== null);
  // 退场动画期间仍显示上一条弹窗内容（open 已变 false、SDK 还在播出场动画），
  // 动画播完（onOpenChangeComplete）再清空；下一条入队时直接换内容。
  const [shown, setShown] = useState<Req | null>(req);
  if (req && shown !== req) setShown(req);
  // shown 为 null 时整个弹窗不挂载——配合上方的懒加载，首屏不下载弹窗分块。
  if (!shown) return null;

  const isAdminHost = window.location.hostname.toLowerCase() === 'admin.qianzhi.pw';

  // SDK 的关闭都走 onOpenChange(false)：Close 件点按带 returnValue，
  // Esc/点蒙层/Android 返回手势 returnValue 为空。prompt 设 dismissible={false}，
  // Esc 与点蒙层都不会走到这里（只能点取消/确认，与旧行为一致）。
  function dismiss(r: Req, returnValue: string | undefined) {
    if (getSnapshot() !== r) return; // 已 resolve 过（滑动/输入按钮直接走了 advance），防重复
    if (r.kind === 'confirm' || r.kind === 'slide-confirm') r.resolve(returnValue === 'confirm');
    else if (r.kind === 'prompt') r.resolve(null);
    else r.resolve();
    advance();
  }

  return (
    <Suspense fallback={null}>
    <GlassDialog
      open={req !== null}
      onOpenChange={(open, details) => {
        if (open || !shown) return;
        dismiss(shown, details?.returnValue);
      }}
      onOpenChangeComplete={(open) => { if (!open) setShown(null); }}
      dismissible={shown?.kind !== 'prompt'}
    >
      <GlassDialogContent
        dim={0.6}
        className={isAdminHost ? 'admin-dialog-card qz-ios26-dialog-card glass-dialog-host-card' : 'qz-ios26-dialog-card glass-dialog-host-card'}
      >
        {shown?.kind === 'prompt' ? (
          <PromptBody key={shown.id} req={shown} />
        ) : shown?.kind === 'slide-confirm' ? (
          <>
            {shown.danger && <DangerIcon />}
            <div style={msgStyle}>{shown.message}</div>
            <div style={{ marginTop: 18 }}>
              {/* 液态玻璃第三批：滑动确认换成上游 GlassSlideToConfirm。
                  阈值显式传 0.92，保留旧件 92% 的确认门（新件默认 0.9 会放宽）。
                  危险态仍由上方的 DangerIcon + 文案标示，填充色不随 danger 变红。 */}
              <GlassSlideToConfirm
                threshold={0.92}
                onConfirm={() => { shown.resolve(true); advance(); }}
              >
                {shown.confirmText}
              </GlassSlideToConfirm>
            </div>
            <GlassDialogFooter>
              <GlassDialogClose value="cancel" variant="quiet" className={CANCEL_CLASS} style={CANCEL_STYLE}>
                {shown.cancelText}
              </GlassDialogClose>
            </GlassDialogFooter>
          </>
        ) : shown?.kind === 'confirm' ? (
          <>
            {shown.danger && <DangerIcon />}
            <div style={msgStyle}>{shown.message}</div>
            <GlassDialogFooter>
              <GlassDialogClose value="cancel" variant="quiet" className={CANCEL_CLASS} style={CANCEL_STYLE}>
                {shown.cancelText}
              </GlassDialogClose>
              <GlassDialogClose value="confirm" variant={shown.danger ? 'destructive' : 'solid'} className={shown.danger ? DANGER_CLASS : PRIMARY_CLASS}>
                {shown.confirmText}
              </GlassDialogClose>
            </GlassDialogFooter>
          </>
        ) : shown ? (
          <>
            <div style={msgStyle}>{shown.message}</div>
            <GlassDialogFooter>
              <GlassDialogClose value="ok" variant="solid" className={PRIMARY_CLASS}>
                {shown.confirmText}
              </GlassDialogClose>
            </GlassDialogFooter>
          </>
        ) : null}
      </GlassDialogContent>
    </GlassDialog>
    </Suspense>
  );
}
