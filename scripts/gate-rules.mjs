// The rules of the merge gate: may this pull request be merged? Pure functions: no network, no clock.
// scripts/merge-pr.mjs reads GitHub and asks here; how many reviews are needed comes from scripts/review-tier.mjs.

const REVIEWERS = ['pr-reviewer', 'code-reviewer']; // one review means the first, two mean both
const CI = { workflow: 'CI', name: 'test' }; // only a job of GitHub Actions has a workflow, so nothing else can pass for it
const FINE_FOR_OTHERS = ['success', 'skipped', 'neutral']; // CI itself must be `success`
export const STATUS = 'gate'; // the commit status that merge-pr.mjs sets

const isCI = (c) => c.name === CI.name && c.workflow === CI.workflow;

/**
 * Every problem as { text, pending }, none when it may be merged. `pending` means that waiting may solve it.
 * flow: .github/flow.json of the base branch, or null. tier: what tierOfPull() said, for the same head. checks: from toChecks().
 * comments: comments and GitHub reviews as [{ author, body, at, versions, state, url, canWrite }]. at: when it was posted or last edited.
 * versions: only if it was edited, all its texts, null for one that cannot be read. state: only of a review. Without canWrite it has no say.
 */
export function judge({ pr, flow, defaultBranch, tier, comments, checks }) {
  if (pr.state !== 'OPEN') return [{ text: `The pull request is not open (${pr.state}).`, pending: false }];
  const problems = [];
  const refuse = (text, pending = false) => problems.push({ text, pending });
  const fork = pr.isCrossRepository !== false;

  const bases = flow ? [flow.base] : ['develop', defaultBranch];
  if (pr.isDraft !== false) refuse('It is a draft.');
  if (!pr.baseRefName || !bases.includes(pr.baseRefName)) refuse(`Its base is \`${pr.baseRefName}\`, this repo merges into \`${[...new Set(bases)].join('` or `')}\`.`);
  if (pr.mergeable === 'CONFLICTING') refuse('It conflicts with its base. Bring the branch up to date.');
  else if (pr.mergeable !== 'MERGEABLE') refuse('GitHub is still working out whether it can be merged.', true);
  if (!namesAnIssue(pr.body)) refuse('The description needs `Closes #N`, or a line `No issue: <reason>` (in a comment or in code it does not count).');
  if (!flow && !(pr.additions + pr.deletions <= 400)) refuse(`${pr.additions + pr.deletions} changed lines, the limit is 400.`);
  for (const why of tier.refuse) refuse(`${ruleOnly(why, fork)}.`);

  const head = /^[0-9a-f]{40}$/.test(pr.headRefOid ?? '') ? pr.headRefOid : null;
  if (!head) refuse('The full head commit is unknown.');
  else if (tier.head !== head) refuse(`The number of reviews was worked out for commit ${tier.head}, not for the head. Run again.`);
  if (tier.base !== undefined && tier.base !== pr.baseRefName) refuse(`The number of reviews was worked out for the base \`${tier.base}\`. Run again.`);
  checkProblems(checks, flow?.noteOnly, fork, refuse);
  verdictProblems(comments, head, tier.reviews, refuse);
  return problems;
}

// A stranger picks the names in a pull request, and a worker reads what the gate prints: no name may pass for an instruction.
/** Text out of the pull request, fit to be printed. */
export const fromPR = (text, fork) => (fork ? '(names out of a fork are not shown)' : `${JSON.stringify(text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '?').slice(0, 60))} (text from the PR)`);
/** A reason of review-tier.mjs: the rule in its own words, then the paths, if it names any. */
export const ruleOnly = (why, fork) => why.replace(/^(a fork may not change|GitHub does not show the size of|[^:]+:) ([^]+)$/, (all, rule, paths) => `${rule} ${fromPR(paths, fork)}`);

