import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { fetchAllMembers, fetchMembersByIds } from '../lib/memberDirectory';
import { useAuth } from '../auth';
import BackButton from '../components/BackButton';
import OptionSheet from '../components/OptionSheet';
import { confirmDialog, alertDialog, promptDialog } from '../lib/dialog';
import { FeedSkeleton, useDelayedLoading } from '../components/fx/Skeleton';
import FallingText from '../components/fx3/FallingText';
import AnimatedTestimonials from '../components/fx3/AnimatedTestimonials';
import InfiniteMovingCards from '../components/fx3/InfiniteMovingCards';
import { pickGreetings, toGreetingCard } from '../components/fx3/fx3GreetingsHelpers';

/** 留言祝福墙：给全班或某位同学留祝福 */
export default function Greetings() {
  const me = useAuth().session!.user.id;
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [names, setNames] = useState<Record<string, string>>({});
  const [members, setMembers] = useState<any[]>([]);
  const [text, setText] = useState('');
  const [target, setTarget] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data } = await supabase.from('greetings')
      .select('id, author_id, target_id, content, created_at')
      .is('deleted_at', null).order('created_at', { ascending: false }).limit(60);
    const rows = data ?? [];
    setList(rows);
    const ids = [...new Set(rows.flatMap(r => [r.author_id, r.target_id]).filter((id): id is string => typeof id === 'string' && id.length > 0))];
    if (ids.length) {
      // R1：普通成员直读他人 profiles 行会被 RLS 静默过滤，改走 member_directory RPC。
      const found = await fetchMembersByIds(ids);
      const m: Record<string, string> = {};
      Object.values(found).forEach((p) => { m[p.id] = p.display_name || p.username; });
      setNames(m);
    }
    // R1：成员选择器同上，直读 joined 成员列表只剩自己，改走 member_directory RPC。
    setMembers(await fetchAllMembers(200));
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function send() {
    const c = text.trim();
    if (!c) return setMsg('先写点什么吧');
    if (busy) return;
    setBusy(true);
    const { data, error } = await supabase.from('greetings').insert({
      author_id: me, target_id: target || null, content: c.slice(0, 500),
    }).select('id').single();
    if (error) { setMsg('发送失败：' + error.message); }
    else {
      setText(''); setTarget(''); setMsg('已送出祝福');
      // 通知由数据库触发器在留言成功后创建，避免客户端伪造他人通知。
      load();
    }
    setBusy(false);
  }

  async function del(id: number) {
    if (!(await confirmDialog('删除这条留言？', { danger: true, confirmText: '确认删除' }))) return;
    const { error } = await supabase.from('greetings').delete().eq('id', id);
    if (!error) load(); else setMsg('删除失败：' + error.message);
  }

  async function report(g: any) {
    const reason = await promptDialog('举报这条留言，请输入原因：');
    if (!reason || !reason.trim()) return;
    const { error } = await supabase.from('reports').insert({
      reporter_id: me, target_type: 'greeting', target_id: String(g.id), reason: reason.trim().slice(0, 200),
    });
    alertDialog(error ? '举报失败：' + error.message : '已举报，管理员会处理');
  }

  // fx3 批次3：复用已拉取的寄语列表与名字表，不新增请求。
  const greetingCards = list.map(g => toGreetingCard(g, names));
  const showcaseCards = pickGreetings(greetingCards, 8);
  const stripCards = pickGreetings(greetingCards, 14);

  return (
    <div className="page" style={{ paddingBottom: 16 }}>
      <BackButton fallback="/explore" />
      {/* fx3 批次1：111 FallingText 坠落字作页标题 */}
      <h2 style={{ margin: '4px 0 12px', fontSize: 20 }}><FallingText text="留言祝福墙" /></h2>
      {/* fx3 批次3：153 AnimatedTestimonials 页面上部大卡轮播（离屏暂停） */}
      {!loading && showcaseCards.length > 0 && <AnimatedTestimonials items={showcaseCards} />}
      <div className="card">
        <textarea value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={500}
          placeholder="写下毕业寄语或祝福…" style={{ width: '100%', boxSizing: 'border-box' }} />
        <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <OptionSheet title="选择祝福对象" value={target} onChange={setTarget}
            buttonText={target === '' ? '给全班' : `给 ${members.find(m => m.id === target)?.display_name || members.find(m => m.id === target)?.username || ''}`}
            buttonStyle={{ width: 'auto', padding: '8px 12px', fontSize: 13, borderRadius: 10, border: '1px solid #dfe3ea', background: '#fff', color: '#202124', fontFamily: 'inherit', cursor: 'pointer' }}
            options={[{ value: '', label: '给全班' }, ...members.filter(m => m.id !== me).map(m => ({ value: m.id as string, label: `给 ${m.display_name || m.username}` }))]} />
          <button className="pri" style={{ width: 'auto', padding: '9px 26px' }} disabled={busy}
            onClick={send}>{busy ? '发送中…' : '送出祝福'}</button>
        </div>
        {msg && <p className="priv-note" style={{ margin: '8px 0 0' }}>{msg}</p>}
      </div>
      {/* fx3 批次3：152 InfiniteMovingCards 页面下部寄语卡无限滚动带（离屏/按住暂停） */}
      {!loading && stripCards.length > 0 && <InfiniteMovingCards items={stripCards} />}
      {showSkeleton ? (
        <FeedSkeleton count={2} />
      ) : loading ? null : list.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--mut)', padding: '36px 14px' }}>
          <div style={{ fontSize: 15, marginBottom: 6, color: '#202124' }}>还没有留言</div>
          写下第一条祝福吧
        </div>
      ) : (
        <>
        <h3 style={{ margin: '14px 2px 10px', fontSize: 15 }}>全部寄语</h3>
        <div style={{ columns: 2, columnGap: 10 }}>
          {list.map(g => (
            <div key={g.id} className="card" style={{ breakInside: 'avoid', margin: '0 0 10px', display: 'inline-block', width: '100%', boxSizing: 'border-box' }}>
              <div style={{ fontSize: 13.5, lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>{g.content}</div>
              <div style={{ fontSize: 11, color: 'var(--mut)', marginTop: 8 }}>
                {names[g.author_id] || '同学'} → {g.target_id ? (names[g.target_id] || '同学') : '全班'}
                {' · '}{(g.created_at || '').slice(5, 16).replace('T', ' ')}
              </div>
              <div className="row" style={{ gap: 6, marginTop: 6 }}>
                {g.author_id === me && <button className="mini ghost" onClick={() => del(g.id)}>删除</button>}
                {g.author_id !== me && <button className="mini ghost" onClick={() => report(g)}>举报</button>}
              </div>
            </div>
          ))}
        </div>
        </>
      )}
    </div>
  );
}
