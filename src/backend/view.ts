/** Shows the website as someone else sees it, for an admin. Reading works, and every change is refused. */
import { BackendError, type Backend, type ViewTarget } from './types';

/** Reads `?view=` from the page address: a role such as "investor", or a person's id. */
export function viewTarget(search: string): ViewTarget | null {
  const value = new URLSearchParams(search).get('view') ?? '';
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)) return { user: value };
  return /^[a-z_]{3,20}$/.test(value) ? { role: value } : null;
}
export const viewLink = (value: string) => `./?view=${encodeURIComponent(value)}#/`;

export async function viewBackend(real: Backend, target: ViewTarget): Promise<Backend> {
  if (!real.viewAs) throw new BackendError('access_denied');
  const view = await real.viewAs(target);
  const refuse = () => Promise.reject(new BackendError('view_only'));
  return {
    mode: real.mode,
    viewing: true,
    isShowcase: real.isShowcase,
    userId: async () => view.userId,
    onAuthChange: (fn) => real.onAuthChange(fn),
    signIn: refuse,
    signUp: refuse,
    // The log out buttons in this view only close it. The admin stays logged in.
    signOut: async () => { window.location.assign(window.location.pathname); },
    sendResetCode: refuse,
    resetPassword: refuse,
    // Photos open as the admin, so opening them is logged under the admin's name.
    rpc: (name, args) => (name === 'open_file' ? real.rpc(name, args) : view.rpc(name, args)),
    select: (table, query) => view.select(table, query),
    insert: refuse,
    update: refuse,
    invoke: refuse,
    upload: refuse,
    download: (path) => real.download(path),
  };
}
