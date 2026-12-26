// 2026-12-26：私信仅 App 提供——网站版私信入口统一落到这个提示页，
// 不加载会话、不建会话、不进聊天页。下载地址复用 appDownloads 的
// FALLBACK_APK_URLS.main，不另编新网址；App 内不渲染此页。
import { FALLBACK_APK_URLS } from '../lib/appDownloads';

/** 站内弹窗复用的同一句文案（Member 发私信、会话跳转等处的 alertDialog）。 */
export const DM_APP_ONLY_MESSAGE = '私信仅在 App 内提供，请在 App 内查看与发送私信。';

export default function DmAppOnlyNotice() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 py-12 text-center" role="status">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#eaf3fe] text-[#3390ec]" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 11.4a7.4 7.4 0 0 1-7.4 7.4H5l1.4-3.1A7.4 7.4 0 1 1 20 11.4Z" />
          <path d="M8.8 11.5h.1M12 11.5h.1M15.2 11.5h.1" strokeWidth="2.3" />
        </svg>
      </span>
      <strong className="mt-4 block text-[15px] font-semibold text-gray-800">私信仅在 App 内提供</strong>
      <span className="mt-2 block max-w-sm text-xs leading-relaxed text-gray-500">
        网站版不提供私信功能。在 App 内可以查看与发送私信；好友、好友请求、黑名单与消息通知仍可以在网站上使用。
      </span>
      <a
        href={FALLBACK_APK_URLS.main}
        className="mt-5 rounded-full bg-telegramChange px-5 py-2 text-sm font-semibold text-white"
      >
        下载 App
      </a>
      <span className="mt-3 block text-[11px] text-gray-400">也可以在「我的 → 设置 → App 下载与更新」里下载</span>
    </div>
  );
}
