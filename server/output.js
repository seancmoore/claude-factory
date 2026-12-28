'use strict';
// Long command output, for every shift. What a command prints is sent again with every later step, so a successful output
// over LIMIT characters goes to a file and Claude gets its beginning, its end and the path. Claude Code does this itself
// from 30,000 characters on. Its own knobs for a lower limit (BASH_MAX_OUTPUT_LENGTH, bashOutputMaxChars) also cut a FAILED
// command's output to its first so many characters, with no file: the error at the end is gone. So this is a hook that only
// sees successes. If it cannot do its work, Claude gets the whole output as before.
const fs = require('fs');
const path = require('path');

const LIMIT = 12000, HEAD = 800, TAIL = 1400; // characters

const hookSettings = (url) => ({ hooks: { PostToolUse: [{ matcher: 'Bash|PowerShell', hooks: [{ type: 'http', url, headers: { 'x-factory': '1' }, timeout: 5 }] }] } });

// Is the other end of this connection this computer? Also when the server listens on a network address (FACTORY_HOST): the
// call then comes from that same address.
const fromHere = ({ remoteAddress: a, localAddress: b } = {}) => !!a && (a === b || /^(::1$|(::ffff:)?127\.)/.test(a));

// Where Claude Code keeps this session's own long outputs, so ours are found and cleaned up with them. Null for any path
// that is not a session file under `projects`: the request is not trusted with where we write.
function folderFor(transcript, projects) {
  const f = path.resolve(String(transcript || ''));
  const rel = path.relative(path.resolve(projects), f);
  if (!/^[^\\/]+[\\/][\w-]+\.jsonl$/.test(rel) || rel.startsWith('..')) return null;
  return path.join(f.slice(0, -'.jsonl'.length), 'tool-results');
}

function preview(text, file) {
  // Whole lines where there are any, and never half an emoji.
  let a = text.slice(0, HEAD), z = text.slice(-TAIL);
  if (a.includes('\n')) a = a.slice(0, a.lastIndexOf('\n'));
  if (z.trimEnd().includes('\n')) z = z.slice(z.indexOf('\n') + 1);
  a = a.replace(/[\uD800-\uDBFF]$/, ''); z = z.replace(/^[\uDC00-\uDFFF]/, '');
  return `<persisted-output>\nOutput too large (${text.length} characters). Full output saved to: ${file}\nSearch it or read the part you need.\n\nBeginning:\n${a}\n\n... [${text.length - a.length - z.length} characters left out here] ...\n\nEnd:\n${z}\n</persisted-output>`;
}

// `body` is what Claude Code posts after a command. The answer is {} (leave the output alone) or a replacement.
async function shorten(body, projects) {
  const r = body.tool_response, id = String(body.tool_use_id || '');
  if (body.hook_event_name !== 'PostToolUse' || !r || typeof r.stdout !== 'string' || r.stdout.length <= LIMIT) return {};
  if (r.isImage || r.persistedOutputPath || !/^[\w-]+$/.test(id)) return {};
  const dir = folderFor(body.transcript_path, projects);
  if (!dir) return {};
  const file = path.join(dir, `${id}.txt`);
  await fs.promises.mkdir(dir, { recursive: true });
  await fs.promises.writeFile(file, r.stdout);
  return { hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: { ...r, stdout: preview(r.stdout, file) } } };
}

module.exports = { LIMIT, hookSettings, fromHere, folderFor, shorten };
