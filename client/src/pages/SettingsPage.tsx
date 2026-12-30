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
  ShieldCheck,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api, errorDetails, useApi } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { currentPeriod, formatDate, formatDateTime, formatMoney, monthLabel, sortClassesBySchoolSequence } from '../lib/format';
import type { AcademicSession, ClassInfo, PaymentMethodConfig, PermissionInfo, VanInfo } from '../lib/types';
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
  NumericInput,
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
import { DataTable, type DataTableColumn } from '../components/DataTable';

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
  default_transport_effective_from?: string;
  default_transport_applies_mode?: 'from' | 'only';
  default_transport_current_fee_paisa?: number;
  default_transport_current_effective_from?: string;
  default_transport_current_applies_mode?: 'from' | 'only';
  default_transport_rates?: TransportDefaultRate[];
  default_transport_continuing_rates?: TransportDefaultRate[];
  default_transport_month_rates?: TransportDefaultRate[];
  tuition_fee_enabled: boolean;
  other_fee_enabled: boolean;
  proration_policy: string;
  auto_generate_obligations: string;
  payment_methods?: PaymentMethodConfig[];
  default_payment_method?: string;
  max_google_users: number;
  login_max_attempts: number;
  login_lock_minutes: number;
}

const FALLBACK_PAYMENT_METHODS: PaymentMethodConfig[] = [
  { value: 'cash', label: 'Cash', active: true },
  { value: 'bank', label: 'Bank Transfer', active: true },
  { value: 'easypaisa', label: 'EasyPaisa', active: false },
  { value: 'online', label: 'Online', active: true },
  { value: 'other', label: 'Other', active: true },
];

