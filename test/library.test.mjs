/**
 * Acceptance tests for the library: the validator, the index, the change rules and the workflow.
 * Fake secrets are joined at run time so no secret-shaped string is ever committed.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'; // prettier-ignore
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hashFiles, indexText, KINDS, readIndex, validateItem } from '../lib/libraryItem.mjs';
import { readLibrary } from '../scripts/tree.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLES = join(ROOT, 'test/samples');

const file = (path, text) => ({ path, bytes: Buffer.from(text) });
const card = (id, extra = {}) => ({
  format: 1,
  id,
  name: 'Thing',
  summary: 'Does a thing.',
  category: 'writing',
  author: 'Someone',
  version: '1.0.0',
  change: 'First version',
  ...extra,
});
const itemJson = (value) => file('item.json', `${JSON.stringify(value, null, 2)}\n`);
const SKILL_MD = '---\nname: thing\ndescription: Does a thing.\n---\n\nDo the thing.\n';
const COMMIT = 'a'.repeat(40);

/** A passing item of each kind, to break one way at a time. */
const good = {
  skill: () => [itemJson(card('thing')), file('files/SKILL.md', SKILL_MD)],
  personality: (extra = {}) => [
    itemJson(card('thing', { samples: [{ ask: 'Is it done?', reply: 'Done.' }], ...extra })),
    file('voice.md', 'Be brief.\n'),
  ],
  mcp: (server = {}) => [
    itemJson(
      card('thing', {
        server: {
          transport: 'stdio',
          runner: 'npx',
          package: '@scope/server',
          version: '1.2.3',
          args: [],
          env: [{ name: 'API_KEY', description: 'Your key', secret: true, required: true }],
          ...server,
        },
      })
    ),
  ],
  plugin: (source = {}, adds = ['commands']) => [
    itemJson(
      card('thing', {
        source: { repo: 'https://github.com/someone/thing', commit: COMMIT, ...source },
        adds,
      })
    ),
  ],
  extension: (source = {}, adds = ['server']) => good.plugin(source, adds),
};
const remote = (over = {}) => [
  itemJson(
    card('thing', {
      server: {
        transport: 'remote',
        type: 'http',
        url: 'https://mcp.example.com/mcp',
        headers: [{ header: 'x-api-key', env: 'API_KEY' }],
        env: [{ name: 'API_KEY', description: 'Your key', secret: true, required: true }],
        ...over,
      },
    })
  ),
];
const check = (kind, files, id = 'thing') => validateItem({ kind, id, files });
const errorsOf = (kind, files, id) => {
  const out = check(kind, files, id);
  assert.equal(out.ok, false, 'expected the item to be refused');
  return out.errors.join('\n');
};
/** The good skill with one more file. */
const withFile = (path, text) => [...good.skill(), file(path, text)];

describe('items', () => {
  test('a passing item of each kind', () => {
    for (const [kind, make] of Object.entries(good)) {
      const out = check(kind, make());
      assert.deepEqual(out.ok ? [] : out.errors, [], kind);
    }
    assert.deepEqual(check('mcp', remote()).errors ?? [], []);
  });

  test('the committed samples cover every kind and pass', () => {
    const seen = new Set();
    for (const root of [ROOT, SAMPLES]) {
      for (const item of readLibrary(root).items) {
        const out = validateItem(item);
        assert.deepEqual(out.ok ? [] : out.errors, [], `${item.kind}/${item.id}`);
        seen.add(item.kind);
      }
    }
    assert.deepEqual([...seen].sort(), Object.keys(KINDS).sort());
  });

  test('an index entry says what the item is and what it can reach or run', () => {
    const { entry } = check('mcp', good.mcp());
    assert.deepEqual(Object.keys(entry), ['kind', 'id', 'path', 'name', 'summary', 'category', 'author', 'version', 'change', 'access', 'hash', 'files']); // prettier-ignore
    assert.equal(entry.path, 'mcp/thing');
    assert.deepEqual(entry.access, { scope: 'machine', runs: ['npx -y @scope/server@1.2.3'], hosts: [], keys: ['API_KEY'], adds: [] }); // prettier-ignore
    assert.match(entry.hash, /^sha256:[0-9a-f]{64}$/);
    assert.deepEqual(check('mcp', remote()).entry.access.hosts, ['mcp.example.com']);
    assert.deepEqual(check('skill', withFile('files/run.sh', 'echo hi\n')).entry.access.runs, ['files/run.sh']); // prettier-ignore
    assert.deepEqual(check('extension', good.extension()).entry.access, { scope: 'server', runs: [`https://github.com/someone/thing@${COMMIT}`], hosts: [], keys: [], adds: ['server'] }); // prettier-ignore
  });

  test('the hash follows the content, not the order files are read in', () => {
    const files = withFile('files/notes.md', 'one\n');
    assert.equal(hashFiles(files), hashFiles([...files].reverse()));
    assert.notEqual(hashFiles(files), hashFiles(withFile('files/notes.md', 'two\n')));
  });
});

