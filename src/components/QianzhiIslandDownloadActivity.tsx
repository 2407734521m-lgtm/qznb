import type { ActivityOptions } from '../lib/island';
import { isInApp } from '../lib/installedApp';
import './QianzhiIslandDownloadActivity.css';

export type DownloadIslandStatus = 'downloading' | 'completed' | 'failed';

export interface DownloadIslandActivityInput {
  count: number;
  progress: number | null;
  status: DownloadIslandStatus;
  label?: string;
  /** Per-file progress for the expanded card when several downloads run at once. */
  items?: readonly { label: string; progress: number | null }[];
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.8v11.4M7.8 11l4.2 4.2 4.2-4.2" />
      <path d="M4.5 15v4c0 .8.6 1.5 1.4 1.5h12.2c.8 0 1.4-.7 1.4-1.5v-4" />
    </svg>
  );
}

function DoneIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path className="qz-download-island-check" d="m8.2 12.4 2.6 2.6 5-5.4" />
    </svg>
  );
}

function FailedIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4 20 19H4L12 4Z" />
      <path d="M12 10v4M12 16.8h.01" />
    </svg>
  );
}


/**
 * App-only expanded trailing ring, after the islandcn upload/media-row
 * preset: a 48pt ring, 4pt stroke, 17pt semibold percentage inside; a
 * check replaces the figure when done. The website keeps the old card.
 */
function DownloadProgressRing({ progress, status }: { progress: number | null; status: DownloadIslandStatus }) {
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const value = status === 'completed' ? 100 : progress;
  return (
    <span className={'qz-download-island-ring' + (status === 'completed' ? ' is-done' : status === 'failed' ? ' is-failed' : '')} aria-hidden="true">
      <svg viewBox="0 0 48 48">
        <circle className="qz-download-island-ring-track" cx="24" cy="24" r={radius} />
        <circle
          className="qz-download-island-ring-bar"
          cx="24" cy="24" r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={value === null ? circumference * 0.72 : circumference * (1 - value / 100)}
        />
      </svg>
      <span className="qz-download-island-ring-figure">
        {status === 'completed' ? '✓' : status === 'failed' ? '!' : value === null ? '…' : `${value}%`}
      </span>
    </span>
  );
}

function DownloadItemRows({ items }: { items: readonly { label: string; progress: number | null }[] }) {
  const shown = items.slice(0, 3);
  const rest = items.length - shown.length;
  return (
    <span className="qz-download-island-items">
      {shown.map((item, index) => {
        const percent = item.progress === null ? null : Math.max(0, Math.min(100, Math.round(item.progress)));
        return (
          <span className="qz-download-island-item" key={index}>
            <span className="qz-download-island-item-label">{item.label}</span>
            <span className="qz-download-island-item-track" aria-hidden="true">
              <span className={percent === null ? 'is-indeterminate' : ''} style={percent === null ? undefined : { width: percent + '%' }} />
            </span>
            <span className="qz-download-island-item-percent">{percent === null ? '…' : percent + '%'}</span>
          </span>
        );
      })}
      {rest > 0 ? <span className="qz-download-island-item-more">还有 {rest} 项</span> : null}
    </span>
  );
}

export function createDownloadIslandActivity(input: DownloadIslandActivityInput): ActivityOptions {
  const progress = input.progress === null ? null : Math.max(0, Math.min(100, Math.round(input.progress)));
  const title = input.status === 'completed'
    ? '下载完成'
    : input.status === 'failed'
      ? '下载失败'
      : input.label || (input.count > 1 ? '正在下载 ' + input.count + ' 项' : '正在下载文件');
  const detail = input.status === 'downloading'
    ? progress === null ? '正在接收数据' : '已下载 ' + progress + '%'
    : input.status === 'completed' ? '文件已保存到设备' : '请检查链接或网络后重试';

  return {
    id: 'qz-download-progress',
    label: title,
    priority: 22,
    task: {
      status: input.status === 'completed' ? 'done' : input.status === 'failed' ? 'error' : 'running',
      detail,
      progress,
    },
    compact: {
      leading: (
        // Keyed on status so the arrival animation replays when the transfer
        // settles: downloading → completed is a visible change, not a silent swap.
        <span key={input.status} className={'qz-download-island-compact' + (input.status === 'completed' ? ' is-completed' : '')}>
          <span className="qz-download-island-icon">{input.status === 'completed' ? <DoneIcon /> : input.status === 'failed' ? <FailedIcon /> : <DownloadIcon />}</span>
          <span>{input.status === 'downloading' ? (input.count > 1 ? '下载 ' + input.count + ' 项' : '下载中') : input.status === 'completed' ? '已完成' : '失败'}</span>
        </span>
      ),
      trailing: <span className="qz-download-island-percent">{progress === null ? (input.status === 'downloading' ? '…' : '') : progress + '%'}</span>,
    },
    minimal: <span className="qz-download-island-minimal"><DownloadIcon /></span>,
    expanded: {
      // App: islandcn media-row — 44pt tile, grey detail line over the
      // white sentence, 48pt progress ring. Web: previous label pill.
      leading: isInApp()
        ? (
          <span className="qz-download-island-tile" aria-hidden="true">
            {input.status === 'completed' ? <DoneIcon /> : input.status === 'failed' ? <FailedIcon /> : <DownloadIcon />}
          </span>
        )
        : <span className="qz-download-island-label">文件下载</span>,
      center: (
        <span className="qz-download-island-copy">
          <strong>{title}</strong>
          <small>{input.count > 1 && input.status === 'downloading' ? input.count + ' 项 · ' + detail : detail}</small>
        </span>
      ),
      ...(isInApp() ? { trailing: <DownloadProgressRing progress={progress} status={input.status} /> } : {}),
      bottom: (
        <>
          <span className="qz-download-island-track" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress ?? undefined}>
            <span className={progress === null ? 'is-indeterminate' : ''} style={progress === null ? undefined : { width: progress + '%' }} />
          </span>
          {input.status === 'downloading' && input.items && input.items.length > 1
            ? <DownloadItemRows items={input.items} />
            : null}
        </>
      ),
    },
  };
}
