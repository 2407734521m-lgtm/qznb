import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { GAMES, type Game } from '../data/games';
import GameBadge from './GameBadge';
import { supabase } from '../lib/supabase';
import './GamePicker.css';
import { useScrollLock } from '../lib/useScrollLock';

export type GameProfile = { game_name: string; game_uid: string | null; rank: string | null; status: string };
export type Origin = { x: number; y: number; w: number; h: number };

// 游戏称号选择器：从点击的按钮位置展开全屏；搜索游戏 → 填 ID（选填）→ 选段位（选填）→ 发布
export default function GamePicker({ initial, origin, onClose, onDone }:
  { initial?: GameProfile | null; origin?: Origin | null; onClose: () => void; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  useScrollLock(open);
  const [q, setQ] = useState('');
  const [game, setGame] = useState<Game | null>(() => {
    if (!initial?.game_name) return null;
    return GAMES.find(g => g.name === initial.game_name) ?? null;
  });
  const [uid, setUid] = useState(initial?.game_uid ?? '');
  const [rank, setRank] = useState(initial?.rank ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // 公开设置（批次 2）：首次发布预置称号开、ID 关；已有记录读库中值。
  const [pubTitle, setPubTitle] = useState(!initial);
  const [pubId, setPubId] = useState(false);
  const [published, setPublished] = useState(false); // 游戏资料已发布、仅公开设置待重试

  useEffect(() => {
    const t = requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)));
    return () => cancelAnimationFrame(t);
  }, []);

  useEffect(() => {
    if (!initial) return;
    let alive = true;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      const me = userData.user?.id;
      if (!me) return;
      const { data } = await supabase.from('profile_privacy')
        .select('show_game_profile, show_game_id').eq('profile_id', me).maybeSingle();
      if (!alive || !data) return;
      setPubTitle(!!(data as any).show_game_profile);
      setPubId(!!(data as any).show_game_id);
    })();
    return () => { alive = false; };
  }, [initial]);

  function toggleTitle(next: boolean) {
    setPubTitle(next);
    if (!next) setPubId(false); // 关称号同时关 ID，重新开称号不自动恢复 ID
  }
  function close() { setOpen(false); setTimeout(onClose, 360); }

  const list = useMemo(() => {
    const s = q.trim();
    if (!s) return GAMES;
    return GAMES.filter(g => g.name.includes(s));
  }, [q]);

  async function savePrivacy(): Promise<boolean> {
    const { data: userData } = await supabase.auth.getUser();
    const me = userData.user?.id;
    if (!me) return false;
    const { error } = await supabase.from('profile_privacy').update({
      show_game_profile: pubTitle,
      show_game_id: pubTitle && pubId,
    }).eq('profile_id', me);
    return !error;
  }

  async function submit() {
    if (!game) return setErr('请先选择一个游戏');
    setBusy(true); setErr('');
    if (!published) {
      const { error } = await supabase.rpc('submit_game_profile', {
        gname: game.name, guid: uid.trim(), rnk: rank,
      });
      if (error) { setBusy(false); return setErr('发布失败：' + error.message); }
      setPublished(true);
    }
    const privOk = await savePrivacy();
    setBusy(false);
    if (!privOk) {
      const msg = '游戏称号已发布，但公开设置没保存成功，请到隐私设置里调整';
      setErr(msg); toast.error(msg);
      return;
    }
    toast.success(pubTitle ? '游戏称号已发布，其他成员可以看到' : '游戏称号已保存，目前仅自己可见');
    onDone();
  }

  const submitLabel = published ? '重试保存公开设置'
    : initial?.status === 'rejected' ? '重新发布' : initial ? '保存修改' : '发布游戏称号';

  const startStyle: React.CSSProperties = origin
    ? { left: origin.x, top: origin.y, width: origin.w, height: origin.h, borderRadius: 14, opacity: 0.5 }
    : { left: '50%', top: '50%', width: 0, height: 0, borderRadius: 24, opacity: 0 };
  const endStyle: React.CSSProperties = {
    left: 10, top: 10, width: 'calc(100vw - 20px)', height: 'calc(100dvh - 20px)', borderRadius: 20, opacity: 1,
  };

  return (
    <>
      <div className={'gmask' + (open ? ' on' : '')} onClick={close} />
      <div className="gexpand" style={open ? endStyle : startStyle}>
        <div className="gexpand-in">
          <div className={'gpick-head' + (open ? ' ganim' : '')}>
            <div>
              <b>设置游戏称号</b>
              <p className="gpick-sub">选择你正在玩的游戏，可选填段位，发布后会在你的主页展示</p>
            </div>
            <button type="button" className="mini ghost" onClick={close}>✕ 关闭</button>
          </div>
          {!game ? (<>
            <input className={open ? 'ganim' : ''} value={q} onChange={e => setQ(e.target.value)}
              placeholder="搜索游戏，如：王者荣耀" />
            <div className="glist">
              {list.map((g, i) => (
                <button key={g.name} type="button"
                  className={'grow' + (open ? ' ganim' : '')}
                  style={open ? { animationDelay: `${Math.min(i * 28, 280)}ms` } : undefined}
                  onClick={() => { setGame(g); setRank(''); setPublished(false); }}>
                  <span className="gi" aria-hidden="true">{g.icon}</span>
                  <span className="gn">{g.name}</span>
                  <span className="mut">{g.ranks.length ? g.ranks.length + ' 个段位' : '无段位'}</span>
                </button>
              ))}
              {list.length === 0 && <p className="mut" style={{ textAlign: 'center' }}>没找到这个游戏，换个关键词试试</p>}
            </div>
          </>) : (<>
            <button type="button" className={'grow sel' + (open ? ' ganim' : '')} onClick={() => setGame(null)}>
              <span className="gi" aria-hidden="true">{game.icon}</span>
              <span className="gn">{game.name}</span>
              <span className="mut">换一个 ›</span>
            </button>
            <div className={open ? 'ganim' : ''} style={open ? { animationDelay: '60ms' } : undefined}>
              <label>游戏 ID（选填）</label>
              <input value={uid} onChange={e => { setUid(e.target.value); setPublished(false); }} placeholder="如：游戏内的名字 / UID" maxLength={60} />
            </div>
            <div className={open ? 'ganim' : ''} style={open ? { animationDelay: '120ms' } : undefined}>
              <label>段位（选填）</label>
              {game.ranks.length ? (
                <div className="rankgrid">
                  {game.ranks.map((r, i) => (
                    <button key={r} type="button"
                      className={'rankchip' + (open ? ' ganim' : '') + (rank === r ? ' on' : '')}
                      style={open ? { animationDelay: `${120 + Math.min(i * 24, 240)}ms` } : undefined}
                      onClick={() => { setRank(rank === r ? '' : r); setPublished(false); }}>{r}</button>
                  ))}
                </div>
              ) : <p className="mut" style={{ fontSize: 13 }}>该游戏暂无段位选项，可直接发布游戏称号</p>}
            </div>
            <div className={'gpick-preview' + (open ? ' ganim' : '')} style={open ? { animationDelay: '160ms' } : undefined}>
              <span className="gpick-preview-label">游戏称号预览</span>
              <GameBadge gameName={game.name} rank={rank || null} effect="full" />
            </div>
            <div className={open ? 'ganim' : ''} style={open ? { animationDelay: '200ms' } : undefined}>
              <label>公开设置</label>
              <button type="button" className={'gpick-switch-row' + (pubTitle ? ' on' : '')}
                onClick={() => toggleTitle(!pubTitle)} aria-pressed={pubTitle}>
                <span className="gpick-switch-text">
                  <b>公开游戏称号</b>
                  <small>开启后，其他班级成员可以看到你的游戏名称和段位</small>
                </span>
                <span className="gpick-sw"><span className="gpick-knob" /></span>
              </button>
              <button type="button" className={'gpick-switch-row' + (pubTitle && pubId ? ' on' : '') + (!pubTitle ? ' is-disabled' : '')}
                onClick={() => { if (pubTitle) setPubId(!pubId); }} aria-pressed={pubTitle && pubId} disabled={!pubTitle}>
                <span className="gpick-switch-text">
                  <b>公开游戏 ID</b>
                  <small>{pubTitle ? '开启后，其他班级成员可以看到你的游戏 ID' : '先开启公开游戏称号'}</small>
                </span>
                <span className="gpick-sw"><span className="gpick-knob" /></span>
              </button>
            </div>
            <p className={'mut' + (open ? ' ganim' : '')} style={{ fontSize: 12.5, animationDelay: open ? '240ms' : undefined }}>
              每位成员目前只能设置一款游戏，更换游戏会覆盖当前游戏资料。发布后会按照你的公开设置立即展示，管理员会进行事后巡查；游戏资料由本人填写。</p>
            {err && <p className="err">{err}</p>}
            <button className="pri" disabled={busy} onClick={submit}>{busy ? '保存中…' : submitLabel}</button>
          </>)}
        </div>
      </div>
    </>
  );
}
