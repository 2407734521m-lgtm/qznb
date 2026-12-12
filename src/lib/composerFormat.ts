// 编辑器工具栏的纯文本标记插入（第 3 批功能件）。
// 取舍说明：帖子正文存的是纯文本 + 站内标记（与私信 richText 同一套：
// **加粗** __斜体__ ++下划线++ ~~删除线~~ `等宽` ||剧透|| [文字](链接)），
// 渲染走已有 renderRichText（只产出自建元素、不插原始 HTML）。
// ueberdosis/tiptap（MIT）整包基于 ProseMirror，会改存储格式且体积大，
// 故只借它的工具栏/选区交互规格翻译成站内实现，存储格式零改动、老帖兼容。

export type FormatKind = 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'spoiler' | 'quote' | 'link';

const WRAPPERS: Record<Exclude<FormatKind, 'quote' | 'link'>, [string, string]> = {
  bold: ['**', '**'],
  italic: ['__', '__'],
  underline: ['++', '++'],
  strike: ['~~', '~~'],
  code: ['`', '`'],
  spoiler: ['||', '||'],
};

export type FormatResult = { value: string; selectionStart: number; selectionEnd: number };

/** 把选区用标记包起来；已包过则拆掉（切换）。无选区时插入占位词并选中它。 */
export function applyFormat(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  kind: FormatKind,
  linkUrl?: string,
): FormatResult {
  const start = Math.max(0, Math.min(selectionStart, value.length));
  const end = Math.max(start, Math.min(selectionEnd, value.length));
  const selected = value.slice(start, end);

  if (kind === 'quote') {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const already = value.slice(lineStart, lineStart + 2) === '> ';
    if (already) {
      const next = value.slice(0, lineStart) + value.slice(lineStart + 2);
      return { value: next, selectionStart: Math.max(lineStart, start - 2), selectionEnd: Math.max(lineStart, end - 2) };
    }
    const next = value.slice(0, lineStart) + '> ' + value.slice(lineStart);
    return { value: next, selectionStart: start + 2, selectionEnd: end + 2 };
  }

  if (kind === 'link') {
    const label = selected || '链接文字';
    const url = linkUrl || 'https://';
    const inserted = `[${label}](${url})`;
    const next = value.slice(0, start) + inserted + value.slice(end);
    // 选中链接地址部分，方便直接改
    const urlStart = start + label.length + 3;
    return { value: next, selectionStart: urlStart, selectionEnd: urlStart + url.length };
  }

  const [open, close] = WRAPPERS[kind];
  const before = value.slice(Math.max(0, start - open.length), start);
  const after = value.slice(end, end + close.length);
  if (selected && before === open && after === close) {
    const next = value.slice(0, start - open.length) + selected + value.slice(end + close.length);
    return { value: next, selectionStart: start - open.length, selectionEnd: end - open.length };
  }
  const inner = selected || '文字';
  const next = value.slice(0, start) + open + inner + close + value.slice(end);
  return { value: next, selectionStart: start + open.length, selectionEnd: start + open.length + inner.length };
}
