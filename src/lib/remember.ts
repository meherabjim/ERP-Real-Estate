/**
 * Keeps what a part of the page showed last time in this browser, so after a refresh it shows at once
 * and is replaced as soon as the new data arrives. Keys always include the user's id, so one person never sees another's.
 */
import { useEffect } from 'react';

const PREFIX = 'erp-remember|';

/** The value, or the one kept from last time while it loads. */
export function useRemembered<T>(key: string, value: T | undefined): T | undefined {
  const text = value === undefined ? undefined : JSON.stringify(value);
  useEffect(() => {
    if (text === undefined) return;
    try { localStorage.setItem(PREFIX + key, text); } catch { /* private mode or full: nothing is kept */ }
  }, [key, text]);
  if (value !== undefined) return value;
  try {
    const kept = localStorage.getItem(PREFIX + key);
    return kept ? (JSON.parse(kept) as T) : undefined;
  } catch { return undefined; }
}

/** Forgets everything kept, for example when someone logs out on a shared computer. */
export function forgetRemembered() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  } catch { /* nothing to forget */ }
}
