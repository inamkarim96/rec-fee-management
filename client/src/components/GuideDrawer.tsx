import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  ChevronDown,
  CircleHelp,
  Compass,
  ExternalLink,
  Lightbulb,
  ListChecks,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { cx } from '../lib/format';
import {
  GUIDE_CHECKLIST_STORAGE_KEY,
  buildChecklists,
  contextTopics,
  countTopics,
  filterGuideSections,
  visibleGuideSections,
  type GuideLink,
  type GuideTopic,
} from '../lib/guide';

const SECTION_ICONS: Record<string, LucideIcon> = {
  'getting-started': Compass,
  setup: Settings2,
  students: Users,
  collection: Wallet,
  reports: BarChart3,
  administration: ShieldCheck,
  faq: CircleHelp,
};

type ChecklistProgress = Record<string, boolean>;

function readProgress(): ChecklistProgress {
  try {
    const raw = window.localStorage.getItem(GUIDE_CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter((entry): entry is [string, boolean] => entry[1] === true),
    );
  } catch {
    return {};
  }
}

function TopicBody({
  topic,
  canOpenLink,
  onOpenPage,
}: {
  topic: GuideTopic;
  canOpenLink: (link: GuideLink) => boolean;
  onOpenPage: (link: GuideLink) => void;
}) {
  return (
    <div className="space-y-3">
      {topic.steps.length > 0 ? (
        <ol className="space-y-2">
          {topic.steps.map((step, index) => (
            <li key={index} className="flex gap-2.5 text-[13px] leading-relaxed text-slate-600">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-700">
                {index + 1}
              </span>
              <span className="min-w-0">{step}</span>
            </li>
          ))}
        </ol>
      ) : null}

      {topic.tips && topic.tips.length > 0 ? (
        <div className="rounded-xl border border-sky-100 bg-sky-50/70 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-sky-700">
            <Lightbulb className="h-3.5 w-3.5" />
            Tips
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {topic.tips.map((tip, index) => (
              <li key={index} className="flex gap-2 text-xs leading-relaxed text-sky-900">
                <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-sky-500" aria-hidden="true" />
                <span className="min-w-0">{tip}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {topic.avoid && topic.avoid.length > 0 ? (
        <div className="rounded-xl border border-amber-100 bg-amber-50/80 p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5" />
            Avoid
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {topic.avoid.map((item, index) => (
              <li key={index} className="flex gap-2 text-xs leading-relaxed text-amber-900">
                <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                <span className="min-w-0">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {topic.faqs && topic.faqs.length > 0 ? (
        <dl className="space-y-2.5">
          {topic.faqs.map((faq) => (
            <div key={faq.question} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <dt className="text-[13px] font-semibold leading-snug text-slate-800">{faq.question}</dt>
              <dd className="mt-1 text-xs leading-relaxed text-slate-600">{faq.answer}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {topic.link && canOpenLink(topic.link) ? (
        <button
          type="button"
          onClick={() => onOpenPage(topic.link as GuideLink)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-indigo-600 transition hover:text-indigo-800"
        >
          {topic.link.label}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export default function GuideDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { has, user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [openTopics, setOpenTopics] = useState<Record<string, boolean>>({});
  const [activeChecklistId, setActiveChecklistId] = useState<string | null>(null);
  const [progress, setProgress] = useState<ChecklistProgress>(readProgress);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const panelRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const sections = useMemo(() => visibleGuideSections(has), [has]);
  const context = useMemo(() => contextTopics(sections, location.pathname), [sections, location.pathname]);
  const checklists = useMemo(() => buildChecklists(has), [has]);

  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length > 0;
  const searchedSections = useMemo(
    () => (searching ? filterGuideSections(sections, trimmedQuery) : sections),
    [sections, searching, trimmedQuery],
  );
  const matchCount = searching ? countTopics(searchedSections) : 0;

  const activeChecklist = checklists.find((item) => item.id === activeChecklistId) ?? checklists[0];
  const checklistDone = activeChecklist
    ? activeChecklist.items.reduce(
        (total, _item, index) => total + (progress[`${activeChecklist.id}:${index}`] ? 1 : 0),
        0,
      )
    : 0;

  const close = useCallback(() => onCloseRef.current(), []);
  const canOpenLink = useCallback((link: GuideLink) => !link.permission || has(link.permission), [has]);
  const openPage = useCallback(
    (link: GuideLink) => {
      navigate(link.to);
      close();
    },
    [navigate, close],
  );

  // Save checklist progress on this device.
  useEffect(() => {
    try {
      window.localStorage.setItem(GUIDE_CHECKLIST_STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // Storage can be unavailable (private mode); progress simply stays in memory.
    }
  }, [progress]);

  // Reset view state, lock background scroll, move focus in and trap it while open.
  useEffect(() => {
    if (!open) return;

    const visible = visibleGuideSections(has);
    const matchedIds = new Set(contextTopics(visible, location.pathname).map((topic) => topic.id));
    const nextCollapsed: Record<string, boolean> = {};
    for (const section of visible) {
      const relevant = section.topics.some((topic) => matchedIds.has(topic.id));
      nextCollapsed[section.id] = !(section.id === 'getting-started' || relevant);
    }
    setQuery('');
    setOpenTopics({});
    setCollapsed(nextCollapsed);
    bodyRef.current?.scrollTo({ top: 0 });

    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
    // Initialise only when the panel opens; navigation while open closes the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const jumpToTopic = (topic: GuideTopic) => {
    const section = sections.find((item) => item.topics.some((entry) => entry.id === topic.id));
    if (section) setCollapsed((previous) => ({ ...previous, [section.id]: false }));
    setOpenTopics((previous) => ({ ...previous, [topic.id]: true }));
    window.setTimeout(() => {
      document.getElementById(`guide-topic-${topic.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const toggleChecklistItem = (key: string) => {
    setProgress((previous) => {
      const next = { ...previous };
      if (next[key]) delete next[key];
      else next[key] = true;
      return next;
    });
  };

  const resetChecklist = () => {
    if (!activeChecklist) return;
    setProgress((previous) => {
      const next = { ...previous };
      activeChecklist.items.forEach((_item, index) => {
        delete next[`${activeChecklist.id}:${index}`];
      });
      return next;
    });
  };

  const contextTopic = context[0];
  const hasResults = searchedSections.length > 0;

  return createPortal(
    <div className="no-print fixed inset-0 z-[90]" role="presentation">
      <div
        className="animate-fade-in absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]"
        onClick={close}
        role="presentation"
      />

      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        className="animate-guide-in absolute inset-y-0 right-0 flex w-full flex-col overflow-hidden bg-white shadow-[-20px_0_60px_-20px_rgba(15,23,42,0.35)] sm:w-[460px] sm:max-w-[92vw] sm:rounded-l-2xl sm:border-l sm:border-slate-200"
      >
        {/* Header */}
        <div className="shrink-0 border-b border-slate-100 bg-white px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-600/25">
                <BookOpen className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <h2 id="guide-title" className="truncate text-[15px] font-semibold tracking-tight text-slate-900">
                  User guide
                </h2>
                <p className="truncate text-[11px] text-slate-500">
                  How to use the system properly{user ? ` · ${user.fullName}` : ''}
                </p>
              </div>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={close}
              className="-mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close user guide"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search the guide: receipts, promotions, import…"
              aria-label="Search the user guide"
              className="input h-11 pl-9 pr-11 sm:h-10"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-0 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                aria-label="Clear guide search"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Body */}
        <div
          ref={bodyRef}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-slate-50/70 px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-5"
        >
          {/* Contextual help for the current page */}
          {!searching && contextTopic ? (
            <section
              aria-label="Help for this page"
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-indigo-600">
                    <BookOpen className="h-3.5 w-3.5" />
                    On this page
                  </p>
                  <h3 className="mt-1 text-[15px] font-semibold tracking-tight text-slate-900">
                    {contextTopic.title}
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{contextTopic.summary}</p>
                </div>
              </div>
              <div className="mt-3">
                <TopicBody topic={contextTopic} canOpenLink={canOpenLink} onOpenPage={openPage} />
              </div>
              {context.length > 1 ? (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
                  <span className="text-[11px] font-medium text-slate-400">More for this page:</span>
                  {context.slice(1).map((topic) => (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => jumpToTopic(topic)}
                      className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      {topic.title}
                    </button>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Role-based quick-start checklist */}
          {!searching && activeChecklist ? (
            <section
              aria-label="Quick-start checklist"
              className="rounded-2xl border border-indigo-100 bg-gradient-to-b from-indigo-50/80 to-white p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-indigo-600">
                    <ListChecks className="h-3.5 w-3.5" />
                    Quick-start checklist
                  </p>
                  <h3 className="mt-1 text-sm font-semibold tracking-tight text-slate-900">
                    {activeChecklist.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-500">{activeChecklist.audience}</p>
                </div>
                {checklistDone > 0 ? (
                  <button
                    type="button"
                    onClick={resetChecklist}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-slate-500 transition hover:bg-white hover:text-slate-800"
                    title="Reset this checklist"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                ) : null}
              </div>

              {checklists.length > 1 ? (
                <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Checklists">
                  {checklists.map((checklist) => {
                    const selected = checklist.id === activeChecklist.id;
                    return (
                      <button
                        key={checklist.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setActiveChecklistId(checklist.id)}
                        className={cx(
                          'inline-flex min-h-11 items-center rounded-full px-3 text-[11px] font-semibold transition',
                          selected
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50',
                        )}
                      >
                        {checklist.title.replace(' quick start', '')}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              <div className="mt-3 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white ring-1 ring-indigo-100">
                  <div
                    className="h-full rounded-full bg-indigo-500 transition-all"
                    style={{
                      width: `${activeChecklist.items.length ? Math.round((checklistDone / activeChecklist.items.length) * 100) : 0}%`,
                    }}
                  />
                </div>
                <span className="shrink-0 text-[11px] font-medium tabular-nums text-slate-500">
                  {checklistDone}/{activeChecklist.items.length}
                </span>
              </div>

              <ul className="mt-3 space-y-1.5">
                {activeChecklist.items.map((item, index) => {
                  const key = `${activeChecklist.id}:${index}`;
                  const checked = Boolean(progress[key]);
                  const link = item.link && canOpenLink(item.link) ? item.link : null;
                  return (
                    <li key={key}>
                      <div className="flex items-start gap-2 rounded-xl bg-white/90 p-2.5 ring-1 ring-slate-100 transition hover:ring-indigo-200">
                        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleChecklistItem(key)}
                            className="h-5 w-5 shrink-0 rounded border-slate-300 accent-indigo-600"
                          />
                          <span
                            className={cx(
                              'min-w-0 text-xs leading-relaxed',
                              checked ? 'text-slate-400 line-through' : 'text-slate-700',
                            )}
                          >
                            {item.label}
                          </span>
                        </label>
                        {link ? (
                          <button
                            type="button"
                            onClick={() => openPage(link)}
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-indigo-500 transition hover:bg-indigo-50 hover:text-indigo-700"
                            aria-label={`Open ${link.label}`}
                            title={link.label}
                          >
                            <ExternalLink className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {/* Manual */}
          <div>
            <div className="mb-2 flex items-center justify-between px-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                {searching ? 'Search results' : 'Full guide'}
              </p>
              <span className="text-[11px] text-slate-400">
                {searching
                  ? `${matchCount} ${matchCount === 1 ? 'topic' : 'topics'}`
                  : `${countTopics(sections)} topics`}
              </span>
            </div>

            {searching && !hasResults ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center">
                <CircleHelp className="mx-auto h-7 w-7 text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-800">
                  No guide topics match “{trimmedQuery}”
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Try another word such as receipt, promotion, import, monthly or password.
                </p>
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="mt-2 inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-semibold text-indigo-600 transition hover:bg-slate-50 hover:text-indigo-800"
                >
                  Clear search
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {searchedSections.map((section) => {
                  const Icon = SECTION_ICONS[section.id] ?? BookOpen;
                  const isCollapsed = !searching && Boolean(collapsed[section.id]);
                  return (
                    <section key={section.id} id={`guide-section-${section.id}`}>
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsed((previous) => ({ ...previous, [section.id]: !previous[section.id] }))
                        }
                        aria-expanded={!isCollapsed}
                        disabled={searching}
                        className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-white disabled:cursor-default disabled:hover:bg-transparent"
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-slate-500 ring-1 ring-slate-200">
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-tight text-slate-900">
                          {section.title}
                        </span>
                        <span className="shrink-0 text-[11px] text-slate-400">
                          {section.topics.length} {section.topics.length === 1 ? 'topic' : 'topics'}
                        </span>
                        {!searching ? (
                          <ChevronDown
                            className={cx(
                              'h-4 w-4 shrink-0 text-slate-400 transition',
                              !isCollapsed && 'rotate-180',
                            )}
                          />
                        ) : null}
                      </button>

                      {!isCollapsed ? (
                        <div className="mt-1 space-y-2">
                          {section.topics.map((topic) => {
                            const isOpen = searching || Boolean(openTopics[topic.id]);
                            return (
                              <div
                                key={topic.id}
                                id={`guide-topic-${topic.id}`}
                                className="scroll-mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenTopics((previous) => ({ ...previous, [topic.id]: !previous[topic.id] }))
                                  }
                                  aria-expanded={isOpen}
                                  disabled={searching}
                                  className="flex w-full items-center gap-2 px-3.5 py-3 text-left transition hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent"
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-[13px] font-semibold leading-snug text-slate-800">
                                      {topic.title}
                                    </span>
                                    <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                                      {topic.summary}
                                    </span>
                                  </span>
                                  {!searching ? (
                                    <ChevronDown
                                      className={cx(
                                        'h-4 w-4 shrink-0 text-slate-400 transition',
                                        isOpen && 'rotate-180',
                                      )}
                                    />
                                  ) : null}
                                </button>
                                {isOpen ? (
                                  <div className="border-t border-slate-100 px-3.5 py-3.5">
                                    <TopicBody topic={topic} canOpenLink={canOpenLink} onOpenPage={openPage} />
                                  </div>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </section>
                  );
                })}
              </div>
            )}
          </div>

          <p className="px-2 text-center text-[11px] leading-relaxed text-slate-400">
            Checklist progress is saved on this device only. Need access to a page? Ask your administrator.
          </p>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
