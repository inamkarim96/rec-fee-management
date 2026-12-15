import { useEffect, useState } from 'react';
import {
  CircleDollarSign,
  GraduationCap,
  Pencil,
  Plus,
  Trash2,
  UserRound,
} from 'lucide-react';
import { api, errorDetails, qs, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { monthLabel, toRupeesInput } from '../lib/format';
import type { contributionStructure } from '../lib/types';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  Modal,
  Money,
  Panel,
  Select,
  TableSkeleton,
  Textarea,
} from './ui';
import StudentPicker, { type StudentOption } from './StudentPicker';

export type contributionCategory = 'tuition' | 'transport' | 'other';
export type contributionScope = 'class' | 'student';

const CATEGORY_LABELS: Record<contributionCategory, string> = {
  tuition: 'Tuition',
  transport: 'Transport',
  other: 'Other',
};

const CATEGORY_TONES: Record<contributionCategory, 'indigo' | 'sky' | 'violet'> = {
  tuition: 'indigo',
  transport: 'sky',
  other: 'violet',
};

export default function contributionStructuresPanel({
  title = 'contribution structures',
  subtitle = 'Class-level defaults and student-level overrides. The most specific applicable entry wins.',
  fixedCategory,
  fixedScope,
  onlyAdjusted = false,
  onChanged,
}: {
  title?: string;
  subtitle?: string;
  fixedCategory?: contributionCategory;
  fixedScope?: contributionScope;
  onlyAdjusted?: boolean;
  onChanged?: () => void;
}) {
  const { bootstrap, has } = useAuth();
  const toast = useToast();
  const [category, setCategory] = useState<contributionCategory | 'all'>(fixedCategory ?? 'all');
  const [scope, setScope] = useState<contributionScope | 'all'>(fixedScope ?? 'all');
  const [editing, setEditing] = useState<contributionStructure | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleting, setDeleting] = useState<contributionStructure | null>(null);
  const [savingDelete, setSavingDelete] = useState(false);

  const structures = useApi<{ rows: contributionStructure[] }>(
    `/contributions/structures${qs({
      category: fixedCategory ?? (category === 'all' ? undefined : category),
      scope: fixedScope ?? (scope === 'all' ? undefined : scope),
    })}`,
    [category, scope, fixedCategory, fixedScope],
  );

  const canManage = has('contributions.manage');
  const rows = (structures.data?.rows ?? []).filter(
    (row) => !onlyAdjusted || row.isExempt || row.discountPaisa > 0,
  );

  const refresh = () => {
    structures.refetch();
    onChanged?.();
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setSavingDelete(true);
    try {
      await api(`/contributions/structures/${deleting.id}`, {
        method: 'DELETE',
        body: JSON.stringify({}),
      });
      toast.success('contribution structure removed', 'Obligations will be recalculated from the remaining configuration.');
      setDeleting(null);
      refresh();
    } catch (err) {
      toast.error('Could not remove contribution structure', errorDetails(err));
    } finally {
      setSavingDelete(false);
    }
  };

  return (
    <>
      <Panel
        title={title}
        subtitle={subtitle}
        noPadding
        action={
          <div className="flex flex-wrap items-center gap-2">
            {!fixedCategory ? (
              <Select
                value={category}
                onChange={(event) => setCategory(event.target.value as contributionCategory | 'all')}
                className="h-8 w-32 text-xs"
                aria-label="Filter by category"
              >
                <option value="all">All categories</option>
                <option value="tuition">Tuition</option>
                <option value="transport">Transport</option>
                <option value="other">Other</option>
              </Select>
            ) : null}
            {!fixedScope ? (
              <Select
                value={scope}
                onChange={(event) => setScope(event.target.value as contributionScope | 'all')}
                className="h-8 w-32 text-xs"
                aria-label="Filter by scope"
              >
                <option value="all">All targets</option>
                <option value="class">Class contributions</option>
                <option value="student">Student overrides</option>
              </Select>
            ) : null}
            {canManage ? (
              <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={openCreate}>
                Add
              </Button>
            ) : null}
          </div>
        }
      >
        {structures.loading && !structures.data ? (
          <TableSkeleton rows={6} cols={5} />
        ) : structures.error && !structures.data ? (
          <ErrorState message={structures.error} onRetry={structures.refetch} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CircleDollarSign}
            title="No contribution structures yet"
            description="Add a contribution structure to start generating monthly obligations for students."
            action={
              canManage ? (
                <Button variant="primary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
                  Add contribution structure
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="divide-y divide-slate-100 md:hidden">
              {rows.map((row) => (
                <div key={row.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${row.scope === 'class' ? 'bg-indigo-50 text-indigo-600' : 'bg-violet-50 text-violet-600'
                          }`}
                      >
                        {row.scope === 'class' ? <GraduationCap className="h-4 w-4" /> : <UserRound className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900">
                          {row.scope === 'class' ? row.className : row.studentName}
                        </p>
                        <p className="truncate text-[11px] text-slate-400">
                          {row.scope === 'class' ? 'Class contribution' : `Student override · ${row.registrationNo ?? '—'}`}
                        </p>
                      </div>
                    </div>
                    {canManage ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <IconButton
                          label="Edit contribution structure"
                          icon={Pencil}
                          variant="secondary"
                          onClick={() => {
                            setEditing(row);
                            setFormOpen(true);
                          }}
                        />
                        <IconButton
                          label="Delete contribution structure"
                          icon={Trash2}
                          variant="danger"
                          onClick={() => setDeleting(row)}
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge tone={CATEGORY_TONES[row.category]}>{CATEGORY_LABELS[row.category]}</Badge>
                    <Badge tone={row.method === 'class_day' ? 'violet' : 'indigo'}>
                      {row.method === 'class_day' ? 'Per class day' : 'Monthly'}
                    </Badge>
                    {row.isExempt ? <Badge tone="emerald">Full exemption</Badge> : null}
                  </div>

                  <div className="mt-2.5 flex items-end justify-between gap-3">
                    <div>
                      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">Amount</p>
                      <p className="text-sm font-semibold text-slate-900">
                        {row.isExempt ? (
                          <span className="text-emerald-600">Exempt</span>
                        ) : (
                          <>
                            <Money value={row.amountPaisa} />
                            <span className="text-[11px] font-normal text-slate-400">
                              {row.method === 'class_day' ? ' / day' : ' / month'}
                            </span>
                          </>
                        )}
                      </p>
                      {!row.isExempt && row.discountPaisa > 0 ? (
                        <p className="text-[11px] text-slate-500">
                          Discount <Money value={row.discountPaisa} muted />
                        </p>
                      ) : null}
                    </div>
                    <p className="text-right text-[11px] text-slate-500">
                      {monthLabel(row.effectiveFrom)}
                      <span className="block text-slate-400">
                        {row.effectiveTo ? `to ${monthLabel(row.effectiveTo)}` : 'ongoing'}
                      </span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="table-wrap hidden md:block">
              <table className="w-full">
                <thead className="thead">
                  <tr>
                    <th className="th">Applies to</th>
                    <th className="th">Category</th>
                    <th className="th">Method</th>
                    <th className="th text-right">Amount</th>
                    <th className="th text-right">Discount / Exempt</th>
                    <th className="th">Effective</th>
                    {canManage ? <th className="th text-right">Actions</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="tr">
                      <td className="td">
                        <div className="flex items-center gap-2">
                          <span
                            className={`flex h-8 w-8 items-center justify-center rounded-lg ${row.scope === 'class' ? 'bg-indigo-50 text-indigo-600' : 'bg-violet-50 text-violet-600'
                              }`}
                          >
                            {row.scope === 'class' ? <GraduationCap className="h-4 w-4" /> : <UserRound className="h-4 w-4" />}
                          </span>
                          <div>
                            <p className="font-medium text-slate-900">
                              {row.scope === 'class' ? row.className : row.studentName}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {row.scope === 'class' ? 'Class contribution' : `Student override · ${row.registrationNo ?? '—'}`}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="td">
                        <Badge tone={CATEGORY_TONES[row.category]}>{CATEGORY_LABELS[row.category]}</Badge>
                      </td>
                      <td className="td">
                        <Badge tone={row.method === 'class_day' ? 'violet' : 'indigo'}>
                          {row.method === 'class_day' ? 'Per class day' : 'Monthly'}
                        </Badge>
                      </td>
                      <td className="td text-right font-medium">
                        {row.isExempt ? (
                          <span className="text-xs font-semibold text-emerald-600">Exempt</span>
                        ) : (
                          <>
                            <Money value={row.amountPaisa} />
                            <span className="text-[11px] font-normal text-slate-400">
                              {row.method === 'class_day' ? ' / day' : ' / month'}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="td text-right text-xs text-slate-600">
                        {row.isExempt ? (
                          <Badge tone="emerald">Full exemption</Badge>
                        ) : row.discountPaisa > 0 ? (
                          <Money value={row.discountPaisa} muted />
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="td text-xs">
                        {monthLabel(row.effectiveFrom)}
                        {row.effectiveTo ? ` → ${monthLabel(row.effectiveTo)}` : ' → ongoing'}
                      </td>
                      {canManage ? (
                        <td className="td text-right">
                          <div className="flex items-center justify-end gap-1">
                            <IconButton
                              label="Edit contribution structure"
                              icon={Pencil}
                              variant="secondary"
                              onClick={() => {
                                setEditing(row);
                                setFormOpen(true);
                              }}
                            />
                            <IconButton
                              label="Delete contribution structure"
                              icon={Trash2}
                              variant="danger"
                              onClick={() => setDeleting(row)}
                            />
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>

      <contributionStructureModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        structure={editing}
        fixedCategory={fixedCategory}
        fixedScope={fixedScope}
        defaultPeriod={bootstrap?.currentPeriod ?? ''}
        onSaved={refresh}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        title="Delete contribution structure"
        description={
          <span>
            Remove the {deleting?.scope === 'class' ? 'class' : 'student'} structure for{' '}
            <strong>{deleting?.scope === 'class' ? deleting?.className : deleting?.studentName}</strong>? Existing
            obligations will be recalculated using the remaining contribution configuration.
          </span>
        }
        confirmLabel="Delete structure"
        tone="danger"
        loading={savingDelete}
      />
    </>
  );
}

export function contributionStructureModal({
  open,
  onClose,
  structure,
  fixedCategory,
  fixedScope,
  defaultClassId,
  defaultPeriod,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  structure: contributionStructure | null;
  fixedCategory?: contributionCategory;
  fixedScope?: contributionScope;
  defaultClassId?: number;
  defaultPeriod?: string;
  onSaved: () => void;
}) {
  const { bootstrap } = useAuth();
  const toast = useToast();
  const [scope, setScope] = useState<contributionScope>('class');
  const [classId, setClassId] = useState('');
  const [student, setStudent] = useState<StudentOption | null>(null);
  const [category, setCategory] = useState<contributionCategory>('tuition');
  const [method, setMethod] = useState<'monthly' | 'class_day'>('monthly');
  const [amount, setAmount] = useState('');
  const [discount, setDiscount] = useState('');
  const [isExempt, setIsExempt] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState(defaultPeriod ?? '');
  const [effectiveTo, setEffectiveTo] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setScope(structure?.scope ?? fixedScope ?? 'class');
    setClassId(String(structure?.classId ?? defaultClassId ?? ''));
    setStudent(
      structure?.scope === 'student' && structure.studentId
        ? {
          id: structure.studentId,
          registrationNo: structure.registrationNo ?? '',
          name: structure.studentName ?? '',
          fatherName: '',
          status: 'active',
          classId: null,
          className: null,
        }
        : null,
    );
    setCategory(structure?.category ?? fixedCategory ?? 'tuition');
    setMethod(structure?.method ?? 'monthly');
    setAmount(structure ? toRupeesInput(structure.amountPaisa) : '');
    setDiscount(structure && structure.discountPaisa > 0 ? toRupeesInput(structure.discountPaisa) : '');
    setIsExempt(Boolean(structure?.isExempt));
    setEffectiveFrom(structure?.effectiveFrom ?? defaultPeriod ?? '');
    setEffectiveTo(structure?.effectiveTo ?? '');
    setNote(structure?.note ?? '');
    setError(null);
  }, [open, structure, fixedScope, fixedCategory, defaultClassId, defaultPeriod]);

  const submit = async () => {
    if (!fixedScope && scope === 'class' && !classId) {
      setError('Select a class.');
      return;
    }
    if (!fixedScope && scope === 'student' && !student) {
      setError('Select a student.');
      return;
    }
    if (!isExempt && (!amount || Number(amount) <= 0)) {
      setError('Enter a contribution amount greater than zero, or mark the contribution as exempt.');
      return;
    }
    if (!isExempt && discount && Number(discount) > Number(amount)) {
      setError('Discount cannot exceed the contribution amount.');
      return;
    }
    if (!effectiveFrom) {
      setError('Select the effective-from month.');
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      scope,
      classId: scope === 'class' ? Number(classId) : null,
      studentId: scope === 'student' ? student?.id : null,
      category,
      method,
      amount: isExempt ? '0' : amount,
      discount: isExempt ? null : discount || null,
      isExempt,
      effectiveFrom,
      effectiveTo: effectiveTo || null,
      note: note.trim() || null,
    };
    try {
      if (structure) {
        await api(`/contributions/structures/${structure.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('contribution structure updated', 'Future obligations will use the new configuration.');
      } else {
        await api('/contributions/structures', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('contribution structure added', 'Obligations have been recalculated.');
      }
      onSaved();
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not save contribution structure', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={structure ? 'Edit contribution structure' : 'Add contribution structure'}
      description="Class contributions apply to all students; student entries override them. Historical obligations are preserved."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            {structure ? 'Save changes' : 'Add contribution structure'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {!fixedScope ? (
            <Field label="Applies to" htmlFor="contribution-scope">
              <Select
                id="contribution-scope"
                value={scope}
                onChange={(event) => setScope(event.target.value as contributionScope)}
              >
                <option value="class">Class (default)</option>
                <option value="student">Student (override)</option>
              </Select>
            </Field>
          ) : null}
          {scope === 'class' ? (
            <Field label="Class" required htmlFor="contribution-class">
              <Select id="contribution-class" value={classId} onChange={(event) => setClassId(event.target.value)}>
                <option value="">Select a class…</option>
                {(bootstrap?.classes ?? []).map((klass) => (
                  <option key={klass.id} value={klass.id}>
                    {klass.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="Student" required>
              <StudentPicker value={student} onChange={setStudent} />
            </Field>
          )}
          {!fixedCategory ? (
            <Field label="Category" htmlFor="contribution-category">
              <Select
                id="contribution-category"
                value={category}
                onChange={(event) => setCategory(event.target.value as contributionCategory)}
              >
                <option value="tuition">Tuition contribution</option>
                <option value="transport">Transport contribution</option>
                <option value="other">Other charge</option>
              </Select>
            </Field>
          ) : null}
          <Field label="Method" htmlFor="contribution-method">
            <Select
              id="contribution-method"
              value={method}
              disabled={isExempt}
              onChange={(event) => setMethod(event.target.value as 'monthly' | 'class_day')}
            >
              <option value="monthly">Monthly contribution</option>
              <option value="class_day">Per class day</option>
            </Select>
          </Field>
          <Field
            label={method === 'class_day' ? 'Rate per class day (Rs)' : 'Monthly contribution (Rs)'}
            required={!isExempt}
            htmlFor="contribution-amount"
          >
            <Input
              id="contribution-amount"
              type="number"
              min="0"
              step="0.01"
              value={amount}
              disabled={isExempt}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0.00"
            />
          </Field>
          <Field label="Discount (Rs)" hint="Applied to the tuition component first." htmlFor="contribution-discount">
            <Input
              id="contribution-discount"
              type="number"
              min="0"
              step="0.01"
              value={discount}
              disabled={isExempt}
              onChange={(event) => setDiscount(event.target.value)}
              placeholder="0.00"
            />
          </Field>
          <Field label="Effective from" required htmlFor="contribution-from">
            <Input
              id="contribution-from"
              type="month"
              value={effectiveFrom}
              onChange={(event) => setEffectiveFrom(event.target.value)}
            />
          </Field>
          <Field label="Effective to" hint="Leave blank for ongoing." htmlFor="contribution-to">
            <Input
              id="contribution-to"
              type="month"
              value={effectiveTo}
              min={effectiveFrom}
              onChange={(event) => setEffectiveTo(event.target.value)}
            />
          </Field>
        </div>

        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={isExempt}
            onChange={(event) => setIsExempt(event.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300"
          />
          <span>
            Full exemption
            <span className="block text-xs text-slate-500">No contribution is charged for this category and period.</span>
          </span>
        </label>

        <Field label="Note" error={error} htmlFor="contribution-note">
          <Textarea
            id="contribution-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Reason for the contribution, discount or exemption…"
          />
        </Field>
      </div>
    </Modal>
  );
}
