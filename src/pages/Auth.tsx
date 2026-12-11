import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { HardHat, Home, Landmark, MapPinned, ShieldCheck, UserCog, type LucideIcon } from 'lucide-react';
import { useApp, useData } from '../context/App';
import { DemoInboxButton } from './Demo';
import { BackendError, normalizePhone, type SetupStatus } from '../backend/types';
import type { LegalDoc } from '../lib/models';
import AuthFrame from '../components/AuthFrame';
import { useLogOut } from '../components/shell';
import { ActionButton, Dialog, Fields, Notice, Ready, type Field, type Values } from '../components/ui';

/** The latest published version of each legal text. */
function useLegal() {
  return useData('legal', async (b) => {
    const all = await b.select<LegalDoc>('legal_documents', { eq: { published: true }, order: 'version', desc: true });
    return (['terms', 'privacy', 'consent'] as const)
      .map((kind) => all.find((d) => d.kind === kind)).filter((d): d is LegalDoc => Boolean(d));
  });
}

function LegalText({ doc }: { doc: LegalDoc }) {
  const { lang, tr } = useApp();
  return (
    <>
      {doc.is_placeholder && (
        <Notice tone="warn" className="mb-2">{tr('খসড়া লেখা, আইনজীবী এখনো যাচাই করেননি।', 'This is a draft. A lawyer has not reviewed it yet.')}</Notice>
      )}
      <p className="text-sm whitespace-pre-line">{lang === 'bn' ? doc.body_bn : doc.body_en}</p>
    </>
  );
}

/** Opens the admin login. If the site runs only on this computer and no admin has chosen a password, it opens the admin account straight away. */
function AdminButton({ setup }: { setup: SetupStatus | null }) {
  const { backend, tr, notify, explain } = useApp();
  const navigate = useNavigate();
  return (
    <ActionButton
      className="btn btn-gold min-h-12! w-full text-base!"
      onClick={async () => {
        try {
          if (setup?.button && await backend.setup!.enter()) {
            navigate('/', { replace: true });
            return;
          }
        } catch (e) {
          notify(explain(e), 'bad');
          return;
        }
        navigate('/admin');
      }}
    >
      <ShieldCheck size={20} aria-hidden />{tr('অ্যাডমিন হিসেবে ঢুকুন', 'Enter as admin')}
    </ActionButton>
  );
}

/** The admin login, at /admin. The database decides what each account can do, whichever page it logs in from. */
function AdminDoor({ setup }: { setup: SetupStatus | null }) {
  const { tr } = useApp();
  const navigate = useNavigate();
  const [reset, setReset] = useState(false);
  return (
    <AuthFrame>
      <h2 className="mb-4 text-2xl font-bold">{reset ? tr('নতুন পাসওয়ার্ড দিন', 'Set a new password') : tr('অ্যাডমিন লগইন', 'Admin login')}</h2>
      {setup?.button && <div className="mb-5"><AdminButton setup={setup} /></div>}
      {reset ? <ResetPassword onDone={() => setReset(false)} /> : setup?.needed === false && <Login onForgot={() => setReset(true)} />}
      <div className="mt-4 grid gap-2">
        {setup?.needed && <button type="button" className="btn w-full" onClick={() => navigate('/setup')}>{tr('নিজের ইমেইল ও পাসওয়ার্ড দিয়ে অ্যাডমিন তৈরি করুন', 'Create an admin with your own email and password')}</button>}
        <button type="button" className="btn w-full" onClick={() => navigate('/')}>{tr('সাধারণ লগইনে ফিরে যান', 'Back to the normal login')}</button>
      </div>
    </AuthFrame>
  );
}

