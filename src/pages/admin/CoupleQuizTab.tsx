import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { card, h3, mut } from './shared';

type QuizAnswer = {
  id: string;
  question: string;
  answer: string;
  dwellSeconds: number;
};

type QuizSession = {
  id: string;
  to_name: string;
  from_name: string;
  status: string;
  started_at: string | null;
  finished_at: string | null;
  total_seconds: number | string | null;
  current_index: number;
  answers: QuizAnswer[];
  created_at: string;
  updated_at: string;
};

function fmtTime(v: string | null): string {
  if (!v) return '—';
  return v.slice(0, 16).replace('T', ' ');
}

function fmtDur(sec: number): string {
  const s = Math.round(sec);
  if (s < 60) return `${s} 秒`;
  return `${Math.floor(s / 60)} 分 ${s % 60} 秒`;
}

function likeScore(s: QuizSession): string {
  const q1 = (s.answers ?? []).find(a => a.id === 'q1');
  return q1 ? `${q1.answer} 分` : '—';
}

function statusLabel(s: QuizSession): string {
  if (s.status === 'completed') return '已答完';
  const n = Math.min((s.current_index ?? 0) + 1, 18);
  return `答题中 · 第 ${n} 题`;
}

export default function CoupleQuizTab({ setMsg }: { setMsg: (s: string) => void }) {
  const [list, setList] = useState<QuizSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    const { data, error } = await supabase.rpc('couple_quiz_admin_list', { p_limit: 50 });
    setLoading(false);
    if (error) {
      setLoadError(error.message);
      return;
    }
    setLoadError('');
    const rows = (Array.isArray(data) ? data : []) as unknown as QuizSession[];
    setList(rows);
    setSelectedId(prev => (prev && rows.some(r => r.id === prev) ? prev : (rows[0]?.id ?? null)));
  }

  useEffect(() => { void load(); }, []);

  const selected = list.find(s => s.id === selectedId) ?? null;
  const maxDwell = selected ? Math.max(1, ...(selected.answers ?? []).map(a => Number(a.dwellSeconds) || 0)) : 1;

  return (
    <div style={card}>
      <h3 style={h3}>情侣问答（小陈想问）</h3>
      <p style={{ ...mut, margin: '0 0 10px' }}>
        对方在 love.qianzhi.pw 答的每一道题和每题停留时间都在这里，没答完的也会实时出现。只读查看，不会改动对方的答案。
      </p>
      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="mini ghost" disabled={loading} onClick={() => void load()}>
          {loading ? '刷新中…' : '刷新'}
        </button>
        <span style={mut}>共 {list.length} 条记录</span>
      </div>
      {loadError && <p className="err">读取失败：{loadError}</p>}
      {!loading && !loadError && list.length === 0 && (
        <p style={mut}>还没有人答过。把 love.qianzhi.pw 的链接发给对方后，答题记录会出现在这里。</p>
      )}

      {list.map(s => (
        <div
          key={s.id}
          onClick={() => setSelectedId(s.id)}
          style={{
            padding: '10px 12px', marginBottom: 8, borderRadius: 12, cursor: 'pointer',
            border: '1px solid ' + (s.id === selectedId ? 'var(--admin-accent, #D97831)' : 'var(--admin-border, #e2e8f0)'),
            background: s.id === selectedId ? 'var(--admin-surface-muted, #faf6ef)' : 'transparent',
          }}
        >
          <div style={{ fontSize: 12, display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={mut}>开始 {fmtTime(s.started_at ?? s.created_at)}</span>
            <span style={{ fontSize: 11, fontWeight: 700, color: s.status === 'completed' ? '#3d9d6e' : 'var(--admin-accent, #D97831)' }}>
              {statusLabel(s)}
            </span>
            <span style={mut}>总用时 {fmtDur(Number(s.total_seconds) || 0)}</span>
            <span style={mut}>喜欢值 {likeScore(s)}</span>
            {(s.to_name || s.from_name) && <span style={mut}>{s.from_name || '小陈'} 问 {s.to_name || '对方'}</span>}
          </div>
        </div>
      ))}

      {selected && (
        <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--admin-border, #e2e8f0)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
            {selected.status === 'completed' ? '答题详情（已答完）' : `答题详情（还没答完，已答 ${(selected.answers ?? []).length} 题）`}
          </div>
          <p style={{ ...mut, margin: '0 0 10px' }}>
            开始 {fmtTime(selected.started_at ?? selected.created_at)}
            {selected.finished_at ? ` · 完成 ${fmtTime(selected.finished_at)}` : ''}
            {' · '}总用时 {fmtDur(Number(selected.total_seconds) || 0)} · 喜欢值 {likeScore(selected)}
          </p>
          {(selected.answers ?? []).length === 0 && <p style={mut}>对方刚打开，还没答第一题。</p>}
          {(selected.answers ?? []).map((a, i) => {
            const dwell = Number(a.dwellSeconds) || 0;
            const isMax = dwell === maxDwell && dwell >= 20;
            return (
              <div key={a.id || i} style={{ padding: '10px 0', borderBottom: '1px solid var(--admin-border, #e2e8f0)' }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{i + 1}. {a.question}</div>
                <div style={{ fontSize: 14, margin: '4px 0 7px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {a.answer || '（未答）'}
                </div>
                <div style={{ height: 6, borderRadius: 99, background: 'var(--admin-surface-muted, #f1e9dd)', overflow: 'hidden' }}>
                  <div style={{
                    height: '100%', borderRadius: 99,
                    width: `${Math.max(3, (dwell / maxDwell) * 100)}%`,
                    background: isMax ? 'var(--admin-accent, #D97831)' : '#e8b48a',
                  }} />
                </div>
                <div style={{ ...mut, marginTop: 4 }}>
                  本题停留 <strong style={{ color: isMax ? 'var(--admin-accent, #D97831)' : 'inherit' }}>{fmtDur(dwell)}</strong>
                  {isMax ? '（停留最久，可能想了很久）' : ''}
                </div>
              </div>
            );
          })}
          <button className="mini ghost" style={{ marginTop: 10 }} onClick={() => setMsg('这是只读记录，对方的答案不会被改动。')}>
            只读记录
          </button>
        </div>
      )}
    </div>
  );
}
