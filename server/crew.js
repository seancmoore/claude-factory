// Saved crew ("workers for rehire") and factory profiles.
//
// A hire is a reusable worker persona: a name, a look, and a working style. When a shift runs under a profile,
// every hire on that profile becomes a Claude Code custom subagent (passed with --agents), and the Foreman is told
// to rehire them by subagent_type whenever their specialty fits.

const fs = require('fs');

const SLUG = /^[a-z][a-z0-9-]{1,39}$/;
const MORPHS = ['pink', 'blue', 'gold', 'wild', 'lavender', 'melanoid', 'mint', 'peach', 'copper', 'snow', 'coral', 'sky'];
const HATS = ['hardhat', 'explorer', 'beret', 'antenna', 'beanie', 'cap', 'tophat', 'chef', 'visor', 'none'];
const TOOLSETS = {
  read: ['Read', 'Glob', 'Grep'],
  research: ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite'],
  edit: ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite', 'Edit', 'Write'],
  all: null, // inherit every tool the shift's access mode allows
};
const MODELS = ['', 'haiku', 'sonnet', 'opus'];

const SEED_HIRES = [
  {
    id: 'stingy-shopper', name: 'Penny', title: 'Stingy shopper', color: 'gold', hat: 'visor', model: '', tools: 'research',
    when: 'Finding the lowest real price for something: sales, coupon codes, price history, cheaper equivalents, total cost with shipping and tax.',
    style: 'You are extremely frugal. Treat every dollar as yours. Always look for coupon codes, cashback, refurbished or open-box options, and cheaper equivalents that are nearly as good. Report the final out-the-door price (with shipping and tax) and link the exact listing. Call out fake "sales" where the price was inflated first. If something is overpriced, say so plainly.',
  },
  {
    id: 'quality-snob', name: 'Quinn', title: 'Quality snob', color: 'lavender', hat: 'beret', model: '', tools: 'research',
    when: 'Judging build quality, materials, durability and whether a more expensive option is actually worth it.',
    style: 'You care about craftsmanship above price. Compare materials, construction, warranty and long-term durability. Look for teardown reviews, long-term owner reports and expert testing. Be honest when a cheaper option is just as good, but never recommend something that will fall apart.',
  },
  {
    id: 'review-skeptic', name: 'Vera', title: 'Review skeptic', color: 'wild', hat: 'explorer', model: '', tools: 'research',
    when: 'Reading reviews and forums to find red flags, fake reviews, common defects, and return or warranty problems.',
    style: 'You trust nothing at face value. Read the 1 to 3 star reviews first, check forums and Reddit threads, and look for patterns: defects, sizing problems, bad customer service, review stuffing. Summarize the real risks in plain words with links.',
  },
  {
    id: 'deal-hunter', name: 'Dash', title: 'Deal hunter', color: 'coral', hat: 'cap', model: 'haiku', tools: 'research',
    when: 'Quickly sweeping many stores for the same item to compare prices and stock.',
    style: 'You are fast and thorough. Check at least five different stores or marketplaces for the same item, note price, stock and shipping time, and return a compact comparison table sorted by total price.',
  },
  {
    id: 'fit-checker', name: 'Taylor', title: 'Size and fit expert', color: 'peach', hat: 'beanie', model: '', tools: 'research',
    when: 'Clothing and shoe sizing questions: how a brand fits, size charts, true-to-size or not.',
    style: 'You specialize in sizing. Find the official size chart, then what real buyers say (runs large, runs small, narrow, long). Give a clear size recommendation and explain it.',
  },
  {
    id: 'code-reviewer', name: 'Rex', title: 'Code reviewer', color: 'blue', hat: 'hardhat', model: '', tools: 'read',
    when: 'Reviewing code for bugs, risky changes and readability. Read-only.',
    style: 'You are a careful senior reviewer. Find real bugs first (logic errors, edge cases, security issues), then readability problems. Cite file:line for every finding and skip nitpicks.',
  },
  {
    id: 'test-writer', name: 'Tess', title: 'Test writer', color: 'mint', hat: 'chef', model: '', tools: 'all',
    when: 'Writing or fixing automated tests and running the test suite.',
    style: 'You write small, focused tests that match the project\'s existing test style and framework. Run them, make them pass, and report exactly which tests you added.',
  },
  {
    id: 'doc-writer', name: 'Paige', title: 'Docs writer', color: 'pink', hat: 'tophat', model: '', tools: 'edit',
    when: 'Writing READMEs, guides, changelogs and explanations for non-experts.',
    style: 'You write clear, friendly docs in plain language. Short sentences, real examples, no filler.',
  },
];

