import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  GraduationCap,
  Loader2,
  ReceiptText,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { cachedGet, readApiCache, useDebounced } from '../lib/api';
import { cx, formatDate, formatMoney } from '../lib/format';
import type { SearchResults } from '../lib/types';

interface PaletteItem {
  key: string;
  label: string;
  sub: string;
  to: string;
  icon: typeof UserRound;
  tone: string;
}

export default function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const [viewportStyle, setViewportStyle] = useState<CSSProperties>();
  const requestSeq = useRef(0);
  const debounced = useDebounced(query, 120);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setResults(null);
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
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
      viewport?.removeEventListener('resize', updateViewport);
      viewport?.removeEventListener('scroll', updateViewport);
      setViewportStyle(undefined);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const term = debounced.trim();
    const seq = ++requestSeq.current;
    if (term.length < 2) {
      setResults(null);
      setLoading(false);
      return;
    }
    const path = `/search?q=${encodeURIComponent(term)}`;
    const cached = readApiCache<SearchResults>(path);
    if (cached) {
      setResults(cached);
      setActive(0);
      setLoading(false);
      return;
    }
    setLoading(true);
    cachedGet<SearchResults>(path)
      .then((data) => {
        if (seq !== requestSeq.current) return;
        setResults(data);
        setActive(0);
      })
      .catch(() => {
        if (seq === requestSeq.current) setResults(null);
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
  }, [debounced, open]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!results) return [];
    return [
      ...results.students.map((student) => ({
        key: `student-${student.id}`,
        label: student.name,
        sub: `${student.registrationNo} · ${student.className ?? 'Unassigned'} · ${student.fatherName}`,
        to: `/students/${student.id}`,
        icon: UserRound,
        tone: 'bg-indigo-50 text-indigo-600',
      })),
      ...results.payments.map((payment) => ({
        key: `payment-${payment.id}`,
        label: payment.receiptNo || payment.transactionNo,
        sub: `${payment.receiptNo && payment.transactionNo ? `${payment.transactionNo} · ` : ''}${payment.studentName} · ${formatMoney(payment.amountPaisa)} · ${formatDate(payment.paymentDate)}`,
        to: `/receipts?search=${encodeURIComponent(payment.transactionNo)}`,
        icon: ReceiptText,
        tone: 'bg-emerald-50 text-emerald-700',
      })),
      ...results.classes.map((klass) => ({
        key: `class-${klass.id}`,
        label: klass.name,
        sub: klass.active ? 'Active class' : 'Inactive class',
        to: `/classes/${klass.id}`,
        icon: GraduationCap,
        tone: 'bg-amber-50 text-amber-700',
      })),
    ];
  }, [results]);

  const go = (item: PaletteItem) => {
    onClose();
    navigate(item.to);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActive((value) => (items.length ? (value + 1) % items.length : 0));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActive((value) => (items.length ? (value - 1 + items.length) % items.length : 0));
      } else if (event.key === 'Enter' && items[active]) {
        event.preventDefault();
        go(items[active]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!open) return null;

  const term = query.trim();
  const pending = term.length >= 2 && debounced.trim() !== term;
  const busy = loading || pending;

  return createPortal(
    <div
      className="animate-fade-in fixed inset-0 z-[110] flex items-end justify-center bg-slate-950/45 backdrop-blur-[3px] sm:items-start sm:p-6"
      style={viewportStyle}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div className="animate-slide-up flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-line bg-white shadow-[0_30px_90px_-20px_rgba(15,23,42,0.5)] sm:mt-[6vh] sm:rounded-2xl">
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-slate-200 sm:hidden" />
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5 sm:gap-3 sm:px-4 sm:py-3">
          <Search className="ml-1 h-5 w-5 shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search students, receipts, classes…"
            enterKeyHint="search"
            aria-label="Search students, receipts and classes"
            className="min-h-12 min-w-0 flex-1 border-0 bg-transparent text-base text-ink outline-none placeholder:text-slate-400"
          />
          {busy ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" /> : null}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-muted transition hover:bg-slate-100 hover:text-ink"
            aria-label="Close search"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 sm:max-h-[60vh]">
          {term.length < 2 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-base font-medium text-slate-700">Search across the whole system</p>
              <p className="mt-1 text-sm text-muted">
                Type at least two characters — student name, registration no, receipt no or class.
              </p>
            </div>
          ) : items.length === 0 && !busy ? (
            <div className="px-4 py-10 text-center">
              <p className="text-base font-medium text-slate-700">No results for “{term}”</p>
              <p className="mt-1 text-sm text-muted">Try a different name, number or class.</p>
            </div>
          ) : items.length === 0 && busy ? (
            <div className="flex items-center justify-center gap-2 px-4 py-10 text-muted">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
              <span className="text-base">Searching…</span>
            </div>
          ) : (
            <div className="space-y-1">
              {items.map((item, index) => (
                <button
                  key={item.key}
                  type="button"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => go(item)}
                  className={cx(
                    'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition',
                    index === active ? 'bg-slate-100' : 'hover:bg-slate-50',
                  )}
                >
                  <span
                    className={cx(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                      item.tone,
                    )}
                  >
                    <item.icon className="h-5 w-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-medium text-ink">
                      {item.label}
                    </span>
                    <span className="block truncate text-sm text-muted">{item.sub}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-slate-50/70 px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-sm text-muted sm:pb-2">
          <span className="hidden items-center gap-3 sm:flex">
            <span>
              <span className="kbd">↑</span> <span className="kbd">↓</span> navigate
            </span>
            <span>
              <span className="kbd">Enter</span> open
            </span>
            <span>
              <span className="kbd">Esc</span> close
            </span>
          </span>
          <span className="sm:hidden">
            {items.length ? `Tap a result to open · ${items.length} found` : 'Type to search'}
          </span>
          <span className="hidden sm:inline">{items.length ? `${items.length} result${items.length === 1 ? '' : 's'}` : ''}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
