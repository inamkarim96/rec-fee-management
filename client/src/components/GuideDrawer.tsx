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
            <li key={index} className="flex gap-2.5 text-sm leading-relaxed text-slate-700">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
                {index + 1}
              </span>
              <span className="min-w-0">{step}</span>
            </li>
          ))}
        </ol>
      ) : null}

      {topic.tips && topic.tips.length > 0 ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-sky-800">
            <Lightbulb className="h-4 w-4" />
            Tips
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {topic.tips.map((tip, index) => (
              <li key={index} className="flex gap-2 text-sm leading-relaxed text-sky-900">
                <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" aria-hidden="true" />
                <span className="min-w-0">{tip}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {topic.avoid && topic.avoid.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-amber-800">
            <AlertTriangle className="h-4 w-4" />
            Avoid
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {topic.avoid.map((item, index) => (
              <li key={index} className="flex gap-2 text-sm leading-relaxed text-amber-900">
                <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                <span className="min-w-0">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {topic.faqs && topic.faqs.length > 0 ? (
        <dl className="space-y-2.5">
          {topic.faqs.map((faq) => (
            <div key={faq.question} className="rounded-xl border border-line bg-slate-50/70 p-3.5">
              <dt className="text-base font-semibold leading-snug text-ink">{faq.question}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-slate-700">{faq.answer}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {topic.link && canOpenLink(topic.link) ? (
        <button
          type="button"
          onClick={() => onOpenPage(topic.link as GuideLink)}
          className="inline-flex min-h-12 items-center gap-1.5 rounded-xl px-1 text-sm font-semibold text-primary transition hover:text-primary-hover"
        >
          {topic.link.label}
          <ArrowRight className="h-4 w-4" />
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
        className="animate-guide-in absolute inset-y-0 right-0 flex w-full flex-col overflow-hidden bg-white shadow-[-20px_0_60px_-20px_rgba(15,23,42,0.35)] sm:w-[460px] sm:max-w-[92vw] sm:rounded-l-2xl sm:border-l sm:border-line"
      >
        {/* Header */}
        <div className="shrink-0 border-b border-line bg-white px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-sm shadow-primary/25">
                <BookOpen className="h-6 w-6" />
              </span>
              <div className="min-w-0">
                <h2 id="guide-title" className="truncate text-lg font-semibold text-ink">
                  User guide
                </h2>
                <p className="truncate text-sm text-muted">
                  How to use the system properly{user ? ` · ${user.fullName}` : ''}
                </p>
              </div>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={close}
              className="-mr-1 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close user guide"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search the guide: receipts, promotions, import…"
              aria-label="Search the user guide"
              className="input pl-10 pr-12"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-0 top-1/2 inline-flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-xl text-muted transition hover:bg-slate-100 hover:text-ink"
                aria-label="Clear guide search"
              >
                <X className="h-5 w-5" />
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
              className="rounded-xl border border-line bg-white p-4 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                    <BookOpen className="h-4 w-4" />
                    On this page
                  </p>
                  <h3 className="mt-1 text-lg font-semibold text-ink">
                    {contextTopic.title}
                  </h3>
                  <p className="mt-0.5 text-sm leading-relaxed text-muted">{contextTopic.summary}</p>
                </div>
              </div>
              <div className="mt-3">
                <TopicBody topic={contextTopic} canOpenLink={canOpenLink} onOpenPage={openPage} />
              </div>
              {context.length > 1 ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                  <span className="text-sm font-medium text-muted">More for this page:</span>
                  {context.slice(1).map((topic) => (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => jumpToTopic(topic)}
                      className="min-h-12 rounded-xl bg-slate-100 px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-primary-soft hover:text-primary"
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
              className="rounded-xl border border-primary/20 bg-primary-soft/40 p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
                    <ListChecks className="h-4 w-4" />
                    Quick-start checklist
                  </p>
                  <h3 className="mt-1 text-base font-semibold text-ink">
                    {activeChecklist.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-muted">{activeChecklist.audience}</p>
                </div>
                {checklistDone > 0 ? (
                  <button
                    type="button"
                    onClick={resetChecklist}
                    className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold text-slate-600 transition hover:bg-white hover:text-ink"
                    title="Reset this checklist"
                  >
                    <RotateCcw className="h-4 w-4" />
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
                          'inline-flex min-h-12 items-center rounded-xl px-3.5 text-sm font-semibold transition',
                          selected
                            ? 'bg-primary text-white shadow-sm'
                            : 'bg-white text-slate-700 ring-1 ring-line hover:bg-slate-50',
                        )}
                      >
                        {checklist.title.replace(' quick start', '')}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              <div className="mt-3 flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-white ring-1 ring-primary/20">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{
                      width: `${activeChecklist.items.length ? Math.round((checklistDone / activeChecklist.items.length) * 100) : 0}%`,
                    }}
                  />
                </div>
                <span className="shrink-0 text-sm font-medium tabular-nums text-muted">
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
                      <div className="flex items-start gap-2 rounded-xl bg-white/90 p-2.5 ring-1 ring-line transition hover:ring-primary/30">
                        <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleChecklistItem(key)}
                            className="h-5 w-5 shrink-0 rounded border-slate-300 accent-primary"
                          />
                          <span
                            className={cx(
                              'min-w-0 text-sm leading-relaxed',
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
                            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-primary transition hover:bg-primary-soft hover:text-primary-hover"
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
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <p className="text-sm font-semibold text-slate-600">
                {searching ? 'Search results' : 'Full guide'}
              </p>
              <span className="text-sm text-muted">
                {searching
                  ? `${matchCount} ${matchCount === 1 ? 'topic' : 'topics'}`
                  : `${countTopics(sections)} topics`}
              </span>
            </div>

            {searching && !hasResults ? (
              <div className="rounded-xl border border-dashed border-line bg-white px-6 py-10 text-center">
                <CircleHelp className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-3 text-base font-semibold text-ink">
                  No guide topics match “{trimmedQuery}”
                </p>
                <p className="mt-1 text-sm leading-relaxed text-muted">
                  Try another word such as receipt, promotion, import, monthly or password.
                </p>
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="mt-2 inline-flex min-h-12 items-center rounded-xl px-3.5 text-sm font-semibold text-primary transition hover:bg-slate-50 hover:text-primary-hover"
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
                        className="flex min-h-12 w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-white disabled:cursor-default disabled:hover:bg-transparent"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-slate-600 ring-1 ring-line">
                          <Icon className="h-5 w-5" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-base font-semibold text-ink">
                          {section.title}
                        </span>
                        <span className="shrink-0 text-sm text-muted">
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
                                className="scroll-mt-3 overflow-hidden rounded-xl border border-line bg-white"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenTopics((previous) => ({ ...previous, [topic.id]: !previous[topic.id] }))
                                  }
                                  aria-expanded={isOpen}
                                  disabled={searching}
                                  className="flex min-h-12 w-full items-center gap-2 px-3.5 py-3 text-left transition hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent"
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-base font-semibold leading-snug text-slate-800">
                                      {topic.title}
                                    </span>
                                    <span className="mt-0.5 block text-sm leading-relaxed text-muted">
                                      {topic.summary}
                                    </span>
                                  </span>
                                  {!searching ? (
                                    <ChevronDown
                                      className={cx(
                                        'h-4 w-4 shrink-0 text-muted transition',
                                        isOpen && 'rotate-180',
                                      )}
                                    />
                                  ) : null}
                                </button>
                                {isOpen ? (
                                  <div className="border-t border-line px-3.5 py-3.5">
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

          <p className="px-2 text-center text-sm leading-relaxed text-muted">
            Checklist progress is saved on this device only. Need access to a page? Ask your administrator.
          </p>
        </div>
      </aside>
    </div>,
    document.body,
  );
}
