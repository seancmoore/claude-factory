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

test('the Foreman keeps every rule, and is told to give one job to a worker', () => {
  const rules = [
    /delegate them to subagents with the Agent tool/, /several Agent calls in a single message/, /handle them all, in parallel/,
    /description of 3 to 6 words/, /run_in_background: false/, /never start a sleep or heartbeat just to hold it open/,
    /combine the reports into one clear final answer/, /answer it directly without hiring anyone/, /treat each one as a follow-up order/,
    /edit the local file itself \(back it up first/, /locked because it is open in another program/, /write a \.csv next to it/,
    /one job with a clear end/, /what not to touch/, /hire a fresh worker; message an old one only for a short follow-up/, /Check their results where it matters/,
  ];
  for (const f of [null, ...crew.profiles]) for (const p of both({ profile: f, crew })) for (const r of rules) assert.match(p, r);
  const [full] = both({ profile: null, crew });
  for (const r of [/FIRST hire secretary/, /Building reusable crews/, /"onlyCrew": false/, /only the owner can give a factory full access/]) assert.match(full, r);
});

test('the working rules for all workers are short and never trade work for tokens', () => {
  const r = C.workerRules();
  assert.ok(r.length < 1700, `${r.length} characters: every worker pays for them with every step`);
  for (const x of [/run every test and check/, /follow every rule of your job/, /when your instructions say to read it in full/, /print its end and every failure/, /no single command or wait over 4 minutes/, /what you could not check/]) assert.match(r, x);
  assert.doesNotMatch(r, /—|[A-Z]:\\|\/Users\/|\/home\//);
});