interface TransportDefaultRate {
  effectiveFrom: string;
  amountPaisa: number;
  appliesMode: 'from' | 'only';
  note?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

interface TransportDefaultImpact {
  month: string;
  defaultRatePaisa: number;
  effectiveFrom: string;
  appliesMode?: 'from' | 'only';
  effectiveForMonth: boolean;
  nextScheduledRate?: {
    effectiveFrom: string;
    amountPaisa: number;
    appliesMode?: 'from' | 'only';
  } | null;
  totalActiveTransportStudents: number;
  affectedCount: number;
  overriddenTotal: number;
  overriddenCounts: {
    studentRule: number;
    studentCustom: number;
    vanRate: number;
    classRule: number;
  };
}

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
  | 'transport'
  | 'individual'
  | 'generation'
  | 'permissions';

const TABS: { key: SettingsTab; label: string }[] = [
  { key: 'general', label: 'General' },
  { key: 'sessions', label: 'Academic sessions' },
  { key: 'classes', label: 'Classes' },
  { key: 'promotion', label: 'Promotion' },
  { key: 'transport', label: 'Transport contributions' },
  { key: 'individual', label: 'Student contributions' },
  { key: 'generation', label: 'Monthly generation' },
  { key: 'permissions', label: 'Permissions' },
];

export default function SettingsPage() {
  const { refreshBootstrap, user } = useAuth();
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

      {tab === 'general' ? <GeneralTab settings={data.settings} onSaved={saved} canManageGmailLimit={Boolean(user?.isSuperAdmin)} /> : null}
      {tab === 'sessions' ? <SessionsTab /> : null}
      {tab === 'classes' ? <ClassesTab /> : null}
      {tab === 'promotion' ? <PromotionTab /> : null}
      {tab === 'transport' ? (
        <div className="space-y-5">
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-3 text-sm leading-relaxed text-sky-900">
            Transport applies <strong className="font-semibold">only</strong> to students who opt into transport. Students who do not use transport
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
          <div className="rounded-xl border border-violet-200 bg-violet-50/60 px-4 py-3 text-sm leading-relaxed text-violet-900">
            Student-level transport structures override class and institution defaults. Use them for a special transport
            rate or a full transport exemption, and set an effective period with a remark.
          </div>
          <ContributionStructuresPanel
            fixedCategory="transport"
            fixedScope="student"
            title="Individual student transport overrides"
            subtitle="Student-specific transport contributions and exemptions."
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

function GeneralTab({ settings, onSaved, canManageGmailLimit }: { settings: SettingsShape; onSaved: () => Promise<void> | void; canManageGmailLimit: boolean }) {
  const toast = useToast();
  const [form, setForm] = useState<SettingsShape>(settings);
  const [newMethodLabel, setNewMethodLabel] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => setForm(settings), [settings]);

  const [maxGoogleDraft, setMaxGoogleDraft] = useState(String(settings.max_google_users));
  const [loginAttemptsDraft, setLoginAttemptsDraft] = useState(String(settings.login_max_attempts));
  const [loginLockMinutesDraft, setLoginLockMinutesDraft] = useState(String(settings.login_lock_minutes));

  useEffect(() => setMaxGoogleDraft(String(settings.max_google_users)), [settings.max_google_users]);
  useEffect(() => setLoginAttemptsDraft(String(settings.login_max_attempts)), [settings.login_max_attempts]);
  useEffect(() => setLoginLockMinutesDraft(String(settings.login_lock_minutes)), [settings.login_lock_minutes]);

  const integerDraftChange = (
    raw: string,
    setDraft: (value: string) => void,
    apply: (value: number) => void,
    min: number,
    max: number,
  ) => {
    const digits = raw.replace(/[^0-9]/g, '');
    setDraft(digits);
    if (!digits) return;
    const parsed = Math.min(max, Math.max(min, Number.parseInt(digits, 10)));
    apply(parsed);
  };

  const integerDraftBlur = (
    draft: string,
    setDraft: (value: string) => void,
    apply: (value: number) => void,
    min: number,
    max: number,
  ) => {
    const parsed = draft ? Math.min(max, Math.max(min, Number.parseInt(draft, 10))) : min;
    setDraft(String(parsed));
    apply(parsed);
  };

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
      // Transport defaults are saved separately from general settings so month
      // prices and the whole institution default never overwrite each other.
      const payload: Record<string, unknown> = { ...form };
      delete payload.default_transport_fee_paisa;
      delete payload.default_transport_effective_from;
      delete payload.default_transport_applies_mode;
      delete payload.default_transport_current_fee_paisa;
      delete payload.default_transport_current_effective_from;
      delete payload.default_transport_current_applies_mode;
      delete payload.default_transport_rates;
      delete payload.default_transport_continuing_rates;
      delete payload.default_transport_month_rates;
      await api('/settings', { method: 'PUT', body: JSON.stringify(payload) });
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
        {canManageGmailLimit ? (
          <Panel title="Fee categories" subtitle="Super Admin controls for contribution categories.">
            <div className="space-y-3">
              {([
                ['tuition_fee_enabled', 'Tuition fee'],
                ['other_fee_enabled', 'Other fee'],
              ] as const).map(([key, label]) => (
                <label key={key} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-line px-3.5">
                  <span className="text-sm font-medium text-slate-700">{label}</span>
                  <span className="flex items-center gap-2 text-sm text-muted">
                    {form[key] ? 'On' : 'Off'}
                    <input type="checkbox" role="switch" checked={form[key] ?? true}
                      onChange={(event) => set(key, event.target.checked)}
                      className="h-5 w-5 accent-primary" />
                  </span>
                </label>
              ))}
              <p className="text-sm text-muted">Disabled categories are hidden from entry and configuration screens. Existing historical records are retained.</p>
            </div>
          </Panel>
        ) : null}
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

        <TransportDefaultsPanels settings={settings} onSaved={onSaved} />

        {canManageGmailLimit ? (
          <Panel
            title="Google Sign-In account limit"
            subtitle="Control how many unique Gmail accounts can be linked to staff users."
          >
            <div className="max-w-sm">
              <Field
                label="Maximum Gmail accounts"
                required
                hint="Includes the Super Admin Gmail. This limit blocks new accounts when reached; it does not disable existing users."
                htmlFor="max-google-users"
              >
                <NumericInput
                  id="max-google-users"
                  maxDigits={7}
                  value={maxGoogleDraft}
                  onValueChange={(value) =>
                    integerDraftChange(
                      value,
                      setMaxGoogleDraft,
                      (val) => set('max_google_users', val),
                      1,
                      1000000,
                    )
                  }
                  onBlur={() =>
                    integerDraftBlur(
                      maxGoogleDraft,
                      setMaxGoogleDraft,
                      (val) => set('max_google_users', val),
                      1,
                      1000000,
                    )
                  }
                />
              </Field>
            </div>
          </Panel>
        ) : null}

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

        <Panel
          title="Login security"
          subtitle="Temporarily block an account or network after repeated failed sign-in attempts"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Failed attempts before block"
              required
              hint="Applies per username/email and unauthorized Google sign-in attempts. IP addresses use a 4× higher threshold to avoid locking shared school networks."
              htmlFor="login-max-attempts"
            >
              <NumericInput
                id="login-max-attempts"
                maxDigits={3}
                value={loginAttemptsDraft}
                onValueChange={(value) =>
                  integerDraftChange(
                    value,
                    setLoginAttemptsDraft,
                    (val) => set('login_max_attempts', val),
                    1,
                    100,
                  )
                }
                onBlur={() =>
                  integerDraftBlur(
                    loginAttemptsDraft,
                    setLoginAttemptsDraft,
                    (val) => set('login_max_attempts', val),
                    1,
                    100,
                  )
                }
              />
            </Field>
            <Field
              label="Block duration (minutes)"
              required
              hint="Repeat blocks escalate automatically, capped at 24 hours."
              htmlFor="login-lock-minutes"
            >
              <NumericInput
                id="login-lock-minutes"
                maxDigits={4}
                value={loginLockMinutesDraft}
                onValueChange={(value) =>
                  integerDraftChange(
                    value,
                    setLoginLockMinutesDraft,
                    (val) => set('login_lock_minutes', val),
                    1,
                    1440,
                  )
                }
                onBlur={() =>
                  integerDraftBlur(
                    loginLockMinutesDraft,
                    setLoginLockMinutesDraft,
                    (val) => set('login_lock_minutes', val),
                    1,
                    1440,
                  )
                }
              />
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
          <p className="mt-3 rounded-xl bg-slate-50 px-3.5 py-3 text-sm text-muted">
            Example: {form.receipt_prefix || 'RCP'}-{new Date().getFullYear()}-000001 ·{' '}
            {form.transaction_prefix || 'TXN'}-{new Date().getFullYear()}-000001. Existing numbers never change.
          </p>
        </Panel>

        <Panel
          title="Payment methods"
          subtitle="Enable or disable methods such as EasyPaisa and Bank Transfer for Quick Collection (Admin only)"
        >
          <div className="space-y-3">
            <div className="divide-y divide-line rounded-xl border border-line">
              {methodsList.map((m) => (
                <div key={m.value} className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-3 sm:flex-nowrap sm:gap-3 sm:px-3.5">
                  <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-2.5 sm:basis-auto sm:flex-nowrap sm:gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Enable ${m.label}`}
                      checked={m.active}
                      onChange={() => toggleMethod(m.value)}
                      className="h-5 w-5 shrink-0 rounded border-slate-300 text-primary focus:ring-primary"
                    />
                    <Input
                      value={m.label}
                      onChange={(event) => renameMethod(m.value, event.target.value)}
                      className="min-w-0 flex-1 basis-36 sm:max-w-[240px] sm:flex-none sm:basis-auto"
                    />
                    <span className="break-all rounded-lg bg-slate-100 px-2 py-1 font-mono text-sm text-muted">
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
                <div className="flex flex-col gap-2 min-[380px]:flex-row">
                  <Input
                    id="new-payment-method"
                    value={newMethodLabel}
                    onChange={(event) => setNewMethodLabel(event.target.value)}
                    placeholder="e.g. JazzCash"
                    className="min-w-0 flex-1"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    icon={<Plus className="h-4 w-4" />}
                    onClick={addCustomMethod}
                    disabled={!newMethodLabel.trim()}
                    className="w-full min-[380px]:w-auto"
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
          <Button variant="primary" icon={<Save className="h-4 w-4" />} onClick={save} loading={saving} className="w-full sm:w-auto">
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
          <ul className="space-y-2.5 text-sm leading-relaxed text-muted">
            {[
              'All money is stored as integer paisa — no floating-point rounding.',
              'Payments, receipts and audit entries are written atomically.',
              'Historical contribution obligations are never silently overwritten.',
              'Promotions and contribution changes preserve prior sessions and classes.',
              'Every correction and reversal is recorded in the audit log.',
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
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
/* Transport default + month-specific transport price                         */
/* -------------------------------------------------------------------------- */

function TransportDefaultsPanels({
  settings,
  onSaved,
}: {
  settings: SettingsShape;
  onSaved: () => Promise<void> | void;
}) {
  const toast = useToast();

  const continuingRates =
    settings.default_transport_continuing_rates ??
    (settings.default_transport_rates ?? []).filter((rate) => rate.appliesMode !== 'only');
  const monthRates =
    settings.default_transport_month_rates ??
    (settings.default_transport_rates ?? []).filter((rate) => rate.appliesMode === 'only');

  const [continuingFeeDraft, setContinuingFeeDraft] = useState(
    String(Math.round((settings.default_transport_fee_paisa || 0) / 100)),
  );
  const [continuingFromDraft, setContinuingFromDraft] = useState(
    settings.default_transport_effective_from || currentPeriod(),
  );
  const [savingContinuing, setSavingContinuing] = useState(false);

  useEffect(() => {
    setContinuingFeeDraft(String(Math.round((settings.default_transport_fee_paisa || 0) / 100)));
  }, [settings.default_transport_fee_paisa]);

  useEffect(() => {
    setContinuingFromDraft(settings.default_transport_effective_from || currentPeriod());
  }, [settings.default_transport_effective_from]);

  const initialMonth = currentPeriod();
  const initialMonthRate = monthRates.find((rate) => rate.effectiveFrom === initialMonth);
  const [monthDraft, setMonthDraft] = useState(initialMonth);
  const [monthFeeDraft, setMonthFeeDraft] = useState(
    initialMonthRate ? String(Math.round(initialMonthRate.amountPaisa / 100)) : '',
  );
  const [savingMonth, setSavingMonth] = useState(false);

  const selectMonth = (value: string) => {
    const next = value || currentPeriod();
    setMonthDraft(next);
    const saved = monthRates.find((rate) => rate.effectiveFrom === next);
    setMonthFeeDraft(saved ? String(Math.round(saved.amountPaisa / 100)) : '');
  };

  const [impactRefresh, setImpactRefresh] = useState(0);
  const impactMonth = continuingFromDraft || undefined;
  const impact = useApi<TransportDefaultImpact>(
    `/settings/transport-default-impact${impactMonth ? `?month=${encodeURIComponent(impactMonth)}` : ''}`,
    [
      impactMonth,
      impactRefresh,
      settings.default_transport_fee_paisa,
      settings.default_transport_effective_from,
      settings.default_transport_current_fee_paisa,
      settings.default_transport_current_effective_from,
    ],
  );

  const [confirmApplyDefault, setConfirmApplyDefault] = useState(false);
  const [applyingDefault, setApplyingDefault] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    month: string;
    mode: 'from' | 'only';
  } | null>(null);
  const [deletingRate, setDeletingRate] = useState(false);

  const parsedRupees = (digits: string) =>
    digits ? Math.min(10_000_000, Number.parseInt(digits, 10)) : 0;

  const useContinuingRate = (rate: TransportDefaultRate) => {
    setContinuingFeeDraft(String(Math.round(rate.amountPaisa / 100)));
    setContinuingFromDraft(rate.effectiveFrom);
  };

  const editMonthRate = (rate: TransportDefaultRate) => {
    setMonthDraft(rate.effectiveFrom);
    setMonthFeeDraft(String(Math.round(rate.amountPaisa / 100)));
  };

  const saveContinuingDefault = async () => {
    setSavingContinuing(true);
    try {
      const response = await api<{ settings: SettingsShape }>('/settings', {
        method: 'PUT',
        body: JSON.stringify({
          default_transport_fee_paisa: parsedRupees(continuingFeeDraft) * 100,
          default_transport_effective_from: continuingFromDraft.trim(),
          default_transport_applies_mode: 'from',
        }),
      });
      const savedFrom =
        response.settings.default_transport_effective_from ||
        continuingFromDraft.trim() ||
        currentPeriod();
      toast.success(
        'Whole institution default saved',
        `Continuing default from ${monthLabel(savedFrom)}. Month-specific prices were not changed.`,
      );
      setImpactRefresh((value) => value + 1);
      await onSaved();
    } catch (err) {
      toast.error('Could not save whole institution default', errorDetails(err));
    } finally {
      setSavingContinuing(false);
    }
  };

  const saveMonthPrice = async () => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthDraft)) {
      toast.error('Select a month', 'Choose the month this price applies to.');
      return;
    }
    setSavingMonth(true);
    try {
      await api(`/settings/transport-default-month-rates/${monthDraft}`, {
        method: 'PUT',
        body: JSON.stringify({ amountPaisa: parsedRupees(monthFeeDraft) * 100 }),
      });
      toast.success(
        'Month-specific price saved',
        `${monthLabel(monthDraft)} has its own transport price. The whole institution default was not changed.`,
      );
      setImpactRefresh((value) => value + 1);
      await onSaved();
    } catch (err) {
      toast.error('Could not save month-specific price', errorDetails(err));
    } finally {
      setSavingMonth(false);
    }
  };

  const deleteScheduledRate = async () => {
    if (!deleteTarget) return;
    setDeletingRate(true);
    try {
      await api(
        `/settings/transport-default-rates/${deleteTarget.month}?mode=${deleteTarget.mode}`,
        { method: 'DELETE' },
      );
      toast.success(
        deleteTarget.mode === 'only' ? 'Month-specific price removed' : 'Continuing default removed',
        deleteTarget.mode === 'only'
          ? `${monthLabel(deleteTarget.month)} will use the whole institution default again.`
          : `The continuing default starting ${monthLabel(deleteTarget.month)} was deleted.`,
      );
      if (deleteTarget.mode === 'only' && monthDraft === deleteTarget.month) {
        setMonthFeeDraft('');
      }
      setDeleteTarget(null);
      setImpactRefresh((value) => value + 1);
      await onSaved();
    } catch (err) {
      toast.error('Could not remove transport rate', errorDetails(err));
    } finally {
      setDeletingRate(false);
    }
  };

  const applyDefaultToCustomStudents = async () => {
    setApplyingDefault(true);
    try {
      const result = await api<{ updatedStudents: number; effectiveFrom: string }>(
        '/settings/transport-default/apply',
        {
          method: 'POST',
          body: JSON.stringify({
            confirm: true,
            effectiveFrom: continuingFromDraft || undefined,
          }),
        },
      );
      toast.success(
        'Default rate applied',
        `Updated ${result.updatedStudents} student${result.updatedStudents === 1 ? '' : 's'} starting ${monthLabel(result.effectiveFrom)}.`,
      );
      setConfirmApplyDefault(false);
      setImpactRefresh((value) => value + 1);
      await onSaved();
    } catch (err) {
      toast.error('Could not apply default rate', errorDetails(err));
    } finally {
      setApplyingDefault(false);
    }
  };

  const currentMode = settings.default_transport_current_applies_mode ?? 'from';
  const currentFrom = settings.default_transport_current_effective_from ?? '';
  const currentFee = settings.default_transport_current_fee_paisa ?? 0;

  // Whole-default panel only ever reflects continuing ("from") rates; any
  // month-specific override is shown only in its own panel.
  const thisMonth = currentPeriod();
  const activeContinuingRate =
    continuingRates.find((rate) => rate.effectiveFrom <= thisMonth) ?? null;
  const isContinuingActive = (rate: TransportDefaultRate) =>
    activeContinuingRate?.effectiveFrom === rate.effectiveFrom &&
    activeContinuingRate?.amountPaisa === rate.amountPaisa;
  const isMonthActive = (rate: TransportDefaultRate) =>
    currentMode === 'only' && rate.effectiveFrom === currentFrom && rate.amountPaisa === currentFee;

  const overrideSummary = impact.data
    ? [
        [impact.data.overriddenCounts.vanRate, 'van rate', 'van rates'] as const,
        [impact.data.overriddenCounts.studentCustom, 'custom student rate', 'custom student rates'] as const,
        [impact.data.overriddenCounts.classRule, 'class rate', 'class rates'] as const,
        [impact.data.overriddenCounts.studentRule, 'student rate', 'student rates'] as const,
      ]
        .filter(([count]) => count > 0)
        .map(([count, one, many]) => `${count} ${count === 1 ? one : many}`)
        .join(', ')
    : '';
  const editingExistingMonth = monthRates.some((rate) => rate.effectiveFrom === monthDraft);

  return (
    <>
      <Panel
        title="Institution-wide transport default"
        subtitle="The standard monthly transport fee used when no van, class or student rate applies."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Monthly amount (Rs)"
            hint="Charged only to students who use transport."
            htmlFor="default-transport"
          >
            <NumericInput
              id="default-transport"
              maxDigits={8}
              autoComplete="off"
              value={continuingFeeDraft}
              placeholder="e.g. 800"
              onValueChange={setContinuingFeeDraft}
              onBlur={() => {
                if (!continuingFeeDraft) setContinuingFeeDraft('0');
              }}
            />
          </Field>
          <Field
            label="Starts from month"
            hint="Applies from this month onward until a newer default is saved."
            htmlFor="default-transport-effective-from"
          >
            <Input
              id="default-transport-effective-from"
              type="month"
              value={continuingFromDraft || currentPeriod()}
              onChange={(event) =>
                setContinuingFromDraft(event.target.value || currentPeriod())
              }
            />
          </Field>
        </div>

        <div className="mt-4 rounded-xl border border-line bg-slate-50 px-4 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">
                Whole default · {monthLabel(thisMonth)}
              </p>
              <p className="mt-1 text-sm text-slate-700">
                {activeContinuingRate && activeContinuingRate.amountPaisa > 0 ? (
                  <>
                    Default transport fee:{' '}
                    <strong className="text-base font-semibold text-ink">
                      {formatMoney(activeContinuingRate.amountPaisa)}
                    </strong>{' '}
                    per month
                  </>
                ) : (
                  'No whole institution default is set for this month.'
                )}
              </p>
              <p className="mt-1 text-xs text-muted">
                Month-specific prices are separate and are never changed when you save this default.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              icon={<Save className="h-4 w-4" />}
              onClick={saveContinuingDefault}
              loading={savingContinuing}
              className="w-full shrink-0 sm:w-auto"
            >
              Save default
            </Button>
          </div>
        </div>

        {continuingRates.length > 0 ? (
          <div className="mt-4">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="text-sm font-semibold text-ink">Saved default schedule</p>
              <p className="text-xs text-muted">
                Each default applies until the next saved default starts.
              </p>
            </div>
            <div className="divide-y divide-line rounded-xl border border-line">
              {continuingRates.map((rate) => (
                <div
                  key={rate.effectiveFrom}
                  className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{monthLabel(rate.effectiveFrom)}</span>
                    {isContinuingActive(rate) ? <Badge tone="emerald">Current default</Badge> : null}
                    <Badge tone="sky">Continues</Badge>
                    {rate.amountPaisa === 0 ? <Badge tone="slate">No default</Badge> : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-sm font-semibold text-ink">
                      {formatMoney(rate.amountPaisa)}
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => useContinuingRate(rate)}>
                      Use
                    </Button>
                    <IconButton
                      label={`Delete continuing default from ${rate.effectiveFrom}`}
                      icon={Trash2}
                      variant="danger"
                      onClick={() => setDeleteTarget({ month: rate.effectiveFrom, mode: 'from' })}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {impact.data ? (
          <div className="mt-4 rounded-xl border border-line bg-slate-50 px-4 py-3 text-sm text-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-ink">
                  {monthLabel(impact.data.month)}
                  {impact.data.appliesMode === 'only' ? ' · month-specific price' : ''}
                </p>
                <p className="mt-0.5">
                  {impact.data.defaultRatePaisa > 0 ? (
                    <>
                      <strong className="font-semibold text-ink">
                        {formatMoney(impact.data.defaultRatePaisa)}
                      </strong>{' '}
                      will apply to{' '}
                      <strong className="font-semibold text-ink">
                        {impact.data.affectedCount}
                      </strong>{' '}
                      of {impact.data.totalActiveTransportStudents} active transport student
                      {impact.data.totalActiveTransportStudents === 1 ? '' : 's'}.
                    </>
                  ) : (
                    <>
                      No default transport fee is set for this month.{' '}
                      {impact.data.affectedCount > 0
                        ? `${impact.data.affectedCount} of ${impact.data.totalActiveTransportStudents} active transport students will be charged Rs 0 unless another rate applies.`
                        : 'All active transport students already have another rate.'}
                    </>
                  )}
                </p>
              </div>
              {impact.data.overriddenCounts.studentCustom > 0 && impact.data.defaultRatePaisa > 0 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmApplyDefault(true)}
                  className="w-full shrink-0 sm:w-auto"
                >
                  Apply to {impact.data.overriddenCounts.studentCustom} custom rate
                  {impact.data.overriddenCounts.studentCustom === 1 ? '' : 's'}
                </Button>
              ) : null}
            </div>
            {impact.data.overriddenTotal > 0 ? (
              <p className="mt-1.5 text-sm text-muted">
                Using another rate instead: {overrideSummary}.
              </p>
            ) : null}
            {!impact.data.effectiveForMonth && impact.data.nextScheduledRate ? (
              <p className="mt-1.5 font-medium text-due">
                {impact.data.nextScheduledRate.appliesMode === 'only'
                  ? `${monthLabel(impact.data.nextScheduledRate.effectiveFrom)} has a month-specific price of ${formatMoney(impact.data.nextScheduledRate.amountPaisa)}.`
                  : `Next default: ${formatMoney(impact.data.nextScheduledRate.amountPaisa)} starting ${monthLabel(impact.data.nextScheduledRate.effectiveFrom)}.`}
              </p>
            ) : null}
          </div>
        ) : null}

        <p className="mt-3 text-xs leading-relaxed text-muted">
          Only students marked as using transport are charged transport fees.
        </p>
      </Panel>

      <Panel
        title="Specific month transport price"
        subtitle="Set a different transport fee for one month only. Other months continue using the institution default."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Month"
            hint="Applies to this month only."
            htmlFor="month-specific-price-month"
          >
            <Input
              id="month-specific-price-month"
              type="month"
              value={monthDraft}
              onChange={(event) => selectMonth(event.target.value)}
            />
          </Field>
          <Field
            label="Amount for this month (Rs)"
            hint="Enter 0 to charge no default transport fee for this month."
            htmlFor="month-specific-price-amount"
          >
            <NumericInput
              id="month-specific-price-amount"
              maxDigits={8}
              autoComplete="off"
              value={monthFeeDraft}
              placeholder="e.g. 950"
              onValueChange={setMonthFeeDraft}
              onBlur={() => {
                if (!monthFeeDraft) setMonthFeeDraft('0');
              }}
            />
          </Field>
        </div>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-600">
            {editingExistingMonth ? 'Updating' : 'Saving'}{' '}
            <strong className="font-semibold text-ink">
              {monthDraft ? monthLabel(monthDraft) : 'the selected month'}
            </strong>
            . The institution default will not change.
          </p>
          <Button
            variant="primary"
            size="sm"
            icon={<Save className="h-4 w-4" />}
            onClick={saveMonthPrice}
            loading={savingMonth}
            className="w-full shrink-0 sm:w-auto"
          >
            Save month price
          </Button>
        </div>
        {monthRates.length > 0 ? (
          <div className="mt-4">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="text-sm font-semibold text-ink">Saved month-specific prices</p>
              <p className="text-xs text-muted">
                These override the institution default only for their month.
              </p>
            </div>
            <div className="divide-y divide-line rounded-xl border border-line">
              {monthRates.map((rate) => (
                <div
                  key={rate.effectiveFrom}
                  className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{monthLabel(rate.effectiveFrom)}</span>
                    {isMonthActive(rate) ? <Badge tone="emerald">Active this month</Badge> : null}
                    <Badge tone="violet">Only this month</Badge>
                    {rate.amountPaisa === 0 ? <Badge tone="slate">No default</Badge> : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-sm font-semibold text-ink">
                      {formatMoney(rate.amountPaisa)}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Pencil className="h-3.5 w-3.5" />}
                      onClick={() => editMonthRate(rate)}
                    >
                      Edit
                    </Button>
                    <IconButton
                      label={`Delete month-specific price for ${rate.effectiveFrom}`}
                      icon={Trash2}
                      variant="danger"
                      onClick={() => setDeleteTarget({ month: rate.effectiveFrom, mode: 'only' })}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed border-line px-3.5 py-3 text-sm text-muted">
            No month-specific prices yet. Every month uses the institution default.
          </p>
        )}
      </Panel>

      <ConfirmDialog
        open={confirmApplyDefault}
        title="Apply default transport rate?"
        description={
          impact.data
            ? `This clears custom monthly transport fees on ${impact.data.overriddenCounts.studentCustom} active transport student${impact.data.overriddenCounts.studentCustom === 1 ? '' : 's'} starting ${monthLabel(continuingFromDraft || impact.data.month)} so they use the scheduled default rate (Rs ${((impact.data.defaultRatePaisa || 0) / 100).toLocaleString()}). Prior months and van/class/student rules are preserved.`
            : ''
        }
        confirmLabel="Apply default rate"
        loading={applyingDefault}
        onClose={() => setConfirmApplyDefault(false)}
        onConfirm={applyDefaultToCustomStudents}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.mode === 'only'
            ? 'Delete month-specific transport price?'
            : 'Delete continuing transport default?'
        }
        description={
          deleteTarget
            ? deleteTarget.mode === 'only'
              ? `Remove the month-specific transport price for ${monthLabel(deleteTarget.month)}? That month will return to using the institution default.`
              : `Remove the institution default starting ${monthLabel(deleteTarget.month)}? Earlier months and their frozen obligations are not changed.`
            : ''
        }
        confirmLabel="Delete price"
        loading={deletingRate}
        onClose={() => setDeleteTarget(null)}
        onConfirm={deleteScheduledRate}
      />
    </>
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
      <div className="flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary-soft/50 px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <p className="text-sm text-slate-700">
          {current ? (
            <>
              Current session: <strong className="font-semibold text-ink">{current.name}</strong> ({formatDate(current.startDate)} →{' '}
              {formatDate(current.endDate)})
            </>
          ) : (
            'No academic session is currently active.'
          )}
        </p>
        <Link to="/sessions" className="w-full sm:w-auto">
          <Button size="sm" variant="primary" className="w-full sm:w-auto" icon={<ArrowRight className="h-4 w-4" />}>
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
          <DataTable rows={rows} rowKey={(row) => row.id} columns={sessionColumns()} />
        )}
      </Panel>
    </div>
  );
}

function sessionColumns(): DataTableColumn<AcademicSession>[] {
  return [
    {
      key: 'session',
      header: 'Session',
      primary: true,
      cell: (row) => (
        <>
          <span className="font-medium text-ink">{row.name}</span>
          {row.isCurrent ? <Badge tone="indigo" className="ml-2">Current</Badge> : null}
        </>
      ),
    },
    {
      key: 'period',
      header: 'Period',
      cell: (row) => (
        <span className="text-sm text-slate-600">
          {formatDate(row.startDate)} → {formatDate(row.endDate)}
        </span>
      ),
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      cell: (row) => <span className="tabular-nums">{row.enrolledStudents ?? 0}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      highlight: true,
      cell: (row) => <StatusBadge status={row.status} />,
    },
  ];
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
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-slate-50/60 px-4 py-4 text-sm text-slate-700 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <span>Set each class&apos;s next class and mark final classes for graduation.</span>
        <Button size="sm" variant="secondary" className="w-full sm:w-auto" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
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
          <DataTable
            rows={rows}
            rowKey={(row) => row.id}
            columns={classColumns({
              classes: rows,
              reactivating,
              onEdit: (row) => setEditing(row),
              onDeactivate: (row) => setDeactivating(row),
              onActivate: reactivate,
            })}
          />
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

function classColumns({
  classes,
  reactivating,
  onEdit,
  onDeactivate,
  onActivate,
}: {
  classes: ClassInfo[];
  reactivating: number | null;
  onEdit: (row: ClassInfo) => void;
  onDeactivate: (row: ClassInfo) => void;
  onActivate: (row: ClassInfo) => void;
}): DataTableColumn<ClassInfo>[] {
  return [
    {
      key: 'class',
      header: 'Class',
      primary: true,
      cell: (row) => (
        <>
          <p className="font-medium text-ink">
            {row.name}
            {row.isFinal ? <Badge tone="violet" className="ml-1.5 md:hidden">Final</Badge> : null}
          </p>
          {row.code ? <p className="font-mono text-sm text-muted">{row.code}</p> : null}
        </>
      ),
    },
    {
      key: 'order',
      header: 'Order',
      align: 'right',
      cell: (row) => <span className="tabular-nums">{row.sortOrder}</span>,
    },
    {
      key: 'next',
      header: 'Next class',
      cell: (row) => {
        const next = classes.find((c) => c.id === row.nextClassId) ?? null;
        if (next) return <span className="text-sm text-slate-700">{next.name}</span>;
        if (row.isFinal) return <span className="text-sm text-violet-700">Graduates</span>;
        return <span className="text-sm text-muted">Auto (next by order)</span>;
      },
    },
    {
      key: 'final',
      header: 'Final',
      hideOnMobile: true,
      cell: (row) =>
        row.isFinal ? <Badge tone="violet">Final</Badge> : <span className="text-sm text-muted">—</span>,
    },
    {
      key: 'status',
      header: 'Status',
      highlight: true,
      cell: (row) => <Badge tone={row.active ? 'emerald' : 'slate'}>{row.active ? 'Active' : 'Inactive'}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      srOnlyHeader: true,
      sticky: true,
      cell: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <IconButton label="Edit class" icon={Pencil} variant="secondary" onClick={() => onEdit(row)} />
          {row.active ? (
            <IconButton
              label="Deactivate class"
              icon={PowerOff}
              variant="danger"
              onClick={() => onDeactivate(row)}
            />
          ) : (
            <IconButton
              label="Reactivate class"
              icon={Power}
              variant="secondary"
              disabled={reactivating === row.id}
              onClick={() => onActivate(row)}
            />
          )}
        </div>
      ),
    },
  ];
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
            <NumericInput id="class-order" maxDigits={3} value={sortOrder} onValueChange={setSortOrder} />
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
        <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-line bg-slate-50/60 px-3.5 py-3 text-sm text-slate-700">
          <input type="checkbox" checked={isFinal} onChange={(event) => setIsFinal(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-300" />
          <span>
            Final class
            <span className="block text-sm text-muted">Students in this class are eligible for graduation instead of promotion.</span>
          </span>
        </label>
        <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-line bg-slate-50/60 px-3.5 text-sm text-slate-700">
          <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="h-5 w-5 shrink-0 rounded border-slate-300" />
          Active
        </label>
        {error ? <p className="text-sm font-medium text-rose-600">{error}</p> : null}
      </div>
    </Modal>
  );
}

function PromotionTab() {
  const { data } = useApi<{ rows: ClassInfo[] }>('/classes');
  const rows = data?.rows ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary-soft/50 px-4 py-4 text-sm text-slate-700 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <span>Promotions are previewed and applied per session, with a full audit trail and batch revert.</span>
        <Link to="/promotions" className="w-full sm:w-auto">
          <Button size="sm" variant="primary" className="w-full sm:w-auto" icon={<ArrowRight className="h-4 w-4" />}>
            Open promotions
          </Button>
        </Link>
      </div>

      <Panel title="Promotion mapping" subtitle="Derived from the class order and next-class configuration." noPadding>
        {rows.length === 0 ? (
          <EmptyState icon={GraduationCap} title="No classes configured" description="Add classes and next-class mapping first." />
        ) : (
          <DataTable rows={rows} rowKey={(row) => row.id} columns={promotionColumns(rows)} />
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
            <div key={item.label} className="rounded-xl border border-line bg-white px-3.5 py-3">
              <p className="text-base font-semibold text-ink">{item.label}</p>
              <p className="mt-0.5 text-sm text-muted">{item.text}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

function promotionColumns(classes: ClassInfo[]): DataTableColumn<ClassInfo>[] {
  const ordered = sortClassesBySchoolSequence(classes);
  const isGraduationClass = (row: ClassInfo) => row.isFinal || /^hre(?:\s|$)/i.test(row.name.trim());
  const resolveNext = (row: ClassInfo) => {
    const final = isGraduationClass(row);
    const explicit = final ? null : classes.find((c) => c.id === row.nextClassId) ?? null;
    const index = ordered.findIndex((c) => c.id === row.id);
    const auto = index >= 0 ? ordered[index + 1] : null;
    return { explicit, next: explicit ?? (final ? null : auto ?? null) };
  };

  return [
    {
      key: 'from',
      header: 'From class',
      primary: true,
      cell: (row) => <span className="font-medium text-ink">{row.name}</span>,
    },
    {
      key: 'to',
      header: 'Promotes to',
      cell: (row) => {
        const { next } = resolveNext(row);
        if (isGraduationClass(row)) return <Badge tone="violet">Graduation</Badge>;
        if (next) {
          return (
            <span className="inline-flex items-center gap-1 text-sm text-slate-700">
              {next.name} <ArrowRight className="h-4 w-4 text-muted" />
            </span>
          );
        }
        return <span className="text-sm text-muted">No further class</span>;
      },
    },
    {
      key: 'rule',
      header: 'Rule',
      cell: (row) => (
        <span className="text-sm text-muted">
          {isGraduationClass(row)
            ? 'Final class — mark eligible for graduation'
            : resolveNext(row).explicit
              ? 'Explicit next class'
              : 'Automatic next by order'}
        </span>
      ),
    },
  ];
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
      <div className="grid gap-3 min-[380px]:grid-cols-2 sm:gap-4 md:grid-cols-3">
        <StatCard label="Latest month" value={latest ? monthLabel(latest.period) : '—'} sub={latest?.sessionName ?? 'No runs yet'} icon={CalendarRange} tone="indigo" />
        <StatCard label="Last students" value={latest?.students ?? 0} sub="Students processed" icon={Users} tone="sky" />
        <StatCard
          className="min-[380px]:col-span-2 md:col-span-1"
          label="Last total"
          value={<Money value={latest?.totalPaisa ?? 0} />}
          sub={latest ? formatDateTime(latest.createdAt) : '—'}
          icon={TrendingUp}
          tone="emerald"
        />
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
        <label className="mt-4 flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-3 text-sm text-amber-900">
          <input type="checkbox" checked={rebuild} onChange={(event) => setRebuild(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded border-amber-300" />
          <span>
            Rebuild existing obligations
            <span className="block text-sm text-amber-800">
              Recalculates the selected month using the latest contribution configuration. Past months remain frozen.
            </span>
          </span>
        </label>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" className="w-full sm:w-auto" icon={<RefreshCw className="h-4 w-4" />} onClick={generate} loading={busy} disabled={!month}>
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
          <DataTable
            rows={runs.data?.rows ?? []}
            rowKey={(run) => run.id}
            columns={generationColumns()}
          />
        )}
      </Panel>
    </div>
  );
}

function generationColumns(): DataTableColumn<GenerationRun>[] {
  return [
    {
      key: 'month',
      header: 'Month',
      primary: true,
      cell: (run) => <span className="font-medium text-ink">{monthLabel(run.period)}</span>,
    },
    {
      key: 'session',
      header: 'Session',
      cell: (run) => <span className="text-sm text-slate-700">{run.sessionName ?? '—'}</span>,
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      cell: (run) => <span className="tabular-nums">{run.students}</span>,
    },
    {
      key: 'obligations',
      header: 'Obligations',
      align: 'right',
      cell: (run) => <span className="tabular-nums">{run.obligations}</span>,
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      highlight: true,
      cell: (run) => (
        <span className="font-medium">
          <Money value={run.totalPaisa} />
        </span>
      ),
    },
    {
      key: 'generated',
      header: 'Generated',
      cell: (run) => (
        <>
          <span className="text-sm text-muted">{formatDateTime(run.createdAt)}</span>
          {run.generatedByName ? (
            <p className="text-sm text-muted">by {run.generatedByName}</p>
          ) : null}
        </>
      ),
    },
  ];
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
      <div className="flex flex-col gap-3 rounded-xl border border-primary/20 bg-primary-soft/50 px-4 py-4 text-sm text-slate-700 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <span>Roles and user permissions are managed in Users &amp; Access. The permissions below are enforced server-side.</span>
        {has('users.manage') ? (
          <Link to="/users" className="w-full sm:w-auto">
            <Button size="sm" variant="primary" className="w-full sm:w-auto" icon={<ArrowRight className="h-4 w-4" />}>
              Manage users &amp; roles
            </Button>
          </Link>
        ) : null}
      </div>

      <Panel title="Available permissions" subtitle="Grouped by module. Administrators automatically receive every permission.">
        <div className="grid gap-4 sm:grid-cols-2">
          {groups.map(([group, list]) => (
            <div key={group} className="rounded-xl border border-line bg-white px-3.5 py-3">
              <p className="text-base font-semibold text-ink">{group}</p>
              <ul className="mt-2 space-y-1.5">
                {list.map((permission) => (
                  <li key={permission.key} className="flex items-start gap-2 text-sm text-slate-700">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      {permission.label}
                      <span className="ml-1 break-all font-mono text-sm text-muted">{permission.key}</span>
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
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
        <Icon className="h-5 w-5" />
      </span>
      <div>
        <p className="text-sm text-muted">{label}</p>
        <p className="text-base font-medium text-ink">{value}</p>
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
        <Button size="sm" variant="primary" icon={<Plus className="h-4 w-4" />} onClick={openCreate}>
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
        <DataTable
          rows={vans}
          rowKey={(van) => van.id}
          columns={vanColumns({
            onEdit: openEdit,
            onToggleActive: toggleActive,
            onDelete: (van) => setDeleting(van),
          })}
        />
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
              <NumericInput id="van-fee" maxDigits={7} value={monthlyFee} onValueChange={setMonthlyFee} placeholder="0" />
            </Field>
            <Field label="Seating capacity" htmlFor="van-capacity">
              <NumericInput id="van-capacity" maxDigits={3} value={capacity} onValueChange={setCapacity} placeholder="Optional" />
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

function vanColumns({
  onEdit,
  onToggleActive,
  onDelete,
}: {
  onEdit: (van: VanInfo) => void;
  onToggleActive: (van: VanInfo) => void;
  onDelete: (van: VanInfo) => void;
}): DataTableColumn<VanInfo>[] {
  return [
    {
      key: 'van',
      header: 'Van',
      primary: true,
      cell: (van) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg bg-sky-50 px-2 py-0.5 font-mono text-sm font-semibold text-sky-700">
            {van.code}
          </span>
          <span className="font-medium text-ink">{van.name}</span>
        </div>
      ),
    },
    {
      key: 'driver',
      header: 'Driver',
      cell: (van) =>
        van.driverName ? (
          <span className="text-sm text-slate-700">
            {van.driverName}
            {van.driverPhone ? <span className="text-muted"> · {van.driverPhone}</span> : null}
          </span>
        ) : (
          <span className="text-sm text-muted">—</span>
        ),
    },
    {
      key: 'fee',
      header: 'Monthly fee',
      align: 'right',
      highlight: true,
      cell: (van) =>
        van.monthlyFeePaisa > 0 ? (
          <span className="font-medium">
            <Money value={van.monthlyFeePaisa} />
          </span>
        ) : (
          <span className="text-sm text-muted">Class/default</span>
        ),
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      cell: (van) => (
        <span className="text-sm text-slate-700">
          {van.studentCount ?? 0}
          {van.capacity ? <span className="text-muted"> / {van.capacity}</span> : null}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (van) => <Badge tone={van.active ? 'emerald' : 'slate'}>{van.active ? 'Active' : 'Inactive'}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      srOnlyHeader: true,
      sticky: true,
      cell: (van) => (
        <div className="flex justify-end gap-1.5">
          <IconButton label="Edit van" icon={Pencil} variant="secondary" onClick={() => onEdit(van)} />
          <IconButton
            label={van.active ? 'Deactivate van' : 'Activate van'}
            icon={van.active ? PowerOff : Power}
            variant="secondary"
            onClick={() => onToggleActive(van)}
          />
          <IconButton label="Delete van" icon={Trash2} variant="danger" onClick={() => onDelete(van)} />
        </div>
      ),
    },
  ];
}

