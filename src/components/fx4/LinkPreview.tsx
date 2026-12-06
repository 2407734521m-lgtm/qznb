import './fx4-shred.css';
import { Link } from 'react-router-dom';
import type { LinkPreviewIcon } from './fx4ShredHelpers';
import { extractInternalRoutes, routePreview } from './fx4ShredHelpers';

/**
 * LinkPreview 站内链接预览（fx4 356）：动态正文含站内路由（如 #/albums/1、
 * #/members/xxx、#/events）时，在正文下方渲染静态预览卡（标题 + 一句说明 + 图标，
 * 点击跳站内路由）。只对白名单内的站内路由生成，绝不抓取任意外链（防 SSRF）；
 * 文案由路由映射表静态生成，成员名取父级已加载的 profiles 映射（真名优先，
 * 无映射用通用文案），不新增任何请求。正文原文渲染与既有点击行为原样保留，
 * 本组件只在正文下方追加预览卡。
 */

function PreviewIcon({ icon }: { icon: LinkPreviewIcon }) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  } as const;
  switch (icon) {
    case 'album':
      return (
        <svg {...common}><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="m5 19 5.2-5.2 3 3L17 13l2 2" /></svg>
      );
    case 'member':
      return (
        <svg {...common}><circle cx="12" cy="8.2" r="3.6" /><path d="M5 20c1.2-3.2 3.8-4.8 7-4.8s5.8 1.6 7 4.8" /></svg>
      );
    case 'calendar':
      return (
        <svg {...common}><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
      );
    case 'greeting':
      return (
        <svg {...common}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z" /></svg>
      );
    case 'home':
      return (
        <svg {...common}><path d="m4 11 8-7 8 7" /><path d="M6 9.5V20h12V9.5" /></svg>
      );
    case 'feed':
      return (
        <svg {...common}><path d="M5 5.5h14M5 12h14M5 18.5h9" /></svg>
      );
    default:
      return (
        <svg {...common}><path d="M10.5 13.5a4 4 0 0 0 5.7 0l3-3a4 4 0 1 0-5.7-5.7l-1.5 1.5" /><path d="M13.5 10.5a4 4 0 0 0-5.7 0l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5" /></svg>
      );
  }
}

export default function LinkPreview({ content, memberNames }: {
  /** 动态正文原文 */
  content: string;
  /** 父级已加载的成员名映射（id → 显示名），无则预览用通用文案 */
  memberNames?: Record<string, string>;
}) {
  const previews = extractInternalRoutes(content).map(hit => routePreview(hit, { memberNames }));
  if (!previews.length) return null;
  return (
    <div className="fx4-linkpreview">
      {previews.map(preview => (
        <Link
          key={preview.to}
          className="fx4-linkpreview__card"
          to={preview.to}
          aria-label={`${preview.title}：${preview.description}`}
        >
          <span className="fx4-linkpreview__icon"><PreviewIcon icon={preview.icon} /></span>
          <span className="fx4-linkpreview__text">
            <span className="fx4-linkpreview__title">{preview.title}</span>
            <span className="fx4-linkpreview__desc">{preview.description}</span>
          </span>
          <span className="fx4-linkpreview__arrow" aria-hidden="true">→</span>
        </Link>
      ))}
    </div>
  );
}
