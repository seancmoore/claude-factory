// Demo shifts: scripted runs that emit raw Claude stream-json objects (same shapes as the real CLI),
// so the demo goes through the real Normalizer and UI path without spending tokens.

const SCENARIOS = [
  {
    // A deliberately crowded floor: 12 workers, every room in use, a sub-hire, a failed worker and a background
    // worker that outlives the first answer. Used to look at crowding, slot overflow and catch-up without tokens.
    // Each worker's first tool sends them to a different room (`brief` and `staged()` below), so the opening
    // seconds show the whole floor at work; "stress" in the prompt keeps the old packed-Archive opening.
    // Hires 0.75 s apart (0.3 s after the sixth) with a short walk-in, so each first tool is queued while the worker
    // is still clocking in and they walk from the ticket machine straight to their station (the opening fills five
    // or more rooms).
    id: 'rush', profileId: 'auto', stagger: 750, walkIn: [300, 700],
    match: /\b(rush|stress|busy)\b/i,
    prompt: 'Rush hour: checkout is slow on launch day. Find the cause, patch what is safe, and tell me what is still open.',
    plan: "All hands for this one. I'm sending eleven workers at once: log readers, two profilers, a fixer, a tracker sweep, a status check and a background test run. Anyone who needs a second pair of hands can hire their own helper.",
    interim: "## First pass: the slow query is patched\n\nThe checkout slowdown comes from an unindexed lookup on `orders.customer_id`. The profiler hired a helper to add the index, and the p95 is back under 300 ms.\n\nOne worker could not reach the payments sandbox, and the end-to-end suite is still running in the background. I'll report again when it lands.",
    workers: [
      {
        type: 'Explore', description: 'Read the checkout error logs', brief: true,
        steps: [
          ['Glob', { pattern: 'logs/checkout-*.log' }, '14 files'],
          ['Grep', { pattern: 'timeout|ECONNRESET' }, 'checkout-0412.log:881\ncheckout-0412.log:902 ...'],
          ['Read', { file_path: 'logs/checkout-0412.log' }, '12:01:07 WARN slow query 4.2s orders.customer_id'],
        ],
        report: 'The logs show 312 slow-query warnings since noon, all on the orders lookup by customer_id.',
      },
      {
        type: 'Explore', description: 'Trace the checkout request path',
        steps: [
          ['Grep', { pattern: 'router.post\\(.*/checkout' }, 'src/routes/checkout.js:18'],
          ['Read', { file_path: 'src/routes/checkout.js' }, 'router.post("/checkout", loadCart, loadOrders, charge)'],
          ['Read', { file_path: 'src/db/orders.js' }, 'SELECT * FROM orders WHERE customer_id = $1'],
          ['TodoWrite', { todos: [{ content: 'Map the request path', status: 'completed' }, { content: 'Flag the slow hop', status: 'in_progress' }] }, 'Todos updated'],
        ],
        report: 'Checkout runs loadCart, loadOrders, then charge. loadOrders does a full scan of orders for every request.',
      },
      {
        type: 'general-purpose', description: 'Profile the orders query',
        steps: [
          ['Bash', { command: 'psql -c "EXPLAIN ANALYZE SELECT * FROM orders WHERE customer_id = 42"' }, 'Seq Scan on orders  (actual time=0.02..4180.11 rows=17)'],
          ['Bash', { command: 'psql -c "\\d orders"' }, 'Indexes: "orders_pkey" PRIMARY KEY, btree (id)'],
          ['Read', { file_path: 'src/db/schema.sql' }, 'CREATE TABLE orders ( id serial, customer_id int, ... )'],
        ],
        sub: {
          after: 1, type: 'general-purpose', description: 'Add the missing index',
          steps: [
            ['Write', { file_path: 'migrations/0042_orders_customer_idx.sql', content: 'CREATE INDEX CONCURRENTLY orders_customer_idx ON orders (customer_id);' }, 'File created successfully'],
            ['Bash', { command: 'npm run migrate -- 0042' }, 'Applied 0042_orders_customer_idx (11.4s)'],
            ['Bash', { command: 'psql -c "EXPLAIN ANALYZE SELECT * FROM orders WHERE customer_id = 42"' }, 'Index Scan using orders_customer_idx  (actual time=0.03..0.09 rows=17)'],
          ],
          report: 'Added orders_customer_idx. The lookup went from 4.2 s to under 1 ms.',
        },
        report: 'The orders lookup was a 4.2 s sequential scan. I hired a helper to add the index, and it now takes under 1 ms.',
      },
      {
        type: 'general-purpose', description: 'Sweep the issue tracker',
        steps: [
          ['WebFetch', { url: 'https://github.com/example/storefront/issues?q=checkout+slow' }, '3 open issues: #481, #486, #490'],
          ['ToolSearch', { query: 'select:mcp__github__get_issue' }, '1 tool loaded'],
          ['mcp__github__get_issue', { number: 486 }, '#486 Checkout spinner hangs for 5s (14 reactions)'],
          ['Read', { file_path: 'CHANGELOG.md' }, '## 4.12.0\n- Order history on the checkout page'],
        ],
        report: 'Three open issues describe the same hang (#481, #486, #490). All started with 4.12.0, which added order history to checkout.',
      },
      {
        type: 'general-purpose', description: 'Check the error monitor',
        steps: [
          ['mcp__sentry__list_events', { project: 'storefront', query: 'transaction:/checkout' }, '1,204 events, p95 4.6s'],
          ['mcp__sentry__get_event', { id: 'e7f3' }, 'span db.query 4,180 ms (orders)'],
          ['Grep', { pattern: 'tracesSampleRate' }, 'src/monitor.js:9'],
        ],
        report: 'Monitoring agrees: p95 for /checkout is 4.6 s and one database span accounts for almost all of it.',
      },
      {
        type: 'general-purpose', description: 'Chart the latency timeline',
        steps: [
          ['TodoWrite', { todos: [{ content: 'Pull the latency export', status: 'in_progress' }, { content: 'Chart p50 and p95', status: 'pending' }] }, 'Todos updated'],
          ['Read', { file_path: 'metrics/checkout-latency.csv' }, 'ts,p50,p95\n11:00,180,260\n12:00,2100,4600'],
          ['Skill', { skill: 'dataviz' }, 'Skill loaded'],
          ['Write', { file_path: 'reports/checkout-latency.html', content: '<svg> ... </svg>' }, 'File created successfully'],
        ],
        report: 'Wrote reports/checkout-latency.html. Latency jumped at 12:00 PM, the minute 4.12.0 went out.',
      },
      {
        type: 'web-fetch', description: 'Check the payment provider status',
        steps: [
          ['WebSearch', { query: 'payment provider status page incidents today' }, '5 results'],
          ['WebFetch', { url: 'https://status.example-pay.com/' }, 'All systems operational'],
          ['WebFetch', { url: 'https://status.example-pay.com/history' }, 'No incidents in the last 7 days'],
        ],
        report: 'The payment provider reports no incidents today or this week, so the slowdown is ours.',
      },
      {
        type: 'general-purpose', description: 'Test the payments sandbox',
        fail: true, brief: true,
        steps: [
          ['Read', { file_path: 'config/payments.sandbox.json' }, '{ "baseUrl": "https://sandbox.example-pay.com" }'],
          ['WebFetch', { url: 'https://sandbox.example-pay.com/v1/health' }, 'Error: 401 Unauthorized', true],
          ['Bash', { command: 'curl -s -o /dev/null -w "%{http_code}" https://sandbox.example-pay.com/v1/health' }, '401', true],
        ],
        report: 'Could not reach the payments sandbox: every call returns 401. The sandbox key in config looks expired.',
      },
      {
        type: 'general-purpose', description: 'Add a slow-query alert',
        steps: [
          ['Edit', { file_path: 'ops/alerts.js', old_string: '];', new_string: "  { name: 'slow-query', over: '1s' },\n];" }, 'The file has been updated.'],
          ['Grep', { pattern: 'alert\\(' }, 'ops/alerts.js:4\nops/alerts.js:31'],
          ['Read', { file_path: 'ops/alerts.js' }, 'export const alerts = [ ... ]'],
          ['Bash', { command: 'npm run lint -- ops/alerts.js' }, 'No problems found'],
        ],
        report: 'Added a slow-query alert that fires when any query takes over 1 s.',
      },
      {
        type: 'Plan', description: 'Draft the customer update', brief: true,
        steps: [
          ['Read', { file_path: 'docs/incident-template.md' }, '# Incident update\n## What happened'],
          ['TodoWrite', { todos: [{ content: 'What happened', status: 'completed' }, { content: 'What we fixed', status: 'in_progress' }, { content: 'What is next', status: 'pending' }] }, 'Todos updated'],
          ['Write', { file_path: 'docs/incident-0412.md', content: '# Checkout slowdown, April 12 ...' }, 'File created successfully'],
        ],
        report: 'Drafted docs/incident-0412.md: what happened, what was fixed, and what is still open.',
      },
      {
        type: 'general-purpose', description: 'Run the end-to-end suite',
        background: true, wait: 30000, // hired up front, idle until the patch lands: long enough to take a break
        steps: [
          ['Read', { file_path: 'e2e/checkout.spec.js' }, 'test("guest checkout", async ({ page }) => { ... })'],
          ['Bash', { command: 'npm run build' }, 'built in 21.3s', false, 9000],
          ['Bash', { command: 'npx playwright test e2e/checkout.spec.js' }, '18 passed (1.4m)', false, 18000],
        ],
        report: 'End-to-end checkout suite: 18 of 18 passed against the patched build.',
      },
    ],
    final: "## Rush hour report\n\n| Item | Status |\n|---|---|\n| Slow checkout | **Fixed.** Missing index on `orders.customer_id`, now added |\n| Slow-query alert | Added, fires over 1 s |\n| End-to-end suite | 18 of 18 passed in the background run |\n| Payments sandbox | **Still open.** Every call returns 401, the sandbox key looks expired |\n\nThe incident note is in `docs/incident-0412.md` and the latency chart is in `reports/checkout-latency.html`.",
  },
  {
    id: 'shopping', profileId: 'shopping',
    match: /\b(shop(ping|per)?|buy|deals?|prices?|cheap(er|est)?|sneakers?|jackets?|gifts?)\b/i,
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
    id: 'site', profileId: 'auto',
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
          ['Bash', { command: 'git push -u origin faster-hero' }, 'To github.com:example/landing.git\n * [new branch]  faster-hero -> faster-hero', false],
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
    id: 'keyboards', profileId: 'auto',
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
        wait: 28000, // hired with the others but waits for their numbers: long enough to take a break
        steps: [
          ['TodoWrite', { todos: [{ content: 'Outline', status: 'in_progress' }, { content: 'Write', status: 'pending' }] }, 'Todos updated'],
          ['Write', { file_path: 'keyboards.md', content: '# Budget keyboard guide ...' }, 'File created successfully'],
          ['Read', { file_path: 'keyboards.md' }, '# Budget keyboard guide ...'],
          ['Edit', { file_path: 'keyboards.md', old_string: 'TBD', new_string: 'Keychron V1 Max' }, 'The file has been updated.'],
          ['SendUserFile', { file_path: 'keyboards.md', caption: 'The buying guide' }, 'File sent', false],
        ],
        report: 'Wrote keyboards.md: three picks, a comparison table, and a short "which one for you" section.',
      },
    ],
    final: "## Done: `keyboards.md` is written\n\n| Pick | Price | Why |\n|---|---|---|\n| Royal Kludge RK61 | $39 | Hot-swap and wireless at the lowest price |\n| **Keychron V1 Max** | $84 | Best overall: gasket mount, QMK/VIA, 75% layout |\n| Epomaker TH80 Pro | $89 | Runner-up, slightly louder |\n\nYour notes mention a 75% layout and quiet switches, so the **Keychron V1 Max with silent browns** is the one I'd buy.",
  },
];