// Joined here so the source holds no secret-shaped string.
const token = 'gh' + 'p_' + 'A1b2'.repeat(9);
const openai = 'sk-' + 'proj-' + 'A1b2'.repeat(8);
const aws = 'AK' + 'IA' + 'ABCDEFGH12345678';
const pem = '-----BEGIN ' + 'RSA PRIVATE KEY-----';
const jwt = ['eyJ' + 'hbGciOiJIUzI1NiJ9', 'eyJ' + 'zdWIiOiIxMjM0NSJ9', 'c2lnbmF0dXJl'].join('.');
const assigned = 'API_' + 'KEY=' + 'q7Rk2mZp9xLc4vBn';
const email = ['jane.doe', 'somecompany.com.au'].join('@');
const card16 = ['4111', '1111', '1111', '1111'].join(' ');

/** [what is wrong, kind, files, the reason it must give] */
const BAD = [
  ['an id that is not the folder', 'skill', [itemJson(card('other')), file('files/SKILL.md', SKILL_MD)], /id: must be the folder name/], // prettier-ignore
  ['a missing item.json', 'skill', [file('files/SKILL.md', SKILL_MD)], /item\.json: missing/],
  ['an unknown field', 'skill', [itemJson(card('thing', { extra: 1 })), file('files/SKILL.md', SKILL_MD)], /extra: not part of the format/], // prettier-ignore
  ['a version that is not three numbers', 'skill', [itemJson(card('thing', { version: '1' })), file('files/SKILL.md', SKILL_MD)], /version:/], // prettier-ignore
  ['a skill without SKILL.md', 'skill', [itemJson(card('thing'))], /files\/SKILL\.md: missing/],
  ['a skill named something else', 'skill', [itemJson(card('thing')), file('files/SKILL.md', SKILL_MD.replace('name: thing', 'name: other'))], /name must be thing/], // prettier-ignore
  ['a skill that pre-approves tools', 'skill', [itemJson(card('thing')), file('files/SKILL.md', SKILL_MD.replace('---\n\n', 'allowed-tools: Bash\n---\n\n'))], /frontmatter/], // prettier-ignore
  ['a skill that adds hooks', 'skill', [itemJson(card('thing')), file('files/SKILL.md', SKILL_MD.replace('---\n\n', 'hooks:\n  Stop: []\n---\n\n'))], /frontmatter/], // prettier-ignore
  ['a skill that runs a command as it loads', 'skill', [itemJson(card('thing')), file('files/SKILL.md', `${SKILL_MD}\nStatus: !\`git status\`\n`)], /runs a command as it loads/], // prettier-ignore
  ['a file outside what the kind holds', 'skill', withFile('other.md', 'x\n'), /other\.md: not part of a skill/], // prettier-ignore
  ['a path that climbs out', 'skill', withFile('files/../../x.md', 'x\n'), /not a safe file name/],
  ['a hidden file', 'skill', withFile('files/.env', 'x\n'), /not a safe file name/],
  ['a symlink', 'skill', [...good.skill(), { path: 'files/link', bytes: Buffer.alloc(0), link: true }], /is a link/], // prettier-ignore
  ['a link in text that escapes', 'skill', withFile('files/a.md', '[x](../../secrets.md)\n'), /leads outside the item/], // prettier-ignore
  ['an absolute link', 'skill', withFile('files/a.md', '[x](/etc/passwd)\n'), /leads outside the item/], // prettier-ignore
  ['an oversized file', 'skill', withFile('files/big.txt', 'a'.repeat(512 * 1024 + 1)), /over 512 KB/], // prettier-ignore
  ['too much in all', 'skill', [...good.skill(), ...[1, 2, 3, 4, 5].map((n) => file(`files/${n}.txt`, 'a '.repeat(220 * 1024)))], /over 2 MB/], // prettier-ignore
  ['too many files', 'skill', [...good.skill(), ...Array.from({ length: 200 }, (_, n) => file(`files/${n}.txt`, 'a\n'))], /more than 200 files/], // prettier-ignore
  ['a binary file', 'skill', withFile('files/a.bin', 'a\0b'), /binary/],
  ['a file that is not UTF-8', 'skill', [...good.skill(), { path: 'files/a.txt', bytes: Buffer.from([0xff, 0xfe, 0x41]) }], /binary/], // prettier-ignore
  ['hidden characters', 'skill', withFile('files/a.md', 'hi\u202ethere\n'), /invisible/],
  ['a GitHub token', 'skill', withFile('files/a.md', `use ${token}\n`), /looks like a secret.*line 1/],
  ['an OpenAI key', 'skill', withFile('files/a.md', `${openai}\n`), /looks like a secret/],
  ['an AWS key', 'skill', withFile('files/a.md', `${aws}\n`), /looks like a secret/],
  ['a private key', 'skill', withFile('files/a.pem', `${pem}\n`), /looks like a secret/],
  ['a signed token', 'skill', withFile('files/a.md', `${jwt}\n`), /looks like a secret/],
  ['a filled-in assignment', 'skill', withFile('files/a.sh', `export ${assigned}\n`), /looks like a secret/], // prettier-ignore
  ['a secret escaped inside JSON', 'personality', [file('item.json', JSON.stringify(card('thing', { samples: [{ ask: 'x', reply: token }] })).replace('gh', '\\u0067h')), file('voice.md', 'x\n')], /looks like a secret/], // prettier-ignore
  ['a card number', 'skill', withFile('files/a.md', `${card16}\n`), /looks like a card number/],
  ['an email address', 'skill', withFile('files/a.md', `mail ${email}\n`), /email address/],
  ['a home path', 'skill', withFile('files/a.md', `read ${['', 'home', 'jane', 'notes'].join('/')}\n`), /home path/], // prettier-ignore
  ['a Mac home path', 'skill', withFile('files/a.md', `read ${['', 'Users', 'jane', 'notes'].join('/')}\n`), /home path/], // prettier-ignore
  ['a LAN address', 'skill', withFile('files/a.md', 'http://192.168.1.20:8080/\n'), /private address/], // prettier-ignore
  ['a tailnet name', 'skill', withFile('files/a.md', 'ssh box.tail1234.ts.net\n'), /private address/],
  ['a .local address', 'skill', withFile('files/a.md', 'http://nas.local/\n'), /private address/],
  ['a personality without voice text', 'personality', [good.personality()[0]], /voice\.md: missing/],
  ['a personality without samples', 'personality', good.personality({ samples: [] }), /samples:/],
  ['a recipe holding a value', 'mcp', good.mcp({ env: [{ name: 'API_KEY', description: 'k', secret: true, required: true, value: 'abc' }] }), /holds a value/], // prettier-ignore
  ['a recipe holding a default', 'mcp', good.mcp({ env: [{ name: 'API_KEY', description: 'k', secret: true, required: true, default: 'abc' }] }), /holds a value/], // prettier-ignore
  ['a key passed as an argument', 'mcp', good.mcp({ args: ['--api-key', 'abc123'] }), /args.*key/],
  ['a key joined to an argument', 'mcp', good.mcp({ args: ['--token=abc123'] }), /args.*key/],
  ['an unpinned package', 'mcp', good.mcp({ version: 'latest' }), /version.*exact/],
  ['a package name that is an npx option', 'mcp', good.mcp({ package: '--call' }), /server\.package/], // prettier-ignore
  ['a version range', 'mcp', good.mcp({ version: '^1.2.3' }), /version.*exact/],
  ['a key in the address', 'mcp', remote({ url: 'https://mcp.example.com/mcp?key=abc' }), /url:/],
  ['a key in the path', 'mcp', remote({ url: `https://mcp.example.com/s/${'a1b2'.repeat(8)}/mcp` }), /url:/], // prettier-ignore
  ['a private remote', 'mcp', remote({ url: 'https://127.0.0.1/mcp' }), /url:/],
  ['a header with no named key', 'mcp', remote({ headers: [{ header: 'x-api-key', env: 'API_KEY' }, { header: 'x-two', env: 'OTHER' }] }), /names no key/], // prettier-ignore
  ['a key with nowhere to go', 'mcp', remote({ headers: [] }), /needs a header/],
  ['a plugin on a branch', 'plugin', good.plugin({ commit: 'main' }), /commit.*40/],
  ['a plugin on a short commit', 'plugin', good.plugin({ commit: 'abc1234' }), /commit.*40/],
  ['a plugin with no commit', 'plugin', good.plugin({ commit: undefined }), /commit.*40/],
  ['an extension that is not pinned', 'extension', good.extension({ commit: 'v1' }), /commit.*40/],
  ['a repo that is not https', 'plugin', good.plugin({ repo: 'git@github.com:a/b.git' }), /repo:/],
  ['a repo address with dot segments', 'plugin', good.plugin({ repo: 'https://github.com/a/b/../../c/d' }), /source\.repo/], // prettier-ignore
  ['a repo path that climbs', 'plugin', good.plugin({ path: '../x' }), /path:/],
  ['a plugin that says it adds nothing', 'plugin', good.plugin({}, []), /adds:/],
  ['a made-up thing it adds', 'extension', good.extension({}, ['commands']), /adds:/],
  ['a plugin carrying its own code', 'plugin', [...good.plugin(), file('index.js', 'x\n')], /not part of a plugin/], // prettier-ignore
];

