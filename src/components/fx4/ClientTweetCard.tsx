import './fx4-tweet.css';
import type { ReactNode } from 'react';
import BlurFade from '../fx3/BlurFade';
import { blurFadeDelay } from '../fx3/fx3Helpers';
import { avatarToneIndex, clientTweetMetaLine } from './fx4TweetHelpers';

/**
 * ClientTweetCard 寄语卡推文风（fx4 344）：全部寄语双列卡升级为推文风卡片——
 * 首字头像（冷色五色调按名字恒定分配）+ 署名行（作者名 / → 对象 · 日期）+ 正文 + 操作行。
 * 纯呈现组件：署名/日期/首字由 fx3 toGreetingCard 映射传入，
 * 删除/举报按钮经 children 原样注入（处理逻辑留在 Greetings 页）；
 * 入场复用 fx3 BlurFade + blurFadeDelay（首屏批次 stagger，进视口一次播完）。
 * 外层 BlurFade 承担双列瀑布的 break-inside 与卡间距，与原卡片内联布局等价。
 */
export default function ClientTweetCard({ content, authorName, targetName, dateLabel, initial, index, children }: {
  content: string;
  authorName: string;
  targetName: string;
  dateLabel: string;
  initial: string;
  index: number;
  children?: ReactNode;
}) {
  const meta = clientTweetMetaLine(`→ ${targetName}`, dateLabel);
  return (
    <BlurFade
      delay={blurFadeDelay(index)}
      y={10}
      blur={5}
      duration={0.45}
      style={{
        breakInside: 'avoid',
        display: 'inline-block',
        width: '100%',
        marginBottom: 10,
        boxSizing: 'border-box',
      }}
    >
      <article className="card fx4-client-tweet">
        <div className="fx4-client-tweet__head">
          <span
            className={`fx4-client-tweet__avatar fx4-tone-${avatarToneIndex(authorName)}`}
            aria-hidden="true"
          >
            {initial}
          </span>
          <div className="fx4-client-tweet__id">
            <div className="fx4-client-tweet__name" title={authorName}>{authorName}</div>
            {meta && <div className="fx4-client-tweet__meta">{meta}</div>}
          </div>
        </div>
        <div className="fx4-client-tweet__body">{content}</div>
        {children && <div className="fx4-client-tweet__actions">{children}</div>}
      </article>
    </BlurFade>
  );
}
