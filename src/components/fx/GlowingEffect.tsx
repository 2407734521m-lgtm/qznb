import './fx2.css';

/**
 * 描边辉光（GlowingEffect）：改编自 Aceternity UI GlowingEffect（免费层可商用、
 * 不可再分发组件本身），自研纯 CSS 实现。只亮边框一圈、不叠第二层大光晕；
 * 位置直接复用 Spotlight 已写的 --fx-spot-x/y 变量与 .fx-spot-on 类，
 * 不新增指针监听（宿主须挂 useSpotlight 的 handlers 且 position:relative）；
 * 桌面跟随、触屏点亮、松手淡出、滚动中不更新，均由 Spotlight 统一驱动；
 * prefers-reduced-motion 不渲染。
 */
export function GlowingBorderLayer({ tone = 'warm' }: { tone?: 'warm' | 'berry' }) {
  return (
    <span
      aria-hidden="true"
      className={`fx2-glow-border${tone === 'berry' ? ' fx2-glow-border-berry' : ''}`}
    />
  );
}