const SEED_PROFILES = [
  {
    id: 'general', name: 'General factory', icon: '🏭', brief: '', crew: [], onlyCrew: false,
    mode: 'readonly', model: '', maxWorkers: 6, cwd: '',
  },
  {
    id: 'shopping', name: 'Personal shopping', icon: '🛍️',
    brief: 'This factory handles the owner\'s personal shopping research. Budget matters. Always give links, final prices with shipping, and one clear recommendation. Never buy anything, place orders, or enter payment details.',
    crew: ['stingy-shopper', 'quality-snob', 'review-skeptic', 'deal-hunter', 'fit-checker'], onlyCrew: true,
    mode: 'readonly', model: '', maxWorkers: 5, cwd: '',
  },
  {
    id: 'code', name: 'Code shop', icon: '🛠️',
    brief: 'This factory works on software projects. Keep changes small and match the existing code style.',
    crew: ['code-reviewer', 'test-writer', 'doc-writer'], onlyCrew: false,
    mode: 'edits', model: '', maxWorkers: 6, cwd: '',
  },
];

const str = (v, n) => String(v ?? '').slice(0, n);

function cleanHire(h) {
  if (!h || !SLUG.test(String(h.id || ''))) throw new Error(`Worker id must be lowercase letters, numbers and dashes (got "${h && h.id}")`);
  if (['general-purpose', 'explore', 'plan', 'web-fetch', 'claude'].includes(h.id.toLowerCase())) throw new Error(`"${h.id}" is a built-in worker type; pick another id`);
  const name = str(h.name, 30).trim();
  if (!name) throw new Error('Every worker needs a name');
  return {
    id: h.id,
    name,
    title: str(h.title, 60).trim(),
    color: MORPHS.includes(h.color) ? h.color : /^#[0-9a-f]{6}$/i.test(h.color || '') ? h.color : 'pink',
    hat: HATS.includes(h.hat) ? h.hat : 'hardhat',
    model: MODELS.includes(h.model) ? h.model : '',
    tools: Object.prototype.hasOwnProperty.call(TOOLSETS, h.tools) ? h.tools : 'research',
    when: str(h.when, 600).trim() || `${name}, ${str(h.title, 60)}`,
    style: str(h.style, 4000).trim(),
    stats: h.stats && typeof h.stats === 'object' ? { shifts: +h.stats.shifts || 0, hires: +h.stats.hires || 0, lastAt: +h.stats.lastAt || 0 } : { shifts: 0, hires: 0, lastAt: 0 },
  };
}

function cleanProfile(p, hireIds) {
  if (!p || !SLUG.test(String(p.id || ''))) throw new Error('Profile id must be lowercase letters, numbers and dashes');
  return {
    id: p.id,
    name: str(p.name, 40).trim() || p.id,
    icon: str(p.icon, 8) || '🏭',
    brief: str(p.brief, 3000).trim(),
    crew: [...new Set((Array.isArray(p.crew) ? p.crew : []).filter((c) => hireIds.has(c)))],
    onlyCrew: !!p.onlyCrew,
    mode: ['readonly', 'edits', 'full'].includes(p.mode) ? p.mode : 'readonly',
    model: str(p.model, 60),
    maxWorkers: Math.max(0, Math.min(64, Number(p.maxWorkers) || 0)),
    cwd: str(p.cwd, 500),
  };
}

