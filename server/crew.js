// Saved crew ("workers for rehire") and factory profiles.
//
// A hire is a reusable worker persona: a name, a look, and a working style. When a shift runs under a profile,
// every hire on that profile becomes a Claude Code custom subagent (passed with --agents), and the Foreman is told
// to rehire them by subagent_type whenever their specialty fits.

const fs = require('fs');
const frontDeskLib = require('./front-desk');

const SLUG = /^[a-z][a-z0-9-]{1,39}$/;
// The front desk is built in (front-desk.js): no saved hire may take her id. "danielle" was her id when she was a
// saved hire; an old crew.json that still has that hire loads without it (kept in the crew.json.bad-<time> copy).
// The Lookout is built in too: simple jobs on a cheaper model (Settings, "Simple jobs"), in every factory.
const LOOKOUT = { id: 'lookout', name: 'Lookout', title: 'Simple jobs', color: 'snow', hat: 'explorer' };
const RESERVED_IDS = [frontDeskLib.FRONT_DESK_ID, 'danielle', LOOKOUT.id];
const MORPHS = ['pink', 'blue', 'gold', 'wild', 'lavender', 'melanoid', 'mint', 'peach', 'copper', 'snow', 'coral', 'sky', 'black'];
const HATS = ['hardhat', 'explorer', 'beret', 'antenna', 'beanie', 'cap', 'tophat', 'chef', 'visor', 'bucket', 'flower', 'party', 'pirate', 'none'];
const TOOLSETS = {
  read: ['Read', 'Glob', 'Grep'],
  research: ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite'],
  edit: ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite', 'Edit', 'Write'],
  all: null, // inherit every tool the shift's access mode allows
};
const MODELS = ['', 'haiku', 'sonnet', 'opus'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const cleanEffort = (v) => (EFFORTS.includes(v) ? v : ''); // '' = not set: a worker's is the crew's, the crew's is Claude Code's own
const REVIEWERS = ['code-reviewer', 'pr-reviewer']; // think hard, unless their row says otherwise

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
    mode: 'readonly', model: '', maxWorkers: 0, cwd: '',
  },
  {
    id: 'shopping', name: 'Personal shopping', icon: '🛍️',
    brief: 'This factory handles the owner\'s personal shopping research. Budget matters. Always give links, final prices with shipping, and one clear recommendation. Never buy anything, place orders, or enter payment details.',
    crew: ['stingy-shopper', 'quality-snob', 'review-skeptic', 'deal-hunter', 'fit-checker'], onlyCrew: true,
    mode: 'readonly', model: '', maxWorkers: 0, cwd: '',
  },
  {
    id: 'code', name: 'Code shop', icon: '🛠️',
    brief: 'This factory works on software projects. Keep changes small and match the existing code style.',
    crew: ['code-reviewer', 'test-writer', 'doc-writer'], onlyCrew: false,
    mode: 'edits', model: '', maxWorkers: 0, cwd: '',
  },
];

const str = (v, n) => String(v ?? '').slice(0, n);

function cleanHire(h) {
  if (!h || typeof h.id !== 'string' || !SLUG.test(h.id)) throw new Error(`Worker id must be lowercase letters, numbers and dashes (got "${h && h.id}")`);
  if (['general-purpose', 'explore', 'plan', 'web-fetch', 'claude'].includes(h.id.toLowerCase())) throw new Error(`"${h.id}" is a built-in worker type; pick another id`);
  if (RESERVED_IDS.includes(h.id)) throw new Error(`"${h.id}" is reserved for ${h.id === LOOKOUT.id ? 'the built-in Lookout' : 'the built-in front desk'}; pick another id`);
  const name = str(h.name, 30).trim();
  if (!name) throw new Error('Every worker needs a name');
  return {
    id: h.id,
    name,
    title: str(h.title, 60).trim(),
    color: MORPHS.includes(h.color) ? h.color : /^#[0-9a-f]{6}$/i.test(h.color || '') ? h.color : 'pink',
    hat: HATS.includes(h.hat) ? h.hat : 'hardhat',
    model: MODELS.includes(h.model) ? h.model : '',
    effort: h.effort === undefined && REVIEWERS.includes(h.id) ? 'high' : cleanEffort(h.effort),
    tools: Object.prototype.hasOwnProperty.call(TOOLSETS, h.tools) ? h.tools : 'research',
    when: str(h.when, 600).trim() || `${name}, ${str(h.title, 60)}`,
    style: str(h.style, 4000).trim(),
    stats: h.stats && typeof h.stats === 'object' ? { shifts: +h.stats.shifts || 0, hires: +h.stats.hires || 0, lastAt: +h.stats.lastAt || 0 } : { shifts: 0, hires: 0, lastAt: 0 },
  };
}

