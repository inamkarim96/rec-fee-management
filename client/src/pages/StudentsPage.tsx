import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bus,
  ChevronRight,
  Download,
  Eye,
  GraduationCap,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserRound,
  UserX,
  Users,
  Wallet,
} from 'lucide-react';
import { apiClient, errorDetails, qs, useApi, useDebounced } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, formatMoney, statusLabel } from '../lib/format';
import type { Paged, Student } from '../lib/types';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  FilterChip,
  IconButton,
  Input,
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
import ExportButtons from '../components/ExportButtons';

function studentInitials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

function studentColumns({
  transportOnly,
  canManage,
  canCollect,
  onEdit,
  onChangeStatus,
  onArchive,
}: {
  transportOnly: boolean;
  canManage: boolean;
  canCollect: boolean;
  onEdit: (student: Student) => void;
  onChangeStatus: (student: Student) => void;
  onArchive: (student: Student) => void;
}): DataTableColumn<Student>[] {
  return [
    {
      key: 'student',
      header: 'Student',
      primary: true,
      cell: (student) => (
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-primary/15 bg-primary-soft text-sm font-semibold text-primary">
            {studentInitials(student.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{student.name}</p>
            <p className="truncate text-sm text-muted">
              {student.registrationNo} · s/o {student.fatherName}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'class',
      header: 'Class',
      cell: (student) => (
        <span className="inline-flex items-center gap-1.5 text-slate-700">
          <GraduationCap className="h-3.5 w-3.5 text-slate-400" />
          {student.className ?? 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'method',
      header: transportOnly ? 'Transport' : 'Contribution method',
      showFrom: 'lg',
      cell: (student) =>
        transportOnly ? (
          <div className="flex flex-col items-start">
            <Badge tone={student.vanName ? 'sky' : 'emerald'}>
              {student.vanName ? 'Van' : 'Transport'}
            </Badge>
            <span className="mt-1 text-sm text-muted">
              {student.vanName
                ? `${student.vanCode ? `${student.vanCode} · ` : ''}${student.vanName}`
                : student.transportFeePaisa != null
                  ? `${formatMoney(student.transportFeePaisa)} / month`
                  : 'Default transport rate'}
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-start">
            <Badge tone={student.feeMethod === 'class_day' ? 'violet' : 'slate'}>
              {student.feeMethod === 'class_day' ? 'Per class day' : 'Monthly'}
            </Badge>
            <span className="mt-1 text-sm text-muted">
              {student.feeMethod === 'class_day'
                ? student.classDayRatePaisa != null
                  ? `${formatMoney(student.classDayRatePaisa)} / day`
                  : 'Class rate'
                : student.monthlyFeePaisa != null
                  ? `${formatMoney(student.monthlyFeePaisa)} / month`
                  : 'Class contribution'}
            </span>
          </div>
        ),
    },
    {
      key: 'expected',
      header: 'Expected',
      align: 'right',
      cell: (student) => <Money value={student.expectedPaisa ?? 0} muted />,
    },
    {
      key: 'paid',
      header: 'Paid',
      align: 'right',
      highlight: true,
      cell: (student) => <Money value={student.paidPaisa ?? 0} />,
    },
    {
      key: 'outstanding',
      header: 'Outstanding',
      align: 'right',
      cell: (student) =>
        student.outstandingPaisa ? (
          <Money value={student.outstandingPaisa} tone="negative" className="font-medium" />
        ) : student.overpaidPaisa ? (
          <span className="font-medium">
            <span className="text-emerald-700">+</span>
            <Money value={student.overpaidPaisa} tone="positive" />
          </span>
        ) : (
          <span className="text-slate-500">—</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (student) => (
        <div className="flex flex-col items-start gap-1">
          <StatusBadge status={student.feeStatus ?? 'NO_DUES'} />
          {student.status !== 'active' ? (
            <span className="text-sm font-medium text-muted">
              {statusLabel(student.status)}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      sticky: true,
      cell: (student) => (
        <div
          className="flex items-center justify-end gap-1"
          onClick={(event) => event.stopPropagation()}
        >
          {canCollect ? (
            <Link to={`/collect?studentId=${student.id}`}>
              <Button size="sm" variant="primary" icon={<Wallet className="h-4 w-4" />}>
                Collect fee
              </Button>
            </Link>
          ) : null}
          <Link
            to={`/students/${student.id}`}
            aria-label={`View ${student.name}`}
            title="View student"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 hover:text-ink"
          >
            <Eye className="h-5 w-5" />
          </Link>
          {canManage ? (
            <>
              <IconButton
                label="Edit student"
                icon={Pencil}
                variant="secondary"
                onClick={() => onEdit(student)}
              />
              <IconButton
                label={student.status === 'active' ? 'Change student status' : 'Reactivate student'}
                icon={student.status === 'active' ? UserX : RotateCcw}
                variant={student.status === 'active' ? 'danger' : 'success'}
                onClick={() => onChangeStatus(student)}
              />
              {student.status === 'active' ? (
                <IconButton
                  label="Remove student from active list"
                  icon={Trash2}
                  variant="danger"
                  onClick={() => onArchive(student)}
                />
              ) : null}
            </>
          ) : null}
        </div>
      ),
    },
  ];
}

function StudentCard({
  student,
  transportOnly,
  canManage,
  canCollect,
  onEdit,
  onNavigate,
  onChangeStatus,
  onArchive,
}: {
  student: Student;
  transportOnly: boolean;
  canManage: boolean;
  canCollect: boolean;
  onEdit: (student: Student) => void;
  onNavigate: (student: Student) => void;
  onChangeStatus: (student: Student) => void;
  onArchive: (student: Student) => void;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onNavigate(student);
        }
      }}
      className="flex items-start gap-3"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-primary/15 bg-primary-soft text-sm font-semibold text-primary">
        {studentInitials(student.name)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-ink">{student.name}</p>
            <p className="truncate text-sm text-muted">
              {student.registrationNo} · s/o {student.fatherName}
            </p>
          </div>
          <StatusBadge status={student.feeStatus ?? 'NO_DUES'} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <GraduationCap className="h-4 w-4 text-slate-500" />
            {student.className ?? 'Unassigned'}
          </span>
          {transportOnly ? (
            <span className="inline-flex items-center gap-1.5 text-sky-700">
              <Bus className="h-4 w-4" />
              {student.vanName
                ? `${student.vanCode ? `${student.vanCode} · ` : ''}${student.vanName}`
                : 'Transport'}
            </span>
          ) : null}
          <span>
            Paid{' '}
            <span className="font-medium text-slate-700">
              <Money value={student.paidPaisa ?? 0} />
            </span>
          </span>
          {student.outstandingPaisa ? (
            <span className="font-medium text-due">
              Due <Money value={student.outstandingPaisa} tone="negative" />
            </span>
          ) : student.overpaidPaisa ? (
            <span className="font-medium text-emerald-700">
              +<Money value={student.overpaidPaisa} tone="positive" /> credit
            </span>
          ) : (
            <span className="text-emerald-700">Clear</span>
          )}
        </div>
        {canCollect ? (
          <div className="mt-3">
            <Link
              to={`/collect?studentId=${student.id}`}
              onClick={(event) => event.stopPropagation()}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition hover:bg-primary-hover sm:w-auto"
            >
              <Wallet className="h-5 w-5" /> Collect fee
            </Link>
          </div>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col items-center gap-2">
        {canManage ? (
          <>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onEdit(student);
              }}
              className="flex h-12 w-12 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 active:bg-slate-100"
              aria-label={`Edit ${student.name}`}
            >
              <Pencil className="h-5 w-5" />
            </button>
            {student.status === 'active' ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onArchive(student);
                }}
                className="flex h-12 w-12 items-center justify-center rounded-xl text-rose-600 transition hover:bg-rose-50 active:bg-rose-50"
                aria-label={`Remove ${student.name} from active students`}
              >
                <Trash2 className="h-5 w-5" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onChangeStatus(student);
              }}
              className={`flex h-12 w-12 items-center justify-center rounded-xl transition hover:bg-slate-100 active:bg-slate-100 ${student.status === 'active' ? 'text-rose-600' : 'text-emerald-700'}`}
              aria-label={
                student.status === 'active'
                  ? `Deactivate ${student.name}`
                  : `Reactivate ${student.name}`
              }
            >
              {student.status === 'active' ? (
                <UserX className="h-5 w-5" />
              ) : (
                <RotateCcw className="h-5 w-5" />
              )}
            </button>
          </>
        ) : null}
        <ChevronRight className="h-5 w-5 text-slate-400" />
      </div>
    </div>
  );
}

export default function StudentsPage({
  transportOnly = false,
}: {
  transportOnly?: boolean;
} = {}) {
  const { bootstrap, has } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);
  const [classId, setClassId] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [status, setStatus] = useState('active');
  const [transportFilter, setTransportFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [statusStudent, setStatusStudent] = useState<Student | null>(null);
  const [archivingStudent, setArchivingStudent] = useState<Student | null>(null);
  const [archiving, setArchiving] = useState(false);

  const activeFilters = [sessionId, classId, status !== 'active' ? status : '',
    !transportOnly && transportFilter !== 'all' ? transportFilter : ''].filter(Boolean).length;

  const resetFilters = () => {
    setSessionId('');
    setClassId('');
    setStatus('active');
    setTransportFilter('all');
    setPage(1);
  };

  useEffect(() => {
    setPage(1);
  }, [debounced, classId, status, sessionId, transportFilter]);

  const { data, loading, error, refetch } = useApi<Paged<Student>>(
    `/students${qs({
      search: debounced,
      classId,
      sessionId,
      status,
      page,
      pageSize: 20,
      transportOnly: transportOnly ? 1 : undefined,
      transport: transportOnly || transportFilter === 'all' ? undefined : transportFilter,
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

  const archiveStudent = async () => {
    if (!archivingStudent) return;
    setArchiving(true);
    try {
      await apiClient.delete(`/students/${archivingStudent.id}`);
      toast.success('Student removed from active list', 'Contribution and payment history is preserved. Reactivate the student from the status filter if needed.');
      setArchivingStudent(null);
      refetch();
    } catch (err) {
      toast.error('Could not remove student', errorDetails(err));
    } finally {
      setArchiving(false);
    }
  };

  const rows = data?.rows ?? [];

  return (
    <div className="pb-24 md:pb-0">
      <PageHeader
        eyebrow="Students"
        title={transportOnly ? 'Transport Students' : 'Students'}
        subtitle={
          transportOnly
            ? 'Students who use transport, with their van and monthly transport contribution.'
            : "Search, manage and review every student's contribution position."
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ExportButtons
              path="/reports/students"
              params={{
                search: debounced, classId, sessionId, status, transportOnly: transportOnly ? 1 : undefined,
                transport: transportOnly || transportFilter === 'all' ? undefined : transportFilter
              }}
              filename={transportOnly ? 'transport-students' : 'student-directory'}
              compact
            />
            {has('students.manage') ? <>
              <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => setImportOpen(true)}>
                Import
              </Button>
              <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                Add student
              </Button>
            </> : null}
          </div>
        }
      />

      <div className="card mb-4 p-4">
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
          <div className="mt-3 flex flex-wrap items-center gap-2 md:hidden">
            {sessionId ? (
              <FilterChip
                label={
                  (bootstrap?.sessions ?? []).find((s) => String(s.id) === sessionId)?.name ??
                  'Session'
                }
                onClear={() => setSessionId('')}
              />
            ) : null}
            {classId ? (
              <FilterChip
                label={
                  (bootstrap?.classes ?? []).find((k) => String(k.id) === classId)?.name ?? 'Class'
                }
                onClear={() => setClassId('')}
              />
            ) : null}
            {status !== 'active' ? (
              <FilterChip label={statusLabel(status)} onClear={() => setStatus('active')} />
            ) : null}
            {!transportOnly && transportFilter !== 'all' ? (
              <FilterChip
                label={transportFilter === 'used' ? 'Using transport' : 'No transport'}
                onClear={() => setTransportFilter('all')}
              />
            ) : null}
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-12 items-center px-2 text-sm font-semibold text-primary hover:underline"
            >
              Clear all
            </button>
          </div>
        ) : null}

        <div
          className={`hidden gap-3 md:grid md:grid-cols-2 ${
            transportOnly ? 'xl:grid-cols-4' : 'xl:grid-cols-5'
          }`}
        >
          <Field
            label="Search students"
            className="min-w-0 md:col-span-2 xl:col-span-1"
            htmlFor="students-search"
          >
            <SearchInput
              id="students-search"
              value={search}
              onChange={setSearch}
              placeholder="Name, reg. no, father or contact…"
              className="min-w-0"
            />
          </Field>
          <Field label="Academic session" className="min-w-0" htmlFor="students-session">
            <Select
              id="students-session"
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
          <Field label="Class" className="min-w-0" htmlFor="students-class">
            <Select
              id="students-class"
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
          <Field label="Status" className="min-w-0" htmlFor="students-status">
            <Select
              id="students-status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              aria-label="Filter by status"
            >
              <option value="active">Active</option>
              <option value="all">All statuses</option>
              <option value="inactive">Inactive</option>
              <option value="transferred">Transferred</option>
              <option value="graduated">Graduated</option>
              <option value="withdrawn">Withdrawn</option>
            </Select>
          </Field>
          {!transportOnly ? (
            <Field label="Transport" className="min-w-0" htmlFor="students-transport">
              <Select
                id="students-transport"
                value={transportFilter}
                onChange={(event) => setTransportFilter(event.target.value)}
                aria-label="Filter by transport"
              >
                <option value="all">All</option>
                <option value="used">Using transport</option>
                <option value="none">No transport</option>
              </Select>
            </Field>
          ) : null}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2" aria-live="polite">
        <p className="text-sm text-muted">
          {status === 'active'
            ? 'Showing active students'
            : 'Showing students matching the selected status'}
          .
          {transportOnly
            ? ' Only students using transport appear here.'
            : ' Transport is optional and managed separately.'}
        </p>
        {data ? (
          <span className="rounded-full bg-primary-soft px-3.5 py-1 text-sm font-semibold text-primary">
            {data.total.toLocaleString()} {data.total === 1 ? 'student' : 'students'} found
          </span>
        ) : null}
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
              search || classId || status !== 'active'
                ? 'Try adjusting your filters or search term.'
                : transportOnly
                  ? 'Mark a student as using transport in their profile to list them here.'
                  : 'No active students are listed. Change the status filter to review other students.'
            }
            action={
              has('students.manage') && !search && !classId && !sessionId && status === 'active' ? (
                <Button variant="primary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                  Add student
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <DataTable
              rows={rows}
              rowKey={(student) => student.id}
              columns={studentColumns({
                transportOnly,
                canManage: has('students.manage'),
                canCollect: has('payments.create'),
                onEdit: openEdit,
                onChangeStatus: setStatusStudent,
                onArchive: setArchivingStudent,
              }).filter(
                (column) =>
                  column.key !== 'method' ||
                  transportOnly ||
                  bootstrap?.tuitionFeeEnabled !== false,
              )}
              renderCard={(student) => (
                <StudentCard
                  student={student}
                  transportOnly={transportOnly}
                  canManage={has('students.manage')}
                  canCollect={has('payments.create')}
                  onEdit={openEdit}
                  onNavigate={(item) => navigate(`/students/${item.id}`)}
                  onChangeStatus={setStatusStudent}
                  onArchive={setArchivingStudent}
                />
              )}
              onRowClick={(student) => navigate(`/students/${student.id}`)}
            />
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

      <p className="mt-3 text-sm text-muted">
        Showing contribution position as of today. Outstanding is calculated from all contribution obligations.
        {data ? ` Last updated ${formatDate(bootstrap?.today ?? '')}.` : ''}
      </p>

      {has('students.manage') ? (
        <button
          type="button"
          onClick={openCreate}
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-lg shadow-primary/30 transition active:scale-95 md:hidden"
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
              <option value="active">Active</option>
              <option value="all">All statuses</option>
              <option value="inactive">Inactive</option>
              <option value="transferred">Transferred</option>
              <option value="graduated">Graduated</option>
              <option value="withdrawn">Withdrawn</option>
            </Select>
          </Field>
          {!transportOnly && (
            <Field label="Transport" htmlFor="filter-transport">
              <Select id="filter-transport" value={transportFilter}
                onChange={(event) => setTransportFilter(event.target.value)}>
                <option value="all">All students</option>
                <option value="used">Using transport</option>
                <option value="none">No transport</option>
              </Select>
            </Field>
          )}
        </div>
      </Modal>

      <StudentFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        student={editing}
        onSaved={() => refetch()}
      />

      <StudentStatusModal
        student={statusStudent}
        today={bootstrap?.today ?? ''}
        onClose={() => setStatusStudent(null)}
        onSaved={() => {
          setStatusStudent(null);
          refetch();
        }}
        onError={(message) => toast.error('Could not update student', message)}
      />

      <ConfirmDialog
        open={Boolean(archivingStudent)}
        onClose={() => setArchivingStudent(null)}
        onConfirm={() => void archiveStudent()}
        title="Remove student from active list?"
        description={
          archivingStudent ? (
            <>
              <strong>{archivingStudent.name}</strong> ({archivingStudent.registrationNo}) will be marked inactive.
              All contribution, receipt, and payment history is retained. You can reactivate this student later.
            </>
          ) : null
        }
        confirmLabel="Remove student"
        tone="danger"
        loading={archiving}
      />

      <ImportStudentsModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => refetch()}
      />
    </div>
  );
}

function StudentStatusModal({
  student,
  today,
  onClose,
  onSaved,
  onError,
}: {
  student: Student | null;
  today: string;
  onClose: () => void;
  onSaved: () => void;
  onError: (message: string) => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState('inactive');
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!student) return;
    setStatus(student.status === 'active' ? 'inactive' : 'active');
    setDate(today);
    setReason('');
    setError(null);
  }, [student, today]);

  const save = async () => {
    if (!student) return;
    if (reason.trim().length < 3) {
      setError('Enter a reason with at least 3 characters.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiClient.post(`/students/${student.id}/status`, { status, date, reason: reason.trim() });
      toast.success('Student status updated', `${student.name} is now ${statusLabel(status)}.`);
      onSaved();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      onError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(student)}
      onClose={onClose}
      title={status === 'active' ? 'Reactivate student' : 'Deactivate student'}
      description="This changes the student's active status and preserves all contribution and payment history. You can reactivate them later."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant={status === 'active' ? 'success' : 'danger'} onClick={save} loading={saving}>
            {status === 'active' ? 'Reactivate' : 'Deactivate'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Student">
          <Input value={student ? `${student.name} · ${student.registrationNo}` : ''} readOnly />
        </Field>
        <Field label="New status" required htmlFor="student-list-status">
          <Select id="student-list-status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="transferred">Transferred</option>
            <option value="graduated">Graduated</option>
            <option value="withdrawn">Withdrawn</option>
          </Select>
        </Field>
        <Field label="Effective date" required htmlFor="student-list-status-date">
          <Input id="student-list-status-date" type="date" value={date} max={today} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Reason" required error={error} htmlFor="student-list-status-reason">
          <Input id="student-list-status-reason" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Enter reason for this status change" />
        </Field>
      </div>
    </Modal>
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
  const { bootstrap } = useAuth();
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
    const tuitionEnabled = bootstrap?.tuitionFeeEnabled !== false;
    const rows = [
      ['Registration No', 'Student Name', "Father's Name", 'Class', 'Admission Date', 'Contact', ...(tuitionEnabled ? ['Monthly Contribution'] : []), 'Transport Contribution', 'Transport Enabled', 'Status'],
      ['STU105', 'Example Student', 'Example Father', 'Class 1', '2027-01-05', '0300-0000000', ...(tuitionEnabled ? ['500'] : []), '200', 'yes', 'active'],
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
          <p className="text-sm text-muted">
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
          className="flex min-h-12 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line bg-slate-50 px-4 py-8 text-center transition hover:border-primary/50 hover:bg-primary-soft"
        >
          <Upload className="h-6 w-6 text-slate-500" />
          <span className="text-sm font-medium text-slate-700">
            {file ? file.name : 'Click to choose a .csv or .xlsx file'}
          </span>
          <span className="text-sm text-muted">Maximum file size 10 MB</span>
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
              <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto text-sm text-rose-600">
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
