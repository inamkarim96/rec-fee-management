import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Download, ReceiptText, Search, SlidersHorizontal, X } from 'lucide-react';
import { downloadFile, errorDetails, qs, useApi, useDebounced } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, formatMoney, paymentMethodLabel } from '../lib/format';
import type { Paged } from '../lib/types';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Money,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  TableSkeleton,
} from '../components/ui';

interface ReceiptRow {
  id: number;
  receiptNo: string;
  status: string;
  createdAt: string;
  transactionNo: string;
  paymentDate: string;
  amountPaisa: number;
  amount: string;
  method: string;
  methodLabel: string;
  paymentStatus: string;
  studentName: string;
  registrationNo: string;
  className: string;
}

export default function ReceiptsPage() {
  const { bootstrap } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [classId, setClassId] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const activeFilters = [from, to, classId, status !== 'all' ? status : ''].filter(Boolean).length;

  const resetFilters = () => {
    setFrom('');
    setTo('');
    setClassId('');
    setStatus('all');
    setPage(1);
  };

  useEffect(() => {
    setPage(1);
  }, [debounced, from, to, classId, status]);

  const params = { search: debounced, from, to, classId, status, page, pageSize: 20 };
  const { data, loading, error, refetch } = useApi<Paged<ReceiptRow>>(`/receipts${qs(params)}`);

  const download = async (receipt: ReceiptRow) => {
    try {
      await downloadFile(`/receipts/${receipt.id}/pdf`, `${receipt.receiptNo}.pdf`);
    } catch (err) {
      toast.error('Could not download receipt', errorDetails(err));
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Receipts"
        title="Receipts"
        subtitle="Every receipt issued, including voided receipts retained for audit."
      />

      <div className="card mb-4 p-3">
        <div className="flex items-center gap-2 lg:hidden">
          <div className="min-w-0 flex-1">
            <SearchInput value={search} onChange={setSearch} placeholder="Receipt no, student or reg. no…" />
          </div>
          <Button
            variant="secondary"
            icon={<SlidersHorizontal className="h-4 w-4" />}
            onClick={() => setFiltersOpen(true)}
            className="shrink-0"
          >
            Filters
            {activeFilters ? (
              <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-600 px-1 text-[10px] font-semibold text-white">
                {activeFilters}
              </span>
            ) : null}
          </Button>
        </div>

        {activeFilters ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 lg:hidden">
            {from ? <ReceiptFilterChip label={`From ${formatDate(from)}`} onClear={() => setFrom('')} /> : null}
            {to ? <ReceiptFilterChip label={`To ${formatDate(to)}`} onClear={() => setTo('')} /> : null}
            {classId ? (
              <ReceiptFilterChip
                label={(bootstrap?.classes ?? []).find((k) => String(k.id) === classId)?.name ?? 'Class'}
                onClear={() => setClassId('')}
              />
            ) : null}
            {status !== 'all' ? (
              <ReceiptFilterChip label={status === 'void' ? 'Void' : 'Active'} onClear={() => setStatus('all')} />
            ) : null}
            <button type="button" onClick={resetFilters} className="ml-1 text-xs font-medium text-indigo-600">
              Clear all
            </button>
          </div>
        ) : null}

        <div className="hidden gap-2.5 lg:grid lg:grid-cols-[1fr_150px_150px_170px_150px]">
          <SearchInput value={search} onChange={setSearch} placeholder="Receipt no, transaction no, student or registration…" />
          <Field className="!mb-0">
            <Input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} aria-label="From date" />
          </Field>
          <Field className="!mb-0">
            <Input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} aria-label="To date" />
          </Field>
          <Field className="!mb-0">
            <Select value={classId} onChange={(event) => setClassId(event.target.value)} aria-label="Class">
              <option value="">All classes</option>
              {(bootstrap?.classes ?? []).map((klass) => (
                <option key={klass.id} value={klass.id}>
                  {klass.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field className="!mb-0">
            <Select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Receipt status">
              <option value="all">All receipts</option>
              <option value="active">Active</option>
              <option value="void">Void</option>
            </Select>
          </Field>
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading && !data ? (
          <TableSkeleton rows={8} cols={7} />
        ) : error && !data ? (
          <div className="p-4">
            <ErrorState message={error} onRetry={refetch} />
          </div>
        ) : !data || data.rows.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title="No receipts found"
            description={
              search || from || to || classId || status !== 'all'
                ? 'Try adjusting the filters.'
                : 'Receipts are generated automatically when a payment is recorded.'
            }
          />
        ) : (
          <>
            <div className="divide-y divide-slate-100 md:hidden">
              {data.rows.map((receipt) => (
                <div key={receipt.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/receipts/${receipt.id}`}
                        className="font-mono text-sm font-semibold text-indigo-600 hover:underline"
                      >
                        {receipt.receiptNo}
                      </Link>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-slate-400">{receipt.transactionNo}</p>
                    </div>
                    <StatusBadge status={receipt.status} />
                  </div>
                  <div className="mt-2 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">{receipt.studentName}</p>
                      <p className="truncate text-[11px] text-slate-400">
                        {receipt.registrationNo} · {receipt.className}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {formatDate(receipt.paymentDate)} · {paymentMethodLabel(receipt.method)}
                      </p>
                    </div>
                    <Money value={receipt.amountPaisa} className="shrink-0 text-base font-semibold" />
                  </div>
                  <div className="mt-2 flex items-center gap-2 border-t border-slate-100 pt-2">
                    <Link to={`/receipts/${receipt.id}`} className="flex-1">
                      <Button size="sm" variant="ghost" className="w-full" icon={<Search className="h-3.5 w-3.5" />}>
                        View
                      </Button>
                    </Link>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="flex-1"
                      icon={<Download className="h-3.5 w-3.5" />}
                      onClick={() => download(receipt)}
                    >
                      PDF
                    </Button>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                  </div>
                </div>
              ))}
            </div>
            <div className="table-wrap hidden md:block">
              <table className="w-full">
                <thead className="thead">
                  <tr>
                    <th className="th">Receipt</th>
                    <th className="th">Student</th>
                    <th className="th">Class</th>
                    <th className="th">Payment date</th>
                    <th className="th hidden md:table-cell">Method</th>
                    <th className="th text-right">Amount</th>
                    <th className="th">Receipt status</th>
                    <th className="th hidden lg:table-cell">Payment</th>
                    <th className="th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((receipt) => (
                    <tr key={receipt.id} className="tr">
                      <td className="td">
                        <Link to={`/receipts/${receipt.id}`} className="font-mono text-xs font-medium text-indigo-600 hover:underline">
                          {receipt.receiptNo}
                        </Link>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">{receipt.transactionNo}</p>
                      </td>
                      <td className="td">
                        <p className="font-medium text-slate-900">{receipt.studentName}</p>
                        <p className="text-[11px] text-slate-400">{receipt.registrationNo}</p>
                      </td>
                      <td className="td">{receipt.className}</td>
                      <td className="td">{formatDate(receipt.paymentDate)}</td>
                      <td className="td hidden md:table-cell">{paymentMethodLabel(receipt.method)}</td>
                      <td className="td text-right font-medium">
                        <Money value={receipt.amountPaisa} />
                      </td>
                      <td className="td">
                        <StatusBadge status={receipt.status} />
                      </td>
                      <td className="td hidden lg:table-cell">
                        <StatusBadge status={receipt.paymentStatus} />
                      </td>
                      <td className="td text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Link to={`/receipts/${receipt.id}`}>
                            <Button size="sm" variant="ghost" icon={<Search className="h-3.5 w-3.5" />}>
                              View
                            </Button>
                          </Link>
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Download className="h-3.5 w-3.5" />}
                            onClick={() => download(receipt)}
                          >
                            PDF
                          </Button>
                        </div>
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
              label="receipts"
            />
          </>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">
        <Badge tone="slate">Tip</Badge>
        Voided receipts remain listed and are marked clearly; they are never deleted.
      </div>

      <Modal
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter receipts"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={resetFilters} disabled={!activeFilters}>
              Reset
            </Button>
            <Button variant="primary" onClick={() => setFiltersOpen(false)}>
              Show results
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="From date" htmlFor="receipt-from">
              <Input
                id="receipt-from"
                type="date"
                value={from}
                max={to}
                onChange={(event) => setFrom(event.target.value)}
              />
            </Field>
            <Field label="To date" htmlFor="receipt-to">
              <Input
                id="receipt-to"
                type="date"
                value={to}
                min={from}
                onChange={(event) => setTo(event.target.value)}
              />
            </Field>
          </div>
          <Field label="Class" htmlFor="receipt-class">
            <Select id="receipt-class" value={classId} onChange={(event) => setClassId(event.target.value)}>
              <option value="">All classes</option>
              {(bootstrap?.classes ?? []).map((klass) => (
                <option key={klass.id} value={klass.id}>
                  {klass.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Receipt status" htmlFor="receipt-status">
            <Select id="receipt-status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All receipts</option>
              <option value="active">Active</option>
              <option value="void">Void</option>
            </Select>
          </Field>
        </div>
      </Modal>
    </div>
  );
}

function ReceiptFilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 py-1 pl-2.5 pr-1 text-[11px] font-medium text-indigo-700">
      {label}
      <button
        type="button"
        onClick={onClear}
        className="flex h-5 w-5 items-center justify-center rounded-full text-indigo-500 transition hover:bg-indigo-100"
        aria-label={`Remove ${label} filter`}
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}
