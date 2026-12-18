import {
  BarChart3,
  Bus,
  CalendarDays,
  CalendarRange,
  FileBarChart2,
  GraduationCap,
  LayoutDashboard,
  ReceiptText,
  ScrollText,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  PencilLine,
  Users,
  Wallet,
  ArrowUpCircle,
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
  title: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Overview',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, permission: 'dashboard.view', end: true },
    ],
  },
  {
    title: 'Students',
    items: [
      { to: '/students', label: 'Students', icon: Users, permission: 'students.view' },
      { to: '/transport', label: 'Transport Students', icon: Bus, permission: 'students.view' },
      { to: '/classes', label: 'Classes', icon: GraduationCap, permission: 'classes.view' },
      { to: '/sessions', label: 'Academic Sessions', icon: CalendarRange, permission: 'sessions.view' },
      { to: '/promotions', label: 'Promotions', icon: ArrowUpCircle, permission: 'promotions.manage' },
    ],
  },
  {
    title: 'Finance',
    items: [
      { to: '/collect', label: 'Quick Contribution Collection', icon: Wallet, permission: 'payments.create' },
      { to: '/quick-updates', label: 'Quick Updates', icon: PencilLine, permission: 'students.view' },
      { to: '/receipts', label: 'Receipts', icon: ReceiptText, permission: 'receipts.view' },
      { to: '/contributions', label: 'Contribution Structure', icon: SlidersHorizontal, permission: 'fees.view' },
    ],
  },
  {
    title: 'Reports',
    items: [
      { to: '/reports/daily', label: 'Daily Collection', icon: CalendarDays, permission: 'reports.view' },
      { to: '/reports/monthly', label: 'Monthly Report', icon: CalendarRange, permission: 'reports.view' },
      { to: '/reports/class-wise', label: 'Class-wise Report', icon: BarChart3, permission: 'reports.view' },
    ],
  },
  {
    title: 'Administration',
    items: [
      { to: '/users', label: 'Users & Roles', icon: ShieldCheck, permission: 'users.manage' },
      { to: '/audit', label: 'Audit Logs', icon: ScrollText, permission: 'audit.view' },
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
  if (pathname === '/quick-collect') return 'Quick Contribution Collection';
  if (pathname.startsWith('/students/')) return 'Student Profile';
  if (pathname.startsWith('/classes/')) return 'Class Detail';
  if (pathname.startsWith('/receipts')) return 'Receipts';
  return 'REC Contribution Management';
}

// Kept for potential report-menu groupings in future pages.
export const REPORT_ICON = FileBarChart2;
