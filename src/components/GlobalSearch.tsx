import { useEffect, useRef, useState } from 'react';
import { Command } from 'cmdk';

// 全站搜索（第 3 批功能件）：pacocoursey/cmdk（MIT，GitHub 项目）承担
// 命令面板的键盘导航（↑/↓/回车）、分组与选中态；数据查询/历史/跳转逻辑不变。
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [history, setHistory] = useState<string[]>(() => readHistory(historyKey));
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => { setHistory(readHistory(historyKey)); }, [historyKey]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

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
    setQuery(value);
    inputRef.current?.focus();
  }

  if (!open) return null;

  const groups: Array<{ key: SearchResult['kind']; label: string }> = [
    { key: 'member', label: '成员' },
    { key: 'post', label: '动态' },
    { key: 'album', label: '相册' },
    { key: 'notice', label: '公告' },
  ];
  const showHistory = query.trim().length < 2;

  return (
    <div className="kb3-search-backdrop" role="presentation" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <Command
        className="kb3-search-panel"
        label="全局搜索"
        shouldFilter={false}
        loop
      >
        <div className="kb3-search-head">
          <div>
            <div className="kb3-search-eyebrow">全站搜索</div>
            <h2>搜索全站内容</h2>
          </div>
          <button type="button" className="kb3-search-close" onClick={onClose} aria-label="关闭搜索">×</button>
        </div>
        <label className="kb3-search-input-wrap">
          <span aria-hidden="true">⌕</span>
          <Command.Input
            ref={inputRef}
            value={query}
            onValueChange={setQuery}
            placeholder="搜索成员、动态、相册或公告"
            autoComplete="off"
            maxLength={80}
          />
          {query && <button type="button" className="kb3-search-clear" onClick={() => setQuery('')} aria-label="清空搜索">清空</button>}
        </label>

        <Command.List className="kb3-search-list" aria-live="polite">
          {showHistory ? (
            history.length ? (
              <Command.Group className="kb3-search-group" heading="最近搜索">
                <div className="kb3-search-chips">
                  {history.map(item => (
                    <button type="button" className="kb3-search-chip" key={item} onClick={() => useHistory(item)}>{item}</button>
                  ))}
                  <button type="button" className="kb3-search-chip clear" onClick={() => {
                    setHistory([]);
                    try { localStorage.removeItem(historyKey); } catch {}
                  }}>清除记录</button>
                </div>
              </Command.Group>
            ) : <p className="kb3-search-hint">输入至少两个字符，开始搜索全站内容。</p>
          ) : (
            <>
              {loading && <Command.Loading><p className="kb3-search-hint">正在搜索…</p></Command.Loading>}
              {!loading && failed && <p className="kb3-search-hint">暂时无法完成搜索，请检查网络后重试。</p>}
              {!loading && !failed && results.length === 0 && (
                <Command.Empty><p className="kb3-search-hint">没有找到匹配内容，试试其他关键词。</p></Command.Empty>
              )}
              {!loading && groups.map(group => {
                const items = results.filter(item => item.kind === group.key);
                if (!items.length) return null;
                return (
                  <Command.Group className="kb3-search-group" heading={group.label} key={group.key}>
                    {items.map((item, index) => (
                      <Command.Item
                        className="kb3-search-item"
                        key={group.key + item.target + index}
                        value={`${group.key}-${index}-${item.title}`}
                        onSelect={() => openResult(item)}
                      >
                        <span className="kb3-search-mark" aria-hidden="true">
                          {group.key === 'member' ? '人' : group.key === 'post' ? '动' : group.key === 'album' ? '册' : '告'}
                        </span>
                        <span className="kb3-search-copy">
                          <strong>{item.title}</strong>
                          <small>{item.subtitle}</small>
                        </span>
                        <span className="kb3-search-arrow" aria-hidden="true">›</span>
                      </Command.Item>
                    ))}
                  </Command.Group>
                );
              })}
            </>
          )}
        </Command.List>
        <div className="kb3-search-foot">↑↓ 选择 · Enter 打开 · Esc 关闭</div>
      </Command>
    </div>
  );
}
