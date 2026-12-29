/**
 * The one check of a library item and of the index that lists them (docs/ARCHITECTURE.md).
 * Everything here is untrusted text from strangers: anything not listed is refused, and an error
 * names the file and the rule but never repeats what was found, because errors reach logs.
 * Pure (files arrive in memory) and only Node's own modules, so Cortex copies it as it is.
 */
import { createHash } from 'node:crypto';
import { posix } from 'node:path';

/** The format version item.json and index.json state in `format`. */
export const LIBRARY_FORMAT = 1;
/** The largest file, the largest item and the most files in one: what Cortex will install. */
export const MAX_FILE_BYTES = 512 * 1024;
export const MAX_ITEM_BYTES = 2 * 1024 * 1024;
export const MAX_ITEM_FILES = 200;
const MAX_CARD_BYTES = 64 * 1024;
const MAX_VOICE_BYTES = 32 * 1024;

const ID = /^(?=.{2,40}$)[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
// Cortex's own rule for an extension id: it names a folder, tables and tools.
const EXTENSION_ID = /^[a-z][a-z0-9]{1,23}$/;
const VERSION = /^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/;
const CATEGORY = /^[a-z][a-z-]{1,23}$/;
// No segment can be `.`, `..` or hidden, and none holds a slash, space or control character.
const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;
const HEADER = /^[A-Za-z][A-Za-z0-9-]{0,60}$/;
// A public host name: the last label starts with a letter, so no IP address fits.
const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/; // prettier-ignore
const INTERNAL_HOST = /(?:^|\.)(?:localhost|local|lan|internal|home\.arpa|ts\.net)$/;

/**
 * Secrets by their own shape. Every repeat is bounded or anchored on a fixed start, so a hostile
 * file cannot make a pattern run for minutes.
 */
const SECRETS = [
  /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{40,}/,
  /\bglpat-[A-Za-z0-9_-]{20,}/,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{35}/,
  /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/,
  /\bnpm_[A-Za-z0-9]{36}/,
  /\bhf_[A-Za-z0-9]{30,}/,
  /\b\d{8,10}:AA[A-Za-z0-9_-]{32,}/,
  /\beyJ[A-Za-z0-9_-]{8,4000}\.eyJ[A-Za-z0-9_-]{8,4000}\.[A-Za-z0-9_-]{5}/,
  /\bBearer\s{1,4}(?=[A-Za-z._+/=-]{0,200}\d)[A-Za-z0-9._+/=-]{20}/,
];
// `API_KEY=...`, `token: "..."`: a secret-named thing given a value.
const ASSIGNED = /(?:api[_-]?key|secret|token|passw(?:or)?d|credential|access[_-]?key|private[_-]?key)[A-Za-z0-9_-]{0,20}["']?[ \t]{0,4}[:=][ \t]{0,4}["']?([A-Za-z0-9_+/=.-]{12,})/gi; // prettier-ignore
// Values that stand in for one, or are a path or a code reference rather than a value.
const PLACEHOLDER = /^(?:your|my|example|changeme|placeholder|redacted|replace|insert|xxx|[./])|x{6}|^[A-Za-z_]+(?:\.[A-Za-z0-9_]+)+$/i; // prettier-ignore
const URL_LOGIN = /:\/\/[^\s/:@'"<>${}]{1,100}:[^\s/@'"<>${}]{1,200}@/;
const EMAIL = /[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}/g;
// Addresses reserved for examples, and `git@host:` which is how an ssh clone is written.
const EMAIL_FINE = /[@.](?:example\.(?:com|org|net)|example|test|invalid|localhost)$|^(?:noreply|no-reply)@/i; // prettier-ignore
const HOME_PATH = /(?:(?<![A-Za-z0-9._~-])\/(?:home|Users)\/|[A-Za-z]:\\{1,2}Users\\{1,2})([A-Za-z0-9._-]{1,64})/g; // prettier-ignore
const HOME_FINE = /^(?:user|you|username|name|me)$/i;
const PRIVATE_ADDRESS = [
  /(?<![\d.])(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|169\.254|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))(?:\.\d{1,3}){2}(?!\.?\d)/, // prettier-ignore
  /\bf[cd][0-9a-f]{2}:[0-9a-f]{0,4}:[0-9a-f:]{1,30}/i,
  /[a-z0-9-]{1,63}\.(?:ts\.net|home\.arpa)\b/i,
  /(?::\/\/|@)(?:[a-z0-9-]{1,63}\.){1,6}(?:local|lan|internal)\b(?![.-])/i,
  /\b[a-z0-9-]{1,63}\.(?:local|lan|internal):\d{1,5}/i,
];
// Characters a reader cannot see but a model still reads, and control characters.
const INVISIBLE = /[\x00-\x08\x0B-\x1F\x7F\u0085\u00AD\u200B\u200C\u200E\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/u; // prettier-ignore

/** True when a 13 to 19 digit run starting like a payment card passes the card checksum. */
function cardNumber(text) {
  for (const [run] of text.matchAll(/\b\d(?:[ -]?\d){12,18}\b/g)) {
    const digits = run.replace(/[ -]/g, '');
    if (!/^[3-6]/.test(digits)) continue;
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      const d = Number(digits[digits.length - 1 - i]) * (i % 2 ? 2 : 1);
      sum += d > 9 ? d - 9 : d;
    }
    if (sum % 10 === 0) return run;
  }
  return null;
}

/** What must not be published, as [what it is, the first place it appears]. */
function findings(text) {
  const out = [];
  const add = (what, at) => at >= 0 && out.push([what, at]);
  const first = (patterns) => Math.min(...patterns.map((p) => p.exec(text)?.index ?? Infinity));
  const match = (regex, fine) => [...text.matchAll(regex)].find((m) => !fine(m))?.index ?? -1;
  const secret = Math.min(
    first([...SECRETS, URL_LOGIN]),
    [...text.matchAll(ASSIGNED)].find((m) => /\d/.test(m[1]) && /[a-z]/i.test(m[1]) && !PLACEHOLDER.test(m[1]))?.index ?? Infinity // prettier-ignore
  );
  if (secret !== Infinity) add('looks like a secret', secret);
  const card = cardNumber(text);
  if (card) add('looks like a card number', text.indexOf(card));
  add('holds an email address', match(EMAIL, (m) => EMAIL_FINE.test(m[0]) || (m[0].startsWith('git@') && text[m.index + m[0].length] === ':'))); // prettier-ignore
  add('holds a home path', match(HOME_PATH, (m) => HOME_FINE.test(m[1])));
  const address = first(PRIVATE_ADDRESS);
  if (address !== Infinity) add('holds a private address', address);
  add('holds invisible or control characters (use LF line endings)', text.search(INVISIBLE));
  return out;
}

/** True for a plain `{...}` object. */
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** True for one line of real text within its length. */
const isLine = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max && !/[\n\t]/.test(v) && !INVISIBLE.test(v); // prettier-ignore
/** True for a relative path with no way out of its folder. */
const isSafePath = (v) => typeof v === 'string' && v.length <= 200 && v.split('/').every((s) => SEGMENT.test(s)); // prettier-ignore
/** A path as it may be printed: nothing that could start a new log line. */
const printable = (v) => v.replace(/[^\x20-\x7E]/g, '?').slice(0, 120);
/** The sorted form of a file list: by code unit, the same on every machine. */
const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** The sha256 over an item's files (path, length, bytes), in path order. */
export function hashFiles(files) {
  const hash = createHash('sha256');
  for (const f of [...files].sort(byPath)) hash.update(`${f.path}\0${f.bytes.length}\0`).update(f.bytes); // prettier-ignore
  return `sha256:${hash.digest('hex')}`;
}

/** True when version `a` is higher than version `b`. */
export function newerVersion(a, b) {
  if (!VERSION.test(a) || !VERSION.test(b)) return false;
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  const i = x.findIndex((n, j) => n !== y[j]);
  return i >= 0 && x[i] > y[i];
}

/** Refuses any property the format does not have, naming only ones that look like field names. */
function only(value, at, allowed, fail) {
  for (const key of Object.keys(value))
    if (!allowed.includes(key))
      fail(`${at}${/^[A-Za-z]\w{0,30}$/.test(key) ? key : 'a field'}: not part of the format`);
}

// Frontmatter a skill may carry. Left out on purpose: allowed-tools and hooks, which would let a
// stranger's skill run things without being asked.
const SKILL_KEYS = ['name', 'description', 'license', 'compatibility', 'metadata', 'version', 'argument-hint', 'user-invocable', 'disable-model-invocation']; // prettier-ignore

function checkSkill({ id, texts, fail }) {
  const text = texts.get('files/SKILL.md');
  if (text !== undefined) {
    const at = 'files/SKILL.md';
    const front = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text)?.[1];
    if (front === undefined) fail(`${at}: needs frontmatter with name and description`);
    else {
      const lines = front.split('\n');
      const values = new Map();
      lines.forEach((line, i) => {
        if (!line.trim() || /^[ \t#]/.test(line)) return;
        const m = /^([A-Za-z][A-Za-z-]*):(?:[ \t]+(.*))?$/.exec(line);
        if (!m || !SKILL_KEYS.includes(m[1])) return fail(`${at}: frontmatter line ${i + 2} is not one a library skill may have`); // prettier-ignore
        // A block value sits on the indented lines below.
        values.set(m[1], (m[2] ?? '').trim() || (/^[ \t]+\S/.test(lines[i + 1] ?? '') ? '>' : ''));
      });
      if (values.get('name')?.replace(/^(["'])(.*)\1$/, '$2') !== id) fail(`${at}: name must be ${id}`); // prettier-ignore
      if (!values.get('description')) fail(`${at}: needs a description`);
    }
  }
  // Claude Code runs !`command` and ```! blocks while loading a skill, before any model sees it.
  for (const [path, body] of texts)
    if (path.startsWith('files/') && /(?:^|\s)!`|^[ \t]*`{3,}!/m.test(body))
      fail(`${path}: runs a command as it loads, which a library skill may not`);
  const scripts = [...texts].filter(([path, body]) => path.startsWith('files/') && (/\.(?:sh|bash|zsh|fish|py|js|mjs|cjs|ts|rb|pl|ps1|bat|cmd)$/i.test(path) || body.startsWith('#!'))); // prettier-ignore
  return { scope: 'instructions', runs: scripts.map(([path]) => path).sort() };
}

function checkPersonality({ card, sizes, fail }) {
  const samples = card.samples;
  const ok = Array.isArray(samples) && samples.length >= 1 && samples.length <= 5 && samples.every((s) => isObject(s) && Object.keys(s).every((k) => k === 'ask' || k === 'reply') && [s.ask, s.reply].every((v) => typeof v === 'string' && v.trim() && v.length <= 2000)); // prettier-ignore
  if (!ok) fail('samples: must be 1 to 5 of {ask, reply}, each up to 2000 characters');
  if (sizes.get('voice.md') > MAX_VOICE_BYTES) fail('voice.md: over 32 KB');
  return { scope: 'voice' };
}

/** Why an address is not a plain public https one, or null. */
function addressProblem(value) {
  if (typeof value !== 'string' || value.length > 300 || !/^https:\/\/[A-Za-z0-9._~/-]+$/.test(value)) return 'must be a plain https address: no user, port, query or #'; // prettier-ignore
  // A parser would quietly resolve these, so the address shown would not be the one fetched.
  if (value.split('/').some((s) => s === '.' || s === '..')) return 'must not have . or .. in it';
  const url = new URL(value);
  if (!HOST.test(url.hostname) || INTERNAL_HOST.test(url.hostname)) return 'must be on a public host name'; // prettier-ignore
  return null;
}

const KEY_FLAG = /^--?[\w-]{0,40}?(?:key|token|secret|passw(?:or)?d|auth|credential)[\w-]{0,20}(=|$)/i; // prettier-ignore

function checkMcp({ card, fail }) {
  const server = isObject(card.server) ? card.server : {};
  const stdio = server.transport === 'stdio';
  if (!stdio && server.transport !== 'remote') {
    fail('server.transport: must be stdio or remote');
    return { scope: 'remote' };
  }
  only(server, 'server.', ['transport', 'env', ...(stdio ? ['runner', 'package', 'version', 'args'] : ['type', 'url', 'headers'])], fail); // prettier-ignore

  // The keys it needs, by name. A recipe never carries a value for one.
  const env = Array.isArray(server.env) && server.env.length <= 12 ? server.env : [];
  if (!Array.isArray(server.env) || server.env.length > 12) fail('server.env: must be a list of up to 12 keys'); // prettier-ignore
  const keys = [];
  env.forEach((e, i) => {
    const at = `server.env[${i}]`;
    if (!isObject(e)) return fail(`${at}: must be {name, description, secret, required}`);
    if ('value' in e || 'default' in e || 'fallback' in e) fail(`${at}: holds a value; a recipe only names the key`); // prettier-ignore
    only(e, `${at}.`, ['name', 'description', 'secret', 'required', 'value', 'default', 'fallback'], fail); // prettier-ignore
    if (typeof e.name !== 'string' || !ENV_NAME.test(e.name) || keys.includes(e.name)) return fail(`${at}.name: must be a variable name in capitals, used once`); // prettier-ignore
    keys.push(e.name);
    if (!isLine(e.description, 200)) fail(`${at}.description: must be one line of up to 200 characters`); // prettier-ignore
    if (typeof e.secret !== 'boolean' || typeof e.required !== 'boolean') fail(`${at}: secret and required must be true or false`); // prettier-ignore
  });

  if (stdio) {
    const npm = server.runner === 'npx';
    if (!npm && server.runner !== 'uvx') fail('server.runner: must be npx or uvx');
    const name = npm ? /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/ : /^[A-Za-z0-9][A-Za-z0-9._-]*$/; // prettier-ignore
    if (typeof server.package !== 'string' || server.package.length > 100 || !name.test(server.package)) fail('server.package: must be a package name'); // prettier-ignore
    const exact = npm ? /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/ : /^\d+(?:\.\d+)*(?:(?:a|b|rc)\d+)?(?:\.post\d+)?$/; // prettier-ignore
    if (typeof server.version !== 'string' || server.version.length > 40 || !exact.test(server.version)) fail('server.version: must be one exact version of the package'); // prettier-ignore
    const args = Array.isArray(server.args) && server.args.length <= 20 && server.args.every((a) => isLine(a, 200)) && server.args.join(' ').length <= 600 ? server.args : null; // prettier-ignore
    if (!args) fail('server.args: must be a list of up to 20 short strings, 600 characters in all');
    args?.forEach((a, i) => {
      const flag = KEY_FLAG.exec(a);
      if (flag && (flag[1] === '=' || (args[i + 1] && !args[i + 1].startsWith('-')))) fail(`server.args[${i}]: a key never goes in the arguments; name it in env`); // prettier-ignore
      if (/\{[^}]*\}/.test(a)) fail(`server.args[${i}]: a placeholder cannot be filled in`);
    });
    const at = npm ? `npx -y ${server.package}@${server.version}` : `uvx ${server.package}==${server.version}`; // prettier-ignore
    return { scope: 'machine', runs: [[at, ...(args ?? [])].join(' ')], keys };
  }

  if (server.type !== 'http' && server.type !== 'sse') fail('server.type: must be http or sse');
  let problem = addressProblem(server.url);
  // Some services put the key in the path; a long mixed run of letters and digits is one.
  if (!problem && new URL(server.url).pathname.split('/').some((s) => s.length >= 24 && /\d/.test(s) && /[a-z]/i.test(s))) problem = 'its path looks like it holds a key'; // prettier-ignore
  if (problem) fail(`server.url: ${problem}`);
  const headers = server.headers ?? [];
  const used = new Set();
  if (!Array.isArray(headers) || headers.length > 8) fail('server.headers: must be a list of up to 8 of {header, env}'); // prettier-ignore
  else
    headers.forEach((h, i) => {
      const at = `server.headers[${i}]`;
      if (!isObject(h) || typeof h.header !== 'string' || !HEADER.test(h.header)) return fail(`${at}: must be {header, env}`); // prettier-ignore
      only(h, `${at}.`, ['header', 'env'], fail);
      if (!keys.includes(h.env)) fail(`${at}.env: names no key listed in env`);
      used.add(h.env);
    });
  if (keys.some((k) => !used.has(k))) fail('server.env: every key of a remote server needs a header to go in'); // prettier-ignore
  return { scope: 'remote', hosts: problem ? [] : [new URL(server.url).hostname], keys };
}

/** A plugin or extension: a pinned commit of its own repository and fixed words for what it adds. */
function checkPinned(kind, words) {
  return ({ card, fail }) => {
    const source = isObject(card.source) ? card.source : {};
    only(source, 'source.', kind === 'plugin' ? ['repo', 'commit', 'path'] : ['repo', 'commit'], fail); // prettier-ignore
    const problem = addressProblem(source.repo) ?? (new URL(source.repo).pathname.split('/').filter(Boolean).length < 2 ? 'must name a repository' : null); // prettier-ignore
    if (problem) fail(`source.repo: ${problem}`);
    if (typeof source.commit !== 'string' || !COMMIT.test(source.commit)) fail('source.commit: must be a full 40 character commit hash'); // prettier-ignore
    if (source.path !== undefined && !isSafePath(source.path)) fail('source.path: must be a folder inside the repository'); // prettier-ignore
    const adds = card.adds;
    const ok = Array.isArray(adds) && adds.length > 0 && new Set(adds).size === adds.length && adds.every((a) => words.includes(a)); // prettier-ignore
    if (!ok) fail(`adds: must list some of ${words.join(', ')}`);
    return {
      scope: kind === 'plugin' ? 'machine' : 'server',
      runs: [`${source.repo}@${source.commit}${source.path ? ` ${source.path}` : ''}`],
      adds: ok ? [...adds].sort() : [],
    };
  };
}

/**
 * The kinds. `folder` is where its items live, `holds` which files one may have besides item.json,
 * `fields` its own item.json fields. A new kind is one more entry here.
 */
export const KINDS = {
  skill: { folder: 'skills', holds: (p) => p.startsWith('files/'), needs: ['files/SKILL.md'], fields: [], check: checkSkill }, // prettier-ignore
  personality: { folder: 'personalities', holds: (p) => p === 'voice.md', needs: ['voice.md'], fields: ['samples'], check: checkPersonality }, // prettier-ignore
  mcp: { folder: 'mcp', holds: () => false, needs: [], fields: ['server'], check: checkMcp },
  plugin: { folder: 'plugins', holds: () => false, needs: [], fields: ['source', 'adds'], check: checkPinned('plugin', ['agents', 'bin', 'commands', 'hooks', 'lsp', 'mcp', 'monitors', 'output-styles', 'skills', 'themes', 'workflows']) }, // prettier-ignore
  extension: { folder: 'extensions', holds: () => false, needs: [], fields: ['source', 'adds'], check: checkPinned('extension', ['client', 'mcp', 'migrations', 'server']) }, // prettier-ignore
};

const CARD = { name: 40, summary: 140, author: 60, change: 200 };
const idFits = (kind, id) => typeof id === 'string' && (kind === 'extension' ? EXTENSION_ID : ID).test(id); // prettier-ignore

/**
 * Checks one item. `files` is every file in its folder as `{ path, bytes, link? }`, the path
 * relative to the folder. Answers `{ ok: true, entry }` (its line in the index) or
 * `{ ok: false, errors }`. Never throws.
 */
export function validateItem(item) {
  try {
    return checkItem(item);
  } catch {
    return { ok: false, errors: ['item: could not be checked'] };
  }
}

function checkItem({ kind, id, files }) {
  const errors = new Set();
  const fail = (message) => errors.add(message);
  const done = () => ({ ok: false, errors: [...errors].slice(0, 50) });
  if (!Object.hasOwn(KINDS, kind)) {
    fail('kind: unknown');
    return done();
  }
  const rules = KINDS[kind];
  if (!idFits(kind, id)) fail(kind === 'extension' ? 'id: must be 2 to 24 lowercase letters and digits, a letter first' : 'id: must be 2 to 40 lowercase letters, digits and single hyphens, a letter first'); // prettier-ignore

  if (files.length > MAX_ITEM_FILES) {
    fail(`item: has more than ${MAX_ITEM_FILES} files`);
    return done();
  }
  /** Files that passed, as text. */
  const texts = new Map();
  const sizes = new Map();
  let total = 0;
  for (const { path, bytes, link } of files) {
    // The name is checked first: a name that is itself a secret must not be printed.
    if (findings(path).length) {
      fail('a file name: holds something that must not be published');
      continue;
    }
    const at = printable(path);
    if (!isSafePath(path)) fail(`${at}: not a safe file name`);
    else if (link) fail(`${at}: is a link; only plain files are allowed`);
    else if (path !== 'item.json' && !rules.holds(path)) fail(`${at}: not part of a ${kind}`);
    else if (sizes.has(path)) fail(`${at}: listed twice`);
    else {
      sizes.set(path, bytes.length);
      total += bytes.length;
      if (bytes.length > MAX_FILE_BYTES) {
        fail(`${at}: over 512 KB`);
        continue;
      }
      let text;
      try {
        text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      } catch {
        text = null;
      }
      if (text === null || text.includes('\0')) {
        fail(`${at}: binary; only UTF-8 text is allowed`);
        continue;
      }
      texts.set(path, text);
      for (const [what, index] of findings(text)) fail(`${at}: ${what}, line ${text.slice(0, index).split('\n').length}`); // prettier-ignore
      if (path.endsWith('.md')) checkLinks(path, text, fail);
    }
  }
  if (total > MAX_ITEM_BYTES) fail('item: over 2 MB in all');
  for (const path of ['item.json', ...rules.needs]) if (!sizes.has(path)) fail(`${path}: missing`);

  const raw = texts.get('item.json');
  let card;
  if (raw !== undefined) {
    if (sizes.get('item.json') > MAX_CARD_BYTES) fail('item.json: over 64 KB');
    else
      try {
        card = JSON.parse(raw);
      } catch {
        // The parser's own message quotes the file, so it is not passed on.
        fail('item.json: not valid JSON');
      }
    if (card !== undefined && !isObject(card)) fail('item.json: must be an object');
  }
  if (!isObject(card)) return done();

  // JSON escapes would hide text from the scan above, so the decoded strings are scanned too.
  const strings = [];
  JSON.stringify(card, (key, value) => {
    strings.push(key, typeof value === 'string' ? value : '');
    return value;
  });
  for (const [what] of findings(strings.join('\n'))) if (![...errors].some((e) => e.startsWith(`item.json: ${what}`))) fail(`item.json: ${what}`); // prettier-ignore

  only(card, '', ['format', 'id', 'name', 'summary', 'category', 'author', 'version', 'change', ...rules.fields], fail); // prettier-ignore
  if (card.format !== LIBRARY_FORMAT) fail(`format: must be ${LIBRARY_FORMAT}`);
  if (card.id !== id) fail('id: must be the folder name');
  for (const [field, max] of Object.entries(CARD)) if (!isLine(card[field], max)) fail(`${field}: must be one line of 1 to ${max} characters`); // prettier-ignore
  if (typeof card.category !== 'string' || !CATEGORY.test(card.category)) fail('category: must be one lowercase word, hyphens allowed'); // prettier-ignore
  if (typeof card.version !== 'string' || !VERSION.test(card.version)) fail('version: must be three numbers, such as 1.0.3'); // prettier-ignore

  const access = rules.check({ id, card, texts, sizes, fail });
  if (errors.size) return done();
  return {
    ok: true,
    entry: {
      kind,
      id,
      path: `${rules.folder}/${id}`,
      name: card.name,
      summary: card.summary,
      category: card.category,
      author: card.author,
      version: card.version,
      change: card.change,
      access: { scope: access.scope, runs: access.runs ?? [], hosts: access.hosts ?? [], keys: access.keys ?? [], adds: access.adds ?? [] }, // prettier-ignore
      hash: hashFiles(files),
      files: files.map((f) => f.path).sort(),
    },
  };
}

/** Refuses a link in a markdown file that leads out of the item's own folder. */
function checkLinks(path, text, fail) {
  const links = [
    /\]\([ \t]{0,4}<?([^)\s>]{1,500})/g,
    /^[ \t]{0,3}\[[^\]\n]{1,100}\]:[ \t]{0,4}<?([^\s>]{1,500})/gm,
    /\b(?:href|src)=["']([^"'\n]{1,500})/gi,
  ];
  for (const regex of links)
    for (const [, link] of text.matchAll(regex)) {
      let target = link.split(/[?#]/)[0];
      try {
        target = decodeURIComponent(target);
      } catch {
        // A stray % is read as written.
      }
      // Web and mail addresses are not paths; a file: address is.
      if (!target || target.startsWith('//') || /^(?!file:)[a-z][a-z0-9+.-]{1,20}:/i.test(target)) continue; // prettier-ignore
      if (/^(?:\/|~|\\|file:)/i.test(target) || posix.join(posix.dirname(path), target).split('/')[0] === '..') // prettier-ignore
        fail(`${path}: has a link that leads outside the item`);
    }
}

/** The text of index.json for these entries. */
export function indexText(entries) {
  return `${JSON.stringify({ format: LIBRARY_FORMAT, items: [...entries].sort(byPath) }, null, 2)}\n`;
}

/**
 * Reads an index.json fetched from anywhere. Answers `{ ok: true, items }` with clean copies, safe
 * to build file addresses from, or `{ ok: false, errors }`. Entries of an unknown kind are left out.
 */
export function readIndex(text) {
  const bad = (why) => ({ ok: false, errors: [why] });
  let index;
  try {
    index = JSON.parse(text);
  } catch {
    return bad('index.json: not valid JSON');
  }
  if (!isObject(index) || index.format !== LIBRARY_FORMAT || !Array.isArray(index.items)) return bad('index.json: not a library index'); // prettier-ignore
  const items = [];
  const seen = new Set();
  for (const [i, e] of index.items.entries()) {
    // A newer library may hold kinds this copy predates.
    if (isObject(e) && typeof e.kind === 'string' && !Object.hasOwn(KINDS, e.kind)) continue;
    const rules = isObject(e) && Object.hasOwn(KINDS, e.kind) ? KINDS[e.kind] : null;
    const list = (v) => Array.isArray(v) && v.length <= MAX_ITEM_FILES && v.every((x) => isLine(x, 1000)); // prettier-ignore
    const a = e?.access;
    const ok =
      rules &&
      idFits(e.kind, e.id) &&
      e.path === `${rules.folder}/${e.id}` &&
      !seen.has(e.path) &&
      Object.entries(CARD).every(([field, max]) => isLine(e[field], max)) &&
      CATEGORY.test(e.category) &&
      VERSION.test(e.version) &&
      isObject(a) &&
      ['instructions', 'voice', 'machine', 'remote', 'server'].includes(a.scope) &&
      [a.runs, a.hosts, a.keys, a.adds].every(list) &&
      /^sha256:[0-9a-f]{64}$/.test(e.hash) &&
      list(e.files) &&
      e.files.every((p) => isSafePath(p) && (p === 'item.json' || rules.holds(p)));
    if (!ok) return bad(`index.json: entry ${i} is not valid`);
    seen.add(e.path);
    const { kind, id, path, name, summary, category, author, version, change, hash } = e;
    items.push({ kind, id, path, name, summary, category, author, version, change, access: { scope: a.scope, runs: [...a.runs], hosts: [...a.hosts], keys: [...a.keys], adds: [...a.adds] }, hash, files: [...e.files] }); // prettier-ignore
  }
  return { ok: true, items };
}
