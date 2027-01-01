'use strict';
// What the Foreman and the workers are told: short, and nothing lost by it.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../server/crew.js');

const both = (o) => [C.foremanPrompt({ maxWorkers: 0, ...o }), C.foremanPrompt({ maxWorkers: 0, round: true, ...o })];

// A crew that has everything: two factories that share a worker, one with only its own crew, one with no crew, a loose worker.
const crew = C.cleanCrew({
  hires: ['ann', 'bob', 'cat', 'dan'].map((id) => ({ id: `w-${id}`, name: `Name-${id}`, title: `Title ${id}`, when: `Jobs about ${id}, and nothing else.`, style: `Style of ${id}.` })),
  profiles: [
    { id: 'one', name: 'Factory One', brief: 'Brief one: never buy anything.', crew: ['w-ann', 'w-bob'], onlyCrew: true },
    { id: 'two', name: 'Factory Two', brief: 'Brief two.', crew: ['w-bob', 'w-cat'] },
    { id: 'three', name: 'Factory Three', brief: 'Brief three, no crew.' },
  ],
});

test('every saved worker and factory reaches the Foreman, in Auto and in its own factory', () => {
  for (const c of [crew, C.seedCrew()]) {
    for (const p of both({ profile: null, crew: c })) {
      for (const h of c.hires) assert.ok(p.includes(`- ${h.id}: ${h.name}, ${h.title}`), `${h.id} is in Auto`);
      for (const f of c.profiles) if (f.brief) assert.ok(p.includes(`Factory "${f.name}": ${f.brief}`), `${f.id} and its brief are in Auto`);
    }
    for (const f of c.profiles) for (const p of both({ profile: f, crew: c })) {
      if (f.brief) assert.ok(p.includes(`About this factory: ${f.brief}`));
      for (const id of f.crew) assert.ok(p.includes(`- ${id}: `), `${id} is in ${f.id}`);
      if (f.crew.length) assert.match(p, f.onlyCrew ? /Only hire from this saved crew/ : /You may still use the built-in worker types/);
    }
  }
  assert.match(both({ profile: null, crew })[0], /Factory "Factory One"[^\n]*\(only hire its saved crew for these orders\)/);
});

test('what to hire a worker for is said once: in the list Claude Code makes of --agents', () => {
  for (const c of [crew, C.seedCrew()]) for (const f of [null, ...c.profiles]) {
    const agents = C.agentsFor(f, c), prompts = both({ profile: f, crew: c });
    const ids = f ? f.crew : c.hires.map((h) => h.id);
    for (const id of ids) {
      const h = c.hires.find((x) => x.id === id);
      assert.ok(agents[id].description.includes(h.when), `${id} is listed with all of its text`);
      assert.ok(agents[id].prompt.includes(h.style), `${id} gets all of its own instructions`);
      for (const p of prompts) assert.ok(!p.includes(h.when), `${id}: not a second time in the Foreman's prompt`);
    }
    if (ids.length) for (const p of prompts) assert.match(p, /Your list of agent types says what to hire each one for/);
  }
});

