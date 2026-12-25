import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, Download, ReceiptText, Search, SlidersHorizontal } from 'lucide-react';
import { downloadFile, errorDetails, qs, useApi, useDebounced } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, formatMoney, paymentMethodLabel } from '../lib/format';
import type { Paged } from '../lib/types';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  FilterChip,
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
  const location = useLocation();
  const urlSearch = new URLSearchParams(location.search).get('search') ?? '';
  const [search, setSearch] = useState(urlSearch);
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

  useEffect(() => {
    setSearch(urlSearch);
    // Sync only when navigation changes so typing in the search field is not overwritten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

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

      <div className="card mb-4 p-4">
        <div className="flex items-center gap-2 lg:hidden">
          <div className="min-w-0 flex-1">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Receipt no, student or reg. no…"
            />
          </div>
          <Button
            variant="secondary"
            icon={<SlidersHorizontal className="h-5 w-5" />}
            onClick={() => setFiltersOpen(true)}
            className="shrink-0"
          >
            Filters
            {activeFilters ? (
              <span className="ml-1 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-sm font-semibold text-white">
                {activeFilters}
              </span>
            ) : null}
          </Button>
        </div>

        {activeFilters ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 lg:hidden">
            {from ? (
              <FilterChip label={`From ${formatDate(from)}`} onClear={() => setFrom('')} />
            ) : null}
            {to ? <FilterChip label={`To ${formatDate(to)}`} onClear={() => setTo('')} /> : null}
            {classId ? (
              <FilterChip
                label={
                  (bootstrap?.classes ?? []).find((k) => String(k.id) === classId)?.name ?? 'Class'
                }
                onClear={() => setClassId('')}
              />
            ) : null}
            {status !== 'all' ? (
              <FilterChip
                label={status === 'void' ? 'Void' : 'Active'}
                onClear={() => setStatus('all')}
              />
            ) : null}
            <button
              type="button"
              onClick={resetFilters}
              className="ml-1 inline-flex min-h-12 items-center px-2 text-sm font-semibold text-primary hover:underline"
            >
              Clear all
            </button>
          </div>
        ) : null}

        <div className="hidden gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_160px_160px_180px_160px]">
          <Field label="Search receipts" htmlFor="receipts-search">
            <SearchInput
              id="receipts-search"
              value={search}
              onChange={setSearch}
              placeholder="Receipt no, transaction no, student or registration…"
            />
          </Field>
          <Field label="From date" htmlFor="receipts-from">
            <Input
              id="receipts-from"
              type="date"
              value={from}
              max={to}
              onChange={(event) => setFrom(event.target.value)}
              aria-label="From date"
            />
          </Field>
          <Field label="To date" htmlFor="receipts-to">
            <Input
              id="receipts-to"
              type="date"
              value={to}
              min={from}
              onChange={(event) => setTo(event.target.value)}
              aria-label="To date"
            />
          </Field>
          <Field label="Class" htmlFor="receipts-class">
            <Select
              id="receipts-class"
              value={classId}
              onChange={(event) => setClassId(event.target.value)}
              aria-label="Class"
            >
              <option value="">All classes</option>
              {(bootstrap?.classes ?? []).map((klass) => (
                <option key={klass.id} value={klass.id}>
                  {klass.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Receipt status" htmlFor="receipts-status">
            <Select
              id="receipts-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              aria-label="Receipt status"
            >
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
            <DataTable
              rows={data.rows}
              rowKey={(receipt) => receipt.id}
              columns={receiptColumns({ onDownload: download })}
              renderCard={(receipt) => <ReceiptCard receipt={receipt} onDownload={download} />}
            />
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

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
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
          <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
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

function receiptColumns({
  onDownload,
}: {
  onDownload: (receipt: ReceiptRow) => void;
}): DataTableColumn<ReceiptRow>[] {
  return [
    {
      key: 'receipt',
      header: 'Receipt',
      primary: true,
      cell: (receipt) => (
        <>
          <Link
            to={`/receipts/${receipt.id}`}
            className="font-mono text-sm font-semibold text-primary hover:underline"
          >
            {receipt.receiptNo}
          </Link>
          <p className="mt-0.5 font-mono text-sm text-muted">{receipt.transactionNo}</p>
        </>
      ),
    },
    {
      key: 'student',
      header: 'Student',
      cell: (receipt) => (
        <>
          <p className="font-medium text-ink">{receipt.studentName}</p>
          <p className="text-sm text-muted">{receipt.registrationNo}</p>
        </>
      ),
    },
    { key: 'class', header: 'Class', cell: (receipt) => receipt.className },
    { key: 'date', header: 'Payment date', cell: (receipt) => formatDate(receipt.paymentDate) },
    { key: 'method', header: 'Method', cell: (receipt) => paymentMethodLabel(receipt.method) },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      highlight: true,
      cell: (receipt) => (
        <span className="font-medium">
          <Money value={receipt.amountPaisa} />
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Receipt status',
      cell: (receipt) => <StatusBadge status={receipt.status} />,
    },
    {
      key: 'paymentStatus',
      header: 'Payment',
      showFrom: 'lg',
      cell: (receipt) => <StatusBadge status={receipt.paymentStatus} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      srOnlyHeader: true,
      sticky: true,
      cell: (receipt) => (
        <div className="flex items-center justify-end gap-1">
          <Link to={`/receipts/${receipt.id}`}>
            <Button size="sm" variant="ghost" icon={<Search className="h-4 w-4" />}>
              View
            </Button>
          </Link>
          <Button
            size="sm"
            variant="secondary"
            icon={<Download className="h-4 w-4" />}
            onClick={() => onDownload(receipt)}
          >
            PDF
          </Button>
        </div>
      ),
    },
  ];
}

function ReceiptCard({
  receipt,
  onDownload,
}: {
  receipt: ReceiptRow;
  onDownload: (receipt: ReceiptRow) => void;
}) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            to={`/receipts/${receipt.id}`}
            className="font-mono text-base font-semibold text-primary hover:underline"
          >
            {receipt.receiptNo}
          </Link>
          <p className="mt-0.5 truncate font-mono text-sm text-muted">{receipt.transactionNo}</p>
        </div>
        <StatusBadge status={receipt.status} />
      </div>
      <div className="mt-2.5 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-base font-medium text-ink">{receipt.studentName}</p>
          <p className="truncate text-sm text-muted">
            {receipt.registrationNo} · {receipt.className}
          </p>
          <p className="mt-0.5 text-sm text-muted">
            {formatDate(receipt.paymentDate)} · {paymentMethodLabel(receipt.method)}
          </p>
        </div>
        <Money value={receipt.amountPaisa} className="shrink-0 text-base font-semibold" />
      </div>
      <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
        <Link to={`/receipts/${receipt.id}`} className="flex-1">
          <Button size="sm" variant="ghost" className="w-full" icon={<Search className="h-4 w-4" />}>
            View
          </Button>
        </Link>
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          icon={<Download className="h-4 w-4" />}
          onClick={() => onDownload(receipt)}
        >
          PDF
        </Button>
        <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
      </div>
    </>
  );
}


