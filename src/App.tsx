import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { SetupStatus } from './backend/types';
import { PrintNotice, useCanSeeMessages } from './components/shell';
import { useApp } from './context/App';
import { ERRORS } from './lib/errors';
import { Loading, Notice, ToastHost } from './components/ui';
import Layout from './components/Layout';
import SiteLayout from './components/SiteLayout';
import AuthPage, { ConsentPage } from './pages/Auth';
import Dashboard from './pages/Dashboard';
import Applications from './pages/Applications';
import ApplicationPage from './pages/ApplicationPage';
import People from './pages/People';
import Projects from './pages/Projects';
import Payments from './pages/Payments';
import ProfilePage from './pages/ProfilePage';
import Notifications from './pages/Notifications';
import { DemoGateway, DemoMessages } from './pages/Demo';

// These pages are larger or used by fewer people, so they load when needed.
const Estimates = lazy(() => import('./pages/Estimates'));
const EstimatePage = lazy(() => import('./pages/EstimatePage'));
const SoilReports = lazy(() => import('./pages/SoilReports'));
const SoilReportPage = lazy(() => import('./pages/SoilReportPage'));
const Construction = lazy(() => import('./pages/Construction'));
const ConstructionPage = lazy(() => import('./pages/ConstructionPage'));
const Setup = lazy(() => import('./pages/Setup'));
const Market = lazy(() => import('./pages/Market'));
const OfferPage = lazy(() => import('./pages/OfferPage'));
const Flats = lazy(() => import('./pages/Flats'));
const Property = lazy(() => import('./pages/Property'));
const Portfolio = lazy(() => import('./pages/Portfolio'));
const UsersPage = lazy(() => import('./pages/Users'));
const UserDashboards = lazy(() => import('./pages/UserDashboards'));
const Config = lazy(() => import('./pages/Config'));
const Audit = lazy(() => import('./pages/Audit'));
const Reports = lazy(() => import('./pages/Reports'));

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Notice tone="bad" role="alert">
        <p>এই পাতাটি দেখানো যায়নি। / This page could not be shown.</p>
        <button type="button" className="btn mt-2" onClick={() => window.location.reload()}>আবার লোড করুন / Reload</button>
      </Notice>
    );
  }
}

const NO_SETUP: SetupStatus = { needed: false, button: false, mine: false };

export default function App() {
  const { me, meError, backend, tr, pair, refresh } = useApp();
  const { pathname } = useLocation();
  // The normal login page always comes first, even when there is no admin yet.
  const [setup, setSetup] = useState<SetupStatus | null>(backend.setup ? null : NO_SETUP); // null while checking
  const messages = useCanSeeMessages();
  useEffect(() => {
    if (me === null && backend.setup) backend.setup.status().then(setSetup, () => setSetup(NO_SETUP));
  }, [backend, me]);

  if (meError && !me) {
    return (
      <div className="mx-auto max-w-lg space-y-3 p-6">
        <Notice tone="bad" role="alert">{pair(ERRORS[meError] ?? ERRORS.unknown)}</Notice>
        <button type="button" className="btn" onClick={refresh}>{tr('আবার চেষ্টা করুন', 'Try again')}</button>
      </div>
    );
  }
  if (me === undefined) return <Loading />;
  if (me === null && setup?.needed && pathname === '/setup') return <Suspense fallback={<Loading />}><Setup /><ToastHost /></Suspense>;
  if (me === null) return <><AuthPage setup={setup} /><ToastHost /></>;
  if (!me.has_consent && !backend.viewing) return <><ConsentPage /><ToastHost /></>;

  const admin = me.role === 'super_admin';
  const land = me.modules.includes('land');
  const staff = admin || me.role === 'staff';
  const estimates = me.modules.includes('construction');
  // Everyone except admins uses the customer website. Staff also find their work there.
  const Shell = admin ? Layout : SiteLayout;
  return (
    <>
      <Shell>
        <PrintNotice />
        <ErrorBoundary key={`${me.id}${pathname}`}>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/market" element={<Market />} />
              <Route path="/market/:id" element={<OfferPage />} />
              <Route path="/flats" element={<Flats />} />
              {(admin || !staff) && <Route path="/property" element={<Property />} />}
              {!staff && <Route path="/portfolio" element={<Portfolio />} />}
              {land && <Route path="/applications" element={<Applications />} />}
              {land && <Route path="/applications/:id" element={<ApplicationPage />} />}
              {(admin || (land && staff)) && <Route path="/people" element={<People />} />}
              {estimates && <Route path="/estimates" element={<Estimates />} />}
              {estimates && <Route path="/estimates/:id" element={<EstimatePage />} />}
              {estimates && <Route path="/soil" element={<SoilReports />} />}
              {estimates && <Route path="/soil/:id" element={<SoilReportPage />} />}
              {staff && estimates && <Route path="/construction" element={<Construction />} />}
              {staff && estimates && <Route path="/construction/:id" element={<ConstructionPage />} />}
              <Route path="/projects" element={<Projects />} />
              <Route path="/payments" element={<Payments />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/notifications" element={<Notifications />} />
              {admin && <Route path="/users" element={<UsersPage />} />}
              {admin && backend.viewAs && <Route path="/dashboards" element={<UserDashboards />} />}
              {admin && <Route path="/config" element={<Config />} />}
              {admin && <Route path="/audit" element={<Audit />} />}
              {admin && <Route path="/reports" element={<Reports />} />}
              {messages && <Route path="/messages" element={<DemoMessages />} />}
              {backend.demo && <Route path="/demo-gateway/:tranId" element={<DemoGateway />} />}
              <Route path="*" element={<NoAccess />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </Shell>
      <ToastHost />
    </>
  );
}

function NoAccess() {
  const { tr } = useApp();
  const { pathname } = useLocation();
  // Every account's own dashboard, including the admin's, is at "/".
  if (['/login', '/admin', '/setup'].includes(pathname)) return <Navigate to="/" replace />;
  return <Notice tone="warn">{tr('পাতাটি নেই, বা আপনার দেখার অনুমতি নেই।', 'This page does not exist, or you do not have access to it.')}</Notice>;
}