// Rush hour staging. The incident brief is read first by the workers marked `brief` (at most three, a 4 s hold);
// everyone else starts in their own room. With "stress" in the prompt the whole crew reads it for 11 s instead, so
// the Archive (8 spots) overflows and the packed-room path stays exercised.
const BRIEF = ['Read', { file_path: 'docs/incident-brief.md' }, '# Checkout is slow\nStarted 12:00 PM. Customers report a 5 second hang on Pay.', false];
const STRESS = /\bstress\b/i;
const withBrief = (w, hold) => ({ ...w, steps: [[...BRIEF, hold], ...w.steps], sub: w.sub && { ...w.sub, after: (w.sub.after ?? 0) + 1 } });
// Returns the workers in hiring order plus the opening's pacing (stagger between hires, walk-in time).
function staged(sc, prompt) {
  if (sc.id !== 'rush') return { workers: sc.workers, stagger: sc.stagger, walkIn: sc.walkIn };
  if (STRESS.test(prompt || '')) return { workers: sc.workers.map((w) => ({ ...withBrief(w, 11000), walkIn: null })), stagger: 320, walkIn: null };
  // Polish round 2 (WS1): staged so that 6 s after the sixth hire (the tour's 01 shot) at least 7 of the 11 stand
  // at a station (measured 8 to 9 of 11 on seeds 1, 2, 3, 7, 9, 42). Each first tool comes with no thinking pause
  // (`quick`), so it lands while the worker is still clocking in and they walk from the ticket machine straight to
  // the station; every first tool is held RUSH_HOLD ms (plus a little per worker), so nobody is crossing the floor
  // between two rooms at that moment; and the hires after the sixth come RUSH_TAIL ms apart.
  const ws = sc.workers.map((w, i) => {
    const b = w.brief ? withBrief(w, 4000) : w, f = b.steps[0];
    return { ...b, quick: true, steps: f[4] ? b.steps : [[f[0], f[1], f[2], f[3], RUSH_HOLD + (i % 4) * 400], ...b.steps.slice(1)] };
  });
  // Polish round 4 (WS4): a rush hour that stays busy. Each worker gets a follow-up or two (RUSH_MORE) and a staggered
  // finish (RUSH_UNTIL, ms on the shift clock): their later holds stretch so the report lands near that time. On
  // seed 1 that keeps 10 or more of 12 on the floor at 10 s, 8 or more at 30 s and 5 or more at 40 s, and the
  // floor is empty at about 70 s. The background run waits a shorter test run (RUSH_BG_HOLDS) so the floor is empty by about 70 s; the Foreman then writes the final report.
  const more = ws.map((w, i) => (w.background
    ? { ...w, wait: RUSH_BG_WAIT, steps: w.steps.map((st, k) => (k ? [st[0], st[1], st[2], st[3], RUSH_BG_HOLDS[k - 1]] : st)) }
    : { ...w, baseSteps: w.steps.length, steps: [...w.steps, ...(RUSH_MORE[i] || [])], until: RUSH_UNTIL[i] }));
  // Polish round 5 (WS2): Crew Desks thinking beats (RUSH_DESK). A worker who reads the brief at the desk first does
  // not need the long opening hold on their first tool (it kept the opening stations busy).
  const desked = more.map((w, i) => {
    const d = RUSH_DESK[i];
    if (!d) return w;
    const steps = d.first && d.firstHold ? [[...w.steps[0].slice(0, 4), d.firstHold], ...w.steps.slice(1)] : w.steps;
    return { ...w, steps, desk: d };
  }).map((w, i) => ({ ...w, holds: RUSH_HOLDS[i], sub: w.sub && { ...w.sub, holds: RUSH_SUB_HOLDS } }));
  return { workers: desked.map((w, k) => (k > 5 ? { ...w, delay: (w.delay || 0) - (k - 5) * (sc.stagger - RUSH_TAIL) } : w)), stagger: sc.stagger, walkIn: sc.walkIn };
}
// Polish round 5 (WS2): Crew Desks is staffed. Some workers think at their own desk (sim.js sends a worker whose
// think outlasts THINK_DESK with nothing queued back to their desk, and the think carries on there):
//   first      [min, max] ms: after clocking in they sit down and read the brief before their first tool
//   firstHold  that first tool's hold (ms), shorter than RUSH_HOLD: they were not part of the opening's stations
//   at         [ms, ...] on the shift clock: at the first step boundary after each time, a pause of RUSH_BEAT ms
//              between the thinking line and the next tool (about 3 to 5 s of it at the desk). The holds after it
//              give the time back, down to BEAT_FLOOR ms each, so the report lands about where it did.
//   wait       (any entry) while their helper works, the worker thinks too (at the desk)
// Every length comes from its own seeded stream (`beats`), so every draw of `main` and `extra` is what it was before
// for a seed (ids, usage, which Bash fails). `cf-tools/p12-ws2/deskcurve.sh` prints the desk row over time.
const RUSH_BEAT = [11500, 12500], BEAT_FLOOR = 2400, RUSH_BG_AFTER = 300;
const RUSH_DESK = {
  0: { first: [12000, 13000], firstHold: 3000 },
  1: { first: [13000, 14000], firstHold: 3000 },
  2: {},
  7: { at: [9000] },
  3: { at: [18000] },
  9: { at: [20000] },
};
// Polish round 6: every room alive. The desk beats alone had pulled the crew out of Planning, Assembly and the
// Switchboard (2.9 of the 7 work rooms stood empty on average between 10 and 38 s, 2.0 before them), so each worker's
// holds are staged too (ms per step, hiring order, brief included; null keeps the drawn one): short stops where
// everybody goes anyway (Archive), long ones in the rooms that would stand empty, handed from one worker to the next.
// `cf-tools/r5b/rooms.mjs <worktree>` prints who is in which room every 2 s.
const RUSH_HOLDS = [
  [3000, 2600, 2600, 2600, 9000, 3000],
  [3000, 2600, 2600, 9000, 3000],
  [6500, 7000, 2600],
  [7000, 7000, 5000, 2600, 7000, 3200],
  [8000, 11000, 2600, 9000],
  [8000, 2600, 5000, 13000, 5000, 3200],
  [8000, 6000, 5000, 4500],
  [4000, 2600, 6000, 6000, 3000],
  [11000, 2600, 2600, 6500, 3200, 3200],
  [4000, 2600, 9000, 5000, 2600, 4000],
];
const RUSH_SUB_HOLDS = [9000, 6500, 4000];
const UNTIL_MAX = 9000;
const RUSH_HOLD = 6500, RUSH_TAIL = 300, RUSH_BG_WAIT = 30000, RUSH_BG_HOLDS = [5000, 8000];
// Follow-up steps, in hiring order (the background run, last, has none). Every outcome is fixed (no random Bash
// failures), so the extra steps never change who fails. Five of them ship something (a message, a comment, a push, a
// file handed over), one after the other: the Shipping Dock has one place.
const RUSH_MORE = [
  [['TodoWrite', { todos: [{ content: 'Compare with yesterday', status: 'in_progress' }] }, 'Todos updated', false], ['Read', { file_path: 'logs/checkout-0413.log' }, '00:02:11 INFO checkout ok 212 ms', false]],
  [['Grep', { pattern: 'loadOrders' }, 'src/routes/checkout.js:18\nsrc/db/orders.js:7', false]],
  [],
  [['mcp__github__get_issue', { number: 490 }, '#490 Pay button spins forever on mobile (6 reactions)', false], ['mcp__github__add_issue_comment', { number: 486, body: 'Cause found: a missing index. The fix is live, please try again.' }, 'Comment added to #486', false]],
  [['mcp__sentry__list_events', { project: 'storefront', query: 'transaction:/checkout age:-10m' }, '38 events, p95 0.3s', false]],
  [['Edit', { file_path: 'reports/checkout-latency.html', old_string: '</svg>', new_string: '<line class="fix"/></svg>' }, 'The file has been updated.', false], ['SendUserFile', { file_path: 'reports/checkout-latency.html', caption: 'Checkout latency, before and after the index' }, 'File sent', false]],
  [['mcp__slack__send_message', { channel: '#launch-day', text: 'The payment provider is healthy. The slowdown is on our side, fix on the way.' }, 'Message sent to #launch-day', false]],
  [['Read', { file_path: 'docs/payments-keys.md' }, 'Sandbox keys rotate every 90 days. Last rotated: January.', false]],
  [['Bash', { command: 'npm test -- ops/alerts' }, '6 passed', false], ['Bash', { command: 'git push -u origin slow-query-alert' }, 'To github.com:example/storefront.git\n * [new branch]  slow-query-alert -> slow-query-alert', false]],
  [['Read', { file_path: 'reports/checkout-latency.html' }, '<svg> ... </svg>', false], ['mcp__slack__send_message', { channel: '#status-updates', text: 'Checkout is fast again. Details in the incident note.' }, 'Message sent to #status-updates', false]],
];
const RUSH_UNTIL = [24000, 28000, 34000, 30000, 27000, 37000, 23000, 21000, 29000, 40000];

