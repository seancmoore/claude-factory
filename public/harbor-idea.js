// What is known about one idea, for its "Details" in the Harbor sheet (harbor.js). Pure and DOM-free
// (test/harbor-idea.test.js). Every word of an idea, and the title of a shift, is a stranger's text: it goes through
// clean() and esc() and never becomes a link, a path or a command. What is not known is left out.
import { FILTERS, clean, sureOf, timeOf, when } from './harbor-data.js';
import { shiftWait } from './attention-rules.js';
import { esc } from './md.js';

export const STEP = { sent: ['Sent to a factory', 'paper-plane'], dismissed: ['Dismissed', 'close'], new: ['Brought back', 'rotate-left'] };
const TAB = Object.fromEntries(FILTERS);
const STATUS = { done: ['done', 'Done'], stopped: ['stopped', 'Stopped'], interrupted: ['failed', 'Interrupted'], failed: ['failed', 'Failed'], error: ['failed', 'Failed'] };

// What was done with it, oldest first: [{ state, at, jobId }]. The state itself is the last step when the server's list
// does not have it: a server from before that list, a click it has not told us about yet, an order it could not note down.
export function movesOf(i) {
  const list = (Array.isArray(i.moves) ? i.moves : []).filter((m) => m && Object.hasOwn(STEP, m.state)).map((m) => ({ state: m.state, at: m.at || null, jobId: m.jobId || null }));
  const last = list.at(-1), now = { state: i.state, at: i.stateAt || null, jobId: i.jobId || null };
  const there = last ? last.state === now.state && last.jobId === now.jobId : now.state === 'new' && !now.at;
  return there ? list : [...list, now];
}
// The other ideas of the same video, in the video's order.
export const sameVideo = (i, all) => (i.video ? all.filter((x) => x.id !== i.id && x.video === i.video).sort((a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true })) : []);

// 45 s, 12 min, 1 h 05 min: "12:04" would pass for a time of day here.
export function tookOf(ms) {
  if (!(ms > 0)) return '';
  const s = Math.max(1, Math.round(ms / 1000)), m = Math.round(s / 60);
  return s < 60 ? `${s} s` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
const costOf = (usd) => (!(usd > 0) ? '' : usd < 0.01 ? 'under $0.01' : `$${usd.toFixed(2)}`);

// j: the shift, null when the log does not have it, undefined while the page has no log yet.
function shiftHtml(id, m, n, j, icon) {
  if (!m.jobId) return '';
  if (!j) return `<p class="hb-gone">${j === null ? 'That shift is no longer in the shift log.' : 'The shift log is not here yet.'}</p>`;
  const on = j.live || j.status === 'running', wait = shiftWait(j, on), [cls, word] = wait ? [wait.cls, wait.word] : on ? ['working', 'Running now'] : Object.hasOwn(STATUS, j.status) ? STATUS[j.status] : ['stopped', clean(j.status, 40)];
  const crew = Number.isInteger(j.workers) && (j.workers > 0 || !on) ? `${j.workers} ${j.workers === 1 ? 'worker' : 'workers'}` : '';
  const facts = [on ? j.createdAt && `Started ${when(j.createdAt)}` : tookOf(j.durationMs) && `Took ${tookOf(j.durationMs)}`, crew, !on && costOf(j.costUsd)];
  return `<div class="hb-shift"><div><b>${esc(clean(j.title, 300) || 'Shift without a title')}</b><div class="hb-meta">${word ? `<span class="wst ${cls}">${cls === 'done' ? icon('check') : cls === 'failed' ? icon('x-circle') : cls === 'paused' ? icon('pause') : '<i></i>'}${esc(word)}</span>` : ''}${facts.filter(Boolean).map((f) => `<span>${esc(f)}</span>`).join('')}</div></div>
    <button type="button" class="ghost small" data-a="shift" data-id="${id}" data-n="${n}" data-job="${esc(m.jobId)}">${icon('eye')}Open the shift</button></div>`;
}

// all: every idea of the sheet. shiftOf: job id -> the shift, see shiftHtml. icon: name -> the picture from the sprite.
export function ideaHtml(i, all, shiftOf, icon) {
  const id = esc(i.id), came = Date.parse(i.sent), warnings = (i.warnings || []).map((w) => clean(w, Infinity)).filter(Boolean), moves = movesOf(i), others = sameVideo(i, all);
  const group = (cls, title, html) => `<section class="${cls}"><h3>${title}</h3>${html}</section>`;
  const facts = [['Confidence', sureOf(i).split(' ')[0], 'the inbox program’s own guess'], ['Time in the video', timeOf(i)], ['Came in', came ? when(came) : '']].filter(([, v]) => v);
  const steps = moves.map((m, n) => `<li class="${m.state}"><span class="hb-dot">${icon(STEP[m.state][1])}</span><div><b>${STEP[m.state][0]}</b>${m.at ? ` <small>${esc(when(m.at))}</small>` : ''}${shiftHtml(id, m, n, m.jobId ? shiftOf(m.jobId) : null, icon)}</div></li>`).join('');
  return `<div class="hb-idea" id="hbIdea" role="region" aria-label="Details">${warnings.length ? group('hb-care', `${icon('warning')}Read this one with care: ${warnings.length === 1 ? '1 warning' : `${warnings.length} warnings`}`, `<ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`) : ''}
    ${facts.length ? `<div class="hb-facts"><dl>${facts.map(([k, v, more]) => `<div><dt>${k}</dt><dd><span>${esc(v)}</span>${more ? `<small>${more}</small>` : ''}</dd></div>`).join('')}</dl></div>` : ''}
    <div class="hb-two">${group('', 'What was done', steps ? `${moves[0].state === 'new' ? '<p class="hb-gone">What came before this was not kept.</p>' : ''}<ol class="hb-steps-done">${steps}</ol>` : '<p>Nothing yet. It waits for you.</p>')}
    ${i.video ? group('', 'From the same video', others.length ? `<div class="hb-others">${others.map((x) => `<button type="button" data-a="goto" data-id="${esc(x.id)}"><span>${esc(clean(x.text))}</span><small>${TAB[x.state]}</small>${icon('caret-right')}</button>`).join('')}</div>` : '<p>No other idea here is from this video.</p>') : ''}</div></div>`;
}
