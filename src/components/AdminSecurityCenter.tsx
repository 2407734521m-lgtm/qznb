import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import type { Database } from '../lib/database.types';
import { alog, rowBtn, timeAgo } from '../pages/admin/shared';
import { confirmDialog } from '../lib/dialog';
import OptionSheet from './OptionSheet';
import { useScrollLock } from '../lib/useScrollLock';

type SensitiveWord = Database['public']['Tables']['sensitive_words']['Row'];
type ModerationHit = Database['public']['Tables']['moderation_hits']['Row'];

const HIT_KIND_LABEL: Record<string, string> = { post: '帖子', comment: '评论', love: '表白', song: '歌声' };
const HIT_ACTION_LABEL: Record<string, string> = { hidden: '已隐藏', blocked: '已拒绝', rate_limited: '限流隐藏' };
// wo55-094 角色权限矩阵：✓=有，—=无。口径逐项核对过真实门控，不凭空编造：
// 进后台 main.tsx isAdmin（admin/super_admin 可进）；改角色 set_role 与删成员
// delete_member 服务端只认 super_admin（迁移 001_init.sql、012_admin_delete_member_account.sql）；
// 审核 admin_moderate_content 与广播 ab_ins 允许 admin/super_admin；操作日志 a_sel
// 允许 admin/super_admin；邀请码管理仅超管（InviteTab isSuper 门控，管理员页签可见但不可管理）；
// 站点设置页签仅超管（Admin.tsx TABS_ALL）。
const ROLE_MATRIX: Array<{ cap: string; super_admin: boolean; admin: boolean; member: boolean; guest: boolean; note?: string }> = [
  { cap: '进管理后台', super_admin: true, admin: true, member: false, guest: false },
  { cap: '改成员角色', super_admin: true, admin: false, member: false, guest: false },
  { cap: '审核内容', super_admin: true, admin: true, member: false, guest: false },
  { cap: '发广播', super_admin: true, admin: true, member: false, guest: false },
  { cap: '管邀请码', super_admin: true, admin: false, member: false, guest: false, note: '管理员页签可见、不可管理' },
  { cap: '看操作日志', super_admin: true, admin: true, member: false, guest: false },
  { cap: '改站点设置', super_admin: true, admin: false, member: false, guest: false },
  { cap: '删成员', super_admin: true, admin: false, member: false, guest: false },
];
const ROLE_MATRIX_HEADERS = ['超级管理员', '管理员', '成员', '游客'];
const MATRIX_CELL: React.CSSProperties = { padding: '8px 6px', fontSize: 13, textAlign: 'center', borderTop: '1px solid rgba(43,33,19,.08)', whiteSpace: 'nowrap' };
const LEVEL_OPTIONS = [
  { value: 'hide', label: '隐藏（命中后先藏起来，可放行）' },
  { value: 'block', label: '直接拒绝（发布时报错拦下）' },
];
const toggleBtnStyle: React.CSSProperties = { minHeight: 44, padding: '10px 16px', flexShrink: 0 };

type SecurityData = {
  generated_at?: string;
  login?: {
    active_identifiers_24h?: number;
    attempts_24h?: number;
    currently_rate_limited?: number;
    latest_window_at?: string | null;
    auth_failures_24h?: number;
    email_failures_24h?: number;
    username_failures_24h?: number;
    admin_failures_24h?: number;
    failure_latest_at?: string | null;
  };
  recent_admin_actions?: Array<{
    id: number;
    action: string;
    created_at: string;
    actor_name: string;
    high_risk: boolean;
  }>;
};


type AdminSession = {
  session_id: string;
  created_at: string;
  updated_at: string | null;
  refreshed_at: string | null;
  not_after: string | null;
  device_label: string;
  is_current: boolean;
};

function deviceName() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android 设备';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'Apple 移动设备';
  if (/Windows/i.test(ua)) return 'Windows 设备';
  if (/Macintosh/i.test(ua)) return 'Mac 设备';
  return '当前浏览器设备';
}

function Metric({ label, value, hint, warn = false }: { label: string; value: string | number; hint: string; warn?: boolean }) {
  return <article className="admin-pro-stat-card">
    <div className="admin-pro-stat-top"><span className="admin-pro-stat-label">{label}</span></div>
    <div className="admin-pro-stat-value" style={warn ? { color: '#be123c' } : undefined}>{value}</div>
    <div className="admin-pro-stat-hint">{hint}</div>
  </article>;
}

