import {
  useEffect,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Loader2,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react';
import { cx, initials, statusLabel, statusTone } from '../lib/format';

/* -------------------------------------------------------------------------- */
/* Buttons                                                                    */
/* -------------------------------------------------------------------------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'dark';
type ButtonSize = 'sm' | 'md' | 'lg';

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-indigo-600 text-white shadow-sm shadow-indigo-600/20 hover:bg-indigo-700 disabled:bg-indigo-300',
  secondary:
    'border border-slate-200 bg-white text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:bg-slate-50 hover:text-slate-900 disabled:text-slate-400',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-400',
  danger:
    'bg-rose-600 text-white shadow-sm shadow-rose-600/20 hover:bg-rose-700 disabled:bg-rose-300',
  success:
    'bg-emerald-600 text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-700 disabled:bg-emerald-300',
  dark: 'bg-slate-900 text-white shadow-sm hover:bg-slate-800 disabled:bg-slate-400',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-10 gap-1.5 rounded-lg px-3 text-xs sm:h-8 sm:px-2.5',
  md: 'h-11 gap-2 rounded-xl px-4 text-sm sm:h-10 sm:px-3.5',
  lg: 'h-12 gap-2 rounded-xl px-5 text-sm sm:h-11',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  className,
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition active:scale-[0.985] disabled:cursor-not-allowed disabled:active:scale-100',
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  icon: Icon,
  variant = 'ghost',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  icon: LucideIcon;
  variant?: ButtonVariant;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx(
        'inline-flex h-11 w-11 items-center justify-center rounded-xl transition disabled:cursor-not-allowed disabled:opacity-50 sm:h-8 sm:w-8 sm:rounded-lg',
        variant === 'ghost' && 'text-slate-500 hover:bg-slate-100 hover:text-slate-900',
        variant === 'secondary' && 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50',
        variant === 'danger' && 'text-rose-500 hover:bg-rose-50 hover:text-rose-700',
        className,
      )}
      {...props}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* Layout primitives                                                          */
/* -------------------------------------------------------------------------- */

export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('card', className)} {...props}>
      {children}
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  action,
  children,
  className,
  bodyClassName,
  noPadding = false,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  noPadding?: boolean;
}) {
  return (
    <section className={cx('card overflow-hidden', className)}>
      {title || action ? (
        <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3.5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-3 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 className="section-title">{title}</h2>
            {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          {action ? (
            <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
              {action}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className={cx(!noPadding && 'p-4 sm:p-6', bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
      <div className="min-w-0">
        {eyebrow ? (
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600">
            {eyebrow}
          </div>
        ) : null}
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-subtitle">{subtitle}</p> : null}
      </div>
      {actions ? (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">{actions}</div>
      ) : null}
    </div>
  );
}

export function Divider({ className }: { className?: string }) {
  return <div className={cx('h-px w-full bg-slate-100', className)} />;
}

/* -------------------------------------------------------------------------- */
/* Badges & status                                                            */
/* -------------------------------------------------------------------------- */

export function Badge({
  children,
  tone = 'slate',
  className,
}: {
  children: ReactNode;
  tone?: 'slate' | 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'violet';
  className?: string;
}) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-600 ring-slate-500/15',
    indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-600/15',
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
    amber: 'bg-amber-50 text-amber-700 ring-amber-600/15',
    rose: 'bg-rose-50 text-rose-700 ring-rose-600/15',
    sky: 'bg-sky-50 text-sky-700 ring-sky-600/15',
    violet: 'bg-violet-50 text-violet-700 ring-violet-600/15',
  };
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
        statusTone(status),
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {label ?? statusLabel(status)}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Form fields                                                                */
/* -------------------------------------------------------------------------- */

export function Field({
  label,
  hint,
  error,
  required,
  htmlFor,
  children,
  className,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {label ? (
        <label className="label" htmlFor={htmlFor}>
          {label}
          {required ? <span className="ml-0.5 text-rose-500">*</span> : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({
  className,
  invalid,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input className={cx('input', invalid && 'input-error', className)} {...props} />;
}

export function Select({
  className,
  invalid,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <span className="relative block">
      <select className={cx('input appearance-none pr-10', invalid && 'input-error', className)} {...props}>
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
      />
    </span>
  );
}

export function Textarea({
  className,
  invalid,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return (
    <textarea className={cx('input min-h-[84px] resize-y', invalid && 'input-error', className)} {...props} />
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  className,
  autoFocus,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="input h-10 pl-9 pr-11"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute right-0 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          aria-label="Clear search"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal                                                                      */
/* -------------------------------------------------------------------------- */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeOnBackdrop = true,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  closeOnBackdrop?: boolean;
}) {
  const [viewportStyle, setViewportStyle] = useState<CSSProperties | undefined>();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);

    const viewport = window.visualViewport;
    const updateViewport = () => {
      if (!viewport) return;
      setViewportStyle({
        height: `${Math.round(viewport.height)}px`,
        top: `${Math.round(viewport.offsetTop)}px`,
        bottom: 'auto',
      });
    };
    updateViewport();
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', onKeyDown);
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      setViewportStyle(undefined);
    };
  }, [open, onClose]);

  if (!open) return null;

  const widths = {
    sm: 'max-w-md',
    md: 'max-w-xl',
    lg: 'max-w-3xl',
    xl: 'max-w-5xl',
    '2xl': 'max-w-6xl',
  };

  return createPortal(
    <div
      className="animate-fade-in fixed inset-0 z-[100] overflow-y-auto bg-slate-950/45 backdrop-blur-[2px] sm:p-6"
      style={viewportStyle}
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div className="flex h-full min-h-full min-w-0 items-end justify-center sm:items-center">
        <div
          role="dialog"
          aria-modal="true"
          aria-label={typeof title === 'string' ? title : 'Dialog'}
          className={cx(
            'app-dialog animate-slide-up relative flex max-h-[92%] w-full min-w-0 flex-col overflow-hidden rounded-t-3xl bg-white shadow-[0_30px_80px_-20px_rgba(15,23,42,0.4)] sm:max-h-[calc(100%-3rem)] sm:rounded-2xl',
            widths[size],
          )}
        >
          <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-slate-200 sm:hidden" />
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
              {description ? <p className="mt-0.5 text-sm text-slate-500">{description}</p> : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-mr-1.5 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close dialog"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="app-dialog-body min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">{children}</div>
          {footer ? (
            <div className="modal-footer flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4 sm:pb-4">
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  loading = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger' | 'success';
  loading?: boolean;
  children?: ReactNode;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <div
          className={cx(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
            tone === 'danger' ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600',
          )}
        >
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          {description ? (
            <div className="text-sm leading-relaxed text-slate-600">{description}</div>
          ) : null}
          {children ? <div className="mt-4">{children}</div> : null}
        </div>
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Data display                                                               */
/* -------------------------------------------------------------------------- */

const statTones: Record<string, { wrap: string; icon: string; accent: string }> = {
  indigo: { wrap: 'bg-indigo-50 ring-1 ring-inset ring-indigo-100', icon: 'text-indigo-600', accent: 'bg-indigo-500' },
  emerald: { wrap: 'bg-emerald-50 ring-1 ring-inset ring-emerald-100', icon: 'text-emerald-600', accent: 'bg-emerald-500' },
  amber: { wrap: 'bg-amber-50 ring-1 ring-inset ring-amber-100', icon: 'text-amber-600', accent: 'bg-amber-500' },
  rose: { wrap: 'bg-rose-50 ring-1 ring-inset ring-rose-100', icon: 'text-rose-600', accent: 'bg-rose-500' },
  sky: { wrap: 'bg-sky-50 ring-1 ring-inset ring-sky-100', icon: 'text-sky-600', accent: 'bg-sky-500' },
  violet: { wrap: 'bg-violet-50 ring-1 ring-inset ring-violet-100', icon: 'text-violet-600', accent: 'bg-violet-500' },
  slate: { wrap: 'bg-slate-100 ring-1 ring-inset ring-slate-200', icon: 'text-slate-600', accent: 'bg-slate-400' },
};

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'indigo',
  onClick,
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon: LucideIcon;
  tone?: keyof typeof statTones;
  onClick?: () => void;
  className?: string;
}) {
  const colors = statTones[tone] ?? statTones.indigo;
  return (
    <div
      onClick={onClick}
      className={cx(
        'card group relative overflow-hidden p-3.5 sm:p-5',
        onClick &&
          'cursor-pointer transition hover:-translate-y-0.5 hover:shadow-md hover:ring-1 hover:ring-indigo-200',
        className,
      )}
    >
      <span className={cx('absolute inset-x-0 top-0 h-1', colors.accent)} aria-hidden="true" />
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500 sm:text-[12px]">{label}</p>
          <div className="mt-1.5 min-w-0 break-words text-[15px] font-semibold leading-tight tracking-tight text-slate-900 tabular-nums sm:mt-2 sm:text-[22px] xl:text-[26px]">
            {value}
          </div>
        </div>
        <div
          className={cx(
            'hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:flex sm:h-10 sm:w-10',
            colors.wrap,
          )}
        >
          <Icon className={cx('h-4.5 w-4.5 sm:h-5 sm:w-5', colors.icon)} />
        </div>
      </div>
      {sub ? <div className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-slate-500 sm:mt-2 sm:text-xs">{sub}</div> : null}
    </div>
  );
}

export function Avatar({
  name,
  size = 'md',
  className,
}: {
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const sizes = {
    xs: 'h-7 w-7 text-[10px]',
    sm: 'h-8 w-8 text-[11px]',
    md: 'h-10 w-10 text-xs',
    lg: 'h-12 w-12 text-sm',
    xl: 'h-16 w-16 text-lg',
  };
  const palette = [
    'from-indigo-500 to-violet-500',
    'from-emerald-500 to-teal-500',
    'from-amber-500 to-orange-500',
    'from-sky-500 to-blue-500',
    'from-rose-500 to-pink-500',
    'from-fuchsia-500 to-purple-500',
  ];
  const hash = [...name].reduce((acc, char) => acc + char.charCodeAt(0), 0);
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-semibold text-white shadow-sm',
        palette[hash % palette.length],
        sizes[size],
        className,
      )}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function ProgressBar({
  value,
  tone = 'indigo',
  className,
}: {
  value: number;
  tone?: 'indigo' | 'emerald' | 'amber' | 'rose';
  className?: string;
}) {
  const tones = {
    indigo: 'bg-indigo-500',
    emerald: 'bg-emerald-500',
    amber: 'bg-amber-500',
    rose: 'bg-rose-500',
  };
  return (
    <div className={cx('h-1.5 w-full overflow-hidden rounded-full bg-slate-100', className)}>
      <div
        className={cx('h-full rounded-full transition-all', tones[tone])}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  className,
}: {
  items: { key: T; label: ReactNode; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={cx('flex w-full max-w-full flex-wrap gap-1 rounded-xl bg-slate-100 p-1 sm:inline-flex sm:w-auto sm:flex-nowrap sm:overflow-x-auto no-scrollbar', className)}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => onChange(item.key)}
          className={cx(
            'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition sm:min-h-9 sm:shrink-0',
            value === item.key
              ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200'
              : 'text-slate-500 hover:bg-white/60 hover:text-slate-800',
          )}
        >
          {item.label}
          {item.count !== undefined ? (
            <span
              className={cx(
                'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                value === item.key ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-200 text-slate-500',
              )}
            >
              {item.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Inbox,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-slate-900">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('h-5 w-5 animate-spin text-indigo-600', className)} />;
}

export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-slate-500">
      <Spinner className="h-6 w-6" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="card flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <div>
        <h3 className="text-sm font-semibold text-slate-900">Could not load this page</h3>
        <p className="mt-1 max-w-md text-sm text-slate-500">{message}</p>
      </div>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-slate-100">
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div key={rowIndex}>
          <div className="flex items-start gap-3 px-4 py-3.5 lg:hidden">
            <div className="skeleton h-9 w-9 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="skeleton h-4 w-2/3" />
              <div className="skeleton h-3 w-1/3" />
              <div className="skeleton h-3 w-1/2" />
            </div>
            <div className="skeleton h-4 w-14 shrink-0" />
          </div>
          <div className="hidden items-center gap-4 px-4 py-4 lg:flex">
            {Array.from({ length: cols }).map((__, colIndex) => (
              <div
                key={colIndex}
                className={cx('skeleton h-4 min-w-0 flex-1', colIndex === 0 ? 'max-w-40' : 'max-w-24')}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  total,
  pageSize,
  onPageChange,
  label = 'records',
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  label?: string;
}) {
  if (total === 0) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  return (
    <div className="flex flex-col gap-2 border-t border-slate-100 px-3 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4">
      <p className="text-center sm:text-left">
        Showing <span className="font-medium text-slate-700">{start}</span>–
        <span className="font-medium text-slate-700">{end}</span> of{' '}
        <span className="font-medium text-slate-700">{total.toLocaleString()}</span> {label}
      </p>
      <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
        <Button
          size="sm"
          variant="secondary"
          className="flex-1 sm:flex-none"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          icon={<ChevronLeft className="h-3.5 w-3.5" />}
        >
          Previous
        </Button>
        <span className="shrink-0 px-1 text-xs font-medium text-slate-600">
          Page {page} of {Math.max(1, totalPages)}
        </span>
        <Button
          size="sm"
          variant="secondary"
          className="flex-1 sm:flex-none"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function InfoRow({
  label,
  value,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('flex items-start justify-between gap-3 py-2.5 sm:gap-4', className)}>
      <span className="shrink-0 text-xs font-medium uppercase tracking-wide text-slate-400">{label}</span>
      <span className="min-w-0 break-words text-right text-sm font-medium text-slate-800">{value}</span>
    </div>
  );
}

export function BackLink({
  to,
  children,
  className,
}: {
  to: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Link
      to={to}
      className={cx(
        'no-print inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-indigo-700',
        className,
      )}
    >
      <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
      {children}
    </Link>
  );
}

export function FilterChip({
  label,
  onClear,
  className,
}: {
  label: ReactNode;
  onClear: () => void;
  className?: string;
}) {
  const text = typeof label === 'string' ? label : 'filter';
  return (
    <span
      className={cx(
        'inline-flex min-h-10 max-w-full items-center gap-0.5 rounded-full border border-indigo-200 bg-indigo-50 py-0.5 pl-3 pr-1 text-xs font-medium text-indigo-700',
        className,
      )}
    >
      <span className="min-w-0 break-words">{label}</span>
      <button
        type="button"
        onClick={onClear}
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-indigo-500 transition hover:bg-indigo-100"
        aria-label={`Remove ${text} filter`}
      >
        <X className="h-4 w-4" />
      </button>
    </span>
  );
}

type SummaryMetricTone = 'default' | 'strong' | 'positive' | 'negative';

export interface SummaryMetric {
  label: ReactNode;
  value: ReactNode;
  tone?: SummaryMetricTone;
}

const summaryMetricToneClasses: Record<SummaryMetricTone, string> = {
  default: 'font-medium text-slate-700',
  strong: 'font-medium text-slate-900',
  positive: 'font-medium text-emerald-600',
  negative: 'font-medium text-rose-600',
};

/**
 * Compact labelled money/metric triplets used on mobile data cards.
 * Labels and values sit on one row on very narrow phones and switch to
 * three columns from 360px upward.
 */
export function SummaryMetrics({
  items,
  className,
}: {
  items: SummaryMetric[];
  className?: string;
}) {
  return (
    <div
      className={cx(
        'grid grid-cols-1 gap-1 text-[11px] min-[360px]:grid-cols-3 min-[360px]:gap-2',
        className,
      )}
    >
      {items.map((item, index) => (
        <div
          key={typeof item.label === 'string' ? item.label : index}
          className={cx(
            'flex items-baseline justify-between gap-2 min-[360px]:block',
            index === items.length - 1 && 'min-[360px]:text-right',
          )}
        >
          <p className="text-slate-400">{item.label}</p>
          <p className={cx('min-w-0 break-words', summaryMetricToneClasses[item.tone ?? 'default'])}>
            {item.value}
          </p>
        </div>
      ))}
    </div>
  );
}

export function Money({
  value,
  className,
  muted = false,
  tone = 'default',
}: {
  value: number;
  className?: string;
  muted?: boolean;
  tone?: 'default' | 'positive' | 'negative' | 'sky' | 'indigo';
}) {
  const toneClass = muted
    ? 'text-slate-500'
    : tone === 'positive'
      ? 'text-emerald-700'
      : tone === 'negative'
        ? 'text-rose-600'
        : tone === 'sky'
          ? 'text-sky-700'
          : tone === 'indigo'
            ? 'text-indigo-700'
            : 'text-slate-900';
  const formatted = new Intl.NumberFormat('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format((value ?? 0) / 100);
  return (
    <span className={cx('tabular-nums', toneClass, className)}>
      <span className="mr-0.5 text-[0.85em] font-normal text-slate-400">Rs</span>
      {formatted}
    </span>
  );
}
