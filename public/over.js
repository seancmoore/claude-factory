// What lies over the picture, as marks on <body> for the style sheets: data-over "open" (a sheet) or "leaving" (it fades
// out), data-toast. Whoever opens or closes a sheet calls markOver() in the same breath: a style that is a moment late
// leaves the order box hidden, and a hidden box refuses the focus it is given. watchOver() catches everybody else.
export function markOver() {
  const D = document.body.dataset, open = [...document.querySelectorAll('body > .sheet:not(.hidden)')], t = document.getElementById('toast');
  put(D, 'over', !open.length ? null : open.some((s) => !s.classList.contains('leaving')) ? 'open' : 'leaving');
  put(D, 'toast', t && !t.classList.contains('hidden') ? '1' : null);
}
function put(D, k, v) { if (v == null) { if (k in D) delete D[k]; } else if (D[k] !== v) D[k] = v; }

export function watchOver() {
  const seen = new WeakSet(), classes = new MutationObserver(markOver);
  const look = () => {
    for (const el of [...document.querySelectorAll('body > .sheet'), document.getElementById('toast')]) if (el && !seen.has(el)) { seen.add(el); classes.observe(el, { attributes: true, attributeFilter: ['class'] }); }
    markOver();
  };
  new MutationObserver(look).observe(document.body, { childList: true }); // (the add-ons bring sheets of their own)
  look();
}
