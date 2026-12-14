import { Fragment, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Info, Plus, ShieldAlert, Trash2, Upload, X, type LucideIcon } from 'lucide-react';
import { useApp } from '../context/App';
import { loadFile, uploadFile } from '../lib/files';
import { saveBlob } from '../lib/format';

export type Tone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad';
const TONES: Record<Tone, string> = {
  neutral: 'bg-sunken text-muted',
  accent: 'bg-accent-soft text-accent-strong',
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
};

export function PageHeader({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
      </div>
      {children && <div className="no-print flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Card({ title, subtitle, action, children, className = '', id, icon: Icon }: {
  id?: string; title?: ReactNode; subtitle?: ReactNode; action?: ReactNode; children?: ReactNode; className?: string;
  /** A small picture beside the title. */
  icon?: LucideIcon;
}) {
  return (
    <section id={id} className={`card min-w-0 ${className}`}>
      {(title || action) && (
        <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 ${Icon ? 'border-b border-line pb-3' : ''}`}>
          <div className="flex min-w-0 items-center gap-3">
            {Icon && <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent" aria-hidden><Icon size={20} /></span>}
            <div className="min-w-0">
              {title && <h2 className="font-semibold">{title}</h2>}
              {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
            </div>
          </div>
          {action && <div className="no-print flex flex-wrap gap-2">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;
}

const NOTICE_ICONS: Record<Tone, LucideIcon> = { neutral: Info, accent: Info, good: CheckCircle2, warn: AlertTriangle, bad: ShieldAlert };
export function Notice({ tone = 'accent', children, className = '', role }: {
  tone?: Tone; children: ReactNode; className?: string; role?: string;
}) {
  const Icon = NOTICE_ICONS[tone];
  return (
    <div role={role} className={`flex gap-2.5 rounded-lg px-3.5 py-2.5 text-sm ${TONES[tone]} ${className}`}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 text-ink">{children}</div>
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg bg-sunken px-4 py-6 text-center text-sm text-muted">{children}</p>
);
export const TableScroll = ({ children }: { children: ReactNode }) => <div className="relative -mx-1 overflow-x-auto px-1">{children}</div>;

export function Loading() {
  const { tr } = useApp();
  return <p className="p-6 text-center text-muted" role="status">{tr('লোড হচ্ছে…', 'Loading…')}</p>;
}

/** Shows an error or a loading message until the data is ready. */
export function Ready<T>({ result, children }: { result: { data?: T; error?: unknown }; children: (data: T) => ReactNode }) {
  const { explain } = useApp();
  if (result.error) return <Notice tone="bad" role="alert">{explain(result.error)}</Notice>;
  return result.data === undefined ? <Loading /> : <>{children(result.data)}</>;
}

export function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" className="btn btn-primary" onClick={onClick}><Plus size={18} aria-hidden />{children}</button>;
}

/** A button that cannot be pressed twice while its action is running. */
export function ActionButton({ onClick, children, className = 'btn', disabled }: {
  onClick: () => Promise<unknown>; children: ReactNode; className?: string; disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button" className={className} disabled={disabled || busy}
      onClick={async () => {
        setBusy(true);
        try { await onClick(); } finally { setBusy(false); }
      }}
    >
      {children}
    </button>
  );
}

export function IconButton({ label, onClick, icon: Icon }: { label: string; onClick: () => void; icon: LucideIcon }) {
  return (
    <button type="button" className="btn-icon no-print" aria-label={label} title={label} onClick={onClick}>
      <Icon size={18} aria-hidden />
    </button>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="no-print mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map(([id, name]) => (
        <button
          key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}
          className={`min-h-11 shrink-0 border-b-2 px-3 text-sm font-medium whitespace-nowrap ${
            id === value ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'}`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/** An on/off switch. `label` is read by screen readers. */
export function Toggle({ checked, onChange, label, disabled }: {
  checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean;
}) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} title={label} disabled={disabled}
      onClick={() => onChange(!checked)} className="inline-flex size-11 shrink-0 items-center justify-center disabled:opacity-50"
    >
      <span className={`flex h-6 w-11 items-center rounded-full border p-0.5 transition-colors ${checked ? 'border-accent bg-accent' : 'border-muted bg-sunken'}`}>
        <span className={`size-4.5 rounded-full transition-transform ${checked ? 'translate-x-5 bg-on-accent' : 'bg-muted'}`} />
      </span>
    </button>
  );
}

/** Built on the native <dialog>, which handles focus, Escape and the top layer. */
export function Dialog({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const { tr } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref} aria-labelledby={titleId}
      className="no-print max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-2xl bg-surface p-0"
      onCancel={(e) => {
        if (e.target !== ref.current) return; // a cancelled file picker also sends this event
        e.preventDefault();
        onClose();
      }}
      onClose={(e) => {
        // The browser can force a close (for example, Escape pressed twice). Keep React in step.
        if (ref.current && e.target === ref.current && !ref.current.open) onClose();
      }}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface py-2 pr-2 pl-5">
        <h2 id={titleId} className="min-w-0 font-semibold">{title}</h2>
        <IconButton label={tr('বন্ধ করুন', 'Close')} icon={X} onClick={onClose} />
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

export interface Field {
  name: string;
  label: string;
  type?: 'text' | 'textarea' | 'number' | 'date' | 'datetime-local' | 'select' | 'checkbox' | 'checks' | 'options' | 'email' | 'password' | 'tel';
  options?: { value: string; label: string }[];
  required?: boolean;
  hint?: ReactNode;
  disabled?: boolean;
  full?: boolean;
  autoComplete?: string;
  /** Shown after the box, such as a unit. */
  suffix?: string;
  /** Starts a new part of the form with this title. */
  heading?: string;
  /** The field is shown only when this returns true. */
  show?: (values: Record<string, any>) => boolean;
}

export interface Option { value: string; bn: string; en: string }

/** Edits the choices of a list. Each saved choice keeps its value, so old records still match it. */
function OptionsEditor({ value, onChange }: { value: Option[]; onChange: (v: Option[]) => void }) {
  const { tr } = useApp();
  const set = (i: number, patch: Partial<Option>) => onChange(value.map((o, n) => (n === i ? { ...o, ...patch } : o)));
  return (
    <div className="space-y-2">
      {value.map((o, i) => (
        <div key={o.value} className="flex items-center gap-2">
          <input className="input" value={o.bn} placeholder={tr('বাংলা নাম', 'Bangla name')} aria-label={tr(`অপশন ${i + 1}: বাংলা নাম`, `Option ${i + 1}: Bangla name`)} onChange={(e) => set(i, { bn: e.target.value })} />
          <input className="input" value={o.en} placeholder={tr('ইংরেজি নাম', 'English name')} aria-label={tr(`অপশন ${i + 1}: ইংরেজি নাম`, `Option ${i + 1}: English name`)} onChange={(e) => set(i, { en: e.target.value })} />
          <IconButton icon={Trash2} label={tr(`অপশন ${i + 1} মুছুন`, `Remove option ${i + 1}`)} onClick={() => onChange(value.filter((_, n) => n !== i))} />
        </div>
      ))}
      <button type="button" className="btn" onClick={() => onChange([...value, { value: `o_${crypto.randomUUID().slice(0, 8)}`, bn: '', en: '' }])}>
        <Plus size={16} aria-hidden />{tr('অপশন যোগ করুন', 'Add option')}
      </button>
    </div>
  );
}
export type Values = Record<string, any>;

/** A password box with a button that shows or hides what was typed. */
function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const { tr } = useApp();
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <input {...props} type={shown ? 'text' : 'password'} className="input pr-12!" />
      <button
        type="button" className="btn-icon absolute inset-y-0 right-0 h-full!" aria-pressed={shown}
        aria-label={tr('পাসওয়ার্ড দেখান', 'Show password')} onClick={() => setShown((v) => !v)}
      >
        {shown ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
      </button>
    </span>
  );
}

/** Draws the fields of a form. Numbers stay as text until they are saved. */
export function Fields({ fields, values, onChange, idPrefix }: {
  fields: Field[]; values: Values; onChange: (name: string, value: any) => void; idPrefix: string;
}) {
  const { tr } = useApp();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.filter((f) => !f.show || f.show(values)).map((f) => (
        <Fragment key={f.name}>
          {f.heading && <h3 className="border-b border-line pb-1 text-sm font-semibold text-accent sm:col-span-2 not-first:mt-2">{f.heading}</h3>}
          {renderField(f)}
        </Fragment>
      ))}
    </div>
  );

  function renderField(f: Field) {
        const id = `${idPrefix}-${f.name}`;
        const value = values[f.name];
        if (f.type === 'options') {
          return (
            <fieldset className="sm:col-span-2">
              <legend className="mb-1 text-sm font-medium">{f.label}</legend>
              <OptionsEditor value={value ?? []} onChange={(v) => onChange(f.name, v)} />
              {f.hint && <p className="mt-1 text-xs text-muted">{f.hint}</p>}
            </fieldset>
          );
        }
        if (f.type === 'checkbox') {
          return (
            <label className="flex min-h-10 items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" className="size-5 shrink-0 accent-accent" disabled={f.disabled} checked={value === true} onChange={(e) => onChange(f.name, e.target.checked)} />
              <span>{f.label}{f.required && <span className="text-bad"> *</span>}</span>
            </label>
          );
        }
        if (f.type === 'checks') {
          const list: string[] = value ?? [];
          return (
            <fieldset className="sm:col-span-2" disabled={f.disabled}>
              <legend className="mb-1 text-sm font-medium">{f.label}</legend>
              <div className="flex flex-wrap gap-x-5">
                {f.options!.map((o) => (
                  <label key={o.value} className="flex min-h-10 items-center gap-2 text-sm">
                    <input
                      type="checkbox" className="size-5 accent-accent" checked={list.includes(o.value)}
                      onChange={(e) => onChange(f.name, e.target.checked ? [...list, o.value] : list.filter((x) => x !== o.value))}
                    />
                    {o.label}
                  </label>
                ))}
              </div>
              {f.hint && <p className="text-xs text-muted">{f.hint}</p>}
            </fieldset>
          );
        }
        const common = { id, className: 'input', disabled: f.disabled, 'aria-required': f.required, value: value ?? '' };
        return (
          <div className={f.full || f.type === 'textarea' ? 'sm:col-span-2' : ''}>
            <label htmlFor={id} className="mb-1 block text-sm font-medium">
              {f.label}{f.required && <span className="text-bad" aria-hidden> *</span>}
            </label>
            {f.type === 'select' ? (
              <select {...common} onChange={(e) => onChange(f.name, e.target.value)}>
                {!f.options!.some((o) => o.value === (value ?? '')) && <option value="">{tr('বেছে নিন', 'Choose')}</option>}
                {f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : f.type === 'textarea' ? (
              <textarea {...common} rows={3} onChange={(e) => onChange(f.name, e.target.value)} />
            ) : f.type === 'password' ? (
              <PasswordInput {...common} autoComplete={f.autoComplete ?? 'off'} onChange={(e) => onChange(f.name, e.target.value)} />
            ) : (
              <span className="flex items-center gap-2">
                <input
                  {...common} type={f.type === 'number' ? 'text' : f.type ?? 'text'}
                  inputMode={f.type === 'number' ? 'decimal' : undefined}
                  autoComplete={f.autoComplete ?? 'off'} onChange={(e) => onChange(f.name, e.target.value)}
                />
                {f.suffix && <span className="shrink-0 text-sm text-muted">{f.suffix}</span>}
              </span>
            )}
            {f.hint && <p className="mt-1 text-xs text-muted">{f.hint}</p>}
          </div>
        );
  }
}

/** A form in a dialog. It stays open and shows the message if saving fails. */
export function FormDialog({ title, fields, initial = {}, onSave, onClose, saveLabel, success, danger, names, children, preview }: {
  title: ReactNode; fields: Field[]; initial?: Values; onSave: (values: Values) => Promise<unknown>; onClose: () => void;
  saveLabel?: string; success?: string; danger?: boolean; children?: ReactNode;
  /** Shown below the fields, and updated as they change. */
  preview?: (values: Values) => ReactNode;
  /** Readable names for the codes in error messages. */
  names?: Record<string, string>;
}) {
  const { tr, explain, notify, refresh } = useApp();
  const id = useId();
  const [values, setValues] = useState<Values>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Dialog title={title} onClose={onClose}>
      <form
        noValidate className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError(null);
          try {
            await onSave(values);
            notify(success ?? tr('সেভ হয়েছে।', 'Saved.'));
            refresh();
            onClose();
          } catch (err) {
            setError(explain(err, names));
            setBusy(false);
          }
        }}
      >
        {children}
        <Fields fields={fields} values={values} idPrefix={id} onChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))} />
        {preview?.(values)}
        {error && <Notice tone="bad" role="alert">{error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>{tr('ফিরে যান', 'Go back')}</button>
          <button type="submit" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>
            {saveLabel ?? tr('সেভ করুন', 'Save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Uploads a file as soon as it is chosen. */
export function UploadButton({ kind, refId, docType = null, label, imagesOnly = false }: {
  kind: string; refId: string; docType?: string | null; label: string; imagesOnly?: boolean;
}) {
  const { backend, run, tr } = useApp();
  const [busy, setBusy] = useState(false);
  return (
    <label className={`btn relative focus-within:outline-2 focus-within:outline-accent ${busy ? 'opacity-50' : 'cursor-pointer'}`}>
      <Upload size={16} aria-hidden />{busy ? tr('আপলোড হচ্ছে…', 'Uploading…') : label}
      <input
        type="file" className="sr-only" disabled={busy}
        accept={imagesOnly ? 'image/jpeg,image/png,image/webp' : 'image/jpeg,image/png,image/webp,application/pdf'}
        onChange={async (e) => {
          const input = e.target;
          const file = input.files?.[0];
          if (!file) return;
          setBusy(true);
          await run(() => uploadFile(backend, file, kind, refId, docType), tr('ফাইল আপলোড হয়েছে।', 'File uploaded.'));
          input.value = ''; // so the same file can be chosen again
          setBusy(false);
        }}
      />
    </label>
  );
}

/** Opens a stored file. Images show on screen, and PDFs download. Each opening is logged. */
export function FileButton({ id, name }: { id: string; name: string }) {
  const { backend, explain, notify } = useApp();
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image); }, [image]);
  return (
    <>
      <button
        type="button" className="min-h-8 text-start text-sm text-accent hover:underline"
        onClick={async () => {
          try {
            const blob = await loadFile(backend, id);
            if (blob.type.startsWith('image/')) setImage(URL.createObjectURL(blob));
            else saveBlob(blob, name);
          } catch (e) {
            notify(explain(e), 'bad');
          }
        }}
      >
        {name}
      </button>
      {image && (
        <Dialog title={name} onClose={() => setImage(null)}>
          <img src={image} alt={name} className="mx-auto max-h-[75dvh] min-h-24 min-w-24 max-w-full rounded-lg" />
        </Dialog>
      )}
    </>
  );
}

/** Uses the popover API, so messages also show above an open dialog. */
export function ToastHost() {
  const { toast } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<typeof toast>(null);
  useEffect(() => {
    if (!toast) return undefined;
    setShown(toast);
    const el = ref.current!;
    try {
      if (el.matches(':popover-open')) el.hidePopover();
      el.showPopover();
    } catch { /* older browsers show it as a normal fixed element */ }
    const timer = setTimeout(() => {
      setShown(null);
      try { el.hidePopover(); } catch { /* already hidden */ }
    }, toast.kind === 'bad' ? 8000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <div
      ref={ref} popover="manual" role="status"
      className="no-print inset-x-0 top-auto bottom-4 z-50 m-auto w-fit max-w-[calc(100%-2rem)] rounded-xl border border-line bg-surface p-1 shadow-lg"
    >
      {shown && <Notice tone={shown.kind}>{shown.text}</Notice>}
    </div>
  );
}

export function Disclaimer() {
  const { tr } = useApp();
  return (
    <footer className="mt-8 space-y-1 border-t border-line pt-4 text-xs text-muted">
      <p>{tr(
        'সব এস্টিমেট আনুমানিক; লাইসেন্সপ্রাপ্ত কাঠামো প্রকৌশলী দিয়ে যাচাই করতে হবে। নির্মাণের আগে রাজউকের অনুমোদন লাগবে। ফ্ল্যাট বা জমি কেনার আগে কাগজপত্র যোগ্য আইনজীবীকে দেখিয়ে নিন। এই অ্যাপ পেশাদার পরামর্শের বিকল্প নয়।',
        'Estimates are approximate and must be verified by a licensed structural engineer. RAJUK approval is required before construction. Have a qualified lawyer check the papers before buying a flat or land. This app does not replace professional advice.',
      )}</p>
    </footer>
  );
}
