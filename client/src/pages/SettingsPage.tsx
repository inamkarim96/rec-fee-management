import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bus,
  CalendarRange,
  CheckCircle2,
  CircleDollarSign,
  GraduationCap,
  Info,
  Lock,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RefreshCw,
  Save,
  Settings2,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api, errorDetails, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatDate, formatDateTime, monthLabel } from '../lib/format';
import type { AcademicSession, ClassInfo, PaymentMethodConfig, PermissionInfo, VanInfo } from '../lib/types';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  InfoRow,
  Input,
  Modal,
  Money,
  PageHeader,
  PageLoader,
  Panel,
  Select,
  StatCard,
  StatusBadge,
  TableSkeleton,
  Tabs,
  Textarea,
} from '../components/ui';
import ContributionStructuresPanel from '../components/ContributionStructuresPanel';

interface SettingsShape {
  org_name: string;
  currency: string;
  receipt_prefix: string;
  transaction_prefix: string;
  address_line: string;
  contact_line: string;
  report_footer: string;
  default_tuition_fee_paisa: number;
  default_transport_fee_paisa: number;
  proration_policy: string;
  auto_generate_obligations: string;
  payment_methods?: PaymentMethodConfig[];
  default_payment_method?: string;
}

const FALLBACK_PAYMENT_METHODS: PaymentMethodConfig[] = [
  { value: 'cash', label: 'Cash', active: true },
  { value: 'bank', label: 'Bank Transfer', active: true },
  { value: 'easypaisa', label: 'EasyPaisa', active: false },
  { value: 'online', label: 'Online', active: true },
  { value: 'other', label: 'Other', active: true },
];

interface GenerationRun {
  id: number;
  period: string;
  sessionId: number | null;
  sessionName: string | null;
  students: number;
  obligations: number;
  totalPaisa: number;
  generatedByName: string | null;
  createdAt: string;
  notes: string | null;
}

type SettingsTab =
  | 'general'
  | 'sessions'
  | 'classes'
  | 'promotion'
  | 'tuition'
  | 'transport'
  | 'individual'
  | 'discounts'
  | 'generation'
  | 'permissions';

const TABS: { key: SettingsTab; label: string }[] = [
  { key: 'general', label: 'General' },
  { key: 'sessions', label: 'Academic sessions' },
  { key: 'classes', label: 'Classes' },
  { key: 'promotion', label: 'Promotion' },
  { key: 'tuition', label: 'Tuition contributions' },
  { key: 'transport', label: 'Transport contributions' },
  { key: 'individual', label: 'Student contributions' },
  { key: 'discounts', label: 'Discounts & exemptions' },
  { key: 'generation', label: 'Monthly generation' },
  { key: 'permissions', label: 'Permissions' },
];