export default function AuthPage({ setup }: { setup: SetupStatus | null }) {
  const { backend, tr } = useApp();
  const { pathname } = useLocation();
  const [tab, setTab] = useState<'login' | 'register' | 'reset' | 'activate'>('login');
  if (pathname === '/admin') return <AdminDoor setup={setup} />;
  // Anyone can create a user account, unless the server is set to admin only.
  const signUp = !setup?.adminOnly;
  const heading: Record<typeof tab, [string, string]> = {
    login: [tr('আবার স্বাগতম', 'Welcome back'), tr('আপনার অ্যাকাউন্টে লগইন করুন', 'Log in to your account')],
    register: [tr('নতুন অ্যাকাউন্ট খুলুন', 'Create your account'),
      tr('জমির আবেদন, ফ্ল্যাট কেনা বা ভাড়া, সব এক অ্যাকাউন্টে', 'Apply with your land, buy or rent a flat, all with one account')],
    activate: [tr('অ্যাকাউন্ট চালু করুন', 'Activate your account'), tr('অফিস থেকে আপনার জন্য অ্যাকাউন্ট খোলা হলে এখানে চালু করুন', 'If the office opened an account for you')],
    reset: [tr('নতুন পাসওয়ার্ড দিন', 'Set a new password'),
      backend.mode === 'server' ? tr('অ্যাডমিনের দেওয়া কোড লাগবে', 'You need a code from the admin') : tr('আপনার ইমেইলে একটি কোড যাবে', 'We will email you a code')],
  };
  return (
    <AuthFrame>
      <div className="rounded-3xl border border-line bg-surface p-6 shadow-xl shadow-night/5 sm:p-8">
        <div className="mb-6">
          <h2 className="text-3xl font-bold tracking-tight">{heading[tab][0]}</h2>
          <p className="mt-1.5 text-muted">{heading[tab][1]}</p>
        </div>
        {signUp && (tab === 'login' || tab === 'register') && (
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-sunken p-1" role="group" aria-label={tr('লগইন বা নতুন অ্যাকাউন্ট', 'Log in or create an account')}>
            {([['login', tr('লগইন', 'Log in')], ['register', tr('নতুন অ্যাকাউন্ট', 'New account')]] as const).map(([id, name]) => (
              <button
                key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
                className={`min-h-10 rounded-lg text-sm font-semibold ${tab === id ? 'bg-surface text-accent shadow-sm' : 'text-muted hover:text-ink'}`}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {tab === 'login' && <Login onForgot={() => setTab('reset')} />}
        {tab === 'reset' && <ResetPassword onDone={() => setTab('login')} />}
        {tab === 'register' && signUp && <Register onDone={() => setTab('login')} />}
        {tab === 'activate' && <Activate onDone={() => setTab('login')} />}
        {tab === 'login' && signUp && (
          <p className="mt-6 text-center text-sm text-muted">
            {tr('অ্যাকাউন্ট নেই?', 'No account yet?')}{' '}
            <button type="button" className="font-semibold text-accent hover:underline" onClick={() => setTab('register')}>{tr('নতুন অ্যাকাউন্ট খুলুন', 'Create one')}</button>
          </p>
        )}
        {tab === 'login' && (
          <p className="mt-2 text-center text-xs text-muted">
            {tr('অফিস থেকে অ্যাকাউন্ট খুলে দিয়েছে?', 'Did the office open an account for you?')}{' '}
            <button type="button" className="font-semibold text-accent hover:underline" onClick={() => setTab('activate')}>{tr('অ্যাকাউন্ট চালু করুন', 'Activate account')}</button>
          </p>
        )}
        {(tab === 'reset' || tab === 'activate') && (
          <button type="button" className="mt-4 text-sm font-semibold text-accent hover:underline" onClick={() => setTab('login')}>{tr('লগইনে ফিরে যান', 'Back to log in')}</button>
        )}
      </div>
      <p className="mt-5 flex items-center justify-center gap-2 text-xs text-muted">
        <ShieldCheck size={14} aria-hidden />{tr('আপনার ফোন, NID ও ব্যাংকের তথ্য এনক্রিপ্ট করে রাখা হয়।', 'Your phone, NID and bank details are kept encrypted.')}
      </p>
    </AuthFrame>
  );
}

/** A small form that shows its own error. */
function AuthForm({ fields, submit, button, initial = {}, children }: {
  fields: Field[]; submit: (v: Values) => Promise<void>; button: string; initial?: Values; children?: ReactNode;
}) {
  const { explain } = useApp();
  const [values, setValues] = useState<Values>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          await submit(values);
        } catch (err) {
          setError(explain(err));
        }
        setBusy(false);
      }}
    >
      <Fields fields={fields.map((f) => ({ ...f, full: true }))} values={values} idPrefix="auth" onChange={(k, v) => setValues((old) => ({ ...old, [k]: v }))} />
      {children}
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
      <button type="submit" className="btn btn-primary min-h-12! w-full text-base!" disabled={busy}>{button}</button>
    </form>
  );
}

const DEMO_LOGINS: [string, [string, string], LucideIcon][] = import.meta.env.VITE_DEMO_MODE === 'true' ? [
  ['admin', ['অ্যাডমিন', 'Admin'], ShieldCheck], ['staff', ['স্টাফ', 'Staff'], UserCog], ['landowner', ['জমির মালিক', 'Landowner'], MapPinned],
  ['investor', ['বিনিয়োগকারী', 'Investor'], Landmark], ['contractor', ['ঠিকাদার', 'Contractor'], HardHat], ['tenant', ['ভাড়াটিয়া', 'Tenant'], Home],
] : [];

/** One login for everyone. The database decides what each account can do. */
function Login({ onForgot }: { onForgot: () => void }) {
  const { backend, tr, pair, notify, explain } = useApp();
  return (
    <div className="space-y-4">
      <AuthForm
        button={tr('লগইন করুন', 'Log in')}
        fields={[
          { name: 'user', label: tr('ইমেইল বা মোবাইল নম্বর', 'Email or mobile number'), autoComplete: 'username', required: true },
          { name: 'password', label: tr('পাসওয়ার্ড', 'Password'), type: 'password', autoComplete: 'current-password', required: true },
        ]}
        submit={async (v) => {
          if (!v.user?.trim() || !v.password) throw new BackendError('wrong_login');
          await backend.signIn(v.user, v.password);
        }}
      />
      {backend.mode !== 'demo' && (
        <button type="button" className="min-h-10 text-sm text-accent hover:underline" onClick={onForgot}>{tr('পাসওয়ার্ড ভুলে গেছেন?', 'Forgot your password?')}</button>
      )}
      {/* This is checked when the app is built, so a production build leaves this text out. */}
      {import.meta.env.VITE_DEMO_MODE === 'true' && (
        <div className="rounded-2xl border border-line bg-sunken p-4 text-sm">
          {/* Placeholder accounts. They exist only in the browser demo. See DEMO_ACCOUNTS in localDb.ts. */}
          <p className="font-semibold">{tr('ডেমো দেখতে একটি ভূমিকা বেছে নিন', 'Choose a role to try the demo')}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {DEMO_LOGINS.map(([user, name, Icon]) => (
              <button
                key={user} type="button" className="btn flex-col gap-1! py-2.5! hover:border-accent hover:text-accent" data-user={user}
                onClick={async () => {
                  try { await backend.signIn(user, 'changeme'); } catch (e) { notify(explain(e), 'bad'); } // placeholder password
                }}
              >
                <Icon size={20} className="text-accent" aria-hidden />{pair(name)}
              </button>
            ))}
          </div>
          <p className="mt-3 text-muted">{tr('নিজে লিখে লগইন করতে চাইলে নাম ও পাসওয়ার্ড:', 'To log in by typing, the name and password are:')} <span lang="en" translate="no">admin / changeme</span></p>
        </div>
      )}
    </div>
  );
}

function ResetPassword({ onDone }: { onDone: () => void }) {
  const { backend, tr, notify } = useApp();
  const [login, setLogin] = useState<string | null>(null);
  // Supabase emails the code. On the project's own server, an admin checks who the person is and gives it to them.
  const byAdmin = backend.mode === 'server';
  const loginField: Field = byAdmin
    ? { name: 'email', label: tr('ইমেইল বা মোবাইল নম্বর', 'Email or mobile number'), autoComplete: 'username', required: true }
    : { name: 'email', label: tr('ইমেইল', 'Email'), type: 'email', autoComplete: 'email', required: true };
  return (
    <div className="space-y-4">
      {login === null ? (
        <>
          <AuthForm
            key="email" button={byAdmin ? tr('অ্যাডমিনের সাহায্য চান', 'Ask the admin for help') : tr('কোড পাঠান', 'Send code')} fields={[loginField]}
            submit={async (v) => {
              if (!v.email?.trim()) throw new BackendError('fill_required');
              await backend.sendResetCode(v.email);
              setLogin(v.email);
            }}
          />
          {byAdmin
            ? <button type="button" className="btn w-full" onClick={() => setLogin('')}>{tr('আমার কাছে কোড আছে', 'I already have a code')}</button>
            : <p className="text-sm text-muted">{tr('মোবাইল নম্বর দিয়ে লগইন করলে অ্যাডমিনকে জানান।', 'If you log in with a mobile number, contact the admin.')}</p>}
        </>
      ) : (
        <>
          {(!byAdmin || login) && (
            <Notice>{byAdmin
              ? tr('এই তথ্যে অ্যাকাউন্ট থাকলে অ্যাডমিনকে জানানো হয়েছে। অ্যাডমিনের সাথে যোগাযোগ করুন। আপনার পরিচয় নিশ্চিত হয়ে তিনি কোড দেবেন।', 'If there is an account, the admin has been told. Contact the admin, who will check who you are and give you a code.')
              : tr('এই ইমেইলে অ্যাকাউন্ট থাকলে কোড পাঠানো হয়েছে। স্প্যাম ফোল্ডারও দেখুন।', 'If this email has an account, a code has been sent. Check your spam folder too.')}</Notice>
          )}
          <AuthForm
            key="code" button={tr('পাসওয়ার্ড বদলান', 'Change password')} initial={{ email: login }}
            fields={[
              ...(byAdmin ? [loginField] : []),
              { name: 'code', label: byAdmin ? tr('অ্যাডমিনের দেওয়া কোড', 'Code from the admin') : tr('ইমেইলে পাওয়া কোড', 'Code from the email'), autoComplete: 'one-time-code', required: true },
              { name: 'password', label: tr('নতুন পাসওয়ার্ড (কমপক্ষে 8 অক্ষর)', 'New password (at least 8 characters)'), type: 'password', autoComplete: 'new-password', required: true },
            ]}
            submit={async (v) => {
              if ((v.password ?? '').length < 8) throw new BackendError('weak_password');
              await backend.resetPassword(v.email ?? '', v.code ?? '', v.password);
              notify(tr('পাসওয়ার্ড বদলেছে। নতুন পাসওয়ার্ড দিয়ে লগইন করুন।', 'Password changed. Log in with the new one.'));
              onDone();
            }}
          />
          <button type="button" className="btn w-full" onClick={() => setLogin(null)}>{tr('আবার কোড চান', 'Ask for a new code')}</button>
        </>
      )}
    </div>
  );
}

function Register({ onDone }: { onDone: () => void }) {
  const { backend, tr, lang, notify } = useApp();
  const legal = useLegal();
  const [reading, setReading] = useState<LegalDoc | null>(null);
  return (
    <>
      <AuthForm
        button={tr('অ্যাকাউন্ট তৈরি করুন', 'Create account')}
        fields={[
          { name: 'name', label: tr('পুরো নাম, NID অনুযায়ী (বাংলায়)', 'Full name in Bangla, as on your NID'), autoComplete: 'name', required: true },
          { name: 'name_en', label: tr('পুরো নাম, NID অনুযায়ী (ইংরেজিতে)', 'Full name in English, as on your NID'), required: true },
          { name: 'phone', label: tr('মোবাইল নম্বর', 'Mobile number'), type: 'tel', autoComplete: 'tel', required: true, hint: tr('যেমন ০১৭১১২২৩৩৪৪', 'Such as 01711223344') },
          { name: 'email', label: tr('ইমেইল', 'Email'), type: 'email', autoComplete: 'email', required: true },
          { name: 'password', label: tr('পাসওয়ার্ড (কমপক্ষে 8 অক্ষর)', 'Password (at least 8 characters)'), type: 'password', autoComplete: 'new-password', required: true },
          { name: 'agree', label: tr('আমি শর্ত, গোপনীয়তা নীতি ও তথ্য ব্যবহারে সম্মত', 'I agree to the terms, privacy policy and use of my data'), type: 'checkbox', required: true },
        ]}
        submit={async (v) => {
          if (String(v.name ?? '').trim().length < 2 || String(v.name_en ?? '').trim().length < 2) throw new BackendError('name_required');
          if (/[ঀ-৿]/.test(v.name_en)) throw new BackendError('english_name');
          if (!v.agree) throw new BackendError('consent_required');
          if (!normalizePhone(v.phone ?? '')) throw new BackendError('invalid_phone');
          if ((v.password ?? '').length < 8) throw new BackendError('weak_password');
          if (await backend.signUp(v.email ?? '', v.password, v.name, v.name_en, v.phone ?? '') === 'check_email') {
            notify(tr('ইমেইলে পাঠানো লিংকে চাপ দিন, তারপর লগইন করুন।', 'Use the link we emailed you, then log in.'));
            onDone();
          }
        }}
      >
        <div className="flex flex-wrap gap-x-4">
          {legal.data?.map((d) => (
            <button key={d.id} type="button" className="min-h-8 text-sm text-accent hover:underline" onClick={() => setReading(d)}>
              {lang === 'bn' ? d.title_bn : d.title_en}
            </button>
          ))}
        </div>
      </AuthForm>
      {reading && (
        <Dialog title={lang === 'bn' ? reading.title_bn : reading.title_en} onClose={() => setReading(null)}><LegalText doc={reading} /></Dialog>
      )}
    </>
  );
}

/** Shown after login until the user has accepted the latest legal text. */
/** For people whose account the admin opened for them. They choose their own password with a code. */
function Activate({ onDone }: { onDone: () => void }) {
  const { backend, tr, notify } = useApp();
  const [phone, setPhone] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <Notice>
        {tr('স্টাফ আপনার অ্যাকাউন্ট খুলে থাকলে এখানে চালু করুন। আপনার ফোনে একটি কোড যাবে।', 'If our staff created your account, activate it here. We will send a code to your phone.')}
      </Notice>
      {phone === null ? (
        <AuthForm
          key="phone" button={tr('কোড পাঠান', 'Send code')}
          fields={[{ name: 'phone', label: tr('মোবাইল নম্বর', 'Mobile number'), type: 'tel', autoComplete: 'tel', required: true }]}
          submit={async (v) => {
            await backend.invoke('activate-account', { action: 'request', phone: v.phone ?? '' });
            setPhone(v.phone);
          }}
        />
      ) : (
        <>
          <p className="text-sm">
            {tr('নম্বরটিতে চালু করার মতো অ্যাকাউন্ট থাকলে কোড পাঠানো হয়েছে।', 'If this number has an account to activate, a code has been sent.')}
          </p>
          <DemoInboxButton />
          <AuthForm
            key="code" button={tr('অ্যাকাউন্ট চালু করুন', 'Activate account')}
            fields={[
              { name: 'code', label: tr('6 সংখ্যার কোড', '6-digit code'), autoComplete: 'one-time-code', required: true },
              { name: 'password', label: tr('নতুন পাসওয়ার্ড (কমপক্ষে 8 অক্ষর)', 'New password (at least 8 characters)'), type: 'password', autoComplete: 'new-password', required: true },
            ]}
            submit={async (v) => {
              await backend.invoke('activate-account', { action: 'complete', phone, code: v.code ?? '', password: v.password ?? '' });
              notify(tr('অ্যাকাউন্ট চালু হয়েছে। মোবাইল নম্বর দিয়ে লগইন করুন।', 'Your account is active. Log in with your mobile number.'));
              onDone();
            }}
          />
          <button type="button" className="btn w-full" onClick={() => setPhone(null)}>{tr('অন্য নম্বর দিন বা আবার কোড নিন', 'Change the number or get a new code')}</button>
        </>
      )}
    </div>
  );
}

