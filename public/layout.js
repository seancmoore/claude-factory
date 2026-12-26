// The layout: the world is the page and everything else floats over it. Four sides, one thing open on each: places and
// numbers on top, words left, people right, the order at the bottom. This file only decides WHAT is open and tells the
// camera how much of the window is free; what the panels hold is app.js's business, how they look is world.css's.
//   body[data-left]   ''  | talk | read      the conversation, or its wide reading page
//   body[data-right]  ''  | crew | worker    the crew list, or one worker (or the Foreman)
//   body[data-order]  compose | status | reply | slim | none    the four shapes of the order box
//   body[data-where]  town | floor
// app.js calls sync() after every repaint; nothing here runs per frame.
const $ = (id) => document.getElementById(id);
const B = globalThis.document?.body, H = globalThis.document?.documentElement; // (no page in the tests)
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// The page's font size changes with the window only; asking for it makes the browser settle every style change first (60 ms
// an event with a long activity list open), so it is asked once per window size.
let remPx = 0;
const rem = () => remPx || (remPx = parseFloat(getComputedStyle(H).fontSize) || 16);
globalThis.addEventListener?.('resize', () => { remPx = 0; }, true);
const SPRING = 'linear(0, .009, .037 2.1%, .15 4.6%, .55 11.4%, .72 14.9%, .855 18.8%, .953 23.4%, 1.012 28.9%, 1.034 33.2%, 1.039 38.6%, 1.012 56%, 1.002 68%, 1)';
// sizes in rem, the same numbers as world.css
export const SIZE = { gap: 1.15, top: 4.8, talk: 25, read: 47, rail: 4.15, crew: 21.5, worker: 24.5 };

// Pure: which shape the order box takes. f: facts about the shift on screen, want: what the owner last asked for.
export function orderShape(f, want, left) {
  if (f.replay) return want === 'reply' ? 'reply' : 'none';
  if (!f.meta) return want === 'fold' || (f.block && f.others && want !== 'compose') ? 'slim' : 'compose';
  if (f.block) return 'slim';
  if (want === 'reply') return 'reply';
  return f.waiting && left === 'read' ? 'reply' : 'status';
}
// Pure: how many px each side of a w x h window the open panels cover (scene3d.setFree). r: px per rem.
export function freeArea({ w, h, r, left, right, rail, order, orderH }) {
  const S = SIZE, phone = w < 760;
  const f = { l: 0, t: Math.round(S.top * r), r: 0, b: Math.round(orderH ? orderH + S.gap * r * 1.6 : S.gap * r) };
  if (phone) return f;
  if (left) f.l = Math.round((S.gap + S[left]) * r);
  if (right) f.r = Math.round((S.gap + S.rail + S[right]) * r);
  else if (rail) f.r = Math.round((S.gap + 3.5) * r * 0.5);
  // the order box is a window in front of the town: the town only makes room for part of it
  if (order === 'compose') f.b = Math.round(f.b * 0.62);
  return f;
}

