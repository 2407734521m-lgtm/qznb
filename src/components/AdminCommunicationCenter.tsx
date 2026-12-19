import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import AdminBroadcast from './AdminBroadcast';
import AdminNotificationCenter from './AdminNotificationCenter';
import AdminMemberMessageComposer from './AdminMemberMessageComposer';
import OptionSheet from './OptionSheet';

type Member = { id: string; name: string; username: string };
type MessageTemplate = { id: number; name: string; title: string | null; body: string | null };

// Pro 重做：沟通中心是三渠道统一入口（弹窗广播 / 站内通知 / 定向消息），
// 版式借 novuhq/novu 的统一通知中心（约 40.5k stars）：顶部汇总面板 +
// 渠道切换 chips + 各渠道面板；模板库与收件人口径共用逻辑一字不动。
// 共享件：admin-pro-panel + admin-pro-chip + admin-pro-list。
const sheetBtn: React.CSSProperties = {
  padding: '8px 10px', borderRadius: 10, border: '1px solid #d9d9d9',
  background: '#fff', color: 'rgba(0,0,0,0.88)', fontSize: 13.5,
};

export default function AdminCommunicationCenter({
  me,
  isSuper,
  setMsg,
}: {
  me: string;
  isSuper: boolean;
  setMsg: (message: string) => void;
}) {
  const [section, setSection] = useState<'broadcast' | 'notifications' | 'member-messages'>('broadcast');
  const [members, setMembers] = useState<Member[]>([]);
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // wo55-221 只看已选收件人：开关打开后成员列表只显示已勾选的成员，
  // 方便复核 100 人以内的收件名单；开关旁显示已选人数。
  const [onlySelected, setOnlySelected] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  // 与弹窗广播共用同一模板库（broadcast_templates，Novu 式统一模板模型）：
  // 只取标题与正文预填定向消息编写器，收件人与发送渠道仍各走各的现有逻辑。
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  const [templatePick, setTemplatePick] = useState('');

  useEffect(() => {
    if (section !== 'member-messages' || !isSuper || membersLoaded) return;
    let alive = true;
    setLoadingMembers(true);
    void (async () => {
      const { data, error } = await supabase.from('profiles')
        .select('id, display_name, username')
        .eq('joined', true)
        .eq('role', 'member')
        .order('created_at', { ascending: false })
        .limit(1000);
      if (!alive) return;
      if (error) setMsg('成员名单读取失败：' + adminErrorMessage(error));
      else setMembers((data ?? []).map(person => ({
        id: person.id,
        name: person.display_name || person.username || '成员',
        username: person.username || '',
      })));
      setMembersLoaded(true);
      setLoadingMembers(false);
    })();
    return () => { alive = false; };
  }, [section, isSuper, membersLoaded, setMsg]);

  useEffect(() => {
    if (section !== 'member-messages' || templatesLoaded) return;
    let alive = true;
    void (async () => {
      const { data } = await supabase.from('broadcast_templates')
        .select('id, name, title, body')
        .order('created_at', { ascending: false });
      if (!alive) return;
      setTemplates((data ?? []) as MessageTemplate[]);
      setTemplatesLoaded(true);
    })();
    return () => { alive = false; };
  }, [section, templatesLoaded]);

  const shownMembers = useMemo(() => {
    const q = memberQuery.trim().toLocaleLowerCase();
    const selected = new Set(selectedIds);
    return members.filter(person =>
      (!onlySelected || selected.has(person.id))
      && (!q || `${person.name} ${person.username} ${person.id}`.toLocaleLowerCase().includes(q)));
  }, [members, memberQuery, onlySelected, selectedIds]);

  const chosenRecipients = useMemo(() => {
    const selected = new Set(selectedIds);
    return members.filter(person => selected.has(person.id)).map(person => ({
      id: person.id,
      name: person.name,
    }));
  }, [members, selectedIds]);

  function toggleMember(id: string) {
    if (selectedIds.includes(id)) {
      setSelectedIds(previous => previous.filter(value => value !== id));
      return;
    }
    if (selectedIds.length >= 100) {
      setMsg('每次最多选择 100 位成员。');
      return;
    }
    setSelectedIds(previous => [...previous, id]);
  }

  return (
    <section className="admin-communication-center">
      <div className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div>
            <h2 className="admin-pro-panel-title" style={{ fontSize: 16 }}>沟通中心</h2>
            <p className="admin-pro-panel-sub">统一管理成员弹窗、站内通知和定向消息。预约广播到达设定时间后，在成员下一轮页面同步时显示。</p>
          </div>
          <span className="admin-pro-panel-count">成员触达 · 查看统计 · 历史记录</span>
        </div>
        <div role="tablist" aria-label="沟通类型" style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          {([
            ['broadcast', '弹窗广播与预约'],
            ['notifications', '站内通知'],
            ['member-messages', '成员消息'],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={section === id}
              onClick={() => setSection(id)}
              className={['admin-pro-chip', section === id ? 'is-active' : ''].join(' ')}>
              {label}
            </button>
          ))}
        </div>
        <p className="admin-pro-panel-note">
          三个渠道共用同一套模板与收件人口径：弹窗广播支持定时发布，到点自动生效；站内通知与定向消息即时发送，进入成员的通知中心。
        </p>
      </div>

      {section === 'broadcast' && <AdminBroadcast me={me} setMsg={setMsg} />}
      {section === 'notifications' && <AdminNotificationCenter setMsg={setMsg} />}
      {section === 'member-messages' && (
        <div className="admin-pro-panel">
          <div className="admin-pro-panel-head">
            <div>
              <h3 className="admin-pro-panel-title">定向成员消息</h3>
              <p className="admin-pro-panel-sub">通过成员的通知中心发送站内消息，不会冒充手机系统推送；每次最多 100 位收件人。</p>
            </div>
            <span className="admin-pro-panel-count">{selectedIds.length}/100 已选</span>
          </div>
          {!isSuper ? (
            <p className="admin-pro-panel-note">批量定向成员消息仅限超级管理员使用。</p>
          ) : (
            <>
              <div className="admin-pro-actions-row">
                <OptionSheet
                  value={templatePick}
                  options={[{ value: '', label: '不使用模板' }, ...templates.map(t => ({ value: String(t.id), label: t.name }))]}
                  onChange={setTemplatePick}
                  buttonText={templates.find(t => String(t.id) === templatePick)?.name ? `模板：${templates.find(t => String(t.id) === templatePick)?.name}` : '套用广播模板'}
                  title="消息模板"
                  buttonStyle={sheetBtn}
                />
                <span className="admin-pro-panel-note" style={{ margin: 0 }}>
                  与弹窗广播共用同一模板库，只取标题与正文；收件人与发送时间不入模板。
                </span>
              </div>
              <div className="admin-pro-field">
                <label htmlFor="admin-comm-member-query">搜索成员</label>
                <input id="admin-comm-member-query" value={memberQuery}
                  onChange={event => setMemberQuery(event.target.value)}
                  placeholder="搜索成员昵称或用户名" />
              </div>
              <div className="admin-pro-actions-row">
                <button type="button" className="mini ghost" onClick={() => setSelectedIds(previous => {
                  const next = new Set(previous);
                  shownMembers.forEach(person => { if (next.size < 100) next.add(person.id); });
                  return [...next];
                })}>选择当前筛选</button>
                <button type="button" className="mini ghost" onClick={() => setSelectedIds([])}>清空选择</button>
                {/* wo55-221 只看已选收件人开关：打开后列表只显示已勾选成员，方便复核收件名单。 */}
                <button type="button" className="mini ghost" data-wo="wo55-221"
                  aria-pressed={onlySelected}
                  onClick={() => setOnlySelected(value => !value)}>
                  {onlySelected ? '只看已选：开' : '只看已选：关'}（已选 {selectedIds.length} 人）
                </button>
                <button type="button" className="mini" disabled={!selectedIds.length}
                  onClick={() => setComposerOpen(true)}>编写成员消息</button>
              </div>
              <div className="admin-pro-list" style={{ maxHeight: 390, overflowY: 'auto' }}>
                {loadingMembers && <p className="admin-pro-empty">正在加载已加入成员…</p>}
                {!loadingMembers && shownMembers.map(person => (
                  <label key={person.id} className="admin-pro-list-row" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={selectedIds.includes(person.id)} onChange={() => toggleMember(person.id)} />
                    <strong>{person.name}</strong>
                    <span style={{ fontSize: 11, color: 'rgba(0,0,0,0.65)', flexShrink: 0 }}>@{person.username || '—'}</span>
                  </label>
                ))}
                {!loadingMembers && shownMembers.length === 0 && <p className="admin-pro-empty">没有符合条件的成员。</p>}
              </div>
            </>
          )}
          {composerOpen && chosenRecipients.length > 0 && (
            <AdminMemberMessageComposer
              key={templatePick || 'blank'}
              recipients={chosenRecipients}
              onClose={() => setComposerOpen(false)}
              setMsg={setMsg}
              initialTitle={templates.find(t => String(t.id) === templatePick)?.title ?? ''}
              initialBody={templates.find(t => String(t.id) === templatePick)?.body ?? ''}
            />
          )}
        </div>
      )}
    </section>
  );
}
