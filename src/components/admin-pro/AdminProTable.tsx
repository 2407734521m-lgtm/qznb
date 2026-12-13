import { useMemo, useState, type ReactNode } from 'react';

export type AdminProColumn<T> = {
  key: string;
  label: string;
  render?: (row: T) => ReactNode;
  /** 直接取 row[key] 的纯文本列用；有 render 时忽略。 */
  text?: (row: T) => string;
  numeric?: boolean;
};

export type AdminProFilter = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
};

export type AdminProBatchAction<T> = {
  label: string;
  run: (selected: T[]) => void;
};

/**
 * 通用表格（Ant Design Pro ProTable 的轻量版式，不引 antd）：
 * 搜索 + 筛选药丸 + 分页 + 批量操作 + 空态。
 * 窄屏时表格在容器内横向滚动，不撑开整页。
 * 不用原生 select：筛选全部是站内按钮药丸。
 */
export default function AdminProTable<T>({
  columns,
  rows,
  rowKey,
  searchKeys,
  searchPlaceholder = '搜索',
  filters = [],
  batchActions = [],
  pageSize = 10,
  emptyText = '暂无数据',
  ariaLabel = '数据表格',
}: {
  columns: AdminProColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  searchKeys?: (row: T) => string;
  searchPlaceholder?: string;
  filters?: AdminProFilter[];
  batchActions?: AdminProBatchAction<T>[];
  pageSize?: number;
  emptyText?: string;
  ariaLabel?: string;
}) {
  const [search, setSearch] = useState('');
  const [activeFilters, setActiveFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());

  const filtered = useMemo(() => {
    const text = search.trim().toLocaleLowerCase();
    return rows.filter(row => {
      if (text && searchKeys && !searchKeys(row).toLocaleLowerCase().includes(text)) return false;
      for (const filter of filters) {
        const value = activeFilters[filter.key];
        if (value && value !== 'all') {
          const rowValue = (row as Record<string, unknown>)[filter.key];
          if (String(rowValue ?? '') !== value) return false;
        }
      }
      return true;
    });
  }, [rows, search, searchKeys, filters, activeFilters]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);
  const selectedRows = useMemo(
    () => rows.filter(row => selected.has(rowKey(row))),
    [rows, selected, rowKey],
  );
  const allPageSelected = pageRows.length > 0 && pageRows.every(row => selected.has(rowKey(row)));

  const toggleRow = (key: string | number) => {
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const togglePage = () => {
    setSelected(previous => {
      const next = new Set(previous);
      if (allPageSelected) pageRows.forEach(row => next.delete(rowKey(row)));
      else pageRows.forEach(row => next.add(rowKey(row)));
      return next;
    });
  };

  const cellText = (column: AdminProColumn<T>, row: T): ReactNode => {
    if (column.render) return column.render(row);
    if (column.text) return column.text(row);
    return String((row as Record<string, unknown>)[column.key] ?? '');
  };

  return (
    <div className="admin-pro-table">
      <div className="admin-pro-table-toolbar">
        {searchKeys ? (
          <label className="admin-pro-table-search">
            <span aria-hidden="true">搜</span>
            <input
              value={search}
              onChange={event => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
            />
          </label>
        ) : null}
        {filters.map(filter => (
          <div key={filter.key} className="admin-pro-table-filter" role="group" aria-label={filter.label}>
            <span className="admin-pro-table-filter-label">{filter.label}</span>
            {[{ value: 'all', label: '全部' }, ...filter.options].map(option => (
              <button
                key={option.value}
                type="button"
                className={['admin-pro-chip', (activeFilters[filter.key] ?? 'all') === option.value ? 'is-active' : ''].join(' ')}
                aria-pressed={(activeFilters[filter.key] ?? 'all') === option.value}
                onClick={() => {
                  setActiveFilters(previous => ({ ...previous, [filter.key]: option.value }));
                  setPage(1);
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        ))}
        <span className="admin-pro-table-count">共 {filtered.length} 条</span>
      </div>

      {selected.size > 0 && batchActions.length > 0 && (
        <div className="admin-pro-table-batch" role="status">
          <span>已选 {selected.size} 条</span>
          {batchActions.map(action => (
            <button
              key={action.label}
              type="button"
              className="mini"
              onClick={() => {
                action.run(selectedRows);
                setSelected(new Set());
              }}
            >
              {action.label}
            </button>
          ))}
          <button type="button" className="mini ghost" onClick={() => setSelected(new Set())}>
            取消选择
          </button>
        </div>
      )}

      <div className="admin-pro-table-wrap">
        <table className="admin-pro-table-grid" aria-label={ariaLabel}>
          <thead>
            <tr>
              {batchActions.length > 0 && (
                <th className="admin-pro-table-check">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={togglePage}
                    aria-label="全选本页"
                  />
                </th>
              )}
              {columns.map(column => (
                <th key={column.key} className={column.numeric ? 'is-numeric' : undefined}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map(row => {
              const key = rowKey(row);
              return (
                <tr key={key}>
                  {batchActions.length > 0 && (
                    <td className="admin-pro-table-check">
                      <input type="checkbox" checked={selected.has(key)} onChange={() => toggleRow(key)} aria-label="选择本行" />
                    </td>
                  )}
                  {columns.map(column => (
                    <td key={column.key} className={column.numeric ? 'is-numeric' : undefined}>
                      {cellText(column, row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {pageRows.length === 0 && <p className="admin-pro-empty">{emptyText}</p>}
      </div>

      {pageCount > 1 && (
        <div className="admin-pro-table-pager">
          <button type="button" className="mini ghost" disabled={safePage <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>
            上一页
          </button>
          <span>
            第 {safePage} / {pageCount} 页
          </span>
          <button type="button" className="mini ghost" disabled={safePage >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>
            下一页
          </button>
        </div>
      )}
    </div>
  );
}
