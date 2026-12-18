import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { firstAllowedPath } from './lib/nav';
import { PageLoader } from './components/ui';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import StudentsPage from './pages/StudentsPage';
import StudentDetailPage from './pages/StudentDetailPage';
import ClassesPage from './pages/ClassesPage';
import ClassDetailPage from './pages/ClassDetailPage';
import SessionsPage from './pages/SessionsPage';
import SessionDetailPage from './pages/SessionDetailPage';
import PromotionsPage from './pages/PromotionsPage';
import ContributionCollectionPage from './pages/ContributionCollectionPage';
import QuickUpdatesPage from './pages/QuickUpdatesPage';
import ContributionStructurePage from './pages/ContributionStructurePage';
import DailyReportPage from './pages/DailyReportPage';
import MonthlyReportPage from './pages/MonthlyReportPage';
import ClassWiseReportPage from './pages/ClassWiseReportPage';
import ReceiptsPage from './pages/ReceiptsPage';
import ReceiptDetailPage from './pages/ReceiptDetailPage';
import UsersPage from './pages/UsersPage';
import AuditLogsPage from './pages/AuditLogsPage';
import SettingsPage from './pages/SettingsPage';
import { ForbiddenPage, NotFoundPage } from './pages/StatusPages';

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <PageLoader label="Preparing your workspace…" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <Outlet />;
}

function RequirePermission({ permission }: { permission: string }) {
  const { has } = useAuth();
  if (!has(permission)) return <ForbiddenPage />;
  return <Outlet />;
}

function HomeRedirect() {
  const { has } = useAuth();
  if (has('dashboard.view')) return <DashboardPage />;
  return <Navigate to={firstAllowedPath(has)} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<HomeRedirect />} />

          <Route element={<RequirePermission permission="dashboard.view" />}>
            <Route path="dashboard" element={<DashboardPage />} />
          </Route>

          <Route element={<RequirePermission permission="students.view" />}>
            <Route path="students" element={<StudentsPage />} />
            <Route path="students/:id" element={<StudentDetailPage />} />
            <Route path="transport" element={<StudentsPage transportOnly />} />
            <Route path="quick-updates" element={<QuickUpdatesPage />} />
          </Route>

          <Route element={<RequirePermission permission="classes.view" />}>
            <Route path="classes" element={<ClassesPage />} />
            <Route path="classes/:id" element={<ClassDetailPage />} />
          </Route>

          <Route element={<RequirePermission permission="sessions.view" />}>
            <Route path="sessions" element={<SessionsPage />} />
            <Route path="sessions/:id" element={<SessionDetailPage />} />
          </Route>

          <Route element={<RequirePermission permission="promotions.manage" />}>
            <Route path="promotions" element={<PromotionsPage />} />
          </Route>

          <Route element={<RequirePermission permission="payments.create" />}>
            <Route path="collect" element={<ContributionCollectionPage />} />
            <Route path="quick-collect" element={<ContributionCollectionPage />} />
          </Route>

          <Route element={<RequirePermission permission="fees.view" />}>
            <Route path="contributions" element={<ContributionStructurePage />} />
            <Route path="fees" element={<Navigate to="/contributions" replace />} />
          </Route>

          <Route element={<RequirePermission permission="reports.view" />}>
            <Route path="reports/daily" element={<DailyReportPage />} />
            <Route path="reports/monthly" element={<MonthlyReportPage />} />
            <Route path="reports/class-wise" element={<ClassWiseReportPage />} />
          </Route>

          <Route element={<RequirePermission permission="receipts.view" />}>
            <Route path="receipts" element={<ReceiptsPage />} />
            <Route path="receipts/:id" element={<ReceiptDetailPage />} />
          </Route>

          <Route element={<RequirePermission permission="users.manage" />}>
            <Route path="users" element={<UsersPage />} />
          </Route>

          <Route element={<RequirePermission permission="audit.view" />}>
            <Route path="audit" element={<AuditLogsPage />} />
          </Route>

          <Route element={<RequirePermission permission="settings.manage" />}>
            <Route path="settings" element={<SettingsPage />} />
          </Route>

          <Route path="forbidden" element={<ForbiddenPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
