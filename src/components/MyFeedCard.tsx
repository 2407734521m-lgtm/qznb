import PostMedia from './PostMedia';
import { formatFeedTime, type FeedItem } from '../lib/myFeed';
/* 去 AI 味第 1 批：点赞 / 评论计数改单色线性图标（原 ♥ / 💬，💬 是真彩 emoji）。 */
import SettingIcon from './SettingIcon';
import './MyFeedCard.css';

/** “我的发布”卡片：个人中心预览与内容管理完整列表共用同一张卡。 */
export default function MyFeedCard({ item, imageUrl, imageFallbackUrl, onOpen }: {
  item: FeedItem;
  imageUrl?: string;
  imageFallbackUrl?: string;
  onOpen: (item: FeedItem) => void;
}) {
  return (
    <article className="me-hub-feed-card"
      role="button" tabIndex={0} onClick={() => onOpen(item)}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(item); } }}>
      {item.kind === 'post' && (
        <>
          <div className="me-hub-feed-meta">
            <span className="me-hub-feed-tag is-post">{item.section === 'daily' ? '日常' : '动态'}</span>
            <time>{formatFeedTime(item.created_at)}</time>
          </div>
          <p className="me-hub-feed-text">{item.content}</p>
          {item.image_url && imageUrl && (
            <PostMedia url={imageUrl} fallbackUrl={imageFallbackUrl} style={{ width: '100%', borderRadius: 10, marginTop: 8 }} />
          )}
          <div className="me-hub-feed-foot"><span className="me-hub-feed-count"><SettingIcon name="heart" size={13} /> {item.likes}</span><span className="me-hub-feed-count"><SettingIcon name="comment" size={13} /> {item.comments}</span><span className="me-hub-feed-more">查看 ›</span></div>
        </>
      )}
      {item.kind === 'love' && (
        <>
          <div className="me-hub-feed-meta">
            <span className="me-hub-feed-tag is-love">表白</span>
            <span>{item.is_anonymous ? '匿名投稿' : '署名投稿'}{item.recipient_name ? ` · 写给 ${item.recipient_name}` : ''}</span>
            <time>{formatFeedTime(item.created_at)}</time>
          </div>
          <p className="me-hub-feed-text">{item.content}</p>
          <div className="me-hub-feed-foot"><span>{item.status === 'published' ? '已公开展示' : item.status === 'pending' ? '待展示' : '未公开展示'}</span><span className="me-hub-feed-more">查看 ›</span></div>
        </>
      )}
      {item.kind === 'answer' && (
        <>
          <div className="me-hub-feed-meta">
            <span className="me-hub-feed-tag is-answer">匿名回答</span>
            <span>{item.is_public ? '已公开' : '仅提问者可见'}</span>
            <time>{formatFeedTime(item.created_at)}</time>
          </div>
          <p className="me-hub-feed-question">问：{item.question}</p>
          <p className="me-hub-feed-text">答：{item.answer}</p>
          <div className="me-hub-feed-foot"><span className="me-hub-feed-more">去提问箱 ›</span></div>
        </>
      )}
    </article>
  );
}