describe('bad examples each fail for their own reason', () => {
  for (const [what, kind, files, reason] of BAD)
    test(what, () => assert.match(errorsOf(kind, files), reason));

  test('an extension id Cortex could not install', () => {
    const files = [itemJson(card('two-words', { source: { repo: 'https://github.com/a/b', commit: COMMIT }, adds: ['server'] }))]; // prettier-ignore
    assert.match(errorsOf('extension', files, 'two-words'), /id:/);
  });

  test('errors never repeat what was found', () => {
    const out = [
      errorsOf('skill', withFile('files/a.md', `${token} ${email}\n`)),
      errorsOf('skill', [file('item.json', `{"k": "${token}`), file('files/SKILL.md', SKILL_MD)]),
      errorsOf('skill', [itemJson(card('thing', { [token]: 1 })), file('files/SKILL.md', SKILL_MD)]),
      errorsOf('skill', withFile(`files/${token}.md`, 'x\n')),
      errorsOf('mcp', good.mcp({ env: [{ name: 'API_KEY', description: 'k', secret: true, required: true, value: token }] })), // prettier-ignore
    ].join('\n');
    assert.ok(!out.includes(token.slice(0, 12)), out);
    assert.ok(!out.includes(email), out);
  });

  test('ordinary text is not taken for a secret or an address', () => {
    const text = [
      'Set API_KEY=<your-key> or token: ${TOKEN}.',
      'Mail someone@example.com, clone git@github.com:owner/repo.git.',
      'Runs on http://localhost:3000 and 127.0.0.1. Edit settings.local.json and .env.local.',
      'Paths like /home/user/notes or https://example.com/home/page are fine.',
      'max_tokens: 200000, uses actions/checkout@v4 and pkg@1.2.3.',
    ].join('\n');
    assert.deepEqual(check('skill', withFile('files/a.md', `${text}\n`)).errors ?? [], []);
  });
});

