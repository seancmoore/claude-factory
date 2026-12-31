// How many reviews does a pull request need: 0, 1 or 2? Decided from its changed paths and size alone.
//   node scripts/review-tier.mjs 34     one line: the number and why (reads GitHub through gh, writes nothing)
// The lists are in .github/flow.json, always taken from the PR's BASE branch: a PR cannot lower its own bar.
// What is not known counts as the strict case: a path on no list, a missing flow.json, a fork that is gone.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string');
const text = (v) => typeof v === 'string';
const positive = (v) => Number.isFinite(v) && v > 0;
// Every key flow.json must have, and what its value looks like. A missing or misspelled list would open the rules in silence.
const SHAPE = {
  base: text, maxLines: positive, linesNotCounted: strings, noReview: strings, noReviewReleaseBranch: text, oneReview: strings,
  oneReviewUpToLines: (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(positive),
  alwaysTwoReviews: strings, testPaths: strings, forkMayNotTouch: strings,
};
const OPTIONAL = { noteOnly: strings };
// Without a flow.json: everything gets two reviews, and these limits hold.
const BUILT_IN = { maxLines: 400, forkMayNotTouch: ['.github/**', '.githooks/**', 'scripts/**', 'bin/**', '**/.claude/**', '**/.claude', 'package.json'] };

function wrongKeys(flow) {
  if (typeof flow !== 'object' || Array.isArray(flow)) return ['everything'];
  const known = { ...SHAPE, ...OPTIONAL };
  return [...Object.keys(SHAPE).filter((key) => !Object.hasOwn(flow, key)),
    ...Object.keys(flow).filter((key) => !key.startsWith('_') && !(Object.hasOwn(known, key) && known[key](flow[key])))];
}

const PICTURE_OR_FONT = /\.(png|jpe?g|gif|webp|ico|glb|woff2)$/i; // or a 3D model
const SHOWN = /^(docs|public)\//; // here a picture is only shown, never run
const EMPTY_FILE = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391'; // git's sha of no bytes at all
const ODD_NAME = /[^\x20-\x7e]|[\\~]/; // looks like another path, or is one on Windows (CLAUDE~1.MD)
const TEST_NAME = /\.test\.js$/;

// Globs: * is anything within one folder, ** anything at all, "**/" also no folder. Nothing else is special.
// anyCase is for the strict lists: on Windows and macOS PUBLIC/MD.JS lands on public/md.js.
export function matches(glob, path, anyCase = false) {
  const re = glob.replace(/\*\*\/|\*\*|\*|[^*]+/g, (part) =>
    ({ '**/': '(?:[^]*/)?', '**': '[^]*', '*': '[^/]*' })[part] ?? part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${re}$`, anyCase ? 'i' : '').test(path);
}

const onList = (list, path, anyCase) => (list || []).some((glob) => matches(glob, path, anyCase));
const linesOf = (files) => files.reduce((sum, f) => sum + f.additions + f.deletions, 0);
const namesOf = (f) => (f.previousPath && f.previousPath !== f.path ? [f.path, f.previousPath] : [f.path]);
// A worker reads what is printed here, and in a pull request from a fork a stranger picks the names: only what a plain path is made of,
// so no spaces either, 40 characters of it, in quotes. The number of reviews is worked out from the full names.
const fromFork = (p) => `"${p.slice(0, 40).replace(/[^\w./+-]/g, '?')}${p.length > 40 ? '...' : ''}"`;
const say = (paths, fork = false) => {
  const all = [...new Set(paths)].map((p) => (fork ? fromFork(p) : p.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '?')));
  return all.slice(0, 3).join(', ') + (all.length > 3 ? ` and ${all.length - 3} more` : '');
};

// A release PR changes the version line of package.json and nothing else. Needs the branch name and the patch.
function onlyTheVersion(flow, files, branch) {
  const [f] = files;
  if (!flow.noReviewReleaseBranch || !matches(flow.noReviewReleaseBranch, branch || '')) return false;
  if (files.length !== 1 || f.path !== 'package.json' || namesOf(f).length > 1) return false;
  const changed = (f.patch || '').split('\n').filter((line) => /^[+-]/.test(line));
  return changed.length === 2 && changed.every((line) => /^[+-]\s*"version": "\d+\.\d+\.\d+",?\r?$/.test(line));
}

// What is known of a file's size. 'free': its lines do not count. 'counts': they do. 'hidden' and 'renamed': GitHub shows no
// patch, so nobody can tell (one NUL byte, a line in .gitattributes or a diff that is too large is enough).
// 'fake': named like a picture, but there is text in it, and Node's require() runs any ending it does not know.
function sizeOf(flow, f) {
  const names = namesOf(f);
  const lines = f.additions + f.deletions;
  if (f.status === 'removed') return 'free';
  if (names.some((p) => PICTURE_OR_FONT.test(p)) && (lines > 0 || f.hasPatch)) return 'fake';
  if (names.every((p) => PICTURE_OR_FONT.test(p) && SHOWN.test(p))) return 'free';
  if (lines > 0 && names.every((p) => onList(flow.linesNotCounted, p))) return 'free';
  if (f.hasPatch || (f.status === 'added' && f.sha === EMPTY_FILE)) return 'counts';
  return names.length > 1 ? 'renamed' : 'hidden';
}

// files: [{ path, previousPath, additions, deletions, patch, hasPatch, status, sha }]. askedFor: the number from "Reviews: 2" in the PR text.
// branch and patch are only needed to know a release PR. refuse: why it may not be merged at all, whoever reviews it.
export function tierFor({ flow: rules, files, fork = false, askedFor = 0, branch = '' }) {
  const wrong = rules ? wrongKeys(rules) : [];
  if (wrong.length) return { reviews: 2, refuse: [`.github/flow.json on the base branch is wrong or incomplete at: ${say(wrong)}`], reasons: ['the rules cannot be trusted'] };
  const flow = rules || BUILT_IN;
  const refuse = [];
  const votes = [];
  const vote = (reviews, why, paths) => { if (!paths || paths.length) votes.push({ reviews, why: paths ? `${why}: ${say(paths, fork)}` : why }); };

  const sized = (...sizes) => files.filter((f) => sizes.includes(sizeOf(flow, f)));
  const counted = linesOf(sized('counts', 'fake', 'hidden', 'renamed'));
  if (!(counted <= flow.maxLines)) refuse.push(`${counted} changed lines, the limit is ${flow.maxLines}`);
  const names = files.flatMap(namesOf);
  const forbidden = fork ? names.filter((p) => onList(flow.forkMayNotTouch, p, true)) : [];
  if (forbidden.length) refuse.push(`a fork may not change ${say(forbidden, fork)}`);

  const hidden = sized('hidden').map((f) => f.path);
  if (hidden.length) refuse.push(`GitHub does not show the size of ${say(hidden, fork)}`);

  if (!rules) vote(2, 'no .github/flow.json on the base branch');
  if (fork) vote(2, 'from a fork');
  vote(2, 'size not known', hidden);
  vote(2, 'renamed, and GitHub does not show whether it changed', sized('renamed').map((f) => f.path));
  vote(2, 'named like a picture or a font, but it is text', sized('fake').map((f) => f.path));
  vote(2, 'an odd character in the name', names.filter((p) => ODD_NAME.test(p)));
  if (!files.length) vote(2, 'no changed files to judge');
  if (onlyTheVersion(flow, files, branch)) vote(0, 'a release: only the version line');
  else {
    const two = names.filter((p) => onList(flow.alwaysTwoReviews, p, true));
    const rest = names.filter((p) => !two.includes(p));
    const limits = Object.entries(flow.oneReviewUpToLines || {});
    const limited = (p) => limits.some(([glob]) => matches(glob, p));
    vote(2, 'always two', two);
    for (const [glob, most] of limits) {
      const lines = linesOf(files.filter((f) => namesOf(f).some((p) => matches(glob, p))));
      const paths = rest.filter((p) => matches(glob, p));
      if (paths.length) vote(lines <= most ? 1 : 2, `${lines} lines in ${glob}, one review up to ${most}`);
    }
    const one = rest.filter((p) => !limited(p) && onList(flow.oneReview, p));
    // docs/claude.md is docs/CLAUDE.md on Windows and macOS: no review only for what no stricter list has in any case.
    const stricter = [...(flow.oneReview || []), ...limits.map(([glob]) => glob)];
    const none = rest.filter((p) => onList(flow.noReview, p) && !onList(stricter, p, true));
    vote(1, 'one review', one);
    vote(0, 'no review', none);
    vote(2, 'on no list', rest.filter((p) => !limited(p) && !one.includes(p) && !none.includes(p)));
  }

  const isTest = (p) => onList(flow.testPaths, p);
  const tests = files.filter((f) => namesOf(f).some(isTest));
  const added = tests.reduce((sum, f) => sum + f.additions, 0);
  const removed = tests.reduce((sum, f) => sum + f.deletions, 0);
  if (removed > added) vote(2, `removes more test lines (${removed}) than it adds (${added})`);
  const stopped = tests.filter((f) => !isTest(f.path) || (TEST_NAME.test(f.previousPath) && !TEST_NAME.test(f.path)));
  vote(2, 'moved out of the tests', stopped.map((f) => f.previousPath));
  if (askedFor > 0) vote(Math.min(2, askedFor), 'asked for in the PR text');

  const reviews = Math.max(...votes.map((v) => v.reviews));
  return { reviews, refuse, reasons: votes.filter((v) => v.reviews === reviews).map((v) => v.why) };
}

// "Reviews: 2" on a line of its own in the PR text, the highest if there are several (3 is 2 as well). 0 when nobody asked.
export function askedForIn(text) {
  return Math.min(2, Math.max(0, ...[...(text || '').matchAll(/^[ \t>*_#-]*Reviews[*_]*:[\s*_]*(\d+)\b/gim)].map((m) => Number(m[1]))));
}

const runGh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

// Reads one PR of the repo in the current folder and judges it. Only GET calls. head and base: the commit and the branch this was judged for.
export function tierOfPull(number, gh = runGh) {
  const read = () => JSON.parse(gh(['api', `repos/{owner}/{repo}/pulls/${number}`]));
  const pull = read();
  const files = gh(['api', '--paginate', `repos/{owner}/{repo}/pulls/${number}/files?per_page=100`, '--jq',
    '.[] | {path: .filename, previousPath: .previous_filename, additions, deletions, status, sha, hasPatch: (.patch != null), patch: (if .filename == "package.json" then .patch else null end)}'])
    .split('\n').filter(Boolean).map((line) => JSON.parse(line));
  let flow = null;
  try {
    flow = JSON.parse(gh(['api', '-H', 'Accept: application/vnd.github.raw+json', `repos/{owner}/{repo}/contents/.github/flow.json?ref=${encodeURIComponent(pull.base.ref)}`]));
  } catch (err) {
    if (!/HTTP 404/.test(err.stderr || '')) throw err;
  }
  const fork = pull.head.repo?.full_name !== pull.base.repo.full_name; // a deleted fork has no repo at all
  const tier = tierFor({ flow, files, fork, askedFor: askedForIn(pull.body), branch: pull.head.ref });
  const refuse = (why) => { tier.reviews = 2; tier.refuse.push(why); };
  const base = pull.base.ref;
  if (flow && flow.base !== base) refuse(`the base is ${say([base])}, .github/flow.json says ${say([String(flow.base)])}`);
  if (files.length !== pull.changed_files) refuse(`GitHub listed ${files.length} of ${pull.changed_files} changed files`); // 3000 at most
  const now = read();
  if (now.head.sha !== pull.head.sha || now.base.ref !== base) refuse('the head or the base moved, run again');
  return { ...tier, head: pull.head.sha, base };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const number = process.argv[2] || '';
  if (!/^[1-9]\d*$/.test(number)) {
    console.error('Usage: node scripts/review-tier.mjs <number of the pull request>');
    process.exit(2);
  }
  try {
    const { reviews, refuse, reasons, head } = tierOfPull(number);
    console.log(`${reviews} ${reviews === 1 ? 'review' : 'reviews'} for #${number} at ${head.slice(0, 7)}: ${reasons.join('; ')}${refuse.length ? `. REFUSED: ${refuse.join('; ')}` : ''}`);
  } catch (err) {
    console.error(`Could not read #${number}: ${String(err.stderr || err.message).trim()}`);
    process.exit(1);
  }
}