function AutoModerationPanel({ session, setMsg, setUndoableMsg }: {
  session: Session;
  setMsg: (s: string) => void;
  setUndoableMsg?: (s: string, auditId: number) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [rateEnabled, setRateEnabled] = useState(true);
  const [windowMin, setWindowMin] = useState('10');
  const [rateMax, setRateMax] = useState('5');
  const [savingSettings, setSavingSettings] = useState(false);
  const [words, setWords] = useState<SensitiveWord[]>([]);
  const [hits, setHits] = useState<ModerationHit[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [wordBusyId, setWordBusyId] = useState<number | null>(null);
  const [hitBusyId, setHitBusyId] = useState<number | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  // 添加敏感词小弹窗打开时锁住背后页面滚动（本页是后台页签，不是弹窗本身）。
  useScrollLock(addOpen);
  const [newWord, setNewWord] = useState('');
  const [newLevel, setNewLevel] = useState('hide');
  const [adding, setAdding] = useState(false);
  const [testText, setTestText] = useState('');
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState<{ word: string; level: string }[] | null>(null);
  const [riskList, setRiskList] = useState<any[]>([]);
  // wo55-211 命中记录按来源类型与是否已解决筛选。
  const [hitKindFilter, setHitKindFilter] = useState('all');
  const [hitResolvedFilter, setHitResolvedFilter] = useState('all');

  // wo55-211 各筛选选项在最近 50 条里的条数，切筛选时显示。
  const hitKindCounts = useMemo(() => {
    const counts: Record<string, number> = { all: hits.length };
    (['post', 'comment', 'love', 'song'] as const).forEach(k => {
      counts[k] = hits.filter(h => h.source_kind === k).length;
    });
    return counts;
  }, [hits]);
  const hitResolvedCounts = useMemo(() => ({
    all: hits.length,
    unresolved: hits.filter(h => !h.resolved_at).length,
    resolved: hits.filter(h => h.resolved_at).length,
  }), [hits]);
  const filteredHits = useMemo(() => hits.filter(h =>
    (hitKindFilter === 'all' || h.source_kind === hitKindFilter) &&
    (hitResolvedFilter === 'all' || (hitResolvedFilter === 'resolved' ? !!h.resolved_at : !h.resolved_at)),
  ), [hits, hitKindFilter, hitResolvedFilter]);
  // wo55-329：一键标记用的当前筛选后未处理命中（只处理这份，已解决的不重复处理）。
  const unresolvedFilteredHits = useMemo(() => filteredHits.filter(h => !h.resolved_at), [filteredHits]);
  // wo55-329：批量标记进行中（按钮禁用 + 文案，防止重复点）。
  const [bulkHandling, setBulkHandling] = useState(false);

  // wo55-276：导出当前筛选后（wo55-211 来源/状态筛选后）的命中记录 CSV。
  // 列与命中列表展示一致：来源、处理方式、状态、作者、命中词、时间；
  // 无记录时按钮禁用（见下方 title），不导出空文件。
  function exportHitsCsv() {
    if (!filteredHits.length) return;
    const csvCell = (v: string) => '"' + v.replace(/"/g, '""') + '"';
    const lines = [
      ['来源', '处理方式', '状态', '作者', '命中词', '时间'].map(csvCell).join(','),
      ...filteredHits.map(hit => [
        HIT_KIND_LABEL[hit.source_kind] ?? hit.source_kind,
        HIT_ACTION_LABEL[hit.action] ?? hit.action,
        hit.resolved_at ? '已解决' : '待处理',
        hit.author_id ? (names[hit.author_id] || '班级成员') : '未知作者',
        hit.matched_word ?? '',
        hit.created_at ? new Date(hit.created_at).toLocaleString() : '',
      ].map(csvCell).join(',')),
    ];
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '安全防护命中记录-' + stamp + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setMsg('已导出当前筛选的 ' + filteredHits.length + ' 条命中记录为 CSV。');
  }

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const [settingsRes, wordsRes, hitsRes] = await Promise.all([
      supabase.from('site_settings').select('key, value').like('key', 'moderation%'),
      supabase.from('sensitive_words').select('*').order('id'),
      supabase.from('moderation_hits').select('*').order('created_at', { ascending: false }).limit(50),
    ]);
    const firstError = settingsRes.error || wordsRes.error || hitsRes.error;
    if (firstError) setLoadError(adminErrorMessage(firstError));
    const vals: Record<string, string> = {};
    (settingsRes.data ?? []).forEach(row => { vals[row.key] = row.value; });
    setEnabled(vals.moderation_enabled !== 'false');
    setRateEnabled(vals.moderation_rate_enabled !== 'false');
    setWindowMin(vals.moderation_rate_window_minutes || '10');
    setRateMax(vals.moderation_rate_max || '5');
    setWords(wordsRes.data ?? []);
    const { data: risk } = await supabase.rpc('admin_member_risk_list');
    if (Array.isArray(risk)) setRiskList(risk as any[]);
    setHits(hitsRes.data ?? []);
    const authorIds = new Set<string>();
    (hitsRes.data ?? []).forEach(hit => { if (hit.author_id) authorIds.add(hit.author_id); });
    if (authorIds.size) {
      const { data: dir } = await supabase.rpc('member_directory', { q: '', lim: 200, skip: 0 });
      const mp: Record<string, string> = {};
      ((dir ?? []) as any[]).forEach((x: any) => { mp[x.id] = x.display_name ?? x.username; });
      setNames(mp);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function saveSettings() {
    const windowValue = Number(windowMin);
    const maxValue = Number(rateMax);
    if (!Number.isInteger(windowValue) || windowValue < 1 || windowValue > 1440) {
      setMsg('限流窗口请填写 1–1440 的整数分钟。');
      return;
    }
    if (!Number.isInteger(maxValue) || maxValue < 1 || maxValue > 1000) {
      setMsg('连发上限请填写 1–1000 的整数条数。');
      return;
    }
    setSavingSettings(true);
    const { error } = await supabase.from('site_settings').upsert([
      { key: 'moderation_enabled', value: String(enabled) },
      { key: 'moderation_rate_enabled', value: String(rateEnabled) },
      { key: 'moderation_rate_window_minutes', value: String(windowValue) },
      { key: 'moderation_rate_max', value: String(maxValue) },
    ], { onConflict: 'key' });
    setSavingSettings(false);
    if (error) {
      setMsg('自动防护设置保存失败：' + adminErrorMessage(error));
      return;
    }
    await alog('moderation_settings_changed', { enabled, rateEnabled, windowMinutes: windowValue, max: maxValue });
    setMsg('自动防护设置已保存，数据库触发器立即按新设置执行。');
    await load();
  }

  async function toggleWord(word: SensitiveWord) {
    setWordBusyId(word.id);
    const { error } = await supabase.from('sensitive_words').update({ enabled: !word.enabled }).eq('id', word.id);
    setWordBusyId(null);
    if (error) { setMsg('敏感词更新失败：' + adminErrorMessage(error)); return; }
    await alog('sensitive_word_toggled', { word: word.word, enabled: !word.enabled });
    await load();
  }

  async function changeWordLevel(word: SensitiveWord, level: string) {
    if (level === word.level) return;
    setWordBusyId(word.id);
    const { error } = await supabase.from('sensitive_words').update({ level }).eq('id', word.id);
    setWordBusyId(null);
    if (error) { setMsg('敏感词等级更新失败：' + adminErrorMessage(error)); return; }
    await alog('sensitive_word_level_changed', { word: word.word, level });
    await load();
  }

  async function deleteWord(word: SensitiveWord) {
    if (!(await confirmDialog(`删除敏感词「${word.word}」？删除后包含该词的新内容不再被自动防护处理。`, { danger: true, confirmText: '确认删除' }))) return;
    setWordBusyId(word.id);
    const { error } = await supabase.from('sensitive_words').delete().eq('id', word.id);
    setWordBusyId(null);
    if (error) { setMsg('敏感词删除失败：' + adminErrorMessage(error)); return; }
    await alog('sensitive_word_deleted', { word: word.word });
    setMsg(`敏感词「${word.word}」已删除。`);
    await load();
  }

  async function addWord() {
    const word = newWord.trim();
    if (!word) { setMsg('请先填写敏感词。'); return; }
    if (word.length > 50) { setMsg('敏感词请控制在 50 个字以内。'); return; }
    setAdding(true);
    const { error } = await supabase.from('sensitive_words').insert({ word, level: newLevel, enabled: true, created_by: session.user.id });
    setAdding(false);
    if (error) {
      setMsg(error.code === '23505' ? `敏感词「${word}」已存在。` : '敏感词添加失败：' + adminErrorMessage(error));
      return;
    }
    await alog('sensitive_word_added', { word, level: newLevel });
    setAddOpen(false);
    setNewWord('');
    setNewLevel('hide');
    setMsg(`敏感词「${word}」已添加。`);
    await load();
  }

  async function runWordTest() {
    const text = testText.trim();
    if (!text) { setMsg('先输入一段要测试的话。'); return; }
    setTestBusy(true);
    const { data, error } = await supabase.rpc('moderation_check_text', { p_text: text });
    setTestBusy(false);
    if (error) { setMsg('测试失败：' + adminErrorMessage(error)); return; }
    setTestResult((data ?? []) as { word: string; level: string }[]);
  }

  async function restoreHit(hit: ModerationHit) {
    if (!hit.source_id) return;
    if (!(await confirmDialog('放行恢复这条内容？恢复后其他同学可以重新看到。', { confirmText: '确认放行' }))) return;
    setHitBusyId(hit.id);
    const { data, error } = await supabase.rpc('admin_moderate_content', {
      p_kind: hit.source_kind, p_id: hit.source_id, p_action: 'restore',
    });
    setHitBusyId(null);
    if (error) { setMsg('放行失败：' + adminErrorMessage(error)); return; }
    const auditId = (data as any)?.audit_id;
    if (setUndoableMsg && typeof auditId === 'number') setUndoableMsg('已放行恢复，该条命中记录已标记解决。', auditId);
    else setMsg('已放行恢复，该条命中记录已标记解决。');
    await load();
  }

  async function markHitHandled(hit: ModerationHit) {
    setHitBusyId(hit.id);
    const { error } = await supabase.from('moderation_hits')
      .update({ resolved_at: new Date().toISOString(), resolved_by: session.user.id })
      .eq('id', hit.id);
    setHitBusyId(null);
    if (error) { setMsg('标记失败：' + adminErrorMessage(error)); return; }
    await alog('moderation_hit_handled', { hitId: hit.id, kind: hit.source_kind, action: hit.action });
    await load();
  }

  // wo55-329：一键标记当前筛选后的全部待处理命中为已解决。逐条复用上面
  // markHitHandled 同一 update 写法（moderation_hits set resolved_at /
  // resolved_by）与权限；只改标记，不放行、不恢复内容。操作前用站内
  // confirmDialog 二次确认（文案写清将标记的条数）；完成后汇总成功/失败数，
  // 失败如实报数、不静默；只处理当前筛选后的未处理命中。
  async function markAllHitsHandled() {
    const targets = unresolvedFilteredHits;
    if (!targets.length) { setMsg('当前筛选下没有待处理的命中记录。'); return; }
    if (!(await confirmDialog(
      `将把当前筛选下的 ${targets.length} 条待处理命中记录全部标记为已解决（只改标记，不放行、不恢复内容）。确定继续吗？`,
      { danger: true, confirmText: '全部标记已解决' },
    ))) return;
    setBulkHandling(true);
    let ok = 0;
    let failed = 0;
    for (const hit of targets) {
      const { error } = await supabase.from('moderation_hits')
        .update({ resolved_at: new Date().toISOString(), resolved_by: session.user.id })
        .eq('id', hit.id);
      if (error) failed += 1; else ok += 1;
    }
    setBulkHandling(false);
    await alog('moderation_hits_bulk_handled', { handled: ok, failed, total: targets.length });
    if (failed > 0) setMsg(`已标记 ${ok} 条为已解决，${failed} 条标记失败（请刷新后重试，或逐条处理）。`);
    else setMsg(`已把 ${ok} 条待处理命中记录全部标记为已解决。`);
    await load();
  }

  return <>
    <section className="admin-pro-panel">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h3 className="admin-pro-panel-title">自动防护设置</h3>
        <button className="mini" style={toggleBtnStyle} disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新'}</button>
      </div>
      {loadError && <p style={{ color: '#be123c', fontSize: 12.5 }}>读取失败：{loadError}</p>}
      <div style={{ display: 'grid', gap: 10 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div>
            <strong style={{ fontSize: 13.5 }}>敏感词自动防护</strong>
            <div className="admin-pro-panel-sub" style={{ margin: 0 }}>帖子、评论、表白、歌声发布时在数据库层检查；管理员本人发布不受影响。</div>
          </div>
          <button className={'mini' + (enabled ? '' : ' ghost')} style={toggleBtnStyle} aria-pressed={enabled} onClick={() => setEnabled(value => !value)}>{enabled ? '已开启' : '已关闭'}</button>
        </div>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div>
            <strong style={{ fontSize: 13.5 }}>连发限流</strong>
            <div className="admin-pro-panel-sub" style={{ margin: 0 }}>同一成员短时间内发布过多时，超出的内容先隐藏，等管理员放行。</div>
          </div>
          <button className={'mini' + (rateEnabled ? '' : ' ghost')} style={toggleBtnStyle} aria-pressed={rateEnabled} onClick={() => setRateEnabled(value => !value)}>{rateEnabled ? '已开启' : '已关闭'}</button>
        </div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <label style={{ display: 'grid', gap: 5, flex: '1 1 140px' }}>
            <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>限流窗口（分钟）</span>
            <input value={windowMin} onChange={event => setWindowMin(event.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" maxLength={4} style={{ minHeight: 44 }} />
          </label>
          <label style={{ display: 'grid', gap: 5, flex: '1 1 140px' }}>
            <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>窗口内上限（条）</span>
            <input value={rateMax} onChange={event => setRateMax(event.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" maxLength={4} style={{ minHeight: 44 }} />
          </label>
        </div>
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>窗口内帖子、评论、表白、歌声合计达到上限后，下一条起会被隐藏并记入下方命中记录。</p>
        <div>
          <button className="mini" style={toggleBtnStyle} disabled={savingSettings} onClick={() => void saveSettings()}>{savingSettings ? '保存中…' : '保存设置'}</button>
        </div>
      </div>
    </section>

    <section className="admin-pro-panel">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h3 className="admin-pro-panel-title">敏感词管理</h3>
        <button className="mini" style={toggleBtnStyle} onClick={() => setAddOpen(true)}>添加敏感词</button>
      </div>
      <p className="admin-pro-panel-sub" style={{ marginTop: 0 }}>「隐藏」级命中后内容先藏起来，作者本人能看到并收到原因；「直接拒绝」级命中时发布会被拦下并提示修改。匹配会忽略空格与常见分隔符（如「加 微 信」）。</p>
      {words.length === 0
        ? <p className="admin-pro-panel-sub">暂无敏感词。</p>
        : <div style={{ display: 'grid', gap: 8 }}>
          {words.map(word => <div key={word.id} style={{ borderTop: '1px solid rgba(0,0,0,.08)', paddingTop: 9, opacity: word.enabled ? 1 : 0.55 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{word.word}</strong>
              <span style={{ fontSize: 11.5, color: word.level === 'block' ? '#be123c' : '#d97706', fontWeight: 700 }}>{word.level === 'block' ? '直接拒绝' : '隐藏'}</span>
            </div>
            <div style={rowBtn}>
              <OptionSheet title={`「${word.word}」的处理等级`} value={word.level} options={LEVEL_OPTIONS}
                onChange={level => void changeWordLevel(word, level)} buttonText={word.level === 'block' ? '直接拒绝' : '隐藏'} />
              <button className={'mini' + (word.enabled ? '' : ' ghost')} style={toggleBtnStyle} disabled={wordBusyId === word.id} onClick={() => void toggleWord(word)}>{word.enabled ? '已启用' : '已停用'}</button>
              <button className="mini danger" style={toggleBtnStyle} disabled={wordBusyId === word.id} onClick={() => void deleteWord(word)}>删除</button>
            </div>
          </div>)}
        </div>}
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">敏感词测试</h3>
      <p className="admin-pro-panel-sub" style={{ marginTop: 0 }}>输入一段话，立即按当前词库检测会不会被拦。改词库前先在这里试，确认不会误伤正常聊天再保存。</p>
      <div style={{ display: 'grid', gap: 8 }}>
        <textarea value={testText} onChange={event => { setTestText(event.target.value); setTestResult(null); }} rows={3} maxLength={500} placeholder="例如：把一句话粘贴进来试试" style={{ minHeight: 72 }} />
        <div>
          <button className="mini" style={toggleBtnStyle} disabled={testBusy} onClick={() => void runWordTest()}>{testBusy ? '检测中…' : '开始检测'}</button>
        </div>
        {testResult !== null && (testResult.length === 0
          ? <p className="admin-pro-panel-sub" style={{ margin: 0 }}>未命中任何敏感词，这段话可以正常发布。</p>
          : <div style={{ display: 'grid', gap: 6 }}>
              {testResult.map((hit, index) => (
                <div key={index} className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11.5, color: hit.level === 'block' ? '#be123c' : '#d97706', fontWeight: 700 }}>{hit.level === 'block' ? '直接拒绝' : '隐藏'}</span>
                  <span style={{ fontSize: 13.5 }}>命中「{hit.word}」{hit.level === 'block' ? '，发布时会被拦下' : '，发布后会先藏起来'}</span>
                </div>
              ))}
            </div>)}
      </div>
    </section>

    <section className="admin-pro-panel">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h3 className="admin-pro-panel-title">自动防护命中记录</h3>
        <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>最近 {hits.length} 条</span>
      </div>
      {/* wo55-211 按来源类型与是否已解决筛选最近 50 条命中记录，chips 上显示各选项条数。 */}
      <div data-wo="wo55-211" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        {([['all', '全部来源'], ['post', '帖子'], ['comment', '评论'], ['love', '表白'], ['song', '歌声']] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={hitKindFilter === key}
            onClick={() => setHitKindFilter(key)}
            className={'admin-pro-chip' + (hitKindFilter === key ? ' is-active' : '')}
          >
            {label}（{hitKindCounts[key] ?? 0}）
          </button>
        ))}
      </div>
      <div data-wo="wo55-211" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        {([['all', '全部状态'], ['unresolved', '待处理'], ['resolved', '已解决']] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={hitResolvedFilter === key}
            onClick={() => setHitResolvedFilter(key)}
            className={'admin-pro-chip' + (hitResolvedFilter === key ? ' is-active' : '')}
          >
            {label}（{hitResolvedCounts[key] ?? 0}）
          </button>
        ))}
      </div>
      {/* wo55-276：导出当前筛选后的命中记录 CSV；无记录时禁用并提示。 */}
      <div data-wo="wo55-276" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="mini ghost"
          disabled={!filteredHits.length}
          title={filteredHits.length ? `导出当前筛选的 ${filteredHits.length} 条命中记录为 CSV` : '当前筛选下暂无命中记录可导出'}
          onClick={exportHitsCsv}
        >
          导出命中记录 CSV{filteredHits.length ? `（${filteredHits.length} 条）` : ''}
        </button>
      </div>
      {/* wo55-329：一键标记当前筛选后的全部待处理命中为已解决（只改标记，
          不放行、不恢复内容）；操作前站内二次确认；无待处理时禁用并提示。 */}
      <div data-wo="wo55-329" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="mini"
          disabled={bulkHandling || !unresolvedFilteredHits.length}
          title={unresolvedFilteredHits.length ? `把当前筛选下的 ${unresolvedFilteredHits.length} 条待处理命中全部标记为已解决（只改标记，不放行内容）` : '当前筛选下暂无待处理命中记录'}
          onClick={() => void markAllHitsHandled()}
        >
          {bulkHandling ? '正在标记…' : `全部标记已解决${unresolvedFilteredHits.length ? `（${unresolvedFilteredHits.length} 条待处理）` : ''}`}
        </button>
      </div>
      {hits.length === 0
        ? <p className="admin-pro-panel-sub">暂无命中记录。</p>
        : filteredHits.length === 0
        ? <p className="admin-pro-panel-sub">没有符合筛选条件的命中记录。</p>
        : <div style={{ display: 'grid', gap: 8 }}>
          {filteredHits.map(hit => <div key={hit.id} style={{ borderTop: '1px solid rgba(0,0,0,.08)', paddingTop: 9, opacity: hit.resolved_at ? 0.55 : 1 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 13 }}>{HIT_KIND_LABEL[hit.source_kind] ?? hit.source_kind} · {HIT_ACTION_LABEL[hit.action] ?? hit.action}</strong>
              <span style={{ fontSize: 11.5, color: hit.resolved_at ? '#067647' : '#d97706', fontWeight: 700 }}>{hit.resolved_at ? '已解决' : '待处理'}</span>
            </div>
            <div className="admin-pro-panel-sub" style={{ margin: 0 }}>
              {hit.author_id ? (names[hit.author_id] || '班级成员') : '未知作者'}
              {hit.matched_word ? ` · 命中词「${hit.matched_word}」` : ''}
              {hit.action === 'rate_limited' ? ' · 连发限流' : ''}
              {` · ${timeAgo(hit.created_at)} · ${new Date(hit.created_at).toLocaleString()}`}
            </div>
            {!hit.resolved_at && <div style={rowBtn}>
              {(hit.action === 'hidden' || hit.action === 'rate_limited') && hit.source_id
                ? <button className="mini" style={toggleBtnStyle} disabled={hitBusyId === hit.id} onClick={() => void restoreHit(hit)}>{hitBusyId === hit.id ? '处理中…' : '放行恢复'}</button>
                : <button className="mini ghost" style={toggleBtnStyle} disabled={hitBusyId === hit.id} onClick={() => void markHitHandled(hit)}>{hitBusyId === hit.id ? '处理中…' : '标记已处理'}</button>}
            </div>}
          </div>)}
        </div>}
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">异常成员提醒</h3>
      <p className="admin-pro-panel-sub" style={{ marginTop: 0 }}>出现以下任一情况的成员会列在这里：有未复核的防护命中、被举报 2 次以上、或 24 小时内发动态 10 条以上。只是提醒，不自动处罚，处理请到账号管理里点开成员详情。</p>
      {riskList.length === 0
        ? <p className="admin-pro-panel-sub">暂无异常成员。</p>
        : <div style={{ display: 'grid', gap: 8 }}>
            {riskList.map((row: any) => (
              <div key={row.user_id} className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 13.5 }}><strong>{row.name || row.username}</strong><span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}> @{row.username}</span></span>
                <span style={{ fontSize: 12.5, color: '#d97706' }}>
                  {[
                    row.hits_unresolved > 0 ? `命中待复核 ${row.hits_unresolved}` : '',
                    row.reports_against >= 2 ? `被举报 ${row.reports_against} 次` : '',
                    row.posts_24h >= 10 ? `24 小时发了 ${row.posts_24h} 条` : '',
                  ].filter(Boolean).join(' · ')}
                </span>
              </div>
            ))}
          </div>}
    </section>

    {addOpen && <div role="dialog" aria-modal="true" aria-label="添加敏感词"
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(4,6,12,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, overscrollBehavior: 'contain' }}
      onClick={() => setAddOpen(false)}>
      <div style={{ width: 'min(92vw, 400px)', borderRadius: 18, padding: '20px 18px 16px', background: '#ffffff', border: '1px solid rgba(236,72,153,.12)', boxShadow: '0 12px 34px rgba(0,0,0,.12)' }}
        onClick={event => event.stopPropagation()}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>添加敏感词</div>
        <label style={{ display: 'grid', gap: 5 }}>
          <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>敏感词</span>
          <input value={newWord} onChange={event => setNewWord(event.target.value)} placeholder="例如：加微信" maxLength={50} style={{ minHeight: 44 }} autoFocus />
        </label>
        <div style={{ marginTop: 12 }}>
          <div style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6, marginBottom: 6 }}>处理等级</div>
          <OptionSheet title="选择处理等级" value={newLevel} options={LEVEL_OPTIONS} onChange={setNewLevel}
            buttonText={newLevel === 'block' ? '直接拒绝' : '隐藏'} />
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
          <button className="mini ghost" style={{ flex: 1, minHeight: 44 }} disabled={adding} onClick={() => setAddOpen(false)}>取消</button>
          <button className="mini" style={{ flex: 1, minHeight: 44 }} disabled={adding} onClick={() => void addWord()}>{adding ? '添加中…' : '添加'}</button>
        </div>
      </div>
    </div>}
  </>;
}

export default function AdminSecurityCenter({ session, setMsg, setUndoableMsg }: {
  session: Session;
  setMsg: (s: string) => void;
  setUndoableMsg?: (s: string, auditId: number) => void;
}) {
  const [data, setData] = useState<SecurityData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [signingOutOthers, setSigningOutOthers] = useState(false);
  const [sessions, setSessions] = useState<AdminSession[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data: result, error: rpcError } = await supabase.rpc('admin_security_overview');
    if (rpcError) setError(adminErrorMessage(rpcError));
    else setData(result as SecurityData);
    setLoading(false);
  }, []);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    setSessionsError('');
    const { data: rows, error: rpcError } = await supabase.rpc('admin_list_own_sessions' as any);
    if (rpcError) {
      setSessionsError(adminErrorMessage(rpcError));
    } else {
      setSessions((rows ?? []) as AdminSession[]);
    }
    setSessionsLoading(false);
  }, []);

  useEffect(() => {
    void load();
    void loadSessions();
  }, [load, loadSessions]);

  // 会话过期自动跳转（借 sanketpadhyal/iClora 的会话过期自动跳转思路）：
  // access token 过期且未被自动刷新时整页刷新回到登录态，不在过期会话里继续操作。
  useEffect(() => {
    if (!session.expires_at) return;
    const timer = window.setInterval(() => {
      if (session.expires_at && session.expires_at * 1000 < Date.now()) window.location.reload();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [session.expires_at]);

  const expiresAt = useMemo(() => session.expires_at ? new Date(session.expires_at * 1000) : null, [session.expires_at]);
  const expiryLabel = expiresAt
    ? (expiresAt.getTime() > Date.now() ? '预计 ' : '已于 ') + expiresAt.toLocaleString()
    : '由 Supabase 自动刷新管理';

  async function signOutCurrentDevice() {
    if (!(await confirmDialog('确定退出当前设备的管理员登录？其他设备的会话不会受到影响。', { danger: true, confirmText: '确认退出' }))) return;
    setSigningOut(true);
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
    setSigningOut(false);
    if (signOutError) setMsg('退出当前设备失败：' + adminErrorMessage(signOutError));
    else setMsg('当前设备已退出登录。');
  }

  async function signOutOtherDevices() {
    if (!(await confirmDialog('确定退出此账号在其他设备和浏览器上的所有登录？当前设备会保持登录。', { danger: true, confirmText: '确认退出' }))) return;
    setSigningOutOthers(true);
    const { error: signOutError } = await supabase.auth.signOut({ scope: 'others' });
    setSigningOutOthers(false);
    if (signOutError) setMsg('退出其他设备失败：' + adminErrorMessage(signOutError));
    else {
      setMsg('已请求退出此账号的其他设备；当前设备保持登录。');
      await loadSessions();
    }
  }

  const login = data?.login ?? {};
  const actions = data?.recent_admin_actions ?? [];

  return <div className="admin-security-page" style={{ display: 'grid', gap: 12 }}>
    <div className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>仅超级管理员可读取；登录异常只展示聚合数据，不暴露账号标识。</p>
        <button className="mini ghost" onClick={() => void load()} disabled={loading}>{loading ? '刷新中…' : '刷新数据'}</button>
      </div>
      {error && <p style={{ color: '#be123c', fontSize: 12.5, marginBottom: 0 }}>读取失败：{error}</p>}
      {data?.generated_at && <p className="admin-pro-panel-note">数据更新时间：{new Date(data.generated_at).toLocaleString()}</p>}
    </div>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">登录异常监控</h3>
      <div className="admin-pro-stat-grid">
        <Metric label="24 小时识别对象" value={login.active_identifiers_24h ?? '—'} hint="按匿名哈希聚合，不显示身份" />
        <Metric label="24 小时累计尝试" value={login.attempts_24h ?? '—'} hint="用户名登录限流记录" />
        <Metric label="24 小时登录失败" value={login.auth_failures_24h ?? '—'} hint="网站端匿名聚合计数" warn={(login.auth_failures_24h ?? 0) > 0} />
        <Metric label="邮箱登录失败" value={login.email_failures_24h ?? '—'} hint="仅统计网站登录表单" />
        <Metric label="用户名登录失败" value={login.username_failures_24h ?? '—'} hint="仅统计网站登录表单" />
        <Metric label="管理员登录失败" value={login.admin_failures_24h ?? '—'} hint="管理员密码登录页统计" warn={(login.admin_failures_24h ?? 0) > 0} />
        <Metric label="当前限流对象" value={login.currently_rate_limited ?? '—'} hint="15 分钟窗口内超过 8 次" warn={(login.currently_rate_limited ?? 0) > 0} />
      </div>
      <p className="admin-pro-panel-note">失败计数仅记录登录方式、固定失败类别和分钟时间桶，不保存邮箱、用户名、密码、验证码、IP 或设备标识。它统计网站登录表单捕获的失败，不等于 Supabase 全平台认证日志；客户端未能上报的失败不会计入。</p>
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">风险事件摘要</h3>
      <p className="admin-pro-panel-sub" style={{ marginTop: 0 }}>只记事件摘要，不存密码明文；以下均为 24 小时聚合数据。</p>
      <div style={{ display: 'grid', gap: 8 }}>
        {[
          ['登录失败', (login.auth_failures_24h ?? 0) > 0 ? `${login.auth_failures_24h} 次` : '无', (login.auth_failures_24h ?? 0) > 0],
          ['管理员登录失败', (login.admin_failures_24h ?? 0) > 0 ? `${login.admin_failures_24h} 次` : '无', (login.admin_failures_24h ?? 0) > 0],
          ['多次失败锁定（当前限流对象）', (login.currently_rate_limited ?? 0) > 0 ? `${login.currently_rate_limited} 个对象被限流` : '无', (login.currently_rate_limited ?? 0) > 0],
          ['异地登录', '当前无 IP 归属地数据，无法判定', false],
        ].map(([label, value, warn]) => (
          <div key={String(label)} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', padding: '7px 0', borderTop: '1px solid rgba(0,0,0,.08)' }}>
            <span style={{ fontSize: 13.5 }}>{label}</span>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: warn ? '#be123c' : '#475569', textAlign: 'right' }}>{value}</span>
          </div>
        ))}
      </div>
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>锁定与吊销走服务端：登录限流由数据库函数执行，被锁对象 15 分钟窗口后自动解除；单会话独立吊销暂无服务端接口，见下方会话说明。</p>
    </section>

    <AutoModerationPanel session={session} setMsg={setMsg} setUndoableMsg={setUndoableMsg} />

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">当前管理员会话</h3>
      <div style={{ display: 'grid', gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}><span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>设备</span><strong>{deviceName()}</strong></div>
        <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}><span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>登录时间</span><strong>{session.user.last_sign_in_at ? new Date(session.user.last_sign_in_at).toLocaleString() : '当前会话'}</strong></div>
        <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}><span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>会话有效期</span><strong style={{ textAlign: 'right', fontSize: 12 }}>{expiryLabel}</strong></div>
        <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}><span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>用户 ID</span><code style={{ fontSize: 11 }}>{session.user.id.slice(0, 8)}…</code></div>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        <button className="mini danger" disabled={signingOut} onClick={() => void signOutCurrentDevice()}>
          {signingOut ? '正在退出…' : '退出当前设备'}
        </button>
        <button className="mini" disabled={signingOutOthers} onClick={() => void signOutOtherDevices()}>
          {signingOutOthers ? '正在处理…' : '退出其他设备'}
        </button>
      </div>
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>「退出其他设备」仅作用于当前登录的管理员账号，并保留本设备。它不是撤销其他管理员账号的会话；被撤销会话的 Access Token 仍可能在过期前短暂有效。</p>
    </section>

    <section className="admin-pro-panel">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <h3 className="admin-pro-panel-title">管理员登录设备</h3>
        <button className="mini" disabled={sessionsLoading} onClick={() => void loadSessions()}>
          {sessionsLoading ? '刷新中…' : '刷新设备'}
        </button>
      </div>
      {sessionsError && <p style={{ color: '#be123c', fontSize: 12.5 }}>{sessionsError}</p>}
      {sessionsLoading && sessions.length === 0
        ? <p className="admin-pro-panel-sub">正在读取当前管理员账号的会话…</p>
        : sessions.length === 0
          ? <p className="admin-pro-panel-sub">没有读取到其他有效会话。</p>
          : <div style={{ display: 'grid', gap: 9 }}>
            <p className="admin-pro-panel-sub" style={{ margin: 0 }}>共 {sessions.length} 个会话（当前设备排在最前）。字段：设备、登录时间、最后活跃、会话截止、当前会话标记。</p>
            {[...sessions].sort((a, b) => Number(b.is_current) - Number(a.is_current)).map((item) => {
              const expired = item.not_after ? new Date(item.not_after).getTime() < Date.now() : false;
              return <div key={item.session_id} style={{ borderTop: '1px solid rgba(0,0,0,.08)', paddingTop: 9 }}>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 13 }}>{item.device_label || '未知设备'}</strong>
                <span style={{ display: 'flex', gap: 6 }}>
                  {expired && <span style={{ fontSize: 11, color: '#be123c', fontWeight: 700 }}>已过期</span>}
                  {item.is_current && <span style={{ fontSize: 11, color: '#067647', fontWeight: 700 }}>当前设备</span>}
                </span>
              </div>
              <div className="admin-pro-panel-sub" style={{ margin: 0 }}>登录时间：{new Date(item.created_at).toLocaleString()}</div>
              <div className="admin-pro-panel-sub" style={{ margin: 0 }}>最后活跃：{item.updated_at ? new Date(item.updated_at).toLocaleString() + '（' + timeAgo(item.updated_at) + '）' : '暂无记录'}</div>
              {item.not_after && <div className="admin-pro-panel-sub" style={{ margin: 0 }}>会话截止：{new Date(item.not_after).toLocaleString()}</div>}
            </div>;
            })}
          </div>}
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>
        这里只列出当前管理员账号的会话，不显示其他管理员或普通用户的设备；会话表不含 IP 归属字段，本页不显示 IP。单个历史会话的独立撤销不是 Supabase Auth 当前公开的 signOut 范围；可使用上方“退出其他设备”一次撤销本账号除当前设备外的会话。
      </p>
    </section>

    <section className="admin-pro-panel">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 className="admin-pro-panel-title">管理员操作审计</h3>
        <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>最近 {actions.length} 条</span>
      </div>
      {actions.length === 0 ? <p className="admin-pro-panel-sub">暂无审计记录。</p> : <div style={{ display: 'grid', gap: 8 }}>
        {actions.map(item => <div key={item.id} style={{ borderTop: '1px solid rgba(0,0,0,.08)', paddingTop: 9 }}>
          <div className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <strong style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{item.action}</strong>
            {item.high_risk && <span style={{ color: '#d97706', fontSize: 11, flexShrink: 0 }}>高风险操作</span>}
          </div>
          <div className="admin-pro-panel-sub" style={{ margin: 0 }}>{item.actor_name} · {timeAgo(item.created_at)} · {new Date(item.created_at).toLocaleString()}</div>
        </div>)}
      </div>}
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>审计列表仅展示操作类型、操作者和时间，不返回原始 detail，避免泄露操作对象或个人信息。</p>
    </section>

    {/* wo55-094 角色权限矩阵一览：只读展示，不改任何权限逻辑。 */}
    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">角色权限矩阵</h3>
      <p className="admin-pro-panel-sub" style={{ marginTop: 0 }}>只读一览：各角色在后台关键能力上的有无。口径以页签门控与服务端校验为准：后台入口认 admin/super_admin；改角色与删成员服务端只认 super_admin；审核与发广播、看操作日志允许 admin/super_admin；邀请码管理与站点设置仅超管。</p>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 480 }}>
          <thead>
            <tr>
              <th style={{ ...MATRIX_CELL, textAlign: 'left', borderTop: 'none', color: '#7a6a55', fontSize: 12.5 }}>能力</th>
              {ROLE_MATRIX_HEADERS.map(h => <th key={h} style={{ ...MATRIX_CELL, borderTop: 'none', color: '#7a6a55', fontSize: 12.5 }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {ROLE_MATRIX.map(row => (
              <tr key={row.cap}>
                <td style={{ ...MATRIX_CELL, textAlign: 'left', fontWeight: 600 }}>
                  {row.cap}
                  {row.note && <div style={{ fontSize: 11.5, color: '#7a6a55', fontWeight: 400 }}>{row.note}</div>}
                </td>
                {[row.super_admin, row.admin, row.member, row.guest].map((has, i) => (
                  <td key={i} style={{ ...MATRIX_CELL, color: has ? '#067647' : '#b42336', fontWeight: has ? 700 : 400 }}>
                    {has ? '✓' : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>成员与游客均进不了管理后台；管理员能进后台，但看不到仅超管页签（设置、安全防护、账号管理等）。本表只展示，不改任何权限逻辑。</p>
    </section>
  </div>;
}
