/**
 * 仅超管页签的 403 拒绝页：普通管理员点到时显示，不留空白页。
 * 配「回总览」按钮；权限判定仍在 Admin.tsx 的 switchTab 与后端 RLS，
 * 这里只做展示。
 */
export default function AdminAccessDenied({
  title = '需要超级管理员权限',
  description = '这个功能只有超级管理员能打开。你可以先回总览，继续处理其他待办。',
  onBack,
}: {
  title?: string;
  description?: string;
  onBack: () => void;
}) {
  return (
    <div className="admin-pro-denied" role="alert">
      <strong className="admin-pro-denied-code">403</strong>
      <h2>{title}</h2>
      <p>{description}</p>
      <button type="button" className="admin-pro-denied-back" onClick={onBack}>
        回总览
      </button>
    </div>
  );
}
