// The house rules of CLAUDE.md that a script can check. Reads files only: no server, no browser, no network.
// A test that fails here names the rule and what to do. An exception goes on the list beside its rule, with the reason.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const kept = new Map(); // most files are looked at by more than one rule
const bytes = (f) => { if (!kept.has(f)) kept.set(f, fs.readFileSync(path.join(ROOT, f))); return kept.get(f); };
const read = (f) => bytes(f).toString('utf8').replace(/\r\n/g, '\n');
// Every file under a folder, named from the project root with forward slashes on every system.
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .filter((e) => !e.name.startsWith('.'))
  .flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.isFile() ? [`${dir}/${e.name}`] : []));
const lineOf = (text, at) => text.slice(0, at).split('\n').length;
const none = (found, rule) => assert.ok(!found.length, `${rule}\nFound:\n  ${found.join('\n  ')}`);

test('zero npm dependencies and no build step', () => {
  const pkg = JSON.parse(read('package.json'));
  const found = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
    .flatMap((k) => Object.keys(pkg[k] || {}).map((name) => `${k}: ${name}`));
  found.push(...Object.keys(pkg.scripts || {}).filter((s) => /^(pre|post)?build(?![a-z])/i.test(s)).map((s) => `scripts: ${s}`));
  none(found, 'Rule: package.json has no dependencies of any kind and no build script. Use what Node and the browser have, or vendor the file under public/vendor/ and list it in docs/ASSETS.md.');
});

test('CLAUDE.md stays under 5 KB', () => {
  const size = Buffer.byteLength(read('CLAUDE.md'));
  assert.ok(size < 5 * 1024, `Rule: CLAUDE.md is under 5 KB (5120 bytes), it is ${size}. Every session and every worker loads it: move details to docs/NOTES.md.`);
});