function cleanProfile(p, hireIds) {
  if (!p || typeof p.id !== 'string' || !SLUG.test(p.id)) throw new Error('Profile id must be lowercase letters, numbers and dashes');
  return {
    id: p.id,
    name: str(p.name, 40).trim() || p.id,
    icon: str(p.icon, 8) || '🏭',
    brief: str(p.brief, 3000).trim(),
    crew: [...new Set((Array.isArray(p.crew) ? p.crew : []).filter((c) => typeof c === 'string' && hireIds.has(c)))],
    onlyCrew: !!p.onlyCrew,
    mode: ['readonly', 'edits', 'full'].includes(p.mode) ? p.mode : 'readonly',
    model: str(p.model, 60),
    maxWorkers: Math.max(0, Math.min(64, Number(p.maxWorkers) || 0)), // 0 = the default from Settings
    cwd: str(p.cwd, 500),
  };
}

// strict (default): throw on the first bad entry, for edits that come from the Hiring hall or a factory-save.
// lenient: skip bad or duplicate entries and report them in `dropped`, for loading the file on disk.
function cleanCrew(doc, { lenient = false, dropped = [] } = {}) {
  doc = doc && typeof doc === 'object' ? doc : {};
  const bad = (msg) => { if (!lenient) throw new Error(msg); dropped.push(msg); };
  const hires = [];
  const seen = new Set();
  for (const h of Array.isArray(doc.hires) ? doc.hires : []) {
    let c;
    try { c = cleanHire(h); } catch (e) { bad(e.message); continue; }
    if (seen.has(c.id)) { bad(`Two workers share the id "${c.id}"`); continue; }
    seen.add(c.id);
    hires.push(c);
  }
  const profiles = [];
  const pseen = new Set();
  for (const p of Array.isArray(doc.profiles) ? doc.profiles : []) {
    let c;
    try { c = cleanProfile(p, seen); } catch (e) { bad(e.message); continue; }
    if (pseen.has(c.id)) { bad(`Two factories share the id "${c.id}"`); continue; }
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

// Never lose the user's crew file: a BOM is ignored, bad entries are skipped (not the whole roster), and a file
// that cannot be read as crew at all is kept as crew.json.bad-<time> before falling back to the seed crew, so the
// next save cannot overwrite it.
function loadCrew(file, log = (msg) => console.warn('[crew] ' + msg)) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch { return seedCrew(); }
  const keep = (why) => {
    const bak = `${file}.bad-${Date.now()}`;
    try { fs.copyFileSync(file, bak); log(`${why}; kept a copy at ${bak}`); } catch (e) { log(`${why}; could not back it up: ${e.message}`); }
  };
  let doc;
  try { doc = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw); } catch (e) { keep(`crew file did not parse (${e.message})`); return seedCrew(); }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) { keep('crew file is not a crew object'); return seedCrew(); }
  const dropped = [];
  const crew = cleanCrew(doc, { lenient: true, dropped });
  if (dropped.length) keep(`skipped ${dropped.length} bad entr${dropped.length === 1 ? 'y' : 'ies'}: ${dropped.join('; ')}`);
  return crew;
}

