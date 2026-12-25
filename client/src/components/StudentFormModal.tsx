import { useEffect, useState } from 'react';
import { CalendarDays, Info } from 'lucide-react';
import { api, errorDetails } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { ClassHistoryRow, Student } from '../lib/types';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

interface FormState {
  registrationNo: string;
  name: string;
  fatherName: string;
  contact: string;
  admissionDate: string;
  classId: string;
  feeMethod: 'monthly' | 'class_day';
  monthlyFee: string;
  classDayRate: string;
  transportFee: string;
  transportEnabled: boolean;
  vanId: string;
  status: Student['status'];
  notes: string;
}

function toForm(student: Student | null, today: string): FormState {
  return {
    registrationNo: student?.registrationNo ?? '',
    name: student?.name ?? '',
    fatherName: student?.fatherName ?? '',
    contact: student?.contact ?? '',
    admissionDate: student?.admissionDate ?? today,
    classId: student?.classId ? String(student.classId) : '',
    feeMethod: student?.feeMethod ?? 'monthly',
    monthlyFee:
      student?.monthlyFeePaisa != null ? (student.monthlyFeePaisa / 100).toFixed(2) : '',
    classDayRate:
      student?.classDayRatePaisa != null ? (student.classDayRatePaisa / 100).toFixed(2) : '',
    transportFee:
      student?.transportFeePaisa != null ? (student.transportFeePaisa / 100).toFixed(2) : '',
    transportEnabled: Boolean(student?.transportEnabled),
    vanId: student?.vanId ? String(student.vanId) : '',
    status: student?.status ?? 'active',
    notes: student?.notes ?? '',
  };
}

