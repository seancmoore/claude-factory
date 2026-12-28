'use strict';
// Long command output (server/output.js) and the settings every shift starts with.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const O = require('../server/output');
const { rig } = require('./rig');

const long = Array.from({ length: 900 }, (_, i) => `line ${i + 1} ${'x'.repeat(10)}`).join('\n') + '\nTHE END\n';
function home(t) {
  const projects = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-out-')), 'projects');
  fs.mkdirSync(path.join(projects, 'proj'), { recursive: true });
  t.after(() => fs.rmSync(path.dirname(projects), { recursive: true, force: true }));
  return projects;
}
const call = (projects, over = {}) => ({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'toolu_1', transcript_path: path.join(projects, 'proj', 'sess-1.jsonl'), tool_response: { stdout: long, stderr: 'warn', interrupted: false, isImage: false }, ...over });

test('a long successful output goes to a file whole; Claude gets its beginning, its end and the path', async (t) => {
  const projects = home(t);
  assert.ok(long.length > O.LIMIT);
  const r = (await O.shorten(call(projects), projects)).hookSpecificOutput;
  assert.equal(r.hookEventName, 'PostToolUse');
  const { stdout, ...rest } = r.updatedToolOutput;
  assert.deepEqual(rest, { stderr: 'warn', interrupted: false, isImage: false }, 'the rest of the result is untouched');
  const file = path.join(projects, 'proj', 'sess-1', 'tool-results', 'toolu_1.txt');
  assert.ok(stdout.includes(file));
  assert.equal(fs.readFileSync(file, 'utf8'), long);
  assert.match(stdout, /line 1 x/);
  assert.match(stdout, /THE END/);
  assert.ok(stdout.length < 3000);
});

test('short output, a failure, a picture and what Claude Code saved itself are left alone', async (t) => {
  const projects = home(t);
  const res = (o) => ({ tool_response: { stdout: long, stderr: '', ...o } });
  for (const o of [res({ stdout: 'x'.repeat(O.LIMIT) }), res({ isImage: true }), res({ persistedOutputPath: '/x' }), { tool_response: 'Exit code 1\n' + long }, { hook_event_name: 'PostToolUseFailure', error: long }]) {
    assert.deepEqual(await O.shorten(call(projects, o), projects), {});
  }
  assert.equal(fs.existsSync(path.join(projects, 'proj', 'sess-1')), false);
});

test('nothing is ever written outside the session folders', async (t) => {
  const projects = home(t);
  for (const o of [{ tool_use_id: '../../x' }, { transcript_path: path.join(projects, '..', 'a', 'b.jsonl') }, { transcript_path: path.join(projects, 'proj', 'x.txt') }, { transcript_path: path.join(projects, 'b.jsonl') }, { transcript_path: undefined }]) {
    assert.deepEqual(await O.shorten(call(projects, o), projects), {});
  }
  assert.deepEqual(fs.readdirSync(path.dirname(projects)), ['projects']);
  assert.deepEqual(fs.readdirSync(path.join(projects, 'proj')), []);
});

test('an ordinary shift moves long commands on before the cache runs out, and its long output is shortened on the way', async (t) => {
  const projects = home(t);
  const r = await rig(t, ['hang'], { CLAUDE_CONFIG_DIR: path.dirname(projects) });
  const { job } = await r.req('POST', '/api/jobs', { prompt: 'Tidy up', cwd: r.dir, mode: 'full' });
  const c = await r.until(() => r.calls().find((x) => x.text));
  assert.equal(c.wait, '270000');
  assert.ok(!c.cap, 'the variable would cut the end off a failed command');
  assert.ok(!c.tools && !c.ttl, 'and it keeps every tool and its own cache');
  const { url, headers } = c.settings.hooks.PostToolUse[0].hooks[0];
  assert.equal(headers['x-factory'], '1');
  assert.equal(new URL(url).port, String(r.port));
  const a = await r.req('POST', new URL(url).pathname, call(projects));
  assert.match(a.hookSpecificOutput.updatedToolOutput.stdout, /THE END/);
  assert.equal((await r.req('POST', '/api/jobs/nobody/output', call(projects))).error, 'forbidden');
  await r.req('POST', `/api/jobs/${job.id}/stop`, {});
});

test("the owner's own output limit wins", async (t) => {
  const r = await rig(t, [], { BASH_MAX_OUTPUT_LENGTH: '50000', BASH_MAX_TIMEOUT_MS: '900000' });
  await r.req('POST', '/api/jobs', { prompt: 'Tidy up', cwd: r.dir, mode: 'full' });
  const c = await r.until(() => r.calls().find((x) => x.text));
  assert.deepEqual([c.cap, c.wait, c.settings], ['50000', '900000', null]);
});
