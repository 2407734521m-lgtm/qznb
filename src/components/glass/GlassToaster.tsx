/**
 * LiquidGlass 第一批 · toast 调用面（原库 toast.ts 的 React 版）。
 * 基座仍是站内 sonner + FxToaster 宿主：只换皮，不动调用语义、不动队列、
 * 不动 3 条上限与 Dock 避让。全局单例 toast + dismissToast(id)；
 * createToaster 因 sonner 是单例宿主，返回同一套 API（多实例不另建宿主）。
 */
import FxToaster from '../fx3/FxToaster';
import './glass.css';

export { toast, dismissToast, createToaster } from './toast';

/**
 * GlassToaster：FxToaster 的换皮包装。玻璃化在两处：
 * ① FxToaster 的 toastOptions.style（玻璃底 + blur 16px）；
 * ② styles-toast.css（[data-sonner-toast] 玻璃底 + 圆角）。
 * 挂载点与调用点一字不动（main.tsx 的 PaperToaster 三处根分支）。
 */
export default function GlassToaster() {
  return <FxToaster />;
}