export function createLayout(A) {
  const ui = { left: '', crew: false, want: '', job: null, nums: false, zen: false, folded: new Set(), answered: null, said: null, seen: 0 };
  let shape = '', freeKey = '', last = {}, box = null, wasLeft = '';
  const order = $('composer'), log = $('log'), menu = $('menu');
  const narrow = () => innerWidth < 1180;
  const phone = () => innerWidth < 760;

  // ---------- what is open ----------
  function setLeft(v, byUser) {
    if (ui.left === v) return;
    if (byUser) { if (v) ui.folded.delete(ui.job); else if (ui.left === 'read') ui.folded.add(ui.job); } // (the chatter folded away does not hold back the answer)
    ui.left = v;
    if (v && (narrow() || v === 'read') && (ui.crew || A.S.selected) && !(v === 'read' && innerWidth >= 1900)) { ui.crew = false; if (A.S.selected) A.selectWorker(null); }
    sync();
    if (v) requestAnimationFrame(() => log.dispatchEvent(new Event('scroll')));
  }
  function setCrew(on) {
    ui.crew = on;
    if (on && A.S.selected) A.selectWorker(null);
    if (on) makeRoom();
    sync();
  }
  // Words and people share the picture: a reading page gives way to a panel on the right, a narrow window shows one.
  function makeRoom() {
    if (narrow()) ui.left = '';
    else if (ui.left === 'read' && innerWidth < 1900) ui.left = 'talk';
  }
  function setMenu(on) {
    if (menu.classList.contains('on') === on) return;
    menu.classList.toggle('on', on);
    menu.inert = !on;
    $('btnMenu').setAttribute('aria-expanded', String(on));
    $('btnMenu').classList.toggle('on', on);
    if (on) for (const b of menu.querySelectorAll('[data-via]')) { const m = /(\d+)\s*$|^(\d+)/.exec(($(b.dataset.via)?.textContent || '').trim()); b.querySelector('.row-n').textContent = m ? m[1] || m[2] : ''; }
  }
  function setZen(on) { ui.zen = on; B.classList.toggle('zen', on); setMenu(false); if (on && document.activeElement) document.activeElement.blur(); push(); }
  function setNums(on) { ui.nums = on; B.classList.toggle('nums-open', on); }

  // ---------- one pass: read the facts, set the attributes ----------
  function sync() {
    const f = A.facts();
    if (f.job !== ui.job) {
      ui.job = f.job; ui.want = ui.want === 'compose' && !f.meta ? 'compose' : document.activeElement === $('prompt') && f.live ? 'reply' : '';
      ui.answered = f.answers; ui.said = f.said; ui.seen = 0;
      ui.left = f.meta && f.done && f.answers && !ui.folded.has(f.job) && !phone() ? 'read' : '';
      if (!f.meta) ui.crew = false;
      caption('');
    } else if (f.meta && f.answers > ui.answered) {
      ui.answered = f.answers;
      if (f.live && !ui.folded.has(f.job) && !phone() && !f.block && !f.worker && !ui.crew) ui.left = 'read';
    }
    // back at work after an answer: the page folds to the conversation, so the new message is seen landing
    if (last.job === f.job && last.waiting && f.running && ui.left === 'read') ui.left = 'talk';
    if (f.worker && !last.worker) makeRoom();
    const left = f.meta && !f.block ? ui.left : '', right = f.block ? '' : f.worker ? 'worker' : ui.crew && f.meta ? 'crew' : '';
    const next = orderShape(f, ui.want, left), rail = f.crew > 0 && f.meta && !f.block;
    const opens = right === 'crew' && B.dataset.right !== 'crew';
    set('left', left); set('right', right); set('where', f.block ? 'town' : 'floor'); set('rail', rail ? '1' : ''); set('shift', !f.meta ? 'none' : f.replay ? 'replay' : f.running ? 'running' : f.waiting ? 'waiting' : 'ended');
    $('words').inert = !left; $('crew').inert = right !== 'crew'; $('rail').inert = !rail;
    if (opens) A.crewOpens?.();
    if (next !== shape) morph(next);
    const n = f.meta ? f.entries : 0;
    if (left || !f.meta) ui.seen = n;
    const c = $('talkCount'), unseen = Math.max(0, n - ui.seen);
    if (c.textContent !== String(unseen)) c.textContent = String(unseen);
    c.classList.toggle('hidden', !unseen);
    $('btnTalk').inert = !f.meta || f.block || !!left;
    if (f.said && f.said !== ui.said) { ui.said = f.said; if (!left && !f.block && !f.quiet && shape === 'status' && !f.waiting) caption(f.said); }
    else if (left || right || shape !== 'status') caption('');
    const lim = $('stLimitBar').style.width || '0%', ring = $('stLimitBar').parentElement;
    if (ring.style.getPropertyValue('--pct') !== lim) ring.style.setProperty('--pct', lim);
    const wide = left === 'read' ? 'Narrower' : 'Wider';
    if ($('btnWide').title !== wide) $('btnWide').title = wide;
    last = f;
    const real = f.real || f.resumable;
    B.classList.toggle('no-msg', !!f.meta && !real);
    for (const id of ['rpCarry', 'stCarry']) $(id).classList.toggle('hidden', !f.resumable);
    const ph = !f.meta ? 'Give the Foreman an order' : f.waiting ? 'Reply to the Foreman, the crew remembers this shift' : f.live ? 'Message the Foreman, he reads it when this turn ends' : 'What should they do next?';
    if ($('prompt').placeholder !== ph) $('prompt').placeholder = ph;
    const tab = left === 'read' && f.answers ? 'Answer' : 'Shift', ex = $('btnExport'), pr = $('btnProblems'), pn = pr && !pr.classList.contains('pr-none') ? (pr.textContent.match(/\d+/) || [''])[0] : '';
    if ($('tabShift').textContent !== tab) $('tabShift').textContent = tab;
    ex.classList.toggle('hidden', !f.job); if (f.job && ex.dataset.id !== f.job) { ex.dataset.id = f.job; ex.href = `/api/jobs/${encodeURIComponent(f.job)}/export?format=md`; }
    $('tabProblems').classList.toggle('hidden', !pn); $('tabProblems').lastChild.textContent = pn;
    if (left === 'read' && wasLeft !== 'read' && f.answers) { A.toAnswer(); setTimeout(A.toAnswer, 660); }
    if (left && !wasLeft) A.wordsOpen?.();
    wasLeft = left;
    push();
  }
  function set(k, v) { if (B.dataset[k] !== v) B.dataset[k] = v; }

  // The order box changes shape as one object: its size springs from the old one to the new one, the contents fade in.
  function morph(next) {
    const from = shape && shape !== 'none' ? { width: order.offsetWidth + 'px', height: order.offsetHeight + 'px' } : null;
    shape = next;
    set('order', next);
    order.inert = next === 'none';
    if (box) box.cancel();
    if (from && next !== 'none' && !calm() && order.animate) {
      const to = { width: order.offsetWidth + 'px', height: order.offsetHeight + 'px' };
      try { box = order.animate([from, to], { duration: 620, easing: SPRING }); } catch { box = null; }
      for (const el of order.children) if (el.offsetParent) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 90, fill: 'backwards', easing: 'ease-out' });
    }
  }
  // Tell the camera and the bottom row where the free middle is.
  // The two heights come from an observer: asking the page itself on every pass made it lay itself out in mid-frame.
  // They are asked for only when the box has just changed its shape or the window its size.
  let ohSet = '', oh = 0, ph = 0, asked = '';
  function push(fresh) {
    const r = rem(), zen = ui.zen, D = B.dataset, ask = shape + '|' + innerWidth + 'x' + innerHeight;
    if (!fresh && (ask !== asked || typeof ResizeObserver === 'undefined')) { oh = order.offsetHeight; ph = $('replay').offsetHeight; }
    asked = ask;
    const f = freeArea({ w: innerWidth, h: innerHeight, r, left: zen ? '' : D.left, right: zen ? '' : D.right, rail: !zen && D.rail, order: shape, orderH: zen ? 0 : shape === 'none' ? ph : oh });
    if (zen) f.t = Math.round(1.2 * r);
    const key = Object.values(f).join() + innerWidth + 'x' + innerHeight;
    const high = (shape === 'none' ? ph : oh) + 'px';
    if (high !== ohSet) H.style.setProperty('--oh', ohSet = high); // on the root: it restyles the whole page
    if (key === freeKey) return;
    freeKey = key;
    // the bottom row sits in the middle of what is free, never under a side panel; beside a page it sits under the page
    const page = D.left === 'read' && !phone();
    H.style.setProperty('--cx', (page ? (SIZE.gap + SIZE.read / 2) * r : phone() ? innerWidth / 2 : D.left ? (f.l + innerWidth - (D.right ? f.r : 0)) / 2 : innerWidth / 2) + 'px');
    H.style.setProperty('--fl', f.l + 'px'); H.style.setProperty('--fr', f.r + 'px');
    A.setFree(f);
  }

  // ---------- the Foreman's last line, over the pill ----------
  let capT = 0;
  function caption(text, o = {}) {
    const c = $('caption');
    clearTimeout(capT);
    if (!text) { c.classList.remove('on'); return; }
    c.firstElementChild.textContent = text.length > 150 ? text.slice(0, 149).replace(/\s+\S*$/, '') + '…' : text;
    c.classList.toggle('bad', !!o.bad);
    c.classList.add('on');
    capT = setTimeout(() => c.classList.remove('on'), o.bad ? 14000 : 8000);
  }

  // What lies over the picture, as marks on <body> for the style sheets: data-over "open" (a sheet) or "leaving" (it fades
  // out), data-toast. An observer runs before the next frame, so the page changes in the same one.
  const over = () => {
    const open = [...document.querySelectorAll('body > .sheet:not(.hidden)')], t = $('toast');
    mark('over', open.length ? (open.some((s) => !s.classList.contains('leaving')) ? 'open' : 'leaving') : null);
    mark('toast', t && !t.classList.contains('hidden') ? '1' : null);
  };
  const mark = (k, v) => { if (v == null) { if (k in B.dataset) delete B.dataset[k]; } else set(k, v); };
  const watched = new WeakSet(), classes = new MutationObserver(over);
  const watch = () => { for (const el of [...document.querySelectorAll('body > .sheet'), $('toast')]) if (el && !watched.has(el)) { watched.add(el); classes.observe(el, { attributes: true, attributeFilter: ['class'] }); } over(); };
  new MutationObserver(watch).observe(B, { childList: true }); // (the add-ons bring sheets of their own)
  watch();

  // ---------- wiring ----------
  $('btnMenu').onclick = () => setMenu(!menu.classList.contains('on'));
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (!['btnSound', 'btnTheme'].includes(b.id)) setMenu(false);
  });
  document.addEventListener('click', (e) => { const v = e.target.closest('[data-via]'); if (v) { const b = $(v.dataset.via); if (b) b.click(); } });
  document.addEventListener('pointerdown', (e) => {
    if (menu.classList.contains('on') && !e.target.closest('#menu, #btnMenu')) setMenu(false);
  });
  $('btnSettings').onclick = () => A.openHall('settings');
  $('btnZen').onclick = () => setZen(true);
  $('btnUnzen').onclick = () => setZen(false);
  $('btnKeys').onclick = () => window.factoryPalette?.openKeys?.();
  $('btnFind').onclick = () => window.factoryPalette?.open?.();
  $('prompt').addEventListener('input', () => B.classList.toggle('has-text', !!$('prompt').value.trim()));
  $('brand').onclick = () => A.town();
  $('stats').onclick = () => setNums(!ui.nums);
  $('stats').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setNums(!ui.nums); } });
  $('btnTalk').onclick = () => { setLeft(last.done ? 'read' : 'talk', true); $('btnFold').focus({ preventScroll: true }); };
  $('btnFold').onclick = () => { setLeft('', true); $('btnTalk').focus({ preventScroll: true }); };
  $('btnWide').onclick = () => setLeft(ui.left === 'read' ? 'talk' : 'read', true);
  $('btnCrew').onclick = () => setCrew(!ui.crew || !!A.S.selected);
  $('btnCrewFold').onclick = () => setCrew(false);
  $('railFaces').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.w) A.selectWorker(A.S.selected === b.dataset.w ? null : b.dataset.w); else setCrew(true); });
  $('btnForeman').onclick = () => A.selectWorker(A.S.selected === 'foreman' ? null : 'foreman');
  $('btnMsg').onclick = () => write();
  $('btnCompose').onclick = () => compose();
  $('btnOrderFold').onclick = () => { ui.want = 'fold'; $('prompt').blur(); sync(); $('btnCompose').focus({ preventScroll: true }); };
  $('prompt').addEventListener('focus', () => {
    B.classList.toggle('typing', !last.meta);
    const f = A.facts();
    if (!f.meta) { if (ui.want !== 'compose') { ui.want = 'compose'; sync(); } return; }
    // an order for a shift that cannot take it (a demo, or one that has ended and is not being continued) is a new shift
    if (f.real || $('optResume').checked) { if (ui.want !== 'reply') { ui.want = 'reply'; sync(); } } else if (!f.replay || !f.resumable) compose(true);
    else { ui.want = 'reply'; sync(); }
  });
  $('prompt').addEventListener('blur', () => {
    B.classList.remove('typing');
    setTimeout(() => { if (ui.want === 'reply' && !order.contains(document.activeElement) && !$('prompt').value.trim() && !$('optResume').checked && document.hasFocus()) { ui.want = ''; sync(); } }, 160);
  });
  order.addEventListener('submit', () => setTimeout(() => { if (ui.want === 'reply') { ui.want = ''; $('prompt').blur(); sync(); } }, 0));
  // the order is on its way: the box folds and lets go of the keys, so the floor is bright and the shortcuts work at once
  order.addEventListener('sent', () => { ui.want = ''; $('prompt').blur(); sync(); });
  $('optResume').addEventListener('change', () => { if (!$('optResume').checked) { ui.want = ''; $('prompt').blur(); sync(); } });
  addEventListener('resize', () => { freeKey = asked = ''; sync(); });
  if (typeof ResizeObserver !== 'undefined') {
    const seen = new ResizeObserver((es) => {
      for (const e of es) { const h = Math.round(e.borderBoxSize?.[0]?.blockSize ?? e.target.offsetHeight); if (e.target === order) oh = h; else ph = h; }
      push(true);
    });
    seen.observe(order, { box: 'border-box' }); seen.observe($('replay'), { box: 'border-box' });
  }
  // an error line nobody can see (the conversation is folded, or there is no shift yet) is said out loud over the order
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains('err') && !A.S.instant && !B.dataset.left) caption(n.textContent.trim(), { bad: true }); }).observe(log, { childList: true });
  // the live line of the pill keeps the newest row of the feed (app.js ticker) until the next one
  new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains('tick')) requestAnimationFrame(() => { $('lcFeed').innerHTML = n.innerHTML; }); }).observe($('ticker'), { childList: true });

  // Write to the Foreman: a message for a running shift, else a new order.
  function write() { const f = A.facts(); if (f.meta && f.real && !f.block) { ui.want = 'reply'; sync(); $('prompt').focus(); } else compose(); }
  function compose(keep) { if (A.facts().meta) A.newOrder(); ui.want = 'compose'; sync(); if (!keep || document.activeElement !== $('prompt')) $('prompt').focus(); B.classList.add('typing'); }

  // Esc folds the top thing. true: something folded.
  function esc() {
    if (ui.zen) { setZen(false); return true; }
    if (menu.classList.contains('on')) { setMenu(false); $('btnMenu').focus(); return true; }
    const p = $('prompt'), at = document.activeElement;
    if (at !== p && order.contains(at) && /INPUT|SELECT/.test(at.tagName)) { at.blur(); return true; }
    if (document.activeElement === p || ui.want === 'reply') { if ($('optResume').checked) $('optResume').click(); p.blur(); if (last.meta) ui.want = ''; sync(); return true; }
    if (A.S.selected) { A.selectWorker(null); return true; }
    if (ui.crew) { setCrew(false); return true; }
    if (ui.left) { setLeft('', true); return true; }
    if (shape === 'compose') { ui.want = 'fold'; sync(); return true; }
    return false;
  }
  // The one-key shortcuts that belong to the layout. true: handled.
  function key(e) {
    const k = e.key.toLowerCase();
    if (k === '/') { e.preventDefault(); write(); return true; }
    if (k === '.') { setZen(!ui.zen); return true; }
    if (k === 'm') { setMenu(!menu.classList.contains('on')); if (menu.classList.contains('on')) menu.querySelector('button').focus(); return true; }
    if (k === 'n') { setNums(!ui.nums); return true; }
    if (k === 't') { if (last.meta && !last.block) setLeft(ui.left ? '' : last.done ? 'read' : 'talk', true); return true; }
    if (k === 'w') { if (last.meta && !last.block) setCrew(!ui.crew || !!A.S.selected); return true; }
    if (k === 'd') { $('btnTheme').click(); return true; }
    return false;
  }
  // how many faces the rail can show in this window
  const railMax = () => Math.max(3, Math.floor((innerHeight - 15 * rem()) / (2.9 * rem())));
  sync();
  return { ui, sync, refit() { freeKey = asked = ''; sync(); }, esc, key, caption, setLeft, setCrew, setZen, setMenu, railMax, compose, write };
}
