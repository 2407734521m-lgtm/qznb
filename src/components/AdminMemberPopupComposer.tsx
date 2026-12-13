import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { confirmDialog } from '../lib/dialog';
import { useScrollLock } from '../lib/useScrollLock';
import { alog } from '../pages/admin/shared';
import { supabase } from '../lib/supabase';

type Recipient = { id: string; name: string };

type Props = {
  recipient: Recipient;
  createdBy: string;
  onClose: () => void;
  setMsg: (message: string) => void;
};

const overlay: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 260,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 'max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom))',
  background: 'rgba(15, 23, 42, .48)',
  overscrollBehavior: 'contain',
  // 面板万一高于视口时遮罩本身可滚，配合面板 margin auto，顶部不会被居中裁掉。
  overflowY: 'auto',
};

const panel: React.CSSProperties = {
  width: '100%',
  maxWidth: 480,
  maxHeight: 'min(760px, calc(100dvh - 32px))',
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  border: '1px solid var(--admin-border, #e2e8f0)',
  borderRadius: 18,
  padding: 18,
  // margin auto：flex 居中的兜底——面板高于视口时自动顶到上沿、遮罩可滚，
  // resize / 转屏后仍居中，不靠写死的 top 偏移。
  margin: 'auto',
  background: 'var(--admin-surface, #fff)',
  color: 'var(--admin-text, #172033)',
  boxShadow: '0 24px 70px rgba(15, 23, 42, .2)',
};

// 中间内容区：面板太高时只有这里滚动，头部和底部按钮固定不动。
const bodyScroll: React.CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  display: 'grid',
  gap: 8,
  marginTop: 16,
  paddingRight: 2,
};

const footer: React.CSSProperties = {
  flexShrink: 0,
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  marginTop: 12,
  paddingTop: 12,
  borderTop: '1px solid var(--admin-border, #e2e8f0)',
};

const field: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  border: '1px solid var(--admin-border, #dbe2ea)',
  borderRadius: 11,
  padding: '11px 12px',
  background: 'var(--admin-surface-muted, #f8fafc)',
  color: 'var(--admin-text, #172033)',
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
  border: '1px solid var(--admin-border, #dbe2ea)',
  borderRadius: 10,
  padding: '9px 12px',
  background: 'var(--admin-surface-muted, #f8fafc)',
  color: 'var(--admin-text, #172033)',
  fontSize: 12,
  cursor: 'pointer',
};

const expiryOptions = [
  { value: '1', label: '1 天' },
  { value: '3', label: '3 天' },
  { value: '7', label: '7 天' },
  { value: '0', label: '不过期' },
] as const;

