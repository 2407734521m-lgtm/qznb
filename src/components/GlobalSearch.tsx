import { useEffect, useMemo, useRef, useState } from 'react';

// 全站搜索（第二批）：输入框与结果列表换成上游 liquid-glass 的 GlassSearch
// （MIT），cmdk 命令面板退役。数据查询（5 路 RPC/表查，240ms 防抖）、
// 历史记录、跳转逻辑不变。GlassSearch 的 query 在它内部，父组件只拿得到
// onQueryChange；历史词与“带词打开”要写进框里，见下面 seedSearchField。
import { GlassSearch, type GlassSearchItem, type GlassSearchLayer } from '../components/liquid-glass/glass-search';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { isInApp } from '../lib/installedApp';
import { useAuth } from '../auth';
import { useScrollLock } from '../lib/useScrollLock';

type SearchResult = {
  kind: 'member' | 'post' | 'album' | 'notice';
  title: string;
  subtitle: string;
  target: string;
  state?: Record<string, unknown>;
};

function readHistory(historyKey: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(historyKey) || '[]');
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string').slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

export default function GlobalSearch({ open, onClose, initialQuery = '' }: { open: boolean; onClose: () => void; initialQuery?: string }) {
  useScrollLock(open);
  const nav = useNavigate();
  const userId = useAuth().session?.user.id || 'guest';
  const historyKey = `qznb_search_history_v2:${userId}`;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [history, setHistory] = useState<string[]>(() => readHistory(historyKey));
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => { setHistory(readHistory(historyKey)); }, [historyKey]);

  /** 把词写进 GlassSearch 内部的输入框：它不暴露 initialQuery 入口，只能用
      原生 setter + input 事件驱动它内部的受控输入（设置页搜索记录点进来
      时要带词打开，点历史词时也要带词出结果）。写不进去时退回只改父组件
      query（能拉数，但框里还是空的，属降级）。 */
  function seedSearchField(value: string) {
    const input = panelRef.current?.querySelector('input');
    if (!input) { setQuery(value); return; }
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (setter) {
      setter.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      setQuery(value);
    }
    input.focus();
  }

  useEffect(() => {
    if (!open) return;
    // 打开即聚焦（原来 inputRef.focus 的行为）；带词打开时先把词写进框里。
    if (initialQuery) seedSearchField(initialQuery);
    else panelRef.current?.querySelector('input')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, initialQuery]);

  useEffect(() => {
    if (!open) return;
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      setFailed(false);
      setLoading(false);
      return;
    }

    let alive = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      try {
        const pattern = `%${term}%`;
        const [members, posts, albums, notices, noticesByTitle] = await Promise.all([
          supabase.rpc('member_directory', { q: term, lim: 6, skip: 0 }),
          supabase.from('posts').select('id, content, section, created_at')
            .in('section', ['feed', 'daily']).is('deleted_at', null).ilike('content', pattern)
            .order('created_at', { ascending: false }).limit(6),
          supabase.from('albums').select('id, title, category')
            .is('deleted_at', null).ilike('title', pattern)
            .order('created_at', { ascending: false }).limit(4),
          supabase.from('board_messages').select('*')
            .is('deleted_at', null).in('audience', isInApp() ? ['all', 'app'] : ['all']).ilike('content', pattern)
            .or(`publish_at.is.null,publish_at.lte.${new Date().toISOString()}`)
            .order('created_at', { ascending: false }).limit(4),
          supabase.from('board_messages').select('*')
            .is('deleted_at', null).in('audience', isInApp() ? ['all', 'app'] : ['all']).ilike('title', pattern)
            .or(`publish_at.is.null,publish_at.lte.${new Date().toISOString()}`)
            .order('created_at', { ascending: false }).limit(4),
        ]);
        if (!alive) return;

        const next: SearchResult[] = [];
        (members.data ?? []).forEach((member: any) => {
          next.push({
            kind: 'member',
            title: member.display_name || member.username || '未命名成员',
            subtitle: member.signature
              ? `成员 · ${String(member.signature).slice(0, 46)}`
              : member.username ? `成员档案 · @${member.username}` : '成员档案',
            target: `/members/${member.id}`,
          });
        });
        (posts.data ?? []).forEach((post: any) => {
          const section = post.section === 'daily' ? 'daily' : 'feed';
          next.push({
            kind: 'post',
            title: String(post.content || '图片动态').slice(0, 66),
            subtitle: section === 'daily' ? '日常动态' : '班级动态',
            target: section === 'daily' ? '/daily' : '/feed',
            state: { openTab: 'feed', searchQuery: term, focusPostId: Number(post.id) },
          });
        });
        (albums.data ?? []).forEach((album: any) => {
          next.push({
            kind: 'album',
            title: album.title || '未命名相册',
            subtitle: `班级相册 · ${album.category || '未分类'}`,
            target: `/albums/${album.id}`,
          });
        });
        // 草稿由后端 bm_sel 拦住（成员直连也搜不到），这里再滤一层是防管理
        // 员本人在搜索里看到自己的草稿；is_draft 列随迁移上线，迁移前为 undefined。
        const noticeRows = [...new Map([...(notices.data ?? []), ...(noticesByTitle.data ?? [])].map((notice: any) => [notice.id, notice])).values()].filter((notice: any) => !notice.is_draft);
        noticeRows.forEach((notice: any) => {
          next.push({
            kind: 'notice',
            title: notice.title || String(notice.content || '公告留言').slice(0, 66),
            subtitle: '公告板',
            target: `/board?q=${encodeURIComponent(term)}`,
          });
        });
        setResults(next);
        setFailed([members, posts, albums, notices, noticesByTitle].every((item: any) => !!item.error));
      } catch {
        if (alive) {
          setResults([]);
          setFailed(true);
        }
      } finally {
        if (alive) setLoading(false);
      }
    }, 240);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, open]);

  function remember(value: string) {
    const next = [value, ...history.filter(item => item !== value)].slice(0, 6);
    setHistory(next);
    try { localStorage.setItem(historyKey, JSON.stringify(next)); } catch { /* local history is optional */ }
  }

  function openResult(result: SearchResult) {
    const term = query.trim();
    if (term) remember(term);
    onClose();
    nav(result.target, { state: result.state });
  }

  function useHistory(value: string) {
    // 只 setQuery 不够：GlassSearch 的 query 在它内部，历史词要写进框里才出结果。
    seedSearchField(value);
  }

  const term = query.trim();
  // 查到的结果按成员/动态/相册/公告分进 GlassSearch 的四个图层；value 到
  // SearchResult 的映射留给 onAction 用（GlassSearch 只回传它自己的 item）。
  const resultByValue = useRef(new Map<string, SearchResult>());
  const layers = useMemo<GlassSearchLayer[]>(() => {
    const map = new Map<string, SearchResult>();
    const mark = { member: '人', post: '动', album: '册', notice: '告' } as const;
    const defs: Array<{ key: SearchResult['kind']; label: string }> = [
      { key: 'member', label: '成员' },
      { key: 'post', label: '动态' },
      { key: 'album', label: '相册' },
      { key: 'notice', label: '公告' },
    ];
    const built = defs.map(({ key, label }) => {
      const items: GlassSearchItem[] = results
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => item.kind === key)
        .map(({ item, index }) => {
          const value = `${key}:${index}`;
          map.set(value, item);
          return {
            value,
            label: item.title,
            description: item.subtitle,
            // 服务端已按关键词筛过；把当前词也放进 keywords，保证客户端 rank
            // 不把服务端已命中的结果再筛掉（成员按用户名命中、动态关键词
            // 在正文 66 字截断之外时，label 里没有这个词）。
            keywords: term ? [term] : [],
            icon: <span aria-hidden="true">{mark[key]}</span>,
          } satisfies GlassSearchItem;
        });
      return { value: key, label, icon: <span aria-hidden="true">{mark[key]}</span>, items };
    });
    resultByValue.current = map;
    return built;
  }, [results, term]);

  function handleSearchAction(item: GlassSearchItem) {
    const result = resultByValue.current.get(item.value);
    if (result) openResult(result);
  }

  if (!open) return null;

  const showHistory = term.length < 2;

  return (
    <div className="kb3-search-backdrop" role="presentation" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="kb3-search-panel" ref={panelRef} role="dialog" aria-label="全局搜索">
        <div className="kb3-search-head">
          <div>
            <div className="kb3-search-eyebrow">全站搜索</div>
            <h2>搜索全站内容</h2>
          </div>
          <button type="button" className="kb3-search-close" onClick={onClose} aria-label="关闭搜索">×</button>
        </div>
        {showHistory && (history.length ? (
          <div className="kb3-search-group">
            <div style={{ padding: '10px 10px 4px', fontSize: 12, fontWeight: 700, letterSpacing: '0.04em', color: '#8e8e93' }}>最近搜索</div>
            <div className="kb3-search-chips">
              {history.map(item => (
                <button type="button" className="kb3-search-chip" key={item} onClick={() => useHistory(item)}>{item}</button>
              ))}
              <button type="button" className="kb3-search-chip clear" onClick={() => {
                setHistory([]);
                try { localStorage.removeItem(historyKey); } catch {}
              }}>清除记录</button>
            </div>
          </div>
        ) : <p className="kb3-search-hint">输入至少两个字符，开始搜索全站内容。</p>)}
        <GlassSearch
          label="站内搜索"
          placeholder="搜索成员、动态、相册或公告"
          layers={layers}
          onQueryChange={setQuery}
          onAction={(item) => handleSearchAction(item)}
          empty={term.length < 2
            ? '输入至少两个字符，开始搜索全站内容。'
            : loading ? '正在搜索…'
            : failed ? '暂时无法完成搜索，请检查网络后重试。'
            : '没有找到匹配内容，试试其他关键词。'}
          className="w-full"
        />
        <div className="kb3-search-foot">↑↓ 选择 · Enter 打开 · Esc 关闭</div>
      </div>
    </div>
  );
}
