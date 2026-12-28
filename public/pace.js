// How fast the floor has to be drawn. Somebody at the page (moving, typing, turning the town) gets every frame the screen
// can show. A page nobody has touched for a while, or whose window is in the background, gets 30 a second: the crew
// moves as before and the processor and the graphics chip rest half the time.
export const RESTS_AFTER = 15000; // ms without a hand on the page
let touched = typeof performance !== 'undefined' ? performance.now() : 0;
export function watched(now) { return document.hasFocus() && now - touched < RESTS_AFTER; }
// true: skip this frame. 24 ms: every second frame of a 60 or 75 Hz screen, every fourth of a 144 Hz one, so the steps stay even.
export function skips(paced, now, last) { return paced && now - last < 24; }

// The frame between two drawn ones is not even asked for: requestAnimationFrame() alone makes the browser go through the
// page's styles, layout, paint and layers, drawn or not. So a paced loop sleeps past the next screen refresh first and asks
// then. All loops wait in one row and wake in the order they came (the counts on the page read what the scenes have stepped).
const NAP = 20; // ms after the frame's start: past the next refresh of a 60 Hz screen (16.7), well before the one after (33.3)
const LATE = 8; // ms: a timer this late misses that refresh
const row = [];
let nap = 0, due = 0, late = 0, awake = 0; // the timer and when it is due; how often it came late; until when every frame is asked for
function wake() {
  clearTimeout(nap); nap = 0;
  for (const f of row.splice(0)) requestAnimationFrame(f);
}
function up() {
  const t = performance.now();
  // Late once is a busy moment. Late again and again is a computer that rounds its timers (Windows on battery): every frame
  // is asked for, as without a nap, and ten seconds later the next nap is the trial.
  late = t - due > LATE ? late + 1 : Math.max(0, late - 0.1);
  if (late >= 3) { late = 2; awake = t + 10000; }
  wake();
}
// f(now) with the next frame a page at this pace draws. now: the present frame's own time.
export function nextFrame(f, paced, now) {
  if (!paced || now < awake) { requestAnimationFrame(f); return; }
  row.push(f);
  const t = performance.now(), at = Math.max(t, now + NAP);
  if (nap && at <= due) return;
  clearTimeout(nap); // the nap is counted from the latest drawn frame, or loops out of step would wake each other in between
  due = at; nap = setTimeout(up, at - t);
}
// f with whatever is drawn next: at once with the next frame, or together with the loops that are napping
export function withFrame(f) { if (nap) row.push(f); else requestAnimationFrame(f); }

if (typeof window !== 'undefined' && window.addEventListener) {
  const hand = () => { touched = performance.now(); if (nap) wake(); };
  for (const t of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchmove']) window.addEventListener(t, hand, { passive: true, capture: true });
  // back in front, or shown again (a hidden page's timers sleep for up to a minute): the very next frame is drawn
  window.addEventListener('focus', () => { if (nap) wake(); });
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', () => { if (nap) wake(); });
}
