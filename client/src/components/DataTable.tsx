import { Fragment, type Key, type ReactNode } from 'react';
import { cx } from '../lib/format';

export interface DataTableColumn<T> {
  /** Stable identifier used as the React key for this column. */
  key: string;
  header?: ReactNode;
  cell: (row: T, index: number) => ReactNode;
  /** Bold title line on the generated phone card. */
  primary?: boolean;
  /** Shown on the right of the title on the generated phone card. */
  highlight?: boolean;
  /** Skip this column when auto-generating a phone card. */
  hideOnMobile?: boolean;
  /** Hide this column in the desktop table below the given breakpoint. */
  showFrom?: 'md' | 'lg' | 'xl';
  align?: 'left' | 'right' | 'center';
  /** Hide the header text visually (for example an actions column). */
  srOnlyHeader?: boolean;
  /** Keep this column pinned to the right edge when the desktop table scrolls horizontally. */
  sticky?: boolean;
  className?: string;
  headerClassName?: string;
  /** Override the label shown on generated phone cards. */
  mobileLabel?: ReactNode;
}

export interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T, index: number) => Key;
  /** Custom phone card body. The component supplies the outer padding. */
  renderCard?: (row: T, index: number) => ReactNode;
  /** Rendered instead of the table when there are no rows. */
  empty?: ReactNode;
  className?: string;
  tableClassName?: string;
  rowClassName?: (row: T, index: number) => string | undefined;
  onRowClick?: (row: T, index: number) => void;
  /** Content for the desktop table footer (a `<tr>` with `<td>` cells). */
  footer?: ReactNode;
  /** Totals row shown under the phone cards. */
  mobileSummary?: ReactNode;
  /** Whether an expandable row is open. */
  isExpanded?: (row: T, index: number) => boolean;
  /** Content revealed under an expanded row on both desktop and phone. */
  renderExpanded?: (row: T, index: number) => ReactNode;
}

const showFromClass: Record<NonNullable<DataTableColumn<unknown>['showFrom']>, string> = {
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
  xl: 'hidden xl:table-cell',
};

const alignClass: Record<NonNullable<DataTableColumn<unknown>['align']>, string> = {
  left: 'text-left',
  right: 'text-right',
  center: 'text-center',
};

/**
 * Renders one column definition as a table on desktop and as cards on phones.
 * Write the columns once; the phone layout is generated automatically unless a
 * custom `renderCard` is supplied.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  renderCard,
  empty,
  className,
  tableClassName,
  rowClassName,
  onRowClick,
  footer,
  mobileSummary,
  isExpanded,
  renderExpanded,
}: DataTableProps<T>) {
  if (rows.length === 0 && empty) {
    return <>{empty}</>;
  }

  return (
    <>
      <div className={cx('divide-y divide-line lg:hidden')}>
        {rows.map((row, index) => {
          const expanded = Boolean(isExpanded?.(row, index));
          return (
            <div
              key={rowKey(row, index)}
              className={cx(
                'px-4 py-4',
                onRowClick && 'cursor-pointer transition hover:bg-primary-soft/40',
              )}
              onClick={onRowClick ? () => onRowClick(row, index) : undefined}
            >
              {renderCard ? renderCard(row, index) : <GeneratedCard row={row} index={index} columns={columns} />}
              {expanded && renderExpanded ? (
                <div className="mt-3 border-t border-line pt-3">{renderExpanded(row, index)}</div>
              ) : null}
            </div>
          );
        })}
        {mobileSummary ? (
          <div className="border-t border-line bg-slate-50 px-4 py-4">{mobileSummary}</div>
        ) : null}
      </div>

      <div className={cx('table-wrap hidden lg:block', className)}>
        <table className={cx('w-full', tableClassName)}>
          <thead className="thead">
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  className={cx(
                    'th',
                    alignClass[column.align ?? 'left'],
                    column.showFrom ? showFromClass[column.showFrom] : null,
                    column.sticky && 'sticky right-0 z-20 border-l border-line bg-slate-50',
                    column.headerClassName,
                  )}
                >
                  {column.srOnlyHeader ? <span className="sr-only">{column.header}</span> : column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <Fragment key={rowKey(row, index)}>
                <tr
                  className={cx('group', 'tr', onRowClick && 'cursor-pointer', rowClassName?.(row, index))}
                  onClick={onRowClick ? () => onRowClick(row, index) : undefined}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={cx(
                        'td',
                        alignClass[column.align ?? 'left'],
                        column.showFrom ? showFromClass[column.showFrom] : null,
                        column.sticky &&
                          'sticky right-0 z-10 border-l border-line bg-white transition-colors group-hover:bg-primary-soft/50 group-focus-within:bg-primary-soft/50',
                        column.className,
                      )}
                    >
                      {column.cell(row, index)}
                    </td>
                  ))}
                </tr>
                {isExpanded?.(row, index) && renderExpanded ? (
                  <tr className="bg-slate-50">
                    <td colSpan={columns.length} className="px-4 py-4">
                      {renderExpanded(row, index)}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
          {footer ? <tfoot>{footer}</tfoot> : null}
        </table>
      </div>
    </>
  );
}

function GeneratedCard<T>({
  row,
  index,
  columns,
}: {
  row: T;
  index: number;
  columns: DataTableColumn<T>[];
}) {
  const visible = columns.filter((column) => !column.hideOnMobile);
  const primary =
    visible.find((column) => column.primary) ??
    visible.find((column) => !column.highlight && !column.srOnlyHeader);
  const highlight = visible.find((column) => column.highlight);
  const details = visible.filter((column) => column !== primary && column !== highlight);

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 text-base font-semibold text-ink">
          {primary ? primary.cell(row, index) : null}
        </div>
        {highlight ? <div className="shrink-0 text-right text-sm font-semibold">{highlight.cell(row, index)}</div> : null}
      </div>

      {details.length > 0 ? (
        <div className="mt-2.5 space-y-1.5">
          {details.map((column) =>
            column.srOnlyHeader ? (
              <div key={column.key} className="flex justify-end pt-2">
                {column.cell(row, index)}
              </div>
            ) : (
              <div key={column.key} className="flex items-start justify-between gap-3 text-sm">
                <span className="shrink-0 text-muted">{column.mobileLabel ?? column.header}</span>
                <span className="min-w-0 break-words text-right text-slate-700">{column.cell(row, index)}</span>
              </div>
            ),
          )}
        </div>
      ) : null}
    </>
  );
}
