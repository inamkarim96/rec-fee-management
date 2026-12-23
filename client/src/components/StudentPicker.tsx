import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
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

const SEARCH_CACHE_TTL_MS = 15_000;
const SEARCH_CACHE_MAX_ENTRIES = 40;
const searchCache = new Map<string, { at: number; rows: StudentOption[] }>();

export function clearStudentSearchCache() {
  searchCache.clear();
}

function readSearchCache(key: string): StudentOption[] | null {
  const entry = searchCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > SEARCH_CACHE_TTL_MS) {
    searchCache.delete(key);
    return null;
  }
  // Keep recently-used entries at the end of the Map.
  searchCache.delete(key);
  searchCache.set(key, entry);
  return entry.rows;
}

function writeSearchCache(key: string, rows: StudentOption[]) {
  searchCache.set(key, { at: Date.now(), rows });
  while (searchCache.size > SEARCH_CACHE_MAX_ENTRIES) {
    const oldest = searchCache.keys().next().value;
    if (oldest === undefined) break;
    searchCache.delete(oldest);
  }
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false,
  );
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)');
    const onChange = () => setIsMobile(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return isMobile;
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
      <mark className="rounded bg-indigo-100 px-0.5 text-indigo-900">
        {text.slice(idx, idx + q.length)}
      </mark>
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
  const [menuStyle, setMenuStyle] = useState<CSSProperties | undefined>();
  const [mobileSearch, setMobileSearch] = useState(false);
  const [mobileViewport, setMobileViewport] = useState<CSSProperties>();
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const mobileDialogRef = useRef<HTMLDivElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestSeqRef = useRef(0);
  const isMobile = useIsMobile();
  const debouncedSearch = useDebounced(query, 100);
  const debouncedFather = useDebounced(fatherName ?? '', 100);

  useEffect(() => {
    if (!open || disabled) return;
    const params = new URLSearchParams();
    const q = debouncedSearch.trim();
    const father = debouncedFather.trim();
    if (q) params.set('search', q);
    if (father) params.set('fatherName', father);
    if (classId) params.set('classId', String(classId));
    if (sessionId) params.set('sessionId', String(sessionId));
    if (activeSessionOnly) params.set('activeSessionOnly', '1');
    if (transportOnly) params.set('transportOnly', '1');
    if (includeInactive) params.set('includeInactive', '1');
    params.set('limit', '30');
    const cacheKey = params.toString();
    const cached = readSearchCache(cacheKey);
    if (cached) {
      requestSeqRef.current += 1;
      setOptions(cached);
      setHighlight(0);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const seq = ++requestSeqRef.current;
    setLoading(true);
    api<{ rows: RawOption[] }>(`/students/options?${cacheKey}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        const rows = data.rows.map(toStudentOption);
        writeSearchCache(cacheKey, rows);
        setOptions(rows);
        setHighlight(0);
      })
      .catch(() => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        setOptions([]);
      })
      .finally(() => {
        if (!controller.signal.aborted && seq === requestSeqRef.current) setLoading(false);
      });
    return () => controller.abort();
  }, [
    debouncedSearch,
    debouncedFather,
    open,
    classId,
    sessionId,
    activeSessionOnly,
    transportOnly,
    includeInactive,
    disabled,
  ]);

  const openMobileSearch = () => {
    if (disabled) return;
    setQuery('');
    setHighlight(0);
    setOpen(true);
    setMobileSearch(true);
    setLoading(true);
  };

  const closeMobileSearch = () => {
    setMobileSearch(false);
    setOpen(false);
    setQuery('');
    setLoading(false);
  };

  useEffect(() => {
    if (!focusKey || disabled) return;
    setQuery('');
    const timer = window.setTimeout(() => {
      if (isMobile) {
        setOpen(true);
        setMobileSearch(true);
        setLoading(true);
      } else {
        setOpen(true);
        inputRef.current?.focus();
      }
    }, 30);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, disabled, isMobile]);

  useEffect(() => {
    if (autoFocus && !value && !disabled && !isMobile) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [autoFocus, value, classId, disabled, isMobile]);

  useEffect(() => {
    if (!open || mobileSearch || disabled) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, mobileSearch, disabled]);

  useEffect(() => {
    if (!mobileSearch) return;
    const viewport = window.visualViewport;
    const updateViewport = () => {
      if (!viewport) return;
      setMobileViewport({
        top: Math.round(viewport.offsetTop),
        height: Math.round(viewport.height),
      });
    };
    updateViewport();
    viewport?.addEventListener('resize', updateViewport);
    viewport?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('student-search-open');
    const focusTimer = window.setTimeout(() => mobileInputRef.current?.focus(), 30);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      document.body.classList.remove('student-search-open');
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, [mobileSearch]);

  // Close the full-screen mobile search automatically if the picker becomes disabled
  // or a student is selected.
  useEffect(() => {
    if ((disabled || value) && mobileSearch) {
      setMobileSearch(false);
      setOpen(false);
    }
  }, [disabled, value, mobileSearch]);

  const select = (student: StudentOption) => {
    onChange(student);
    setOpen(false);
    setMobileSearch(false);
    setQuery('');
    setLoading(false);
  };

  const clearSelection = () => {
    onChange(null);
    setQuery('');
    if (isMobile) {
      setOpen(true);
      setMobileSearch(true);
      setLoading(true);
    } else {
      setOpen(true);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  };

  useEffect(() => {
    if (!open || value || mobileSearch || isMobile) {
      setMenuStyle(undefined);
      return;
    }
    const viewport = window.visualViewport;
    const updatePosition = () => {
      const root = rootRef.current;
      if (!root) return;
      const rect = root.getBoundingClientRect();
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const width = Math.min(Math.max(rect.width, 460), viewportWidth - 16);
      const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));
      const below = Math.max(0, viewportBottom - rect.bottom - 12);
      const above = Math.max(0, rect.top - viewportTop - 12);
      const placeAbove = below < 200 && above > below;
      const available = placeAbove ? above : below;
      const height = Math.max(160, Math.min(380, available));
      const top = placeAbove ? rect.top - height - 6 : rect.bottom + 6;
      const nextStyle: CSSProperties = {
        position: 'fixed',
        left: Math.round(left),
        top: Math.round(top),
        width: Math.round(width),
        maxHeight: Math.round(height),
      };
      setMenuStyle((previous) => {
        if (
          previous &&
          previous.left === nextStyle.left &&
          previous.top === nextStyle.top &&
          previous.width === nextStyle.width &&
          previous.maxHeight === nextStyle.maxHeight
        )
          return previous;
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
  }, [open, value, mobileSearch, isMobile]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlight((v) => Math.min(Math.max(0, options.length - 1), v + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((v) => Math.max(0, v - 1));
    } else if (event.key === 'Enter') {
      if (options[highlight]) {
        event.preventDefault();
        select(options[highlight]);
      }
    } else if (event.key === 'Escape') {
      if (mobileSearch) closeMobileSearch();
      else setOpen(false);
    }
  };

  const onQueryChange = (next: string) => {
    setQuery(next);
    setHighlight(0);
    setLoading(true);
    if (!open) setOpen(true);
  };

  const renderResults = (mobile: boolean) => {
    if (loading && options.length === 0) {
      return (
        <p className={cx('px-3 py-8 text-center text-sm text-slate-400', mobile && 'py-10')}>
          Loading students…
        </p>
      );
    }
    if (options.length === 0) {
      return (
        <p className={cx('px-3 py-8 text-center text-sm text-slate-400', mobile && 'py-10')}>
          No matching {transportOnly ? 'transport ' : ''}students found
          {classId ? ' in this class' : ''}.
        </p>
      );
    }
    return options.map((option, index) => (
      <button
        key={option.id}
        type="button"
        onMouseEnter={() => setHighlight(index)}
        onClick={() => select(option)}
        className={cx(
          mobile
            ? 'touch-manipulation flex min-h-[64px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition active:bg-indigo-50'
            : 'touch-manipulation flex min-h-[56px] w-full items-center gap-2 rounded-lg px-2.5 py-2.5 text-left text-xs transition sm:grid sm:min-h-0 sm:grid-cols-[1.35fr_0.9fr_1.15fr_0.7fr] sm:py-2',
          index === highlight ? 'bg-indigo-50 text-indigo-950' : 'hover:bg-slate-50',
        )}
      >
        {mobile ? (
          <>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[15px] font-semibold text-slate-900">
                  <HighlightText text={option.name} query={debouncedSearch || query} />
                </span>
                {option.transportEnabled ? (
                  <span
                    title="Uses transport"
                    className="inline-flex shrink-0 items-center rounded bg-sky-50 px-1 py-0.5 text-[10px] font-medium text-sky-700 ring-1 ring-sky-200"
                  >
                    <Bus className="h-2.5 w-2.5" />
                  </span>
                ) : null}
              </span>
              <span className="mt-0.5 block truncate text-xs text-slate-500">
                <span className="font-mono">
                  <HighlightText text={option.registrationNo} query={debouncedSearch || query} />
                </span>
                {option.fatherName ? (
                  <>
                    {' · s/o '}
                    <HighlightText text={option.fatherName} query={fatherName || debouncedSearch || query} />
                  </>
                ) : null}
              </span>
            </span>
            <span className="shrink-0 text-right text-xs font-medium text-slate-600">
              {option.className ?? '—'}
            </span>
          </>
        ) : (
          <>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-1.5">
              <span className="flex items-center gap-1.5 truncate font-medium text-slate-900">
                <HighlightText text={option.name} query={debouncedSearch || query} />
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
                <HighlightText text={option.registrationNo} query={debouncedSearch || query} />
              </span>
              <span className="truncate text-[11px] text-slate-500 sm:hidden">
                s/o <HighlightText text={option.fatherName} query={fatherName || debouncedSearch || query} />
              </span>
            </span>
            <span className="hidden truncate font-mono text-[11px] text-slate-600 sm:block">
              <HighlightText text={option.registrationNo} query={debouncedSearch || query} />
            </span>
            <span className="hidden truncate text-slate-600 sm:block">
              <HighlightText text={option.fatherName} query={fatherName || debouncedSearch || query} />
            </span>
            <span className="flex shrink-0 items-center justify-end gap-1 truncate text-right font-medium text-slate-500">
              {option.className ?? '—'}
            </span>
          </>
        )}
      </button>
    ));
  };

  return (
    <div className="relative w-full min-w-0 max-w-full" ref={rootRef}>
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
              className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-indigo-700 transition hover:bg-white hover:text-indigo-900"
              aria-label="Change student"
            >
              <span>Change</span>
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      ) : isMobile ? (
        <button
          type="button"
          id={id}
          disabled={disabled}
          onClick={openMobileSearch}
          className="input flex items-center gap-2 text-left"
        >
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <span className={cx('truncate', query ? 'text-slate-900' : 'text-slate-400')}>
            {query || placeholder}
          </span>
        </button>
      ) : (
        <div className="relative w-full min-w-0">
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
            onClick={() => {
              if (!disabled) setOpen(true);
            }}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            autoComplete="off"
            className="input !w-full !min-w-0 max-w-full truncate pl-10 pr-9"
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
              className="absolute right-0.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Clear search text"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      )}

      {open && !value && !disabled && !mobileSearch && !isMobile
        ? createPortal(
            <div
              ref={menuRef}
              style={menuStyle ?? { position: 'fixed', left: 8, right: 8, top: 72 }}
              className="z-50 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
            >
              <div className="hidden shrink-0 grid-cols-[1.35fr_0.9fr_1.15fr_0.7fr] gap-2 border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 sm:grid">
                <span>Student Name</span>
                <span>Reg. No.</span>
                <span>Father&apos;s Name</span>
                <span className="text-right">Class</span>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
                {renderResults(false)}
              </div>
              {options.length > 0 ? (
                <div className="hidden shrink-0 items-center justify-between border-t border-slate-100 bg-slate-50/70 px-3 py-1.5 text-[10px] text-slate-400 sm:flex">
                  <span>↑↓ navigate · Enter to select · Esc to close</span>
                  <span>{options.length} shown</span>
                </div>
              ) : null}
            </div>,
            document.body,
          )
        : null}

      {mobileSearch && !disabled && !value
        ? createPortal(
            <div
              ref={mobileDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label="Search students"
              className="fixed inset-x-0 z-[100] flex flex-col bg-white"
              style={mobileViewport ?? { top: 0, height: '100dvh' }}
            >
              <div className="flex items-center gap-2 border-b border-slate-200 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
                <button
                  type="button"
                  onClick={closeMobileSearch}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                  aria-label="Close search"
                >
                  <X className="h-5 w-5" />
                </button>
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <h2 className="truncate text-base font-semibold text-slate-900">Search students</h2>
                </div>
              </div>
              <div className="border-b border-slate-100 p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={mobileInputRef}
                    type="search"
                    value={query}
                    placeholder={placeholder}
                    autoComplete="off"
                    enterKeyHint="search"
                    onChange={(event) => onQueryChange(event.target.value)}
                    onKeyDown={handleKeyDown}
                    className="input pl-10 pr-10 text-base"
                  />
                  {loading ? (
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                      <Spinner className="h-4 w-4" />
                    </span>
                  ) : query ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        onQueryChange('');
                        mobileInputRef.current?.focus();
                      }}
                      className="absolute right-1.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
                {classId ? (
                  <p className="mt-2 text-xs text-slate-500">
                    Searching only the selected class. Close and clear the class filter to search everyone.
                  </p>
                ) : null}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
                {renderResults(true)}
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-[11px] text-slate-400">
                <span>{options.length ? `${options.length} student${options.length === 1 ? '' : 's'} shown` : 'Type to search'}</span>
                <span>Tap a student to select</span>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
