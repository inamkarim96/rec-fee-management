import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/api';
import { formatMoney } from '../lib/format';
import type { AcademicSession } from '../lib/types';
import { Badge, Button, ErrorState, Input, PageLoader, Panel, Select } from './ui';
import { DataTable, type DataTableColumn } from './DataTable';

type PositionStatus = 'OVERPAID' | 'PAID' | 'PARTIAL' | 'UNPAID' | 'NO_DUES';
type Position = {
  studentId: number;
  name: string;
  registrationNo: string;
  className: string | null;
  expectedPaisa: number;
  paidPaisa: number;
  outstandingPaisa: number;
  overpaidPaisa: number;
  ratio: number | null;
  status: PositionStatus;
};
type PositionResponse = { session: AcademicSession; students: Position[] };

const statuses: PositionStatus[] = ['OVERPAID', 'PAID', 'PARTIAL', 'UNPAID', 'NO_DUES'];
const labels: Record<PositionStatus, string> = {
  OVERPAID: 'Overpaid', PAID: 'Fully paid', PARTIAL: 'Partially paid',
  UNPAID: 'Unpaid', NO_DUES: 'No dues',
};
const tones = {
  OVERPAID: 'violet', PAID: 'emerald', PARTIAL: 'amber', UNPAID: 'rose', NO_DUES: 'slate',
} as const;

export function SessionPaymentPositions({
  sessions, initialSessionId, canOpenStudent,
}: {
  sessions: AcademicSession[];
  initialSessionId: string;
  canOpenStudent: boolean;
}) {
  const [sessionId, setSessionId] = useState(initialSessionId);
  const [status, setStatus] = useState('ALL');
  const [order, setOrder] = useState<'desc' | 'asc'>('desc');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const { data, loading, error, refetch } = useApi<PositionResponse>(
    sessionId ? `/dashboard/sessions/${sessionId}/payment-positions` : null,
  );
  const students = data?.students ?? [];
  const counts = Object.fromEntries(statuses.map((key) => [key, students.filter((s) => s.status === key).length]));
  const term = search.trim().toLowerCase();
  const filtered = students.filter((s) =>
    (status === 'ALL' || s.status === status) &&
    (!term || `${s.name} ${s.registrationNo} ${s.className ?? ''}`.toLowerCase().includes(term)),
  ).sort((a, b) => {
    const group = statuses.indexOf(a.status) - statuses.indexOf(b.status);
    if (group) return group;
    // Ratios are undefined when there is no expected amount.
    if (a.ratio === null && b.ratio !== null) return 1;
    if (b.ratio === null && a.ratio !== null) return -1;
    const ratio = ((a.ratio ?? 0) - (b.ratio ?? 0)) * (order === 'asc' ? 1 : -1);
    return ratio || a.name.localeCompare(b.name) || a.studentId - b.studentId;
  });
  const pageSize = 25;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const columns: DataTableColumn<Position>[] = [
    {
      key: 'student', header: 'Student', primary: true,
      cell: (s) => <div>
        {canOpenStudent
          ? <Link className="link font-semibold" to={`/students/${s.studentId}`}>{s.name}</Link>
          : <span className="font-semibold">{s.name}</span>}
        <p className="text-sm text-muted">{s.registrationNo} · {s.className ?? 'Class unavailable'}</p>
      </div>,
    },
    { key: 'status', header: 'Status', highlight: true, cell: (s) => <Badge tone={tones[s.status]}>{labels[s.status]}</Badge> },
    { key: 'expected', header: 'Expected', cell: (s) => formatMoney(s.expectedPaisa) },
    { key: 'paid', header: 'Paid', cell: (s) => formatMoney(s.paidPaisa) },
    { key: 'ratio', header: 'Payment ratio', cell: (s) => s.ratio === null ? '—' : `${(s.ratio * 100).toFixed(1)}%` },
    { key: 'balance', header: 'Balance', cell: (s) => s.overpaidPaisa > 0
      ? <span className="text-violet-700">{formatMoney(s.overpaidPaisa)} credit</span>
      : <span className={s.outstandingPaisa > 0 ? 'text-due' : undefined}>{formatMoney(s.outstandingPaisa)} due</span> },
  ];
  return (
    <Panel title="Session payment status"
      subtitle="Recorded dues for the selected session compared with posted payments. Overpaid students appear first."
      noPadding>
      <div className="space-y-3 p-4 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="block min-w-0 space-y-1.5 text-sm font-medium text-slate-700">
            Academic session
            <Select className="w-full" value={sessionId} onChange={(e) => { setSessionId(e.target.value); setPage(1); }}>
              <option value="">Select session</option>
              {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </label>
          <label className="block min-w-0 space-y-1.5 text-sm font-medium text-slate-700">
            Payment status
            <Select className="w-full" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="ALL">All statuses</option>
              {statuses.map((key) => <option key={key} value={key}>{labels[key]} ({counts[key] ?? 0})</option>)}
            </Select>
          </label>
          <label className="block min-w-0 space-y-1.5 text-sm font-medium text-slate-700">
            Ratio order within status
            <Select className="w-full" value={order} onChange={(e) => { setOrder(e.target.value as 'asc' | 'desc'); setPage(1); }}>
              <option value="desc">Highest first</option>
              <option value="asc">Lowest first</option>
            </Select>
          </label>
          <label className="block min-w-0 space-y-1.5 text-sm font-medium text-slate-700">
            Find student
            <Input className="w-full" placeholder="Name, registration or class" value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </label>
        </div>
        {data ? <div className="flex flex-wrap gap-2">
          {statuses.map((key) => <button key={key} type="button" aria-pressed={status === key}
            className={`min-h-12 rounded-xl border px-4 py-2 text-sm font-medium transition ${status === key ? 'border-primary bg-primary-soft text-primary' : 'border-line bg-white text-slate-700 hover:bg-slate-50'}`}
            onClick={() => { setStatus(status === key ? 'ALL' : key); setPage(1); }}>
            {labels[key]} · {counts[key] ?? 0}
          </button>)}
        </div> : null}
      </div>
      {!sessionId ? <p className="px-4 pb-4 text-sm text-muted">Choose an academic session to view payment status.</p>
        : loading && !data ? <PageLoader label="Loading session payments…" />
          : error ? <ErrorState message={error} onRetry={refetch} />
            : <>
              <DataTable rows={filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)}
                columns={columns} rowKey={(s) => s.studentId}
                empty={<p className="px-4 pb-4 text-sm text-muted">No students match these filters.</p>} />
              {filtered.length > 0 ? <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-4">
                <span className="text-sm text-muted">{(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filtered.length)} of {filtered.length}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Previous</Button>
                  <Button size="sm" variant="secondary" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}>Next</Button>
                </div>
              </div> : null}
            </>}
    </Panel>
  );
}
