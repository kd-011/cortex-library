/**
 * Every check on the library: `node scripts/check.mjs [--root dir] [--base dir] [--submission]`.
 * `--base` is the checkout the change is measured against. `--submission` is for a stranger's pull
 * request: one that touches items may touch nothing else. It reads the tree and never runs any of it.
 */
import { lstatSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { hashFiles, indexText, KINDS, newerVersion, validateItem } from '../lib/libraryItem.mjs';
import { readLibrary, snapshot } from './tree.mjs';

const { values } = parseArgs({
  options: { root: { type: 'string' }, base: { type: 'string' }, submission: { type: 'boolean' } },
});
const root = resolve(values.root ?? fileURLToPath(new URL('..', import.meta.url)));
const base = values.base && resolve(values.base);
if (values.submission && !base) throw new Error('--submission needs --base');

/** A plain file's text, or null when it is missing or not a plain file. */
const textOf = (path) =>
  lstatSync(path, { throwIfNoEntry: false })?.isFile() ? readFileSync(path, 'utf8') : null;

const problems = [];
const folders = Object.values(KINDS).map((k) => k.folder);

/** retired.json: ids withdrawn for good, as `folder/id`. */
function retiredIn(dir) {
  const path = join(dir, 'retired.json');
  if (!lstatSync(path, { throwIfNoEntry: false })) return [];
  try {
    const list = JSON.parse(textOf(path));
    const ok = Array.isArray(list) && list.every((p) => typeof p === 'string' && /^[a-z]+\/[a-z][a-z0-9-]{1,39}$/.test(p) && folders.includes(p.split('/')[0])); // prettier-ignore
    if (ok) return list;
  } catch {
    // Reported below with every other wrong shape.
  }
  problems.push('retired.json: must be a list of "folder/id"');
  return [];
}

const library = readLibrary(root);
problems.push(...library.errors);
const retired = retiredIn(root);
const entries = [];
for (const item of library.items) {
  const out = validateItem(item);
  if (out.ok) entries.push(out.entry);
  else problems.push(...out.errors.map((e) => `${item.path}: ${e}`));
  if (retired.includes(item.path)) problems.push(`${item.path}: this id is retired`);
}
// An index can only be built from items that all pass.
if (entries.length === library.items.length && textOf(join(root, 'index.json')) !== indexText(entries))
  problems.push('index.json: stale, run `node scripts/build-index.mjs`');

/** The version a published item states, or null when its card cannot be read. */
function versionOf(item) {
  try {
    const card = item.files.find((f) => f.path === 'item.json' && !f.link);
    return JSON.parse(card.bytes.toString('utf8')).version ?? null;
  } catch {
    return null;
  }
}

if (base) {
  const now = new Map(library.items.map((item) => [item.path, item]));
  for (const was of readLibrary(base).items) {
    const is = now.get(was.path);
    if (!is) {
      if (!retired.includes(was.path)) problems.push(`${was.path}: a published id cannot change or be removed (retire it in retired.json)`); // prettier-ignore
    } else if (hashFiles(is.files) !== hashFiles(was.files) && !newerVersion(versionOf(is), versionOf(was))) // prettier-ignore
      problems.push(`${was.path}: changed without a higher version`);
  }
  if (retiredIn(base).some((p) => !retired.includes(p))) problems.push('retired.json: an id stays retired'); // prettier-ignore
}

if (values.submission) {
  const [before, after] = [snapshot(base), snapshot(root)];
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((p) => before.get(p) !== after.get(p)); // prettier-ignore
  const inKind = (p) => folders.includes(p.split('/')[0]);
  if (changed.some(inKind))
    for (const path of changed)
      if (!(inKind(path) && path.split('/').length > 2) && path !== 'index.json')
        problems.push(`${path}: outside the item folders; send that change on its own`);
}

// A leading "- " and no control characters: a file name must not become a GitHub workflow command.
for (const p of problems) console.log(`- ${p.replace(/[\x00-\x1F\x7F\u2028\u2029]/g, '?')}`);
console.log(problems.length ? `${problems.length} problem(s)` : `ok: ${entries.length} items`);
process.exitCode = problems.length ? 1 : 0;