// Small seeded generator (mulberry32). Every random choice in a demo comes from one of these, so the same
// prompt and seed always build the same timeline: ids, timings and which Bash calls fail.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Accepts a number or a numeric string; anything else (or nothing) picks a fresh seed.
function cleanSeed(seed) {
  const n = seed === '' || seed == null ? NaN : Number(seed);
  return Number.isFinite(n) ? Math.floor(Math.abs(n)) >>> 0 : Math.floor(Math.random() * 4294967296) >>> 0;
}

// Build a timeline [{at, raw}] for a prompt. Also returns which scenario was picked (`scenario`) and the factory
// it belongs to (`profileId`), so the server labels the shift from the scenario and not from the prompt text,
// and the `seed` it used (pass the same one back in to get the identical shift again).
//
// Worker options beyond type/description/steps/report:
//   delay       ms added before the hire
//   wait        ms the worker idles at their desk after walking in, before the first step (about 20 s or more
//               of this and they wander off for a break, which the first step then cuts short)
//   fail        the hand-back comes back with is_error (the worker shows as failed)
//   background  hired with run_in_background; the foreman answers once without it, then again when it lands
//   sub         { after, ...worker }: a helper this worker hires itself after step index `after`
//   quick       no thinking pause before the first step (the rush hour opening)
// A step is [toolName, input, resultText, forceError, holdMs]. forceError true or false fixes the outcome
// (left out, Bash fails at random); holdMs replaces the usual 2.6 to 5.2 s the tool takes.
function buildTimeline(prompt, seed) {
  const sc = SCENARIOS.find((s) => s.match.test(prompt || '')) || SCENARIOS[SCENARIOS.length - 1];
  seed = cleanSeed(seed);
  const main = seeded(seed);
  // Polish round 4: the rush hour's follow-up steps (RUSH_MORE) draw from their own stream, so every draw before them
  // (ids, timings, usage, which Bash fails) is the same as it was without them for the same seed.
  const extra = seeded(seed ^ 0x5bd1e995);
  // Polish round 5: the Crew Desks beats (RUSH_DESK) draw from a stream of their own as well.
  const beats = seeded(seed ^ 0x27d4eb2f);
  const think = (ms, parent, key) => at(ms, { type: 'assistant', parent_tool_use_id: parent, message: { id: 'msg_desk' + key, content: [{ type: 'thinking', thinking: '' }] } });
  let rand = main;
  const token = (n) => { let out = ''; while (out.length < n) out += Math.floor(rand() * 36).toString(36); return out; };
  const rid = () => 'toolu_demo' + token(10);
  const tid = () => 'a' + token(12);
  const mid = () => 'msg_demo' + token(10);
  const session = 'demo-' + token(8);
  const out = [];
  let t = 300;
  const at = (ms, raw) => out.push({ at: ms, raw: { ...raw, session_id: session } });
  const jitter = (a, b) => a + rand() * (b - a);

  at(t, { type: 'system', subtype: 'init', session_id: session, model: 'demo-foreman', cwd: 'demo', permissionMode: 'demo', tools: new Array(42).fill(0), agents: ['general-purpose', 'Explore', 'Plan', 'web-fetch'], claude_code_version: 'demo' });
  // Polish round 4: the rush hour foreman plans a little faster and hires sooner (about 1.2 s), so 10 of 12 are on the
  // floor by 10 s.
  const brisk = sc.id === 'rush' && !STRESS.test(prompt || '');
  for (let k = 1; k <= 4; k++) { t += brisk ? 200 : 350; at(t, { type: 'system', subtype: 'thinking_tokens', estimated_tokens: k * 90 }); }
  t += brisk ? 300 : 600;
  at(t, { type: 'assistant', parent_tool_use_id: null, message: { id: mid(), model: 'demo-foreman', content: [{ type: 'text', text: sc.plan }], usage: { input_tokens: 2, cache_read_input_tokens: 14000, output_tokens: 120 } } });

  const t0 = t;
  const opening = staged(sc, prompt);
  const { workers } = opening;
  let totalTools = 0;
  // Emits one worker's whole life starting at `start`; returns when its report is handed back.
  // parentId is the hiring worker's Agent tool_use id for a sub-hire, or null when the foreman hires.
  // notBefore holds a background worker's last tool open until that time.
  const emitWorker = (w, start, parentId, notBefore = 0) => {
    const id = rid();
    const task = tid();
    let wt = start;
    at(wt, { type: 'assistant', parent_tool_use_id: parentId, message: { id: mid(), content: [{ type: 'tool_use', id, name: 'Agent', input: { description: w.description, subagent_type: w.type, prompt: `${w.description}. Report back with specifics.`, run_in_background: !!w.background } }] } });
    wt += 250;
    at(wt, { type: 'system', subtype: 'task_started', task_id: task, tool_use_id: id, description: w.description, subagent_type: w.type, is_backgrounded: !!w.background, spawn_depth: parentId ? 2 : 1, prompt: w.description });
    if (w.background) {
      at(wt + 120, { type: 'user', parent_tool_use_id: parentId, message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: `Async agent launched successfully. agentId: ${task}. The agent is working in the background. You will be notified when it completes.` }] }] } });
    }
    // Walk in from the door (a sub-hire is already inside). A scenario's `walkIn` [min, max] ms shortens it: work that
    // arrives while a worker is still clocking in sends them straight from the ticket machine to the station.
    wt += parentId ? jitter(1200, 1800) : jitter(...(w.walkIn || opening.walkIn || [2600, 3800]));
    wt += w.wait || 0;
    let tokens = 12000;
    let beatsTaken = 0, owe = 0;
    w.steps.forEach(([name, input, result, forceError, holdMs], s) => {
      rand = s < (w.baseSteps ?? w.steps.length) ? main : extra;
      const tu = rid();
      const beat = w.desk && (s === 0 ? w.desk.first : w.desk.at && w.desk.at[beatsTaken] != null && wt >= w.desk.at[beatsTaken] && RUSH_BEAT);
      if (beat) {
        if (s > 0) beatsTaken++;
        think(wt, id, task + s);
        const ms = beat[0] + beats() * (beat[1] - beat[0]);
        wt += ms;
        if (s > 0) owe += ms;
      }
      if ((s === 0 && !w.quick) || (s > 0 && rand() < 0.4)) {
        at(wt, { type: 'assistant', parent_tool_use_id: id, message: { id: mid(), content: [{ type: 'thinking', thinking: '' }] } });
        wt += jitter(900, 1800);
      }
      const usage = { input_tokens: 3, cache_read_input_tokens: Math.round(jitter(8000, 20000)), cache_creation_input_tokens: Math.round(jitter(500, 3000)), output_tokens: Math.round(jitter(80, 400)) };
      at(wt, { type: 'assistant', parent_tool_use_id: id, message: { id: mid(), model: 'demo-worker', content: [{ type: 'tool_use', id: tu, name, input }], usage } });
      // `until`: a later step stretches (up to UNTIL_MAX) so the report lands near that time; the first step's own
      // hold is never touched (it paces the opening).
      let hold = holdMs || jitter(2600, 5200);
      if (w.until && s > 0) hold = Math.max(hold, Math.min(UNTIL_MAX, (w.until - wt) / (w.steps.length - s) - 1000));
      if (w.holds && w.holds[s]) hold = w.holds[s];
      else if (owe > 0 && s > 0) { const cut = Math.max(0, Math.min(owe, hold - BEAT_FLOOR)); hold -= cut; owe -= cut; }
      wt += hold; // walk + work
      if (s === w.steps.length - 1) wt = Math.max(wt, notBefore);
      const isError = !!forceError || (name === 'Bash' && forceError === undefined && rand() < 0.12);
      at(wt, { type: 'user', parent_tool_use_id: id, message: { content: [{ type: 'tool_result', tool_use_id: tu, content: isError ? (forceError ? result : 'Error: command exited with code 1') : result, is_error: isError }] } });
      tokens += Math.round(jitter(1500, 4000));
      totalTools++;
      at(wt + 50, { type: 'system', subtype: 'task_progress', task_id: task, tool_use_id: id, description: w.steps[s + 1] ? 'Planning the next step' : 'Writing report', last_tool_name: name, usage: { total_tokens: tokens, tool_uses: s + 1, duration_ms: Math.round(wt - t0) } });
      wt += jitter(300, 900);
      rand = main;
      // The Agent call blocks its caller, so the parent carries on only after the helper reports back.
      if (w.sub && (w.sub.after ?? 0) === s) {
        if (w.desk) think(wt, id, task + 'wait'); // thinks while the helper works (back at the desk)
        wt = emitWorker(w.sub, wt, id) + jitter(500, 1100);
      }
    });
    const status = w.fail ? 'failed' : 'completed';
    at(wt, { type: 'assistant', parent_tool_use_id: id, message: { id: mid(), content: [{ type: 'text', text: w.report }] } });
    wt += 800;
    at(wt, { type: 'system', subtype: 'task_updated', task_id: task, patch: { status } });
    at(wt + 30, { type: 'system', subtype: 'task_notification', task_id: task, tool_use_id: id, status, summary: w.report, usage: { total_tokens: tokens, tool_uses: w.steps.length, duration_ms: Math.round(wt - t0) } });
    // A background worker already returned its launch note; its report reaches the foreman as the notification.
    if (!w.background) at(wt + 60, { type: 'user', parent_tool_use_id: parentId, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: !!w.fail, content: [{ type: 'text', text: '[Subagent hand-back] The report follows:\n  ' + w.report }] }] } });
    return wt + 60;
  };

  const usageTotal = { input_tokens: 40, cache_read_input_tokens: 180000, cache_creation_input_tokens: 42000, output_tokens: 6200 };
  // The foreman reads what came back, writes `text`, and the turn ends with a `result` line.
  const answer = (from, text, think = 3) => {
    let ft = from + 3200; // workers walk back to the office
    at(ft, { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.12 }, seven_day: { utilization: 0.08 } } } });
    for (let k = 1; k <= think; k++) { ft += 400; at(ft, { type: 'system', subtype: 'thinking_tokens', estimated_tokens: k * 120 }); }
    ft += 900;
    at(ft, { type: 'assistant', parent_tool_use_id: null, message: { id: mid(), content: [{ type: 'text', text }], usage: { input_tokens: 2, cache_read_input_tokens: 30000, output_tokens: 420 } } });
    ft += 400;
    at(ft, { type: 'result', subtype: 'success', is_error: false, result: text, total_cost_usd: 0, duration_ms: Math.round(ft), num_turns: 3 + totalTools, usage: usageTotal, permission_denials: [] });
    return ft;
  };

  const stagger = opening.stagger || 650;
  const startOf = (w) => t + (brisk ? 400 : 700) + workers.indexOf(w) * stagger + (w.delay || 0);
  const fg = workers.filter((w) => !w.background);
  const bg = workers.filter((w) => w.background);
  let end = t;
  for (const w of fg) end = Math.max(end, emitWorker(w, startOf(w), null));
  if (bg.length) {
    // Turn one ends while the background crew is still out; they land afterwards and the foreman answers again.
    const firstAnswer = answer(end, sc.interim || sc.final);
    end = firstAnswer;
    // Polish round 5: in the rush hour the background run lands sooner after the first answer (the crew's desk
    // beats moved the first answer later; this keeps the floor empty by about 70 s, and the final answer thinks longer).
    for (const w of bg) end = Math.max(end, emitWorker(w, startOf(w), null, firstAnswer + (brisk ? RUSH_BG_AFTER : 3500)));
  }
  // Rush hour: the floor is empty while the Foreman writes the long final report (more thinking).
  answer(end, sc.final, brisk ? 22 : 3);

  out.sort((a, b) => a.at - b.at);
  return { prompt: prompt || sc.prompt, timeline: out, scenario: sc.id, profileId: sc.profileId || 'auto', seed };
}

module.exports = { buildTimeline, SCENARIOS, RUSH_DESK, RUSH_MORE };
