import './fx4-glare.css';
import { useEffect, useRef } from 'react';
import {
  animate,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type AnimationPlaybackControls,
} from 'framer-motion';
import {
  glareBandFromPointer,
  glareFromPointer,
  glareSweepMotion,
  shouldRunGlareSweep,
} from './fx4RevealHelpers';
import { useFx4InView } from './useFx4InView';

/**
 * GlareLayer 眩光层（第四轮 264）：寄语页 153 精选大卡（AnimatedTestimonials）卡面叠一层斜向眩光带——
 * 细指针（鼠标）时光带随指针横向跟随扫过，粗指针（触屏）时点按扫过一次、新卡入场自动扫一次。
 * 与 12 光晕卡（Spotlight 径向光晕跟随）、53 人物卡光泽（TiltCard 倾斜 + 径向弱光晕）的区别：
 * 本效果是线性渐变光带整体平移斜扫，不做径向光斑、不倾斜卡片。
 * 只动 transform / opacity；离屏不跑（useFx4InView 门控）；153 轮播逻辑零改动——
 * 本层 pointer-events: none，指针监听挂在宿主卡片上，不挡滑动切换与文字。
 * reduced-motion 时光带更淡、行程更短、倾角更小，但仍扫过，不静止。
 */
export default function GlareLayer() {
  const reduce = useReducedMotion() ?? false;
  const { ref: layerRef, inView } = useFx4InView<HTMLDivElement>();
  const inViewRef = useRef(false);
  inViewRef.current = inView;
  const reduceRef = useRef(reduce);
  reduceRef.current = reduce;

  // 跟随态（鼠标）：目标偏移经弹簧平滑；扫过态（触屏）：独立偏移与不透明度动画。
  const followTargetX = useMotionValue(0);
  const followX = useSpring(followTargetX, { stiffness: 180, damping: 24, mass: 0.6 });
  const followOpacity = useMotionValue(0);
  const sweepX = useMotionValue(0);
  const sweepOpacity = useMotionValue(0);
  const bandX = useTransform(() => followX.get() + sweepX.get());
  const bandOpacity = useTransform(() => Math.max(followOpacity.get(), sweepOpacity.get()));
  const bandTransform = useMotionTemplate`translateX(calc(-50% + ${bandX}px)) rotate(${reduce ? -10 : -18}deg)`;

  const controlsRef = useRef<AnimationPlaybackControls[]>([]);
  const sweptOnceRef = useRef(false);
  const sweepRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const layer = layerRef.current;
    const host = layer?.parentElement;
    if (!layer || !host) return undefined;

    const finePointer = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(pointer: fine)').matches;

    function stopSweep() {
      controlsRef.current.forEach(c => c.stop());
      controlsRef.current = [];
    }

    function runSweep() {
      if (!inViewRef.current) return;
      const width = host!.getBoundingClientRect().width;
      if (width <= 0) return;
      const sweep = glareSweepMotion(width, reduceRef.current);
      stopSweep();
      sweepX.set(sweep.fromXPx);
      controlsRef.current = [
        animate(sweepX, sweep.toXPx, { duration: sweep.durationS, ease: [0.22, 1, 0.36, 1] }),
        animate(sweepOpacity, [0, sweep.peakOpacity, 0], {
          duration: sweep.durationS,
          times: [0, 0.45, 1],
          ease: 'easeInOut',
        }),
      ];
    }

    function onPointerMove(e: PointerEvent) {
      if (!finePointer || e.pointerType !== 'mouse' || !inViewRef.current) return;
      const rect = host!.getBoundingClientRect();
      const point = glareFromPointer(e.clientX, e.clientY, rect);
      const band = glareBandFromPointer(point, rect.width, reduceRef.current);
      followTargetX.set(band.offsetXPx);
      followOpacity.set(band.opacity);
    }

    function onPointerLeave() {
      followOpacity.set(0);
    }

    function onPointerDown(e: PointerEvent) {
      if (shouldRunGlareSweep(e.pointerType, inViewRef.current)) runSweep();
    }

    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerleave', onPointerLeave);
    host.addEventListener('pointerdown', onPointerDown);
    sweepRef.current = finePointer ? null : runSweep;

    return () => {
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerleave', onPointerLeave);
      host.removeEventListener('pointerdown', onPointerDown);
      sweepRef.current = null;
      stopSweep();
    };
    // 监听只挂一次：reduce / inView 经 ref 读取最新值，避免反复绑解绑。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 粗指针设备：卡片首次进入视口时自动扫一次（离屏挂载也不会错过），之后靠点按触发。
  useEffect(() => {
    if (!inView || sweptOnceRef.current || !sweepRef.current) return undefined;
    sweptOnceRef.current = true;
    const timer = window.setTimeout(() => sweepRef.current?.(), 320);
    return () => window.clearTimeout(timer);
  }, [inView]);

  return (
    <div ref={layerRef} className="fx4-glare" aria-hidden="true">
      <motion.div
        className="fx4-glare-band"
        style={{ transform: bandTransform, opacity: bandOpacity }}
      />
    </div>
  );
}
