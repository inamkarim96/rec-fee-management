import {
  ArrowUpCircle,
  BarChart3,
  Bus,
  CalendarDays,
  CalendarRange,
  FileBarChart2,
  GraduationCap,
  Home,
  PencilLine,
  ReceiptText,
  ScrollText,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  permission: string;
  end?: boolean;
  badge?: string;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    items: [
      { to: '/', label: 'Home', icon: Home, permission: 'dashboard.view', end: true },
      { to: '/collect', label: 'Collect fee', icon: Wallet, permission: 'payments.create' },
    ],
  },
  {
    title: 'Students',
    items: [
      { to: '/students', label: 'Students', icon: Users, permission: 'students.view' },
      { to: '/transport', label: 'Transport students', icon: Bus, permission: 'students.view' },
      { to: '/quick-updates', label: 'Quick updates', icon: PencilLine, permission: 'students.view' },
    ],
  },
  {
    items: [
      { to: '/receipts', label: 'Receipts', icon: ReceiptText, permission: 'receipts.view' },
    ],
  },
  {
    title: 'Reports',
    items: [
      { to: '/reports/daily', label: 'Daily report', icon: CalendarDays, permission: 'reports.view' },
      { to: '/reports/monthly', label: 'Monthly report', icon: CalendarRange, permission: 'reports.view' },
      { to: '/reports/class-wise', label: 'Class-wise report', icon: BarChart3, permission: 'reports.view' },
    ],
  },
  {
    title: 'School setup',
    items: [
      { to: '/classes', label: 'Classes', icon: GraduationCap, permission: 'classes.view' },
      { to: '/sessions', label: 'Sessions', icon: CalendarRange, permission: 'sessions.view' },
      { to: '/promotions', label: 'Promotions', icon: ArrowUpCircle, permission: 'promotions.manage' },
      { to: '/contributions', label: 'Fee structure', icon: SlidersHorizontal, permission: 'fees.view' },
    ],
  },
  {
    title: 'Admin',
    items: [
      { to: '/users', label: 'Users', icon: ShieldCheck, permission: 'users.manage' },
      { to: '/audit', label: 'Audit log', icon: ScrollText, permission: 'audit.view' },
      { to: '/settings', label: 'Settings', icon: Settings, permission: 'settings.manage' },
    ],
  },
];

export const ALL_NAV_ITEMS = NAV_SECTIONS.flatMap((section) => section.items);

export function firstAllowedPath(has: (permission: string) => boolean): string {
  const item = ALL_NAV_ITEMS.find((entry) => has(entry.permission));
  return item?.to ?? '/forbidden';
}

export function findNavTitle(pathname: string): string {
  const match = ALL_NAV_ITEMS.filter((item) =>
    item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`),
  ).sort((a, b) => b.to.length - a.to.length)[0];
  if (match) return match.label;
  if (pathname === '/quick-collect') return 'Collect fee';
  if (pathname.startsWith('/students/')) return 'Student profile';
  if (pathname.startsWith('/classes/')) return 'Class details';
  if (pathname.startsWith('/sessions/')) return 'Session details';
  if (pathname.startsWith('/receipts/')) return 'Receipt';
  return 'School fee management';
}

// Kept for potential report-menu groupings in future pages.
export const REPORT_ICON = FileBarChart2;
