// How fast the floor has to be drawn. Somebody at the page (moving, typing, turning the town) gets every frame the screen
// can show. A page nobody has touched for a while, or whose window is in the background, gets 30 a second: the crew
// moves as before and the processor and the graphics chip rest half the time.
export const RESTS_AFTER = 15000; // ms without a hand on the page
let touched = typeof performance !== 'undefined' ? performance.now() : 0;
if (typeof window !== 'undefined' && window.addEventListener) {
  for (const t of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'touchmove']) window.addEventListener(t, () => { touched = performance.now(); }, { passive: true, capture: true });
}
export function watched(now) { return document.hasFocus() && now - touched < RESTS_AFTER; }
// true: skip this frame. 24 ms: every second frame of a 60 or 75 Hz screen, every fourth of a 144 Hz one, so the steps stay even.
export function skips(paced, now, last) { return paced && now - last < 24; }
