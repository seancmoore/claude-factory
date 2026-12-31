// The GitHub rules of a repo, kept as files: .github/rulesets/*.json next to this script, and SETTINGS below. Works on the
// repo of the folder you run it in, through the `gh` command. Exit 0: as in the files. 1: differences or refused. 2: could not tell,
// or a write broke off: --apply is then half done, and the last lines name the write and say what to do.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

const DIR = new URL('../.github/rulesets/', import.meta.url);
const TRIAL = 'main (trial)';
const USAGE = `node scripts/github-rules.mjs --check                  show what differs on GitHub, change nothing
                              --apply --yes          create or update the rules and settings as in the files
                              --trial <branch> --yes put the rules of main on a scratch branch that exists
                              --remove-trial         take the trial rules away again
A full --check needs admin access to the repo: GitHub hides the bypass list, the merge settings and the fork setting from others.`;

// The settings that belong to the rules but are not part of a ruleset. The path comes after repos/OWNER/NAME.
const SETTINGS = [
  { name: 'pull requests', method: 'PATCH', path: '', want: { allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false, delete_branch_on_merge: true } },
  { name: 'workflows from forks', method: 'PUT', path: '/actions/permissions/fork-pr-contributor-approval', want: { approval_policy: 'all_external_contributors' } },
];

const callGh = (args, input) => execFileSync('gh', args, { input, encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 26, stdio: ['pipe', 'pipe', 'pipe'] });
export const readFiles = () => readdirSync(DIR).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(new URL(f, DIR), 'utf8')));

// GitHub needs a moment before it shows what was just written: read again this often, this many seconds apart.
const AGAIN = 5, PAUSE = 2;
const pause = (seconds) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, seconds * 1000);

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// GitHub fills in settings nobody asked for. Those that are off: off, empty and absent are the same thing. One it turns on belongs in the file.
const isOff = (v) => !v || (typeof v === 'object' && Object.values(v).every(isOff));
// One spelling for the same value: neither the order of a list nor that of the keys means anything here.
const spell = (v) => Array.isArray(v) ? `[${v.map(spell).sort().join(', ')}]`
  : isMap(v) ? `{${Object.keys(v).sort().map((k) => `${k}: ${spell(v[k])}`).join(', ')}}` : JSON.stringify(v);

function compare(want, live, at) {
  if (isOff(want) && isOff(live)) return [];
  if (live === undefined) return [`${at}: missing on GitHub`];
  if (want === undefined) return [`${at}: on GitHub, not in the file`];
  if (isMap(want) && isMap(live)) return [...new Set([...Object.keys(want), ...Object.keys(live)])].flatMap((k) => compare(want[k], live[k], `${at}, ${k}`));
  return spell(want) === spell(live) ? [] : [`${at}: file ${spell(want)}, GitHub ${spell(live)}`];
}

// `rule: true` keeps a rule without settings from counting as off.
const shape = (r) => ({
  target: r.target, enforcement: r.enforcement, bypass_actors: r.bypass_actors, conditions: r.conditions,
  rules: Object.fromEntries((r.rules || []).map((x) => [x.type, { rule: true, ...x.parameters }])),
});

/** Every difference between the files and the rulesets on GitHub, one line each. */
export function differences(files, live) {
  const out = files.flatMap((want) => {
    const got = live.find((r) => r.name === want.name);
    if (!got) return [`"${want.name}": missing on GitHub`];
    // GitHub leaves the list out for a login without enough access. Not seen is not the same as empty.
    return compare(shape(want), shape({ ...got, bypass_actors: got.bypass_actors ?? 'hidden from this login' }), `"${want.name}"`);
  });
  return [...out, ...live.filter((r) => !files.some((f) => f.name === r.name)).map((r) => `"${r.name}": on GitHub, not in the files`)];
}