test('no em dashes in the page, the server, the README or CLAUDE.md', () => {
  const DASH = /\u2014|&mdash;|&#8212;|&#x2014;/i;
  // Third-party files (docs/ASSETS.md) keep their own text. The escape \u2014 is allowed: the server uses it to take dashes out.
  const files = ['public', 'server', 'bin'].flatMap(walk).filter((f) => !/^public\/(vendor|assets)\//.test(f)).concat('README.md', 'CLAUDE.md');
  const found = [];
  for (const f of files) {
    const text = read(f);
    if (!DASH.test(text) || text.includes('\0')) continue; // clean, or a picture
    text.split('\n').forEach((l, i) => { if (DASH.test(l)) found.push(`${f}:${i + 1}`); });
  }
  none(found, 'Rule: no em dashes. Use a comma, a colon, brackets or two sentences.');
});

test('the sheets never import app.js', () => {
  const list = /Sheets are separate modules[^:]*:([^.]*)\./.exec(read('CLAUDE.md'));
  assert.ok(list, 'This test reads the names of the sheets from CLAUDE.md ("Sheets are separate modules ...: a, b, c."). Keep that sentence, or change this test with it.');
  const found = list[1].split(',').map((s) => `public/${s.trim()}.js`)
    .filter((f) => /(?:\bfrom|\bimport)\s*\(?\s*(?:\/\*.*?\*\/\s*)?(['"`])(?:[^'"`\n]*\/)?app\.js(?:[?#][^'"`\n]*)?\1/.test(read(f)));
  none(found, 'Rule: a sheet is a separate module and never imports app.js (nor with import()). Read window.factory when you need it instead.');
});

// The server's code without its whole-line comments (line numbers stay the same).
const serverCode = () => walk('server').filter((f) => f.endsWith('.js')).map((f) => [f, read(f).replace(/^[ \t]*\/\/.*/gm, '')]);
// The top-level statement a place in the code belongs to: the function's or constant's name, or the start of the line.
function ownerOf(text, at) {
  const lines = text.slice(0, text.indexOf('\n', at) >>> 0).split('\n').slice(0, lineOf(text, at));
  const top = lines.reverse().find((l) => /^[^\s})\]/*]/.test(l)) || '';
  const m = /^(?:async\s+)?function\s*\*?\s*(\w+)|^(?:const|let|var)\s+(\w+)/.exec(top);
  return m ? m[1] || m[2] : top.slice(0, 60);
}
// Matches of `re` in server/ outside the places in `allowed` ("file owner" or "file owner first-argument": why).
function outside(re, allowed, only = () => true) {
  return serverCode().flatMap(([f, text]) => [...text.matchAll(re)].filter((m) => only(m[0])).flatMap((m) => {
    const owner = ownerOf(text, m.index), arg = (/\(\s*([\w.]*)/.exec(m[0]) || [])[1];
    return allowed[`${f} ${owner}`] || allowed[`${f} ${owner} ${arg}`] ? [] : [`${f}:${lineOf(text, m.index)} in ${owner}`];
  }));
}

test('a shift is written to only through writeTurn()', () => {
  const found = outside(/\bstdin\s*\??\.\s*(?:write|end)\s*\(\s*(?!\s|\))|\bpipe(?:line)?\s*\([^;]*?\bstdin\b/g, {
    'server/index.js writeTurn': 'the one place',
    'server/index.js askCount': 'no user line: a question to the program itself, which starts no turn and gets no `result`',
    'server/index.js nextName': 'not a shift: the short helper process that names one, asked once',
  });
  none(found, "Rule: a user line to a shift goes through writeTurn() (server/index.js). It counts the turn and stops the idle timer: a line written past it lets the shift close in the middle of its work.");
});

test('JSON state files are written only through writeJSONAtomic()', () => {
  const state = [...read('server/index.js').matchAll(/^const (\w+) = path\.join\([^;\n]*\.json'\);/gm)].map((m) => m[1]);
  assert.ok(state.length, "This test finds the state files by lines like: const INDEX = path.join(JOBS, 'index.json'); in server/index.js. Keep that form, or change this test with it.");
  const json = new RegExp(`JSON\\.stringify|\\.json\\b|\\b(?:${state.join('|')})\\b|^(?:writeJSONSync|flushSync)`);
  const found = outside(/\b(?:(?:writeFile|appendFile|copyFile|rename)(?:Sync)?|createWriteStream|writeJSONSync|flushSync)\s*\([^;]*/g, {
    'server/index.js writeJSONAtomic': 'the one place',
    'server/index.js writeJSONSync': 'the same write and rename, without waiting, for the two below',
    'server/index.js flushSync': 'writeJSONSync that logs a failure',
    'server/index.js saveAll': 'the last save while the server stops: nothing asynchronous would finish',
    'server/index.js ownWhenAlone CREW': 'the first crew.json, before anybody can change the crew',
    'server/index.js runReal ap': 'agents.json: written once for one shift before it starts, no state',
    'server/index.js runReal hp': 'hooks.json: the same',
    'server/leftovers.js keep': 'leftovers.json: written by the launcher, which has no server, or by a server that closes, and at once, because it can be over at any moment; the same write and rename',
  }, (call) => json.test(call));
  none(found, 'Rule: a JSON state file is written with writeJSONAtomic(file, () => value) (server/index.js). A plain write can leave half a file after a crash, or fail when Windows has the file open.');
});

test('no private data in tracked files', (t) => {
  let files;
  try {
    if (!fs.existsSync(path.join(ROOT, '.git'))) return t.skip('installed without git: nothing is tracked here');
    files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }).split('\0').filter(Boolean);
  } catch (e) {
    if (process.env.CI) throw e; // there the check must never go missing quietly
    return t.skip(`git could not list the files: ${String(e.message).split('\n')[0]}`);
  }
  // Names that stand for anybody in a home path, and addresses that belong to nobody.
  const ANYBODY = /^(first|someone|somebody|you|yourname|me|user|username|name|example|public|runner)$/i;
  const NOBODY = /^(git|no-?reply)@|@users\.noreply\.github\.com$|[@.]example(\.(com|org|net))?$|\.(test|invalid|png|jpe?g|webp|svg|js|css)$/i;
  const KINDS = [
    ['a Windows home path', /\b[a-z]:[\\/]+users[\\/]+(\w[\w.-]*\w)/gi, ANYBODY],
    ['a home path', /(?<![\w.-])(?:\/mnt)?(?:\/[a-z])?\/(?:Users|home)\/(\w[\w.-]*\w)|-Users-(\w+)/g, ANYBODY], // and C--Users-name, as Claude Code names its folders
    ['an email address', /@(?<=([\w.%+-]+@))([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})\b/gi, NOBODY], // starts at the @: ten times faster
    ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})/g],
    ['an Anthropic key', /\bsk-ant-[\w-]{20,}/g],
    ['an AWS key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
    ['an AWS secret', /aws_secret_access_key\W{1,5}[a-z0-9/+]{40}/gi],
    ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ];
  const KNOWN = {
    'public/vendor/addons/libs/meshopt_decoder.module.js an email address': "the author's own copyright line, which the licence says to keep",
  };
  const found = files.filter((f) => /^data\//i.test(f)).map((f) => `${f}: data/ is private and must not be tracked`);
  for (const f of files) {
    let text;
    try { text = bytes(f).toString('latin1'); } catch { continue; } // deleted but not committed yet, or a submodule
    const binary = text.includes('\0');
    for (const [kind, re, fine] of KINDS) {
      if (KNOWN[`${f} ${kind}`] || (binary && kind === 'an email address')) continue; // noise in a picture looks like an address
      // Only the file, the line and the kind are named: a found secret must not be printed again in a public log.
      for (const m of text.matchAll(re)) if (!fine || !fine.test(m.slice(1).filter(Boolean).join(''))) found.push(`${f}:${lineOf(text, m.index)} ${kind}`);
    }
  }
  none(found, 'Rule: the repo is public, so no personal data, real home paths, keys or shift data in it. Take it out (and make a new key if one was committed: the old one stays in the history). In an example use C:\\Users\\someone or someone@example.com.');
});

test('every file in public/vendor and public/assets is in docs/ASSETS.md', () => {
  // On one line there: the file's folder, and its name without the ending. `x_c.webp`, `_n` counts for x_n; a-{b,c} for a-b and a-c.
  const lines = read('docs/ASSETS.md').split('\n').map((l) => l.replace(/([\w-]*)\{([\w,-]+)\}([\w-]*)/g, (_, a, mid, z) => mid.split(',').map((x) => a + x + z).join(' ')));
  const words = (l) => l.split(/[^\w.-]+/).flatMap((w) => [w, w.replace(/\.\w+$/, ''), w.replace(/(_[a-z])?\.\w+$/, '')]);
  const found = ['public/vendor', 'public/assets'].flatMap(walk).filter((f) => {
    const [, dir, name] = /^(.*\/)([^/]*)$/.exec(f);
    if (/^(LICENSE\.txt|CREDITS\.md|README\.md)$/.test(name)) return false; // these are the credits themselves
    const stem = name.replace(/\.[^.]*$/, '').replace(/_[a-z]$/, '');
    return !lines.some((l) => l.includes(dir) && words(l).includes(stem));
  });
  none(found, 'Rule: every third-party file is listed in docs/ASSETS.md. Add a row with its path, source, author, licence and what was changed (only CC0, MIT, OFL, or CC-BY with attribution).');
});