// Every rule by a few of its own words. A rule that is new or worded differently is changed here too, on purpose.
const ALWAYS = [
  'You are the Foreman of Lotlworks', 'break it into independent pieces and delegate them to subagents with the Agent tool', 'launching several Agent calls in a single message',
  'Hire as many workers as the job really needs, each with one clear job', 'handle them all, in parallel where possible', 'description of 3 to 6 words', 'Run workers in the foreground (run_in_background: false)', 'never start a sleep or heartbeat just to hold it open',
  'Do light coordination yourself', 'combine the reports into one clear final answer', 'answer it directly without hiring anyone',
  'one job with a clear end', 'the goal, what to hand back, what not to touch, and which files (and which parts of them) to read', 'several workers with one job each cost far less than one worker with a long list',
  'hire a fresh worker; message an old one only for a short follow-up', 'part of its job is left, hire a fresh one for that part',
  'Check their results where it matters', 'do not do their work again yourself', 'Print only what you need: count, grep or tail',
  'treat each one as a follow-up order on the same job', 'Spreadsheets and other files live on this computer', 'edit the local file itself', 'back it up first, save to a temporary file and swap it in, reopen it to check',
  'count the job done when the local file is saved', 'never a reason to stop, wait or hand the user manual steps', 'say once, in a line, that it is behind the local file',
  'save beside it under a clear name and say so', 'write a .csv next to it instead',
];
const CAP = ['each with one clear job, but at most 4 at once: Claude Code refuses more'];
const PICKS = ['finding files or text, counting', 'clear routine work that is easy to check', 'normal building, writing', 'review (never lower), hard bugs', 'In doubt take the later line', 'hire a fresh one a step up instead of repeating', 'set by the owner stays: leave that one out of the call'];
const BOTH = ['asks you to pass both `model` and `effort` on every Agent call', '- sonnet, low: ', '- opus, high: ', 'never a model stronger than your own'];
const ONE_MODEL = ['asks you to pass `effort` on every Agent call', 'Never pass `model`: the whole crew is on one model already', '- low: ', '- high: '];
const HAS_CREW = ['Your list of agent types says what to hire each one for'];
const AUTO = [
  'This Lotlworks install has saved factories and a saved crew', 'decide which factory it belongs to (if any), follow that factory\'s brief, and rehire its saved workers by passing their id as subagent_type',
  'If a factory says to only use its crew, do that for orders that belong to it', '(only hire its saved crew for these orders)', 'for anything no saved worker covers', 'Other saved workers:',
];
const OWN_CREW = ['This factory keeps a saved crew', 'Rehire them by passing their id as subagent_type', 'you can hire the same one several times in parallel'];
const ONLY_CREW = ['Only hire from this saved crew', 'Do not use the built-in worker types'];
const MIXED_CREW = ['You may still use the built-in worker types (Explore, general-purpose) for anything the saved crew does not cover'];
const ROUND = ['This is a round of a standing order: its brief is final', 'There is no front desk here'];
const DESK = [
  'turns the owner\'s words into a clear brief', 'For every new order or follow-up that is more than trivial, FIRST hire secretary in the foreground', 'with the owner\'s exact words plus',
  'Use her rewritten brief and her suggested sub-prompts', 'She is allowed in every factory', 'Skip her for trivial one-liners', 'pass neither for her', 'Leave model "" and effort out unless the user asks',
  'Building reusable crews: when the user asks you to set up', 'ONE fenced code block with the language tag factory-save', 'saves it to the Hiring hall', 'Only do this when the user asks for something reusable', 'The block is JSON:', '"onlyCrew": false', '"style": "Their personality, method and rules',
  'ids are lowercase-with-dashes and must not be general-purpose', 'Reusing an existing id updates', '"factory" is optional', 'a save can only give what this shift\'s own access allows',
  'model is "", haiku', 'effort, if you set it, is one of low, medium', 'color is one of', 'hat is one of', 'only the owner can give a factory full access or a folder',
  'a distinct, specific working style and a name no saved worker already uses', '2 to 5 workers is usually right', 'Briefly tell the user what you saved', 'You do not need to hire anyone to build a crew',
  'can be hired in this shift too, from the user\'s next message on', 'add "hireNow": true beside "hires" and end your turn there, with nothing left running in the background', 'Leave it out otherwise, because it costs an extra turn', 'save just its "id" again with "hireNow": true',
];
const WORKERS = [
  'a command that is moved to the background by itself: your report can stop it, and its result is lost',
  '# Working rules of this factory', 'Every step sends your whole conversation again', 'Never save on the work itself: run every test and check, and follow every rule of your job', 'Save on these instead:',
  'search first, then read only the lines you need', 'whole only when your instructions say to read it in full, and then once', 'Do not read again what you already have, unless it changed',
  'print the answer, not the raw material', 'Send long output', 'print its end and every failure', 'no single command or wait over 4 minutes', 'Run longer work in the background, output to a file, look at it in between', 'report only when it has ended',
  'look at all you need to judge the work, but not twice', 'Measure with a script', 'save results as you go', 'finish the first properly and report what is done, what is left and where the files are',
  'the result with numbers, changed files with full paths, what you could not check', 'Put long detail in a file if you can write one, and give its path',
];

// The text without one sentence, for every sentence of ours in it. Not cut: the lines about this crew's workers and factories
// (tested above) and the example of a save block.
function withoutOne(text) {
  const ours = text.split('\n').filter((l) => l.trim() && !/^(- w-|Factory "|About this factory|```|\{"factory"| "hires")/.test(l));
  return ours.flatMap((l) => l.split(/(?<=[.!?]) (?=[A-Z])/)).map((s) => ({ s, cut: text.replace(s, () => '') }));
}
// Every rule is in the text, and with any one sentence gone a rule is missed. So none can go, and none can come, without this list.
function keepsEveryRule(text, rules, where) {
  const missing = (t) => rules.filter((r) => !t.includes(r));
  assert.deepEqual(missing(text), [], `${where}: every rule is there`);
  for (const { s, cut } of withoutOne(text)) assert.ok(missing(cut).length, `${where}: put this one in the lists above: ${s}`);
}

test('the Foreman keeps every rule, in every kind of shift', () => {
  for (const f of [null, ...crew.profiles]) for (const round of [false, true]) for (const readonly of [false, true]) for (const maxWorkers of [0, 4]) {
    const kind = !f ? [...AUTO, ...HAS_CREW] : !f.crew.length ? [] : [...OWN_CREW, ...HAS_CREW, ...(f.onlyCrew ? ONLY_CREW : MIXED_CREW)];
    const limit = maxWorkers ? [...CAP, ...ONE_MODEL] : BOTH;
    const reports = readonly ? 'Ask workers for short reports. ' : 'Ask workers for short reports with long detail in files. ';
    keepsEveryRule(C.foremanPrompt({ maxWorkers, profile: f, crew, round, readonly, oneModel: maxWorkers > 0 }), [...ALWAYS, ...limit, ...PICKS, reports, ...kind, ...(round ? ROUND : DESK)], `${f ? f.id : 'auto'}${round ? ', round' : ''}${readonly ? ', read only' : ''}`);
  }
});

test('the working rules for all workers are complete, short and never trade work for tokens', () => {
  const r = C.workerRules();
  keepsEveryRule(r, WORKERS, 'workers');
  assert.ok(r.length < 1700, `${r.length} characters: every worker pays for them with every step`);
  assert.doesNotMatch(r, /—|[A-Z]:\\|\/Users\/|\/home\//);
});