export function run(argv, { gh = callGh, files = readFiles(), log = console.log, sleep = pause } = {}) {
  const yes = argv.includes('--yes');
  const [mode, branch, ...more] = argv.filter((a) => a !== '--yes');
  const words = mode === '--trial' ? 2 : 1;
  if (!['--check', '--apply', '--trial', '--remove-trial'].includes(mode) || more.length || argv.length - yes !== words) return log(USAGE), 2;
  if (mode === '--trial' && !/^[\w][\w./-]*$/.test(branch)) return log(`Refused: "${branch}" is not a plain branch name.`), 1;
  if ((mode === '--apply' || mode === '--trial') && !yes) return log(`Refused: ${mode} changes the settings on GitHub. Add --yes if the owner agreed.`), 1;

  let writing = '', written = 0;
  try {
    const { nameWithOwner: repo, defaultBranchRef } = JSON.parse(gh(['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef']));
    const main = defaultBranchRef.name, base = `repos/${repo}/rulesets`;
    const get = (path) => JSON.parse(gh(['api', path]));
    const send = (name, method, path, body) => {
      writing = name;
      gh(['api', '-X', method, path, ...(body ? ['--input', '-'] : [])], body && JSON.stringify(body));
      writing = '', written++;
      log(`${{ POST: 'Created', DELETE: 'Removed' }[method] || 'Set'} "${name}"`);
    };
    const list = () => get(`${base}?includes_parents=false&per_page=100`);
    const put = (want, old) => old ? send(want.name, 'PUT', `${base}/${old.id}`, want) : send(want.name, 'POST', base, want);
    const look = (wanted, settings, only, found) => {
      found.push(...differences(wanted, list().filter(only).map((r) => get(`${base}/${r.id}`))));
      for (const { name, path, want } of settings) {
        const live = get(`repos/${repo}${path}`);
        const wrong = Object.keys(want).filter((k) => live[k] !== want[k]);
        found.push(...wrong.map((k) => `${name}, ${k}: wanted ${spell(want[k])}, GitHub ${live[k] == null ? 'hides it from this login' : spell(live[k])}`));
      }
    };
    // Always read back from GitHub: what was sent proves nothing. After a write a difference or a failed read counts only if it stays.
    const check = (wanted, { settings = SETTINGS, only = () => true, again = 0 } = {}) => {
      let found, failed;
      for (let left = again; ; left--) {
        found = [], failed = null;
        try { look(wanted, settings, only, found); } catch (e) { failed = e; } // without access the settings end in an error
        if (!left || !(failed || found.length)) break;
        sleep(PAUSE);
      }
      found.forEach((line) => log(line));
      if (failed) throw failed;
      log(found.length ? `${repo}: ${found.length} difference(s)${again ? `, still there after ${again * PAUSE} seconds` : ''}` : `${repo}: GitHub has everything as in the files (${wanted.map((f) => f.name).join(', ')})`);
      return found.length ? 1 : 0;
    };

    if (mode === '--check') return check(files);
    const live = list(), trial = live.find((r) => r.name === TRIAL);
    if (mode !== '--remove-trial') {
      // A required check that never runs, with nobody on the bypass list, locks everybody out of merging.
      const ran = get(`repos/${repo}/commits/heads/${main}/check-runs?per_page=100`).check_runs;
      const needed = files.flatMap((f) => f.rules).flatMap((r) => r.parameters?.required_status_checks ?? []);
      const missing = needed.filter((c) => !ran.some((r) => r.name === c.context && r.app.id === c.integration_id));
      for (const c of missing) log(`Refused: the required check "${c.context}" of app ${c.integration_id} is not on the newest commit of ${main}, so nobody could merge any more. First merge the CI change that brings a check with exactly this name and let it run on ${main}, or correct .github/rulesets.`);
      if (missing.length) return 1;
    }
    if (mode === '--apply') {
      log(`${repo} today, before anything is written:`);
      check(files);
      for (const { name, method, path, want } of SETTINGS) send(name, method, `repos/${repo}${path}`, want);
      for (const f of files) put(f, live.find((r) => r.name === f.name));
      return check(files, { again: AGAIN });
    }
    if (mode === '--remove-trial') return trial ? send(TRIAL, 'DELETE', `${base}/${trial.id}`) : log('There is no trial to remove'), 0;
    if (branch.toLowerCase() === main.toLowerCase()) return log(`Refused: ${main} is the real branch, a trial needs a scratch branch.`), 1;
    gh(['api', `repos/${repo}/branches/${encodeURIComponent(branch)}`]); // stops here when there is no such branch
    const want = { ...files.find((f) => f.name === 'main'), name: TRIAL, conditions: { ref_name: { include: [`refs/heads/${branch}`], exclude: [] } } };
    put(want, trial);
    return check([want], { settings: [], only: (r) => r.name === TRIAL, again: AGAIN });
  } catch (e) {
    log(`Could not finish: ${String(e.stderr || e.message).trim()}`);
    if (writing) log(`Failed while writing "${writing}": it may or may not be stored on GitHub. Nothing after it was written. Run --check, then ${argv.join(' ')} again.`);
    else if (written) log('Everything was written, but reading it back failed. Run --check to see whether GitHub has it.');
    return 2;
  }
}

if (basename(process.argv[1] || '') === 'github-rules.mjs') process.exitCode = run(process.argv.slice(2));
