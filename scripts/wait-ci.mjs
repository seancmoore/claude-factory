// Waits for the running checks of a pull request, then prints one line. Changes nothing, and judges nothing: that is merge-pr.mjs.
//   node scripts/wait-ci.mjs 34
// It always ends within 4 minutes, however slow GitHub is. Exit codes: 0 green. 1 red, or GitHub could not be read. 2 still running.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fromPR, sortChecks, toChecks } from './gate-rules.mjs';
import { flowOf, inRepo, oneLine, realGh, realSleep, reason, short, viewOf } from './merge-pr.mjs';

const LIMIT = 225; // seconds for everything
const PAUSE = 15;
const ONE_READING = 20; // seconds kept free for the last one
const ONE_LOG = 10; // with less than this left, no log is opened

/** The whole command. Everything from outside comes in through the second argument, so the tests can fake it. gh is not async. */
export async function run(argv, { gh: anyGh = realGh, sleep = realSleep, now = Date.now, log = console.log } = {}) {
  const say = (text) => log(oneLine(text));
  const [number, ...rest] = argv;
  if (!/^[1-9]\d*$/.test(number ?? '') || rest.length) { say('Usage: node scripts/wait-ci.mjs <number of the pull request>'); return 1; }
  const start = now();
  const left = () => LIMIT - (now() - start) / 1000;
  const inTime = (args) => anyGh(args, { timeout: Math.max(1, Math.floor(Math.min(60, left()) * 1000)) });
  let name = `#${number}`;
  let last; // what the reading before said, and its exit code
  let missingSince; // CI is listed, nothing runs, and still no `test`
  try {
    const { repo, gh } = inRepo(inTime);
    name = repo + name;
    let noteOnly;
    for (;;) {
      const pr = viewOf(number, 'headRefOid,baseRefName,isCrossRepository,mergeable,statusCheckRollup', gh);
      noteOnly ??= flowOf(pr.baseRefName, gh)?.noteOnly ?? [];
      const checks = toChecks(pr.statusCheckRollup);
      const { running, red, missing } = sortChecks(checks, noteOnly);
      const conflict = missing && pr.mergeable === 'CONFLICTING';
      // GitHub lists `test` only after the jobs it needs, so the minute starts when nothing runs any more.
      missingSince = missing && !running.length && checks.some((c) => c.workflow === 'CI') ? missingSince ?? now() : undefined;
      const noSuchJob = missingSince !== undefined && now() - missingSince >= 60_000;
      const ended = !running.length && (!missing || conflict || noSuchJob);

      const fork = pr.isCrossRepository !== false;
      const named = (list, more = () => '') => (fork && list.length ? [`${list.length} check(s), the names out of a fork are not shown`] : list.map((c, i) => fromPR(c.name + more(c, i))));
      const at = `${name} at ${short(pr.headRefOid)}`;
      const open = [...named(running), ...(missing ? ['`test` (not started)'] : [])].join(', ');
      const redLine = (names) => `Red: ${at}: ${names.join('; ')}${ended ? '' : `. Still running: ${open}`}`;
      last = red.length ? { code: 1, line: redLine(named(red)) } : { code: 2, line: `Still running: ${at}: ${open}` };
      if (!ended && left() > PAUSE + ONE_READING) { await sleep(PAUSE); continue; }

      const failed = named(red, (c, i) => (i < 5 && left() >= ONE_LOG ? testNameOf(c, gh) : ''));
      if (ended && conflict) failed.push('no CI, because it conflicts with its base');
      else if (ended && missing) failed.push('CI has no job `test`');
      if (failed.length) { say(redLine(failed)); return 1; }
      say(ended ? `Green: ${at}` : last.line);
      return ended ? 0 : 2;
    }
  } catch (error) {
    if (error.timedOut && last) { say(last.line); return last.code; }
    say(`Could not read GitHub for ${name}: ${reason(error)}`);
    return 1;
  }
}

function testNameOf({ url }, gh) {
  const job = url.match(/\/actions\/runs\/\d+\/job\/(\d+)/)?.[1];
  if (!job) return '';
  try { return firstFailure(gh(['api', `repos/{owner}/{repo}/actions/jobs/${job}/logs`])).replace(/^(?=.)/, ': '); } catch { return ''; }
}

/** The name of the first failed test in a job log, or ''. Knows node:test (`not ok 1 - x`, `✖ x (3ms)`) and pytest (`FAILED x`). */
export function firstFailure(log) {
  for (const raw of log.split('\n')) {
    const line = raw.replace(/^\uFEFF?\d{4}-\S+Z /, '').replace(/\x1b\[[\d;]*m/g, '').trimEnd();
    const name = line.match(/^\s*not ok \d+ - (.+)$/)?.[1] ?? line.match(/^\s*✖ (.+?)(?: \([\d.]+ms\))?$/)?.[1] ?? line.match(/^FAILED (\S+)/)?.[1];
    if (name && name !== 'failing tests:' && !/ # (?:SKIP|TODO)\b/i.test(name)) return name.slice(0, 120);
  }
  return '';
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await run(process.argv.slice(2));
