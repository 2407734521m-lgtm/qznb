import type { ReactNode } from 'react';

/**
 * 页头（Ant Design Pro ProLayout 的内容区页头版式）：
 * 面包屑 + 标题 + 说明 + 操作区。
 * 沿用壳子原有的 admin-page-heading 类名，现有样式继续生效，
 * 只在上方加一行面包屑（管理后台 / 分组 / 当前页）。
 */
export default function AdminPageHeader({
  breadcrumb,
  eyebrow,
  title,
  description,
  actions,
  extra,
  headingClassName = 'admin-page-heading',
}: {
  breadcrumb: string[];
  eyebrow?: ReactNode;
  title: string;
  description?: string;
  actions?: ReactNode;
  extra?: ReactNode;
  headingClassName?: string;
}) {
  return (
    <div className={headingClassName}>
      <nav className="admin-pro-breadcrumb" aria-label="面包屑">
        {breadcrumb.map((crumb, index) => (
          <span key={`${index}-${crumb}`} className="admin-pro-breadcrumb-item">
            {index > 0 && <span className="admin-pro-breadcrumb-sep" aria-hidden="true">/</span>}
            {index === breadcrumb.length - 1 ? <strong aria-current="page">{crumb}</strong> : <span>{crumb}</span>}
          </span>
        ))}
      </nav>
      <div className="admin-page-heading-copy">
        {eyebrow ? <p className="admin-page-greeting">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {extra}
      {actions ? (
        <div className="admin-page-actions" aria-label="当前页快捷操作">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