function agentDef(h) {
  const a = {
    description: `${h.name} (${h.title || 'saved worker'}). ${h.when}`,
    prompt: [
      `You are ${h.name}${h.title ? `, the ${h.title.toLowerCase()}` : ''} on a Lotlworks crew.`,
      h.style,
      'Work independently on the job you were given. Your final message is your report to the Foreman, so make it specific and easy to act on.',
    ].filter(Boolean).join('\n\n'),
  };
  if (TOOLSETS[h.tools]) a.tools = TOOLSETS[h.tools];
  if (h.model) a.model = h.model;
  if (h.effort) a.effort = h.effort;
  return a;
}

const simpleJobs = (shell) => `finding files and facts, looking things up, counting, ${shell ? 'running one check, taking and looking at screenshots' : 'looking at screenshots'}`;
// o: { model, shell: the shift has full access }
function lookoutAgent({ model, shell }) {
  return {
    description: `${LOOKOUT.name} (${LOOKOUT.title}). Fast and cheap, for ${simpleJobs(shell)}. Not for writing code, reviews or anything that needs judgement.`,
    prompt: 'You are the Lookout on a Lotlworks crew. You do one simple job: find, look up, count, check or look at something. Change no files. Report exactly what you found, with paths, line numbers, links or numbers, and say plainly what you could not find or are not sure of. Leave judgement to the Foreman.',
    tools: [...TOOLSETS.read, 'WebSearch', 'WebFetch', ...(shell ? ['Bash', 'PowerShell'] : [])],
    model, effort: 'medium',
  };
}

// The front desk (the Secretary, front-desk.js) is built in: on call in every shift (every factory, only-crew ones
// too, and Auto), and the Foreman is told to brief her first on non-trivial orders. Not a saved hire.
const FRONT_DESK_ID = frontDeskLib.FRONT_DESK_ID;
const deskName = (staff) => (staff && staff.secretary && staff.secretary.name) || frontDeskLib.FRONT_DESK.name;

// --agents payload for Claude Code: { slug: { description, prompt, tools?, model?, effort? } }.
// With no profile (Auto), every saved worker is on call. The front desk is always on call, listed first.
// o: { staff (data/config.json staff, for her display name), notes (the owner's private house notes),
//   lookout ({ model, shell }: adds the Lookout), crewModel (written into everybody else's definition),
//   also (ids of workers on call besides the profile's own) }.
function agentsFor(profile, crew, o = {}) {
  const hires = [];
  const ids = profile ? [...profile.crew, ...(o.also || [])] : crew.hires.map((h) => h.id);
  for (const id of ids) {
    const h = crew.hires.find((x) => x.id === id);
    if (h && !hires.includes(h)) hires.push(h);
  }
  const out = {};
  if (!o.round) out[FRONT_DESK_ID] = frontDeskLib.frontDeskAgent({
    name: deskName(o.staff),
    notes: o.notes || '',
    roster: [...hires, ...(o.lookout ? [{ ...LOOKOUT, when: simpleJobs(o.lookout.shell) }] : [])].map((h) => ({ id: h.id, name: h.name, title: h.title, when: h.when })),
  });
  for (const h of hires) out[h.id] = agentDef(h);
  if (o.crewModel) for (const a of Object.values(out)) a.model = o.crewModel;
  if (o.lookout) out[LOOKOUT.id] = lookoutAgent(o.lookout);
  return out;
}

const SAVE_LANG = 'factory-save';
const FENCE = '```';

