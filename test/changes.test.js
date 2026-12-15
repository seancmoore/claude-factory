// Files changed data (public/changes-data.js): op extraction, result pairing, path grouping, conflicts, line diffs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'public', 'changes-data.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(FILE).toString('base64')));
const chTest = (name, fn) => test(name, async () => fn(await load()));

const tool = (id, name, input) => ({ kind: 'tool', id, name, input });
const res = (toolId, text = 'ok', isError = false) => ({ kind: 'result', toolId, isError, text, truncated: false });
const tx = (worker, name, items) => ({ worker, name, items });

chTest('Edit, Write, MultiEdit and NotebookEdit become ops; other tools are ignored', (m) => {
  const out = m.collectChanges([tx('w1', 'Pip', [
    { kind: 'prompt', text: 'go' },
    tool('t1', 'Read', { file_path: 'a.js' }), res('t1'),
    tool('t2', 'Edit', { file_path: 'a.js', old_string: 'x', new_string: 'y' }), res('t2'),
    tool('t3', 'Write', { file_path: 'b.md', content: 'one\ntwo' }), res('t3'),
    tool('t4', 'MultiEdit', { file_path: 'c.js', edits: [{ old_string: '1', new_string: '2' }, { old_string: '3', new_string: '4' }] }), res('t4'),
    tool('t5', 'NotebookEdit', { notebook_path: 'n.ipynb', new_source: 'print(1)', cell_id: 'c1' }), res('t5'),
    tool('t6', 'Bash', { command: 'ls' }), res('t6'),
  ])]);
  assert.deepEqual(out.files.map((f) => f.display), ['a.js', 'b.md', 'c.js', 'n.ipynb']); // first-touch order
  assert.equal(out.totals.files, 4);
  assert.equal(out.totals.ops, 5);
  const [a, b, c, n] = out.files;
  assert.deepEqual([a.ops[0].kind, a.ops[0].tool, a.ops[0].oldText, a.ops[0].newText, a.ops[0].worker, a.ops[0].name], ['edit', 'Edit', 'x', 'y', 'w1', 'Pip']);
  assert.deepEqual([b.ops[0].kind, b.ops[0].oldText, b.ops[0].newText], ['write', '', 'one\ntwo']);
  assert.equal(c.ops.length, 2);
  assert.deepEqual(c.ops.map((o) => [o.oldText, o.newText, o.tool]), [['1', '2', 'MultiEdit'], ['3', '4', 'MultiEdit']]);
  assert.deepEqual([n.ops[0].kind, n.ops[0].newText], ['notebook', 'print(1)']);
  assert.deepEqual(a.workers, ['Pip']);
});

chTest('results pair by tool id: applied, failed with the first error line, pending', (m) => {
  const out = m.collectChanges([tx('w1', 'Pip', [
    tool('t1', 'Edit', { file_path: 'a.js', old_string: 'x', new_string: 'y' }), res('t1', 'The file has been updated.'),
    tool('t2', 'Edit', { file_path: 'a.js', old_string: 'q', new_string: 'r' }), res('t2', '<tool_use_error>String to replace not found in file.\nString: q</tool_use_error>', true),
    tool('t3', 'Write', { file_path: 'a.js', content: 'z' }),
  ])]);
  const ops = out.files[0].ops;
  assert.deepEqual(ops.map((o) => o.ok), [true, false, null]);
  assert.equal(ops[0].error, null);
  assert.equal(ops[1].error, 'String to replace not found in file.');
  assert.equal(out.files[0].failed, 1);
  assert.equal(out.totals.failed, 1);
});

chTest('paths group across slashes, drive-letter case and trailing slashes; the first spelling is shown', (m) => {
  const out = m.collectChanges([tx('w1', 'Pip', [
    tool('t1', 'Edit', { file_path: 'C:\\a\\b.js', old_string: '1', new_string: '2' }), res('t1'),
    tool('t2', 'Edit', { file_path: 'c:/a/b.js', old_string: '2', new_string: '3' }), res('t2'),
    tool('t3', 'Write', { file_path: 'c:/a/b.js/', content: '4' }), res('t3'),
  ])]);
  assert.equal(out.files.length, 1);
  assert.equal(out.files[0].display, 'C:\\a\\b.js');
  assert.equal(out.files[0].path, 'c:/a/b.js');
  assert.equal(out.files[0].ops.length, 3);
  assert.equal(m.normPath('./docs//x.md'), 'docs/x.md');
});