export default function AdminMemberPopupComposer({ recipient, createdBy, onClose, setMsg }: Props) {
  useScrollLock(true);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [buttonLabel, setButtonLabel] = useState('知道了');
  const [imageUrl, setImageUrl] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [actionLabel, setActionLabel] = useState('查看详情');
  const [visualStyle, setVisualStyle] = useState<'standard' | 'highlight' | 'compact'>('standard');
  const [maxImpressions, setMaxImpressions] = useState<'1' | '2' | '3' | '5'>('1');
  const [repeatIntervalHours, setRepeatIntervalHours] = useState<'1' | '6' | '12' | '24' | '72'>('24');
  const [expiryDays, setExpiryDays] = useState<'1' | '3' | '7' | '0'>('7');
  const [busy, setBusy] = useState(false);
  const confirmingRef = useRef(false);

  // Esc 关闭：确认框打开时由它自己处理 Esc（取消），这里不抢，
  // 免得一次 Esc 把确认框和本弹窗一起关掉；发布进行中也不关。
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (busy || confirmingRef.current) return;
      onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  async function publish() {
    const normalizedTitle = title.trim();
    const normalizedBody = body.trim();
    if (!normalizedTitle && !normalizedBody) {
      setMsg('弹窗标题和正文至少填写一项。');
      return;
    }
    if (!createdBy) {
      setMsg('管理员会话已失效，请重新登录。');
      return;
    }
    if (imageUrl.trim() && !/^https:\/\//i.test(imageUrl.trim())) {
      setMsg('图片地址必须使用 HTTPS。');
      return;
    }
    if (actionUrl.trim() && (!actionUrl.trim().startsWith('/') || actionUrl.trim().startsWith('//'))) {
      setMsg('跳转地址只能填写站内路径，例如 /discover。');
      return;
    }

    const { data: eligibleMember, error: memberError } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', recipient.id)
      .eq('joined', true)
      .maybeSingle();
    if (memberError || !eligibleMember) {
      setMsg(memberError ? '无法确认该成员状态：' + adminErrorMessage(memberError) : '该成员当前未加入，不能向其发送弹窗。');
      return;
    }

    const days = Number(expiryDays);
    const deliveryDescription = days > 0
      ? '对方在线时会在下一轮页面同步时看到；离线时会在 ' + days + ' 天有效期内下次打开网站或软件版时看到。'
      : '对方在线时会在下一轮页面同步时看到；离线时下次打开网站或软件版时也会看到。';
    confirmingRef.current = true;
    const confirmed = await confirmDialog(
      '确认只向「' + recipient.name + '」发布这条弹窗？' + deliveryDescription + '这不是手机系统推送。',
      { confirmText: '发布给此成员' },
    ).finally(() => { confirmingRef.current = false; });
    if (!confirmed) return;

    setBusy(true);
    const { error } = await supabase.from('admin_broadcasts').insert({
      kind: 'popup',
      title: normalizedTitle,
      body: normalizedBody,
      button_label: buttonLabel.trim() || '知道了',
      audience: 'selected',
      created_by: createdBy,
      options: [],
      target_ids: [recipient.id],
      image_url: imageUrl.trim() || null,
      action_url: actionUrl.trim() || null,
      action_label: actionLabel.trim() || '查看详情',
      visual_style: visualStyle,
      max_impressions: Number(maxImpressions),
      repeat_interval_hours: Number(repeatIntervalHours),
      starts_at: null,
      expires_at: days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null,
    });
    setBusy(false);

    if (error) {
      setMsg('单独弹窗发布失败：' + adminErrorMessage(error));
      return;
    }

    await alog('broadcast_post', {
      kind: 'popup',
      audience: 'selected',
      targets: 1,
      entrypoint: 'member_account',
    });
    setMsg('已向「' + recipient.name + '」发布单独弹窗。');
    onClose();
  }

  // portal 到 body：页签内容块的入场动画用 fill both，结束后仍留着
  // transform: translateY(0)，fixed 弹窗会被它拽离视口；挂 body 下只认视口。
  return createPortal(<>
    {/* 正文 textarea 的占位色：弹窗 portal 到 body，不在 .admin-shell-v3 内，
        管理后台那些 textarea::placeholder 规则都够不着；兜底是全局液态玻璃规则
        #8290a5 !important，13px 下只有约 3.3:1，空着的 5 行大框里几乎看不清。
        只钉这一个 textarea 的占位色，用本弹窗标签同款 #5b6b84（5.41:1）；
        标题/图片/跳转三个 input 的占位不动。 */}
    <style>{'.admin-member-popup-composer textarea::placeholder{color:#5b6b84!important;opacity:1}'}</style>
    <div
      style={overlay}
      role="presentation"
      onClick={event => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-member-popup-title"
        className="admin-modal-card admin-member-popup-composer"
        onClick={event => event.stopPropagation()}
        style={panel}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexShrink: 0 }}>
          <div>
            <h3 id="admin-member-popup-title" style={{ margin: 0, fontSize: 17 }}>向成员单独弹窗</h3>
            <p style={{ ...muted, margin: '5px 0 0' }}>仅发送给：<strong>{recipient.name}</strong></p>
          </div>
          <button type="button" style={button} disabled={busy} onClick={onClose}>关闭</button>
        </div>

        <div style={bodyScroll}>
          <label htmlFor="admin-member-popup-title" style={muted}>弹窗标题 · 最多 60 字</label>
          <input
            id="admin-member-popup-title"
            value={title}
            maxLength={60}
            onChange={event => setTitle(event.target.value)}
            placeholder="输入弹窗标题"
            style={field}
          />
          <label htmlFor="admin-member-popup-body" style={muted}>弹窗正文 · 最多 500 字</label>
          {/* 正文框 minHeight：它在纵向滚动的 grid 内容区里是子项，textarea 自身
              overflow:auto 使其自动最小高度为 0，Chromium 会把它压到只剩
              padding+边框（24px），占位字形只剩上半截；min-height 按 rows=5
              的自然高度（5×13×1.65+22+2≈131px）顶住底线，渲染高度仍由
              rows 决定。改 rows/字号/行高时同步改这个数。 */}
          <textarea
            id="admin-member-popup-body"
            value={body}
            maxLength={500}
            rows={5}
            onChange={event => setBody(event.target.value)}
            placeholder="输入只想让这位成员看到的内容"
            style={{ ...field, resize: 'vertical', lineHeight: 1.65, minHeight: 131 }}
          />
          <label htmlFor="admin-member-popup-button" style={muted}>确认按钮文字 · 最多 12 字</label>
          <input
            id="admin-member-popup-button"
            value={buttonLabel}
            maxLength={12}
            onChange={event => setButtonLabel(event.target.value)}
            placeholder="知道了"
            style={field}
          />
          <label htmlFor="admin-member-popup-image" style={muted}>图片 HTTPS 地址（可选）</label>
          <input id="admin-member-popup-image" value={imageUrl} maxLength={1000}
            onChange={event => setImageUrl(event.target.value)} placeholder="https://…" style={field} />
          <label htmlFor="admin-member-popup-link" style={muted}>站内跳转路径（可选）</label>
          <input id="admin-member-popup-link" value={actionUrl} maxLength={300}
            onChange={event => setActionUrl(event.target.value)} placeholder="/discover" style={field} />
          {actionUrl.trim() && <>
            <label htmlFor="admin-member-popup-action-label" style={muted}>跳转按钮文字</label>
            <input id="admin-member-popup-action-label" value={actionLabel} maxLength={20}
              onChange={event => setActionLabel(event.target.value)} style={field} />
          </>}
          <div>
            <div style={muted}>弹窗样式</div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 7 }}>
              {([{value:'standard',label:'标准'},{value:'highlight',label:'重点提醒'},{value:'compact',label:'紧凑'}] as const).map(option => (
                <button key={option.value} type="button" aria-pressed={visualStyle===option.value}
                  onClick={() => setVisualStyle(option.value)} style={{ ...button, fontWeight: visualStyle===option.value ? 700 : 500,
                    borderColor: visualStyle===option.value ? 'var(--admin-accent, #6479d8)' : 'var(--admin-border, #dbe2ea)' }}>
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div style={muted}>最多展示次数</div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 7 }}>
              {(['1','2','3','5'] as const).map(value => (
                <button key={value} type="button" aria-pressed={maxImpressions===value}
                  onClick={() => setMaxImpressions(value)} style={{ ...button, fontWeight: maxImpressions===value ? 700 : 500 }}>
                  {value} 次
                </button>
              ))}
            </div>
          </div>
          <div>
            <div style={muted}>重复展示间隔</div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 7 }}>
              {([{value:'1',label:'1 小时'},{value:'6',label:'6 小时'},{value:'12',label:'12 小时'},{value:'24',label:'24 小时'},{value:'72',label:'3 天'}] as const).map(option => (
                <button key={option.value} type="button" aria-pressed={repeatIntervalHours===option.value}
                  onClick={() => setRepeatIntervalHours(option.value)} style={{ ...button, fontWeight: repeatIntervalHours===option.value ? 700 : 500 }}>
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div style={muted}>弹窗有效期</div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 7 }}>
              {expiryOptions.map(option => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={expiryDays === option.value}
                  onClick={() => setExpiryDays(option.value)}
                  style={{
                    ...button,
                    borderColor: expiryDays === option.value ? 'var(--admin-accent, #6479d8)' : 'var(--admin-border, #dbe2ea)',
                    background: expiryDays === option.value ? 'var(--admin-accent-soft, #eef1ff)' : 'var(--admin-surface-muted, #f8fafc)',
                    fontWeight: expiryDays === option.value ? 700 : 500,
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <p style={{ ...muted, margin: 0 }}>成员端只会按这位成员的账号 ID 显示弹窗，其他成员不会收到。有效期默认 7 天。</p>
        </div>
        <div style={footer}>
          <button type="button" style={button} disabled={busy} onClick={onClose}>取消</button>
          <button
            type="button"
            disabled={busy || (!title.trim() && !body.trim())}
            onClick={() => void publish()}
            style={{
              ...button,
              border: 0,
              color: '#fff',
              background: 'var(--admin-accent, #536bd5)',
              opacity: busy || (!title.trim() && !body.trim()) ? .55 : 1,
              fontWeight: 700,
            }}
          >
            {busy ? '发布中…' : '发布单独弹窗'}
          </button>
        </div>
      </section>
    </div>
  </>, document.body);
}
