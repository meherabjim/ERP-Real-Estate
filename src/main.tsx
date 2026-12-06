import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './index.css';
import { createBackend } from './backend';
import { BackendError } from './backend/types';
import { viewBackend, viewTarget } from './backend/view';
import { ERRORS } from './lib/errors';
import { AppProvider } from './context/App';
import App from './App';
import { NewVersion } from './components/shell';
import { ViewBar } from './pages/UserDashboards';

// Page addresses come after "#", but people also type /admin without it.
if (/\/admin\/?$/.test(window.location.pathname)) {
  const { pathname, search, hash } = window.location;
  window.history.replaceState(null, '', pathname.replace(/admin\/?$/, '') + search + (hash.length > 2 ? hash : '#/admin'));
}

const root = createRoot(document.getElementById('root')!);
const page = (content: ReactNode) => root.render(<div className="mx-auto max-w-lg p-6 text-center" role="status">{content}</div>);

/** Shown before the app starts, so it always has both languages. */
async function start() {
  page(<p>লোড হচ্ছে… প্রথমবার একটু সময় লাগতে পারে।<br />Loading… the first time may take a little longer.</p>);
  try {
    const backend = await createBackend();
    if (!backend) {
      page(
        <>
          <p className="font-semibold">অ্যাপটি এখনো সেটআপ করা হয়নি। / The app is not set up yet.</p>
          <p className="mt-2 text-muted">Supabase settings are missing. See README.md and .env.example.</p>
        </>,
      );
      return;
    }
    // An admin's view of someone's dashboard. If the login changes, the view closes.
    const target = viewTarget(window.location.search);
    const shown = target ? await viewBackend(backend, target) : backend;
    if (target) backend.onAuthChange(() => window.location.assign(window.location.pathname));
    root.render(
      <StrictMode>
        <HashRouter>
          <AppProvider backend={shown}><NewVersion /><App /><ViewBar /></AppProvider>
        </HashRouter>
      </StrictMode>,
    );
  } catch (e) {
    console.error(e);
    const [bn, en] = ERRORS[e instanceof BackendError ? e.code : 'unknown'] ?? ERRORS.unknown;
    page(
      <>
        <p>{bn}</p>
        <p className="mt-1 text-muted">{en}</p>
        <button type="button" className="btn mt-4" onClick={() => window.location.reload()}>আবার লোড করুন / Reload</button>
        {viewTarget(window.location.search) && <a className="btn mt-4 ml-2" href={window.location.pathname}>মূল পাতা / Home</a>}
      </>,
    );
  }
}

// On this computer, the app can run in one tab at a time. This is what the older tab shows.
window.addEventListener('erp:demo-moved', () => page(
  <>
    <p className="font-semibold">অ্যাপটি এখন অন্য ট্যাবে চলছে।</p>
    <p className="text-muted">The app is now running in another tab.</p>
    <button type="button" className="btn btn-primary mt-4" onClick={() => window.location.reload()}>এখানে চালান / Use it here</button>
  </>,
));

start();
