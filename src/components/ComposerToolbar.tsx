import type { RefObject } from 'react';
import { applyFormat, type FormatKind } from '../lib/composerFormat';
import { promptDialog } from '../lib/dialog';
import { normalizeLinkUrl } from '../lib/richText';

// 编辑器工具栏（第 3 批功能件）：借 ueberdosis/tiptap（MIT）的工具栏规格，
// 插入站内已有纯文本标记，存储格式不变。按钮用 onMouseDown preventDefault
// 保住 textarea 选区，手机上点按不丢焦点、不收键盘。
const TOOLS: Array<{ kind: FormatKind; label: string; title: string; style?: React.CSSProperties }> = [
  { kind: 'bold', label: 'B', title: '加粗', style: { fontWeight: 800 } },
  { kind: 'italic', label: 'I', title: '斜体', style: { fontStyle: 'italic' } },
  { kind: 'underline', label: 'U', title: '下划线', style: { textDecoration: 'underline' } },
  { kind: 'strike', label: 'S', title: '删除线', style: { textDecoration: 'line-through' } },
  { kind: 'code', label: '</>', title: '等宽' },
  { kind: 'spoiler', label: '剧透', title: '剧透（点开才看得见）' },
  { kind: 'quote', label: '引用', title: '引用' },
  { kind: 'link', label: '链接', title: '插入链接' },
];

export default function ComposerToolbar({ textareaRef, value, onChange, disabled }: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  async function run(kind: FormatKind) {
    const el = textareaRef.current;
    if (!el || disabled) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    let linkUrl: string | undefined;
    if (kind === 'link') {
      const raw = await promptDialog('插入链接', { placeholder: '粘贴链接地址', confirmText: '插入' });
      if (raw === null) return;
      linkUrl = normalizeLinkUrl(raw) ?? undefined;
      if (!linkUrl) return;
    }
    const result = applyFormat(value, start, end, kind, linkUrl);
    onChange(result.value);
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      try { el.setSelectionRange(result.selectionStart, result.selectionEnd); } catch { /* noop */ }
    });
  }

  return (
    <div className="kb3-toolbar" role="toolbar" aria-label="文字格式">
      {TOOLS.map(tool => (
        <button
          key={tool.kind}
          type="button"
          className="kb3-tool"
          style={tool.style}
          title={tool.title}
          aria-label={tool.title}
          disabled={disabled}
          onMouseDown={e => e.preventDefault()}
          onClick={() => void run(tool.kind)}
        >
          {tool.label}
        </button>
      ))}
    </div>
  );
}
