import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { confirmDialog } from '../lib/dialog';
import { useScrollLock } from '../lib/useScrollLock';

type Recipient = { id: string; name: string };

type Props = {
  recipients: Recipient[];
  onClose: () => void;
  setMsg: (message: string) => void;
  // 与弹窗广播共用同一模板库（broadcast_templates）时传入：只预填标题与正文，
  // 收件人与发送逻辑不变；不传则为空白编写器。
  initialTitle?: string;
  initialBody?: string;
};

// Pro 重做（只换外皮，不改行为）：面板/字段/按钮的 var(--admin-*) 换成
// Ant Design Pro 原版令牌色（#ffffff / rgba(236,72,153,.12) / rgba(0,0,0,0.88)），发送按钮走
// 马卡龙主色 #ec4899；Esc 关闭、头尾固定、自动居中、说明文字 #5b6b84 一字不动。
// 对话框壳版式借 shadcn-ui/ui 的 Dialog（约 130.5k stars，MIT）。
const overlay: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 240,
  background: '#020711d9',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 'max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom))',
  overscrollBehavior: 'contain',
  // 面板万一高于视口时遮罩本身可滚，配合面板 margin auto，顶部不会被居中裁掉。
  overflowY: 'auto',
};

// 浅色主题（与 AdminMemberPopupComposer 同款）：面板实际渲染为白底——
// styles.css 的 .card 规则会用 !important 把背景压成白色，上一轮按深底
// 配的浅色字（#c2d2e4，白底对比只有 1.54:1）因此看不清；这里直接按白底配色。
const panel: React.CSSProperties = {
  width: '100%',
  maxWidth: 600,
  maxHeight: 'min(760px, calc(100dvh - 32px))',
  display: 'flex',
  flexDirection: 'column',
  boxSizing: 'border-box',
  borderRadius: 18,
  padding: 16,
  // margin auto：flex 居中的兜底——面板高于视口时自动顶到上沿、遮罩可滚，
  // resize / 转屏后仍居中，不靠写死的 top 偏移。
  margin: 'auto',
  background: '#ffffff',
  border: '1px solid rgba(236,72,153,.12)',
  color: 'rgba(0,0,0,0.88)',
  boxShadow: '0 24px 70px rgba(15, 23, 42, .2)',
};

// 中间内容区：面板太高时只有这里滚动，头部和底部按钮固定不动。
const bodyScroll: React.CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  paddingRight: 2,
};

const footer: React.CSSProperties = {
  flexShrink: 0,
  display: 'flex',
  gap: 8,
  justifyContent: 'flex-end',
  marginTop: 12,
  paddingTop: 12,
  borderTop: '1px solid rgba(236,72,153,.12)',
};

const field: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  border: '1px solid #d9d9d9',
  borderRadius: 10,
  padding: 11,
  background: '#ffffff',
  color: 'rgba(0,0,0,0.88)',
  font: 'inherit',
  fontSize: 13,
};

// 说明/标签/提示文字：白底上的深 slate，实测对比度 5.41:1（≥4.5:1）。
// 不用 var(--admin-muted)：多份样式表各自定义了 --admin-muted，
// portal 到 body 后解析结果不可控；字面色值写死才不会再被层叠反转。
const muted: React.CSSProperties = {
  color: '#5b6b84',
  fontSize: 12,
  lineHeight: 1.65,
};

const button: React.CSSProperties = {
  border: '1px solid #d9d9d9',
  borderRadius: 10,
  padding: '9px 12px',
  background: '#ffffff',
  color: 'rgba(0,0,0,0.88)',
  fontSize: 12,
  cursor: 'pointer',
};

// wo55-216 常用跳转快捷选：点选填入跳转输入框，仍可手改。
// 路径均已在 src/App.tsx 路由表核对真实存在：/me/notifications（通知中心，
// 本文件默认值）、/explore（发现页）、/board（动态墙）、/events（活动）、
// /feed（动态发现，挂 Discover 组件）。/discover 在路由表里不存在（无匹配
// 路由会 fallback 到 /home），故不列入。
const LINK_PRESETS = [
  { path: '/me/notifications', label: '通知中心' },
  { path: '/explore', label: '发现页' },
  { path: '/board', label: '动态墙' },
  { path: '/events', label: '活动' },
  { path: '/feed', label: '动态发现' },
] as const;

