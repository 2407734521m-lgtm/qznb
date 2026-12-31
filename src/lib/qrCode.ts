// 二维码渲染封装：只依赖上游 Nayuki qrcodegen（MIT，见 qrcodegen.ts 头部
// 注释；上游：https://github.com/nayuki/QR-Code-generator ，
// typescript-javascript/qrcodegen.ts，v1.8.0 标签取回，
// SHA-256 c4749095a91bf9696e3a303998b9905e467094f53041e64393e65e6d887737fd）。
// 本文件不改任何编码逻辑，只把模块矩阵转成 SVG 字符串；二维码在浏览器本地
// 生成，不经过任何第三方画码服务，扫码内容里只有本站确认页地址。

import { qrcodegen } from './qrcodegen';

/** 返回二维码模块矩阵（true = 黑块），行主序。 */
export function qrModules(text: string): boolean[][] {
  const qr = qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.MEDIUM);
  const modules: boolean[][] = [];
  for (let y = 0; y < qr.size; y++) {
    const row: boolean[] = [];
    for (let x = 0; x < qr.size; x++) row.push(qr.getModule(x, y));
    modules.push(row);
  }
  return modules;
}

/** 把文本编成二维码 SVG 字符串。文本本身不会出现在 SVG 标记里，
// 只有模块矩阵转成的 path，所以不存在注入 SVG 的口子。 */
export function qrSvg(text: string, opts?: { margin?: number }): string {
  const modules = qrModules(text);
  const size = modules.length;
  const margin = opts?.margin ?? 4;
  const total = size + margin * 2;
  let path = '';
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!modules[y][x]) { x++; continue; }
      const start = x;
      while (x < size && modules[y][x]) x++;
      path += `M${start + margin} ${y + margin}h${x - start}v1H${start + margin}z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" role="img" aria-label="扫码登录二维码"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${path}" fill="#111111"/></svg>`;
}
