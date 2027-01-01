// 工单 #70：打开网站时提示未填的进行中问卷。
// 卡片结构与 AppAnnouncementDialog 共用一套（bc-overlay / bc-card /
// bc-scroll / bc-foot），只换文案与按钮：去填写进问卷页，以后再说记
// localStorage，本设备上这份问卷不再弹。
import { useEffect, type MouseEvent as ReactMouseEvent } from 'react';
import './AppAnnouncementDialog.css';
import './BroadcastPopup.css';
import { useScrollLock } from '../lib/useScrollLock';
import { kindLabel, type SurveySummary } from '../lib/surveys';

export default function SurveyPromptDialog({
  survey,
  onFill,
  onDismiss,
}: {
  survey: SurveySummary;
  onFill: (id: number) => void;
  onDismiss: (id: number) => void;
}) {
  useScrollLock(true);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onDismiss(survey.id); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [survey.id, onDismiss]);
  function onOverlayClick(e: ReactMouseEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget) onDismiss(survey.id);
  }
  return (
    <div className="bc-overlay" role="presentation" onClick={onOverlayClick}>
      <section className="bc-card bc-card--standard" role="dialog" aria-modal="true" aria-labelledby="qz-survey-prompt-title">
        <div className="bc-scroll">
          <div className="qz-app-notice-kicker"><span /> {kindLabel(survey.kind)}邀请</div>
          <h2 id="qz-survey-prompt-title" className="bc-title">{survey.title}</h2>
          {survey.description && (
            <div className="qz-app-notice-body">{survey.description}</div>
          )}
          <div className="qz-app-notice-body">有一份正在进行的{kindLabel(survey.kind)}，现在去填写吗？</div>
        </div>
        <div className="bc-foot">
          <div className="bc-actions">
            <button
              type="button"
              className="bc-primary"
              onClick={() => onFill(survey.id)}
            >
              去填写
              <span className="bc-btn-chev" aria-hidden="true">›</span>
            </button>
            <button type="button" className="bc-ghost" onClick={() => onDismiss(survey.id)}>
              以后再说
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