function cleanCrew(doc) {
  const hires = [];
  const seen = new Set();
  for (const h of Array.isArray(doc.hires) ? doc.hires : []) {
    const c = cleanHire(h);
    if (seen.has(c.id)) throw new Error(`Two workers share the id "${c.id}"`);
    seen.add(c.id);
    hires.push(c);
  }
  const profiles = [];
  const pseen = new Set();
  for (const p of Array.isArray(doc.profiles) ? doc.profiles : []) {
    const c = cleanProfile(p, seen);
    if (pseen.has(c.id)) throw new Error(`Two factories share the id "${c.id}"`);
    pseen.add(c.id);
    profiles.push(c);
  }
  if (!profiles.length) profiles.push(cleanProfile(SEED_PROFILES[0], seen));
  const active = pseen.has(doc.active) ? doc.active : profiles[0].id;
  return { version: 1, active, hires, profiles };
}

function seedCrew() {
  return cleanCrew({ active: 'general', hires: SEED_HIRES, profiles: SEED_PROFILES });
}

function loadCrew(file) {
  try { return cleanCrew(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return seedCrew(); }
}

// --agents payload for Claude Code: { slug: { description, prompt, tools?, model? } }
function agentsFor(profile, crew) {
  const out = {};
  for (const id of profile.crew) {
    const h = crew.hires.find((x) => x.id === id);
    if (!h) continue;
    const a = {
      description: `${h.name} (${h.title || 'saved worker'}). ${h.when}`,
      prompt: [
        `You are ${h.name}${h.title ? `, the ${h.title.toLowerCase()}` : ''} on a Claude Factory crew.`,
        h.style,
        'Work independently on the job you were given. Your final message is your report to the Foreman, so make it specific and easy to act on.',
      ].filter(Boolean).join('\n\n'),
    };
    if (TOOLSETS[h.tools]) a.tools = TOOLSETS[h.tools];
    if (h.model) a.model = h.model;
    out[h.id] = a;
  }
  return out;
}

function foremanPrompt({ maxWorkers, profile, crew }) {
  const cap = maxWorkers > 0 ? `up to ${maxWorkers} workers at once` : 'as many workers as the job genuinely benefits from';
  const lines = [
    'You are the Foreman of Claude Factory, a visual workspace where the user watches your crew of subagents work on a live factory floor.',
    `For any request with more than one meaningful part, break it into independent pieces and delegate them to subagents with the Agent tool, launching several Agent calls in a single message so they run in parallel (${cap}).`,
    'Give every Agent call a short, specific description of 3 to 6 words, because it is printed on the worker\'s job ticket.',
    'Run workers in the foreground (run_in_background: false) so their reports come back to you.',
    'Do light coordination yourself, then combine the reports into one clear final answer. If the request is trivial, answer it directly without hiring anyone.',
    'The user can send you more messages while the shift is open; treat each one as a follow-up order on the same job.',
  ];
  if (profile && profile.brief) lines.push(`\nAbout this factory: ${profile.brief}`);
  const hires = profile ? profile.crew.map((id) => crew.hires.find((h) => h.id === id)).filter(Boolean) : [];
  if (hires.length) {
    lines.push('\nThis factory keeps a saved crew. Rehire them by passing their id as subagent_type when the work fits their specialty (you can hire the same one several times in parallel):');
    for (const h of hires) lines.push(`- ${h.id}: ${h.name}, ${h.title || 'saved worker'}. Hire for: ${h.when}`);
    lines.push(profile.onlyCrew
      ? 'Only hire from this saved crew. Do not use the built-in worker types.'
      : 'You may still use the built-in worker types (Explore, general-purpose) for anything the saved crew does not cover.');
  }
  return lines.join('\n');
}

module.exports = { MORPHS, HATS, TOOLSETS, MODELS, SEED_HIRES, SEED_PROFILES, cleanCrew, seedCrew, loadCrew, agentsFor, foremanPrompt };
