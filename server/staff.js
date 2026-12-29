'use strict';
// The built-in staff: the Foremen, one per factory, the Secretary (the front desk) and the harborer. Every install has them. The owner can rename
// and restyle them in the Hiring hall (Staff tab), and nothing else: their instructions are built in (crew.js
// foremanPrompt, front-desk.js PROMPT) and no field here ever reaches a prompt except the name. The harborer is only a figure on the page: not even that name is in a prompt.
// Stored in data/config.json under "staff": { foreman: { name, morph, hat }, secretary: { name, morph, hat }, harborer: { name, morph, hat } }; each
// factory's own Foreman is kept with that factory (names.js). "staff.foreman" is the one a factory without its own gets.

const { MORPHS, HATS } = require('./crew');

const ROLES = ['foreman', 'secretary', 'harborer'];
// The Foreman: gold, his velvet crown. The Secretary: pastel sky with her silver tiara (her rose dress is fixed).
// The harborer: mint with a pirate hat (the pirate's coat and hook are fixed).
const STAFF_DEFAULTS = Object.freeze({
  foreman: Object.freeze({ name: 'Foreman', morph: 'gold', hat: 'crown' }),
  secretary: Object.freeze({ name: 'Secretary', morph: 'sky', hat: 'tiara' }),
  harborer: Object.freeze({ name: 'Harborer', morph: 'mint', hat: 'pirate' }),
});
// Any saved-crew hat, plus the two the staff wear by default.
const STAFF_HATS = [...HATS.filter((h) => h !== 'none'), 'tiara', 'crown', 'none'];
const FIELDS = ['name', 'morph', 'hat'];
const NAME_MAX = 24;
// Plain text only: no control characters, line breaks or markup/quoting characters (the name is shown in the page
// and said once in each prompt).
const NAME_BAD = /[\u0000-\u001f\u007f<>{}[\]`"\\]/;

const defaults = () => Object.fromEntries(ROLES.map((role) => [role, { ...STAFF_DEFAULTS[role] }]));

function checkName(v) {
  if (typeof v !== 'string') return 'Name must be text';
  const t = v.trim().replace(/ +/g, ' ');
  if (!t) return 'Name cannot be empty';
  if ([...t].length > NAME_MAX) return `Name can be at most ${NAME_MAX} characters`;
  if (NAME_BAD.test(v)) return 'Name can only be plain text';
  return null;
}
const cleanName = (v) => v.trim().replace(/ +/g, ' ');

// Lenient: whatever is on disk becomes a full, valid staff object (bad or missing fields fall back to the defaults).
function normalizeStaff(raw) {
  const out = defaults();
  if (!raw || typeof raw !== 'object') return out;
  for (const role of ROLES) {
    const r = raw[role];
    if (!r || typeof r !== 'object') continue;
    if (!checkName(r.name)) out[role].name = cleanName(r.name);
    if (MORPHS.includes(r.morph)) out[role].morph = r.morph;
    if (STAFF_HATS.includes(r.hat)) out[role].hat = r.hat;
  }
  return out;
}

// Strict, for PUT /api/staff: patch = { foreman?, secretary?, harborer? }, each a partial { name?, morph?, hat? } or null
// (back to the default). Anything else, a prompt or instructions field included, is refused with a clear error.
// Returns the next full staff object; throws an Error with status 400 otherwise.
function applyStaffPatch(current, patch) {
  const fail = (msg) => { throw Object.assign(new Error(msg), { status: 400 }); };
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail('Expected { foreman, secretary, harborer }');
  const next = normalizeStaff(current);
  const keys = Object.keys(patch);
  if (!keys.length) fail('Nothing to change');
  for (const role of keys) {
    if (!ROLES.includes(role)) fail(`Unknown staff member "${role}" (only foreman, secretary and harborer)`);
    const p = patch[role];
    if (p === null) { next[role] = { ...STAFF_DEFAULTS[role] }; continue; }
    if (!p || typeof p !== 'object' || Array.isArray(p)) fail(`${role} must be an object`);
    for (const k of Object.keys(p)) {
      if (!FIELDS.includes(k)) fail(`Only the name, color and hat can change. "${k}" is not allowed: their instructions are built in`);
    }
    if (p.name !== undefined) { const e = checkName(p.name); if (e) fail(e); next[role].name = cleanName(p.name); }
    if (p.morph !== undefined) { if (!MORPHS.includes(p.morph)) fail(`Unknown color "${p.morph}"`); next[role].morph = p.morph; }
    if (p.hat !== undefined) { if (!STAFF_HATS.includes(p.hat)) fail(`Unknown hat "${p.hat}"`); next[role].hat = p.hat; }
  }
  return next;
}

// Every factory gets a full, valid Foreman; one that has none yet (older data) takes over the shared one.
const withForemen = (factories, shared) => factories.map((f) => ({ ...f, foreman: normalizeStaff({ foreman: { ...shared, ...f.foreman } }).foreman }));
// PUT /api/factories/<i> { foreman }: one factory's Foreman, under the same strict rules as above.
const applyForemanPatch = (current, patch) => applyStaffPatch({ foreman: current }, { foreman: patch }).foreman;

module.exports = { withForemen, applyForemanPatch, ROLES, STAFF_DEFAULTS, STAFF_HATS, NAME_MAX, normalizeStaff, applyStaffPatch };