chTest('conflict: two different workers, not the same worker twice, not when the second one failed', (m) => {
  const edit = (id, p) => tool(id, 'Edit', { file_path: p, old_string: 'a', new_string: 'b' });
  const out = m.collectChanges([
    tx('w1', 'Pip', [edit('t1', 'both.js'), res('t1'), edit('t2', 'same.js'), res('t2'), edit('t3', 'same.js'), res('t3'), edit('t4', 'half.js'), res('t4')]),
    tx('w2', 'Moss', [edit('t5', 'both.js'), res('t5'), edit('t6', 'half.js'), res('t6', 'File has not been read yet.', true)]),
  ]);
  const by = Object.fromEntries(out.files.map((f) => [f.path, f]));
  assert.equal(by['both.js'].conflict, true);
  assert.deepEqual(by['both.js'].workers, ['Pip', 'Moss']);
  assert.equal(by['same.js'].conflict, false);
  assert.equal(by['half.js'].conflict, false);
  assert.equal(by['half.js'].failed, 1);
  assert.equal(out.totals.conflicts, 1);
  // A pending op (no result yet) still counts toward a conflict: it has not failed.
  const pend = m.collectChanges([tx('w1', 'Pip', [edit('a1', 'p.js'), res('a1')]), tx('w2', 'Moss', [edit('a2', 'p.js')])]);
  assert.equal(pend.files[0].conflict, true);
});

chTest('lineDiff: a one-line change is one - and one + with context around it', (m) => {
  const old = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8', 'l9'].join('\n');
  const neu = old.replace('l5', 'L5');
  const hunks = m.lineDiff(old, neu, { context: 3 });
  assert.equal(hunks.length, 1);
  const lines = hunks[0].lines;
  assert.equal(lines.filter((l) => l.t === '-').length, 1);
  assert.equal(lines.filter((l) => l.t === '+').length, 1);
  assert.deepEqual(lines.find((l) => l.t === '-'), { t: '-', s: 'l5' });
  assert.deepEqual(lines.find((l) => l.t === '+'), { t: '+', s: 'L5' });
  assert.deepEqual(lines.filter((l) => l.t === ' ').map((l) => l.s), ['l2', 'l3', 'l4', 'l6', 'l7', 'l8']);
  assert.deepEqual(m.lineDiff('same\ntext', 'same\ntext'), []);
});

chTest('lineDiff: two far-apart changes make two hunks; interior changes align by LCS', (m) => {
  const a = Array.from({ length: 30 }, (_, i) => 'x' + i);
  const b = a.slice();
  b[2] = 'changed';
  b.splice(25, 0, 'inserted');
  const hunks = m.lineDiff(a.join('\n'), b.join('\n'), { context: 2 });
  assert.equal(hunks.length, 2);
  assert.deepEqual(hunks[1].lines.filter((l) => l.t !== ' '), [{ t: '+', s: 'inserted' }]);
});

chTest('lineDiff: above the size cap it shows the whole block removed then added', (m) => {
  const a = Array.from({ length: 600 }, (_, i) => 'a' + i);
  const b = Array.from({ length: 600 }, (_, i) => (i % 2 ? 'a' + i : 'b' + i)); // 600 x 600 = 360000 > 250000
  const hunks = m.lineDiff(a.join('\n'), b.join('\n'), { context: 3, maxLines: 5000 });
  const lines = hunks.flatMap((h) => h.lines);
  const firstPlus = lines.findIndex((l) => l.t === '+');
  const lastMinus = lines.map((l) => l.t).lastIndexOf('-');
  assert.ok(firstPlus > lastMinus, 'every - comes before every +');
  assert.equal(lines.filter((l) => l.t === '-').length, 599); // only the last line (a599) is shared, so it stays as context
  // maxLines caps the output and says how much was cut.
  const capped = m.lineDiff(a.join('\n'), b.join('\n'), { maxLines: 100 });
  assert.equal(capped.flatMap((h) => h.lines).length, 100);
  assert.ok(capped[capped.length - 1].cut > 0);
});

chTest('lineDiff: a Write (no old text) is all +', (m) => {
  const hunks = m.lineDiff('', 'one\ntwo\nthree\n');
  const lines = hunks.flatMap((h) => h.lines);
  assert.deepEqual(lines, [{ t: '+', s: 'one' }, { t: '+', s: 'two' }, { t: '+', s: 'three' }]);
});

chTest('countEventPaths counts distinct edited paths in live events, incrementally', (m) => {
  const seen = new Set();
  const evs = [
    { kind: 'worker.tool', name: 'Edit', input: { file_path: 'C:\\x\\a.js' } },
    { kind: 'worker.tool', name: 'Read', input: { file_path: 'b.js' } },
    { kind: 'foreman.tool', name: 'Write', input: { file_path: 'c:/x/a.js' } },
  ];
  assert.equal(m.countEventPaths(evs, seen), 1);
  evs.push({ kind: 'worker.tool', name: 'NotebookEdit', input: { notebook_path: 'n.ipynb' } });
  assert.equal(m.countEventPaths(evs, seen, 3), 1);
  assert.equal(seen.size, 2);
});
