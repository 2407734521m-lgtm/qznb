import { useEffect, useRef, useState } from 'react';
import type { ChangeEventHandler } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import './dg.css';

/**
 * Dinggao 液态玻璃流体开关（motion-fluid-toggle，MIT，原版见
 * ~/workspace/dinggao-free/motion-fluid-toggle.html）。
 * 原版是 WebGL2 全屏演示；落站用纯 CSS 复现动效签名：滑块中段
 * 横向拉伸成液滴、落点果冻回弹、RGB 色散边缘、钴蓝激活填充。
 * 底层仍是原生 checkbox（role="switch"），checked/onChange 与原
 * 开关语义一致，键盘可达，触控区即开关本身 51×31；只换外观/
 * 动效层，不改开关的数据与权限逻辑。
 * 首次挂载不播拉伸动画（tick > 0 才挂 is-stretching），只在
 * checked 翻转时播一次；减动效时拉伸取消、滑动改短促缓动。
 */
export default function DgFluidToggle({ checked, onChange, disabled = false, ariaLabel }: {
  checked: boolean;
  onChange: ChangeEventHandler<HTMLInputElement>;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [tick, setTick] = useState(0);
  const prevRef = useRef(checked);

  useEffect(() => { ensureFxScrollPause(); }, []);
  useEffect(() => {
    if (prevRef.current !== checked) {
      prevRef.current = checked;
      setTick(t => t + 1);
    }
  }, [checked]);

  return (
    <span className={`dg-fluid${checked ? ' is-on' : ''}${disabled ? ' is-disabled' : ''}`}>
      <input
        className="dg-fluid-input"
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-checked={checked}
      />
      <span className="dg-fluid-glow" aria-hidden="true" />
      <span className="dg-fluid-track" aria-hidden="true">
        <span className="dg-fluid-ticks" />
        <span className="dg-fluid-fill" />
      </span>
      <span className="dg-fluid-knob" aria-hidden="true">
        <span key={tick} className={`dg-fluid-knob-glass${tick > 0 ? ' is-stretching' : ''}`} />
      </span>
    </span>
  );
}
