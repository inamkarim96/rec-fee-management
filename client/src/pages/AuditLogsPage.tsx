import { useEffect, useState } from 'react';
import { ScrollText, Search } from 'lucide-react';
import { qs, useApi, useDebounced } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { AuditRow, Paged } from '../lib/types';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  TableSkeleton,
} from '../components/ui';

interface Facets {
  actions: { action: string; count: number }[];
  entityTypes: { entity_type: string; count: number }[];
  users: { user_id: number; user_name: string }[];
}

function actionLabel(action: string): string {
  return action
    .split('.')
    .map((part) => part.replace(/_/g, ' '))
    .join(' · ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function actionTone(action: string): 'emerald' | 'rose' | 'amber' | 'indigo' | 'slate' | 'violet' {
  if (action.startsWith('payment.reverse')) return 'rose';
  if (action.startsWith('payment.correct')) return 'amber';
  if (action.startsWith('payment')) return 'emerald';
  if (action.startsWith('student')) return 'indigo';
  if (action.startsWith('user') || action.startsWith('role')) return 'violet';
  return 'slate';
}

export default function AuditLogsPage() {
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [userId, setUserId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AuditRow | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debounced, action, entityType, userId, from, to]);

  const params = { search: debounced, action, entityType, userId, from, to, page, pageSize: 25 };
  const { data, loading, error, refetch } = useApi<Paged<AuditRow>>(`/audit${qs(params)}`);
  const facets = useApi<Facets>('/audit/facets');

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Audit logs"
        subtitle="A permanent, tamper-evident trail of every important action in the system."
      />

      <div className="card mb-4 p-3">
        <div className="grid gap-2.5 lg:grid-cols-[1fr_180px_150px_150px]">
          <SearchInput value={search} onChange={setSearch} placeholder="Search action, entity, reason or user…" />
          <Field className="!mb-0">
            <Select value={action} onChange={(event) => setAction(event.target.value)} aria-label="Action">
              <option value="">All actions</option>
              {(facets.data?.actions ?? []).map((item) => (
                <option key={item.action} value={item.action}>
                  {actionLabel(item.action)} ({item.count})
                </option>
              ))}
            </Select>
          </Field>
          <Field className="!mb-0">
            <Select value={entityType} onChange={(event) => setEntityType(event.target.value)} aria-label="Entity type">
              <option value="">All entities</option>
              {(facets.data?.entityTypes ?? []).map((item) => (
                <option key={item.entity_type} value={item.entity_type}>
                  {item.entity_type} ({item.count})
                </option>
              ))}
            </Select>
          </Field>
          <Field className="!mb-0">
            <Select value={userId} onChange={(event) => setUserId(event.target.value)} aria-label="User">
              <option value="">All users</option>
              {(facets.data?.users ?? []).map((item) => (
                <option key={item.user_id} value={item.user_id}>
                  {item.user_name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-[160px_160px_1fr]">
          <Field className="!mb-0">
            <Input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} aria-label="From date" />
          </Field>
          <Field className="!mb-0">
            <Input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} aria-label="To date" />
          </Field>
          <p className="flex items-center text-xs text-slate-400">
            Timestamps are shown in local time. Audit entries cannot be edited or deleted.
          </p>
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading && !data ? (
          <TableSkeleton rows={8} cols={6} />
        ) : error && !data ? (
          <div className="p-4">
            <ErrorState message={error} onRetry={refetch} />
          </div>
        ) : !data || data.rows.length === 0 ? (
          <EmptyState icon={ScrollText} title="No audit entries found" description="Try adjusting the filters." />
        ) : (
          <>
            <div className="divide-y divide-slate-100 md:hidden">
              {data.rows.map((row) => (
                <div key={row.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Badge tone={actionTone(row.action)}>{actionLabel(row.action)}</Badge>
                      <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(row.createdAt)}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Search className="h-3.5 w-3.5" />}
                      onClick={() => setSelected(row)}
                    >
                      View
                    </Button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{row.userName}</span>
                    <span className="text-slate-300">·</span>
                    <span>
                      {row.entityType}
                      {row.entityId ? ` #${row.entityId}` : ''}
                    </span>
                  </div>
                  {row.reason ? (
                    <p className="mt-1.5 line-clamp-2 text-xs text-slate-500">{row.reason}</p>
                  ) : null}
                  <p className="mt-1 font-mono text-[10px] text-slate-400">{row.action}</p>
                </div>
              ))}
            </div>
            <div className="table-wrap hidden md:block">
              <table className="w-full">
                <thead className="thead">
                  <tr>
                    <th className="th">Time</th>
                    <th className="th">User</th>
                    <th className="th">Action</th>
                    <th className="th">Entity</th>
                    <th className="th hidden lg:table-cell">Reason</th>
                    <th className="th text-right">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => (
                    <tr key={row.id} className="tr">
                      <td className="td text-xs text-slate-500">{formatDateTime(row.createdAt)}</td>
                      <td className="td">
                        <p className="text-sm font-medium text-slate-800">{row.userName}</p>
                        <p className="text-[11px] text-slate-400">{row.userId ? `User #${row.userId}` : 'System'}</p>
                      </td>
                      <td className="td">
                        <Badge tone={actionTone(row.action)}>{actionLabel(row.action)}</Badge>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">{row.action}</p>
                      </td>
                      <td className="td text-xs">
                        <span className="font-medium text-slate-700">{row.entityType}</span>
                        {row.entityId ? <span className="text-slate-400"> #{row.entityId}</span> : null}
                      </td>
                      <td className="td hidden max-w-[260px] truncate text-xs text-slate-500 lg:table-cell">
                        {row.reason || '—'}
                      </td>
                      <td className="td text-right">
                        <Button size="sm" variant="ghost" icon={<Search className="h-3.5 w-3.5" />} onClick={() => setSelected(row)}>
                          View
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={data.page}
              totalPages={data.totalPages}
              total={data.total}
              pageSize={data.pageSize}
              onPageChange={setPage}
              label="audit entries"
            />
          </>
        )}
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Audit entry"
        description={selected ? `${actionLabel(selected.action)} · ${formatDateTime(selected.createdAt)}` : undefined}
        size="lg"
      >
        {selected ? (
          <div className="space-y-4">
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">User</p>
                <p className="mt-0.5 font-medium text-slate-800">{selected.userName}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Entity</p>
                <p className="mt-0.5 font-medium text-slate-800">
                  {selected.entityType} {selected.entityId ? `#${selected.entityId}` : ''}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 sm:col-span-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Reason</p>
                <p className="mt-0.5 text-slate-700">{selected.reason || 'No reason provided.'}</p>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-600">Previous values</p>
                <pre className="max-h-64 overflow-auto rounded-xl bg-slate-950 p-3 text-[11px] leading-relaxed text-slate-200">
                  {selected.oldValues ? JSON.stringify(selected.oldValues, null, 2) : '—'}
                </pre>
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-600">New values</p>
                <pre className="max-h-64 overflow-auto rounded-xl bg-slate-950 p-3 text-[11px] leading-relaxed text-slate-200">
                  {selected.newValues ? JSON.stringify(selected.newValues, null, 2) : '—'}
                </pre>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