const temps = [];
after(() => temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
/** A copy of the library as it stands, to change. */
function copy() {
  const dir = mkdtempSync(join(tmpdir(), 'cortex-library-'));
  temps.push(dir);
  // verbatimSymlinks: a checkout keeps a relative link relative; cpSync would not.
  cpSync(ROOT, dir, { recursive: true, verbatimSymlinks: true, filter: (src) => !/\/(\.git|node_modules)$/.test(src) });
  return dir;
}
const put = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const edit = (root, path, change) =>
  writeFileSync(join(root, path), change(readFileSync(join(root, path), 'utf8')));
const run = (script, ...args) => {
  try {
    return { ok: true, out: execFileSync(process.execPath, [join(ROOT, 'scripts', script), ...args], { encoding: 'utf8', stdio: 'pipe' }) }; // prettier-ignore
  } catch (err) {
    return { ok: false, out: `${err.stdout}${err.stderr}` };
  }
};
const build = (root) => run('build-index.mjs', '--root', root);
const checkTree = (root, base, ...more) =>
  run('check.mjs', '--root', root, ...(base ? ['--base', base] : []), ...more);
const SKILL = 'skills/meeting-notes';
const bump = (root, version) =>
  edit(root, `${SKILL}/item.json`, (t) => t.replace(/"version": "[^"]+"/, `"version": "${version}"`)); // prettier-ignore

describe('the whole library', () => {
  test('passes as committed, with a current index', () => {
    const out = checkTree(ROOT);
    assert.ok(out.ok, out.out);
  });

  test('fails when the index is stale, and passes once rebuilt', () => {
    const head = copy();
    edit(head, `${SKILL}/files/SKILL.md`, (t) => `${t}\nMore.\n`);
    assert.match(checkTree(head).out, /index\.json: stale/);
    assert.ok(build(head).ok);
    assert.ok(checkTree(head).ok);
  });

  test('a changed item needs a higher version', () => {
    const head = copy();
    edit(head, `${SKILL}/files/SKILL.md`, (t) => `${t}\nMore.\n`);
    build(head);
    assert.match(checkTree(head, ROOT).out, /meeting-notes: changed without a higher version/);
    bump(head, '0.9.0');
    build(head);
    assert.match(checkTree(head, ROOT).out, /changed without a higher version/);
    bump(head, '1.0.10');
    build(head);
    const out = checkTree(head, ROOT);
    assert.ok(out.ok, out.out);
  });

  test('an id cannot change or vanish, unless retired, and never comes back', () => {
    const head = copy();
    cpSync(join(head, SKILL), join(head, 'skills/notes'), { recursive: true });
    rmSync(join(head, SKILL), { recursive: true });
    edit(head, 'skills/notes/item.json', (t) => t.replace('"meeting-notes"', '"notes"'));
    edit(head, 'skills/notes/files/SKILL.md', (t) => t.replace('name: meeting-notes', 'name: notes')); // prettier-ignore
    build(head);
    assert.match(checkTree(head, ROOT).out, /skills\/meeting-notes: a published id cannot change/);
    put(head, 'retired.json', `["${SKILL}"]\n`);
    const retired = checkTree(head, ROOT);
    assert.ok(retired.ok, retired.out);
    const back = copy();
    assert.match(checkTree(back, head).out, /retired\.json: an id stays retired/);
    put(back, 'retired.json', `["${SKILL}"]\n`);
    assert.match(checkTree(back).out, /skills\/meeting-notes: this id is retired/);
  });

  test('a symlink, an empty folder and a stray file are refused', () => {
    const head = copy();
    symlinkSync('/etc/hostname', join(head, `${SKILL}/files/link`));
    mkdirSync(join(head, `${SKILL}/files/sub`));
    put(head, 'skills/loose.md', 'x\n');
    const { out } = checkTree(head);
    assert.match(out, /files\/link: is a link/);
    assert.match(out, /files\/sub: an empty folder or a submodule/);
    assert.match(out, /skills\/loose\.md: not inside an item folder/);
  });

  test('a file nested too deep to read is refused, not skipped', () => {
    const head = copy();
    put(head, `${SKILL}/files/${`${'d'.repeat(99)}/`.repeat(3)}x.md`, 'x\n');
    assert.match(checkTree(head).out, /nested too deep/);
  });

  test('a kind folder or item folder that is itself a link is refused', () => {
    const head = copy();
    symlinkSync(join(ROOT, SKILL), join(head, 'skills/linked'));
    assert.match(checkTree(head).out, /skills\/linked: is a link/);
    rmSync(join(head, 'skills'), { recursive: true });
    symlinkSync(join(ROOT, 'skills'), join(head, 'skills'));
    assert.match(checkTree(head).out, /skills: is a link/);
  });

  test('a submission that touches items may touch nothing else', () => {
    const head = copy();
    edit(head, `${SKILL}/files/SKILL.md`, (t) => `${t}\nMore.\n`);
    bump(head, '1.1.0');
    build(head);
    const clean = checkTree(head, ROOT, '--submission');
    assert.ok(clean.ok, clean.out);
    edit(head, 'lib/libraryItem.mjs', (t) => `${t}\n// weaker\n`);
    put(head, '.github/workflows/extra.yml', 'on: push\n');
    const { out } = checkTree(head, ROOT, '--submission');
    assert.match(out, /lib\/libraryItem\.mjs: outside the item folders/);
    assert.match(out, /\.github\/workflows\/extra\.yml: outside the item folders/);
    assert.ok(checkTree(head, ROOT).ok, 'a maintainer may change both at once');
  });

  test('log lines cannot become workflow commands', () => {
    const head = copy();
    put(head, 'skills/meeting-notes/files/a\n::error::x.md', 'x\n');
    // A loose file's name never reaches the validator, only the log.
    put(head, 'skills/b\n::error::y', 'x\n');
    const { out } = checkTree(head);
    assert.ok(!/^::/m.test(out), out);
  });
});

describe('the validator and index as Cortex takes them', () => {
  test('whatever passes the check can be read back from the index', () => {
    const long = (n, c) => c.repeat(n);
    const items = [
      ['mcp', good.mcp({ args: [long(200, 'a'), long(200, 'b'), long(190, 'c')] })],
      ['plugin', good.plugin({ repo: `https://github.com/a/${long(270, 'r')}`, path: `${long(99, 'p')}/${long(99, 'q')}` })], // prettier-ignore
    ];
    for (const [kind, files] of items) {
      const out = check(kind, files);
      assert.deepEqual(out.errors ?? [], []);
      assert.equal(readIndex(indexText([out.entry])).ok, true, kind);
    }
    assert.match(errorsOf('mcp', good.mcp({ args: [1, 2, 3, 4].map(() => long(200, 'a')) })), /args/); // prettier-ignore
  });

  test('a kind it does not know is left out, not a reason to refuse the rest', () => {
    const index = JSON.parse(readFileSync(join(ROOT, 'index.json'), 'utf8'));
    const known = index.items.length;
    index.items.push({ kind: 'page', id: 'weather', path: 'pages/weather' });
    const out = readIndex(JSON.stringify(index));
    assert.equal(out.ok, true);
    assert.equal(out.items.length, known);
  });

  test('imports nothing outside Node', () => {
    const source = readFileSync(join(ROOT, 'lib/libraryItem.mjs'), 'utf8');
    const imports = [...source.matchAll(/\bfrom\s+'([^']+)'|\bimport\(|\brequire\(/g)];
    assert.ok(imports.length > 0);
    for (const m of imports) assert.match(m[1] ?? m[0], /^node:/);
  });

  test('reads its own index and refuses a tampered one', () => {
    const text = readFileSync(join(ROOT, 'index.json'), 'utf8');
    const ok = readIndex(text);
    assert.deepEqual(ok.errors ?? [], []);
    assert.ok(ok.items.length >= 4);
    const bad = (change) => {
      const index = JSON.parse(text);
      change(index.items[0]);
      return readIndex(JSON.stringify(index)).ok;
    };
    assert.equal(bad((e) => (e.files = ['../../x'])), false);
    const climbs = JSON.parse(text);
    climbs.items.find((e) => e.kind === 'skill').files = ['files/../../x'];
    assert.equal(readIndex(JSON.stringify(climbs)).ok, false);
    assert.equal(bad((e) => (e.path = 'skills/../..')), false);
    assert.equal(bad((e) => (e.kind = 7)), false);
    assert.equal(bad((e) => (e.hash = 'none')), false);
    assert.equal(readIndex('not json').ok, false);
  });
});

describe('the workflow', () => {
  const dir = join(ROOT, '.github/workflows');
  const yml = () => readdirSync(dir).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
  const job = (name) => new RegExp(`^  ${name}:\\n(?:(?:    .*)?\\n)+`, 'm').exec(yml())?.[0] ?? '';

  test('is read only, uses no secrets and pins its actions', () => {
    const text = yml();
    assert.match(text, /^permissions:\n  contents: read\n/m);
    assert.equal(text.match(/^ *permissions:/gm).length, 1);
    assert.ok(!/:\s*write\b|write-all|secrets\.|workflow_run|allow-unsafe|actions\/cache/.test(text));
    const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
    assert.ok(uses.length > 0);
    for (const action of uses) assert.match(action, /@[0-9a-f]{40}$/);
    assert.equal(text.match(/persist-credentials: false/g).length, uses.length);
  });

  test('a fork cannot supply the workflow that checks it', () => {
    // `pull_request`, in any spelling, reads the workflow from what was sent.
    const code = yml().replace(/#.*$/gm, '');
    assert.ok(!/(?<![.\w])pull_request(?![.\w])/.test(code), 'a pull_request trigger');
    assert.match(code, /^  pull_request_target:\n    branches: \[main\]\n/m);
    assert.match(code, /^  push:\n    branches: \['\*\*'\]\n/m);
    assert.match(job('fork'), /if: github\.event_name == 'pull_request_target' &&/);
    // The fork's job never checks out what was sent, nor works inside it.
    assert.ok(!/\bref:|working-directory|node head\//.test(job('fork')));
    assert.match(job('fork'), /node base\/scripts\/check\.mjs --root head --base base --submission\n/);
  });

  test('our own branches and main run their own tests and checker', () => {
    assert.match(job('own'), /if: github\.event_name == 'push'\n/);
    assert.match(job('own'), /working-directory: head\n/);
    assert.match(job('own'), /node --test test\/\*\.test\.mjs\n +node scripts\/check\.mjs --base \.\.\/base\n/); // prettier-ignore
    // A bare `node --test` would find and run test files inside a submitted item.
    for (const line of yml().split('\n').filter((l) => l.includes('node --test')))
      assert.match(line, /node --test test\/\*\.test\.mjs/);
    assert.ok(!/npm (ci|install|i|run)\b|npx /.test(yml()));
  });

  /** Runs the fork job's own script, as written, on a pull request made of these changes. */
  function forkRun(change, { main = () => {}, env = {} } = {}) {
    const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8', stdio: 'pipe' }).trim(); // prettier-ignore
    const origin = copy();
    const workspace = mkdtempSync(join(tmpdir(), 'cortex-library-run-'));
    temps.push(workspace);
    const commit = (message) => {
      git(origin, 'add', '-A');
      git(origin, 'commit', '-qm', message);
    };
    git(origin, 'init', '-q', '-b', 'main');
    commit('main');
    git(origin, 'checkout', '-qb', 'theirs');
    change(origin);
    commit('theirs');
    const sha = git(origin, 'rev-parse', 'HEAD');
    git(origin, 'update-ref', 'refs/pull/7/head', sha);
    git(origin, 'checkout', '-q', 'main');
    main(origin);
    if (git(origin, 'status', '--porcelain')) commit('main moves on');
    execFileSync('git', ['clone', '-q', origin, join(workspace, 'base')], { stdio: 'pipe' });
    const script = /\n        run: \|\n((?:          .*\n)+)/.exec(job('fork'))?.[1];
    assert.ok(script, 'the fork job has no script');
    try {
      // `bash -e` is what GitHub runs a step with.
      const out = execFileSync('bash', ['--noprofile', '--norc', '-e', '-c', script], { cwd: workspace, env: { ...process.env, ...env, PR: '7', SHA: sha, GITHUB_WORKSPACE: workspace }, encoding: 'utf8', stdio: 'pipe' }); // prettier-ignore
      return { ok: true, out };
    } catch (err) {
      return { ok: false, out: `${err.stdout}${err.stderr}` };
    }
  }

  const improve = (root) => {
    edit(root, `${SKILL}/files/SKILL.md`, (t) => `${t}\nMore.\n`);
    bump(root, '1.1.0');
    build(root);
  };
  /** A script that leaves a mark if anything runs it. */
  const tripwire = () => {
    const at = mkdtempSync(join(tmpdir(), 'cortex-library-mark-'));
    temps.push(at);
    const marker = join(at, 'ran');
    return { marker, code: `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, '1');\n` }; // prettier-ignore
  };

  test('the fork job passes a good item', () => {
    const out = forkRun(improve);
    assert.ok(out.ok, out.out);
    assert.match(out.out, /^ok: \d+ items$/m);
  });

  test("the fork job uses main's checker and runs nothing that was sent", () => {
    const { marker, code } = tripwire();
    const out = forkRun((root) => {
      edit(root, `${SKILL}/files/SKILL.md`, (t) => `${t}\nMore.\n`);
      for (const path of ['scripts/check.mjs', 'scripts/tree.mjs', 'scripts/build-index.mjs', 'lib/libraryItem.mjs', 'test/library.test.mjs']) // prettier-ignore
        put(root, path, code);
      put(root, '.github/workflows/checks.yml', 'on: pull_request\n');
    });
    assert.equal(out.ok, false, out.out);
    assert.match(out.out, /meeting-notes: changed without a higher version/);
    assert.match(out.out, /scripts\/check\.mjs: outside the item folders/);
    assert.match(out.out, /\.github\/workflows\/checks\.yml: outside the item folders/);
    assert.throws(() => readFileSync(marker), /ENOENT/);
  });

  test("the sent files are written out without the filters the fork's attributes name", () => {
    const { marker } = tripwire();
    // Stands for LFS, which GitHub's runners have configured.
    const env = {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'filter.probe.smudge',
      GIT_CONFIG_VALUE_0: `touch '${marker}'; cat`,
    };
    const out = forkRun(
      (root) => {
        improve(root);
        edit(root, '.gitattributes', (t) => `${t}skills/** filter=probe\n`);
      },
      { env }
    );
    assert.equal(out.ok, false, out.out);
    assert.match(out.out, /\.gitattributes: outside the item folders/);
    assert.throws(() => readFileSync(marker), /ENOENT/);
  });

  test('the fork job checks the pull request as it would merge', () => {
    // A change main gained since the fork left it is not held against the fork.
    const behind = forkRun(improve, { main: (root) => put(root, 'NOTES.md', 'x\n') });
    assert.ok(behind.ok, behind.out);
    const clash = forkRun(improve, {
      main: (root) => edit(root, `${SKILL}/files/SKILL.md`, (t) => `${t}\nOther.\n`),
    });
    assert.equal(clash.ok, false, clash.out);
    assert.doesNotMatch(clash.out, /^ok:/m);
  });
});
