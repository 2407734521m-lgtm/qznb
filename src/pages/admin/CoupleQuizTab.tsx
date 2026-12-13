import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useRef, useState } from 'react';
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
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v.slice(0, 16).replace('T', ' ');
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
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

// surveyjs 式逐题作答呈现：进度 = 已答题数 / 18 题；停留分布取平均与最久一题。
function progressOf(s: QuizSession): { answered: number; total: number; pct: number } {
  const answered = (s.answers ?? []).filter(a => (a.answer ?? '').trim().length > 0).length;
  const total = 18;
  return { answered, total, pct: Math.round((answered / total) * 100) };
}

function dwellSummary(s: QuizSession): { avg: number; longestIndex: number; longestSeconds: number } {
  const answers = s.answers ?? [];
  if (!answers.length) return { avg: 0, longestIndex: -1, longestSeconds: 0 };
  const dwells = answers.map(a => Number(a.dwellSeconds) || 0);
  const avg = dwells.reduce((a, b) => a + b, 0) / dwells.length;
  let longestIndex = 0;
  dwells.forEach((d, i) => { if (d > dwells[longestIndex]) longestIndex = i; });
  return { avg, longestIndex, longestSeconds: dwells[longestIndex] };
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
  const interactedRef = useRef(false);

  async function load(silent = false) {
    if (!silent) setLoading(true);
    const { data, error } = await supabase.rpc('couple_quiz_admin_list', { p_limit: 50 });
    if (!silent) setLoading(false);
    if (error) {
      if (!silent) setLoadError(adminErrorMessage(error));
      return;
    }
    setLoadError('');
    const rows = (Array.isArray(data) ? data : []) as unknown as QuizSession[];
    setList(rows);
    setSelectedId(prev => {
      if (prev && rows.some(r => r.id === prev)) return prev;
      if (interactedRef.current) return prev;
      return rows[0]?.id ?? null;
    });
  }

  useEffect(() => {
    void load();
    const timer = setInterval(() => { void load(true); }, 30000);
    return () => clearInterval(timer);
  }, []);

  function toggle(id: string) {
    interactedRef.current = true;
    setSelectedId(prev => (prev === id ? null : id));
  }

  function renderDetail(s: QuizSession) {
    const answers = s.answers ?? [];
    const maxDwell = Math.max(1, ...answers.map(a => Number(a.dwellSeconds) || 0));
    const progress = progressOf(s);
    const dwell = dwellSummary(s);
    return (
      <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--admin-border, #e2e8f0)' }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
          {s.status === 'completed' ? '她填的答案（已答完）' : `她填的答案（还没答完，已答 ${answers.length} 题）`}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <div style={{ flex: 1, height: 6, borderRadius: 99, background: 'var(--admin-surface-muted, #f1e9dd)', overflow: 'hidden' }}>
            <div style={{ height: '100%', borderRadius: 99, width: `${progress.pct}%`, background: 'var(--admin-accent, #D97831)' }} />
          </div>
          <span style={{ ...mut, whiteSpace: 'nowrap' }}>已答 {progress.answered}/{progress.total} 题 · {progress.pct}%</span>
        </div>
        <p style={{ ...mut, margin: '0 0 10px' }}>
          开始 {fmtTime(s.started_at ?? s.created_at)}
          {s.finished_at ? ` · 完成 ${fmtTime(s.finished_at)}` : ''}
          {' · '}总用时 {fmtDur(Number(s.total_seconds) || 0)} · 喜欢值 {likeScore(s)}
          {answers.length > 0 && ` · 平均每题停留 ${fmtDur(dwell.avg)}`}
          {dwell.longestIndex >= 0 && dwell.longestSeconds >= 20 && ` · 停留最久：第 ${dwell.longestIndex + 1} 题（${fmtDur(dwell.longestSeconds)}）`}
        </p>
        {answers.length === 0 && <p style={mut}>对方刚打开，还没答第一题。</p>}
        {answers.map((a, i) => {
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
    );
  }

  return (
    <div style={card}>
      <h3 style={h3}>情侣问答（小陈想问）</h3>
      <p style={{ ...mut, margin: '0 0 10px' }}>
        对方在 love.qianzhi.pw 答的每一道题和每题停留时间都在这里，没答完的也会实时出现。点开任意一条记录，就能在它下面看到她填的答案。只读查看，不会改动对方的答案。
      </p>
      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
        <button className="mini ghost" disabled={loading} onClick={() => void load()}>
          {loading ? '刷新中…' : '刷新'}
        </button>
        <span style={mut}>共 {list.length} 条记录 · 每 30 秒自动刷新</span>
      </div>
      {loadError && <p className="err">读取失败：{loadError}</p>}
      {!loading && !loadError && list.length === 0 && (
        <p style={mut}>还没有人答过。把 love.qianzhi.pw 的链接发给对方后，答题记录会出现在这里。</p>
      )}

      {list.map(s => {
        const expanded = s.id === selectedId;
        const progress = progressOf(s);
        return (
          <div
            key={s.id}
            style={{
              padding: '10px 12px', marginBottom: 8, borderRadius: 12,
              border: '1px solid ' + (expanded ? 'var(--admin-accent, #D97831)' : 'var(--admin-border, #e2e8f0)'),
              background: expanded ? 'var(--admin-surface-muted, #faf6ef)' : 'transparent',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7 }}>
              <div style={{ flex: 1, height: 5, borderRadius: 99, background: 'var(--admin-surface-muted, #f1e9dd)', overflow: 'hidden' }}>
                <div style={{ height: '100%', borderRadius: 99, width: `${progress.pct}%`, background: s.status === 'completed' ? '#3d9d6e' : 'var(--admin-accent, #D97831)' }} />
              </div>
              <span style={{ ...mut, whiteSpace: 'nowrap' }}>{progress.answered}/{progress.total} 题</span>
            </div>
            <div
              onClick={() => toggle(s.id)}
              style={{ cursor: 'pointer', fontSize: 12, display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' }}
            >
              <span style={mut}>开始 {fmtTime(s.started_at ?? s.created_at)}</span>
              <span style={{ fontSize: 11, fontWeight: 700, color: s.status === 'completed' ? '#3d9d6e' : 'var(--admin-accent, #D97831)' }}>
                {statusLabel(s)}
              </span>
              <span style={mut}>总用时 {fmtDur(Number(s.total_seconds) || 0)}</span>
              <span style={mut}>喜欢值 {likeScore(s)}</span>
              {(s.to_name || s.from_name) && <span style={mut}>{s.from_name || '小陈'} 问 {s.to_name || '对方'}</span>}
              <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, color: 'var(--admin-accent, #D97831)', whiteSpace: 'nowrap' }}>
                {expanded ? '收起 ▴' : '点开看答案 ▾'}
              </span>
            </div>
            {expanded && renderDetail(s)}
          </div>
        );
      })}
    </div>
  );
}
