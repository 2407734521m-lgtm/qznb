import { useEffect, useState } from 'react';
import { SpringModal } from './fx6/transitions/FreeFxTransitions';

type Props = {
  open: boolean;
  onClose: () => void;
  onConfirm: (nickname: string) => void;
};

// P3-6：保留名最小集（站内三位超管名 + 通用名本身），命中时提示换一个。
// 自动入场的「游客·随机 4 位」不命中（精确匹配），改动只改这一处即可。
export const RESERVED_GUEST_NICKNAMES = ['游客', '千栀', '千', '只只'];

export function isReservedGuestNickname(value: string): boolean {
  return RESERVED_GUEST_NICKNAMES.includes(value.trim());
}

export default function GuestNicknameDialog({ open, onClose, onConfirm }: Props) {
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setNickname('');
    setError('');
  }, [open]);

  function submit() {
    const value = nickname.trim();
    if (!value) {
      setError('请先设置一个昵称');
      return;
    }
    if (value.length > 20) {
      setError('昵称最多 20 个字符');
      return;
    }
    if (/[\u0000-\u001f\u007f]/.test(value)) {
      setError('昵称不能包含特殊控制字符');
      return;
    }
    if (isReservedGuestNickname(value)) {
      setError('这个昵称已被使用，换一个吧');
      return;
    }
    onConfirm(value);
  }

  // 弹簧弹出（fx6 第 4 批 modal-pop）：外观、文案、校验逻辑一字不动，
  // 只把原来瞬间出现的蒙层 + 面板换成 SpringModal（蒙层淡入 + 面板回弹弹出；
  // Esc / 点蒙层关闭与滚动锁改由 SpringModal 统一接管）。
  return (
    <SpringModal
      open={open}
      onClose={onClose}
      labelledBy="guest-entry-title"
      overlayStyle={{
        background: 'rgba(20,28,40,.42)', backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
      }}
      panelStyle={{
        width: '100%', maxWidth: 390, padding: 24, borderRadius: 24,
        background: 'rgba(255,255,255,.96)', border: '1px solid rgba(255,255,255,.86)',
        boxShadow: '0 24px 80px rgba(20,35,55,.18)', color: '#202632',
      }}
    >
        <div style={{ fontSize: 11, letterSpacing: 2, color: '#7b8492', fontWeight: 800 }}>GUEST ACCESS</div>
        <h2 id="guest-entry-title" style={{ margin: '8px 0', fontSize: 23 }}>游客登录</h2>
        <p style={{ margin: '0 0 18px', color: '#737b89', fontSize: 13, lineHeight: 1.7 }}>
          设置一个昵称即可进入网站浏览公开内容，无需邮箱、密码或验证码。
        </p>
        <label htmlFor="guest-nickname" style={{ display: 'block', marginBottom: 7, fontSize: 12, color: '#505967', fontWeight: 700 }}>
          访客昵称
        </label>
        <input
          id="guest-nickname"
          autoFocus
          value={nickname}
          onChange={event => { setNickname(event.target.value.slice(0, 20)); setError(''); }}
          onKeyDown={event => { if (event.key === 'Enter') submit(); }}
          maxLength={20}
          placeholder="给自己取一个昵称"
          autoComplete="nickname"
          style={{
            width: '100%', boxSizing: 'border-box', padding: '13px 14px',
            border: '1px solid #dfe4ec', borderRadius: 13, outline: 'none',
            background: '#f9fafc', color: '#202632', font: 'inherit', fontSize: 14,
          }}
        />
        {error && <p role="alert" style={{ color: '#b3261e', fontSize: 12, margin: '8px 0 0' }}>{error}</p>}
        <p style={{ margin: '10px 0 18px', color: '#929aa6', fontSize: 11, lineHeight: 1.6 }}>
          游客昵称只保存在当前浏览器标签页，不会创建正式账号或计入成员人数。
        </p>
        <div style={{ display: 'flex', gap: 9 }}>
          <button type="button" onClick={onClose} style={{
            flex: 1, padding: 12, borderRadius: 999, border: '1px solid #e1e5ec',
            background: '#fff', color: '#505967', fontSize: 13, fontWeight: 700,
          }}>取消</button>
          <button type="button" onClick={submit} style={{
            flex: 1, padding: 12, borderRadius: 999,
            border: '1px solid rgba(217,119,42,.38)',
            background: 'linear-gradient(135deg,#f9c784,#f09a52)',
            boxShadow: '0 6px 16px rgba(240,154,82,.30), inset 0 1px 0 rgba(255,255,255,.55)',
            color: '#5a3413', fontSize: 13, fontWeight: 800,
          }}>进入网站</button>
        </div>
    </SpringModal>
  );
}
