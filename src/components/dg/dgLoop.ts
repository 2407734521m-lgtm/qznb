/**
 * Dinggao 批次（src/components/dg/）共享的 rAF 推进门。
 * 与 fx/scrollPause.ts 配合：滚动中 <html> 带 .fx-scrolling，离屏由各组件
 * 自身的 IntersectionObserver 判定，页面隐藏由 document.hidden 判定。
 * 三个条件全满足才推进绘制；任一不满足就跳过本帧绘制（rAF 本身不断，
 * 恢复时不丢相位，见各组件的 dt 钳制）。
 */

/** 纯函数门：供单测与各组件的帧循环共用。 */
export function dgShouldAdvance(state: { visible: boolean; hidden: boolean; scrolling: boolean }): boolean {
  return state.visible && !state.hidden && !state.scrolling;
}

/** 当前是否处于滚动暂停期（.fx-scrolling 由 fx/scrollPause.ts 维护）。 */
export function dgIsScrolling(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('fx-scrolling');
}
