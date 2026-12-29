export type LibraryKind = 'skill' | 'personality' | 'mcp' | 'plugin' | 'extension';

export interface LibraryFile {
  /** Relative to the item's folder, with forward slashes. */
  path: string;
  bytes: Uint8Array;
  /** True for a symbolic link; it is refused without being read. */
  link?: boolean;
}

export interface LibraryAccess {
  scope: 'instructions' | 'voice' | 'machine' | 'remote' | 'server';
  runs: string[];
  hosts: string[];
  keys: string[];
  adds: string[];
}

export interface LibraryEntry {
  kind: LibraryKind;
  id: string;
  path: string;
  name: string;
  summary: string;
  category: string;
  author: string;
  version: string;
  change: string;
  access: LibraryAccess;
  hash: string;
  files: string[];
}

export const LIBRARY_FORMAT: 1;
export const MAX_FILE_BYTES: number;
export const MAX_ITEM_BYTES: number;
export const MAX_ITEM_FILES: number;
export const KINDS: Record<
  LibraryKind,
  { folder: string; holds: (path: string) => boolean; needs: string[]; fields: string[] }
>;
export function validateItem(item: {
  kind: LibraryKind;
  id: string;
  files: LibraryFile[];
}): { ok: true; entry: LibraryEntry } | { ok: false; errors: string[] };
export function hashFiles(files: LibraryFile[]): string;
export function newerVersion(a: string, b: string): boolean;
export function indexText(entries: LibraryEntry[]): string;
export function readIndex(
  text: string
): { ok: true; items: LibraryEntry[] } | { ok: false; errors: string[] };