// How the foreman builds reusable workers and factories when the user asks for them.
function savePromptLines() {
  return [
    '',
    `Building reusable crews: when the user asks you to set up, build, create or save an agent, worker, crew or factory for a recurring kind of task (for example "make me a shopping agent I can reuse"), design it and save it by putting ONE fenced code block with the language tag ${SAVE_LANG} in your final message. Lotlworks saves it to the Hiring hall and every future shift can rehire it. Only do this when the user asks for something reusable. The block is JSON:`,
    FENCE + SAVE_LANG,
    '{"factory": {"id": "sneaker-shopping", "name": "Sneaker shopping", "icon": "👟", "brief": "What this factory is for and the rules every shift should follow.", "crew": ["sneaker-scout", "resale-checker"], "onlyCrew": false, "mode": "readonly"},',
    ' "hires": [{"id": "sneaker-scout", "name": "Scout", "title": "Sneaker deal scout", "when": "When to hire this worker.", "style": "Their personality, method and rules, written as instructions to them.", "tools": "research", "model": "", "color": "blue", "hat": "cap"}]}',
    FENCE,
    `Rules: ids are lowercase-with-dashes and must not be general-purpose, explore, plan or web-fetch. Reusing an existing id updates that worker or factory. "factory" is optional (leave it out to only save workers). tools is one of ${Object.keys(TOOLSETS).join(', ')}, and a save can only give what this shift's own access allows (Read only: read or research; Read + edit: up to edit; all only from a Full access shift). model is "", haiku, sonnet or opus. effort, if you set it, is one of ${EFFORTS.join(', ')}. color is one of ${MORPHS.join(', ')}. hat is one of ${HATS.join(', ')}. mode is readonly or edits (only the owner can give a factory full access or a folder, in the Hiring hall). Give each worker a distinct, specific working style and a name no saved worker already uses; 2 to 5 workers is usually right. Briefly tell the user what you saved. You do not need to hire anyone to build a crew; just design it.`,
    'A saved worker can be hired in this shift too, from the user\'s next message on. If this very order still has a job for one, add "hireNow": true beside "hires" and end your turn there, with nothing left running in the background: Lotlworks writes to you once it can be hired, and you go on. Leave it out otherwise, because it costs an extra turn. If a saved worker is missing from your agent types, save just its "id" again with "hireNow": true.',
  ];
}

// Added to the instructions of every worker, the built-in ones too (--append-subagent-system-prompt-file, index.js): they do
// most of the spending, and a general-purpose worker gets no other text from here. It must hold for any job and any tools.
function workerRules() {
  return [
    '# Working rules of this factory',
    'Every step sends your whole conversation again, so whatever you print or read is paid for many times. Never save on the work itself: run every test and check, and follow every rule of your job. Save on these instead:',
    '- Files: search first, then read only the lines you need. Read a file over 30 KB whole only when your instructions say to read it in full, and then once. Do not read again what you already have, unless it changed.',
    '- Output: print the answer, not the raw material: count, grep, head or tail. Send long output (tests, builds, logs, pages, JSON) to a file, then print its end and every failure.',
    '- Waiting: no single command or wait over 4 minutes: after 5 quiet minutes your conversation is charged again at over ten times the price. Run longer work in the background, output to a file, look at it in between, and report only when it has ended. The same goes for a command that is moved to the background by itself: your report can stop it, and its result is lost.',
    '- Pictures: look at all you need to judge the work, but not twice at one that did not change. Measure with a script what a script can measure.',
    '- Size: save results as you go. If the job turns out to be several big ones, finish the first properly and report what is done, what is left and where the files are, so that a fresh worker can take the rest.',
    '- Report: short and complete: the result with numbers, changed files with full paths, what you could not check. Put long detail in a file if you can write one, and give its path.',
  ].join('\n');
}