export default function StudentFormModal({
  open,
  onClose,
  student,
  classHistory,
  onSaved,
  defaultClassId,
}: {
  open: boolean;
  onClose: () => void;
  student?: Student | null;
  classHistory?: ClassHistoryRow[];
  onSaved: (message: string) => void;
  defaultClassId?: number | null;
}) {
  const { bootstrap, user } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => toForm(null, bootstrap?.today ?? ''));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [registrationPreview, setRegistrationPreview] = useState<string | null>(null);
  const [registrationPreviewError, setRegistrationPreviewError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const next = toForm(student ?? null, bootstrap?.today ?? '');
    if (!student && defaultClassId) next.classId = String(defaultClassId);
    setForm(next);
    setError(null);
  }, [open, student, bootstrap?.today, defaultClassId]);

  useEffect(() => {
    if (!open || student) {
      setRegistrationPreview(null);
      setRegistrationPreviewError(null);
      return;
    }
    let cancelled = false;
    setRegistrationPreview(null);
    setRegistrationPreviewError(null);
    api<{ registrationNo: string }>('/students/next-registration-number')
      .then((result) => {
        if (!cancelled) setRegistrationPreview(result.registrationNo);
      })
      .catch(() => {
        if (!cancelled) setRegistrationPreviewError('The number will be assigned when you save.');
      });
    return () => {
      cancelled = true;
    };
  }, [open, student]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async () => {
    if (!form.classId || Number(form.classId) <= 0) {
      setError('Select a class before saving the student.');
      return;
    }
    setSaving(true);
    setError(null);
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      fatherName: form.fatherName.trim(),
      contact: form.contact.trim() || null,
      admissionDate: form.admissionDate,
      classId: Number(form.classId),
      ...(bootstrap?.tuitionFeeEnabled !== false ? {
        feeMethod: form.feeMethod,
        monthlyFee: form.monthlyFee.trim() || null,
        classDayRate: form.classDayRate.trim() || null,
      } : {}),
      transportFee: form.transportFee.trim() || null,
      transportEnabled: form.transportEnabled,
      vanId: form.transportEnabled && form.vanId ? Number(form.vanId) : null,
      status: form.status,
      notes: form.notes.trim() || null,
    };
    try {
      if (student) {
        await api(`/students/${student.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Student updated', `${form.name} was saved successfully.`);
        onSaved('Student updated');
      } else {
        const created = await api<{ student: { registration_no: string } }>('/students', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success('Student added', `${form.name} is registered as ${created.student.registration_no}.`);
        onSaved('Student added');
      }
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not save student', message);
    } finally {
      setSaving(false);
    }
  };

  const classChanged = Boolean(student && form.classId && Number(form.classId) !== student.classId);
  const currentClassEntry = [...(classHistory ?? [])].reverse().find((entry) => !entry.endDate);
  const previousClassEntry = [...(classHistory ?? [])]
    .filter((entry) => entry.endDate)
    .sort(
      (a, b) =>
        String(b.endDate).localeCompare(String(a.endDate)) ||
        String(b.startDate).localeCompare(String(a.startDate)),
    )[0];
  const isSameDayClassRevert = Boolean(
    classChanged &&
      user?.isSuperAdmin &&
      student &&
      bootstrap?.today &&
      currentClassEntry &&
      previousClassEntry &&
      currentClassEntry.classId === student.classId &&
      currentClassEntry.startDate === bootstrap.today &&
      previousClassEntry.endDate === bootstrap.today &&
      previousClassEntry.classId === Number(form.classId),
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={student ? 'Edit student' : 'Add student'}
      description={
        student
          ? `Update the profile for ${student.name}. Financial history is preserved.`
          : 'Register a new student and set their contribution method.'
      }
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            {student ? 'Save changes' : 'Add student'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
            {error}
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Registration number"
            hint={student
              ? 'Permanent student ID. It cannot be changed.'
              : registrationPreviewError ??
                'Assigned automatically from the previous registration. Unique and cannot be changed.'}
            htmlFor="reg-no"
          >
            <Input
              id="reg-no"
              value={student ? form.registrationNo : registrationPreview ?? 'Loading next number…'}
              readOnly
              className="bg-slate-50 text-slate-500"
              placeholder={student ? '' : 'Assigned automatically'}
              autoFocus={Boolean(student)}
            />
          </Field>
          <Field label="Admission date" required htmlFor="admission-date">
            <Input
              id="admission-date"
              type="date"
              value={form.admissionDate}
              max={bootstrap?.today}
              onChange={(event) => set('admissionDate', event.target.value)}
            />
          </Field>
          <Field label="Student name" required htmlFor="student-name">
            <Input
              id="student-name"
              value={form.name}
              onChange={(event) => set('name', event.target.value)}
              placeholder="Full name"
            />
          </Field>
          <Field label="Father's name (optional)" htmlFor="father-name">
            <Input
              id="father-name"
              value={form.fatherName}
              onChange={(event) => set('fatherName', event.target.value)}
              placeholder="Father's full name"
            />
          </Field>
          <Field label="Contact number" htmlFor="contact">
            <Input
              id="contact"
              value={form.contact}
              onChange={(event) => set('contact', event.target.value)}
              placeholder="03xx-xxxxxxx"
            />
          </Field>
          <Field label="Class" required htmlFor="class">
            <Select
              id="class"
              value={form.classId}
              onChange={(event) => set('classId', event.target.value)}
            >
              <option value="">Select a class…</option>
              {(bootstrap?.classes ?? [])
                .filter((klass) => klass.active || String(klass.id) === form.classId)
                .map((klass) => (
                  <option key={klass.id} value={klass.id}>
                    {klass.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Status" htmlFor="status">
            <Select
              id="status"
              value={form.status}
              onChange={(event) => set('status', event.target.value as Student['status'])}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="transferred">Transferred</option>
              <option value="graduated">Graduated</option>
              <option value="withdrawn">Withdrawn</option>
            </Select>
          </Field>
        </div>

        {classChanged ? (
          <div className="flex gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm leading-relaxed text-amber-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            {isSameDayClassRevert ? (
              <p>
                <strong>Super Admin revert:</strong> today&apos;s class change will be undone and{' '}
                {previousClassEntry?.className} will be restored as the current class period. Contribution
                obligations will be recalculated from that date.
              </p>
            ) : (
              <p>
                Changing the class creates a class history entry effective today. Contribution obligations will be
                recalculated from that date.
              </p>
            )}
          </div>
        ) : null}

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="mb-3 flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-semibold text-slate-800">{bootstrap?.tuitionFeeEnabled !== false ? 'Contribution method & override' : 'Transport settings'}</h3>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {bootstrap?.tuitionFeeEnabled !== false ? <>
            <Field label="Contribution method" htmlFor="contribution-method">
              <Select
                id="contribution-method"
                value={form.feeMethod}
                onChange={(event) => set('feeMethod', event.target.value as FormState['feeMethod'])}
              >
                <option value="monthly">Monthly contribution</option>
                <option value="class_day">Per class day</option>
              </Select>
            </Field>
            <Field
              label="Monthly contribution (Rs)"
              hint="Leave blank to use the class contribution structure."
              htmlFor="monthly-contribution"
            >
              <Input
                id="monthly-contribution"
                type="number"
                min="0"
                step="0.01"
                value={form.monthlyFee}
                onChange={(event) => set('monthlyFee', event.target.value)}
                disabled={form.feeMethod !== 'monthly'}
                placeholder="0.00"
              />
            </Field>
            <Field
              label="Class-day rate (Rs)"
              hint="Leave blank to use the class rate."
              htmlFor="class-day-rate"
            >
              <Input
                id="class-day-rate"
                type="number"
                min="0"
                step="0.01"
                value={form.classDayRate}
                onChange={(event) => set('classDayRate', event.target.value)}
                disabled={form.feeMethod !== 'class_day'}
                placeholder="0.00"
              />
            </Field>
            </> : null}
            <Field
              label="Transport contribution (Rs)"
              hint="Leave blank to use van / class contribution."
              htmlFor="transport-contribution"
            >
              <Input
                id="transport-contribution"
                type="number"
                min="0"
                step="0.01"
                value={form.transportFee}
                onChange={(event) => set('transportFee', event.target.value)}
                disabled={!form.transportEnabled}
                placeholder="0.00"
              />
            </Field>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.transportEnabled}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  setForm((current) => ({
                    ...current,
                    transportEnabled: enabled,
                    vanId: enabled ? current.vanId : '',
                  }));
                }}
                className="h-4 w-4 rounded border-slate-300"
              />
              Student uses transport (opt-in)
            </label>
            <Field label="Assigned van" htmlFor="student-van" className="!mb-0">
              <Select
                id="student-van"
                value={form.vanId}
                onChange={(event) => set('vanId', event.target.value)}
                disabled={!form.transportEnabled}
              >
                <option value="">No van selected</option>
                {(bootstrap?.vans ?? [])
                  .filter((van) => van.active || String(van.id) === form.vanId)
                  .map((van) => (
                    <option key={van.id} value={van.id}>
                      {van.code} — {van.name}
                      {van.monthlyFeePaisa > 0 ? ` (Rs ${(van.monthlyFeePaisa / 100).toFixed(0)}/mo)` : ''}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
        </div>

        <Field label="Notes" htmlFor="notes">
          <Textarea
            id="notes"
            value={form.notes}
            onChange={(event) => set('notes', event.target.value)}
            placeholder="Optional notes about this student…"
            maxLength={500}
          />
        </Field>
      </div>
    </Modal>
  );
}
