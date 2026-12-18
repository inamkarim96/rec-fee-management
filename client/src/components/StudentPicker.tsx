import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Bus, Search, UserRound, X } from 'lucide-react';
import { api, useDebounced } from '../lib/api';
import { cx } from '../lib/format';
import { Spinner } from './ui';

export interface StudentOption {
  id: number;
  registrationNo: string;
  name: string;
  fatherName: string;
  status: string;
  classId: number | null;
  className: string | null;
  sessionId?: number | null;
  sessionName?: string | null;
  transportEnabled?: boolean;
  transportFeePaisa?: number | null;
}

interface RawOption {
  id: number;
  registration_no: string;
  name: string;
  father_name: string;
  status: string;
  class_id: number | null;
  class_name: string | null;
  session_id?: number | null;
  session_name?: string | null;
  transport_enabled?: number | boolean;
  transport_fee_paisa?: number | null;
}

export function toStudentOption(raw: RawOption): StudentOption {
  return {
    id: raw.id,
    registrationNo: raw.registration_no,
    name: raw.name,
    fatherName: raw.father_name,
    status: raw.status,
    classId: raw.class_id,
    className: raw.class_name,
    sessionId: raw.session_id ?? null,
    sessionName: raw.session_name ?? null,
    transportEnabled: Boolean(raw.transport_enabled),
    transportFeePaisa: raw.transport_fee_paisa ?? null,
  };
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const idx = lower.indexOf(q.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-indigo-100 px-0.5 text-indigo-900">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export default function StudentPicker({
  id,
  value,
  onChange,
  classId,
  sessionId,
  fatherName,
  activeSessionOnly = false,
  transportOnly = false,
  includeInactive = false,
  disabled,
  placeholder = 'Type student name, registration no, or father’s name…',
  autoFocus,
  focusKey = 0,
}: {
  id?: string;
  value: StudentOption | null;
  onChange: (student: StudentOption | null) => void;
  classId?: number | null;
  sessionId?: number;
  fatherName?: string;
  activeSessionOnly?: boolean;
  transportOnly?: boolean;
  includeInactive?: boolean;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  focusKey?: number;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<StudentOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [keyboardMenuStyle, setKeyboardMenuStyle] = useState<CSSProperties | undefined>();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debouncedSearch = useDebounced(query, 140);
  const debouncedFather = useDebounced(fatherName ?? '', 140);

  useEffect(() => {
    if (!open || disabled) return;
    const controller = new AbortController();
    setLoading(true);
    setOptions([]);
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
    if (debouncedFather.trim()) params.set('fatherName', debouncedFather.trim());
    if (classId) params.set('classId', String(classId));
    if (sessionId) params.set('sessionId', String(sessionId));
    if (activeSessionOnly) params.set('activeSessionOnly', '1');
    if (transportOnly) params.set('transportOnly', '1');
    if (includeInactive) params.set('includeInactive', '1');
    params.set('limit', '30');
    api<{ rows: RawOption[] }>(`/students/options?${params}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setOptions(data.rows.map(toStudentOption));
        setHighlight(0);
      })
      .catch(() => {
        if (!controller.signal.aborted) setOptions([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedSearch, debouncedFather, open, classId, sessionId, activeSessionOnly, transportOnly, includeInactive, disabled]);

  useEffect(() => {
    if (focusKey > 0 && !disabled) {
      setQuery('');
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [focusKey, disabled]);

  useEffect(() => {
    if (autoFocus && !value && !disabled) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [autoFocus, value, classId, disabled]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const select = (student: StudentOption) => {
    onChange(student);
    setOpen(false);
    setQuery('');
  };

  const clearSelection = () => {
    onChange(null);
    setQuery('');
    setOpen(true);
    window.setTimeout(() => inputRef.current?.focus(), 20);
  };

  useEffect(() => {
    if (!open || value) {
      setKeyboardMenuStyle(undefined);
      return;
    }
    const viewport = window.visualViewport;
    const updatePosition = () => {
      const root = rootRef.current;
      if (!root) return;
      const rect = root.getBoundingClientRect();
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const keyboardVisible =
        document.body.classList.contains('keyboard-open') ||
        (viewport?.height != null && viewport.height < window.innerHeight * 0.78);
      const mobile = window.matchMedia('(max-width: 639px)').matches;
      if (!keyboardVisible || !mobile) {
        setKeyboardMenuStyle(undefined);
        return;
      }

      const above = Math.max(0, rect.top - viewportTop - 8);
      const below = Math.max(0, viewportBottom - rect.bottom - 8);
      const placeAbove = below < 220 && above > below;
      const available = placeAbove ? above : below;
      const height = Math.min(340, available >= 120 ? available : Math.max(120, viewportBottom - viewportTop - 16));
      const top = available < 120
        ? viewportTop + 8
        : placeAbove
          ? rect.top - height - 8
          : rect.bottom + 8;
      const nextStyle: CSSProperties = {
        position: 'fixed',
        left: Math.round(rect.left),
        top: Math.round(top),
        width: Math.round(rect.width),
        maxHeight: Math.round(height),
      };
      setKeyboardMenuStyle((previous) => {
        if (
          previous &&
          previous.left === nextStyle.left &&
          previous.top === nextStyle.top &&
          previous.width === nextStyle.width &&
          previous.maxHeight === nextStyle.maxHeight
        ) return previous;
        return nextStyle;
      });
    };
    updatePosition();
    viewport?.addEventListener('resize', updatePosition);
    viewport?.addEventListener('scroll', updatePosition);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('focusin', updatePosition);
    return () => {
      viewport?.removeEventListener('resize', updatePosition);
      viewport?.removeEventListener('scroll', updatePosition);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('focusin', updatePosition);
    };
  }, [open, value]);

  return (
    <div className="relative" ref={rootRef}>
      {value ? (
        <div
          className={cx(
            'flex items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/40 px-3 py-2',
            disabled && 'bg-slate-50 opacity-70',
          )}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
            <UserRound className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{value.name}</p>
            <p className="truncate text-xs text-slate-600">
              <span className="font-mono">{value.registrationNo}</span> · {value.className ?? 'Unassigned'} · s/o {value.fatherName}
            </p>
          </div>
          {!disabled ? (
            <button
              type="button"
              onClick={clearSelection}
              className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-indigo-700 transition hover:bg-white hover:text-indigo-900"
              aria-label="Change student"
            >
              <span>Change</span>
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            ref={inputRef}
            id={id}
            type="text"
            value={query}
            disabled={disabled}
            onFocus={() => {
              if (!disabled) setOpen(true);
            }}
            onChange={(event) => {
              setQuery(event.target.value);
              setOptions([]);
              setLoading(true);
              if (!open) setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                if (!open) setOpen(true);
                else setHighlight((v) => Math.min(Math.max(0, options.length - 1), v + 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setHighlight((v) => Math.max(0, v - 1));
              } else if (event.key === 'Enter') {
                if (open && options[highlight]) {
                  event.preventDefault();
                  select(options[highlight]);
                }
              } else if (event.key === 'Escape') {
                setOpen(false);
              }
            }}
            placeholder={placeholder}
            autoComplete="off"
            className="input pl-10 pr-9"
          />
          {loading ? (
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
              <Spinner className="h-4 w-4" />
            </span>
          ) : query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
              aria-label="Clear search text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      )}

      {open && !value && !disabled ? (
        <div
          style={keyboardMenuStyle}
          className="absolute z-50 mt-1.5 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          <div className="hidden grid-cols-[1.35fr_0.9fr_1.15fr_0.7fr] gap-2 border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 sm:grid">
            <span>Student Name</span>
            <span>Reg. No.</span>
            <span>Father&apos;s Name</span>
            <span className="text-right">Class</span>
          </div>
          <div
            style={keyboardMenuStyle ? { maxHeight: 'calc(100% - 2.75rem)' } : undefined}
            className="max-h-[60vh] overflow-y-auto overscroll-contain p-1 sm:max-h-72"
          >
            {options.length === 0 && !loading ? (
              <p className="px-3 py-6 text-center text-sm text-slate-400">
                No matching {transportOnly ? 'transport ' : ''}students found{classId ? ' in this class' : ''}.
              </p>
            ) : (
              options.map((option, index) => (
                <button
                  key={option.id}
                  type="button"
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => select(option)}
                  className={cx(
                    'touch-manipulation flex min-h-[56px] w-full items-center gap-2 rounded-lg px-2.5 py-2.5 text-left text-xs transition sm:grid sm:min-h-0 sm:grid-cols-[1.35fr_0.9fr_1.15fr_0.7fr] sm:py-2',
                    index === highlight ? 'bg-indigo-50 text-indigo-950' : 'hover:bg-slate-50',
                  )}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-1.5">
                    <span className="flex items-center gap-1.5 truncate font-medium text-slate-900">
                      <HighlightText text={option.name} query={query} />
                      {option.transportEnabled ? (
                        <span
                          title="Uses transport"
                          className="inline-flex shrink-0 items-center rounded bg-sky-50 px-1 py-0.5 text-[10px] font-medium text-sky-700 ring-1 ring-sky-200"
                        >
                          <Bus className="h-2.5 w-2.5" />
                        </span>
                      ) : null}
                    </span>
                    <span className="truncate font-mono text-[11px] text-slate-500 sm:hidden">
                      <HighlightText text={option.registrationNo} query={query} />
                    </span>
                    <span className="truncate text-[11px] text-slate-500 sm:hidden">
                      s/o <HighlightText text={option.fatherName} query={fatherName || query} />
                    </span>
                  </span>
                  <span className="hidden truncate font-mono text-[11px] text-slate-600 sm:block">
                    <HighlightText text={option.registrationNo} query={query} />
                  </span>
                  <span className="hidden truncate text-slate-600 sm:block">
                    <HighlightText text={option.fatherName} query={fatherName || query} />
                  </span>
                  <span className="flex shrink-0 items-center justify-end gap-1 truncate text-right font-medium text-slate-500">
                    {option.className ?? '—'}
                  </span>
                </button>
              ))
            )}
          </div>
          {options.length > 0 ? (
            <div className="hidden items-center justify-between border-t border-slate-100 bg-slate-50/70 px-3 py-1.5 text-[10px] text-slate-400 sm:flex">
              <span>↑↓ navigate · Enter to select · Esc to close</span>
              <span>{options.length} shown</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
