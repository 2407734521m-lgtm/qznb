import { useState } from 'react';
import PostList from '../components/PostList';
import PullToRefresh from '../components/PullToRefresh';
import FreeFxTopToast from '../components/fx6/micro/FreeFxMicro';

/** 日常板块：普通日常帖子，与动态共用 posts 表，以 section='daily' 区分；实现见共用组件 PostList。 */
export default function Daily({ searchQuery = '', embedded = false, focusPostId = null }: { searchQuery?: string; embedded?: boolean; focusPostId?: number | null }) {
  // 下拉刷新：与发现页一致，换 key 强制重挂载重拉；内嵌在表白墙帖子 tab 时不包刷新手势。
  const [refreshKey, setRefreshKey] = useState(0);
  // 顶部提示条：刷新完成播一次「日常已刷新」（freefx-micro toast-in 落点）。
  const [toastKey, setToastKey] = useState(0);
  const handleRefresh = async () => {
    setRefreshKey(value => value + 1);
    await new Promise(resolve => setTimeout(resolve, 700));
    setToastKey(value => value + 1);
  };
  // fx4 249 ScrollStack：独立日常页卡片区走滚动叠卡；内嵌在表白墙帖子 tab 时保持原虚拟列表排布。
  const list = <PostList key={`daily-${refreshKey}`} section="daily" searchQuery={searchQuery} embedded={embedded} focusPostId={focusPostId} scrollStack={!embedded} />;
  if (embedded) return list;
  return <div className="kb2 kb2-daily"><PullToRefresh onRefresh={handleRefresh}>{list}</PullToRefresh><FreeFxTopToast toastKey={toastKey} message="日常已刷新" /></div>;
}
