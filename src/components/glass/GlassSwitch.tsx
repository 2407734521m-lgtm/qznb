import type { ChangeEventHandler } from 'react';
import DgFluidToggle from '../dg/DgFluidToggle';
import './glass.css';

export type GlassSwitchProps = {
  /** 与 DgFluidToggle 完全相同的 props 签名（checked/onChange/disabled/ariaLabel），
      设置页三处直接替换，不改数据逻辑。 */
  checked: boolean;
  onChange: ChangeEventHandler<HTMLInputElement>;
  disabled?: boolean;
  ariaLabel?: string;
  /** 原库 GlassSwitch 的 label/description（设置页行内文字由调用方 label 包裹时可不传）。 */
  label?: string;
  description?: string;
  labelSide?: 'left' | 'right';
};

/**
 * GlassSwitch（原库 GlassSwitch.vue 的 React 版）。
 * 本批是 CSS 玻璃皮 + DgFluidToggle（Dinggao 流体开关纯 CSS 落站版）：
 * 滑块拉伸成液滴、落点果冻回弹、RGB 色散边缘、钴蓝激活填充。
 * 原库的 canvas 自绘 + FLICK 甩动拖拽（drawTrack/physics/useGlassCanvas）
 * 不在本批移植——开关仍是原生 checkbox（role="switch"），键盘可达，
 * 拖拽甩动判定函数见 helpers.flickDirection，留待 Switch 精修批接线。
 */
export default function GlassSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  label,
  description,
  labelSide = 'right',
}: GlassSwitchProps) {
  const toggle = (
    <DgFluidToggle checked={checked} onChange={onChange} disabled={disabled} ariaLabel={ariaLabel ?? label} />
  );
  if (!label && !description) return toggle;
  const text = (
    <span className="glass-switch__label">
      {label}
      {description ? <span className="glass-switch__desc">{description}</span> : null}
    </span>
  );
  return (
    <span className={`glass-switch${disabled ? ' is-disabled' : ''}`} style={labelSide === 'left' ? { flexDirection: 'row-reverse' } : undefined}>
      {labelSide === 'left' ? (<>{toggle}{text}</>) : (<>{text}{toggle}</>)}
    </span>
  );
}