export default function AdminMemberMessageComposer({ recipients, onClose, setMsg, initialTitle, initialBody }: Props) {
  useScrollLock(true);
  const [title, setTitle] = useState(initialTitle ?? '');
  const [body, setBody] = useState(initialBody ?? '');
  const [link, setLink] = useState('/me/notifications');
  const [sending, setSending] = useState(false);
  const confirmingRef = useRef(false);

  // Esc 关闭：与点蒙层同口径——只在标题和正文都为空时才关，免得一次
  // 误触丢掉已输入的内容；确认框打开或发送进行中时也不抢 Esc。
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (sending || confirmingRef.current) return;
      if (title.trim() || body.trim()) return;
      onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sending, title, body, onClose]);

  const uniqueRecipients = useMemo(() => {
    const seen = new Set<string>();
    return recipients.filter(recipient => {
      if (!recipient.id || seen.has(recipient.id)) return false;
      seen.add(recipient.id);
      return true;
    });
  }, [recipients]);

  const canSend = uniqueRecipients.length > 0
    && uniqueRecipients.length <= 100
    && title.trim().length > 0
    && title.trim().length <= 120
    && body.trim().length > 0
    && body.trim().length <= 2000
    && link.trim().length <= 300
    && link.trim().startsWith('/')
    && !link.trim().startsWith('//');

  async function send() {
    if (!canSend) {
      setMsg('请检查标题、正文、站内跳转路径和收件人数。每次最多发送给 100 位成员。');
      return;
    }

    confirmingRef.current = true;
    const confirmed = await confirmDialog(
      '确认向 ' + uniqueRecipients.length + ' 位成员发送站内消息？发送后无法撤回。',
      { confirmText: '确认发送' },
    ).finally(() => { confirmingRef.current = false; });
    if (!confirmed) return;

    setSending(true);
    const { data, error } = await supabase.rpc('admin_send_member_message', {
      p_title: title.trim(),
      p_body: body.trim(),
      p_recipient_ids: uniqueRecipients.map(recipient => recipient.id),
      p_link: link.trim() || '/me/notifications',
    });
    setSending(false);

    if (error) {
      setMsg('站内消息发送失败：' + adminErrorMessage(error));
      return;
    }

    setMsg('站内消息已发送，成功写入 ' + String(data ?? 0) + ' 位成员的通知中心。');
    onClose();
  }

  // portal 到 body：与 AdminMemberPopupComposer 同理，页签内容块的入场
  // 动画 fill both 留下了 transform，fixed 抽屉会被它拽离视口。
  return createPortal((
    <div style={overlay} onClick={() => { if (!title.trim() && !body.trim()) onClose(); }}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="发送站内消息"
        // 不挂 card 类：styles.css 的 .card 会用 !important 把面板背景
        // 压成白色、文字压成深色，行内深色主题会被悄悄覆盖；本组件已
        // 在行内完整指定浅色主题，不需要 card 类兜底。
        className="admin-modal-card"
        onClick={event => event.stopPropagation()}
        style={panel}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexShrink: 0 }}>
          <div>
            <h3 style={{ fontSize: 17, margin: '0 0 4px' }}>发送站内消息</h3>
            <p style={{ ...muted, margin: 0 }}>消息会进入成员的通知中心，并显示为「管理员消息」。</p>
          </div>
          <button type="button" style={button} onClick={onClose}>关闭</button>
        </div>

        <div style={bodyScroll}>
        <div style={{ marginTop: 14, border: '1px solid rgba(236,72,153,.12)', borderRadius: 12, padding: 11, background: '#ffffff' }}>
          <div style={{ fontSize: 13, fontWeight: 750 }}>收件成员 · {uniqueRecipients.length}/100</div>
          {uniqueRecipients.length > 0 && uniqueRecipients.length <= 8
            ? <div style={{ ...muted, marginTop: 5 }}>{uniqueRecipients.map(r => r.name).join('、')}</div>
            : <details style={{ marginTop: 5 }}>
              <summary style={{ ...muted, cursor: 'pointer' }}>查看收件名单（{uniqueRecipients.length} 人）</summary>
              <div style={{ ...muted, marginTop: 6, maxHeight: 120, overflowY: 'auto' }}>
                {uniqueRecipients.map(r => <div key={r.id}>{r.name}</div>)}
              </div>
            </details>}
          {uniqueRecipients.length > 100 && <p style={{ color: '#b91c1c', fontSize: 12 }}>一次最多选择 100 位成员，请减少选中人数。</p>}
          {uniqueRecipients.length === 0 && <p style={muted}>没有有效收件人，请返回成员列表重新选择。</p>}
        </div>

        <div style={{ display: 'grid', gap: 8, marginTop: 13 }}>
          <label style={muted} htmlFor="admin-member-message-title">消息标题 · 最多 120 字</label>
          <input id="admin-member-message-title" value={title} maxLength={120}
            onChange={event => setTitle(event.target.value)} placeholder="例如：关于近期网站安排的通知"
            style={field} />
          <div style={{ ...muted, textAlign: 'right', marginTop: -5 }}>{title.length}/120</div>

          <label style={muted} htmlFor="admin-member-message-body">消息正文 · 最多 2000 字</label>
          <textarea id="admin-member-message-body" value={body} maxLength={2000} rows={5}
            onChange={event => setBody(event.target.value)}
            placeholder="输入要告诉成员的内容……"
            style={{ ...field, resize: 'vertical', lineHeight: 1.65 }} />
          <div style={{ ...muted, textAlign: 'right', marginTop: -5 }}>{body.length}/2000</div>

          <label style={muted} htmlFor="admin-member-message-link">点击通知后的站内跳转</label>
          <input id="admin-member-message-link" value={link} maxLength={300}
            onChange={event => setLink(event.target.value)}
            placeholder="/me/notifications"
            style={field} />
          {/* wo55-216 常用跳转快捷选：点选填入输入框，仍可手改。 */}
          <div data-wo="wo55-216" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: -2 }}>
            {LINK_PRESETS.map(preset => (
              <button key={preset.path} type="button"
                onClick={() => setLink(preset.path)}
                aria-pressed={link.trim() === preset.path}
                style={{
                  ...button,
                  borderColor: link.trim() === preset.path ? '#ec4899' : '#d9d9d9',
                  background: link.trim() === preset.path ? '#fce7f3' : '#ffffff',
                  fontWeight: link.trim() === preset.path ? 700 : 500,
                }}>
                {preset.label} · {preset.path}
              </button>
            ))}
          </div>
          <p style={{ ...muted, margin: '-3px 0 0' }}>只接受站内路径，不会把成员跳转到外部网站。</p>
        </div>
        </div>

        <div style={footer}>
          <button type="button" style={button} disabled={sending} onClick={onClose}>取消</button>
          <button type="button" disabled={!canSend || sending}
            onClick={() => void send()}
            style={{ ...button, border: 0, color: '#fff', background: '#ec4899', opacity: !canSend || sending ? .5 : 1 }}>
            {sending ? '发送中…' : '确认发送'}
          </button>
        </div>
      </section>
    </div>
  ), document.body);
}
