import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bus,
  ChevronRight,
  Download,
  GraduationCap,
  Pencil,
  Plus,
  SlidersHorizontal,
  Upload,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { apiClient, errorDetails, qs, useApi, useDebounced } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, formatMoney, paymentMethodLabel, statusLabel } from '../lib/format';
import type { Paged, Student } from '../lib/types';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Modal,
  Money,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  TableSkeleton,
} from '../components/ui';
import StudentFormModal from '../components/StudentFormModal';

export default function StudentsPage({
  transportOnly = false,
}: {
  transportOnly?: boolean;
} = {}) {
  const { bootstrap, has } = useAuth();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);
  const [classId, setClassId] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);

  const activeFilters = [sessionId, classId, status !== 'all' ? status : ''].filter(Boolean).length;

  const resetFilters = () => {
    setSessionId('');
    setClassId('');
    setStatus('all');
    setPage(1);
  };

  useEffect(() => {
    setPage(1);
  }, [debounced, classId, status, sessionId]);

  const { data, loading, error, refetch } = useApi<Paged<Student>>(
    `/students${qs({
      search: debounced,
      classId,
      sessionId,
      status,
      page,
      pageSize: 20,
      transportOnly: transportOnly ? 1 : undefined,
    })}`,
  );

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };
  const openEdit = (student: Student) => {
    setEditing(student);
    setFormOpen(true);
  };

  const rows = data?.rows ?? [];

  return (
    <div>
      <PageHeader
        eyebrow="Students"
        title={transportOnly ? 'Transport Students' : 'Students'}
        subtitle={
          transportOnly
            ? 'Students who use transport, with their van and monthly transport contribution.'
            : "Search, manage and review every student's contribution position."
        }
        actions={
          has('students.manage') ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => setImportOpen(true)}>
                Import
              </Button>
              <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                Add student
              </Button>
            </div>
          ) : null
        }
      />

      <div className="card mb-4 p-3">
        <div className="flex items-center gap-2 md:hidden">
          <div className="min-w-0 flex-1">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search name, reg. no or contact…"
            />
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
          <div className="mt-2 flex flex-wrap items-center gap-1.5 md:hidden">
            {sessionId ? (
              <FilterChip label={(bootstrap?.sessions ?? []).find((s) => String(s.id) === sessionId)?.name ?? 'Session'} onClear={() => setSessionId('')} />
            ) : null}
            {classId ? (
              <FilterChip label={(bootstrap?.classes ?? []).find((k) => String(k.id) === classId)?.name ?? 'Class'} onClear={() => setClassId('')} />
            ) : null}
            {status !== 'all' ? <FilterChip label={statusLabel(status)} onClear={() => setStatus('all')} /> : null}
            <button type="button" onClick={resetFilters} className="ml-1 text-xs font-medium text-indigo-600">
              Clear all
            </button>
          </div>
        ) : null}

        <div className="hidden gap-2.5 md:grid md:grid-cols-[1fr_170px_160px_160px]">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search by name, registration no, father or contact…"
          />
          <Field className="!mb-0">
            <Select
              value={sessionId}
              onChange={(event) => setSessionId(event.target.value)}
              aria-label="Filter by session"
            >
              <option value="">All sessions</option>
              {(bootstrap?.sessions ?? []).map((session) => (
                <option key={session.id} value={session.id}>
                  {session.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field className="!mb-0">
            <Select
              value={classId}
              onChange={(event) => setClassId(event.target.value)}
              aria-label="Filter by class"
            >
              <option value="">All classes</option>
              {(bootstrap?.classes ?? []).map((klass) => (
                <option key={klass.id} value={klass.id}>
                  {klass.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field className="!mb-0">
            <Select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="transferred">Transferred</option>
              <option value="graduated">Graduated</option>
              <option value="withdrawn">Withdrawn</option>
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
        ) : rows.length === 0 ? (
          <EmptyState
            icon={transportOnly ? Bus : Users}
            title={transportOnly ? 'No transport students found' : 'No students found'}
            description={
              search || classId || status !== 'all'
                ? 'Try adjusting your filters or search term.'
                : transportOnly
                  ? 'Mark a student as using transport in their profile to list them here.'
                  : 'Add your first student to start collecting contributions.'
            }
            action={
              has('students.manage') && !search && !classId && !sessionId && status === 'all' ? (
                <Button variant="primary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                  Add student
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="divide-y divide-slate-100 md:hidden">
              {rows.map((student) => {
                const initials = student.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part[0]?.toUpperCase())
                  .join('');
                return (
                  <div
                    key={student.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => navigate(`/students/${student.id}`)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        navigate(`/students/${student.id}`);
                      }
                    }}
                    className="flex items-start gap-3 px-4 py-3 transition active:bg-slate-50"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-xs font-semibold text-white">
                      {initials}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">{student.name}</p>
                          <p className="truncate text-[11px] text-slate-400">
                            {student.registrationNo} · s/o {student.fatherName}
                          </p>
                        </div>
                        <StatusBadge status={student.feeStatus ?? 'NO_DUES'} />
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <GraduationCap className="h-3 w-3 text-slate-400" />
                          {student.className ?? 'Unassigned'}
                        </span>
                        {transportOnly ? (
                          <span className="inline-flex items-center gap-1 text-sky-700">
                            <Bus className="h-3 w-3" />
                            {student.vanName
                              ? `${student.vanCode ? `${student.vanCode} · ` : ''}${student.vanName}`
                              : 'Transport'}
                          </span>
                        ) : null}
                        <span>
                          Paid <span className="font-medium text-slate-700"><Money value={student.paidPaisa ?? 0} /></span>
                        </span>
                        {student.outstandingPaisa ? (
                          <span className="font-medium text-rose-600">
                            Due <Money value={student.outstandingPaisa} tone="negative" />
                          </span>
                        ) : student.overpaidPaisa ? (
                          <span className="font-medium text-emerald-600">
                            +<Money value={student.overpaidPaisa} tone="positive" /> credit
                          </span>
                        ) : (
                          <span className="text-emerald-600">Clear</span>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-center gap-1">
                      {has('students.manage') ? (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            openEdit(student);
                          }}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition active:bg-slate-100"
                          aria-label={`Edit ${student.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      ) : null}
                      <ChevronRight className="h-4 w-4 text-slate-300" />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="table-wrap hidden md:block">
              <table className="w-full">
                <thead className="thead">
                  <tr>
                    <th className="th">Student</th>
                    <th className="th">Class</th>
                    <th className="th hidden lg:table-cell">
                      {transportOnly ? 'Transport' : 'Contribution method'}
                    </th>
                    <th className="th text-right">Expected</th>
                    <th className="th text-right">Paid</th>
                    <th className="th text-right">Outstanding</th>
                    <th className="th">Status</th>
                    <th className="th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((student) => (
                    <tr
                      key={student.id}
                      className="tr cursor-pointer"
                      onClick={() => navigate(`/students/${student.id}`)}
                    >
                      <td className="td">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-[11px] font-semibold text-white">
                            {student.name
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((part) => part[0]?.toUpperCase())
                              .join('')}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900">{student.name}</p>
                            <p className="truncate text-[11px] text-slate-400">
                              {student.registrationNo} · s/o {student.fatherName}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="td">
                        <span className="inline-flex items-center gap-1.5 text-slate-700">
                          <GraduationCap className="h-3.5 w-3.5 text-slate-400" />
                          {student.className ?? 'Unassigned'}
                        </span>
                      </td>
                      <td className="td hidden lg:table-cell">
                        {transportOnly ? (
                          <div className="flex flex-col">
                            <Badge tone={student.vanName ? 'sky' : 'emerald'}>
                              {student.vanName ? 'Van' : 'Transport'}
                            </Badge>
                            <span className="mt-1 text-[11px] text-slate-400">
                              {student.vanName
                                ? `${student.vanCode ? `${student.vanCode} · ` : ''}${student.vanName}`
                                : student.transportFeePaisa != null
                                  ? `${formatMoney(student.transportFeePaisa)} / month`
                                  : 'Default transport rate'}
                            </span>
                          </div>
                        ) : (
                          <div className="flex flex-col">
                            <Badge tone={student.feeMethod === 'class_day' ? 'violet' : 'slate'}>
                              {student.feeMethod === 'class_day' ? 'Per class day' : 'Monthly'}
                            </Badge>
                            <span className="mt-1 text-[11px] text-slate-400">
                              {student.feeMethod === 'class_day'
                                ? student.classDayRatePaisa != null
                                  ? `${formatMoney(student.classDayRatePaisa)} / day`
                                  : 'Class rate'
                                : student.monthlyFeePaisa != null
                                  ? `${formatMoney(student.monthlyFeePaisa)} / month`
                                  : 'Class contribution'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="td text-right">
                        <Money value={student.expectedPaisa ?? 0} muted />
                      </td>
                      <td className="td text-right">
                        <Money value={student.paidPaisa ?? 0} />
                      </td>
                      <td className="td text-right">
                        {student.outstandingPaisa ? (
                          <Money
                            value={student.outstandingPaisa}
                            tone="negative"
                            className="font-medium"
                          />
                        ) : student.overpaidPaisa ? (
                          <span className="font-medium">
                            <span className="text-emerald-600">+</span>
                            <Money value={student.overpaidPaisa} tone="positive" />
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="td">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge status={student.feeStatus ?? 'NO_DUES'} />
                          {student.status !== 'active' ? (
                            <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                              {statusLabel(student.status)}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="td text-right">
                        <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
                          <Link to={`/students/${student.id}`}>
                            <Button size="sm" variant="ghost" icon={<UserRound className="h-3.5 w-3.5" />}>
                              View
                            </Button>
                          </Link>
                          {has('students.manage') ? (
                            <IconButton
                              label="Edit student"
                              icon={Pencil}
                              variant="secondary"
                              onClick={() => openEdit(student)}
                            />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data ? (
              <Pagination
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                pageSize={data.pageSize}
                onPageChange={setPage}
                label="students"
              />
            ) : null}
          </>
        )}
      </div>

      <p className="mt-3 text-xs text-slate-400">
        Showing contribution position as of today. Outstanding is calculated from all contribution obligations.
        {data ? ` Last updated ${formatDate(bootstrap?.today ?? '')}.` : ''}
      </p>

      {has('students.manage') ? (
        <button
          type="button"
          onClick={openCreate}
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 transition active:scale-95 md:hidden"
          aria-label="Add student"
        >
          <Plus className="h-6 w-6" />
        </button>
      ) : null}

      <Modal
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter students"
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
          <Field label="Academic session" htmlFor="filter-session">
            <Select id="filter-session" value={sessionId} onChange={(event) => setSessionId(event.target.value)}>
              <option value="">All sessions</option>
              {(bootstrap?.sessions ?? []).map((session) => (
                <option key={session.id} value={session.id}>
                  {session.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Class" htmlFor="filter-class">
            <Select id="filter-class" value={classId} onChange={(event) => setClassId(event.target.value)}>
              <option value="">All classes</option>
              {(bootstrap?.classes ?? []).map((klass) => (
                <option key={klass.id} value={klass.id}>
                  {klass.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="filter-status">
            <Select id="filter-status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="transferred">Transferred</option>
              <option value="graduated">Graduated</option>
              <option value="withdrawn">Withdrawn</option>
            </Select>
          </Field>
        </div>
      </Modal>

      <StudentFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        student={editing}
        onSaved={() => refetch()}
      />

      <ImportStudentsModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => refetch()}
      />
    </div>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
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

function ImportStudentsModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    total: number;
    createdCount: number;
    errorCount: number;
    errors: { line: number; message: string }[];
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setFile(null);
      setResult(null);
      setBusy(false);
    }
  }, [open]);

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setResult(null);
    try {
      const response = await apiClient.post('/students/import', file, {
        headers: { 'Content-Type': 'application/octet-stream' },
        validateStatus: (status) => status < 500,
      });
      const payload: any = response.data ?? null;
      // The route returns per-row results with 201 when some rows import and
      // 422 when every row fails. Both carry { total, createdCount, errors }.
      if (payload && typeof payload.total === 'number') {
        setResult(payload);
        onImported();
        if (payload.createdCount > 0) {
          toast.success(
            'Students imported',
            `${payload.createdCount} of ${payload.total} students were added.`,
          );
        }
        if (payload.errorCount > 0) {
          toast.error('Some rows were skipped', `${payload.errorCount} rows had errors.`);
        }
      } else {
        toast.error('Import failed', payload?.error?.message ?? 'The file could not be imported.');
      }
    } catch (err) {
      toast.error('Import failed', errorDetails(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const rows = [
      ['Registration No', 'Student Name', "Father's Name", 'Class', 'Admission Date', 'Contact', 'Monthly Contribution', 'Transport Contribution', 'Transport Enabled', 'Status'],
      ['REC-2027-001', 'Example Student', 'Example Father', 'Class 1', '2027-01-05', '0300-0000000', '500', '200', 'yes', 'active'],
    ];
    const csv = rows.map((row) => row.map((cell) => `"${cell}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'student-import-template.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Import students"
      description="Upload an Excel or CSV file. Existing registration numbers are skipped automatically."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Close
          </Button>
          <Button variant="primary" onClick={upload} loading={busy} disabled={!file}>
            Import students
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            Required columns: <strong>Registration No</strong>, <strong>Student Name</strong>,{' '}
            <strong>Father&apos;s Name</strong> and <strong>Class</strong>.
          </p>
          <Button size="sm" variant="ghost" icon={<Download className="h-3.5 w-3.5" />} onClick={downloadTemplate}>
            Template
          </Button>
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 px-4 py-8 text-center transition hover:border-indigo-300 hover:bg-indigo-50/40"
        >
          <Upload className="h-6 w-6 text-slate-400" />
          <span className="text-sm font-medium text-slate-700">
            {file ? file.name : 'Click to choose a .csv or .xlsx file'}
          </span>
          <span className="text-xs text-slate-400">Maximum file size 10 MB</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />

        {result ? (
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-sm">
            <div className="flex flex-wrap gap-3">
              <Badge tone="emerald">{result.createdCount} imported</Badge>
              <Badge tone="slate">{result.total} rows</Badge>
              {result.errorCount > 0 ? <Badge tone="rose">{result.errorCount} errors</Badge> : null}
            </div>
            {result.errors.length > 0 ? (
              <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-xs text-rose-600">
                {result.errors.map((row) => (
                  <li key={row.line}>
                    Row {row.line}: {row.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
