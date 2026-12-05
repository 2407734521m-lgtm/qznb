import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { alertDialog } from '../lib/dialog';
import {
  APPEAL_TARGET_LABELS,
  hasPendingAppeal,
  loadMyPendingAppeals,
  markAppealPending,
  type AppealTargetType,
} from '../lib/appeals';

/**
 * 申诉按钮：挂在作者看到的「已被隐藏」徽标处与纪律提示处。
 * 已有待处理申诉时显示「申诉处理中」并禁用；点开站内弹窗填写理由后
 * 调 member_create_appeal 提交（服务端校验目标归属与可申诉状态）。
 */
export default function AppealButton({ targetType, targetId, compact = false }: {
  targetType: AppealTargetType;
  targetId: string;
  compact?: boolean;
}) {
  const [pending, setPending] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    void loadMyPendingAppeals().then(set => {
      if (alive) setPending(hasPendingAppeal(set, targetType, targetId));
    });
    return () => { alive = false; };
  }, [targetType, targetId]);

  async function submit() {
    const reason = text.trim();
    if (!reason) { setError('请填写申诉理由。'); return; }
    if (reason.length > 500) { setError('申诉理由不能超过 500 字。'); return; }
    setBusy(true); setError('');
    const { error: rpcError } = await supabase.rpc('member_create_appeal', {
      p_target_type: targetType,
      p_target_id: targetId,
      p_reason: reason,
    });
    setBusy(false);
    if (rpcError) {
      if (rpcError.message.includes('已有待处理')) {
        markAppealPending(targetType, targetId);
        setPending(true);
        setOpen(false);
        alertDialog('这条内容已有待处理的申诉，请等待处理结果。');
        return;
      }
      setError(rpcError.message || '申诉提交失败，请稍后重试。');
      return;
    }
    markAppealPending(targetType, targetId);
    setPending(true);
    setOpen(false);
    setText('');
    alertDialog('申诉已提交。管理员处理后，结果会显示在「我的内容 → 我的申诉」里。');
  }

  return (
    <>
      <button
        type="button"
        className="mini ghost"
        disabled={pending !== false}
        onClick={e => { e.stopPropagation(); setError(''); setOpen(true); }}
        style={compact ? { marginLeft: 8 } : undefined}
      >
        {pending === null ? '申诉' : pending ? '申诉处理中' : '申诉'}
      </button>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="提交申诉"
          style={{
            position: 'fixed', inset: 0, zIndex: 1000,
            background: 'rgba(4,6,12,.6)', backdropFilter: 'blur(3px)', WebkitBackdropFilter: 'blur(3px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
          }}
          onClick={e => { if (e.target === e.currentTarget && !busy) setOpen(false); }}
        >
          <div style={{
            width: 'min(92vw, 400px)', borderRadius: 18, padding: '20px 18px 16px',
            background: 'var(--qz-surface, #ffffff)', border: '1px solid var(--qz-line, #e7eaee)',
            boxShadow: 'var(--qz-shadow-float, 0 12px 34px rgba(28,39,55,.12))', color: 'var(--qz-ink, #202733)',
          }}>
            <div style={{ fontSize: 15, fontWeight: 700 }}>申诉{APPEAL_TARGET_LABELS[targetType]}</div>
            <p style={{ fontSize: 12.5, lineHeight: 1.6, color: '#606673', margin: '6px 0 0' }}>
              说明你认为这次处理不合适的原因，管理员会重新核对。申诉通过后内容会恢复显示（纪律申诉通过后限制会解除）。
            </p>
            <textarea
              autoFocus
              value={text}
              rows={4}
              maxLength={500}
              placeholder="例如：这条内容没有违规，隐藏原因里的说法与实际内容不符…"
              onChange={e => setText(e.target.value)}
              style={{
                width: '100%', marginTop: 12, padding: '10px 12px', borderRadius: 12, resize: 'vertical',
                border: '1px solid var(--qz-line-strong, #d9dee5)', background: '#ffffff',
                color: 'var(--qz-ink, #202733)', font: 'inherit', fontSize: 16, boxSizing: 'border-box',
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
              <span style={{ fontSize: 11.5, color: error ? '#b23a48' : '#8a93a1' }}>{error}</span>
              <span style={{ fontSize: 11.5, color: '#8a93a1' }}>{text.length}/500</span>
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
                style={{
                  flex: 1, padding: '11px 0', borderRadius: 12, cursor: 'pointer', font: 'inherit', fontSize: 14.5,
                  background: '#ffffff', border: '1px solid var(--qz-line-strong, #d9dee5)', color: 'var(--qz-ink, #202733)',
                }}
              >取消</button>
              <button
                type="button"
                disabled={busy || !text.trim()}
                onClick={() => void submit()}
                style={{
                  flex: 1, padding: '11px 0', borderRadius: 12, cursor: busy ? 'wait' : 'pointer', font: 'inherit', fontSize: 14.5,
                  fontWeight: 650, border: '1px solid var(--qz-accent, #526b8c)', color: '#ffffff',
                  background: 'var(--qz-accent, #526b8c)', opacity: !text.trim() ? 0.55 : 1,
                }}
              >{busy ? '提交中…' : '提交申诉'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
