import { lazy } from 'react';

// Route-level code splitting keeps the initial login/dashboard bundle small.
// The same dynamic imports are referenced by prefetchRoute so hovering or
// focusing a navigation link starts downloading its page chunk immediately.
export const LoginPage = lazy(() => import('../pages/LoginPage'));
export const DashboardPage = lazy(() => import('../pages/DashboardPage'));
export const StudentsPage = lazy(() => import('../pages/StudentsPage'));
export const StudentDetailPage = lazy(() => import('../pages/StudentDetailPage'));
export const ClassesPage = lazy(() => import('../pages/ClassesPage'));
export const ClassDetailPage = lazy(() => import('../pages/ClassDetailPage'));
export const SessionsPage = lazy(() => import('../pages/SessionsPage'));
export const SessionDetailPage = lazy(() => import('../pages/SessionDetailPage'));
export const PromotionsPage = lazy(() => import('../pages/PromotionsPage'));
export const ContributionCollectionPage = lazy(() => import('../pages/ContributionCollectionPage'));
export const QuickUpdatesPage = lazy(() => import('../pages/QuickUpdatesPage'));
export const ContributionStructurePage = lazy(() => import('../pages/ContributionStructurePage'));
export const DailyReportPage = lazy(() => import('../pages/DailyReportPage'));
export const MonthlyReportPage = lazy(() => import('../pages/MonthlyReportPage'));
export const ClassWiseReportPage = lazy(() => import('../pages/ClassWiseReportPage'));
export const ReceiptsPage = lazy(() => import('../pages/ReceiptsPage'));
export const ReceiptDetailPage = lazy(() => import('../pages/ReceiptDetailPage'));
export const UsersPage = lazy(() => import('../pages/UsersPage'));
export const AuditLogsPage = lazy(() => import('../pages/AuditLogsPage'));
export const SettingsPage = lazy(() => import('../pages/SettingsPage'));

function loadForPath(pathname: string): (() => Promise<unknown>) | null {
  if (pathname === '/login') return () => import('../pages/LoginPage');
  if (pathname === '/' || pathname === '/dashboard') return () => import('../pages/DashboardPage');
  if (pathname.startsWith('/students/')) return () => import('../pages/StudentDetailPage');
  if (pathname === '/students' || pathname === '/transport') return () => import('../pages/StudentsPage');
  if (pathname === '/collect' || pathname === '/quick-collect') {
    return () => import('../pages/ContributionCollectionPage');
  }
  if (pathname === '/quick-updates') return () => import('../pages/QuickUpdatesPage');
  if (pathname.startsWith('/classes/')) return () => import('../pages/ClassDetailPage');
  if (pathname === '/classes') return () => import('../pages/ClassesPage');
  if (pathname.startsWith('/sessions/')) return () => import('../pages/SessionDetailPage');
  if (pathname === '/sessions') return () => import('../pages/SessionsPage');
  if (pathname === '/promotions') return () => import('../pages/PromotionsPage');
  if (pathname === '/contributions' || pathname === '/fees') {
    return () => import('../pages/ContributionStructurePage');
  }
  if (pathname === '/reports/daily') return () => import('../pages/DailyReportPage');
  if (pathname === '/reports/monthly') return () => import('../pages/MonthlyReportPage');
  if (pathname === '/reports/class-wise') return () => import('../pages/ClassWiseReportPage');
  if (pathname.startsWith('/receipts/')) return () => import('../pages/ReceiptDetailPage');
  if (pathname === '/receipts') return () => import('../pages/ReceiptsPage');
  if (pathname === '/users') return () => import('../pages/UsersPage');
  if (pathname === '/audit') return () => import('../pages/AuditLogsPage');
  if (pathname === '/settings') return () => import('../pages/SettingsPage');
  return null;
}

const prefetched = new Set<string>();

export function prefetchRoute(pathname: string) {
  if (!pathname || prefetched.has(pathname)) return;
  const loader = loadForPath(pathname);
  if (!loader) return;
  prefetched.add(pathname);
  // A failed prefetch should never break navigation; the route's own lazy()
  // call will retry the import when the user actually opens the page.
  loader().catch(() => {
    prefetched.delete(pathname);
  });
}
