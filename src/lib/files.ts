import { maxFile } from '../backend/limits';
import { BackendError, type Backend } from '../backend/types';

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
};

/** Makes large photos smaller but keeps document text readable. This also removes the photo's hidden location data. */
async function shrinkImage(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.85); });
    if (!blob) throw new Error('no image data');
    return blob;
  } catch {
    throw new BackendError('file_type');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Makes a website picture small enough to load quickly. A logo stays PNG, so it can be transparent. */
export async function shrinkSiteImage(file: File, logo: boolean): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new BackendError('image_required');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const longest = logo ? 400 : 1800;
    // A very detailed photo can still be too large, so it is tried again a little smaller.
    for (let limit = longest; limit >= longest / 4; limit *= 0.75) {
      const scale = Math.min(1, limit / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const context = canvas.getContext('2d')!;
      if (!logo) { context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); }
      context.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL(logo ? 'image/png' : 'image/jpeg', 0.82);
      if (data.length < 900000) return data;
    }
  } catch {
    throw new BackendError('file_type');
  } finally {
    URL.revokeObjectURL(url);
  }
  throw new BackendError('picture_size');
}

/** Checks the type and size before anything is saved. */
export function checkUpload(file: Blob, kind: string) {
  if (!Object.hasOwn(EXTENSIONS, file.type)) throw new BackendError('file_type');
  // Photos are made smaller before they are uploaded, so only a PDF has to fit the limit as it is.
  if (file.size > maxFile(`${kind}/`) && (!file.type.startsWith('image/') || file.size > 40 * 1024 * 1024)) throw new BackendError('file_size');
}

/** Uploads a file and adds it to its record. Storage and the database both check the access rules. */
export async function uploadFile(backend: Backend, file: File, kind: string, refId: string, docType: string | null = null) {
  checkUpload(file, kind);
  const blob = file.type.startsWith('image/') ? await shrinkImage(file) : file;
  if (blob.size > maxFile(`${kind}/`)) throw new BackendError('file_size');
  const path = `${kind}/${refId}/${crypto.randomUUID()}.${EXTENSIONS[blob.type]}`;
  await backend.upload(path, blob);
  return backend.rpc<string>('register_file', { p_path: path, p_doc_type: docType, p_name: file.name });
}

/** Asks for access, which is logged, and then downloads the file. */
export async function loadFile(backend: Backend, fileId: string): Promise<Blob> {
  const path = await backend.rpc<string>('open_file', { p_file: fileId });
  return backend.download(path);
}
