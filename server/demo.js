// Demo shifts: scripted runs that emit raw Claude stream-json objects (same shapes as the real CLI),
// so the demo goes through the real Normalizer and UI path without spending tokens.

const SCENARIOS = [
  {
    match: /shop|buy|deal|price|cheap|sneaker|jacket|gift/i,
    prompt: 'Find me the best winter jacket under $200. Check prices, reviews and sizing, and tell me which one to buy.',
    plan: "I'll send my saved shopping crew: Penny hunts the lowest prices, Quinn checks build quality, and Vera reads the reviews for red flags. Then I'll pick one.",
    workers: [
      {
        type: 'stingy-shopper', description: 'Find lowest prices under $200',
        steps: [
          ['WebSearch', { query: 'winter jacket under $200 sale 2026' }, '10 results'],
          ['WebFetch', { url: 'https://www.example-outdoor.com/sale/jackets' }, 'Trail Parka $149 (was $229), Summit Down $189...'],
          ['WebSearch', { query: 'Trail Parka coupon code' }, '6 results'],
          ['WebFetch', { url: 'https://www.example-deals.com/trail-parka' }, 'Extra 15% off with code COLD15'],
        ],
        report: 'Cheapest good option: Trail Parka at $149, or $127 with code COLD15. Summit Down is $189 and never discounted.',
      },
      {
        type: 'quality-snob', description: 'Compare build and warmth',
        steps: [
          ['WebSearch', { query: 'Trail Parka vs Summit Down fill power warmth test' }, '8 results'],
          ['WebFetch', { url: 'https://www.example-gearlab.com/winter-jackets' }, 'Summit Down 700 fill, Trail Parka synthetic 200g...'],
          ['TodoWrite', { todos: [{ content: 'Warmth', status: 'completed' }, { content: 'Seams + zippers', status: 'in_progress' }] }, 'Todos updated'],
        ],
        report: 'Summit Down is warmer (700 fill) and has taped seams. Trail Parka is synthetic and handles wet snow better. Both use YKK zippers.',
      },
      {
        type: 'review-skeptic', description: 'Read reviews for red flags',
        steps: [
          ['WebFetch', { url: 'https://www.example-reviews.com/trail-parka' }, '4.6 stars, 1,204 reviews. Sizing runs large.'],
          ['WebFetch', { url: 'https://www.example-reviews.com/summit-down' }, '4.2 stars. Several reports of down leaking at seams.'],
          ['Grep', { pattern: 'returns|refund' }, 'policy.md:12: 60 day returns'],
        ],
        report: 'Trail Parka reviews are solid, but sizing runs a half size large. Summit Down has repeated complaints about leaking down after one season.',
      },
    ],
    final: "## Buy the Trail Parka\n\n| Jacket | Price | Warmth | Red flags |\n|---|---|---|---|\n| **Trail Parka** | **$127** with COLD15 | Good, best in wet snow | Runs large, size down |\n| Summit Down | $189 | Warmest | Down leaks after a season |\n\nPenny found it at $127 with code **COLD15**, Quinn says it handles wet weather better, and Vera found no durability complaints. Size down a half size.",
  },
  {
    match: /site|web|perf|speed|page|audit|a11y/i,
    prompt: 'Audit the landing page for performance and accessibility problems and fix the easy ones.',
    plan: "I'll split this into four parallel jobs: a bundle-size audit, an accessibility sweep, an image check, and a quick look at how the site performs live. Then I'll apply the safe fixes.",
    workers: [
      {
        type: 'Explore', description: 'Audit JS bundle size',
        steps: [
          ['Glob', { pattern: 'src/**/*.{js,ts}' }, '42 files'],
          ['Read', { file_path: 'vite.config.js' }, 'export default defineConfig({ ... })'],
          ['Bash', { command: 'npx vite build --mode production' }, 'dist/assets/index-3f2a.js  612.4 kB │ gzip: 171.2 kB'],
          ['Grep', { pattern: 'import \\* as THREE' }, 'src/scene.js:1\nsrc/lights.js:2'],
          ['Read', { file_path: 'src/scene.js' }, 'import * as THREE from "three" ...'],
        ],
        report: 'Main bundle is 612 kB (171 kB gzipped). Two files import all of three.js with `import * as THREE`; switching to named imports should cut about 180 kB.',
      },
      {
        type: 'general-purpose', description: 'Accessibility sweep',
        steps: [
          ['Grep', { pattern: '<img(?![^>]*alt=)' }, 'index.html:44\nindex.html:61'],
          ['Read', { file_path: 'index.html' }, '<!doctype html> ...'],
          ['Edit', { file_path: 'index.html', old_string: '<img src="hero.webp">', new_string: '<img src="hero.webp" alt="Team photo">' }, 'The file has been updated.'],
          ['Edit', { file_path: 'index.html', old_string: '<button class="x">', new_string: '<button class="x" aria-label="Close menu">' }, 'The file has been updated.'],
          ['Bash', { command: 'npx pa11y http://localhost:5173' }, 'No issues found!'],
        ],
        report: 'Added alt text to 2 images and an aria-label to the icon-only close button. pa11y now reports 0 issues.',
      },
      {
        type: 'general-purpose', description: 'Optimize hero images',
        steps: [
          ['Glob', { pattern: 'public/**/*.{png,jpg}' }, '7 files'],
          ['Bash', { command: 'ls -lS public/*.png public/*.jpg' }, 'hero.png 2.4 MB\nabout.jpg 880 KB'],
          ['Bash', { command: 'npx sharp-cli -i public/hero.png -o public/hero.webp -f webp -q 80' }, 'hero.webp 214 KB'],
          ['Edit', { file_path: 'index.html', old_string: 'hero.png', new_string: 'hero.webp' }, 'The file has been updated.'],
        ],
        report: 'Converted hero.png (2.4 MB) to WebP (214 KB) and updated the reference. about.jpg is 880 KB and could also be converted.',
      },
      {
        type: 'web-fetch', description: 'Check live Lighthouse score',
        steps: [
          ['WebSearch', { query: 'pagespeed insights api run lighthouse url' }, '5 results'],
          ['WebFetch', { url: 'https://pagespeed.web.dev/analysis?url=example.com' }, 'Performance 61, Accessibility 84, Best Practices 92, SEO 100'],
          ['TodoWrite', { todos: [{ content: 'LCP 4.1s from hero', status: 'completed' }, { content: 'Report', status: 'in_progress' }] }, 'Todos updated'],
        ],
        report: 'Live site scores Performance 61 / Accessibility 84. Largest Contentful Paint is 4.1 s, driven by the hero image.',
      },
    ],
    final: "## Shift report\n\n**Fixed**\n- Hero image converted to WebP: 2.4 MB down to 214 KB (this was the 4.1 s LCP).\n- Added alt text to 2 images and an aria-label to the close button. pa11y: 0 issues.\n\n**Recommended next**\n- Switch `import * as THREE` to named imports in `scene.js` and `lights.js` (about 180 kB smaller bundle).\n- Convert `about.jpg` (880 KB) to WebP too.",
  },
  {
    match: /.*/,
    prompt: 'Research the best budget mechanical keyboards, compare the top three, and write a short buying guide to keyboards.md.',
    plan: "I'll send three researchers out in parallel, one per price tier, plus a writer who drafts the guide once the numbers are in.",
    workers: [
      {
        type: 'general-purpose', description: 'Research under $50 boards',
        steps: [
          ['WebSearch', { query: 'best mechanical keyboard under $50 2026 review' }, '10 results'],
          ['WebFetch', { url: 'https://www.rtings.com/keyboard/reviews/best/budget' }, 'Top picks: Redragon K552, Royal Kludge RK61...'],
          ['WebFetch', { url: 'https://www.reddit.com/r/MechanicalKeyboards/wiki/budget' }, 'Community favorites...'],
        ],
        report: 'Under $50: Royal Kludge RK61 ($39, hot-swap, wireless) beats the Redragon K552 on build and switches.',
      },
      {
        type: 'general-purpose', description: 'Research $50 to $100 boards',
        steps: [
          ['WebSearch', { query: 'best mechanical keyboard $50-$100 gasket mount' }, '10 results'],
          ['WebFetch', { url: 'https://www.rtings.com/keyboard/reviews/best/mechanical' }, 'Keychron V1 Max, Epomaker TH80...'],
          ['WebSearch', { query: 'Keychron V1 Max vs Epomaker TH80 Pro sound test' }, '8 results'],
          ['WebFetch', { url: 'https://www.theverge.com/keychron-v1-max-review' }, 'Gasket mount, QMK/VIA, 2.4 GHz...'],
        ],
        report: '$50 to $100: Keychron V1 Max ($84) for QMK/VIA, gasket mount and three connection modes. Epomaker TH80 Pro is the runner-up.',
      },
      {
        type: 'Explore', description: 'Check existing notes folder',
        steps: [
          ['Glob', { pattern: '**/*.md' }, 'notes/desk-setup.md\nnotes/wishlist.md'],
          ['Read', { file_path: 'notes/desk-setup.md' }, '# Desk setup\n- 75% layout preferred\n- quiet switches'],
          ['Grep', { pattern: 'keyboard' }, 'notes/wishlist.md:3: keyboard under $100'],
        ],
        report: 'Your notes say you prefer a 75% layout and quiet switches, with a budget under $100.',
      },
      {
        type: 'general-purpose', description: 'Draft the buying guide',
        delay: 9000,
        steps: [
          ['TodoWrite', { todos: [{ content: 'Outline', status: 'in_progress' }, { content: 'Write', status: 'pending' }] }, 'Todos updated'],
          ['Write', { file_path: 'keyboards.md', content: '# Budget keyboard guide ...' }, 'File created successfully'],
          ['Read', { file_path: 'keyboards.md' }, '# Budget keyboard guide ...'],
          ['Edit', { file_path: 'keyboards.md', old_string: 'TBD', new_string: 'Keychron V1 Max' }, 'The file has been updated.'],
        ],
        report: 'Wrote keyboards.md: three picks, a comparison table, and a short "which one for you" section.',
      },
    ],
    final: "## Done: `keyboards.md` is written\n\n| Pick | Price | Why |\n|---|---|---|\n| Royal Kludge RK61 | $39 | Hot-swap and wireless at the lowest price |\n| **Keychron V1 Max** | $84 | Best overall: gasket mount, QMK/VIA, 75% layout |\n| Epomaker TH80 Pro | $89 | Runner-up, slightly louder |\n\nYour notes mention a 75% layout and quiet switches, so the **Keychron V1 Max with silent browns** is the one I'd buy.",
  },
];

