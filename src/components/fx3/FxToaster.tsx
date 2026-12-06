import './fx3-dialog2.css';
import { Toaster } from 'sonner';
import { clampVisibleToasts, toastDotClass, toastOffsets, TOAST_VISIBLE_MAX } from './fx3Dialog2';

/**
 * 通知堆叠（ToastStack，动效图鉴 139）：sonner 的呈现升级层。
 * - 最多同时露 3 条（visibleToasts），堆叠收拢/展开动画复用 sonner 内置
 *   （收拢时后层缩小错位，悬停/点按展开），不自造第二套堆叠引擎；
 * - 方向 A 样式：白卡细边框（fx3-dialog2.css）+ 状态色点（icons 注入色点，
 *   loading 保持 sonner 默认转圈）；
 * - 底部居中，手机端抬到 Dock 之上并叠加安全区（toastOffsets）。
 * 只改 Toaster 配置与样式：各处 toast.success/error 调用语义、时长与撤销 action 不变；
 * 个别调用自带 position（如撤销条的 bottom-center）仍按其自身配置走。
 */

function Dot({ kind }: { kind: string }) {
  return <span className={toastDotClass(kind)} aria-hidden="true" />;
}

export default function FxToaster() {
  const offsets = toastOffsets();
  return (
    <Toaster
      theme="light"
      position="bottom-center"
      duration={3000}
      gap={8}
      visibleToasts={clampVisibleToasts(TOAST_VISIBLE_MAX)}
      offset={offsets.offset}
      mobileOffset={offsets.mobileOffset}
      icons={{
        success: <Dot kind="success" />,
        error: <Dot kind="error" />,
        info: <Dot kind="info" />,
        warning: <Dot kind="warning" />,
      }}
      toastOptions={{
        style: { background: '#ffffff', color: '#1f2a3a', border: '1px solid #e5e8ea' },
      }}
    />
  );
}
