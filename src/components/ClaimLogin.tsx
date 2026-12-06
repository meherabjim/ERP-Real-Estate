/** Gives the person behind the admin button their own email and password. */
import { useState } from 'react';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { BackendError, type SetupStatus } from '../backend/types';
import { useApp } from '../context/App';
import { Card, FormDialog } from './ui';

export default function ClaimLogin({ status }: { status: SetupStatus }) {
  const { backend, tr, lang } = useApp();
  const [open, setOpen] = useState(false);
  const { ready } = status;
  const name = ready && (lang === 'en' ? ready.name_en || ready.name : ready.name);
  const password = { type: 'password', autoComplete: 'new-password', required: true, full: true } as const;
  const facts: [string, boolean][] = ready ? [[ready.email, true], [tr('ফোন নম্বর সেভ আছে', 'Phone number saved'), ready.phone], [tr('NID নম্বর সেভ আছে', 'NID number saved'), ready.nid]] : [];
  return (
    <Card className="border-gold! bg-warn-soft!">
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-gold text-on-gold"><KeyRound size={24} aria-hidden /></span>
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="font-semibold">{ready ? tr(`${name}: শুধু পাসওয়ার্ড দেওয়া বাকি`, `${name}: only the password is left`) : tr('নিজের ইমেইল ও পাসওয়ার্ড দিন', 'Set your email and password')}</h2>
          {facts.length > 0 && (
            <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {facts.filter((f) => f[1]).map(([text]) => <li key={text} className="flex items-center gap-1.5"><CheckCircle2 size={16} className="text-good" aria-hidden />{text}</li>)}
            </ul>
          )}
          <p className="mt-1.5 text-sm text-muted">{tr('এখন এই কম্পিউটার যিনি ব্যবহার করবেন, তিনিই পাসওয়ার্ড ছাড়া অ্যাডমিন হিসেবে ঢুকতে পারবেন।', 'Right now, anyone using this computer can enter as admin without a password.')}</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>{tr('এখন দিন', 'Set now')}</button>
      </div>
      {open && (
        <FormDialog
          title={tr('ইমেইল ও পাসওয়ার্ড', 'Email and password')} onClose={() => setOpen(false)} initial={{ other: !ready }}
          fields={[
            ...(ready ? [{ name: 'other', label: tr(`${ready.email} আমার নয়, অন্য ইমেইল দেব`, `${ready.email} is not mine. Use another email`), type: 'checkbox' as const }] : []),
            { name: 'email', label: tr('ইমেইল', 'Email'), type: 'email', autoComplete: 'email', required: true, full: true, show: (v) => v.other === true },
            { ...password, name: 'password', label: tr('নতুন পাসওয়ার্ড (কমপক্ষে 8 অক্ষর)', 'New password (at least 8 characters)') },
            { ...password, name: 'again', label: tr('নতুন পাসওয়ার্ড আবার লিখুন', 'New password again') },
          ]}
          onSave={async (v) => {
            if (v.password !== v.again) throw new BackendError('passwords_differ');
            await backend.setup!.claim(v.other ? v.email ?? '' : null, v.password ?? '');
          }}
        >
          <p className="text-sm text-muted">{ready
            ? tr('এই ইমেইলের অ্যাকাউন্টটি আপনার হলে পাসওয়ার্ড দিন। আপনি এই অ্যাকাউন্টেই ঢুকবেন, আর পাসওয়ার্ড ছাড়া ঢোকার বোতাম বন্ধ হবে। আগের কোনো রেকর্ড মুছবে না। এরপর শর্তগুলো পড়ে রাজি হলে ড্যাশবোর্ড খুলবে।',
              'Set a password if this email’s account is yours. You will then use that account, and the button that works without a password will be turned off. No records are deleted. Next, read and accept the terms to open the dashboard.')
            : tr('এরপর পাসওয়ার্ড ছাড়া ঢোকা যাবে না।', 'After that, nobody can enter without the password.')}</p>
        </FormDialog>
      )}
    </Card>
  );
}