const rid = () => 'toolu_demo' + Math.random().toString(36).slice(2, 12);
const tid = () => 'a' + Math.random().toString(16).slice(2, 15);
const mid = () => 'msg_demo' + Math.random().toString(36).slice(2, 12);

// Build a timeline [{at, raw}] for a prompt.
function buildTimeline(prompt) {
  const sc = SCENARIOS.find((s) => s.match.test(prompt || '')) || SCENARIOS[SCENARIOS.length - 1];
  const session = 'demo-' + Math.random().toString(36).slice(2, 10);
  const out = [];
  let t = 300;
  const at = (ms, raw) => out.push({ at: ms, raw: { ...raw, session_id: session } });
  const jitter = (a, b) => a + Math.random() * (b - a);

  at(t, { type: 'system', subtype: 'init', session_id: session, model: 'demo-foreman', cwd: 'demo', permissionMode: 'demo', tools: new Array(42).fill(0), agents: ['general-purpose', 'Explore', 'Plan', 'web-fetch'], claude_code_version: 'demo' });
  for (let k = 1; k <= 4; k++) { t += 350; at(t, { type: 'system', subtype: 'thinking_tokens', estimated_tokens: k * 90 }); }
  t += 600;
  at(t, { type: 'assistant', parent_tool_use_id: null, message: { id: mid(), model: 'demo-foreman', content: [{ type: 'text', text: sc.plan }], usage: { input_tokens: 2, cache_read_input_tokens: 14000, output_tokens: 120 } } });

  let maxEnd = t;
  let totalTools = 0;
  sc.workers.forEach((w, i) => {
    const id = rid();
    const task = tid();
    let wt = t + 700 + i * 650 + (w.delay || 0);
    at(wt, { type: 'assistant', parent_tool_use_id: null, message: { id: mid(), content: [{ type: 'tool_use', id, name: 'Agent', input: { description: w.description, subagent_type: w.type, prompt: `${w.description}. Report back with specifics.`, run_in_background: false } }] } });
    wt += 250;
    at(wt, { type: 'system', subtype: 'task_started', task_id: task, tool_use_id: id, description: w.description, subagent_type: w.type, is_backgrounded: false, spawn_depth: 1, prompt: w.description });
    wt += jitter(2600, 3800); // walk in from the door
    let tokens = 12000;
    w.steps.forEach(([name, input, result], s) => {
      const tu = rid();
      if (s === 0 || Math.random() < 0.4) {
        at(wt, { type: 'assistant', parent_tool_use_id: id, message: { id: mid(), content: [{ type: 'thinking', thinking: '' }] } });
        wt += jitter(900, 1800);
      }
      const usage = { input_tokens: 3, cache_read_input_tokens: Math.round(jitter(8000, 20000)), cache_creation_input_tokens: Math.round(jitter(500, 3000)), output_tokens: Math.round(jitter(80, 400)) };
      at(wt, { type: 'assistant', parent_tool_use_id: id, message: { id: mid(), model: 'demo-worker', content: [{ type: 'tool_use', id: tu, name, input }], usage } });
      wt += jitter(2600, 5200); // walk + work
      const isError = name === 'Bash' && Math.random() < 0.12;
      at(wt, { type: 'user', parent_tool_use_id: id, message: { content: [{ type: 'tool_result', tool_use_id: tu, content: isError ? 'Error: command exited with code 1' : result, is_error: isError }] } });
      tokens += Math.round(jitter(1500, 4000));
      totalTools++;
      at(wt + 50, { type: 'system', subtype: 'task_progress', task_id: task, tool_use_id: id, description: w.steps[s + 1] ? `Working on ${w.description.toLowerCase()}` : 'Writing report', last_tool_name: name, usage: { total_tokens: tokens, tool_uses: s + 1, duration_ms: Math.round(wt - t) } });
      wt += jitter(300, 900);
    });
    at(wt, { type: 'assistant', parent_tool_use_id: id, message: { id: mid(), content: [{ type: 'text', text: w.report }] } });
    wt += 800;
    at(wt, { type: 'system', subtype: 'task_updated', task_id: task, patch: { status: 'completed' } });
    at(wt + 30, { type: 'system', subtype: 'task_notification', task_id: task, tool_use_id: id, status: 'completed', summary: w.report, usage: { total_tokens: tokens, tool_uses: w.steps.length, duration_ms: Math.round(wt - t) } });
    at(wt + 60, { type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: '[Subagent hand-back] The report follows:\n  ' + w.report }] }] } });
    maxEnd = Math.max(maxEnd, wt + 60);
  });

  t = maxEnd + 3200; // workers walk back to the office
  at(t, { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.12 }, seven_day: { utilization: 0.08 } } } });
  for (let k = 1; k <= 3; k++) { t += 400; at(t, { type: 'system', subtype: 'thinking_tokens', estimated_tokens: k * 120 }); }
  t += 900;
  at(t, { type: 'assistant', parent_tool_use_id: null, message: { id: mid(), content: [{ type: 'text', text: sc.final }], usage: { input_tokens: 2, cache_read_input_tokens: 30000, output_tokens: 420 } } });
  t += 400;
  at(t, { type: 'result', subtype: 'success', is_error: false, result: sc.final, total_cost_usd: 0, duration_ms: Math.round(t), num_turns: 3 + totalTools, usage: { input_tokens: 40, cache_read_input_tokens: 180000, cache_creation_input_tokens: 42000, output_tokens: 6200 }, permission_denials: [] });

  out.sort((a, b) => a.at - b.at);
  return { prompt: prompt || sc.prompt, timeline: out };
}

module.exports = { buildTimeline, SCENARIOS };
