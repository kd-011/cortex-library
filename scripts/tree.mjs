/**
 * Reads a library checkout off disk for the validator. Never follows a link: the tree may be a
 * stranger's, and a link could point anywhere on the machine checking it.
 */
import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { KINDS, MAX_FILE_BYTES, MAX_ITEM_FILES } from '../lib/libraryItem.mjs';

const stat = (path) => lstatSync(path, { throwIfNoEntry: false });

/** A plain file's bytes; an oversized one is stood in for, so it is refused without being loaded. */
const bytesOf = (path, size) =>
  size > MAX_FILE_BYTES ? Buffer.alloc(MAX_FILE_BYTES + 1) : readFileSync(path);

/** Every file under one item's folder. An empty folder here means git held a submodule. */
function itemFiles(dir, at, errors, files = [], prefix = '') {
  // Skipping what lies deeper would publish files nothing had read.
  if (prefix.length > 200) {
    errors.push(`${at}: folders nested too deep`);
    return files;
  }
  const names = readdirSync(dir);
  if (!names.length) errors.push(`${at}${prefix ? `/${prefix.slice(0, -1)}` : ''}: an empty folder or a submodule`); // prettier-ignore
  for (const name of names) {
    // One past the limit is enough for the validator to refuse the item.
    if (files.length > MAX_ITEM_FILES) break;
    const full = join(dir, name);
    const found = stat(full);
    const path = `${prefix}${name}`;
    if (found.isDirectory()) itemFiles(full, at, errors, files, `${path}/`);
    else if (found.isFile()) files.push({ path, bytes: bytesOf(full, found.size) });
    else files.push({ path, bytes: Buffer.alloc(0), link: true });
  }
  return files;
}

/** The items in a checkout, plus anything wrong with how the kind folders are laid out. */
export function readLibrary(root) {
  const items = [];
  const errors = [];
  for (const [kind, { folder }] of Object.entries(KINDS)) {
    const dir = join(root, folder);
    const found = stat(dir);
    if (!found) continue;
    if (!found.isDirectory()) {
      errors.push(`${folder}: ${found.isSymbolicLink() ? 'is a link' : 'must be a folder'}`);
      continue;
    }
    for (const id of readdirSync(dir).sort()) {
      const full = join(dir, id);
      const entry = stat(full);
      const at = `${folder}/${id}`;
      if (entry.isDirectory()) items.push({ kind, id, path: at, files: itemFiles(full, at, errors) }); // prettier-ignore
      else errors.push(`${at}: ${entry.isSymbolicLink() ? 'is a link' : 'not inside an item folder'}`); // prettier-ignore
    }
  }
  return { items, errors };
}

/** Every file in a checkout but git's own, as path to content, for telling two checkouts apart. */
export function snapshot(root, prefix = '', out = new Map()) {
  for (const name of readdirSync(join(root, prefix))) {
    if (name === '.git') continue;
    const path = `${prefix}${name}`;
    const full = join(root, path);
    const found = stat(full);
    if (found.isDirectory()) snapshot(root, `${path}/`, out);
    else if (found.isFile()) out.set(path, `file:${readFileSync(full).toString('base64')}`);
    else out.set(path, `other:${found.isSymbolicLink() ? readlinkSync(full) : ''}`);
  }
  return out;
}
