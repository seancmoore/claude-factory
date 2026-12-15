// Fuzzy matcher for the command palette. Pure and DOM-free (loads in node for the tests).
//
// score(query, text): the query's characters must appear in the text in order (case-insensitive; spaces in the
// query are ignored). 0 means no match. Matches score more when they start a word ("rh" -> "Rush Hour") and when
// they run on from the previous match ("rush" inside "rush hour"); a jump over skipped characters costs a little.
// The best placement is found with a small dynamic program, O(query x text).
//
// rank(query, items, key): items with score > 0, best first, ties kept in their original order, at most MAX.
// An empty query returns the items unchanged.

export const MAX = 50;

const CHAR = 1;        // every matched character
const WORD = 8;        // the character starts a word (start of text, after a non-letter, or a camelCase hump)
const FIRST = 2;       // the character is the very first one in the text
const RUN = 8;        // the character directly follows the previous match (worth more than jumping ahead to a word start)
const GAP = 1;         // the previous match was further back

const isAlnum = (c) => /[\p{L}\p{N}]/u.test(c);

export function score(query, text) {
  const q = String(query || '').toLowerCase().replace(/\s+/g, '');
  const raw = String(text || '');
  const t = raw.toLowerCase();
  const m = q.length, n = t.length;
  if (!m || m > n) return 0;
  // Bonus for matching each text position.
  const bonus = new Array(n);
  for (let j = 0; j < n; j++) {
    const prev = j ? raw[j - 1] : '';
    const start = j === 0 || !isAlnum(prev) || (raw[j] !== t[j] && prev === t[j - 1] && isAlnum(prev));
    bonus[j] = CHAR + (start ? WORD : 0) + (j === 0 ? FIRST : 0);
  }
  const NONE = -Infinity;
  let row = new Array(n).fill(NONE); // row[j]: best score with the current query char matched at text j
  for (let j = 0; j < n; j++) if (t[j] === q[0]) row[j] = bonus[j];
  for (let i = 1; i < m; i++) {
    const next = new Array(n).fill(NONE);
    let farBest = NONE; // best row[k] for k < j - 1
    for (let j = 1; j < n; j++) {
      if (j >= 2 && row[j - 2] > farBest) farBest = row[j - 2];
      if (t[j] !== q[i]) continue;
      const run = row[j - 1] === NONE ? NONE : row[j - 1] + RUN;
      const far = farBest === NONE ? NONE : farBest - GAP;
      const best = Math.max(run, far);
      if (best !== NONE) next[j] = best + bonus[j];
    }
    row = next;
  }
  let best = NONE;
  for (let j = 0; j < n; j++) if (row[j] > best) best = row[j];
  return best === NONE ? 0 : Math.max(1, best);
}

export function rank(query, items, key) {
  const list = Array.isArray(items) ? items : [];
  if (!String(query || '').trim()) return list;
  const get = typeof key === 'function' ? key : key != null ? (it) => it[key] : (it) => it;
  const scored = [];
  list.forEach((item, i) => {
    const s = score(query, get(item));
    if (s > 0) scored.push({ item, s, i });
  });
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  return scored.slice(0, MAX).map((x) => x.item);
}