export default function SettingsPage() {
  const { refreshBootstrap } = useAuth();
  const [tab, setTab] = useState<SettingsTab>('general');
  const { data, loading, error, refetch } = useApi<{ settings: SettingsShape }>('/settings');

  const saved = async () => {
    await refreshBootstrap();
    refetch();
  };

  if (loading && !data) return <PageLoader label="Loading settings…" />;
  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return null;

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Settings"
        subtitle="Configure organization identity, academic sessions, classes, promotion rules and every contribution category."
      />

      <div className="mb-5">
        <Tabs items={TABS} value={tab} onChange={setTab} />
      </div>

      {tab === 'general' ? <GeneralTab settings={data.settings} onSaved={saved} /> : null}
      {tab === 'sessions' ? <SessionsTab /> : null}
      {tab === 'classes' ? <ClassesTab /> : null}
      {tab === 'promotion' ? <PromotionTab /> : null}
      {tab === 'tuition' ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs leading-relaxed text-indigo-800">
            Class-level tuition contributions apply to every student in the class. Student overrides take priority, and the
            institution default applies when neither is configured. Changes only affect obligations from the chosen
            effective month onwards.
          </div>
          <ContributionStructuresPanel
            fixedCategory="tuition"
            title="Tuition contribution structures"
            subtitle="Monthly or per-class-day tuition contributions by class, with optional student overrides."
          />
        </div>
      ) : null}
      {tab === 'transport' ? (
        <div className="space-y-5">
          <div className="rounded-xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-xs leading-relaxed text-sky-800">
            Transport applies <strong>only</strong> to students who opt into transport. Students who do not use transport
            are charged Rs 0 and are excluded from transport totals. Configure your 5–6+ school vans below so each van&apos;s
            monthly collection is tracked on the Dashboard (excluded from downloadable PDF/Excel reports).
          </div>
          <VansPanel onSaved={saved} />
          <ContributionStructuresPanel
            fixedCategory="transport"
            title="Transport contribution structures"
            subtitle="Per-class or per-student transport contributions and exemptions."
          />
        </div>
      ) : null}
      {tab === 'individual' ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-violet-100 bg-violet-50/60 px-4 py-3 text-xs leading-relaxed text-violet-800">
            Student-level structures override class and institution defaults. Use them for special contributions, partial
            discounts or full exemptions, and set an effective period with a remark.
          </div>
          <ContributionStructuresPanel
            fixedScope="student"
            title="Individual student contribution overrides"
            subtitle="Every student-specific contribution, discount or exemption across all categories."
          />
        </div>
      ) : null}
      {tab === 'discounts' ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-100 bg-amber-50/60 px-4 py-3 text-xs leading-relaxed text-amber-800">
            Discounts reduce the tuition component first, then any remaining balance. Full exemptions charge nothing for
            that category. Every change is recorded in the audit log.
          </div>
          <ContributionStructuresPanel
            onlyAdjusted
            title="Discounts & exemptions"
            subtitle="Structures with a discount amount or a full exemption."
          />
        </div>
      ) : null}
      {tab === 'generation' ? <GenerationTab /> : null}
      {tab === 'permissions' ? <PermissionsTab /> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* General                                                                    */
/* -------------------------------------------------------------------------- */

function GeneralTab({ settings, onSaved }: { settings: SettingsShape; onSaved: () => Promise<void> | void }) {
  const toast = useToast();
  const [form, setForm] = useState<SettingsShape>(settings);
  const [newMethodLabel, setNewMethodLabel] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => setForm(settings), [settings]);

  const set = <K extends keyof SettingsShape>(key: K, value: SettingsShape[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const methodsList = form.payment_methods?.length ? form.payment_methods : FALLBACK_PAYMENT_METHODS;
  const activeMethodOptions = methodsList.filter((m) => m.active);

  const toggleMethod = (value: string) => {
    const target = methodsList.find((m) => m.value === value);
    if (!target) return;
    if (target.active && activeMethodOptions.length <= 1) {
      toast.error('Cannot disable', 'At least one active payment method is required.');
      return;
    }
    const updated = methodsList.map((m) => (m.value === value ? { ...m, active: !m.active } : m));
    const nextActive = updated.filter((m) => m.active);
    const nextDefault =
      nextActive.some((m) => m.value === form.default_payment_method)
        ? form.default_payment_method
        : nextActive[0]?.value ?? 'cash';
    setForm((current) => ({
      ...current,
      payment_methods: updated,
      default_payment_method: nextDefault,
    }));
  };

  const renameMethod = (value: string, label: string) => {
    setForm((current) => ({
      ...current,
      payment_methods: (current.payment_methods?.length ? current.payment_methods : FALLBACK_PAYMENT_METHODS).map(
        (m) => (m.value === value ? { ...m, label } : m),
      ),
    }));
  };

  const addCustomMethod = () => {
    const label = newMethodLabel.trim();
    if (!label) return;
    const slug = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 30);
    if (!slug) {
      toast.error('Invalid method name', 'Use letters or numbers for the payment method label.');
      return;
    }
    if (methodsList.some((m) => m.value === slug)) {
      toast.error('Already exists', `Payment method "${slug}" is already configured.`);
      return;
    }
    setForm((current) => ({
      ...current,
      payment_methods: [...methodsList, { value: slug, label, active: true }],
    }));
    setNewMethodLabel('');
  };

  const save = async () => {
    setSaving(true);
    try {
      await api('/settings', { method: 'PUT', body: JSON.stringify(form) });
      toast.success('Settings saved', 'Changes are reflected across receipts and reports.');
      await onSaved();
    } catch (err) {
      toast.error('Could not save settings', errorDetails(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[1.4fr_0.6fr]">
      <div className="space-y-5">
        <Panel title="Organization" subtitle="Shown on receipts, reports and the sidebar">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Organization name" required htmlFor="org-name">
              <Input id="org-name" value={form.org_name} onChange={(event) => set('org_name', event.target.value)} />
            </Field>
            <Field label="Currency" required hint="Display label, e.g. PKR." htmlFor="currency">
              <Input id="currency" value={form.currency} onChange={(event) => set('currency', event.target.value)} />
            </Field>
            <Field label="Address line" htmlFor="address">
              <Input id="address" value={form.address_line} onChange={(event) => set('address_line', event.target.value)} placeholder="Optional address" />
            </Field>
            <Field label="Contact line" htmlFor="contact-line">
              <Input id="contact-line" value={form.contact_line} onChange={(event) => set('contact_line', event.target.value)} placeholder="Phone / email" />
            </Field>
          </div>
        </Panel>

        <Panel title="Institution-wide contribution defaults" subtitle="Applied automatically when no class or student structure overrides them">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Default tuition contribution (Rs / month)" htmlFor="default-tuition">
              <Input
                id="default-tuition"
                type="number"
                min="0"
                step="0.01"
                value={form.default_tuition_fee_paisa / 100}
                onChange={(event) => set('default_tuition_fee_paisa', Math.round(Number(event.target.value || 0) * 100))}
              />
            </Field>
            <Field
              label="Default transport contribution (Rs / month)"
              hint="Applied only to opted-in transport students with no van/class/student rate."
              htmlFor="default-transport"
            >
              <Input
                id="default-transport"
                type="number"
                min="0"
                step="0.01"
                value={form.default_transport_fee_paisa / 100}
                onChange={(event) => set('default_transport_fee_paisa', Math.round(Number(event.target.value || 0) * 100))}
              />
            </Field>
          </div>
          <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-800">
            Only students marked <strong>Student uses transport</strong> are charged monthly transport contributions and
            included in transport totals. Students who do not use transport are excluded automatically.
          </p>
        </Panel>

        <Panel title="Monthly generation" subtitle="How obligations are created and prorated">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Proration policy" hint="Applies when a student joins or leaves mid-month." htmlFor="proration">
              <Select id="proration" value={form.proration_policy} onChange={(event) => set('proration_policy', event.target.value)}>
                <option value="full_month">Full month charge</option>
                <option value="daily">Prorate by active days</option>
              </Select>
            </Field>
            <Field label="Auto-generate obligations" hint="Generate monthly obligations automatically when the month starts." htmlFor="auto-gen">
              <Select
                id="auto-gen"
                value={form.auto_generate_obligations === '1' ? '1' : '0'}
                onChange={(event) => set('auto_generate_obligations', event.target.value)}
              >
                <option value="0">Manual only</option>
                <option value="1">Automatic</option>
              </Select>
            </Field>
          </div>
        </Panel>

        <Panel title="Document numbering" subtitle="Prefixes used for generated receipts and transactions">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Receipt prefix" required htmlFor="receipt-prefix">
              <Input id="receipt-prefix" value={form.receipt_prefix} onChange={(event) => set('receipt_prefix', event.target.value.toUpperCase())} />
            </Field>
            <Field label="Transaction prefix" required htmlFor="txn-prefix">
              <Input id="txn-prefix" value={form.transaction_prefix} onChange={(event) => set('transaction_prefix', event.target.value.toUpperCase())} />
            </Field>
          </div>
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
            Example: {form.receipt_prefix || 'RCP'}-{new Date().getFullYear()}-000001 ·{' '}
            {form.transaction_prefix || 'TXN'}-{new Date().getFullYear()}-000001. Existing numbers never change.
          </p>
        </Panel>

        <Panel
          title="Payment methods"
          subtitle="Enable or disable methods such as EasyPaisa and Bank Transfer for Quick Collection (Admin only)"
        >
          <div className="space-y-3">
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {methodsList.map((m) => (
                <div key={m.value} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Enable ${m.label}`}
                      checked={m.active}
                      onChange={() => toggleMethod(m.value)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <Input
                      value={m.label}
                      onChange={(event) => renameMethod(m.value, event.target.value)}
                      className="h-8 max-w-[220px] text-sm"
                    />
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500">
                      {m.value}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={m.active ? 'emerald' : 'slate'}>
                      {m.active ? 'Visible' : 'Hidden'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              <Field label="Default payment method" htmlFor="default-payment-method">
                <Select
                  id="default-payment-method"
                  value={form.default_payment_method || activeMethodOptions[0]?.value || 'cash'}
                  onChange={(event) => set('default_payment_method', event.target.value)}
                >
                  {activeMethodOptions.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Add custom payment method" htmlFor="new-payment-method">
                <div className="flex gap-2">
                  <Input
                    id="new-payment-method"
                    value={newMethodLabel}
                    onChange={(event) => setNewMethodLabel(event.target.value)}
                    placeholder="e.g. JazzCash"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    icon={<Plus className="h-4 w-4" />}
                    onClick={addCustomMethod}
                    disabled={!newMethodLabel.trim()}
                  >
                    Add
                  </Button>
                </div>
              </Field>
            </div>
          </div>
        </Panel>

        <Panel title="Report footer" subtitle="Printed at the bottom of exported reports">
          <Field label="Footer text" htmlFor="report-footer">
            <Textarea id="report-footer" value={form.report_footer} onChange={(event) => set('report_footer', event.target.value)} />
          </Field>
        </Panel>

        <div className="flex justify-end">
          <Button variant="primary" icon={<Save className="h-4 w-4" />} onClick={save} loading={saving}>
            Save settings
          </Button>
        </div>
      </div>

      <div className="space-y-5">
        <Panel title="System information">
          <div className="space-y-3 text-sm">
            <InfoLine icon={ShieldCheck} label="Business timezone" value="Asia/Karachi (PKT)" />
            <InfoLine icon={Info} label="Version" value="2.0.0" />
            <InfoLine icon={Lock} label="Money precision" value="Integer paisa" />
          </div>
        </Panel>

        <Panel title="Financial safeguards">
          <ul className="space-y-2.5 text-xs leading-relaxed text-slate-500">
            {[
              'All money is stored as integer paisa — no floating-point rounding.',
              'Payments, receipts and audit entries are written atomically.',
              'Historical contribution obligations are never silently overwritten.',
              'Promotions and contribution changes preserve prior sessions and classes.',
              'Every correction and reversal is recorded in the audit log.',
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                {item}
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Academic sessions                                                          */
/* -------------------------------------------------------------------------- */

function SessionsTab() {
  const { data, loading, error, refetch } = useApi<{ rows: AcademicSession[] }>('/sessions');
  const rows = data?.rows ?? [];
  const current = rows.find((row) => row.isCurrent) ?? null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3">
        <p className="text-sm text-indigo-900">
          {current ? (
            <>
              Current session: <strong>{current.name}</strong> ({formatDate(current.startDate)} →{' '}
              {formatDate(current.endDate)})
            </>
          ) : (
            'No academic session is currently active.'
          )}
        </p>
        <Link to="/sessions">
          <Button size="sm" variant="primary" icon={<ArrowRight className="h-3.5 w-3.5" />}>
            Manage sessions
          </Button>
        </Link>
      </div>

      <Panel title="Academic sessions" subtitle="Create, activate and close yearly sessions. History is preserved." noPadding>
        {loading && !data ? (
          <TableSkeleton rows={5} cols={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CalendarRange}
            title="No sessions yet"
            description="Create your first academic session to organise students and contributions by year."
            action={
              <Link to="/sessions">
                <Button size="sm" variant="primary">Create session</Button>
              </Link>
            }
          />
        ) : (
          <>
          <div className="divide-y divide-slate-100 md:hidden">
            {rows.map((row) => (
              <div key={row.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-medium text-slate-900">{row.name}</p>
                      {row.isCurrent ? <Badge tone="indigo">Current</Badge> : null}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {formatDate(row.startDate)} → {formatDate(row.endDate)}
                    </p>
                  </div>
                  <StatusBadge status={row.status} />
                </div>
                <p className="mt-2 text-xs text-slate-500">{row.enrolledStudents ?? 0} students enrolled</p>
              </div>
            ))}
          </div>
          <div className="table-wrap hidden md:block">
            <table className="w-full">
              <thead className="thead">
                <tr>
                  <th className="th">Session</th>
                  <th className="th">Period</th>
                  <th className="th text-right">Students</th>
                  <th className="th">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="tr">
                    <td className="td font-medium text-slate-900">
                      {row.name}
                      {row.isCurrent ? <Badge tone="indigo" className="ml-2">Current</Badge> : null}
                    </td>
                    <td className="td text-sm text-slate-600">
                      {formatDate(row.startDate)} → {formatDate(row.endDate)}
                    </td>
                    <td className="td text-right">{row.enrolledStudents ?? 0}</td>
                    <td className="td"><StatusBadge status={row.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Panel>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Classes & promotion mapping                                                */
/* -------------------------------------------------------------------------- */

function ClassesTab() {
  const { refreshBootstrap } = useAuth();
  const toast = useToast();
  const { data, loading, error, refetch } = useApi<{ rows: ClassInfo[] }>('/classes');
  const [editing, setEditing] = useState<ClassInfo | null>(null);
  const [creating, setCreating] = useState(false);
  const [deactivating, setDeactivating] = useState<ClassInfo | null>(null);
  const [savingDeactivate, setSavingDeactivate] = useState(false);
  const [reactivating, setReactivating] = useState<number | null>(null);
  const rows = data?.rows ?? [];

  const refresh = async () => {
    refetch();
    await refreshBootstrap();
  };

  const deactivate = async () => {
    if (!deactivating) return;
    setSavingDeactivate(true);
    try {
      await api(`/classes/${deactivating.id}`, { method: 'DELETE', body: JSON.stringify({}) });
      toast.success('Class deactivated', `${deactivating.name} is hidden from new enrollments.`);
      setDeactivating(null);
      await refresh();
    } catch (err) {
      toast.error('Could not deactivate class', errorDetails(err));
    } finally {
      setSavingDeactivate(false);
    }
  };

  const reactivate = async (klass: ClassInfo) => {
    setReactivating(klass.id);
    try {
      await api(`/classes/${klass.id}`, { method: 'PUT', body: JSON.stringify({ active: true }) });
      toast.success('Class reactivated', `${klass.name} is available again.`);
      await refresh();
    } catch (err) {
      toast.error('Could not reactivate class', errorDetails(err));
    } finally {
      setReactivating(null);
    }
  };

  if (loading && !data) return <PageLoader label="Loading classes…" />;
  if (error && !data) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-sm text-slate-600">
        <span>Set each class&apos;s next class and mark final classes for graduation.</span>
        <Button size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCreating(true)}>
          Add class
        </Button>
      </div>

      <Panel title="Classes" subtitle="Ordering and promotion mapping determine how students progress." noPadding>
        {rows.length === 0 ? (
          <EmptyState
            icon={GraduationCap}
            title="No classes yet"
            description="Add classes before enrolling students or configuring contributions."
            action={
              <Button size="sm" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
                Add class
              </Button>
            }
          />
        ) : (
          <>
          <div className="divide-y divide-slate-100 md:hidden">
            {rows.map((row) => {
              const next = rows.find((c) => c.id === row.nextClassId) ?? null;
              return (
                <div key={row.id} className="flex items-start justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-medium text-slate-900">{row.name}</p>
                      {row.code ? <span className="font-mono text-[11px] text-slate-400">{row.code}</span> : null}
                      {row.isFinal ? <Badge tone="violet">Final</Badge> : null}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Promotes to{' '}
                      {next ? next.name : row.isFinal ? 'Graduation' : 'Auto (next by order)'}
                      {' · '}Order {row.sortOrder}
                    </p>
                    <div className="mt-1.5">
                      <Badge tone={row.active ? 'emerald' : 'slate'}>{row.active ? 'Active' : 'Inactive'}</Badge>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <IconButton label="Edit class" icon={Pencil} variant="secondary" onClick={() => setEditing(row)} />
                    {row.active ? (
                      <IconButton
                        label="Deactivate class"
                        icon={PowerOff}
                        variant="danger"
                        onClick={() => setDeactivating(row)}
                      />
                    ) : (
                      <IconButton
                        label="Reactivate class"
                        icon={Power}
                        variant="secondary"
                        disabled={reactivating === row.id}
                        onClick={() => reactivate(row)}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="table-wrap hidden md:block">
            <table className="w-full">
              <thead className="thead">
                <tr>
                  <th className="th">Class</th>
                  <th className="th text-right">Order</th>
                  <th className="th">Next class</th>
                  <th className="th">Final</th>
                  <th className="th">Status</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const next = rows.find((c) => c.id === row.nextClassId) ?? null;
                  return (
                    <tr key={row.id} className="tr">
                      <td className="td">
                        <p className="font-medium text-slate-900">{row.name}</p>
                        {row.code ? <p className="text-[11px] text-slate-400">{row.code}</p> : null}
                      </td>
                      <td className="td text-right tabular-nums">{row.sortOrder}</td>
                      <td className="td text-sm text-slate-600">
                        {next ? next.name : row.isFinal ? <span className="text-violet-600">Graduates</span> : <span className="text-slate-400">Auto (next by order)</span>}
                      </td>
                      <td className="td">{row.isFinal ? <Badge tone="violet">Final</Badge> : <span className="text-slate-400">—</span>}</td>
                      <td className="td">
                        <Badge tone={row.active ? 'emerald' : 'slate'}>{row.active ? 'Active' : 'Inactive'}</Badge>
                      </td>
                      <td className="td text-right">
                        <div className="flex items-center justify-end gap-1">
                          <IconButton label="Edit class" icon={Pencil} variant="secondary" onClick={() => setEditing(row)} />
                          {row.active ? (
                            <IconButton
                              label="Deactivate class"
                              icon={PowerOff}
                              variant="danger"
                              onClick={() => setDeactivating(row)}
                            />
                          ) : (
                            <IconButton
                              label="Reactivate class"
                              icon={Power}
                              variant="secondary"
                              disabled={reactivating === row.id}
                              onClick={() => reactivate(row)}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Panel>

      <ClassModal
        open={creating || Boolean(editing)}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        klass={editing}
        classes={rows}
        onSaved={refresh}
      />

      <ConfirmDialog
        open={Boolean(deactivating)}
        onClose={() => setDeactivating(null)}
        onConfirm={deactivate}
        title="Deactivate class"
        description={
          <>
            Deactivate <strong>{deactivating?.name}</strong>? It will no longer be available for new
            students, contribution structures or promotions. History and payments are preserved.
          </>
        }
        confirmLabel="Deactivate class"
        tone="danger"
        loading={savingDeactivate}
      />
    </div>
  );
}

function ClassModal({
  open,
  onClose,
  klass,
  classes,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  klass: ClassInfo | null;
  classes: ClassInfo[];
  onSaved: () => void | Promise<void>;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState('0');
  const [nextClassId, setNextClassId] = useState('');
  const [isFinal, setIsFinal] = useState(false);
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(klass?.name ?? '');
    setCode(klass?.code ?? '');
    setDescription(klass?.description ?? '');
    setSortOrder(String(klass?.sortOrder ?? classes.length));
    setNextClassId(klass?.nextClassId ? String(klass.nextClassId) : '');
    setIsFinal(Boolean(klass?.isFinal));
    setActive(klass?.active ?? true);
    setError(null);
  }, [open, klass, classes.length]);

  const submit = async () => {
    if (!name.trim()) {
      setError('Enter a class name.');
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      name: name.trim(),
      code: code.trim() || null,
      description: description.trim() || null,
      sortOrder: Number(sortOrder) || 0,
      nextClassId: isFinal || !nextClassId ? null : Number(nextClassId),
      isFinal,
      active,
    };
    try {
      if (klass) {
        await api(`/classes/${klass.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Class updated', 'Promotion mapping saved.');
      } else {
        await api('/classes', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Class created', `${payload.name} is ready.`);
      }
      await onSaved();
      onClose();
    } catch (err) {
      const message = errorDetails(err);
      setError(message);
      toast.error('Could not save class', message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={klass ? 'Edit class' : 'Add class'}
      description="Class ordering and next-class mapping drive promotions."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={saving}>
            {klass ? 'Save changes' : 'Create class'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Class name" required htmlFor="class-name">
            <Input id="class-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Class 1" />
          </Field>
          <Field label="Code" htmlFor="class-code">
            <Input id="class-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Optional" />
          </Field>
          <Field label="Sort order" htmlFor="class-order">
            <Input id="class-order" type="number" min="0" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} />
          </Field>
          <Field label="Next class" hint="Leave blank to use the next class by order." htmlFor="class-next">
            <Select
              id="class-next"
              value={nextClassId}
              disabled={isFinal}
              onChange={(event) => setNextClassId(event.target.value)}
            >
              <option value="">Auto</option>
              {classes
                .filter((c) => c.id !== klass?.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
            </Select>
          </Field>
        </div>
        <Field label="Description" htmlFor="class-description">
          <Textarea
            id="class-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Optional description shown on class pages"
          />
        </Field>
        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 text-sm text-slate-700">
          <input type="checkbox" checked={isFinal} onChange={(event) => setIsFinal(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300" />
          <span>
            Final class
            <span className="block text-xs text-slate-500">Students in this class are eligible for graduation instead of promotion.</span>
          </span>
        </label>
        <label className="flex items-center gap-2.5 text-sm text-slate-700">
          <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="h-4 w-4 rounded border-slate-300" />
          Active
        </label>
        {error ? <p className="text-xs font-medium text-rose-600">{error}</p> : null}
      </div>
    </Modal>
  );
}

function PromotionTab() {
  const { data } = useApi<{ rows: ClassInfo[] }>('/classes');
  const rows = data?.rows ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-sm text-indigo-900">
        <span>Promotions are previewed and applied per session, with a full audit trail and batch revert.</span>
        <Link to="/promotions">
          <Button size="sm" variant="primary" icon={<ArrowRight className="h-3.5 w-3.5" />}>
            Open promotions
          </Button>
        </Link>
      </div>

      <Panel title="Promotion mapping" subtitle="Derived from the class order and next-class configuration." noPadding>
        {rows.length === 0 ? (
          <EmptyState icon={GraduationCap} title="No classes configured" description="Add classes and next-class mapping first." />
        ) : (
          <>
          <div className="divide-y divide-slate-100 md:hidden">
            {rows.map((row) => {
              const explicit = rows.find((c) => c.id === row.nextClassId) ?? null;
              const auto = rows.find(
                (c) => c.sortOrder > row.sortOrder || (c.sortOrder === row.sortOrder && c.id > row.id),
              );
              const next = explicit ?? (row.isFinal ? null : auto ?? null);
              return (
                <div key={row.id} className="px-4 py-3">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-medium text-slate-900">{row.name}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                    {row.isFinal ? (
                      <Badge tone="violet">Graduation</Badge>
                    ) : next ? (
                      <span className="font-medium text-slate-700">{next.name}</span>
                    ) : (
                      <span className="text-slate-400">No further class</span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {row.isFinal
                      ? 'Final class — mark eligible for graduation'
                      : explicit
                        ? 'Explicit next class'
                        : 'Automatic next by order'}
                  </p>
                </div>
              );
            })}
          </div>
          <div className="table-wrap hidden md:block">
            <table className="w-full">
              <thead className="thead">
                <tr>
                  <th className="th">From class</th>
                  <th className="th">Promotes to</th>
                  <th className="th">Rule</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const explicit = rows.find((c) => c.id === row.nextClassId) ?? null;
                  const auto = rows.find(
                    (c) => c.sortOrder > row.sortOrder || (c.sortOrder === row.sortOrder && c.id > row.id),
                  );
                  const next = explicit ?? (row.isFinal ? null : auto ?? null);
                  return (
                    <tr key={row.id} className="tr">
                      <td className="td font-medium text-slate-900">{row.name}</td>
                      <td className="td">
                        {row.isFinal ? (
                          <Badge tone="violet">Graduation</Badge>
                        ) : next ? (
                          <span className="inline-flex items-center gap-1 text-sm text-slate-700">
                            {next.name} <ArrowRight className="h-3 w-3 text-slate-400" />
                          </span>
                        ) : (
                          <span className="text-slate-400">No further class</span>
                        )}
                      </td>
                      <td className="td text-xs text-slate-500">
                        {row.isFinal
                          ? 'Final class — mark eligible for graduation'
                          : explicit
                            ? 'Explicit next class'
                            : 'Automatic next by order'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Panel>

      <Panel title="Supported decisions" subtitle="Chosen per student during promotion">
        <div className="grid gap-3 sm:grid-cols-2">
          {[
            { label: 'Promote', text: 'Move to the configured next class in the target session.' },
            { label: 'Repeat', text: 'Stay in the same class for another session.' },
            { label: 'Graduate', text: 'Mark the student as graduated after the final class.' },
            { label: 'Withdraw', text: 'Record the student as withdrawn and close the enrollment.' },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-slate-200 bg-white px-3.5 py-3">
              <p className="text-sm font-semibold text-slate-900">{item.label}</p>
              <p className="mt-0.5 text-xs text-slate-500">{item.text}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Monthly generation                                                         */
/* -------------------------------------------------------------------------- */

function GenerationTab() {
  const { bootstrap } = useAuth();
  const toast = useToast();
  const [month, setMonth] = useState(bootstrap?.currentPeriod ?? '');
  const [rebuild, setRebuild] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const runs = useApi<{ rows: GenerationRun[] }>('/fees/generation-runs');
  const latest = runs.data?.rows?.[0] ?? null;

  const generate = async () => {
    if (!month) return;
    setBusy(true);
    try {
      const result = await api<{ students: number; obligations: number; totalPaisa?: number; period?: string }>(
        '/fees/generate',
        {
          method: 'POST',
          body: JSON.stringify({ period: month, rebuild, notes: notes.trim() || null }),
        },
      );
      toast.success(
        'Monthly obligations generated',
        `${result.obligations ?? 0} obligations for ${result.students ?? 0} students (${monthLabel(month)}).`,
      );
      setNotes('');
      runs.refetch();
    } catch (err) {
      toast.error('Could not generate obligations', errorDetails(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Latest month" value={latest ? monthLabel(latest.period) : '—'} sub={latest?.sessionName ?? 'No runs yet'} icon={CalendarRange} tone="indigo" />
        <StatCard label="Last students" value={latest?.students ?? 0} sub="Students processed" icon={Users} tone="sky" />
        <StatCard label="Last total" value={<Money value={latest?.totalPaisa ?? 0} />} sub={latest ? formatDateTime(latest.createdAt) : '—'} icon={TrendingUp} tone="emerald" />
      </div>

      <Panel title="Generate monthly obligations" subtitle="Creates expected contributions for eligible students. Duplicate obligations are prevented.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Month" required htmlFor="gen-month">
            <Input id="gen-month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
          </Field>
          <Field label="Notes" htmlFor="gen-notes">
            <Input id="gen-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional reference" />
          </Field>
        </div>
        <label className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-3 text-sm text-amber-900">
          <input type="checkbox" checked={rebuild} onChange={(event) => setRebuild(event.target.checked)} className="mt-0.5 h-4 w-4 rounded border-amber-300" />
          <span>
            Rebuild existing obligations
            <span className="block text-xs text-amber-700">
              Recalculates the selected month using the latest contribution configuration. Past months remain frozen.
            </span>
          </span>
        </label>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" icon={<RefreshCw className="h-4 w-4" />} onClick={generate} loading={busy} disabled={!month}>
            Generate for {month ? monthLabel(month) : 'month'}
          </Button>
        </div>
      </Panel>

      <Panel title="Generation history" subtitle="Recent generation runs and their totals." noPadding>
        {runs.loading && !runs.data ? (
          <TableSkeleton rows={5} cols={5} />
        ) : runs.error ? (
          <ErrorState message={runs.error} onRetry={runs.refetch} />
        ) : (runs.data?.rows.length ?? 0) === 0 ? (
          <EmptyState icon={CircleDollarSign} title="No generation runs yet" description="Generate a month to see its history here." />
        ) : (
          <>
          <div className="divide-y divide-slate-100 md:hidden">
            {runs.data?.rows.map((run) => (
              <div key={run.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{monthLabel(run.period)}</p>
                    <p className="text-[11px] text-slate-500">{run.sessionName ?? 'No session'}</p>
                  </div>
                  <Money value={run.totalPaisa} className="text-sm font-semibold" />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                  <span>{run.students} students</span>
                  <span className="text-slate-300">·</span>
                  <span>{run.obligations} obligations</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {formatDateTime(run.createdAt)}
                  {run.generatedByName ? ` · by ${run.generatedByName}` : ''}
                </p>
              </div>
            ))}
          </div>
          <div className="table-wrap hidden md:block">
            <table className="w-full">
              <thead className="thead">
                <tr>
                  <th className="th">Month</th>
                  <th className="th">Session</th>
                  <th className="th text-right">Students</th>
                  <th className="th text-right">Obligations</th>
                  <th className="th text-right">Total</th>
                  <th className="th">Generated</th>
                </tr>
              </thead>
              <tbody>
                {runs.data?.rows.map((run) => (
                  <tr key={run.id} className="tr">
                    <td className="td font-medium text-slate-900">{monthLabel(run.period)}</td>
                    <td className="td text-sm text-slate-600">{run.sessionName ?? '—'}</td>
                    <td className="td text-right">{run.students}</td>
                    <td className="td text-right">{run.obligations}</td>
                    <td className="td text-right font-medium"><Money value={run.totalPaisa} /></td>
                    <td className="td text-xs text-slate-500">
                      {formatDateTime(run.createdAt)}
                      {run.generatedByName ? <p className="text-[11px] text-slate-400">by {run.generatedByName}</p> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Panel>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Permissions                                                                */
/* -------------------------------------------------------------------------- */

function PermissionsTab() {
  const { bootstrap, has } = useAuth();
  const permissions = bootstrap?.permissions ?? [];
  const groups = useMemo(() => {
    const map = new Map<string, PermissionInfo[]>();
    for (const permission of permissions) {
      const list = map.get(permission.group) ?? [];
      list.push(permission);
      map.set(permission.group, list);
    }
    return [...map.entries()];
  }, [permissions]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-sm text-indigo-900">
        <span>Roles and user permissions are managed in Users &amp; Access. The permissions below are enforced server-side.</span>
        {has('users.manage') ? (
          <Link to="/users">
            <Button size="sm" variant="primary" icon={<ArrowRight className="h-3.5 w-3.5" />}>
              Manage users &amp; roles
            </Button>
          </Link>
        ) : null}
      </div>

      <Panel title="Available permissions" subtitle="Grouped by module. Administrators automatically receive every permission.">
        <div className="grid gap-4 sm:grid-cols-2">
          {groups.map(([group, list]) => (
            <div key={group} className="rounded-xl border border-slate-200 bg-white px-3.5 py-3">
              <p className="text-sm font-semibold text-slate-900">{group}</p>
              <ul className="mt-2 space-y-1.5">
                {list.map((permission) => (
                  <li key={permission.key} className="flex items-start gap-2 text-xs text-slate-600">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                    <span>
                      {permission.label}
                      <span className="ml-1 font-mono text-[10px] text-slate-400">{permission.key}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function InfoLine({ icon: Icon, label, value }: { icon: typeof Info; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
        <Icon className="h-4 w-4" />
      </span>
      <div>
        <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
        <p className="text-sm font-medium text-slate-800">{value}</p>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Transport vans                                                             */
/* -------------------------------------------------------------------------- */

function VansPanel({ onSaved }: { onSaved: () => Promise<void> | void }) {
  const toast = useToast();
  const { data, loading, error, refetch } = useApi<{ rows: VanInfo[] }>('/vans');
  const vans = data?.rows ?? [];

  const [editing, setEditing] = useState<VanInfo | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [monthlyFee, setMonthlyFee] = useState('');
  const [capacity, setCapacity] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<VanInfo | null>(null);

  const openCreate = () => {
    setEditing(null);
    const nextNum = vans.length + 1;
    setCode(`VAN-0${nextNum}`);
    setName(`Van ${nextNum}`);
    setDriverName('');
    setDriverPhone('');
    setMonthlyFee('');
    setCapacity('');
    setModalOpen(true);
  };

  const openEdit = (van: VanInfo) => {
    setEditing(van);
    setCode(van.code);
    setName(van.name);
    setDriverName(van.driverName ?? '');
    setDriverPhone(van.driverPhone ?? '');
    setMonthlyFee(van.monthlyFeePaisa > 0 ? (van.monthlyFeePaisa / 100).toFixed(2) : '');
    setCapacity(van.capacity != null ? String(van.capacity) : '');
    setModalOpen(true);
  };

  const submit = async () => {
    setSaving(true);
    try {
      const payload = {
        code: code.trim(),
        name: name.trim(),
        driverName: driverName.trim() || null,
        driverPhone: driverPhone.trim() || null,
        monthlyFee: monthlyFee.trim() ? monthlyFee.trim() : 0,
        capacity: capacity.trim() ? Number(capacity.trim()) : null,
      };
      if (editing) {
        await api(`/vans/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Van updated', `${payload.code} (${payload.name}) saved.`);
      } else {
        await api('/vans', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Van added', `${payload.code} (${payload.name}) is ready for student assignment.`);
      }
      setModalOpen(false);
      refetch();
      await onSaved();
    } catch (err) {
      toast.error('Could not save van', errorDetails(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (van: VanInfo) => {
    try {
      await api(`/vans/${van.id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: !van.active }),
      });
      toast.success(van.active ? 'Van deactivated' : 'Van activated');
      refetch();
      await onSaved();
    } catch (err) {
      toast.error('Could not update van status', errorDetails(err));
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await api(`/vans/${deleting.id}`, { method: 'DELETE' });
      toast.success('Van deleted', `${deleting.code} removed.`);
      setDeleting(null);
      refetch();
      await onSaved();
    } catch (err) {
      toast.error('Could not delete van', errorDetails(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel
      title="Transport fleet (Vans)"
      subtitle="Add and manage school vans (e.g. 5–6+ vans), monthly van rates, and active fleet status"
      action={
        <Button size="sm" variant="primary" icon={<Plus className="h-3.5 w-3.5" />} onClick={openCreate}>
          Add van
        </Button>
      }
      noPadding
    >
      {loading && !data ? (
        <TableSkeleton rows={5} cols={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : vans.length === 0 ? (
        <EmptyState
          icon={Bus}
          title="No vans configured"
          description="Add your transport vans so students can be assigned and Dashboard van totals calculated."
          action={
            <Button size="sm" variant="primary" onClick={openCreate}>
              Add first van
            </Button>
          }
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/70">
                <th className="th">Van</th>
                <th className="th hidden sm:table-cell">Driver</th>
                <th className="th text-right">Monthly fee</th>
                <th className="th text-right">Students</th>
                <th className="th">Status</th>
                <th className="th text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {vans.map((van) => (
                <tr key={van.id} className="hover:bg-slate-50/60">
                  <td className="td">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-sky-700">
                        {van.code}
                      </span>
                      <span className="font-medium text-slate-900">{van.name}</span>
                    </div>
                  </td>
                  <td className="td hidden text-slate-600 sm:table-cell">
                    {van.driverName ? (
                      <span>
                        {van.driverName}
                        {van.driverPhone ? <span className="text-slate-400"> · {van.driverPhone}</span> : null}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="td text-right font-medium text-slate-800">
                    {van.monthlyFeePaisa > 0 ? <Money value={van.monthlyFeePaisa} /> : <span className="text-slate-400">Class/default</span>}
                  </td>
                  <td className="td text-right text-slate-600">
                    {van.studentCount ?? 0}
                    {van.capacity ? <span className="text-slate-400"> / {van.capacity}</span> : null}
                  </td>
                  <td className="td">
                    <Badge tone={van.active ? 'emerald' : 'slate'}>{van.active ? 'Active' : 'Inactive'}</Badge>
                  </td>
                  <td className="td text-right">
                    <div className="flex justify-end gap-1">
                      <IconButton label="Edit van" icon={Pencil} variant="secondary" onClick={() => openEdit(van)} />
                      <IconButton
                        label={van.active ? 'Deactivate van' : 'Activate van'}
                        icon={van.active ? PowerOff : Power}
                        variant="secondary"
                        onClick={() => toggleActive(van)}
                      />
                      <IconButton label="Delete van" icon={Trash2} variant="danger" onClick={() => setDeleting(van)} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.code}` : 'Add transport van'}
        description="Assign this van to transport students and track monthly collection on the Dashboard."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submit} loading={saving}>
              {editing ? 'Save van' : 'Add van'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Van code / number" required htmlFor="van-code">
              <Input id="van-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="VAN-01" />
            </Field>
            <Field label="Van name / route" required htmlFor="van-name">
              <Input id="van-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Van 1 — Route A" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Monthly rate (Rs)" hint="Leave 0/blank to use class or default rate." htmlFor="van-fee">
              <Input id="van-fee" type="number" min="0" step="0.01" value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} placeholder="0.00" />
            </Field>
            <Field label="Seating capacity" htmlFor="van-capacity">
              <Input id="van-capacity" type="number" min="1" value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Optional" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Driver name" htmlFor="van-driver">
              <Input id="van-driver" value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="Optional" />
            </Field>
            <Field label="Driver phone" htmlFor="van-phone">
              <Input id="van-phone" value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} placeholder="Optional" />
            </Field>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={saving}
        tone="danger"
        title="Delete van?"
        confirmLabel="Delete van"
        description={
          deleting
            ? `Delete "${deleting.code} — ${deleting.name}"? Only vans with no assigned students can be deleted.`
            : ''
        }
      />
    </Panel>
  );
}
