import { NavLink } from 'react-router-dom';
import { BarChart3, CalendarDays, CalendarRange, type LucideIcon } from 'lucide-react';

const TABS: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/reports/daily', label: 'Daily report', icon: CalendarDays },
  { to: '/reports/monthly', label: 'Monthly report', icon: CalendarRange },
  { to: '/reports/class-wise', label: 'Class-wise report', icon: BarChart3 },
];

export default function ReportTabs() {
  return (
    <nav
      aria-label="Report pages"
      className="no-print mb-5 flex gap-1.5 overflow-x-auto rounded-xl border border-line bg-white p-1.5"
    >
      {TABS.map((tab) => {
        const Icon = tab.icon;
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              `inline-flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition sm:flex-none ${
                isActive
                  ? 'bg-primary text-white'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-ink'
              }`
            }
          >
            <Icon className="h-5 w-5 shrink-0" />
            {tab.label}
          </NavLink>
        );
      })}
    </nav>
  );
}
