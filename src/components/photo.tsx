/** A stored photo, such as a project's, loaded once and kept while the user stays signed in. */
import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { useApp } from '../context/App';
import { loadFile } from '../lib/files';
import { onUserChange } from '../lib/memory';

/** Photos already opened, so moving between pages does not download them again. */
const opened = new Map<string, Promise<string>>();
onUserChange(() => {
  opened.forEach((photo) => photo.then((url) => URL.revokeObjectURL(url), () => {}));
  opened.clear();
});

function open(backend: Parameters<typeof loadFile>[0], id: string) {
  if (!opened.has(id)) opened.set(id, loadFile(backend, id).then((blob) => URL.createObjectURL(blob)));
  return opened.get(id)!;
}

/** Starts loading photos that will be shown soon, such as the next projects in the dashboard band. */
export function usePreloadPhotos(ids: (string | null)[]) {
  const { backend } = useApp();
  const key = ids.filter(Boolean).join(',');
  useEffect(() => {
    for (const id of key ? key.split(',') : []) open(backend, id).catch(() => opened.delete(id)); // a failed photo is tried again later
  }, [backend, key]);
}

/** `quiet` shows nothing until the photo is ready, so a picture behind it stays visible. */
export function Photo({ id, alt, className = '', quiet = false }: { id: string | null; alt: string; className?: string; quiet?: boolean }) {
  const { backend } = useApp();
  const [url, setUrl] = useState<string | null>(null);
  const [tooSmall, setTooSmall] = useState(false);
  useEffect(() => {
    setUrl(null);
    setTooSmall(false);
    if (!id) return undefined;
    let active = true;
    open(backend, id).then((u) => { if (active) setUrl(u); }, () => opened.delete(id)); // a failed photo is tried again next time
    return () => { active = false; };
  }, [backend, id]);
  // A tiny image, such as a one-pixel sample, would stretch into a block of colour.
  return url && !tooSmall
    ? <img src={url} alt={alt} className={`object-cover ${className}`} onLoad={(e) => setTooSmall(e.currentTarget.naturalWidth < 40)} />
    : quiet ? null : <div className={`grid place-items-center bg-linear-to-br from-accent-soft to-sunken text-accent ${className}`}><Building2 size={44} aria-hidden /></div>;
}
