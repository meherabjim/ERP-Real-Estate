import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import AuthFrame from '../components/AuthFrame';
import { Fields, Notice, type Values } from '../components/ui';
import { BackendError } from '../backend/types';
import { useApp } from '../context/App';

/** Creates the first admin on the project's own server. On Supabase, the README explains how to do this. */
export default function Setup() {
  const { backend, tr, explain } = useApp();
  const navigate = useNavigate();
  const [values, setValues] = useState<Values>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <AuthFrame>
      <h2 className="text-2xl font-bold">{tr('প্রথম অ্যাডমিন তৈরি করুন', 'Create the first admin')}</h2>
      <p className="mt-1 mb-5 text-sm text-muted">{tr('এখনো কোনো অ্যাডমিন নেই। এখানে দেওয়া ইমেইল ও পাসওয়ার্ড দিয়ে পরে লগইন করবেন।', 'There is no admin yet. You will log in later with the email and password you enter here.')}</p>
      <form
        noValidate className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError(null);
          try {
            if (String(values.name ?? '').trim().length < 2 || String(values.name_en ?? '').trim().length < 2) throw new BackendError('name_required');
            if (/[ঀ-৿]/.test(values.name_en)) throw new BackendError('english_name');
            await backend.setup!.createAdmin(values.name, values.name_en, values.email ?? '', values.password ?? '');
            navigate('/', { replace: true });
          } catch (err) {
            setError(explain(err));
            setBusy(false);
          }
        }}
      >
        <Fields
          idPrefix="setup" values={values} onChange={(k, v) => setValues((old) => ({ ...old, [k]: v }))}
          fields={[
            { name: 'name', label: tr('আপনার নাম (বাংলায়)', 'Your name in Bangla'), required: true, full: true, autoComplete: 'name' },
            { name: 'name_en', label: tr('আপনার নাম (ইংরেজিতে)', 'Your name in English'), required: true, full: true },
            { name: 'email', label: tr('ইমেইল', 'Email'), type: 'email', required: true, full: true, autoComplete: 'email' },
            { name: 'password', label: tr('পাসওয়ার্ড (কমপক্ষে 8 অক্ষর)', 'Password (at least 8 characters)'), type: 'password', required: true, full: true, autoComplete: 'new-password' },
          ]}
        />
        {error && <Notice tone="bad" role="alert">{error}</Notice>}
        <button type="submit" className="btn btn-primary min-h-12! w-full text-base!" disabled={busy}>{tr('শুরু করুন', 'Get started')}</button>
        <button type="button" className="btn w-full" disabled={busy} onClick={() => navigate('/admin')}>{tr('ফিরে যান', 'Go back')}</button>
        <Notice>{tr(
          'এই ইমেইল ও পাসওয়ার্ড মনে রাখুন। এরপর পাসওয়ার্ড ছাড়া কেউ অ্যাডমিন হিসেবে ঢুকতে পারবেন না। ভুলে গেলে শুধু অন্য একজন অ্যাডমিন নতুন পাসওয়ার্ডের কোড দিতে পারবেন।',
          'Remember this email and password. After this, nobody can enter as admin without a password. If you forget it, only another admin can give you a code for a new one.',
        )}</Notice>
      </form>
    </AuthFrame>
  );
}
