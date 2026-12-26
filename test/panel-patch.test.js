'use strict';
// The detail panel changes row by row: an event on a long shift touches the row it is about and nothing else.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const fnSource = (name) => APP.match(new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n\\}\\n`))[0];

// just enough of a list element for patchRows
function fakeList() {
  let writes = 0;
  const mk = (h) => ({ html: h, dataset: { k: h.split(':')[0] }, open: false, querySelectorAll: () => [], remove() { list.children.splice(list.children.indexOf(this), 1); }, replaceWith(el) { list.children[list.children.indexOf(this)] = el; writes++; } });
  const list = { children: [], set innerHTML(h) { writes++; list.children = h ? h.split(',').map(mk) : []; }, append(el) { list.children.push(el); writes++; }, get lastElementChild() { return list.children.at(-1); } };
  const document = { createElement: () => { const t = { content: {}, set innerHTML(h) { t.content.firstElementChild = mk(h); } }; return t; } };
  const setHTML = (el, h) => { el.innerHTML = h; };
  const patch = new Function('document', 'setHTML', 'lastHTML', 'keepPortraits', `${fnSource('patchRows')}\nreturn patchRows;`)(document, setHTML, new WeakMap(), () => {});
  return { list, patch: (rows) => { writes = 0; const fresh = patch(list, rows, ''); return { fresh, writes, html: list.children.map((c) => c.html) }; } };
}

test('only new and changed rows are touched, and an opened row stays open', () => {
  const { list, patch } = fakeList();
  const rows = Array.from({ length: 300 }, (_, i) => `${i}:run`);
  // the first fill is one write (rows are joined without a comma in the page)
  list.children = []; list._rows = [];
  for (let i = 0; i < 3; i++) patch(rows.slice(0, i + 1));
  const all = patch(rows);
  assert.equal(all.writes, 297);
  assert.equal(patch(rows).writes, 0, 'nothing new, nothing written');
  list.children[7].open = true;
  const next = rows.slice(); next[7] = '7:ok'; next.push('300:run');
  const r = patch(next);
  assert.equal(r.writes, 2);
  assert.deepEqual(r.html, next);
  assert.equal(list.children[7].open, true);
  assert.deepEqual(patch(next.slice(0, 5)).html, next.slice(0, 5));
});

test('both detail panels go through the patched list', () => {
  for (const f of ['renderForemanDetail', 'renderWorkerDetail']) assert.match(fnSource(f), /paintPanel\(box, html,/, f);
  assert.match(fnSource('timelineRows'), /\}\)\.filter\(Boolean\);/, 'one element a row: the list is matched by position');
});
