import { Suspense, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { firstAllowedPath } from './lib/nav';
import { PageLoader } from './components/ui';
import Layout from './components/Layout';
import {
  AuditLogsPage,
  ClassesPage,
  ClassDetailPage,
  ClassWiseReportPage,
  ContributionCollectionPage,
  ContributionStructurePage,
  DailyReportPage,
  DashboardPage,
  LoginPage,
  MonthlyReportPage,
  PromotionsPage,
  QuickUpdatesPage,
  ReceiptDetailPage,
  ReceiptsPage,
  SessionDetailPage,
  SessionsPage,
  SettingsPage,
  StudentDetailPage,
  StudentsPage,
  UsersPage,
} from './lib/routeLoaders';
import { ForbiddenPage, NotFoundPage } from './pages/StatusPages';

function PageBoundary({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center">
          <PageLoader />
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page">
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
  if (has('dashboard.view')) {
    return (
      <PageBoundary>
        <DashboardPage />
      </PageBoundary>
    );
  }
  return <Navigate to={firstAllowedPath(has)} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <Suspense
            fallback={
              <div className="flex min-h-screen items-center justify-center bg-page">
                <PageLoader label="Loading sign in…" />
              </div>
            }
          >
            <LoginPage />
          </Suspense>
        }
      />

      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<HomeRedirect />} />

          <Route element={<RequirePermission permission="dashboard.view" />}>
            <Route
              path="dashboard"
              element={
                <PageBoundary>
                  <DashboardPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="students.view" />}>
            <Route
              path="students"
              element={
                <PageBoundary>
                  <StudentsPage />
                </PageBoundary>
              }
            />
            <Route
              path="students/:id"
              element={
                <PageBoundary>
                  <StudentDetailPage />
                </PageBoundary>
              }
            />
            <Route
              path="transport"
              element={
                <PageBoundary>
                  <StudentsPage transportOnly />
                </PageBoundary>
              }
            />
            <Route
              path="quick-updates"
              element={
                <PageBoundary>
                  <QuickUpdatesPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="classes.view" />}>
            <Route
              path="classes"
              element={
                <PageBoundary>
                  <ClassesPage />
                </PageBoundary>
              }
            />
            <Route
              path="classes/:id"
              element={
                <PageBoundary>
                  <ClassDetailPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="sessions.view" />}>
            <Route
              path="sessions"
              element={
                <PageBoundary>
                  <SessionsPage />
                </PageBoundary>
              }
            />
            <Route
              path="sessions/:id"
              element={
                <PageBoundary>
                  <SessionDetailPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="promotions.manage" />}>
            <Route
              path="promotions"
              element={
                <PageBoundary>
                  <PromotionsPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="payments.create" />}>
            <Route
              path="collect"
              element={
                <PageBoundary>
                  <ContributionCollectionPage />
                </PageBoundary>
              }
            />
            <Route
              path="quick-collect"
              element={
                <PageBoundary>
                  <ContributionCollectionPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="fees.view" />}>
            <Route
              path="contributions"
              element={
                <PageBoundary>
                  <ContributionStructurePage />
                </PageBoundary>
              }
            />
            <Route path="fees" element={<Navigate to="/contributions" replace />} />
          </Route>

          <Route element={<RequirePermission permission="reports.view" />}>
            <Route
              path="reports/daily"
              element={
                <PageBoundary>
                  <DailyReportPage />
                </PageBoundary>
              }
            />
            <Route
              path="reports/monthly"
              element={
                <PageBoundary>
                  <MonthlyReportPage />
                </PageBoundary>
              }
            />
            <Route
              path="reports/class-wise"
              element={
                <PageBoundary>
                  <ClassWiseReportPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="receipts.view" />}>
            <Route
              path="receipts"
              element={
                <PageBoundary>
                  <ReceiptsPage />
                </PageBoundary>
              }
            />
            <Route
              path="receipts/:id"
              element={
                <PageBoundary>
                  <ReceiptDetailPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="users.manage" />}>
            <Route
              path="users"
              element={
                <PageBoundary>
                  <UsersPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="audit.view" />}>
            <Route
              path="audit"
              element={
                <PageBoundary>
                  <AuditLogsPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route element={<RequirePermission permission="settings.manage" />}>
            <Route
              path="settings"
              element={
                <PageBoundary>
                  <SettingsPage />
                </PageBoundary>
              }
            />
          </Route>

          <Route
            path="forbidden"
            element={
              <PageBoundary>
                <ForbiddenPage />
              </PageBoundary>
            }
          />
          <Route
            path="*"
            element={
              <PageBoundary>
                <NotFoundPage />
              </PageBoundary>
            }
          />
        </Route>
      </Route>
    </Routes>
  );
}
