export interface Query {
  eq?: Record<string, string | boolean>;
  order?: string;
  desc?: boolean;
  limit?: number;
}

/** Everything the app needs from a backend. The UI never talks to Supabase or PGlite directly. */
export interface Backend {
  /** demo: sample data, for developers and tests only. server: this project's own server. */
  mode: 'demo' | 'server' | 'supabase';
  userId(): Promise<string | null>;
  /** Runs when the user logs in or out. Returns an unsubscribe function. */
  onAuthChange(fn: () => void): () => void;
  signIn(identifier: string, password: string): Promise<void>;
  signUp(email: string, password: string, fullName: string, fullNameEn: string): Promise<'signed_in' | 'check_email'>;
  signOut(): Promise<void>;
  /**
   * Starts a password reset. Supabase emails a code. The project's own server tells the admins,
   * who can create a code. It never says whether the account exists.
   */
  sendResetCode(email: string): Promise<void>;
  /** Sets a new password using the code, then logs out every device. */
  resetPassword(email: string, code: string, password: string): Promise<void>;
  rpc<T>(name: string, args?: Record<string, unknown>): Promise<T>;
  select<T>(table: string, query?: Query): Promise<T[]>;
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  /** Fails if no row was changed. */
  update(table: string, key: Record<string, string>, patch: Record<string, unknown>): Promise<void>;
  /** Calls a server function. */
  invoke<T>(name: string, body: Record<string, unknown>): Promise<T>;
  upload(path: string, file: Blob): Promise<void>;
  /** Downloads a file that open_file() has just allowed. */
  download(path: string): Promise<Blob>;
  demo?: DemoTools;
  /** Messages that have not been sent, for an admin. */
  inbox?: () => Promise<InboxMessage[]>;
  /** Creates a short-lived password code for someone, for an admin to pass on. */
  createResetCode?: (user: string, reason: string) => Promise<{ code: string; login: string }>;
  /** True for the separate website with made-up data. */
  isShowcase?: () => Promise<boolean>;
  /** The port of the showcase, if it is running on the same computer. Only for admins, on this computer. */
  showcasePort?: () => Promise<number | null>;
  /** True while an admin is looking at someone else's dashboard. Nothing can be changed then. */
  viewing?: boolean;
  /** Lets an admin read the website as someone else. Only on the project's own server. */
  viewAs?: (target: ViewTarget) => Promise<View>;
  /** The checked data for exactly this PDF, if there is any. */
  knownSoilReport?: (sha256: string) => Promise<unknown | null>;
  /** Changes the user's own password and logs out their other devices. */
  changePassword?: (current: string, password: string) => Promise<void>;
  /** The first admin. Only on the project's own server. */
  setup?: {
    status(): Promise<SetupStatus>;
    createAdmin(name: string, nameEn: string, email: string, password: string): Promise<void>;
    /** Opens the admin account without a password, only while `status().button` is true. */
    enter(): Promise<boolean>;
    /** Opens the showcase's made-up user, only while `status().user` is true. */
    enterUser(): Promise<boolean>;
    /** Gives the account behind the admin button its own email and password. This turns the button off. */
    /** A null email means the account in `ready`. */
    claim(email: string | null, password: string): Promise<void>;
  };
}

/** A real person, or a role. For a role, the page looks as it would for a new person with that role. */
export type ViewTarget = { user: string } | { role: string };
export interface View {
  userId: string;
  rpc<T>(name: string, args?: Record<string, unknown>): Promise<T>;
  select<T>(table: string, query?: Query): Promise<T[]>;
}

export interface SetupStatus {
  /** There is no admin yet, and this visitor may create one. */
  needed: boolean;
  /** The admin button works without a password. Never true unless the site runs only on this computer. */
  button: boolean;
  /** The user button opens a made-up user's account. Only in the showcase. */
  user?: boolean;
  /** The current user is the account behind the admin button. */
  mine: boolean;
  /** Only the admin uses the site, so nobody can create or activate an account. */
  adminOnly?: boolean;
  /** An admin account prepared in advance that nobody has used yet, with its email masked. Only sent to the account behind the button. */
  ready?: { email: string; name: string; name_en: string; phone: boolean; nid: boolean };
}

export interface InboxMessage { id: string; user_name: string; channel: string; body: string; created_at: string }

/** Only in the browser demo. This replaces the payment gateway. */
export interface DemoTools {
  payment(tranId: string): Promise<{ amount: string; ref_no: string } | null>;
  finishPayment(tranId: string, success: boolean): Promise<string>;
  reset(): Promise<void>;
}

/** An error with a code from the database rules. src/lib/errors.ts has the messages. */
export class BackendError extends Error {
  constructor(
    readonly code: string,
    readonly detail = '',
  ) {
    super(code);
    this.name = 'BackendError';
  }
}

/** Turns a Postgres error into a code the app can explain. */
export function fromDatabase(e: { code?: string; message?: string; detail?: string; details?: string | null }): BackendError {
  if (e.code === 'P0001') return new BackendError(e.message ?? 'unknown', e.detail ?? e.details ?? '');
  if (e.code === '42501') return new BackendError('access_denied');
  if (e.code === '25006') return new BackendError('view_only'); // a change in a read-only transaction
  // 21000: the same row appears twice in one save.
  if (e.code === '23505' || e.code === '21000') return new BackendError('already_exists');
  if (e.code && /^(22|23)/.test(e.code)) return new BackendError('invalid_value');
  if (e.code === 'PGRST301' || e.code === 'PGRST303') return new BackendError('not_signed_in');
  console.error(e);
  return new BackendError('unknown');
}

/** Turns a phone number into 8801XXXXXXXXX, or returns null. */
export function normalizePhone(raw: string): string | null {
  let v = raw.replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09e6)).replace(/[\s+()-]/g, '');
  if (/^01\d{9}$/.test(v)) v = `88${v}`;
  return /^8801\d{9}$/.test(v) ? v : null;
}

/** People log in with an email, or with a phone number for accounts that staff created. */
export function loginEmail(identifier: string, phoneDomain: string): string {
  const value = identifier.trim().toLowerCase();
  if (value.includes('@')) return value;
  const phone = normalizePhone(value);
  return `${phone ?? value}@${phoneDomain}`;
}
