/**
 * LiquidGlass 第一批 · toast 调用面（原库 toast.ts 的 React 版）。
 * 基座仍是站内 sonner + FxToaster 宿主：只换皮，不动调用语义、不动队列、
 * 不动 3 条上限与 Dock 避让。全局单例 toast + dismissToast(id)；
 * createToaster 因 sonner 是单例宿主，返回同一套 API（多实例不另建宿主）。
 */
import { toast } from 'sonner';

export { toast } from 'sonner';

export function dismissToast(id?: string | number) {
  toast.dismiss(id);
}

export function createToaster() {
  return { toast, dismiss: dismissToast };
}
