import { mkdir, stat, unlink } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

export function documentUploadRoot(): string {
  const configured = process.env.DOCUMENT_UPLOAD_DIR || "uploads/documents";
  return isAbsolute(configured) ? resolve(configured) : resolve(process.cwd(), configured);
}

export async function ensureDocumentUploadRoot(): Promise<string> {
  const root = documentUploadRoot();
  await mkdir(root, { recursive: true });
  return root;
}

export function resolveStoredDocumentPath(storagePath: string): string | null {
  if (!storagePath || isAbsolute(storagePath)) return null;
  const root = documentUploadRoot();
  const path = resolve(root, storagePath);
  const fromRoot = relative(root, path);
  if (!fromRoot || fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) return null;
  return path;
}

export async function removeStoredDocumentFiles(storagePaths: string[]): Promise<void> {
  await Promise.all(
    storagePaths.map(async (storagePath) => {
      const path = resolveStoredDocumentPath(storagePath);
      if (!path) return;
      try {
        await unlink(path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          // Database deletion has already committed; a cleanup failure must not
          // turn a successful employee deletion into an inconsistent response.
          console.error("Could not remove stored document file", error);
        }
      }
    }),
  );
}

export async function storedDocumentExists(storagePath: string): Promise<boolean> {
  const path = resolveStoredDocumentPath(storagePath);
  if (!path) return false;
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

export function storedDocumentAbsolutePath(storagePath: string): string | null {
  return resolveStoredDocumentPath(storagePath);
}

