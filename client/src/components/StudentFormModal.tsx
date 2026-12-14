import { useEffect, useState } from 'react';
import { CalendarDays, Info } from 'lucide-react';
import { api, errorDetails } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { Student } from '../lib/types';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

interface FormState {
  registrationNo: string;
  name: string;
  fatherName: string;
  contact: string;
  admissionDate: string;
  classId: string;
  ContributionMethod: 'monthly' | 'class_day';
  monthlyContribution: string;
  classDayRate: string;
  transportContribution: string;
  transportEnabled: boolean;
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
    ContributionMethod: student?.ContributionMethod ?? 'monthly',
    monthlyContribution:
      student?.monthlyContributionPaisa != null ? (student.monthlyContributionPaisa / 100).toFixed(2) : '',
    classDayRate:
      student?.classDayRatePaisa != null ? (student.classDayRatePaisa / 100).toFixed(2) : '',
    transportContribution:
      student?.transportContributionPaisa != null ? (student.transportContributionPaisa / 100).toFixed(2) : '',
    transportEnabled: Boolean(student?.transportEnabled),
    status: student?.status ?? 'active',
    notes: student?.notes ?? '',
  };
}

export default function StudentFormModal({
  open,
  onClose,
  student,
  onSaved,
  defaultClassId,
}: {
  open: boolean;
  onClose: () => void;
  student?: Student | null;
  onSaved: (message: string) => void;
  defaultClassId?: number | null;
}) {
  const { bootstrap } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => toForm(null, bootstrap?.today ?? ''));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const next = toForm(student ?? null, bootstrap?.today ?? '');
    if (!student && defaultClassId) next.classId = String(defaultClassId);
    setForm(next);
    setError(null);
  }, [open, student, bootstrap?.today, defaultClassId]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async () => {
    setSaving(true);
    setError(null);
    const payload: Record<string, unknown> = {
      registrationNo: form.registrationNo.trim(),
      name: form.name.trim(),
      fatherName: form.fatherName.trim(),
      contact: form.contact.trim() || null,
      admissionDate: form.admissionDate,
      classId: Number(form.classId),
      ContributionMethod: form.ContributionMethod,
      monthlyContribution: form.monthlyContribution.trim() || null,
      classDayRate: form.classDayRate.trim() || null,
      transportContribution: form.transportContribution.trim() || null,
      transportEnabled: form.transportEnabled,
      status: form.status,
      notes: form.notes.trim() || null,
    };
    try {
      if (student) {
        await api(`/students/${student.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Student updated', `${form.name} was saved successfully.`);
        onSaved('Student updated');
      } else {
        await api('/students', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Student added', `${form.name} is now registered.`);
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

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={student ? 'Edit student' : 'Add student'}
      description={
        student
          ? `Update the profile for ${student.name}. Financial history is preserved.`
          : 'Register a new student and set their Contribution method.'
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
          <Field label="Registration number" required htmlFor="reg-no">
            <Input
              id="reg-no"
              value={form.registrationNo}
              onChange={(event) => set('registrationNo', event.target.value)}
              placeholder="e.g. REC-2026-001"
              autoFocus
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
          <Field label="Father's name" required htmlFor="father-name">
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
          <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-800">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Changing the class creates a class history entry effective today. Contribution obligations will be
              recalculated from that date.
            </p>
          </div>
        ) : null}

        <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <div className="mb-3 flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-semibold text-slate-800">Contribution method & override</h3>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Contribution method" htmlFor="Contribution-method">
              <Select
                id="Contribution-method"
                value={form.ContributionMethod}
                onChange={(event) => set('ContributionMethod', event.target.value as FormState['ContributionMethod'])}
              >
                <option value="monthly">Monthly Contribution</option>
                <option value="class_day">Per class day</option>
              </Select>
            </Field>
            <Field
              label="Monthly Contribution (Rs)"
              hint="Leave blank to use the class Contribution structure."
              htmlFor="monthly-Contribution"
            >
              <Input
                id="monthly-Contribution"
                type="number"
                min="0"
                step="0.01"
                value={form.monthlyContribution}
                onChange={(event) => set('monthlyContribution', event.target.value)}
                disabled={form.ContributionMethod !== 'monthly'}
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
                disabled={form.ContributionMethod !== 'class_day'}
                placeholder="0.00"
              />
            </Field>
            <Field
              label="Transport Contribution (Rs)"
              hint="Leave blank to use the class Transport Contribution."
              htmlFor="transport-Contribution"
            >
              <Input
                id="transport-Contribution"
                type="number"
                min="0"
                step="0.01"
                value={form.transportContribution}
                onChange={(event) => set('transportContribution', event.target.value)}
                disabled={!form.transportEnabled}
                placeholder="0.00"
              />
            </Field>
          </div>
          <label className="mt-3 flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.transportEnabled}
              onChange={(event) => set('transportEnabled', event.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Student uses transport (Transport Contribution applies)
          </label>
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