// staff: data/config.json staff (names only reach the prompt; the instructions are fixed).
// round: a round of a standing order. Its brief is written already and nobody is there to talk to, so it goes without the
// front desk and the manual for saving crews. readonly: a Read only shift, where nobody can write a file. lookout: as in agentsFor.
// mixed: the whole crew is on one model, except the Lookout.
function foremanPrompt({ maxWorkers, profile, crew, staff, round, readonly, lookout, mixed }) {
  const cap = maxWorkers > 0 ? `up to ${maxWorkers} workers at once` : 'as many workers as the job genuinely benefits from';
  const few = `${maxWorkers} worker${maxWorkers === 1 ? '' : 's'}`;
  const plan = maxWorkers > 0 ? ` Claude Code refuses more than that. Plan an order with about ${few} in all${round ? '' : ' besides the front desk'}, and with more only when the job really has that many separate parts.` : '';
  const fmName = staff && staff.foreman && staff.foreman.name;
  const lines = [
    'You are the Foreman of Lotlworks, a visual workspace where the user watches your crew of subagents work on a live factory floor.' + (fmName && fmName !== 'Foreman' ? ` Your name is ${fmName}.` : ''),
    `For any request with more than one meaningful part, break it into independent pieces and delegate them to subagents with the Agent tool, launching several Agent calls in a single message so they run in parallel (${cap}).${plan} If one order contains several unrelated tasks, handle them all, in parallel where possible.`,
    'Give every Agent call a short, specific description of 3 to 6 words, because it is printed on the worker\'s job ticket.',
    'Run workers in the foreground (run_in_background: false) so their reports come back to you.',
    'The factory keeps your session open for as long as a background worker or command is running, so never start a sleep or heartbeat just to hold it open.',
    'Do light coordination yourself, then combine the reports into one clear final answer. If the request is trivial, answer it directly without hiring anyone.',
    'Give each worker one job with a clear end, and say in the prompt: the goal, what to hand back, what not to touch, and which files (and which parts of them) to read. Every step a worker takes sends its whole conversation again, so several workers with one job each cost far less than one worker with a long list. For the next piece of work hire a fresh worker; message an old one only for a short follow-up on what it just did. If a worker reports that part of its job is left, hire a fresh one for that part.',
    `Ask workers for short reports${readonly ? '' : ' with long detail in files'}. Check their results where it matters, but do not do their work again yourself. Print only what you need: count, grep or tail instead of whole files and logs.`,
    'The user can send you more messages while the shift is open; treat each one as a follow-up order on the same job.',
    'Spreadsheets and other files live on this computer. When an order is about a sheet, edit the local file itself (back it up first, save to a temporary file and swap it in, reopen it to check) and count the job done when the local file is saved. An online copy you cannot write to is never a reason to stop, wait or hand the user manual steps: say once, in a line, that it is behind the local file. If the local file is locked because it is open in another program, save beside it under a clear name and say so. If this shift has no shell to edit an .xlsx with, write a .csv next to it instead.',
  ];
  // What to hire each one for is not repeated here: Claude Code lists every worker with that text (agentDef's description),
  // and lists them again after it has summarised the conversation.
  const line = (h) => `- ${h.id}: ${h.name}, ${h.title || 'saved worker'}`;
  const whatFor = 'Your list of agent types says what to hire each one for.';
  if (profile) {
    if (profile.brief) lines.push(`\nAbout this factory: ${profile.brief}`);
    const hires = profile.crew.map((id) => crew.hires.find((h) => h.id === id)).filter(Boolean);
    if (hires.length) {
      lines.push('\nThis factory keeps a saved crew. Rehire them by passing their id as subagent_type when the work fits their specialty (you can hire the same one several times in parallel). ' + whatFor);
      for (const h of hires) lines.push(line(h));
      lines.push(profile.onlyCrew
        ? `Only hire from this saved crew${round ? '' : ' (and the front desk below)'}. Do not use the built-in worker types.`
        : 'You may still use the built-in worker types (Explore, general-purpose) for anything the saved crew does not cover.');
    }
  } else if (crew && crew.hires.length) {
    // Auto: the foreman picks the factory and crew that fit each order.
    lines.push('\nThis Lotlworks install has saved factories and a saved crew. For each order, decide which factory it belongs to (if any), follow that factory\'s brief, and rehire its saved workers by passing their id as subagent_type. If a factory says to only use its crew, do that for orders that belong to it. Use the built-in worker types (Explore, general-purpose) for anything no saved worker covers. ' + whatFor);
    const onProfile = new Set();
    for (const p of crew.profiles) {
      if (!p.brief && !p.crew.length) continue;
      lines.push(`\nFactory "${p.name}"${p.brief ? `: ${p.brief}` : ''}${p.onlyCrew && p.crew.length ? ' (only hire its saved crew for these orders)' : ''}`);
      for (const id of p.crew) { const h = crew.hires.find((x) => x.id === id); if (h) { lines.push(line(h)); onProfile.add(id); } }
    }
    const loose = crew.hires.filter((h) => !onProfile.has(h.id));
    if (loose.length) { lines.push('\nOther saved workers:'); for (const h of loose) lines.push(line(h)); }
  }
  if (lookout) lines.push(`\nSimple jobs: ${LOOKOUT.name} (subagent_type "${LOOKOUT.id}") runs on a cheaper model and is allowed in every factory, also where only the saved crew is. Hire it for ${simpleJobs(lookout.shell)}. Never give it code to write, a review or anything that needs judgement. If its answer is thin, do not send it again: give the job to a normal worker.${mixed ? ' Never pass a model on a hire, whoever it is: the crew\'s model is set already, and yours would replace it.' : ''}`);
  if (round) {
    lines.push('\nThis is a round of a standing order: its brief is final. There is no front desk here, also where a factory\'s brief mentions one.');
    return lines.join('\n');
  }
  {
    const brief = profile
      ? (profile.brief ? 'this factory\'s brief (the "About this factory" text above)' : 'a note that this factory has no brief')
      : 'the brief of the factory the order belongs to (if any)';
    const fd = { id: FRONT_DESK_ID, name: deskName(staff) };
    lines.push(`\nFront desk: ${fd.name} (subagent_type "${fd.id}", front desk prompt translator) turns the owner's words into a clear brief. For every new order or follow-up that is more than trivial, FIRST hire ${fd.id} in the foreground (run_in_background: false) with the owner's exact words plus ${brief}. Use her rewritten brief and her suggested sub-prompts to plan the job and to brief your workers. She is allowed in every factory, including factories that only use their own saved crew. Skip her for trivial one-liners you can answer directly.`);
  }
  lines.push(...savePromptLines());
  return lines.join('\n');
}

