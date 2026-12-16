/**
 * The file types a teacher may upload beside a question or a paper: PDF,
 * PNG and JPG, 25 MB each (spec §13.2, §13.3).
 */
export const ACCEPTED_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function extensionOf(fileName: string): string {
  const at = fileName.lastIndexOf('.');
  return at === -1 ? '' : fileName.slice(at).toLowerCase();
}

export function mimeForFile(fileName: string): string | null {
  return ACCEPTED_MIME[extensionOf(fileName)] ?? null;
}
