/** Talks to the app's own server (see the server folder). All data and rules are on the server. */
import { BackendError, type Backend, type InboxMessage, type SetupStatus } from './types';

export function createServerBackend(): Backend {
  const listeners = new Set<() => void>();
  // Logging in or out in one tab updates the other tabs too.
  const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('erp-session');
  const changed = () => {
    listeners.forEach((fn) => fn());
    tabs?.postMessage('changed');
  };
  if (tabs) tabs.onmessage = () => listeners.forEach((fn) => fn());

  async function request(path: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`/api/${path}`, {
        method: 'POST', credentials: 'same-origin', ...init, headers: { 'X-ERP': '1', ...init.headers },
      });
    } catch {
      throw new BackendError('network');
    }
    if (res.ok) return res;
    const reply = await res.json().catch(() => null);
    throw new BackendError(typeof reply?.error === 'string' ? reply.error : 'server_error', typeof reply?.detail === 'string' ? reply.detail : '');
  }
  async function call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
    const res = await request(action, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return (await res.json()).data as T;
  }

  return {
    mode: 'server',
    userId: () => call<string | null>('session'),
    onAuthChange(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    async signIn(identifier, password) {
      await call('sign-in', { identifier, password });
      changed();
    },
    async signUp(email, password, name, nameEn) {
      await call('sign-up', { email, password, name, name_en: nameEn });
      changed();
      return 'signed_in';
    },
    // If this fails the person is still logged in, so the error must reach the screen.
    async signOut() {
      await call('sign-out');
      changed();
    },
    sendResetCode: (email) => call('reset-request', { email }),
    resetPassword: (email, code, password) => call('reset-password', { email, code, password }),
    createResetCode: (user, reason) => call('reset-code', { user, reason }),
    isShowcase: async () => (await call<{ showcase: boolean }>('info')).showcase,
    showcasePort: () => call<number | null>('showcase-port'),
    async viewAs(target) {
      const { id, user } = await call<{ id: string; user: string }>('view-start', { ...target });
      return {
        userId: user,
        rpc: (name, args = {}) => call('view-rpc', { view: id, name, args }),
        select: (table, query = {}) => call('view-select', { view: id, table, query }),
      };
    },
    knownSoilReport: (sha256) => call('known-soil-report', { sha256 }),
    changePassword: (current, password) => call('change-password', { current, password }),
    rpc: (name, args = {}) => call('rpc', { name, args }),
    select: (table, query = {}) => call('select', { table, query }),
    insert: (table, row) => call('insert', { table, row }),
    update: (table, key, patch) => call('update', { table, key, patch }),
    invoke: (name, body) => call(name, body),
    async upload(path, file) {
      await request(`upload?path=${encodeURIComponent(path)}`, { headers: { 'Content-Type': file.type }, body: file });
    },
    async download(path) {
      return (await request('download', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) })).blob();
    },
    inbox: () => call<InboxMessage[]>('unsent'),
    setup: {
      status: () => call<SetupStatus>('setup-status'),
      async enter() {
        const entered = await call<boolean>('enter');
        if (entered) changed();
        return entered;
      },
      async enterUser() {
        const entered = await call<boolean>('enter-user');
        if (entered) changed();
        return entered;
      },
      async claim(email, password) {
        await call('claim', email === null ? { ready: true, password } : { email, password });
        changed();
      },
      async createAdmin(name, nameEn, email, password) {
        await call('setup', { name, name_en: nameEn, email, password });
        changed();
      },
    },
  };
}
