import { useMemo } from 'react';
import { qrSvg } from '../lib/qrCode';

/** 本地生成的二维码（白底黑块 SVG）。SVG 字符串只含模块矩阵转成的 path，
// 扫码文本本身不进标记，不存在注入口子。 */
export default function QrCodeImage({ text, size = 200, label = '扫码登录二维码' }: {
  text: string;
  size?: number;
  label?: string;
}) {
  const svg = useMemo(() => qrSvg(text), [text]);
  return (
    <div
      role="img"
      aria-label={label}
      style={{
        width: size, height: size, flex: `0 0 ${size}px`,
        background: '#fff', padding: 8, borderRadius: 12,
        border: '1px solid #e5e8ee', boxSizing: 'border-box',
      }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
