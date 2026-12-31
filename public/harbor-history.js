// The History tab of the Harbor sheet (harbor.js): what the watch brought in and what the owner did, newest first. Pure and
// DOM-free (test/harbor-history.test.js). The text of an idea and the problem of a check are strangers' text: they go
// through clean() and esc() and never become a link, a path or a command. What is not known is left out.
import { clean, when } from './harbor-data.js';
import { STEP, movesOf } from './harbor-idea.js';
import { esc } from './md.js';

const CHECKS = 60, MOVES = 20; // what server/harbor.js keeps: this many lines of checks, this many moves of each idea
const count = (n) => (Number.isInteger(n) && n >= 0 ? n : null);
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const split = (ms, now) => when(ms, now).split(', '); // ['today', '3:05 PM']

// { old, full: [checks, moves], days: [{ day, list }] }. old: the server does not keep checks yet. full: as many as the server
// keeps; whether older ones were dropped it does not say, so the page does not either. An entry is { check, at } or
// { idea, n, state, at, jobId }; a move without a time has no place here.
export function historyOf(h, ideas, now = Date.now()) {
  if (!Array.isArray(h?.checks)) return { old: !!h, full: [false, false], days: [] };
  const checks = h.checks.filter((c) => c?.at > 0).map((check) => ({ check, at: check.at }));
  const moves = ideas.flatMap((idea) => movesOf(idea).map((m, n) => ({ ...m, idea, n })).reverse()).filter((m) => m.at > 0);
  const days = [];
  let last = '';
  for (const e of [...moves, ...checks].sort((a, b) => b.at - a.at)) {
    const key = new Date(e.at).toDateString();
    if (key !== last) days.push({ day: split(e.at, now)[0], list: [] });
    last = key;
    days.at(-1).list.push(e);
  }
  return { old: false, full: [checks.length >= CHECKS, ideas.some((i) => i.moves?.length >= MOVES)], days };
}

// What a check, or a row of equal ones, brought. The counts are those of one check, so a row says "each time".
export function sayCheck(c) {
  const [read, found, later, failed] = [c.newVideos, c.newIdeas, c.later, c.failed].map(count), times = count(c.times) || 1, each = times > 1 ? ' each time' : '';
  const none = found === 0 && (read > 0 || (read === null && !c.problem)); // after a problem nobody knows whether there was something new
  const said = [read && `read ${many(read, 'video')}`, found ? many(found, 'new idea') : none && 'no new ideas',
    later && `${many(later, 'video')} left for the next check${each}`, failed && `${many(failed, 'video')} could not be read${each}`].filter(Boolean);
  if (!said.length && read === 0) said.push(found === 0 && !c.problem ? 'nothing new' : 'no video read');
  if (!said.length && c.problem) said.push('with a problem');
  const text = said.join(', ');
  return read && times === 1 ? `R${text.slice(1)}` : [many(times, 'check'), text].filter(Boolean).join(', ');
}
// The time a row of checks spans: "9:00 AM to 11:45 AM", with the day in front if it began on another one. '' for one check.
export function spanOf(c, now = Date.now()) {
  const [day, end] = split(c.at, now);
  if (!(c.times > 1 && c.first > 0 && c.first < c.at)) return '';
  const [day0, start] = split(c.first, now);
  return day0 !== day ? `${day0}, ${start} to ${end}` : start === end ? '' : `${start} to ${end}`;
}

const row = (cls, pic, body, at, now) => `<li class="${cls}"><span class="hb-dot">${pic}</span>${body}<time>${esc(split(at, now)[1])}</time></li>`;
function checkHtml({ check: c }, icon, now) {
  const problem = clean(c.problem, 600), got = c.newVideos > 0 || c.newIdeas > 0, kind = problem || (!got && c.failed > 0) ? 'trouble' : got ? 'catch' : 'quiet';
  return row(kind, icon({ trouble: 'warning', catch: 'boat', quiet: 'check' }[kind]), `<div><b>${[sayCheck(c), esc(spanOf(c, now))].filter(Boolean).join(', ')}</b>${problem ? `<p>${esc(problem)}</p>` : ''}</div>`, c.at, now);
}
function moveHtml(m, shiftOf, icon, now) {
  const [word, pic] = STEP[m.state], at = `data-id="${esc(m.idea.id)}" data-n="${m.n}"`, j = m.jobId ? shiftOf(m.jobId) : undefined;
  return row(m.state, icon(pic), `<div><b>${word}</b><button type="button" class="hb-to" data-a="goto" ${at} title="Open the idea"><span>${esc(clean(m.idea.text, 200))}</span>${icon('caret-right')}</button>${j === null ? '<p class="hb-gone">That shift is no longer in the shift log.</p>' : ''}</div>
    ${j ? `<button type="button" class="ghost small" data-a="shift" ${at} data-job="${esc(m.jobId)}">${icon('eye')}Open the shift</button>` : ''}`, m.at, now);
}
// v: from historyOf. shiftOf and icon: as in harbor-idea.js. '' when there is nothing to show.
export function historyHtml(v, shiftOf, icon, now = Date.now()) {
  if (!v.days.length) return '';
  const kept = [v.full[0] && `The last ${CHECKS} lines of checks are kept.`, v.full[1] && `Of each idea the last ${MOVES} moves are kept.`].filter(Boolean).join(' ');
  return v.days.map((d) => `<section class="hb-day"><h3>${esc(d.day)}</h3><ol>${d.list.map((e) => (e.check ? checkHtml(e, icon, now) : moveHtml(e, shiftOf, icon, now))).join('')}</ol></section>`).join('') + (kept ? `<p class="hb-end">${kept}</p>` : '');
}
// The title and the text while there is nothing to show.
export const noHistory = (v) => (v.old ? ['No history yet', 'This factory server does not keep one. Update the factory and restart it.'] : ['No history yet', 'History starts with the next check.']);