export function ConsentPage() {
  const { backend, run, tr, lang } = useApp();
  const { logOut, busy } = useLogOut();
  const legal = useLegal();
  const [agreed, setAgreed] = useState<Record<string, boolean>>({});
  return (
    <AuthFrame>
      <div className="card space-y-4">
        <h2 className="font-semibold">{tr('শুরু করার আগে পড়ুন ও সম্মতি দিন', 'Please read and agree before you start')}</h2>
        <Ready result={legal}>
          {(docs) => (
            <>
              {docs.map((d) => (
                <section key={d.id} className="rounded-lg border border-line p-4">
                  <h3 className="mb-1 font-medium">{lang === 'bn' ? d.title_bn : d.title_en} (v{d.version})</h3>
                  <LegalText doc={d} />
                  <label className="mt-2 flex min-h-10 items-center gap-2 text-sm">
                    <input type="checkbox" className="size-5 accent-accent" checked={agreed[d.id] === true} onChange={(e) => setAgreed((a) => ({ ...a, [d.id]: e.target.checked }))} />
                    {tr('পড়েছি এবং সম্মত', 'I have read this and agree')}
                  </label>
                </section>
              ))}
              {docs.length < 3 && <Notice tone="bad">{tr('আইনি লেখা প্রকাশ করা হয়নি। অ্যাডমিনকে জানান।', 'The legal text has not been published. Tell the admin.')}</Notice>}
              <ActionButton className="btn btn-primary w-full" disabled={docs.length === 0 || !docs.every((d) => agreed[d.id])} onClick={() => run(() => backend.rpc('accept_legal'))}>
                {tr('এগিয়ে যান', 'Continue')}
              </ActionButton>
            </>
          )}
        </Ready>
        <button type="button" className="btn w-full" disabled={busy} onClick={logOut}>{tr('লগআউট', 'Log out')}</button>
      </div>
    </AuthFrame>
  );
}
