/**
 * 滚动时暂停持续型 fx 动画（跑马灯/边框光/微光/流星），停稳 160ms 后恢复。
 * 单例：第一个挂载的 fx 组件装上被动 scroll 监听，之后复用；
 * 暂停靠 fx.css 里的 .fx-scrolling 规则，不逐组件加监听。
 */
let installed = false;
let timer = 0;

export function ensureFxScrollPause() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const onScroll = () => {
    document.documentElement.classList.add('fx-scrolling');
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      document.documentElement.classList.remove('fx-scrolling');
    }, 160);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
}
