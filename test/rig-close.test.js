'use strict';
// The rig (rig.js) cleans up after every test that starts a server. One that never closes has to fail its test, by name: with the
// folder gone nobody would notice it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { rig, remove, ROOT } = require('./rig');

// Starts the server as a program of its own and ends when told to. The rig only knows this one, so it does not end the other.
const LEAVES = `const p = require('child_process').spawn(process.execPath, [${JSON.stringify(path.join(ROOT, 'server/index.js'))}], { detached: true, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
p.unref(); setInterval(() => { if (require('fs').existsSync(__dirname + '/go')) process.exit(0); }, 50);`;

test('a server that never closes fails the test it belongs to, and is ended then', async (t) => {
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-leaves-')), after = [];
  t.after(() => remove(own));
  fs.writeFileSync(path.join(own, 'leaves.js'), LEAVES);
  const r = await rig({ after: (f) => after.push(f) }, [], {}, path.join(own, 'leaves.js')), { pid } = await r.state();
  t.after(() => { try { process.kill(pid); } catch { /* gone, as it should be */ } });
  assert.notEqual(pid, r.started().pid);
  fs.writeFileSync(path.join(own, 'go'), '');
  await r.until(() => r.started().exitCode != null);
  r.closeMs = 1000;
  await assert.rejects(after[0](), /a server of this test never closed/);
  await r.until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 10000);
  assert.equal(fs.existsSync(r.dir), false, 'the folder is gone all the same');
});
