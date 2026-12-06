import './fx4-shred.css';
import type { CSSProperties, ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { crumpleMotion } from './fx4ShredHelpers';

/**
 * PaperCrumple 纸团揉皱删除反馈（fx4 311）：寄语删除请求成功后，
 * 卡片揉成纸团（scale + rotate + clip-path 多边形揉皱 + 折痕 shading）滚走消散。
 * 只动 transform / opacity / clip-path / filter；动画期间卡片仍在双列流内占位，
 * 列高与滚动位置不变，播完由父级走既有移除路径（load 重拉）。
 * 删除确认与删除请求都在父级原路径完成；请求失败时父级不置 active，
 * 卡片原样显示并走既有错误提示。减弱动效只减小揉皱幅度与缩短时长。
 */
export default function PaperCrumple({ active, children }: {
  /** 父级在删除请求成功后置真 */
  active: boolean;
  children: ReactNode;
}) {
  const reduce = useReducedMotion() ?? false;
  const motion = crumpleMotion(reduce);
  const style = {
    '--fx4-crumple-dur': `${motion.durationMs}ms`,
    '--fx4-crumple-mid-scale': motion.midScale,
    '--fx4-crumple-end-scale': motion.endScale,
    '--fx4-crumple-mid-rot': `${motion.midRotateDeg}deg`,
    '--fx4-crumple-end-rot': `${motion.endRotateDeg}deg`,
    '--fx4-crumple-tx': `${motion.travelXPx}px`,
    '--fx4-crumple-ty': `${motion.travelYPx}px`,
  } as CSSProperties;
  return (
    <div
      className={`fx4-crumple${active ? ' is-crumpling' : ''}`}
      style={style}
      aria-hidden={active || undefined}
    >
      <div className="fx4-crumple__inner">
        {children}
        <div className="fx4-crumple__shade" aria-hidden="true" />
      </div>
    </div>
  );
}
