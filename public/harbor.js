// Harbor sheet: ideas from videos you sent to your own inbox account, and the way to hand one to a factory (menu row
// "Harbor", and the ship outside through the window event 'harbor:open'). Rules live in harbor-data.js. Like the other
// add-ons it never imports app.js: it reads window.factory and hears the stream as the window event 'factory:stream'.
import { FILTERS, MODES, orderText, ideasOf, listOf, countOf, signOf, watchNow, hostHtml, emptyOf, fileHint, when, sureOf, timeOf, clean, tilde, realFolder, withLine } from './harbor-data.js';
import { ideaHtml } from './harbor-idea.js';
import { historyOf, historyHtml, noHistory } from './harbor-history.js';
import { STEPS, guideHtml } from './harbor-guide.js';
import { factoryName } from './names.js';
import { esc } from './md.js';
import { markOver } from './over.js';
import { paintPortrait, portraitTint } from './portrait.js';

const MARKS = 'factory.harbor.unmarked', BUILDINGS = 3;
const $ = (id) => document.getElementById(id);
const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="assets/icons/icons.svg#i-${n}"/></svg>`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const app = () => window.factory;

const st = {
  h: null, seq: 0, error: '', loads: 0, failedAt: 0, again: 0, asking: false, moving: false, filter: 'new', picked: new Set(), from: null,
  open: null, // the id of the idea whose details are open
  form: null, // { ids, sending }: the order being written
  drafts: new Map(), // the ideas of an order -> its text as the owner changed it
  marks: {}, marking: false, // orders that went out while the server could not note it down: idea id -> job id
  sent: 0, building: 0, said: null, // said: { text, bad, job }, the last thing that happened
};
function readMarks() { try { st.marks = JSON.parse(localStorage.getItem(MARKS) || '{}') || {}; } catch { /* private mode: they live as long as the page */ } }
const saveMarks = () => { try { localStorage.setItem(MARKS, JSON.stringify(st.marks)); } catch { /* same */ } };
const ideas = () => ideasOf(st.h, st.marks);

const STYLE = `
#harbor > .harbor-card { width: min(100vw - 5rem, 66rem); outline: none; }
.hb-host { flex: none; min-height: 7rem; margin-bottom: .875rem; align-items: center; gap: .875rem; } /* the rest of the banner is .staff-dh */
.hb-host canvas.av { align-self: flex-end; width: 6.75rem; height: 6.75rem; margin: 0 0 -1px .75rem; border-radius: 0; background: none; box-shadow: none; }
.hb-host > div { flex: 1; min-width: 0; padding: .625rem 0; }
.hb-host h2 { margin: 0; }
.hb-host h2, .hb-who span { color: var(--text); }
.hb-who { display: flex; align-items: baseline; gap: .625rem; }
.hb-who b { min-width: 0; font-size: 1.5rem; line-height: 1.25; font-weight: 720; letter-spacing: -.02em; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hb-who span { flex: none; font-size: .8125rem; }
.hb-say { display: flex; align-items: baseline; gap: .5rem; margin: .1875rem 0 0; font-size: .9375rem; line-height: 1.4; color: var(--text); }
.hb-say::before { content: ''; flex: none; width: .5rem; height: .5rem; border-radius: 50%; background: var(--ok); }
.hb-host.care .hb-say::before { background: var(--warn); }
.hb-host[data-state="checking"] .hb-say::before { background: var(--live); }
.hb-host[data-state="trouble"] .hb-say::before, .hb-host[data-state="lost"] .hb-say::before { background: var(--bad); }
.hb-host[data-state="locked"] .hb-say::before, .hb-host[data-state="opening"] .hb-say::before { background: var(--faint); }
.hb-host > button.icon { align-self: flex-start; margin: .75rem .75rem 0 0; }
.hb-top { display: flex; align-items: center; gap: .625rem 1rem; flex-wrap: wrap; padding: 0 1.6rem .875rem 2.2rem; font-size: .8125rem; color: var(--faint); }
.hb-facts { flex: 1; display: flex; flex-wrap: wrap; gap: .625rem 2.5rem; }
.hb-facts dl { display: flex; flex-wrap: wrap; gap: .625rem 1.5rem; margin: 0; }
.hb-facts dt { font-size: .75rem; }
.hb-facts dd { display: flex; align-items: center; gap: .25rem; margin: .0625rem 0 0; font-size: .875rem; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--text); }
.hb-facts dd > span::first-letter { text-transform: uppercase; }
.hb-facts dd > span { display: block; }
.hb-facts dd .ic { width: .9375rem; height: .9375rem; }
.hb-facts .bad dd { color: var(--bad); }
.hb-facts .warn dd { color: var(--warn); }
.hb-line, .hb-file { flex-basis: 100%; color: var(--soft); }
.hb-line { display: flex; align-items: center; gap: .5rem; }
.hb-line:empty, .hb-file:empty { display: none; }
.hb-top .soft, .hb-form .soft, .hb-bar .soft, .hb-lock .soft { padding: .5rem 1rem; font-size: .8438rem; }
.hb-note { display: flex; align-items: center; gap: .625rem; flex-wrap: wrap; margin: 0 1.6rem .75rem 2.2rem; padding: .625rem .875rem; border-radius: 1rem; font-size: .8125rem; line-height: 1.45; color: var(--soft); background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.hb-note:empty { display: none; }
.hb-note > span { flex: 1; min-width: 10rem; overflow-wrap: anywhere; }
.hb-note .ic { flex: none; }
.hb-note.bad { background: color-mix(in srgb, var(--bad) 7%, var(--card)); }
.hb-note.bad > .ic { color: var(--bad); }
.hb-main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr); border-top: 1px solid var(--ring); }
.hb-main.writing { grid-template-columns: minmax(0, 1fr) 26rem; }
.hb-main.writing .hb-row .toggle { display: none; } /* the order is picked already */
.hb-side { min-height: 0; display: flex; flex-direction: column; }
.hb-tabs { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem 1rem; padding: .875rem 1.6rem .5rem 2.2rem; }
.hb-tabs > span { font-size: .8125rem; color: var(--faint); }
.hb-tabs small { color: var(--faint); font-variant-numeric: tabular-nums; }
.hb-list { flex: 1; min-height: 0; overflow-y: auto; padding: .25rem 1.6rem 1.25rem 2.2rem; overscroll-behavior: contain; }
.hb-row { display: flex; gap: .75rem; padding: .875rem 1rem; margin-bottom: .5rem; border-radius: 1.125rem; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.hb-row.on { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 55%, transparent); }
.hb-row .toggle { height: 1.375rem; align-self: flex-start; }
.hb-row > div { flex: 1; min-width: 0; }
.hb-row b { display: block; font-size: .9063rem; font-weight: 620; line-height: 1.4; color: var(--text); overflow-wrap: anywhere; }
.hb-row p { margin: .25rem 0 0; font-size: .8438rem; line-height: 1.5; color: var(--soft); overflow-wrap: anywhere; }
.hb-row p i { font-style: normal; color: var(--faint); }
.hb-meta { display: flex; flex-wrap: wrap; gap: .1875rem .875rem; margin-top: .4375rem; font-size: .75rem; color: var(--faint); }
.hb-warn { display: flex; align-items: flex-start; gap: .375rem; margin-top: .4375rem; font-size: .7813rem; line-height: 1.4; color: var(--warn); }
.hb-warn .ic { flex: none; width: .9375rem; height: .9375rem; margin-top: .0625rem; }
.hb-head { display: flex; align-items: flex-start; gap: .75rem; }
.hb-head b { flex: 1; min-width: 0; }
.hb-head button { flex: none; margin: -.1875rem 0; } /* no taller than the line of the title */
.hb-head button .ic { transition: transform .16s; }
.hb-head [aria-expanded="true"] .ic { transform: rotate(180deg); }
.hb-idea { display: grid; gap: 1rem; margin-top: .75rem; padding: .875rem 1rem 1rem; border-radius: .875rem; background: var(--well); font-size: .8125rem; line-height: 1.5; color: var(--soft); }
.hb-idea h3 { display: flex; align-items: center; gap: .375rem; margin: 0 0 .5rem; font-size: .8125rem; font-weight: 620; line-height: 1.4; color: var(--text); }
.hb-idea h3 .ic { flex: none; width: .9375rem; height: .9375rem; }
.hb-idea p { margin: 0; font-size: .8125rem; }
.hb-idea small { font-size: .75rem; font-weight: 450; color: var(--faint); }
.hb-idea .hb-gone { font-size: .75rem; color: var(--faint); }
.hb-care h3 { color: var(--warn); }
.hb-care ul { display: grid; gap: .375rem; margin: 0; padding: 0; list-style: none; }
.hb-care li { padding-left: .75rem; border-left: 2px solid color-mix(in srgb, var(--warn) 55%, transparent); color: var(--text); overflow-wrap: anywhere; white-space: pre-line; }
.hb-two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: 1rem 1.75rem; padding-top: .875rem; border-top: 1px solid var(--ring); }
.hb-two section { min-width: 0; }
.hb-steps-done { margin: 0; padding: 0; list-style: none; }
.hb-steps-done li { position: relative; display: flex; gap: .625rem; padding-bottom: .875rem; }
.hb-steps-done li:last-child { padding-bottom: 0; }
.hb-steps-done li:not(:last-child)::before { content: ''; position: absolute; left: .75rem; top: 1.625rem; bottom: .125rem; width: 1px; background: var(--ring-hi); }
.hb-steps-done li > div { flex: 1; min-width: 0; }
.hb-steps-done b { font-size: .8125rem; line-height: 1.5rem; }
.hb-steps-done li > div > b { display: inline; margin-right: .5rem; }
.hb-dot { flex: none; display: grid; place-items: center; width: 1.5rem; height: 1.5rem; border-radius: 50%; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi); color: var(--faint); }
.hb-dot .ic { width: .8125rem; height: .8125rem; }
.sent > .hb-dot { background: var(--accent-bg); color: var(--text); }
.hb-shift { display: grid; justify-items: start; gap: .5rem; margin-top: .375rem; padding: .625rem .75rem; border-radius: .75rem; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.hb-shift .hb-meta { gap: .1875rem .625rem; margin-top: .125rem; }
.hb-shift .wst { margin: 0; }
.hb-others { display: grid; gap: .375rem; }
.hb-others button { display: flex; align-items: center; gap: .625rem; width: 100%; padding: .5rem .75rem; border: 0; border-radius: .75rem; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi); color: var(--text); font: 500 .8125rem/1.45 var(--sans); text-align: left; cursor: pointer; }
.hb-others button:hover { background: var(--card-hi); }
.hb-others span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.hb-others .ic { flex: none; width: .75rem; height: .75rem; color: var(--faint); }
.hb-day h3 { margin: .75rem 0 .5rem; font-size: .8438rem; font-weight: 650; color: var(--text); }
.hb-day:first-child h3 { margin-top: .25rem; }
.hb-day h3::first-letter { text-transform: uppercase; }
.hb-day ol { margin: 0; padding: .875rem 1rem; list-style: none; border-radius: 1.125rem; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.hb-day li { position: relative; display: flex; align-items: flex-start; gap: .75rem; padding-bottom: .875rem; font-size: .8125rem; line-height: 1.5rem; }
.hb-day li:last-child { padding-bottom: 0; }
.hb-day li:not(:last-child)::before { content: ''; position: absolute; left: 6rem; top: 1.625rem; bottom: .125rem; width: 1px; background: var(--ring-hi); }
.hb-day time { order: -1; flex: none; width: 4.5rem; text-align: right; font-size: .75rem; font-variant-numeric: tabular-nums; color: var(--faint); }
.hb-day li > div { flex: 1; min-width: 0; }
.hb-day b { display: block; font-weight: 620; color: var(--text); }
.hb-day .quiet b { font-weight: 450; color: var(--soft); }
.hb-day p { margin: 0; line-height: 1.45; color: var(--soft); overflow-wrap: anywhere; }
.hb-day .hb-dot { background: var(--well); }
.hb-day .catch > .hb-dot { color: var(--ok); }
.hb-day .trouble > .hb-dot { color: var(--bad); }
.hb-to { display: flex; align-items: baseline; gap: .375rem; max-width: 100%; padding: 0; border: 0; border-radius: .375rem; background: none; color: var(--soft); font: 450 .8125rem/1.45 var(--sans); text-align: left; cursor: pointer; }
.hb-to:hover { color: var(--text); text-decoration: underline; }
.hb-to span { min-width: 0; overflow-wrap: anywhere; }
.hb-to .ic { flex: none; width: .625rem; height: .625rem; color: var(--faint); }
.hb-day .hb-gone, .hb-end { font-size: .75rem; color: var(--faint); }
.hb-end { margin: .875rem 0 0; text-align: center; }
.hb-acts { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .625rem; }
.hb-bar { display: flex; align-items: center; gap: .625rem; flex-wrap: wrap; padding: .75rem 1.6rem .875rem 2.2rem; border-top: 1px solid var(--ring); font-size: .8438rem; color: var(--soft); }
.hb-bar.hidden, .hb-form.hidden, .hb-top.hidden, .hb-main.hidden, .hb-lock.hidden { display: none; }
.hb-bar span { flex: 1; }
.hb-none { display: grid; place-content: center; justify-items: center; text-align: center; min-height: 13.75rem; height: 100%; gap: .375rem; padding: 1.25rem; font-size: .8438rem; color: var(--faint); }
.hb-none b { color: var(--text); font-size: .9375rem; font-weight: 650; }
.hb-none span { max-width: 26rem; line-height: 1.5; }
.hb-form { min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: .875rem; padding: 1rem 1.6rem 1.25rem 1.25rem; border-left: 1px solid var(--ring); }
.hb-form h3 { margin: 0; font-size: 1.0313rem; font-weight: 650; }
.hb-form textarea { width: 100%; min-height: 14rem; flex: 1 0 14rem; resize: vertical; border: 0; border-radius: .875rem; padding: .625rem .8125rem; background: var(--card); color: var(--text); font: .8125rem/1.5 var(--sans); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.hb-form textarea:focus { outline: none; box-shadow: inset 0 0 0 1.5px var(--accent), 0 0 0 3px var(--accent-glow); }
[data-theme="day"] .hb-form textarea { background: #fff; }
.hb-form fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
.hb-form legend { padding: 0 0 .25rem 4px; font-size: .75rem; font-weight: 500; color: var(--faint); }
.hb-pick { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .375rem; }
.hb-pick label { position: relative; display: block; padding: .5rem .625rem; border-radius: .875rem; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi); font-size: .8125rem; font-weight: 580; color: var(--soft); cursor: pointer; }
.hb-pick label:hover { color: var(--text); }
.hb-pick label:has(:checked) { color: var(--text); background: var(--accent-bg); box-shadow: inset 0 0 0 1.5px var(--accent); }
.hb-pick label:has(:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.hb-pick input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.hb-pick span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hb-pick small { display: block; font-size: .75rem; font-weight: 450; color: var(--faint); }
.hb-hint { margin: 0; font-size: .7813rem; line-height: 1.45; color: var(--faint); }
.hb-hint:empty, .hb-err:empty { display: none; }
.hb-hint.care { color: var(--warn); }
.hb-err { margin: 0; font-size: .8125rem; line-height: 1.45; color: var(--bad); }
.hb-send { display: flex; justify-content: flex-end; gap: .5rem; }
.hb-lock { flex: 1; min-height: 0; overflow-y: auto; padding: .25rem 1.6rem 1.5rem 2.2rem; border-top: 1px solid var(--ring); }
.hb-shut { display: grid; justify-items: center; text-align: center; gap: .625rem; max-width: 34rem; margin: 0 auto; padding: 1.75rem 0 1.5rem; color: var(--soft); font-size: .875rem; line-height: 1.55; }
.hb-shut .tile { display: grid; place-items: center; width: 4rem; height: 4rem; border-radius: 1.375rem; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi); color: var(--accent); }
.hb-shut .tile .ic { width: 1.75rem; height: 1.75rem; }
.hb-shut b { font-size: 1.0313rem; font-weight: 650; color: var(--text); }
.hb-shut p { margin: 0; }
.hb-steps { list-style: none; max-width: 46rem; margin: 0 auto; padding: 0; display: grid; gap: .625rem; }
.hb-steps > li { display: flex; gap: .875rem; padding: 1rem 1.125rem; border-radius: 1.125rem; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.hb-steps > li > div { flex: 1; min-width: 0; }
.hb-n { flex: none; display: grid; place-items: center; width: 1.5rem; height: 1.5rem; border-radius: 50%; background: var(--accent-bg); color: var(--text); font-size: .7813rem; font-weight: 680; }
.hb-steps h3 { margin: 0; font-size: .9375rem; font-weight: 640; line-height: 1.5rem; color: var(--text); }
.hb-steps ul { margin: .25rem 0 0; padding: 0 0 0 1.125rem; font-size: .8438rem; line-height: 1.5; color: var(--soft); }
.hb-steps ul li { margin-top: .1875rem; }
.hb-copy { margin: .625rem 0; }
.hb-copy summary { cursor: pointer; font-size: .8125rem; font-weight: 580; color: var(--soft); border-radius: .5rem; }
.hb-copy summary:hover { color: var(--text); }
.hb-copy pre { margin: .5rem 0 0; max-height: 18rem; overflow: auto; overscroll-behavior: contain; padding: .75rem .875rem; border-radius: .875rem; background: var(--well); color: var(--soft); font: .7813rem/1.55 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.hb-check { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem .875rem; margin-top: .75rem; font-size: .8125rem; color: var(--bad); }
.hb-check span { flex: 1; min-width: 12rem; }
@media (max-width: 760px) {
  #harbor > .harbor-card { width: 100vw; }
  .hb-top, .hb-tabs, .hb-list, .hb-bar, .hb-lock, .hb-form { padding-left: 1.1rem; padding-right: 1.1rem; }
  .hb-top > button { flex: 1; justify-content: center; } .hb-facts { flex-basis: 100%; }
  .hb-note { margin-left: 1.1rem; margin-right: 1.1rem; }
  .hb-main.writing { grid-template-columns: minmax(0, 1fr); } .hb-main.writing .hb-side { display: none; }
  .hb-form { border-left: 0; }
  .hb-day li { flex-wrap: wrap; gap: .5rem .75rem; } .hb-day li > div { flex-basis: calc(100% - 8rem); } /* beside the time and the dot (7.5rem) */
  .hb-day li > .ghost { margin-left: 7.5rem; } /* "Open the shift" goes below the idea */
}
`;

// ---------- DOM ----------
function mount() {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const sheet = document.createElement('div');
  sheet.className = 'sheet hidden';
  sheet.id = 'harbor';
  sheet.innerHTML = `<div class="sheet-card harbor-card" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="hbTitle">
    <div class="staff-dh hb-host" id="hbHost"><canvas class="av" id="hbFace" data-pirate="1" data-bare="1" aria-hidden="true"></canvas>
      <div><h2 class="hero-kicker" id="hbTitle">Harbor</h2><div class="hb-who" id="hbWho"></div><p class="hb-say" id="hbSay" role="status"></p></div>
      <button class="icon" id="hbClose" title="Close (Esc)" aria-label="Close">${icon('close')}</button></div>
    <div class="hb-top" id="hbTop"><div class="hb-facts" id="hbFacts"></div><button type="button" class="soft" id="hbCheck"></button><span class="hb-line" id="hbLine" role="status"></span><span class="hb-file" id="hbFile"></span></div>
    <div class="hb-note bad" id="hbProblem" role="status"></div><div class="hb-note" id="hbSaid" role="status"></div>
    <div class="hb-main" id="hbMain">
      <div class="hb-side"><div class="hb-tabs"><div class="seg" id="hbTabs" role="group" aria-label="What to show">${FILTERS.map(([k, w]) => `<button type="button" data-f="${k}">${w} <small></small></button>`).join('')}<button type="button" data-f="history">History</button></div><span>Nothing reaches a factory until you send it.</span></div>
        <div class="hb-list" id="hbList"></div>
        <div class="hb-bar hidden" id="hbBar"><span id="hbPicked"></span><button type="button" class="ghost small" data-a="clear">Clear</button><button type="button" class="soft" data-a="sendpicked">${icon('paper-plane')}Send as one order</button></div></div>
      <form class="hb-form hidden" id="hbForm" aria-labelledby="hbFormTitle"></form>
    </div>
    <div class="hb-lock hidden" id="hbLock"></div></div>`;
  document.body.appendChild(sheet);

  $('btnHarbor').addEventListener('click', open);
  window.addEventListener('harbor:open', open);
  $('hbClose').addEventListener('click', close);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); else act(e); });
  $('hbList').addEventListener('change', (e) => { const id = e.target.dataset.id; if (!id) return; if (e.target.checked) st.picked.add(id); else st.picked.delete(id); paint(); });
  // Only a click on Send sends. Enter in a field must not: it would start a shift before the access was chosen.
  $('hbForm').addEventListener('submit', (e) => e.preventDefault());
  $('hbForm').addEventListener('click', (e) => { if (e.target.closest('#hbSend')) send(); });
  $('hbForm').addEventListener('input', () => { if (st.form) st.drafts.set(st.form.ids.join(), $('hbText').value); paintForm(); });
  window.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (st.form) closeForm(); else close(); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation(); // the floor's own keys stay quiet under the sheet
  }, true);
}
const isOpen = () => !$('harbor').classList.contains('hidden');
const focusCard = () => document.querySelector('.harbor-card').focus({ preventScroll: true });
function open() {
  if (isOpen()) return;
  st.from = document.activeElement;
  st.said = null;
  $('harbor').classList.remove('hidden');
  markOver();
  paint();
  focusCard();
  if (st.error) load();
}
function close() {
  if (!isOpen()) return;
  $('harbor').classList.add('hidden');
  markOver();
  if (st.from?.isConnected) st.from.focus({ preventScroll: true });
}

// ---------- data ----------
async function api(path, body) {
  let res;
  try { res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-factory': '1' }, body: JSON.stringify(body) } : { cache: 'no-store' }); } catch { throw Object.assign(new Error('Could not reach the factory server.'), { lost: true }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `The factory answered ${res.status}.`), { status: res.status });
  return data;
}
// A stream message that lands while a load is under way is the newer one, so the load gives way to it.
async function load() {
  const n = ++st.seq;
  let h;
  st.loads++;
  try { h = await api('/api/harbor'); } catch (e) {
    if (n !== st.seq) return;
    if (e.status !== 404) { st.error = e.message; st.failedAt = performance.now(); paint(); return; }
    h = { setUp: false, problem: '', old: true }; // a server from before the harbor
  } finally { st.loads--; }
  if (n === st.seq) take(h);
  if (Object.keys(st.marks).length) mark();
}
// The last load failed, yet the server is heard on the stream: load again. Never beside another load (the newer one cancels
// the older), and at most every 3 seconds, however fast the lines come.
function loadAgain() {
  if (!st.error || st.loads || st.again) return;
  st.again = setTimeout(() => { st.again = 0; if (st.error && !st.loads) load(); }, Math.max(0, st.failedAt + 3000 - performance.now()));
}
function take(h) {
  st.seq++;
  st.error = '';
  st.h = h;
  const known = new Map((h.ideas || []).map((i) => [i.id, i]));
  const done = Object.keys(st.marks).filter((id) => ['sent', 'dismissed'].includes(known.get(id)?.state));
  if (done.length) { for (const id of done) delete st.marks[id]; saveMarks(); }
  const fresh = new Set(ideas().filter((i) => i.state === 'new').map((i) => i.id));
  for (const id of st.picked) if (!fresh.has(id)) st.picked.delete(id);
  paint();
}
async function check(reload) {
  if (st.asking) return;
  st.asking = true; st.said = null;
  paint();
  let bad = '';
  try { await api('/api/harbor/check', reload ? { reload: true } : {}); } catch (e) { if (e.status !== 409 && e.status !== 404) bad = e.message; }
  await load();
  st.asking = false;
  if (!bad && !st.error && !st.h?.setUp && !st.h?.problem) bad = st.h?.old ? 'This factory server does not know the harbor yet. Update the factory and restart it.' : 'There is no data/harbor.json yet.';
  if (bad) st.said = { text: bad, bad: true, setup: !!reload };
  paint();
  if (reload && isOpen()) { if (st.h?.setUp) focusCard(); else $('hbSetup')?.focus({ preventScroll: true }); }
}
async function move(id, state) {
  if (st.moving) return;
  st.moving = true; // (the button is not turned off: it would lose the focus)
  try {
    await api(`/api/harbor/ideas/${encodeURIComponent(id)}`, { state });
    if (st.marks[id] != null) { delete st.marks[id]; saveMarks(); }
    local(id, state, null);
    st.said = null;
  } catch (e) { st.said = { text: `That did not work. ${e.message}`, bad: true }; }
  st.moving = false;
  paint();
}
// The stream says the same a moment later.
function local(id, state, jobId) { if (st.h?.ideas) st.h = { ...st.h, ideas: st.h.ideas.map((i) => (i.id === id ? { ...i, state, jobId, stateAt: Date.now() } : i)) }; }

// Notes orders that are already out. Only this is ever tried again, never the order itself.
async function mark() {
  if (st.marking) return;
  st.marking = true;
  for (const i of ideas().filter((x) => x.unmarked)) {
    try {
      await api(`/api/harbor/ideas/${encodeURIComponent(i.id)}`, { state: 'sent', ...(i.jobId ? { jobId: i.jobId } : {}) });
      local(i.id, 'sent', i.jobId);
      delete st.marks[i.id];
    } catch { /* the line at the top says so, with a button */ }
  }
  st.marking = false;
  saveMarks();
  paint();
}

// ---------- the order ----------
const busyIn = (b) => [...(app()?.tracks?.values() || [])].some((t) => t.b === b && !t.ended && !t.replay);
const folders = () => [app()?.S?.defaultCwd, ...(app()?.S?.recentCwds || [])].filter(Boolean);
const standIn = () => { try { return new URLSearchParams(location.search).get('showFolder') || ''; } catch { return ''; } }; // app.js: a folder name for pictures
const radios = (name, list, on) => `<div class="hb-pick">${list.map(([v, w, more]) => `<label title="${esc(w)}"><input type="radio" name="${name}" value="${v}"${v === on ? ' checked' : ''}><span>${esc(w)}</span>${more || ''}</label>`).join('')}</div>`;
const chosen = (name) => $('hbForm').querySelector(`[name="${name}"]:checked`)?.value;

function openForm(ids) {
  const list = ids.map((id) => ideas().find((i) => i.id === id && i.state === 'new')).filter(Boolean);
  if (!list.length || st.form?.sending) return;
  st.form = { ids: list.map((i) => i.id), sending: false };
  st.said = null;
  const all = [0, 1, 2], want = app()?.S?.target, b = want != null && !busyIn(want) ? want : Math.max(0, all.findIndex((x) => !busyIn(x)));
  $('hbForm').innerHTML = `<h3 id="hbFormTitle">${list.length === 1 ? 'Send this idea' : `Send ${list.length} ideas as one order`}</h3>
    <label class="hb-hint" for="hbText">This is exactly what the Foreman gets. Change it as you like.</label><textarea id="hbText" spellcheck="false"></textarea>
    <fieldset><legend>Factory</legend>${radios('hbFactory', all.map((x) => [x, factoryName(x), `<small data-b="${x}"></small>`]), b)}</fieldset><p class="hb-hint" id="hbBusy"></p>
    <label class="field"><span>Folder</span><input id="hbCwd" list="hbCwds" spellcheck="false" autocomplete="off"><datalist id="hbCwds">${(standIn() ? [standIn()] : [...new Set(folders().map(tilde))]).map((f) => `<option value="${esc(f)}">`).join('')}</datalist></label>
    <fieldset><legend>Access</legend>${radios('hbMode', MODES, 'readonly')}</fieldset><p class="hb-hint" id="hbCare"></p>
    <p class="hb-hint">Crew and model are the ones set in the order box.</p>
    <p class="hb-err" id="hbErr" role="alert"></p>
    <div class="hb-send"><button type="button" class="ghost small" data-a="cancel">Cancel</button><button type="button" class="soft" id="hbSend"></button></div>`;
  $('hbText').value = st.drafts.get(st.form.ids.join()) ?? orderText(list);
  $('hbCwd').value = standIn() || tilde(realFolder($('optCwd')?.value, folders()) || app()?.S?.defaultCwd);
  paint();
  $('hbForm').scrollTop = 0;
  $('hbText').focus({ preventScroll: true });
  $('hbText').setSelectionRange(0, 0);
}
function closeForm(sent) {
  if (!st.form || (st.form.sending && !sent)) return;
  const id = st.form.ids[0];
  st.form = null;
  $('hbForm').innerHTML = '';
  paint();
  const back = [...$('hbList').querySelectorAll('[data-a="send"]')].find((b) => b.dataset.id === id);
  if (back) back.focus({ preventScroll: true }); else focusCard();
}
function paintForm() {
  const f = st.form;
  $('hbForm').classList.toggle('hidden', !f);
  $('hbMain').classList.toggle('writing', !!f);
  if (!f) return;
  for (const el of $('hbForm').querySelectorAll('[data-b]')) el.textContent = busyIn(+el.dataset.b) ? 'Busy now' : 'Free';
  $('hbBusy').textContent = busyIn(+chosen('hbFactory')) ? 'That factory is busy. The order goes to a free one. If none is free, the crew starts anyway and gets a floor as soon as there is one.' : '';
  const full = chosen('hbMode') === 'full';
  $('hbCare').textContent = full ? 'Full access lets the crew run any command. The idea is a stranger’s: read the order first.' : '';
  $('hbCare').classList.toggle('care', full);
  $('hbSend').disabled = f.sending;
  setHTML($('hbSend'), `${icon('paper-plane')}${f.sending ? 'Sending…' : 'Send to the factory'}`);
}
async function send() {
  const f = st.form;
  if (!f || f.sending) return;
  const prompt = $('hbText').value.trim(), fail = (m) => { f.sending = false; if (st.h && !st.h.setUp) { st.said = { text: m, bad: true }; paint(); return; } $('hbErr').textContent = m; paintForm(); $('hbSend').focus(); };
  $('hbErr').textContent = '';
  if (!prompt) { $('hbText').focus(); return; } // never sends by itself
  const v = (id) => $(id)?.value || '', w = Number(v('optWorkers')), typed = v('hbCwd').trim();
  const order = { prompt, model: v('optModel'), mode: chosen('hbMode'), maxWorkers: w >= 33 ? 0 : w || undefined, delegate: !!$('optDelegate')?.checked, profileId: v('optProfile'), cwd: (typed !== standIn() && realFolder(typed, folders())) || app()?.S?.defaultCwd, building: Number(chosen('hbFactory')) };
  f.sending = true;
  paint();
  readMarks(); // another tab may have sent one of them
  await load();
  if (st.error) return fail(`${st.error} Nothing was sent.`);
  if (!st.h.setUp) return fail('The harbor was closed in the meantime. Nothing was sent.');
  const fresh = new Set(ideas().filter((i) => i.state === 'new').map((i) => i.id));
  if (!f.ids.every((id) => fresh.has(id))) return fail('One of these ideas was sent or dismissed in the meantime. Nothing was sent. Cancel and pick again.');
  let job;
  try { ({ job } = await api('/api/jobs', order)); } catch (e) {
    return fail(e.lost ? 'The factory server did not answer, so the order may be out or not. Look in the Shift log before you send it again.' : `Nothing was sent. ${e.message}`);
  }
  // From here on the order is out. Whatever fails now, it is not sent again.
  for (const id of f.ids) { st.marks[id] = job?.id || ''; st.picked.delete(id); }
  saveMarks();
  st.drafts.delete(f.ids.join());
  st.sent += f.ids.length;
  const b = Number.isInteger(job?.building) ? job.building : order.building;
  if (b >= 0 && b < BUILDINGS) st.building = b;
  st.said = { text: Number.isInteger(job?.building) ? `Sent to ${factoryName(b)}.` : 'Sent. The crew has started and gets a floor as soon as a factory is free.', job: job?.id };
  closeForm(true);
  mark();
}

// ---------- paint ----------
function setHTML(el, html) { if (el._html === html) return false; el._html = html; el.innerHTML = html; return true; }
function text(id, s) { if ($(id).textContent !== s) $(id).textContent = s; }

function paint() {
  const all = ideas(), n = countOf(all, 'new'), h = st.h || {};
  globalThis.factoryHarbor = signOf(st.h, all, st.sent, st.building);
  text('harCount', n > 99 ? '99+' : String(n));
  $('harCount').classList.toggle('hidden', !n);
  $('btnHarbor').setAttribute('aria-label', n ? `Harbor, ${plural(n, 'new idea')}` : 'Harbor');
  if (!isOpen()) return;
  const locked = !!st.h && !h.setUp, lost = !!st.error && !locked && !st.form && !(st.filter === 'history' ? historyOf(st.h, all).days : listOf(all, st.filter)).length; // lost: the empty list says it, with the button
  if (locked && st.form && !st.form.sending) { if ($('hbForm').contains(document.activeElement)) focusCard(); st.form = null; $('hbForm').innerHTML = ''; } // harbor.json was taken away; what was typed stays in st.drafts
  $('hbTop').classList.toggle('hidden', !h.setUp || !!st.error);
  $('hbMain').classList.toggle('hidden', locked);
  $('hbLock').classList.toggle('hidden', !locked);
  paintHost(all);
  const why = clean(st.error || h.problem, 600), again = $('hbProblem').contains(document.activeElement);
  // (no icon while the server is away: a new one is fetched from it and stays blank)
  if (setHTML($('hbProblem'), why && !lost ? `${st.error ? '' : icon('warning')}<span>${esc(why)}</span>${st.error ? '<button type="button" class="ghost small" data-a="retry">Try again</button>' : ''}` : '') && again) ($('hbProblem').querySelector('button') || document.querySelector('.harbor-card')).focus({ preventScroll: true }); // "Try again" had it
  const open = all.filter((i) => i.unmarked), said = st.said;
  $('hbSaid').classList.toggle('bad', !!(open.length && !st.marking) || !!said?.bad);
  setHTML($('hbSaid'), open.length && !st.marking
    ? `${icon('warning')}<span>The order is out, but the harbor could not note ${open.length === 1 ? 'the idea' : `${open.length} ideas`} as sent. Do not send it again, only mark it.</span><button type="button" class="ghost small" data-a="mark">Mark as sent</button>`
    : said && !(locked && said.setup) ? `${icon(said.bad ? 'warning' : 'check')}<span>${esc(said.text)}</span>${said.job ? `<button type="button" class="ghost small" data-a="shift" data-job="${esc(said.job)}">Open the shift</button>` : ''}` : '');
  if (locked) paintGuide(h);
  else { paintList(all, lost); paintForm(); }
  const at = document.activeElement;
  if (at?.disabled || ($('harbor').contains(at) && !at.getClientRects().length)) focusCard(); // a button that is off swallows every key, Escape too; one that is hidden loses the focus
}
// The banner: who keeps the watch, and how it goes. The look is the one of the Staff tab.
function paintHost(all) {
  const h = st.h, busy = !!(h?.checking || st.asking), L = app()?.staff?.harborer, host = $('hbHost'), face = $('hbFace');
  const w = watchNow(st, all);
  host.dataset.state = w.state;
  host.classList.toggle('care', !!w.care);
  text('hbSay', w.say);
  if (L) {
    const T = portraitTint(L.morph);
    for (const k of ['hi', 'mid', 'lo']) host.style.setProperty(`--h-${k}`, T[k]);
    setHTML($('hbWho'), hostHtml(L.name));
    Object.assign(face.dataset, { morph: L.morph, hat: L.hat, face: w.face }); // app.js repaints it from these
    paintPortrait(face, { morph: L.morph, hat: L.hat, face: w.face, pirate: true, bare: true });
  }
  if (h?.setUp && !st.error) paintTop(h, w.facts, busy, all);
}
function paintTop(h, facts, busy, all) {
  const fact = (f) => `<div class="${f.tone}"><dt>${f.label}</dt><dd>${f.tone ? icon('warning') : ''}<span>${esc(f.value)}</span></dd></div>`;
  const group = (type) => facts.filter((f) => typeof f.value === type).map(fact).join('');
  setHTML($('hbFacts'), ['string', 'number'].map(group).filter(Boolean).map((g) => `<dl>${g}</dl>`).join(''));
  text('hbFile', all.length || st.filter !== 'new' || busy ? fileHint(h.videos) : ''); // else the empty list says it
  setHTML($('hbLine'), busy ? `<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span>${esc(clean(h.line, 200) || 'Checking for new videos')}</span>` : '');
  $('hbCheck').disabled = busy;
  setHTML($('hbCheck'), `${icon('rotate-right')}${busy ? 'Checking…' : 'Check for new videos'}`);
}
// A shift as the shift log has it: null when it is not in there, undefined while the page has not heard of any.
function shiftOf(id) {
  const { S, tracks, hello } = app() || {}, j = S?.jobs.find((x) => x.id === id), seen = tracks?.get(id)?.idents.size || 0;
  return j ? { ...j, live: S.live.has(id), workers: seen > (j.workers || 0) ? seen : j.workers } : hello ? null : undefined;
}
function rowHtml(i) {
  const id = esc(i.id), sent = Date.parse(i.sent), b = (a, w, ic) => `<button type="button" class="ghost small" data-a="${a}" data-id="${id}">${icon(ic)}${w}</button>`;
  const meta = [sureOf(i), timeOf(i) && `At ${timeOf(i)} in the video`, sent && `Came in ${when(sent)}`, i.state === 'sent' && i.stateAt && `Sent ${when(i.stateAt)}`, i.state === 'dismissed' && i.stateAt && `Dismissed ${when(i.stateAt)}`];
  const open = st.open === i.id, about = `<div class="hb-meta">${meta.filter(Boolean).map((m) => `<span>${esc(m)}</span>`).join('')}</div>${i.warnings?.length ? `<div class="hb-warn">${icon('warning')}<span>Read this one with care: ${esc(i.warnings.slice(0, 3).map((w) => clean(w, 200)).join('; '))}${i.warnings.length > 3 ? ` (and ${i.warnings.length - 3} more)` : ''}</span></div>` : ''}`;
  const more = `<button type="button" class="ghost small" data-a="detail" data-id="${id}" aria-expanded="${open}"${open ? ' aria-controls="hbIdea"' : ''} aria-label="Details: ${esc(clean(i.text, 80))}">${icon('chevron-down')}Details</button>`;
  const acts = i.state === 'new' ? b('send', 'Send to a factory', 'paper-plane') + b('dismissed', 'Dismiss', 'close')
    : (i.jobId && !open ? `<button type="button" class="ghost small" data-a="shift" data-id="${id}" data-job="${esc(i.jobId)}">${icon('eye')}Open the shift</button>` : '') + b('new', 'Bring back', 'rotate-left');
  return `<article class="hb-row${st.picked.has(i.id) || st.form?.ids.includes(i.id) ? ' on' : ''}">${i.state === 'new' ? `<label class="toggle" title="Pick for one order"><input type="checkbox" data-a="tick" data-id="${id}" aria-label="Pick: ${esc(clean(i.text, 80))}"${st.picked.has(i.id) ? ' checked' : ''}></label>` : ''}<div><div class="hb-head"><b>${esc(clean(i.text))}</b>${more}</div>${i.change ? `<p><i>Would change:</i> ${esc(clean(i.change))}</p>` : ''}
    ${open ? ideaHtml(i, ideas(), shiftOf, icon) : about}<div class="hb-acts">${acts}</div></div></article>`;
}
function paintList(all, lost) {
  for (const b of $('hbTabs').children) {
    const on = b.dataset.f === st.filter, n = String(countOf(all, b.dataset.f)), small = b.querySelector('small'); // History has no count
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
    if (small && small.textContent !== n) small.textContent = n;
  }
  const rows = listOf(all, st.filter), el = $('hbList'), h = st.h, past = st.filter === 'history' && historyOf(h, all);
  const none = lost ? ['No answer from the factory server', `The ${past ? 'history shows' : 'ideas show'} up here as soon as it answers.<br><button type="button" class="ghost small" data-a="retry" style="margin-top:.75rem">Try again</button>`]
    : !h ? ['', 'Opening the harbor…']
      : past ? noHistory(past) : st.filter === 'sent' ? ['Nothing sent yet', 'Ideas you send to a factory land here, each with a link to its shift.']
        : st.filter === 'dismissed' ? ['Nothing dismissed', 'Ideas you dismiss wait here in case you want one back.']
          : all.length ? ['No new ideas', 'You have been through all of them. Send another video to your inbox account to get more.']
            : emptyOf({ ...h, checking: h.checking || st.asking });
  const at = el.contains(document.activeElement) ? document.activeElement : null, a = at?.dataset.a, id = at?.dataset.id, n = at?.dataset.n, row = at ? [...el.children].indexOf(at.closest('.hb-row')) : -1;
  if (setHTML(el, (past ? historyHtml(past, shiftOf, icon) : rows.map(rowHtml).join('')) || `<div class="hb-none">${none[0] ? `<b>${none[0]}</b>` : ''}<span>${none[1]}</span></div>`) && at) { // the focus stays where it was, or goes to the idea that moved up
    const same = [...el.querySelectorAll('[data-a]')].find((x) => x.dataset.a === a && x.dataset.id === id && x.dataset.n === n);
    const next = same || el.children[Math.min(Math.max(row, 0), rows.length - 1)]?.querySelector('.hb-acts button');
    if (next) next.focus({ preventScroll: !!same }); else focusCard();
  }
  $('hbBar').classList.toggle('hidden', !st.picked.size || st.filter !== 'new' || !!st.form);
  text('hbPicked', `${plural(st.picked.size, 'idea')} picked`);
}
// Opens or closes the details of an idea. from: the button that was clicked, which stays where it is if all of it fits.
function showIdea(id, from) {
  const list = $('hbList'), y = from?.getBoundingClientRect().top;
  st.open = from && st.open === id ? null : id;
  if (!from) st.filter = ideas().find((i) => i.id === id)?.state || st.filter;
  paint();
  const b = [...list.querySelectorAll('[data-a="detail"]')].find((x) => x.dataset.id === id);
  if (!b) return;
  if (from) list.scrollTop += b.getBoundingClientRect().top - y; else b.focus({ preventScroll: true });
  if (!st.open) return;
  const l = list.getBoundingClientRect(), r = b.closest('.hb-row').getBoundingClientRect(), up = r.top - l.top - 4, down = r.bottom - l.bottom + 8;
  if (up < 0 || down > 0) list.scrollTop += up < 0 ? up : Math.min(up, down);
}
function paintGuide(h) {
  setHTML($('hbLock'), guideHtml(icon));
  $('hbSetup').disabled = st.asking;
  setHTML($('hbSetup'), `${icon('check')}${st.asking ? 'Checking…' : 'Check my setup'}`);
  text('hbSetupSaid', st.asking ? '' : st.said?.setup ? st.said.text : h.problem || '');
}

// ---------- actions ----------
async function copy(b) {
  const s = b.querySelector('span');
  try { await navigator.clipboard.writeText(STEPS[b.dataset.n].copy.text); s.textContent = 'Copied'; } catch { s.textContent = 'Blocked'; }
  setTimeout(() => { s.textContent = 'Copy'; }, 1400);
}
async function act(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const { a, id, f, job } = b.dataset;
  if (f) { st.filter = f; paint(); $('hbList').scrollTop = 0; } else if (b.id === 'hbCheck') check();
  else if (a === 'setup') check(true);
  else if (a === 'retry') load();
  else if (a === 'mark') mark();
  else if (a === 'copy') copy(b);
  else if (a === 'detail') showIdea(id, b);
  else if (a === 'goto') showIdea(id);
  else if (a === 'send') openForm([id]);
  else if (a === 'sendpicked') openForm(listOf(ideas(), 'new').map((i) => i.id).filter((x) => st.picked.has(x)));
  else if (a === 'clear') { st.picked.clear(); paint(); focusCard(); } else if (a === 'cancel') closeForm();
  else if (a === 'dismissed' || a === 'new') { if (st.form?.ids.includes(id)) closeForm(); await move(id, a); } else if (a === 'shift') {
    try { await app().openShift(job); close(); } catch (err) { st.said = { text: `That shift could not be opened. ${err.message}`, bad: true }; paint(); }
  }
}

readMarks();
mount();
window.addEventListener('factory:stream', ({ detail: m }) => {
  if (m?.type === 'hello') load(); // the server is new or was away
  else if (m?.type === 'harbor' && m.harbor) take(m.harbor);
  else if (m?.type === 'harbor') { st.h = withLine(st.h, m.line); paint(); loadAgain(); } // no st.seq: a load under way brings more than this
  else if (m?.type === 'staff' || m?.type === 'jobs') setTimeout(paint); // app.js hears this message after us: a moment later the name and the shifts are the new ones
  else if (st.form) paintForm();
});
window.addEventListener('factory:lost', () => load()); // the stream broke off: does the server still answer?
new MutationObserver(paint).observe(document.documentElement, { attributeFilter: ['data-theme'] }); // the banner's tint is another one by day
load();
setInterval(() => { if (isOpen() && !document.hidden) paint(); }, 30000); // "any moment now"
window.factoryHarborSheet = { open, close };