// An HTML comment, a code fence, a fence on a list line (it ends with the list item) or inline code. The first to start wins, as on GitHub.
const HIDDEN = new RegExp([
  /<!--[\s\S]*?(?:-->|(?![\s\S]))/,
  /^ {0,3}(?<fence>`{3,}(?=[^`\n]*$)|~{3,}(?!~))[\s\S]*?(?:^ {0,3}\k<fence>[`~]*[ \t]*$|(?![\s\S]))/,
  /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)+(?<inList>`{3,}(?=[^`\n]*$)|~{3,}(?!~))[\s\S]*?(?:^[ \t]+\k<inList>[`~]*[ \t]*$|(?=^\S)|(?![\s\S]))/,
  /(?<![`\\])(?<ticks>`+)(?!`)[^\n]*?(?<!`)\k<ticks>(?!`)/,
].map((part) => part.source).join('|'), 'gm');
const visible = (text, inlineToo) => text.replace(HIDDEN, (all, ...rest) => (inlineToo && rest.at(-1).ticks ? all : ''));

function namesAnIssue(body) {
  const shown = visible((body ?? '').replace(/\r\n?/g, '\n'));
  return /\bcloses:? #\d+\b/i.test(shown) || /^ {0,3}No issue:[ \t]*[^\s<]/im.test(shown); // "<reason>" left as it was is no reason
}

// ---------------------------------------------------------------- checks

/** What the checks say, for the gate and for wait-ci.mjs. noteOnly: names that never count, but CI itself always does. */
export function sortChecks(checks, noteOnly) {
  const isNote = (c) => !isCI(c) && (noteOnly ?? []).includes(c.name);
  const counts = checks.filter((c) => !isNote(c));
  const running = counts.filter((c) => c.status !== 'completed');
  const red = counts.filter((c) => c.status === 'completed' && !(isCI(c) ? c.conclusion === 'success' : FINE_FOR_OTHERS.includes(c.conclusion)));
  // GitHub lists a job that needs others only once those have ended: until then its absence says nothing.
  return { running, red, notes: checks.filter(isNote), missing: !checks.some(isCI), ciRuns: running.some((c) => c.workflow === CI.workflow) };
}

function checkProblems(checks, noteOnly, fork, refuse) {
  const named = (c) => (isCI(c) ? `\`${CI.name}\`` : fromPR(c.name, fork));
  const { running, red, missing, ciRuns } = sortChecks(checks, noteOnly);
  if (missing) refuse(`The check \`${CI.name}\` of the workflow \`${CI.workflow}\` is missing on the head commit: CI has not come that far, or a merge conflict stops it.`, ciRuns);
  for (const c of running) refuse(`The check ${named(c)} has not finished (${c.status}).`, true);
  for (const c of red) refuse(`The check ${named(c)} ended as ${c.conclusion}.${isCI(c) ? ' Run that job again; a green run beside it does not make up for it.' : ''}`);
}

/**
 * The statusCheckRollup of `gh pr view` as [{ name, workflow, status, conclusion, url }], without the gate's own status. Of CI every
 * run counts, whatever started it, except cancelled ones beside another: a red run is cleared by running it again, which keeps
 * its run id. Of others the newest counts.
 */
export function toChecks(rollup) {
  const all = (rollup ?? []).map((c) => ({ ...c, name: c.name ?? c.context, workflow: c.workflowName || null }))
    .filter((c) => !(c.state && c.name === STATUS)); // an old refusal must not refuse for ever
  const cancelled = (c) => isCI(c) && c.conclusion?.toLowerCase() === 'cancelled';
  const otherCI = all.some((c) => isCI(c) && !cancelled(c));
  const newest = new Map();
  for (const [i, c] of all.entries()) {
    if (otherCI && cancelled(c)) continue;
    const { name, workflow } = c;
    const run = isCI(c) ? c.detailsUrl?.match(/\/runs\/(\d+)\//)?.[1] ?? `unknown ${i}` : '';
    const key = JSON.stringify([workflow, name, run]);
    const began = Date.parse(c.startedAt);
    const startedAt = began > 0 ? began : /^(completed|undefined)$/i.test(c.status) ? 0 : Infinity; // asked for again, not begun
    if (newest.has(key) && newest.get(key).startedAt > startedAt) continue;
    const state = c.state?.toLowerCase(); // a commit status has `state` only
    const waiting = state === 'pending' || state === 'expected';
    newest.set(key, { name, workflow, startedAt, url: c.detailsUrl ?? '', ...(state
      ? { status: waiting ? 'pending' : 'completed', conclusion: waiting ? null : state }
      : { status: (c.status ?? 'unknown').toLowerCase(), conclusion: c.conclusion?.toLowerCase() || null }) });
  }
  return [...newest.values()].map(({ startedAt, ...check }) => check);
}

// ---------------------------------------------------------------- verdicts

function verdictProblems(comments, head, reviews, refuse) {
  const latest = {}; // reviewer -> { verdict, commit, comment, at }
  const broken = []; // { mustFollow: reviewers, comment, at }
  const uncertain = (c) => Boolean(c.versions || c.state); // in the same second as a verdict it counts as the later one
  const inOrder = comments
    .filter((c) => c.canWrite === true && !/\[bot\]$/.test(c.author))
    .map((c, i) => ({ c, i, time: Date.parse(c.at) || 0 }))
    .sort((a, b) => a.time - b.time || uncertain(a.c) - uncertain(b.c) || a.i - b.i);

  inOrder.forEach(({ c }, at) => {
    const found = readComment(c);
    if (found?.verdict) latest[found.reviewer] = { ...found, comment: c, at };
    else if (found) broken.push({ ...found, comment: c, at });
  });

  // A mistyped CHANGES must not let an older APPROVE win. Whoever signed it, or else both, must post a later clean one.
  for (const b of broken) {
    if (b.mustFollow.every((r) => latest[r]?.at > b.at)) continue;
    refuse(`This ${whyBroken(b.comment)}, so it blocks: ${where(b.comment)}. Needed: a new comment with a clean verdict from ${b.mustFollow.join(' and from ')}.`);
  }
  REVIEWERS.forEach((reviewer, i) => {
    const needed = reviews > i || ![0, 1, 2].includes(reviews);
    const v = latest[reviewer];
    if (!v) { if (needed) refuse(`No verdict from ${reviewer}.`); return; }
    if (v.verdict !== 'APPROVE') refuse(`${reviewer} asks for changes (${where(v.comment)}).`);
    else if (needed && v.commit !== head) refuse(`The verdict of ${reviewer} is for commit ${v.commit}, not for the head. A new commit needs a new verdict.`);
  });
}

const where = (c) => c.url ?? `comment by ${c.author} at ${c.at}`;
const whyBroken = (c) => (c.state ? 'is a GitHub review with an objection or a verdict in it' : c.versions ? 'comment was edited, and a version of it is about a verdict or cannot be read'
  : 'comment says "verdict" or "reviewer" but is not one clean verdict');

/** What a comment or a GitHub review says about verdicts, in the words of readVerdict(). Only a comment nobody edited can be a clean one. */
export function readComment({ body, versions, state }) {
  const found = [body, ...(versions ?? [])].map((text, i) => (i && text === null ? { mustFollow: REVIEWERS } : readVerdict(text))).filter(Boolean);
  if (!found.length) return state === 'CHANGES_REQUESTED' ? { mustFollow: REVIEWERS } : null;
  if (!versions && !state) return found[0];
  return { mustFollow: REVIEWERS.filter((r) => found.some((f) => (f.mustFollow ?? [f.reviewer]).includes(r))) };
}

const CLEAN = /(?:^|\n)(Reviewer: (pr-reviewer|code-reviewer)\nCommit: ([0-9a-f]{40})\nVERDICT: (APPROVE|CHANGES))$/;

/**
 * null: says nothing about verdicts. { reviewer, commit, verdict }: a clean one. { mustFollow }: anything else with one of the words in it.
 * It does not guess what was meant: too strict costs one more comment, too loose merges over an objection.
 */
export function readVerdict(raw) {
  const said = (raw ?? '').replace(/\r\n?/g, '\n').trimEnd().replace(/^>.*$/gm, ''); // a quote was said by somebody else
  const [, ending, reviewer, commit, verdict] = said.match(CLEAN) ?? [];
  const shown = visible(said); // a clean verdict is also the end, and the only one, of what GitHub shows as text
  if (ending && shown.endsWith(ending) && shown.match(/^VERDICT:/gm).length === 1) {
    const plain = (text) => text.replace(/<[^>\n]*>|[*_`~\\]/g, '');
    const above = plain(visible(said, true).slice(0, -ending.length));
    const withQuotes = [above, ...(raw.match(/^>.*$/gm) ?? []).map(plain)].join('\n');
    const other = REVIEWERS.find((r) => r !== reviewer).replace('-', '.?');
    const twoInOne = new RegExp(`^[^a-z\n]*reviewer.*${other}`, 'im').test(above)
      || (new RegExp(other, 'i').test(withQuotes) && /^[^a-z\n]*verdict/im.test(withQuotes));
    return twoInOne ? { mustFollow: REVIEWERS } : { reviewer, commit, verdict };
  }
  if (!/verdict|reviewer/i.test(said)) return null; // code counts here: taking it out could take an objection with it
  const lines = said.toLowerCase().match(/^[^a-z\n]*reviewer[^a-z\n]*:.*$/gm) ?? [];
  const names = lines.map((line) => REVIEWERS.filter((r) => line.includes(r)).join());
  const signer = REVIEWERS.find((r) => names.length && names.every((n) => n === r));
  return { mustFollow: signer ? [signer] : REVIEWERS };
}