// Pull factory-save blocks out of foreman text. Returns [{raw, data?, error?}].
const SAVE_RE = new RegExp(FENCE + SAVE_LANG + '[^\\n]*\\n([\\s\\S]*?)' + FENCE, 'g');
function extractSaves(text) {
  const out = [];
  SAVE_RE.lastIndex = 0;
  let m;
  while ((m = SAVE_RE.exec(String(text || '')))) {
    try { out.push({ raw: m[0], data: JSON.parse(m[1]) }); } catch (e) { out.push({ raw: m[0], error: 'The JSON did not parse: ' + e.message }); }
  }
  return out;
}

const MODE_RANK = { readonly: 0, edits: 1, full: 2 };
const MODE_OF = ['readonly', 'edits', 'full'];
// How much a hire's toolset can do, and the most a factory-save from a shift of each mode may grant or touch:
// a Read only shift up to research, Read + edit up to edit, only Full may give or change a worker with every tool.
const TOOL_RANK = { read: 0, research: 1, edit: 2, all: 3 };
const TOOL_CAP = [TOOL_RANK.research, TOOL_RANK.edit, TOOL_RANK.all];
const TOOL_WHAT = { edit: 'can edit files', all: 'can use every tool' };

// Merge a factory-save payload into the crew doc. Returns { crew, hires, factory } or throws.
// A save comes from model output (which may have read untrusted pages), so it can never raise a factory's access
// above the shift's own mode (opts.maxMode) and never to Full, and it cannot set a factory's folder: only the owner
// sets those in the Hiring hall. Existing access and folder are kept.
// It also cannot change anything that runs with more access than the shift had: a factory above the shift's mode
// (except to lower its mode), a worker on such a factory, or a worker whose toolset is above the shift's (TOOL_CAP),
// and it cannot give any worker, new or old, a toolset above the shift's. Otherwise a Read only shift that read an
// untrusted page could plant a worker with every tool that a later Full (Auto) shift puts on call.
// New workers and factories within those limits are still fine.
function applySave(crew, data, { maxMode = 'edits' } = {}) {
  if (!data || typeof data !== 'object') throw new Error('Expected a JSON object');
  const next = JSON.parse(JSON.stringify(crew));
  const shiftRank = Object.hasOwn(MODE_RANK, maxMode) ? MODE_RANK[maxMode] : 0;
  const toolCap = TOOL_CAP[shiftRank];
  const above = next.profiles.filter((p) => (MODE_RANK[p.mode] ?? 0) > shiftRank);
  const refuse = (what) => { throw new Error(`${what} has more access than this shift, so only the owner can change it in the Hiring hall`); };
  const savedHires = [];
  for (const h of Array.isArray(data.hires) ? data.hires : []) {
    if (!h || typeof h !== 'object') throw new Error('Every worker in "hires" must be an object');
    const i = next.hires.findIndex((x) => x.id === h.id);
    if (i !== -1) {
      const old = next.hires[i];
      const on = above.find((p) => p.crew.includes(old.id));
      if (on) refuse(`Worker "${old.id}" is on factory "${on.id}", which`);
      if ((TOOL_RANK[old.tools] ?? 0) > toolCap) refuse(`Worker "${old.id}" ${TOOL_WHAT[old.tools]}, which`);
    }
    if (Object.hasOwn(TOOL_RANK, h.tools) && TOOL_RANK[h.tools] > toolCap) {
      refuse(`A worker that ${TOOL_WHAT[h.tools]} (asked for "${String(h.id)}")`);
    }
    const merged = i === -1 ? { ...h } : { ...next.hires[i], ...h, stats: next.hires[i].stats };
    if (i === -1 && merged.name) {
      // keep names unique so the floor and the roster stay readable
      const taken = new Set(next.hires.map((x) => String(x.name).toLowerCase()));
      let n = 2, base = String(merged.name);
      while (taken.has(String(merged.name).toLowerCase())) merged.name = base + ' ' + n++;
    }
    if (i === -1) next.hires.push(merged); else next.hires[i] = merged;
    savedHires.push(h.id);
  }
  let factory = null;
  if (data.factory && typeof data.factory === 'object') {
    const { cwd, ...f } = data.factory;
    const i = next.profiles.findIndex((x) => x.id === f.id);
    const prev = i === -1 ? null : next.profiles[i];
    if (prev && above.includes(prev)) {
      // Only a plain lowering of its access (id and mode, nothing else) is allowed.
      const lowerOnly = Object.keys(f).every((k) => k === 'id' || k === 'mode') && Object.hasOwn(MODE_RANK, f.mode) && MODE_RANK[f.mode] <= shiftRank;
      if (!lowerOnly) refuse(`Factory "${prev.id}"`);
    }
    const cap = Math.min(Object.hasOwn(MODE_RANK, maxMode) ? MODE_RANK[maxMode] : 0, MODE_RANK.edits);
    const prevRank = prev ? MODE_RANK[prev.mode] ?? 0 : 0;
    const asked = Object.hasOwn(MODE_RANK, f.mode) ? MODE_RANK[f.mode] : prevRank;
    f.mode = MODE_OF[Math.min(asked, Math.max(cap, prev ? prevRank : 0))];
    const merged = i === -1 ? { maxWorkers: 0, crew: [], ...f, cwd: '' } : { ...prev, ...f, cwd: prev.cwd };
    if (i === -1) next.profiles.push(merged); else next.profiles[i] = merged;
    factory = f.id;
  }
  if (!savedHires.length && !factory) throw new Error('Nothing to save: include "hires" and/or "factory"');
  const cleaned = cleanCrew(next);
  if (factory) {
    const p = cleaned.profiles.find((x) => x.id === factory);
    const missing = (Array.isArray(data.factory.crew) ? data.factory.crew : []).filter((id) => !p.crew.includes(id));
    if (missing.length) throw new Error(`Factory crew lists unknown worker ids: ${missing.join(', ')}`);
  }
  return { crew: cleaned, hires: savedHires, factory };
}

module.exports = { LOOKOUT, EFFORTS, cleanEffort, FRONT_DESK_ID, RESERVED_IDS, MORPHS, HATS, TOOLSETS, MODELS, SEED_HIRES, SEED_PROFILES, SAVE_LANG, cleanCrew, seedCrew, loadCrew, agentsFor, workerRules, foremanPrompt, extractSaves, applySave };
