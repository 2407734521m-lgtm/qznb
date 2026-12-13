import { ADMIN_EXTERNAL_LINKS } from './AdminWorkspace';

// 圣诞贺卡后台（仅超管）：沿用外部入口，不找重做项目。
// 本页不渲染内容，只做一张入口卡片：标题、说明、新窗口打开 cards.qianzhi.pw/admin，
// 配超管可见标识；样式走自研 CSS 与 Grove 浅色，与其他后台卡片一致，390px 下全宽单卡。
export default function AdminCardsEntry() {
  const url = ADMIN_EXTERNAL_LINKS.cardsAdmin;
  return (
    <div className="opsx-entry-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 17, fontWeight: 850 }}>圣诞贺卡后台</h3>
        <span className="opsx-badge opsx-badge-warn">仅超管可见</span>
      </div>
      <p style={{ color: 'var(--admin-muted, #64748b)', fontSize: 12.5, lineHeight: 1.65, margin: '10px 0 0' }}>
        圣诞贺卡站的独立后台：查看信件、打开记录与点击统计。内容在贺卡站后台里，本页只做入口，不在这里渲染。
      </p>
      <p style={{ color: 'var(--admin-muted, #64748b)', fontSize: 12.5, lineHeight: 1.65, margin: '6px 0 0' }}>
        入口地址：cards.qianzhi.pw/admin（新窗口打开）
      </p>
      <div style={{ marginTop: 14 }}>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="mini"
          style={{ display: 'inline-block', textDecoration: 'none', padding: '9px 18px' }}
        >
          在新窗口打开贺卡后台
        </a>
      </div>
    </div>
  );
}
