// The names of the three factory buildings: what they are called now, how a name fits its billboard, and the little
// editor that opens over a tab or a label. The server keeps and cleans them (server/names.js); app.js feeds what it says
// to setFactories(), and everybody who shows a building asks factoryName(i). Safe to import without a page (tests).
export const NAME_MAX = 24;
export const defaultName = (i) => `Factory ${i + 1}`;

let list = []; // per building: { name }; '' or nothing = the default. More fields may join (see server/names.js).
export const factoryName = (i) => (list[i] && list[i].name) || defaultName(i);
// Takes the server's list (an older server sends none). Returns whether any name on screen changed.
export function setFactories(next) {
  const before = [0, 1, 2].map(factoryName).join('\n');
  list = Array.isArray(next) ? next.map((f) => ({ ...f, name: f && typeof f.name === 'string' ? f.name : '' })) : [];
  return [0, 1, 2].map(factoryName).join('\n') !== before;
}

// How a name sits on the billboard: one line at full size, a long one smaller, or two lines where that reads clearly
// bigger. `measure(text, size)` is the drawn width. Never wider than maxW.
export function signLayout(text, measure, { maxW, size = 132, two = 78 }) {
  const fit = (lines, cap) => {
    let s = cap;
    // twice: the letters' width is not quite linear in the size (hinting)
    for (let k = 0; k < 2; k++) s = Math.min(s, Math.floor((s * maxW) / Math.max(maxW, ...lines.map((l) => measure(l, s)))));
    return { lines, size: s, wide: Math.max(...lines.map((l) => measure(l, s))) };
  };
  let best = fit([text], size);
  const words = text.split(' ');
  for (let k = 1; k < words.length; k++) {
    const pair = fit([words.slice(0, k).join(' '), words.slice(k).join(' ')], two);
    // of two splits as big as each other, the evener one
    if (best.lines.length > 1 ? pair.size > best.size || (pair.size === best.size && pair.wide < best.wide) : pair.size > best.size * 1.15) best = pair;
  }
  return best;
}

// ---------- the editor ----------
// A pill with a text field laid over whatever was clicked. It lives in <body>, not in the tab: tabs and labels are
// rebuilt while a shift runs, and the editor must not lose what is being typed.
let open = null;
export const renaming = () => !!open;
// at(): the DOMRect to sit on (asked every frame: labels move with the camera). save(name) sends it.
// back: the element that gets the keyboard focus again (left out for a mouse).
export function openRename(i, { at, save, back = null }) {
  if (open) open.close(true);
  const was = factoryName(i);
  const box = document.createElement('div');
  box.className = 'nm-edit';
  box.innerHTML = '<input type="text" spellcheck="false" autocomplete="off" enterkeyhint="done"><span>Enter to save</span>';
  const input = box.querySelector('input');
  input.maxLength = NAME_MAX;
  input.value = was;
  input.placeholder = defaultName(i);
  input.setAttribute('aria-label', `Name of ${was}. Leave it empty for ${defaultName(i)}`);
  let raf = 0;
  const place = () => {
    const r = at();
    if (r && r.width) {
      const w = box.offsetWidth, h = box.offsetHeight;
      box.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left)))}px`;
      box.style.top = `${Math.round(Math.max(8, Math.min(innerHeight - h - 8, r.top + (r.height - h) / 2)))}px`;
    }
    raf = requestAnimationFrame(place);
  };
  const me = {
    close(keep, focus) {
      if (open !== me) return;
      open = null;
      cancelAnimationFrame(raf);
      const name = input.value.trim();
      box.remove(); // fires blur: `open` is already clear, so it does nothing
      if (keep && name !== was) save(name);
      if (focus) { const el = back && back(); if (el) el.focus(); }
    },
  };
  open = me;
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // the page's one-key shortcuts and its Esc stay out of it
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); me.close(true, true); }
    else if (e.key === 'Escape') { e.preventDefault(); me.close(false, true); }
  });
  input.addEventListener('blur', () => { if (document.hasFocus()) me.close(true); }); // another window in front is not an answer
  document.body.appendChild(box);
  place();
  input.focus();
  input.select();
}
