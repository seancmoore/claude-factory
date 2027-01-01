# Lotlworks: notes

The long version, moved out of CLAUDE.md on 2026-12-26: at 170 KB it cost every session and every worker about 62,000 tokens before any work. Search it, never read it whole.

Visual front end for Claude Code multi-agent runs. You type an order in the "Main terminal"; the server runs
`claude -p --input-format stream-json --output-format stream-json --verbose` with a Foreman system prompt that tells the
main agent to delegate to subagents in parallel. Every subagent is an axolotl worker that walks to a station on a 3D
factory floor for each tool call. v1 2026-12-05 (2D canvas), v2 same day (3D, saved crew, live follow-ups, concurrent
shifts, per-worker cost, auto-resume). Zero npm dependencies, no build step. Open source (MIT); see README.md.
Rounds 1 to 3 (2026-12-08/09): dusk-and-gold 3D pass, rush hour demo, sound, Foreman panel, breaks, hand-off arcs,
seeded demos, catch-up stepping, and the planned-walk floor where nobody phases through anybody.
Round 4 (2026-12-09): three buildings on one block. Up to three shifts each get their own floor (one `FloorSim` per
building in each scene); the focused building is drawn in full, the other two are closed shells.
Visual rounds 1 to 3 (2026-12-14/15): lantern-lit dusk interiors and city, the collectible axolotl crew and its
animation system, then (round 3) real furniture: `interior.glb` for the warm rooms, `stations.glb` for the machine
rooms, real-size floor textures and signage.
Visual round 4 (2026-12-15): exteriors. Toy-brick factory shells with their own identities (`shell.js`), a
street-level city with sidewalks, lanterns and a procedural far city (`city.js`), and a block view framed like a
tilt-shift photo of a model town at blue hour: real sky and horizon (`skyline.js`), tilt-shift (`post.js`), a sunny
day theme with block-wide shadows.
Visual round 10 (2026-12-15): see "Round 10" at the end of this file (WS1 floor arrival, sharpen and idle life; WS2
far-bank town and roof dioramas; WS3 logo, empty states, README media).
Polish round 1 (2026-12-15): see "Polish round 1" at the end of this file (never blank on load, portraits always
painted, placeholder sweep, readable crew on the floor). Polish rounds 2 and 3 (2026-12-15 to 12-18): see their
sections at the end (round 3: the gold diet, a live Main terminal, the dusk title veil, a closer floor fit).

Art direction: `docs/ART_BIBLE.md` is binding for every visual change (palette, light, shape, characters, assets,
performance); every third-party file is listed in `docs/ASSETS.md` (source, author, licence, what changed).
Code pass 1 (2026-12-14), behavior worth knowing:
- Server: every user line goes through `writeTurn` (counts `run.pendingTurns`); a shift turns `waiting` only when no
  queued line is left (`FACTORY_SETTLE_MS`, default 20 s, settles a folded turn). `cancelSchedule(jobId)` drops a
  pending auto-resume when a shift is stopped (not on server shutdown), deleted, or continued by hand. JSON files are
  written tmp+rename; an unreadable one is kept as `.bak`. `GET /api/jobs/:id/events?after=<seq>` returns only newer
  events and waits for an ended shift's file to flush. A `.cmd` shim path is quoted (spaces in the profile path).
- Crew: `loadCrew` strips a BOM, skips bad entries, and keeps a bad file as `crew.json.bad-<ts>`. A factory-save can
  never set Full access or a folder (capped at the shift's mode); only the owner does that in the Hiring hall.
- Normalizer: a worker is backgrounded only via `run_in_background`, `task_started.is_backgrounded`, or an
  "Async agent launched" ack. Auto (no profile) shifts get every saved worker as an agent.
- Sim: `update()` keeps a `debt` of every frame's shortfall (slow frames no longer lose floor time); hidden workers
  only appear through a planned walk-in; a tool without a result waits up to `TOOL_CAP` (600 s). Known gap: the 6 s
  tool-start bound can slip to about 7 s at real 30/60 fps steps (two `todo` tests in sim.test.js); each building is
  still simulated once per scene (2D and 3D), which needs a shared sim set in app.js.
- Sound: cues before the first user gesture are dropped (not queued); the AudioContext suspends after `IDLE_SUSPEND`.
- Tests: a sim/three/sound module that fails to load now fails its tests instead of skipping them.
Code pass 2 (2026-12-14), behavior worth knowing:
- Server: crew.json saves are async/non-throwing (`writeJSONAtomic`), flushed after a turn's state change and on
  shutdown. Auto-resume waits at least max(resetAt + 90 s, now + `FACTORY_RESUME_MIN_MS` (5 min) x 2^attempt);
  `meta.resumeAttempt` carries over into resumed shifts, resets after a non-limit turn or a manual message, and gives
  up after 6 tries with a visible log line. A resume that cannot start retries in 10 min, up to 3 times
  (`schedule.failed` broadcast). The transcript endpoint caches a live shift's parsed raw lines and reads only new
  bytes. `limits.js` reads a year in reset dates ("resets Jan 2, 2027, 2pm (TZ)").
- Normalizer: task_started registers a worker only for `task_type` local_agent/remote_agent (or no task_type and an
  unknown tool_use_id); shells and MCP tasks are ignored. If task_started beat the Agent tool_use, the tool_use emits
  `worker.update` (clients ignore it today). Usage is counted as the growth of the highest usage per message id. A
  tool_result error is never a background launch ack.
- Crew: a factory-save cannot touch a factory above the shift's mode (except to lower its mode), hires on such a
  factory, or (below Full) hires with tools 'all'. Open gap: it can still create a new hire with tools 'all'.
- Sim: a tool closed early with no result goes into `w.openTools`; its later result shows where the worker stands
  ('!' + smoke for errors). A deskless worker's queue in `settle()` keeps only the walk-in and an unresolved last tool.
  `opts.catchupSlices` (opt-in, unused by the scenes yet) spreads tab-return catch-up over frames.
- App: a `sending` flag stops double submits; a shift from elsewhere never takes over a composer with text in it;
  `assignAvoiding()` keeps the owner's picked building free for other shifts until it is the last one (a shift
  the server put there does take it: the order being written moves to a free building and a caption says so); the Hiring hall
  waits for focus to leave a field before re-rendering on a crew broadcast; single-key shortcuts ignore Ctrl/Alt/Meta
  and the open hall.
- Render: no particles spawn while the blueprint is shown; the unused skyline theme's GPU texture is disposed; fewer
  per-frame allocations. Sound: a gesture that wakes audio re-arms the idle suspend.
- CI: Linux and Windows on Node 18/22/24 feed one job, `test`, the only check GitHub requires; macOS runs in its own
  file and does not count.
- Merging: `node scripts/review-tier.mjs N` says how many reviews (0, 1 or 2), `scripts/wait-ci.mjs N` waits for CI,
  `scripts/merge-pr.mjs N` checks everything and merges. Limits and paths: `.github/flow.json`. GitHub's rules as
  files: `.github/rulesets/`, compared by `scripts/github-rules.mjs --check`.
Code pass 3 (2026-12-15), behavior worth knowing:
- Server: `readBody` joins raw chunks before UTF-8 decoding; the cap is `BODY_MAX` = 2,000,000 bytes (one 413).
  The parsed raw.jsonl lines of the last 3 shifts asked for are kept 60 s (`rawLines()` in history.js, checked by size + mtime).
  Clock out during a usage-limit pause keeps the scheduled resume on purpose; Stop cancels it.
- Normalizer: worker records keep their `parent`. A turn's `result` does not close foreground helpers under a still
  running background worker; that worker's task_notification closes any it left open. A launch ack after a fast
  background worker already finished is dropped. `compactInput` clips nested values too, in tiers, to about 6 KB of
  JSON per event (full input stays in raw.jsonl). `summarize` tolerates a null input.
- A worker saved in a shift works in that shift (`newHires`, `goOn()`, `reopen()`, `reopened()` in index.js): Claude Code reads `--agents`
  only at its start, so the session goes on in a new process (`--resume`, fresh `agents.json`) before the next message, or by
  itself if the block had `"hireNow": true` (at most 3 times without a word from the owner). Only when no helper or command is
  open; a message sent meanwhile goes to the old process as before. Tried with the real 2.1.354 against a local stand-in for the
  API: same session id, the cost goes on counting, system prompt and tools are the same text (so the cache holds), the new worker
  comes as one added line, and a process told to end still answers a helper's report that had just come in.
  After a clean switch the saved count goes into the ledger at once (`keepCount()`), for a shift that is stopped later. An old process
  that does not go is killed (never one that has ended by itself), and then its saved cost is mostly too low (not where it still saves
  on SIGTERM). So after every switch, and when a shift continues a session we have a count of, the new process is asked what it starts
  from (`get_session_cost`, answered before the first message, free; `askCount()`, `startCount()`). After a switch what is missing is
  added to every later `costUsd`. 2.1.354 on Windows, against a local stand-in for the API: the count is saved after a normal end and
  after Ctrl+Break, not after a forced kill. SIGTERM itself was not tried; it most likely saves, and both are counted right. A round that hangs during the switch gets no new process. A message held for a
  process that never spoke is named in the log as not delivered (`run.unsent`).
- Crew: a factory-save can only grant or change hires up to the shift's tool level (Read only: research, Read +
  edit: edit, Full: all); this closes the pass 2 gap. Left over: a Read only shift can still rewrite a read/research
  hire's style/when. Crew caps above 32 load as 32 in the UI (server still accepts up to 64).
- Sim: a full station no longer stalls a worker: once the tool has its result or newer work is queued, after
  `TOOL_WAIT` (3 s) it closes where they stand (`closeTool()`). A worker more than `BACKLOG_LAG` (10 s) behind
  collapses its queue to the latest tool (`collapseBacklog`). Open: tab-return catch-up still runs every sim in one
  frame (scenes do not pass `catchupSlices` yet).
- App: demo buttons have their own double-submit guard; an ended shift's cost shows `≈` when usage came after the last
  result (`costTail`); ended Time is wall clock; replay dt is clamped to 250 ms; a replay seek keeps the selected
  worker; tool timeline rows cache their HTML. md.js links allow one level of parentheses in the URL.
- Render: `renderPortrait` waits for layout (never the 300x150 canvas default; `portraitSize()`); particles upload
  only live slots via update ranges; the foreman tag and bubble hide when behind the camera.
- Tests: server tests use `freePort()`, register cleanup before startup, and point `CLAUDE_BIN` at a stub that fails
  loudly (`findClaude()` falls back to the real Claude when `CLAUDE_BIN` is empty or missing, so never use that). CI runs `npm test -- --test-timeout=120000`.

Features 1 (2026-12-14): four add-on modules, each a separate `<script type="module">` in index.html that never
imports from app.js (they read `window.factory` and click existing controls):
- Transcripts + export: `server/transcript.js` (`buildTranscript(rawLines, { worker })`, `listWorkers`; worker =
  Agent tool_use id or `foreman`; results cut at 20k chars) behind `GET /api/jobs/:id/transcript?worker=`;
  `server/export.js` (`buildMarkdown(meta, events)`) behind `GET /api/jobs/:id/export?format=md|json` (attachment).
  `public/transcript.js` is the sheet (filters, search, polls while live), opened by `[data-tx]` in app.js panels.
- Does a shift wait for the owner or go on by itself? Only `shiftWait()` (attention-rules.js) says it, from the plans that `withPlans()` puts on `S.jobs`; never read
  `pausedUntil` for that (it outlives a plan that was given up). Used by the Shift log and the Harbor details.
- Inbox: `public/attention-rules.js` (pure: `classify(ev, job)`, dedupe by `job:seq`, 12-hour clock) +
  `public/attention.js` (listens to the page's one stream, `#btnInbox` bell + `#inbox` popover, opt-in desktop notifications).
  A demo's `job.result` counts as "Answer ready" (demos never send `job.status waiting`).
  `cut: true` on `job.result` and `job.status` (server): `job.paused` says what happened, so neither makes an item.
- Palette: `public/palette-match.js` (pure fuzzy `score`/`rank`) + `public/palette.js` (Ctrl+K palette, `?` sheet;
  commands come from visible controls; tag a control `data-palette="Label"` to list it; recent in
  `factory.palette.recent`). `window.factoryPalette` for scripts.
- Insights: `public/insights-data.js` (pure `summarize(jobs, crew, { range, includeDemos, now })`) +
  `public/insights.js` (`#btnInsights`, key I, SVG bar chart; blocks app shortcuts while open).
- Overlay key handling: each sheet listens on `window` in the capture phase, so its Esc closes only itself and app.js
  single-key shortcuts do not fire underneath. Tests: `test/{transcript,attention,palette,insights}.test.js`.
- Files changed: `public/changes-data.js` (pure: `collectChanges(transcripts)` turns Edit/MultiEdit/Write/NotebookEdit
  calls into ops paired with their results (ok true/false/null), grouped per normalized path, `conflict` when 2+
  workers have non-failed ops on a file; `lineDiff()` LCS line diff with a 250k-cell fallback; `countEventPaths()`
  for the badge) + `public/changes.js` (`#btnChanges` in the Main terminal head with a count badge read from the
  track's events, key C, `#changesSheet`; fetches the foreman then worker transcripts 4 at a time, caches ended
  shifts, refetches a live one on open/Refresh and on new edits no faster than every 5 s; no own EventSource).
  Tests: `test/changes.test.js`.
- Problems: `public/problems-data.js` (pure: `collectProblems(events, meta)` -> `{ items, counts }` from tool errors
  joined to their tool by `toolId`, failed workers (handback + done folded into one row), turn errors, the usage
  limit, permission denials (one row per tool with a count), stderr ('Heads up' lines are warnings) and failed or
  interrupted ends; identical rows merge by kind + tool + first 80 chars of detail; sorted by severity then time;
  `hintFor(item, meta)` is the fix table, e.g. Read only blocking Bash) + `public/problems.js` (`#btnProblems` pill in
  the Crew panel head, hidden as `.pr-none` but still listed by the palette; recount at most once a second from the
  viewed track's events or the replay up to its playhead; key X opens `#problems` with Show worker / Transcript /
  Copy all; no own EventSource). Tests: `test/problems.test.js`.
- Replay chapters: `public/replay-marks-data.js` (pure: `buildMarks(events, { names })` -> `[{ t, kind, label,
  workerId }]` for shift start, user orders (`job.message` without `auto`), hires, failed workers, hand-backs (a
  background worker's completed `worker.done` counts as its report), answers / turn errors / usage limit, stderr and the
  end; `inferNames()` names workers the way app.js does; `clusterMarks(marks, dur, widthPx, minGapPx)` chains marks
  closer than the gap into one tick, "Hired 11 workers"; `nextMark(marks, head, dir)` with +250 ms / -750 ms slack;
  `toScrub(t, dur)` rounds up so a seek always applies the event) + `public/replay-marks.js` (`#rpMarks` pill ticks
  over `#rpScrub`, colored by kind, the answer tick is the gold one; hover tooltip, click seeks by setting
  `#rpScrub` and firing input + change, keeping play/pause; `#rpChapters` ghost button with a keyboard-navigable
  `#rpChaptersPop` list; keys `]` / `[` next / previous tick, Home / End, capture phase, only while the replay bar shows
  and nothing covers it; a merged tick seeks to its last mark; MutationObservers on `#replay` class and `#rpDur`, a
  ResizeObserver on the slider, no rAF loop; everything is removed when the replay closes). Tests:
  `test/replay-marks.test.js`.
- Shift limits: `server/guard.js` (pure: `normalizeGuard(g)` -> `{ maxCostUsd 0..1000, maxTokens 0..50e6, maxMinutes
  0..1440 }`, 0 = off, junk -> 0; `estimateCost(usage)` with app.js RATES (cache write 1.25x, read 0.1x input);
  `createTally()` / `addEvent()` sum tokens + estimated cost from worker/foreman.usage, a `job.result` with costUsd > 0
  (cumulative per session) becomes reportedCost and resets the since-result estimate; `check(guard, tally, elapsedMs)`
  -> null or `{ level: warn|stop, limit, value, cap }`, warn once per limit at 80%, stop at 100%, never again after a
  stop; `updateGuard` re-arms warnings of raised caps; warn/stop copy). Setting `config.guard` (data/config.json, all 0
  by default) via GET /api/state `settings.guard` and PUT /api/settings `{ guard }`. `newMeta` snapshots `meta.guard`
  for real shifts (request's guard or the saved one) and for demos only when the request sends `guard` (so the tour and
  tests are unchanged); `meta.stopReason = 'guard'` after a limit stop; scheduled auto-resumes carry the shift's guard.
  index.js wiring: `guardTick` after usage/result events in `emit`, a 5 s interval per live run (cleared in `endRun`)
  for minutes, which count always for demos and only while `turnActive` for real shifts. Warn emits `job.guard` +
  a `job.stderr` "Heads up" line; stop emits both, sets `run.guardStopped` (handleRaw drops further output) and calls
  `stopRun` on a microtask. `PUT /api/jobs/:id/guard` changes a live shift's caps (404 if not live; emits
  `job.guardSet`; a lowered cap can trip at once). `public/guard.js`: `#btnLimits` ghost button after `#btnDemo`
  (summary label, popover `#gdPop` with three number inputs, Save -> PUT /api/settings), `#guardMeter` above
  `#prompt` while the viewed live shift has caps (closest-to-cap bar, amber at warn, "Raise 50%" after a warn), and
  after a limit stop "Stopped by its limit" + "Continue with a higher limit" (raises the saved caps 50%,
  then opens the reply box). It also adds the limit lines to `#log` (app.js only shows error-looking stderr).
  Reads the viewed track's events, polls once a second, no own EventSource. Tests: `test/guard.test.js` (pure +
  spawned-server demos with `guard`).

## Run
- `npm start` (bin/lotlworks.js) starts the server and opens the browser. `npm test` runs node:test suites.
- Windows: `scripts/launch-windows.ps1` (desktop shortcut "Lotlworks") starts it hidden + Chrome `--app`.
- Server: http://127.0.0.1:8795 only. Env: FACTORY_PORT, FACTORY_WORKSPACE, FACTORY_DATA, CLAUDE_BIN.
- Mutating requests need header `x-factory: 1` and a same-origin Origin; Host must be 127.0.0.1/localhost.

## Files
- `server/index.js`: HTTP + SSE, shift runner (stdin stays open; `POST /api/jobs/:id/message` writes a stream-json user
  line), end (close stdin) vs stop (kill tree), idle auto-close, auto-resume schedule (`data/schedule.json`), crew API.
- `server/normalize.js`: raw stream-json -> factory events. Worker id = Agent tool_use id. Emits worker.usage per message
  id. On `result` only foreground workers are closed (background ones finish in later turns).
- `server/crew.js`: saved workers ("hires") + factory profiles; `agentsFor()` builds the `--agents` JSON file;
  `foremanPrompt()` builds the appended system prompt (written to `data/runs/<id>/foreman.md`).
- `server/limits.js`: parses "resets 2:30am (America/New_York)" for auto-resume.
- `server/demo.js`: scripted shifts as raw stream-json (shopping one uses the saved shopping crew ids). The prompt
  picks the scenario; "rush hour" is the 12-worker stress floor (sub-hire, failed worker, background worker, two answers).
  `body.seed` (or `?seed=` in the page URL) makes a demo repeatable.
- `public/block.js`: which shift is in which building. Pure, DOM-free (`BUILDINGS` = 3, `createBlock()`; slots are
  `null` or `{ job, busy, at }`, plus a `queue`). `assign(block, job)` -> `{ building, evicted }`: first free building,
  else the one that finished longest ago (its job is `evicted`), else -1 and the job joins the queue (first come first
  served, nobody jumps it); a job that already has a building keeps it. `finish()` keeps the building but marks it
  reusable, `release()` frees it (a closed replay); both return the moves `[{ job, building, evicted }]` of queued
  shifts that got in. `startOrder(ids, jobs)` is the seating order after a refresh (by `createdAt`, ties by id).
  Helpers: `buildingOf`, `jobIn`, `isBusy`, `waiting`.
- `public/sim.js`: shared simulation (rooms, standing spots, worker action queue with lag-aware hurry, morph palettes).
  One floor only: it knows nothing about buildings and each scene runs one instance per building (unchanged in round 4).
  `update(dt)` catches up lost wall-clock time by calling `step()` quietly. `handoffs` lists report/sub-hire arcs.
  - No phasing, by construction: `FOOT` is one character's floor footprint (renderers draw to fit it), `CLEAR` (40) the
    closest two centres may come. Standing spots (`SLOTS`, `OVERFLOW`, `POOLS`, `BREAK_SPOTS`, `deskSpot()`; all listed by
    `standSpots()`, footprint via `footprint()`) clear furniture, walls and each other, and each is reachable from its
    door with every other spot occupied. `PROPS` is the furniture footprint table for both views: update it when a
    renderer moves furniture (the tests check spots and routes against it).
  - Walks are planned whole before they start (`plan()`): route = `roomLeg()` (A* around props and standers) +
    `aisleRoute()` (keep-right lanes), start time = earliest that keeps `CLEAR` from everyone's committed timeline.
    A committed walk is never stopped or re-routed. Waiting happens standing on a spot. No free spot at a station or
    the inbox: wait at the desk; no place in Crew Desks (`DESK_PLACES`): wait outside, hidden. `sim.squeezes` counts
    walks forced after `STUCK_MAX` seconds without a clear start; tests require 0.
  - Spots are held via `w.held` (`hold()`/`release()`): the old spot is given up only when the walk away is committed.
  - Crew Desks has one row of 6 desks (`DESKS`) along the south wall, workers facing the camera, plus 8 places along the
    north wall (`DESK_SPARE`, polish round 2): two facing rows cannot fit a walkway with `CLEAR` on both sides in a
    180 px room. `w.desk` is always a valid index; `w.hasDesk` says if it is real.
- Stylesheets (visual round 5): `public/style.css` owns the design tokens (`:root` / `[data-theme]`), fonts,
  the shell chrome (top bar, layout, composer, floor tools, building chips, replay bar, legend, empty state) and
  the shared motion (round 7: `--spring`, the sliding `.seg-pill`, chip ripples, sheet spring and exit, the
  shift-complete `.toast`, the CSS `.pulse` wash); `public/panels.css` (WS2) restyles the panel contents (terminal entries, crew, detail, Shift
  log, Hiring hall); `public/overlay.css` (WS3) the 3D overlay and floor HUD (labels, tags, bubbles, ticker,
  tooltip, live tabs). They load in that order, so the later files override style.css; all three consume the tokens.
  `#log` is a scrolling flex column: its children are `flex-shrink: 0` (cards with `overflow: hidden` squash
  otherwise). Terminal hires in a row collapse into one `.hire-group` card; the panel header hero uses
  `paintPortrait(..., { bare: true })` (figure only, no disc or pip). In-scene chips (labels, tags, bubbles) are
  placed by one per-frame pass, `layoutOverlay()` in scene3d.js, in priority order so nothing overlaps.
  In Blueprint mode (visual round 6) the floor panel is a drafting table: `.floor::before` (lamp pool, vignette,
  grain; tokens `--table-night` / `--table-day`), `#canvas2d` sits in the `.sheet2d` wrapper (the taped sheet;
  scene2d.js sizes the canvas to it), `.table-props` holds the inline SVG set square and pencil (never gold),
  and 3D to Blueprint cross-fades over `--dur-view`.
- Icons: `public/assets/icons/icons.svg` is one sprite of Phosphor Icons (MIT, regular weight; LICENSE.txt beside
  it), one `<symbol id="i-<name>">` per icon, viewBox 0 0 256, fill currentColor. Use it as
  `<svg class="ic"><use href="assets/icons/icons.svg#i-trash"/></svg>` (`.ic` is 1em square and follows the text
  colour). Names include sound-on, sound-off, moon, sun, rotate-left, rotate-right, plus, minus, fit, question,
  close, play, pause, trash, sparkle, factory, users, gear, clock, search, check, x-circle, warning, arrow-right,
  copy, folder, chevron-down, replay, eye, pencil, user-plus, coins, lightning, file, terminal, globe, list, stop,
  cube, blueprint, buildings, info, star, crown and more (see the file). Rule: chrome uses sprite icons only, never
  emoji or unicode glyphs. The sprite is generated by a script in the local cf-tools folder
  (`scripts/icons/build-sprite.mjs`): edit its name map and rerun to add icons. `assets/icons/css/` holds single
  copies (chevron-down, folder, check, search) for CSS `mask-image`, which cannot point into a sprite.
  `index.html` carries a tiny inline script that watches `#btnTheme`, `#btnSound` and `#rpPlay`: app.js still writes
  glyphs into them (`textContent`), and the script swaps each glyph for its sprite icon (and sets `data-icon`). If
  app.js starts writing sprite markup itself, the script becomes a no-op and can go.
- Fonts: `public/assets/fonts/` holds Inter (variable, latin) for all UI text and Fraunces (latin subset) for the
  wordmark only; both OFL (`OFL.txt`, `OFL-Fraunces.txt`).
- `public/sound.js`: WebAudio synth (no audio files), off by default (header button, Settings switch and volume); all
  tuning lives in its MIX, HUM and CUES tables. Round 7: `hire` is a spawn pop, `report` a parcel whoosh with a
  landing tick, `done` the shift-complete chime (a major 6th arpeggio over a low C), played with the toast once the
  shift is done and its floor empty; a finished turn plays `whoosh` and `chord`.
- `test/server.test.js` (normalizer, demos, limits, crew), `test/sim.test.js` (loads `public/sim.js` in node; footprint
  checks for every spot, routes with rooms full, whole seeded demos checking nobody comes within `CLEAR` and every tool
  starts within 6 s), `test/sound.test.js` (fake AudioContext) and `test/block.test.js` (every `block.js` rule: first
  free, oldest finished reused, the line, replays, seating after a refresh). `test/three.test.js` runs three
  `FloorSim`s at once (three rush hours, mixed demos, one building starved or the whole tab hidden): the same `CLEAR`,
  0 squeezes and 6 s guarantees per building, each building's trajectory identical to its run alone (per-building
  seeded `Math.random`; random draws only drive looks such as particles, blinks and `stickies`), `reset()` and spot
  claims never crossing between instances, and four shifts on three buildings through `block.js`.
- A shift the owner stopped shows as `done` on its building (chip and beacon); only errors and interruptions are `failed`.
- Scene contract (both scenes; neither extends `FloorSim` any more): `scene.sims` is one `FloorSim` per building and
  all of them are updated every frame, focused or not. `focus`, `setFocus(i, { snap })` (draw building i in full and
  go there; leaves the block view), `blockView`, `showBlock({ snap })`, `setBuildingInfo(i, { status, title })`
  (status: free/running/waiting/done/failed), `opts.onBuilding(i)` (a building was clicked or zoomed into),
  `opts.onBlock()` (the scene went to the block view by itself). Still true inside every building: nobody comes within
  `CLEAR`, `squeezes` is 0, and heads never track the camera.
- Assets: `public/assets/<area>/` (`env/` HDRI-derived environment maps, `tex/` webp textures, `models/` GLB,
  `fonts/` Inter woff2 + OFL, `fx/` the particle sprite atlas, `icons/` Phosphor sprite). Three.js addons are vendored unchanged at r187 in `public/vendor/addons/<folder>/` with
  their bare `'three'` import rewritten to a relative path to `public/vendor/three.module.js` (no import map, no build
  step; see its README). Post-processing (`public/post.js`: AO, bloom, grade, block-view tilt-shift) runs on the High
  and Balanced tiers; Low renders without post and must look the same palette-wise. Add every new file to `docs/ASSETS.md` and to the merged
  `public/assets/CREDITS.md` (one section per area; builders must not leave per-workstream `CREDITS-*.md` behind).
  Loaders: `city.js` lazy-imports `GLTFLoader` + `BufferGeometryUtils` and loads `assets/models/city.glb` once (Kenney
  CC0, baked to vertex colours, smooth normals at load); `interior.js` and `stations.js` lazy-import `GLTFLoader` the
  same way for `interior.glb` / `stations.glb`; `textures.js` loads `assets/tex/<name>_{c,n,r}.webp` (`assetMaps`)
  and lays room floors at real size (`floorMaps(kind, wMeters, hMeters)`: wood, herringbone, terrazzo, tile, concrete;
  `woodFine` is furniture grain);
  `scene3d.js` `ENV_FILES` holds the night/day environment jpgs (fill light only, never a visible sky); the visible
  sky is `skyline.js`'s painted backdrop (its day sky is `assets/env/sky_day_kloofendal_48d.jpg`). Asset prep
  scripts live outside the repo in a local `cf-tools` folder. Keep shipped assets small (round 1 total about 1 MB).
  After visual round 3 (interior.glb, stations.glb, decor): rush hour 01 shot reads about 306 draws, 580k triangles
  (the readout counts the AO normal pass too), 28 to 34 fps headless.
  Visual round 9 (WS3) GLB diet: stations.glb 1.68 MB / 84k triangles -> 317 KB / 34.7k (rebuilt with fewer segments,
  then simplified), interior.glb 1.04 MB / 45k -> 484 KB / 25.9k (36.7k placed): weld, attribute-aware simplify (normal
  and COLOR_0 weights, AO kept), parts under 5 cm locked, meshopt compression, no dedup (it would merge material
  roles). Node transforms are untouched, so every footprint and position is the same. Both GLBs need the meshopt
  decoder: `interior.js` and `stations.js` call `loader.setMeshoptDecoder` with the vendored
  `vendor/addons/libs/meshopt_decoder.module.js` (unchanged from three.js r187); any new loader for these files must
  do the same or the load fails. Integrated round 9 tour: floor 01 shot about 236 draws / 259k triangles, block 74 /
  192k, 0 console errors. The prep scripts live in the
  local cf-tools folder. `textures.js` `setTextureDetail('high' | 'balanced' | 'low')` (Balanced drops normal maps,
  Low roughness maps too) applies to maps made after the call; scene3d.js calls it with the starting tier before
  the floor is built.
  Known perf gap after visual round 1: rush hour on the 3D floor reads about 9 to 16 fps headless at ~490k triangles
  and ~373 draws (block view 62 draws, 15 to 29 fps); the post stack costs the most, re-measure on a quiet machine.
- `public/axo3d.js`: the crew model, a vinyl-collectible axolotl built entirely in code (no asset files; `axoReady` is an
  already-resolved promise kept for callers that wait on a model). Forms are implicit surfaces (`headF`, `bodyF`)
  sculpted by `sculpt()` (a sphere grid ray-bisected onto the surface, gradient normals, so no seams and no stacked
  spheres): a wide flat-topped head (1.38:1), a soft pear body. Body, arms, four legs, tail and fins are ONE
  `SkinnedMesh` with rigid/blended weights (bones live inside the joint Groups below), the gills a second one on the
  same skeleton; head skin, eyes, face ink, outfit and hat are plain meshes. Skin: a 512 px canvas clay gradient
  with a light belly patch at the front (u 0.25), fine speckles on spotted morphs only (wild, copper, melanoid), baked
  occlusion in vertex colours, `addRim` fresnel + warm subsurface lift; copper and wild are lifted toward clean
  pastels in `morphColors()` (MORPHS in sim.js is untouched). Eyes: glossy bead, dark-brown iris ring, two
  catch-lights; the face ink (smile, closed-eye arcs, brows, nostrils, blush) is a separate matte mesh, so lines never
  show clearcoat streaks. Crew wear soft overalls in the role colour (bib, straps, hem, stitched pocket, two buttons);
  the Foreman (`{ headset: true }` or `{ boss: true }`) gets a 1.3x volume body, waistcoat with satin lapels, shirt,
  flat tie bent onto the body, gold buttons, a clipboard in his left hand and a crown with five soft points, pearl
  tips, gem studs and a velvet cap (gold only on him). Hats: shared merged meshes, matte, each with a contrasting band
  or brim edge, scaled 0.9 and tilted back 12 degrees; visor, flower crown and bucket hat wrap the head and are built
  to fit it in head space. Visual round 9 (WS3): `buildAxo(..., { detail: 'floor' | 'high' })`, default 'floor':
  segment counts x 0.62 (`LOD_K`; torus radial segments, outfit columns and the four gill pairs kept, so nothing pokes
  through), about 5.4k triangles a worker and 7.7k for the Foreman (12 crew + Foreman about 66k in rush hour);
  portrait.js, lab.html and animlab.html ask for 'high' (unchanged; `?detail=floor` on the lab pages shows the floor
  mesh). Full detail cost: 8.5k to 10.5k triangles and 7 to 9 draws a worker, Foreman 15.3k and 11 draws (budget
  about 10.3k and 12, +15 % max per round, Foreman 1.5x). Footprint at scale 1: half 27.6, front up to 22.4, back
  24.1 px (FOOT allows 30/30/26); head top 0.552 m, 0.616 m with gills (`measureAxo`).
  Joint contract (scene3d.js, axoanim.js and portrait.js animate against it; also the header of axo3d.js):

  ```
  root            Group: floor position and facing; origin on the floor between the feet
  bob             Group under root: bounce and lean (position.y, rotation.x/z)
  body            Group under bob, origin at the feet: squash and stretch through scale; holds the outfit, and
                  head, arms and tail hang under it
  head            Group under body (rest y 0.40, Foreman 0.412): looks and nods; holds the head skin mesh, face,
                  ink, gills, hat, headset
  face / ink      Meshes under head (glossy eyes / matte lines + blush), geometry swapped from a cache
  arms[i]         { piv, hand, side }, side -1 then +1; piv = shoulder (x swings, z raises); hand = Group at the mitten
  carry           Group on the right hand (setCarry)
  legs            4 hip pivot Groups under root: [frontLeft, frontRight, backLeft, backRight]; rotate x to step
                  (positive swings the foot forward); the feet are skinned to them (no child meshes)
  tail, tailTip   Groups: tail root under body (rotation.y wags, x lifts), tailTip at its middle (second segment)
  gills           [left, right] pivot Groups under head, userData { base, i, side }; z flares, x ripples
  hat             Group under head; userData.blink = antenna light. blob, ring (floor), beam (explorer lamp)
  skeleton        THREE.Skeleton of the skin (dispose() it when dropping a throwaway model)
  setEyes(open)   false = happy closed arcs (^ ^)
  setMood(sad)    true forces the sad face; false returns to the setFace face
  setFace(name)   neutral | happy (closed arcs, wide smile) | focus (narrowed, small mouth) | sad (droopy brows,
                  frown) | surprised (round mouth); cached geometries, nothing allocated per call after the first
  setGills(t, a)  ripple helper. Exports: buildAxo(morph, hat, opts { vest, accent, tie, headset, boss, clipboard,
                  cast }), setCarry, measureAxo, studioEnvironment, renderPortrait(canvas, morph, hat, { mode, wave,
                  vest, face }), CARRY_BUILDERS, axoReady
  ```
  `public/lab.html` is the character art reference (cyclorama turntable, expression and step buttons, a close-up strip
  seen from the floor camera's 50 degree angle, portraits, per-hat size and cost table; `?focus=foreman`, `?spin=1`,
  `?theme=day`, `?tm=aces|agx|neutral`, `?pose=neutral|happy|focus|sad|surprised|blink|step`; `window.lab.measure()`,
  `lab.set({ theta, phi, r, t, theme })`, `lab.setPose(name)`).
- `public/axoanim.js` (visual round 2): every crew and Foreman pose as a pure function over the joint contract.
  `createAnim(id, P)` per model, `animateWorker(P, A, w, t, dt, k)` / `animateForeman(...)` each frame from
  scene3d.js. Walk stride phase comes from distance actually moved (feet keep pace on catch-up and hurry), diagonal
  leg pairs, roll, bob, footfall squash, start lean and stop settle; springs trail tail, gills and head. Idle life
  (breathing, weight shift, look-arounds, blinks), one gesture per station plus a fallback, story beats (spawn pop,
  report carry, thinking, break, error droop, hop, exit wave). Variation from `hashId(id)`, never `Math.random`, and
  nothing reads the camera. Optional joints are guarded. `CLIPS` / `clipPlayer` / `poseClip` drive
  `public/animlab.html`, the motion reference page (each clip side by side, scrubbable).
- `public/portrait.js` (visual round 2): UI avatars. Round 10: `face: 'sleep'` (neutral face, eyes shut; the empty
  Crew panel) and `wave: true` (right arm up beside the head) are part of the look key and, for wave, the fit key. One shared offscreen WebGLRenderer renders each look once at
  256 px with one orthographic camera framed from the model's own vertices (head, eyes, hat, skinned gills, body),
  so gills and hats are never cut off. Three tiers by drawn size (visual round 6): S under 40 px is a near front-on
  sticker (head about 77% of the disc, the disc mask bulges up so hat and gill tips break the top), M 40 to 80 px is
  head plus overall tops at about 15 degrees, L (`bare` banner) is hat to mid-belly. `discTint()` paints the disc
  (morph pastel radial gradient, top highlight, 1 px `--ring`, baked shadow; night dusky, day lighter);
  `portraitTint()` still feeds the hero card and panel banner. Sizes, themes and status pips are 2D finishes on top. `paintPortrait(canvas, spec)` (app.js `paintAvatars`
  uses it; canvases carry `data-st`, Foreman `data-fm`/`data-face`), `repaintPortraits()` on theme switch,
  `heroPortrait()`/`stopHero()` for the Saved crew turntable card. Faces follow status via `portraitFace()`.
  Falls back to `drawAxoPreview` without WebGL. The blueprint (scene2d.js) draws crew as small top-down tokens.
  Polish round 1: never an empty box (shipped stills, tinted silhouettes, on-screen first, `prefetchPortraits()`,
  `canvas.dataset.por`); see "Polish round 1" at the end of this file.
- `public/scene3d.js`: Three.js renderer (vendored in `public/vendor`, import map not needed). HTML overlay for labels,
  tags, bubbles. `window.factory.scene3d` is exposed for console debugging.
  - Quality (visual round 9, WS1; ART_BIBLE 9a): `TIERS` high / balanced / low (post, AO divisor, glow levels, floor
    tilt-shift, shadow map size, DPR cap). `opts.quality` / `setQuality(q)` take a tier or 'auto'; `this.quality` is
    the tier drawn, `this.auto` says Auto may change it (`integratedGPU()` picks Balanced or High to start; `watchPerf`
    steps up once after 4 s over 55 fps, never after a step down, and down after 3 s under 40 fps; `opts.onQuality(t)`
    reports each step). `setTier(t)` only recompiles materials when shadows switch on or off. Dynamic resolution, also
    in `watchPerf`: `renderScale` is one of `RENDER_SCALES` (1, 0.85, 0.72) from a smoothed frame time (`DYN`), passed
    to `post.setScale()`; `qualityLabel()` feeds the P readout. Frames over 0.25 s never count.
  - Culling (round 9): `updateView()` each drawn frame tells the city its view, guarded (`city.setView?.('floor',
    shown)`, or `'block'` in the block view and during long flights, `flight.wide`), and hides a closed shell's
    `group` when its box (walls, mast, truck run) is outside the frustum. `cullable(m)` computes an InstancedMesh's
    bounding sphere after its matrices are set (r187 culls instanced meshes by it; the inbox pile, rewritten every
    frame, is never culled). `renderer.shadowMap.autoUpdate` is false: `shadowDirty` sets `needsUpdate` only when the
    sun's frame, a lid, the city view or the tier changes. Sims tick every rAF; a hidden tab draws nothing and catches
    up on return. The block view skips AO (`post.ao`).
  - Envelope (round 9): `buildWorld()` lays a warm polished slab (`base`, with `floorGlow` at night), lighter walkway
    bands (`aisle`) with two soft cream edge lines (`edgeMat`, `edgeLine`/`edgeA` per theme) and `buildPerimeter()`, a
    0.32 m cream plaster wall with the wall-top cap round the slab (open at `LOBBY_GAP` and the dock, cast false). The
    yellow road dashes are gone. The ten room light pools are one instanced draw (`buildPools()`, `poolMesh`; the
    additive strength rides in the instance colour).
  - Hero framing (visual round 8, WS1): the default fit makes the building the hero (`ROOMS_X0/X1`, `FIT_TOP`,
    `FIT_TOP_NARROW`, `HERO_TOP`, `HERO_KEEP`). A pose is solved by bisecting the camera distance so the room span
    fits side to side and the back wall to front edge fits top to bottom. On narrow floor panels (about 872 px wide
    at 1600x1000) the outer rooms may crop, and `heroSlide(dt)` glides the fitted camera along its right axis toward
    the crew (span from `this.hero`, kept across refits). Resize, F and B in/out still refit.
  - Sibling modules (visual round 3) are imported as namespaces and called through guards, so a missing export never
    throws: `buildEngine/buildRadio/buildSwitchboard/buildAssembly/buildDock` first try `ST.buildX(this)`
    (`stations.js`) and keep their old body as the fallback; `buildWorld` calls `DE.buildDecor(this)` (`decor.js`)
    right before the roomLit traverse and `mergeStatic`, `renderFloor` calls `decor.update(dt, t)` and `applyTheme`
    calls `decor.applyTheme(name, T)`; `buildRoom` takes `TX.floorMaps(kind, w, h)` per `ROOM_FLOOR`.
  - Warm rooms (`buildOffice/Archive/Lobby/Pods/Planning`) place `interior.glb` props with `model(name, xpx, ypx,
    { rotY, elev, s, parent, cast })` (footprint centre in floor px, standing on `FLOOR_Y`). The module loads the GLB
    with a top-level await before the first floor is built (app.js imports scene3d.js dynamically); if it fails,
    `this.lib` is null and the `buildXBasic()` methods draw the old built-in furniture. Anim handles stay code-made
    and keep their names (`officeScreens`, `inboxStack`, `deskScreens`, `lobbyTicket`, `dispenserY`, `anim.clockHand`,
    `anim.archiveLamp`, `stickyMesh`, `windowMat`): screens sit in the models' bezels, sticky notes on the cork.
  - `mergeStatic()` carries vertex colours along when the material uses them, so each prop role merges into one draw.
  - Block camera (visual round 4): `fit()` in block view searches the tilt (phi 0.8 to 1.2) whose frame keeps the block
    at full width at the bottom and puts the painted horizon `BLOCK_HORIZON` (18 %, narrow panels 25 %) below the top
    edge, so sky shows at every aspect. `frame(pts, m, target, phi)` iterates until the frame stops moving (flat tilts
    converge slowly) and leaves `fitCam` at the returned pose; `m.s` is the share of spare height left below the
    points (floor view uses 0.14, so the bottom edge is the slab plus a strip of street, never the south park).
  - Floor framing (visual round 7): `frameFloor(pts, b, t, target, phi)` replaces `frame()` for the floor view. Nested
    bisections on distance and target z put the rooms edge to edge across the panel with the lowest point on the
    bottom edge `b` (only outer walls may be trimmed, never a standing spot); it converges at every tilt and leaves
    `fitCam` at the pose. At full desktop width the slab fills about 44 % of the panel height, the rest is city.
  - Effects (visual round 7): `public/fx.js` holds pooled `Particles` (one atlas `assets/fx/fx-atlas.webp`, 4 x 4
    cells, `FRAME` names them; per-particle spin, size/alpha `CURVE`, gravity, drag, floor bounce; own seeded
    `mulberry` rng so sim randomness is untouched; 2 draws, 1600 max, low quality halves spawns), `Arcs` (comet
    ribbons for reports and sub-hires, one draw for all) and the story moments (`popConfetti` on spawn,
    `finishFlourish`, `errorCloud`, `doorGlow` on clock-out, `confettiShower` over the office when the crew is gone).
    No allocation per frame. Round 9 (WS3): a particle system is invisible while empty (`clear()` hides it too) and the
    arc meshes only draw while they have instances.
  - Clicks: a pointer-up picks a worker, the Foreman or a closed building only if the pointer never moved more than
    `CLICK_SLOP` (5 px) from where it went down and the press lasted at most `CLICK_MS` (250 ms); orbit/pan drags and
    long presses never pick. Zooming far into the block (below 0.32 x the block distance) asks for the nearest
    building only if it has a shift; over a free one it just zooms. (No unit test: the logic lives in DOM handlers.)
  - Light: `setShadowFrame(block)` puts the sun (west-south-west, about 47 degrees) and its shadow frustum on the
    shown lot, or in block view over the whole block, where the closed shells (solid parts), park trees and city
    buildings cast; it re-applies when the city's models arrive. `updateTilt()` drives `post.tilt` (eases in with the
    flight into the block, out in 0.35 s) and the focus band (screen extent of the three factories, every frame).
  - Sconces: the bulb sits inside a downward shade that is not room lit, so the top camera never sees a hot dot.
  - `LOTS` is where the three floors sit, in meters: building 1 west (a park north and south of it), 2 north-east,
    3 south-east. `sims` are `BuildingSim`s (a `FloorSim` subclass that reports spawn/gone/burst/reset back to the
    scene with its building index). There is one detailed interior group: it is moved to the lot of the building being
    looked into (`shown`, which trails `focus` until the old lid has closed). The other lots show a closed `Shell`.
  - Shells: `lift[i]` 0 = closed, 1 = lid off; `updateShells()` runs the lid fade, lights windows by crew count,
    sets the status beacon and drives each shell's truck from its sim. Shell labels (status, title, worker count)
    are overlay chips shown while a lid is down, except under the controls at the top of the panel (`TOP_STRIP`).
    `setFocus` flies the camera; `showBlock` closes every lid and frames the block. Zooming far out of a building
    enters the block view (`onBlock`); clicking a shell or zooming far into the block asks for that building
    (`onBuilding`). Lids only animate while the 3D view is drawn: `setActive(true)` puts floor and lids where
    `focus`/`blockView` say, at once. The frame step is never negative (a stale first rAF timestamp once sent
    `lift` and sim time backwards).
- `public/interior.js` (visual round 3): `loadInterior()` loads `assets/models/interior.glb` once and returns
  Map(prop name -> [{ geometry, mat }]) with plain float attributes (quantisation undone, node transforms baked, UVs
  stored as meters / 8 + 0.5 turned back into meters, missing UVs zero-filled for `mergeStatic`). Props: one node each,
  real size, origin on the floor at the centre of its `PROPS` footprint, front toward +z; COLOR_0 = palette tint x
  baked AO. `InteriorMaterials` maps the material roles onto one shared material each: `furniture`, `furnitureHi`,
  `metal` copy the themed `tm()` materials with vertex colours (`sync()` follows the theme), `wood` is fine grain
  (`woodFine`), `fabric` uses the fabric maps, `accent`/`gloss` are plain paints, `glass` the cooler bottle, `screen`
  a soft glow. The props are built in code by a script in the local cf-tools folder (`scripts/interior/`: `props.mjs`
  models, `lib.mjs` AO bake + writer, `build.mjs`, a preview page); rebuild there and copy the GLB in.
- `public/stations.js` (visual round 3, WS2): the five machine rooms (Engine, Radio, Switchboard, Assembly, Dock).
  `buildX(scene)` sets up every live part the animation reads (see its header for the contract), draws a stand-in and
  swaps in `assets/models/stations.glb` once it loads; materials are roles like interior.glb's.
- `public/decor.js` (visual round 3, WS3): signage and set dressing that never blocks anyone: enamel room plaques,
  framed prints, wall clocks that tell the real time, pegboards, floor zoning bands and door mats, skirting.
  `buildDecor(scene)` adds it all to `scene.world` (pre-merged, one canvas atlas) and returns
  `{ update(dt, t), applyTheme(name, T), stats }`.
  Visual round 8 (WS2, lived-in rooms; rules in ART_BIBLE "Changes"): a panelled wainscot (lower 35 % of every inner
  face and the outer south face, darker room tint, panel joints, rounded chair rail), wall art in every room (the atlas
  is now 1024 x 2048: pictogram safety posters, prints, calendar, chart, flip page, sticky-note whiteboard, cork
  board, coffee board, schedule, gauges, tool-shadow pegboard, fuse box), shelves with jars and mugs (coffee corner
  and snack shelf in Crew Desks), cable trays (Switchboard), pipe runs (Engine), bunting (Lobby), coat hooks (Dock),
  mullioned windows in the outer walls (outside pane glows warm at night, inside pane shows the sky), bordered rugs
  (Crew Desks runner, Lobby entry runner, Radio round and side rugs, Planning oval), rubber work mats and painted
  floor (zones, hazard bands, pallet bays, walkway dashes, drains, cable covers) in the machine rooms, and small
  pendant lamps over the hero props (Planning, Assembly, Engine, Switchboard, Lobby, Dock). Floor clutter is drawn
  by `buildClutter()` inside the round 8 `PROPS` rows of sim.js, looked up by room and name (`fpOf`), so moving a
  row moves the prop: archive file boxes and a plant, Radio plant, Lobby plant, Switchboard ladder and cable reel,
  Dock shelving and pallet, Planning plant and flip chart, Assembly tool cart, parts rack, parcels and crates, Engine
  water heater and tool chest. Helpers: `Kit` (a geometry pen over a `Batch`, optionally in a wall's frame),
  `wallFrame(room, side, along)` (n / w / e / si inner faces, s / wo / eo outer), `Batch.add(..., ao)` bakes a
  soft contact shade into vertex colours. Cost: 14 meshes, about 54k triangles for all decor (headless 01 shot reads
  about 255 to 265 draws).
  Visual round 9 (WS3): 10 meshes, about 33.9k triangles. Frames draw with the clutter, skirting with the wainscot
  (vertex run recoloured in applyTheme), shade lips with the cords (unlit, vertex run recoloured), the inside window
  pane is an atlas cell in the prints; rounded boxes only when the smallest side is 8 cm or more. Pendant pools are
  2.4 x 2.1 m amber cookies just above the rugs (peak 0.45 at night, 0.06 by day), plus pools under the Foreman's desk
  lamp, the Archive reading lamp and the three Crew Desks lamps. Crew Desks runner 0.38 m deep with a woven tick
  border and diamond field; Assembly and Engine zones are two-tone tiles; worn scuffs on the work mats; lane chevrons
  are rounded cream arrows (`#efe7da`, about 35 % alpha), never yellow.
- `public/city.js` (visual round 4, WS2): `City`, everything outside the buildings, laid out from
  `{ lots, truckReach, streets, parks }`. `Shell` and `STATUS_COLORS` live in `shell.js`; city.js only re-exports
  them (`export { Shell, STATUS_COLORS } from './shell.js'`) so scene3d.js keeps one import.
  - Streets: raised sidewalks (`walk()`: a lighter rounded curb slab with the paving inset on top) round each lot,
    along the outer side of the ring road (west, south, east) and as a promenade on the north bank; soft-edged lane
    marks (a blurred rounded-rect texture with mipmaps, one instanced mesh with instance colours): centre dashes,
    zebra crossings at every ring corner, both ends of the cross street and where each truck road meets the ring, and
    manhole covers. Street trees in round planters, benches, two bus shelters, bollards and hydrants are merged into
    one `streetMesh` together with the embankments, railings, promenade and bridge.
  - Lamps: one stubby lantern model (`lampParts`), lantern glass self-lit through `aGlow` (no separate head mesh);
    pools are additive cookies with a per-lamp size, turn and strength (instance colour) so they do not grid up.
  - River: water plane at y -0.007 (must stay above the street ground at -0.014), a scrolling ripple normal map,
    two drifting reflection layers, and vertical lamp streaks laid out under every quay and bridge lamp
    (`streakLayout`). Stone quay walls with a round cream coping and dark two-rail railings on both banks, a
    promenade with lamps and benches on the near bank, a quay walk on the far bank. The bridge on the west is an
    extruded stone viaduct with three round arches, ramps down to both quays, rounded parapets and four lamps; its
    ends stop short of the ring road so cars never touch it. Moored boats (tug, houseboat with lit windows and string
    lights, rowboat) are one mesh that bobs; the ferry crosses between x -18 and 30 (never under the bridge).
  - Far city: procedural, no models. `buildSkyline()` lays blocks of 6.2 x 5 m with 1.4 m streets (the avenue off
    the bridge is one of them) and a few plazas. Visual round 9 (WS2): two bands only, the near bank (rows 0 and 1,
    2 to 3 storeys, pitched or hipped roofs, lit pairs) and a middle band (rows 2 to 3, one mass per block, 1.5 to 2 m,
    no roof clutter, mid haze); nothing behind it but the backdrop. About 100 block instances (8k triangles, was 45k).
    Two landmarks, off the centre line: a town hall with a 3.2 m clock tower (left) and a small stepped deco tower
    (right); no rooftop water tanks. `BACKDROP` 40 m, `TOWN_R` 36 m; haze ranges end at BACKDROP - 1, the town and
    the far blocks share one range, and the half toward the camera counts at 40 % (`uHazeF`, the camera heading set
    by the backdrop), so the foreground is never fog. A lamp-lit lane (`laneZ`) with cottages and garden trees runs
    south of the block, so the block view's bottom edge is never an empty strip.
    All blocks, copings and roof boxes are ONE InstancedMesh of a rounded unit prism (`slab(1,1,1)`), coloured by
    instance colour (roles in PAL incl. `bldTints`, `bldCap`, `bldDetail`); hip and gable roofs share one instanced
    mesh (`aHip`).
    Windows are drawn by `patch(mat, { windows: 'blocks' })`: per facade in the building's own frame (instance scale),
    centred columns of 0.46 m and 0.36 m storeys, soft rounded rectangles with an fwidth edge, lit in pairs at
    `winFrac` (15 %) in three warm tints and one cool; where a window is under a few pixels it fades to its average,
    so there is no speckle. Roofs are flat `bldRoof` (matte); walls darken toward the ground. Houses (flanks, the
    south row, part of the east infill) are the Kenney models with `windows: 'panes'` (only their own panes light).
  - Trees and bushes are code-made (`treeGeometry`: round, tall, cone and bush, two or three soft blobs, gradient
    shaded through `geometry.userData.shade`, which `paintRoles` multiplies in), instanced per kind.
  - Cars: 11 on the ring loop (`buildCabs`, order list): 4 mustard cabs, 5 sedans (instance colours from
    `carTints`) and 2 vans, Kenney models swapped in when city.glb loads; one shared instanced lights mesh (warm
    headlights, red tail lights, self-lit for the bloom). Each car keeps a gap of half its own and the next car's
    length. The ring still lies east of every truck's turning point, so no car crosses a truck road.
  - Haze: `patch()` mixes every town material toward `uHaze` (the scene fog colour, copied every frame) with distance
    from the block centre; skyline.js mixes its backdrop toward the same uniform at the same point in the shader.
  - Day theme: asphalt `#9c968c`, cream sidewalks and curbs, grass `#8fb27a`, building tints under 35 % HSL
    saturation, water `#7393b0` (renders blue under the day light).
  Cost after round 4 WS2 (block view, headless): about 59 draws and 216k triangles (was 62 and 267k); city alone
  about 180k triangles (was 234k).
  - LOD (visual round 9, WS2): `setView('floor', lot)` hides the far blocks, roofs, landmarks, boats and ferry, draws
    only the near part of the street mesh (one merged mesh, near parts first, `drawRange`), and compacts houses,
    trees, bushes, lamps and lamp pools (`cullSet`) to those within `LOD_R` (25 m) of the lot and at most 13 m behind
    it along the camera heading; `update()` re-culls when an orbit turns the heading by more than about 25 degrees.
    `setView('block')` restores everything; `setTheme` restores in full before repainting by index, then re-culls.
    Every static InstancedMesh computes its bounding sphere after its matrices are set (and after every cull).
    Cheaper parts: 7 x 5 tree blobs, open 6-sided trunks, simpler lamps, plain-box bench and shelter parts, three
    Kenney house kinds, two tree crown kinds, the two river reflection layers in one quad.
  Cost after round 9 (headless): block view 72 draws at night, 67 by day, 192k triangles (city 113k, was 241k); floor
  view city 45k to 56k triangles depending on the lot (was 241k).
- `public/shell.js` (visual round 4, WS1): `Shell`, a closed factory (the buildings not being looked into), and
  `STATUS_COLORS` (running gold, waiting green, done blue, failed red; the same colours as the DOM chips
  `.bc > i.<status>` and `STATUS_TINT` in scene2d.js). Self-contained: nothing may import back from city.js.
  Three identities by lot: building 1 red-brown brick with cream stone trim, arched windows, sawtooth roof with
  glowing clerestory glass and a round brick chimney; building 2 pale ochre stucco, steel multi-pane windows, a
  raised monitor roof and a timber water tower; building 3 sage siding with porthole vents, three corrugated barrel
  vaults, a rooftop greenhouse and a solar strip. Shared: bevelled cream parapet, gutters and downpipes, AC units and
  vents, a "FACTORY n" board, a painted roof numeral, a dock with a striped awning, roller door and two lanterns, a
  status lamp on a mast, and a rounded box truck. About 8 draws a shell, no per-worker meshes; windows light up
  warmer as the crew grows. Colours in one PAL table per theme baked into vertex colours (role x baked AO); brick
  courses and corrugation are drawn in the shader from world position and fade with screen size (no shimmer).
  `lift` / `update(t, open, truckX, showTruck)` / `setActivity` / `setStatus` / `setHover` / `setTheme(night)` as
  before. Every truck leaves east from its dock; building 1's runs down the cross street between 2 and 3.
  Visual round 7 (WS2): the mast lamp is a small lighthouse (halo, roof light pool; running breathes gold with a
  rotating beam, waiting double-blinks green, done steady blue with two rings on the flip, failed red-peach pulse
  plus smoke, free unlit); building 1's mast is on its south-west corner. Smoke, steam, exhaust and dust share one
  camera-facing particle layer (amount follows crew size); lit windows flicker at night with passing silhouettes;
  the truck blinks amber hazards while reversing. Block view reads about 77 draws at night, 72 by day (budget 92).
  Visual round 9 (WS2): `mergeKit` moves small roof parts (under 0.45 m, on the lid) to the end of the lid buffers
  and records `userData.farCount`; `setDetail('full' | 'far' | 'auto')`, and on auto the body's `onBeforeRender`
  measures the shell on screen and draws only up to `farCount` under 120 px (back to full over 144 px). scene3d.js
  hides a whole shell's `group` when its box is outside the frustum.
- `public/skyline.js` (visual round 4, WS3; round 9, WS2): the sky and the far horizon. Round 9: the backdrop is one
  flat that always faces the camera's heading, `radius` m (city.js `BACKDROP`, 40) beyond the origin, placed in
  `mesh.onBeforeRender` from the camera (`face(cam)`; optional `opts.heading` gets the heading), so the painted
  horizon is a straight line at every tilt and orbit (the old cylinder drew a dome over the block camera, which stood
  outside it). u follows the heading at the old metres per texel, so the painting still turns with an orbit. Below
  the painted horizon (`SKY.horizon`, 0.4 m) it is all haze; above it three layers of lower rounded silhouettes (far
  0.9 to 2.6 m, mid 0.8 to 2.4, near 0.5 to 1.5) that dissolve into the haze, with no painted landmarks in the block
  view's slice of sky, then the sky (night: indigo gradient, peach horizon glow, a cloud band lit warm from below,
  sparse stars, a crisp mid-bright moon with a small faint halo that stays under the bloom knee; day: the CC0 sky
  photo `assets/env/sky_day_kloofendal_48d.jpg`, laid out from a fixed `PHOTO_R` of 62 m so it never runs past its
  strip, a cool blue-grey glow, silhouettes 62 % blue-grey; the photo also gives the night clouds their shapes). The texture is a 2048 x 1024 `DataTexture` built from two canvases:
  colour in RGB and the haze amount in alpha (1 - haze), and the shader mixes toward `uHaze` after the fog chunk,
  exactly like city.js's haze, so the 3D town and the backdrop meet with no seam in both qualities. Only the theme on
  screen keeps its texture; the photo arrives a moment later and triggers one repaint.
- `public/post.js`: high quality post stack. Scene (4x MSAA, depth texture) -> half-res GTAO (radius 0.5, the grade
  applies it with a 1.35 curve so contact shadows read) -> `Glow` (visual round 7; replaced UnrealBloomPass): a
  dual-filter bloom, bright pass at half resolution (4 bilinear taps each keyed on its own, NaN dropped, overflow
  capped, soft knee on luminance after a x1.6 `gain`, because the scene's emissives peak near 1.0 linear), five
  downsamples to 1/64, tent upsamples added back with additive blending (levels 3 to 5 tinted toward lamp amber
  `#ffc98a`); about 1 ms, a little cheaper than the Unreal pass -> block-view tilt-shift (only while `tilt` > 0: the
  vendored three.js Horizontal/VerticalTiltShiftShader at half resolution, two passes, their spread re-aimed at
  runtime from a focus line to a focus band `setBand(lo, hi, ramp)`; also fine at 0.35 to 0.5 on the floor view)
  -> one grade pass (AO multiply, tilt mix, glow add, tone map, saturation/contrast, indigo lift, warm highlights,
  vignette, event pulse, dither). `setLook(T.post)` per theme keeps the old knobs: `bloom: [strength, radius,
  threshold]` (strength x `GLOW_GAIN` 5 over the normalised six-level sum, radius shapes the tail, threshold 0.9
  night / 1.7 day), optional `glowKnee`, `glowWarmth`. `pulse(hex, strength, seconds)` is the event glow (a
  screen-blended edge wash plus a bloom boost, 0.2 s rise, quadratic decay; bad input is ignored, never thrown).
  Bloom targets and the pulse colours are in ART_BIBLE section 4c.
  Visual round 8 (WS3): once `SKY.radius` is set, the grade pass traces each pixel's view ray to a cylinder of that
  radius (round 9: the backdrop is now a flat that matches it at the panel centre; at the edges the error is a few
  pixels of blur);
  above `SKY.horizon` it keeps only `skyBlur` (15 %) of the tilt-shift blur, so the night sky no longer smears.
  skyline.js now draws the moon, clouds and halo in metres (texels are about 2:1 on the cylinder) and the night cloud
  band is about 11 separate dim puffs with a muted peach underside.
  Visual round 9 (WS1): runs on the High and Balanced tiers. `setTier({ aoDiv, levels })` (AO at 1/2 or 1/4
  resolution, 6 or 5 glow levels), `setScale(s)` renders the scene, AO, glow and tilt-shift at that share of the canvas
  resolution (dynamic resolution); the grade pass draws at full canvas resolution, so it upsamples bilinearly and the
  dither lands on screen pixels. `setSize(w, h, dpr)` remembers the CSS size, so tier and scale changes resize in
  place. `ao = false` skips both AO passes (scene3d does this in the block view).
- `public/scene2d.js`: 2D blueprint renderer + `drawAxoPreview` (portrait.js's no-WebGL fallback; signature and
  output unchanged, it lives at the end of the file with `drawHat`/`drawAxoFigure`). Draws building `focus` (drawing
  code reads the focused sim through getters) as an architectural sheet (visual round 6, ART_BIBLE 4b). The canvas
  is the whole sheet: style.css's `.sheet2d` (WS3) draws the drafting table, tape and shadow round it, so
  `TOP_STRIP` is 0. Static layers: `static` (whole fitted sheet, capped resolution, shown only while the camera
  moves) and `detail` (the view plus 160 device px a side at exactly `dpr * cam.z`, rebuilt `SETTLE_MS` (120 ms)
  after the camera stops, or when a pan or a followed walk leaves its margin, drawn 1:1 on whole device pixels);
  both are copied into ImageBitmaps (`toBitmap()`), because Chrome replays a canvas full of small paths on every
  draw (20 fps at DPR 2 before, 60 after). `update()` snaps the camera onto its target so "at rest" is exact.
  `watchPerf()` drops to DPR 1 only after 3 s under 30 fps with no single stall over 200 ms in those seconds
  (screenshots and rebuilds are stalls, not a slow machine). Per frame: `layoutCrew()` (display-only separation:
  `w.dx/w.dy` nudged at most 18 sk so tokens in one room keep 56 sk apart; the sim is never touched; `pick()`,
  tags and bubbles use the drawn position), `drawTrails()` (footsteps, `w.trail2`), tokens through `drawToken()`
  (walking: `tokenBitmap()`, `w.token2`, every other frame; standing: `standing()` + `standPose()`, poses half a CSS px apart
  at the tips, each drawn once and kept by `kept()`, at most `KEPT_BYTES`, the busy paws copied on top), the boards, inbox and
  parked truck through `still()` (painted on their exact device pixels when they change), the Foreman at `FOREMAN_SEAT` facing his desk, `drawNameTags()` (greedy
  non-overlapping pills, returns their rects so `drawBubbles()` collapses bubbles that would cover one), ink
  balloons. Tubes are in the static layer; only capsules move. Block view (`drawBlock()`): a site plan cached at
  panel resolution (`site`), plus labels, occupancy glyphs per busy room and the selection ring, drawn only when
  the line of text naming all of it (`site.shows`) changes: whatever new thing it shows must go into that line;
  `siteLayout()` places it and `pickBuilding()` hit-tests the footprints and their label plates.
- `public/blueprint-art.js` (visual round 6): pure canvas drawing for the Blueprint, no state. `PAPER` (night and day
  sheets; `ink(T, a)`), `drawSheet()` (paper gradient, canvas-made grain tile, vignette; `frame` adds desk, shadow
  and tape for a sheet smaller than its canvas), `drawPlan()` (grid marks, entry and truck lane, corridor, room
  washes and floor patterns, furniture symbols inside the 2D `PROPS` footprints, poché walls with doors and windows,
  overhead tubes, dimension strings, room plates; returns the plate rects), `drawTitleBlock()` / `compass()`,
  `drawAxoToken()` (top-down crew token, faces +x, fits radius 33), `drawSitePlan()` and `SITE` / `siteXY()` (the
  block in metres, copied from scene3d.js `LOTS` and city.js's ring and river because those modules import three).
  Units are floor px (1 px = 1 cm) and `px` is one device pixel in them. If furniture moves in `furniture()`, keep
  it inside its `PROPS` row in sim.js (or change the row; npm test then checks the spots).
- `public/harbor3d.js`: the harbor's cargo ship in the block view. It only reads `globalThis.factoryHarbor` (`state`,
  `waiting`, `sent`, `building`; missing means locked). `Harbor` is plain numbers (Node tests it), `HarborArt` draws it
  with city.js's shapes and materials. `K` is the ship's one scale; it turns round in the river, so a longer one needs a
  wider river too (city.js and `SITE` in blueprint-art.js). The ship's lane (z -18.95) lies between the near boats and the ferry (z -20.2);
  keep new boats out of both. `drawHarbor()` in blueprint-art.js draws it on the site plan. A click sends `harbor:open`.
  Quay props (pier, office, harbor light, net, bollards: `quayProps()`) join `city.street` and cost no draw. Ropes and gangway
  (`mooring()`) are one mesh, shown only while `moored`. `PIER`, `OFFICE`, `GANGWAY` and `BOLLARD` hold the places for all views.
  The harborer stands on the bow for good: `buildHarborer()` in scene3d.js hangs him on the ship group, so he sails, turns and
  bobs with it. He is about 1.5 m tall on purpose (smaller, nobody knows him from the town view), his place and size are `HARBORER`;
  test/harborer-ship.test.js keeps him clear of the crane's crates, hook and rope in every pose. He is a live `figure()`, so the kept
  picture never holds him, casts no shadow for the same reason, and is in no sim, so nobody counts him. His tag hides while a
  building or its sign is in front of him (`signIn()`). A new look frees only his own body: the crew shares the rest.
- `public/app.js`: event reducer, scenes proxy (both scenes get every event), cost estimates calibrated from
  `modelUsage`, live tabs, Hiring hall (Factories / Saved crew / Staff / Settings), replay.
  - Tracks: one per shift on the block or waiting for a building (`tracks`, job id -> `{ b, events, replay, ... }`;
    `tr.b` is -1 while it waits). Every event goes through `deliver(tr, ev)`: `note()` (identity, status; always),
    `feed()` (that building's sim in both scenes; background shifts too; no-op when `b` < 0), `panelApply()` (log,
    roster, stats, Foreman panel, sound; only for the viewed shift). `floor(b, method, ...)` calls building b's sim in
    every scene; `views.call/set` are scene-level.
  - `viewShift(id)` points the panels at a track (`attachPanels` replays its events silently) and focuses its building.
    It never resets or re-settles a sim. `rebuild(tr)` is the only place a floor is rebuilt from history: when a
    queued shift gets a building, or history is loaded (first watch, reload, resync, replay scrub).
  - Seating: `seat()` on a new track, `closeTrack()` on `job.end` (the floor stays until the building is needed),
    `moveIn()` for queued shifts that got in, `dropTrack()` for an evicted finished shift. A replay is a track with
    `replay: true`, one at a time; closing it clears and releases its building. After a refresh `resync` seats live
    shifts in `startOrder()`.
  - UI: building chips plus a Block chip (`#bldgBar`, `renderBuildings()`), `#floorNote` when the viewed shift has no
    building, live tabs show the building number or "waiting" (nothing until the shift has a track), `B` toggles the
    block view. Picking a free building (`openBuilding` with no track) sets `S.target`: the panels go idle, the composer
  reads "Start shift in building n" and `seat()` passes it to `assign()` as `prefer`. Viewing any shift clears it.
  A building's status (`buildingInfo()`) is its track's status, for a replay the one reached at the
    playhead. `S.focus`/`S.block` mirror the scenes. `window.factory` also exposes `tracks` and `block`.
  - Chrome motion (visual round 7, ART_BIBLE 4c): `tickText()` counts the stat numbers up (rAF, 300 ms, snaps when
    a number goes down or during `S.instant`); roster cards carry `data-fx="enter"` (new hire, `--fx-d` stagger) or
    `data-fx="done"` (1.5 s: drawn tick from `CHECK_SVG`, tool strip fill; `w.fxUntil` keeps the card in place);
    workers created while replaying history (`w.quiet`) never animate. `shiftDone()` runs once per turn (`S.toasted`,
    reset by job.created/job.message) on `job.end` (polish round 2: done only once the viewed building's floor is
    empty, polled every 400 ms; failed, interrupted or an error result at once): the `#toast` banner docked in the
    composer (Foreman portrait, duration, reports, tool calls, auto-hide 6 s) and `floorPulse()` (post.js `pulse` on the 3D floor, else the CSS
    `.floor > .pulse` wash). `placeSegPill()` slides the `#viewSeg` pill; `showSheet()`/`hideSheet()` open and close
    the Hiring hall and Shift log (`.leaving` for 150 ms; test with `sheetOpen()`, not the `hidden` class);
    `renderBuildings()` adds `.rip` to a chip whose status just changed and keeps running dots on one 2.4 s clock.
  Also: the Foreman panel (click him in either view), shift log search + All/Live/Done/Failed chips + "Run again"
  (a demo re-arms as a demo, never a real shift), `?seed=` for repeatable demos, roster DOM diffing (`setHTML`), the
  P perf readout (`window.factory.perf`), hats incl. bucket/flower/party, and unsaved-edit warnings on every way out of
  a Hiring hall editor (close, tab, list row).
  - Quality (visual round 9): Settings has a High / Balanced / Low / Auto segmented control (`QUALITY`, `#setQuality`,
    sliding pill, gold icon on the chosen one; `paintQuality()` also says which tier Auto is drawing), saved as
    `factory.quality` (`savedQuality()` accepts old saves). Auto's steps are logged once each in the terminal. The P
    readout's second line adds the tier and render scale ("3D · Balanced · 85 % · ..."); `window.factory.perf` also
    carries `quality`, `tier` and `scale`.

## One model for the whole crew (2026-12-22)
`config.crewModel` ('' = off, the Foreman picks, see "Cheaper by default"; Settings > Shifts, `PUT /api/settings { crewModel }`): new shifts, auto-resumes included, start with
`--model <it>` and `CLAUDE_CODE_SUBAGENT_MODEL` + `CLAUDE_CODE_SUBAGENT_MODEL_FORCE=1` (Claude Code 2.1.257+), which
beats a saved worker's model, built-in workers' defaults and a model asked for on a hire. Not covered: Claude Code's own
page summariser behind WebFetch, which runs on Haiku and shows up in `modelUsage`. Test: `test/crew-model.test.js`.
`foremanPrompt()` also says a sheet order is finished as a local file, never as import steps for the owner.

## Raw shapes (claude 2.1.296)
`parent_tool_use_id` on subagent lines; system `task_started|task_progress|task_updated|task_notification`;
`result` has `modelUsage{model:{costUSD,...}}`, `total_cost_usd` (cumulative per session), `subagent_stats`.
Usage-limit result: `is_error:true`, text "You've hit your session limit · resets 2:30am (TZ)".

## Access modes
- Read only: `dontAsk` + allowedTools read set + `--disallowedTools Bash PowerShell`.
- Read + edit: same plus Edit/Write/NotebookEdit.
- Full: `--dangerously-skip-permissions` (the user's own Claude Code hooks still apply).

## Round 10 (2026-12-15)
WS3 (chrome, empty states, logo, README media):
- Logo: `public/logo.svg` is a five-shape mark (dusk squircle, front-on axolotl head, three round gill stalks a side,
  gold crown) that reads at 16 px; `lotlworks.ico` is rendered from it (16 to 256 px PNG entries) by
  `cf-tools/scripts/make-ico.mjs`. Header shows it at 32 px. `lab.html` uses `logo.svg` as its icon and carries the
  mark and Fraunces wordmark in its header.
- Idle card (`#empty` in index.html, style.css): docked bottom-centre over the street strip, never over a room label
  at 1280 x 800, 1600 x 1000 or 1920 x 1080 (check: `.f3-label` rects against `.empty-card`). The Foreman portrait is
  a canvas `.av.hero-fm` with `data-bare="1" data-wave="1"` painted by `paintAvatars` (which now passes `wave`).
  Buttons keep their ids (`#btnDemo2`, `#btnFocusPrompt`); `#emptyTry` sample-order pills fill `#prompt` and fire its
  input event (nothing is sent). `.soft` is the lavender button for a main action while Start shift is gold.
- Empty Main terminal: `#welcome` (before `#log`) is shown while `S.meta` is null and the log is empty
  (`renderPanels`); `#log` is hidden by CSS while it shows. `paintWelcome()` sets the greeting from the local hour
  and the shift chip from the theme (called at boot, every minute and from `setTheme`).
- Empty Crew panel: `CREW_GHOSTS` (three dashed slots with sleeping S portraits, `data-face="sleep"`) while no shift
  is viewed; with a shift and no hires the old one-line note stays.
- Hiring hall factory rows: `facTile(x)` draws a 44 px tile in the factory's tint (`portraitTint` of the first saved
  worker, else a pastel hashed from the id) with up to three `.av.ft` portraits, or the factory icon. The old
  right-hand `crewStack` is gone. Settings rows: 16 px rhythm, hairline separators.
- Errors in the log (`logEntry('err', ...)`) get a warning icon and the UI font (`.err-ic`, `.err-tx`). The Shift log
  empty states have an icon tile, a title and a line; with no shifts a `#slDemo` button starts a demo. Without WebGL the
  3D segment's title says why and the live feed says the floor is a Blueprint (`S.no3d`).
- `?showFolder=~/projects/demo` (app.js `SHOW_FOLDER`): shows that folder instead of the real one everywhere on
  screen (composer, factory default-folder placeholder, the Claude Code path in Settings shows `claude`), for
  screenshots and recordings; a shift still runs in the real default folder (`realCwd()`). The folder field also
  starts with an invisible left-to-right mark while unfocused (`markCwd()`), so a path starting with `/` or `~` is
  not flipped by its rtl tail-ellipsis trick; `realCwd()` strips it.
- README media are made by scripts in the local cf-tools folder: `scripts/readme-shots.json` (shoot.mjs steps at
  1600 x 1000, DPR 2), `scripts/readme-encode.mjs` (1600 px wide quality-82 JPEGs into docs/), `scripts/readme-gif.mjs
  <demo|buildings|replay> <origin> <out.gif>` (CDP screencast at 1280 x 800, ffmpeg to 15 fps 960 px, gifski; give
  the bare origin, the script adds `?seed=1&showFolder=~/projects/demo` itself). Shots run with
  `--url "<origin>/?seed=1&showFolder=~/projects/demo"` so no personal path shows. `readme-hero.json` retakes only
  hero.jpg. The README top is hero.jpg (floor panel alone, side panels folded) plus a strip of three 4:3 crops
  (strip-lineup, strip-block, strip-blueprint). Round 10 sizes: demo.gif 1.2 MB, buildings.gif 2.9 MB (gifski
  quality 55), replay.gif 1.1 MB. Keep the three under 7 MB.

WS1 (floor hero: arrival, crisp focus, readable crew, idle life):
- Arrival (`scene3d.js` `startArrival`, `ARRIVAL`): once per page load on the 3D floor the camera glides 2.2 s (wall
  clock) from a high three-quarter pose down into the fitted hero pose while the room lamps warm up (`warmK`). Any
  input lands it; prefers-reduced-motion skips it. Under automation (`navigator.webdriver`) it must land within 2.2 s
  of the load event or it is skipped, so tour shots are the fitted pose; `?arrival=1` forces the full flight.
- Close-up dolly: wheeling in eases the tilt from the fit toward `CLOSE_PHI` (about 40 degrees above the floor) by
  `CLOSE_ZOOM` so faces read; wheeling out returns. A manual orbit or tilt owns the tilt until F. The slab fades as
  the camera dollies in. Tilt-shift focus edges are clipped to the panel sides so a yawed shot keeps every room sharp.
- Sharpness: `post.js` grade pass runs a contrast-adaptive sharpen (CAS, after AMD FidelityFX, MIT) before grading,
  stronger as the render scale drops. Dynamic resolution steps down only while the camera moves or a busy shift is
  shown, and undoes a camera-move step `DYN.settle` s after the camera rests.
- Draw merges: rooms of one floor kind share one material (tint from `uFloorTint[room]` via the room-light rects),
  all wall-top rails share `capMaterial` (vertex tint, per-room glow `uCapGlow`), the six Crew Desks screens are one
  draw (colour x strength in vertex colours), crew contact shadows are one instanced mesh (`blobInstance`).
- Idle life: the Foreman's quiet-office loop (axoanim: sip from his mug, shuffle papers, every 24 s), desk-screen
  screensavers on an empty floor, dust motes in lamp light (fx.js), pendant sway (decor.js), a lobby door light spill
  on spawn and a cheer hop with pastel paper on shift complete. In the Archive a worker at a shelf turns round to
  read (display only; the sim heading and footprint are unchanged).
- Known: draws on the busy floor read 206 to 228 (budget 210); the floor 6 s into rush hour mostly shows the crew
  queueing in the Archive.

WS2 (block view and exteriors):
- Far bank (`city.js` `layoutFar`, `buildFarGround`, `buildSkyline`): a street grid from the river to the haze (quay
  road, four rows of paved blocks with curbs, narrow streets) on ONE painted ground texture repainted per theme
  (streets, lane dashes, zebra crossings, two squares with lawns and a fountain; at night warm lamp pools and shop
  spill on the quay). Ground-floor shops facing the water are lit far more often. One grounded landmark (the ghost
  tower is gone). Street lamps are posts only; their pools are painted. Festoon bulbs along both quays (warm white,
  peach, pale blue, never the UI gold), more moored boats with string lights, day water sparkle (`uSpark`).
- Haze (`skyline.js`): starts at 34 / 36.5 m (was 24 / 26), counts less sideways, and the town takes scene fog only
  on the floor view (eased to 0 in the block view).
- Roof dioramas (`shell.js`): painted cream walkways, parapet lights, terracotta pots, a rooftop garden on Building 1,
  a pergola corner on Building 3, longer skylight strips.
- Budget: block view about 73 draws and 219k triangles (budget 220k, little room left). Night panel luminance 46.8
  (target 35 to 45).

## Merge of visual-masterpiece and code-pass (2026-12-15)
Both branches started from the round 4 README commit; `main`'s auto-resume model fix (`defaultModel()` in
server/index.js) is merged in too. How the overlapping parts were reconciled, so later work does not undo it:
- Particles: the round 7+ `fx.js` `Particles` (atlas, struct of arrays) is the only particle system; it now uploads
  only its live slots (`clearUpdateRanges` + `addUpdateRange` on position, rgba, aux, vel each frame). The old
  in-file `Particles` class of scene3d.js is gone. `setActive(true)` on the same floor calls `sparks.clear()` /
  `bits.clear()`; `simBurst` and `simAmbient` spawn nothing unless `this.active` (the 3D view is on screen).
- Camera: `resize()` refits with `fit(this.cam.flight ? 'retarget' : true)`; `flyTo` resets the spring velocities,
  then on 'retarget' mid-flight only moves `cam.t` (the wall-clock flight lerps toward it live).
- Quality: round 9 tiers and `watchPerf` (High / Balanced / Low / Auto, dynamic resolution) replace code pass 1's
  "average under 26 fps drops to low" check.
- Floor overlay: the round 10 layout pass stays (`ovItem`, `bubbleItem`); off-screen Foreman tag fades out with
  `setOp(tag, 0)`, his bubble is cleared. Code pass caches kept: `labelList`, `floatEls` + `dropFloaterEls()` (also
  resets `floaterEls`), `this.occ`, ring colour `P.ringC`, `LAMP` colours for screens (no colour string parsed per
  frame), `pointOnLoop(s, out)` for the cars. Shell beacons already cache their colours in shell.js.
- Skyline: the round 9 design stands (only the theme on screen keeps a texture; switching back repaints it).
- Blueprint `watchPerf`: a gap over 250 ms since the last measured frame starts a fresh window (also clears
  `prev`/`gap`), on top of round 6's stall rule.
- app.js: round 10 markup with the code pass behaviours: tool rows cache their HTML (`t._h`), worker stat tiles hold
  `<span data-kv>` numbers updated as text (the panel is rebuilt only when activity changes), "Full transcript" in
  the worker and Foreman Activity headers (`.sec-h.tx-sec`), crew cap slider via `crewSlider()` (label "Any" at 33),
  `refreshHall()` checks `sheetOpen($('hall'))`, single-key shortcuts return while the hall sheet is open,
  `askForemanToBuild` asks before dropping unsaved edits and closes with `hideSheet`.
- Chrome additions after the merge: `#btnCopyResult` is an icon + "Copy" (`.copy-ans`; shows "Copied" for 1.4 s) so
  the Main terminal head fits "Files changed" without wrapping (the session label truncates: `width: 0;
  min-width: 100%`); the answer card has an `Export shift` gold text link (`.export-link`, download icon); each Shift
  log row has an export icon button (`/api/jobs/:id/export?format=md`) in its hover actions; close buttons in the
  transcript, changes and insights sheets use the sprite `i-close` icon.
- Tests written against code-pass sources (`test/*-fixes-*.test.js`) follow the merged code: they stub `FX`,
  `THREE`, `icon`/`toolIcon` and test fx.js `Particles.update` on a hand-built pool (its constructor needs a
  browser). `npm test`: 229 tests, 227 pass, 2 todo (the known 6 s bound at 30/60 fps steps).
- Merged tour (1600 x 1000, angle GPU): floor 01 shot 233 draws / 271k triangles at about 37 fps, block 73 draws /
  219k, Blueprint about 56 fps, 0 console errors across the standard tour and a feature tour (limits, palette,
  shortcuts, transcript, inbox, problems, files changed, insights, replay chapters, day theme).

## Polish round 1 (2026-12-15)
WS3 (first impression and chrome):
- Floor veil: `#floorVeil` in `#floor` (index.html, style.css `.floor-veil`) covers the panel with a dusk gradient over
  a blurred still of the fitted idle floor (`assets/ui/floor-veil-night.webp` / `-day.webp`) and an "Opening the
  factory" chip until the 3D canvas has drawn. app.js `veilAfterFirstFrame()` (called in `boot` after `setView`) waits
  for `scene3d.renderer.info.render.frame > 0` plus two rAFs, then `liftVeil()` sets `data-state="out"` (400 ms fade)
  and removes it. Without a 3D floor, or on the Blueprint, it lifts at once; a 10 s cap stops it hanging. An inline
  head script in index.html sets `data-theme` from `factory.theme` (and `.boot-2d` from `factory.view`) before the
  first paint. The stills are baked by `cf-tools/scripts/p8-bake-ui.mjs <origin> <worktree> veil`; rebake them when
  the floor's default framing or look changes.
- Boot: `/api/state` is fetched while the 3D floor loads (it used to wait for it). Before either, the Factory select
  and the Folder field show their last-known values: `renderProfiles()` saves the option list as
  `factory.profileOpts`, boot saves `factory.defaultCwd`; with nothing saved the select shows Auto.
- portrait.js, never blank: a canvas is painted the moment `paintPortrait` is called. First-load looks ship as stills
  in `assets/ui/por-*.webp` (`PRESETS`, keyed morph|hat|face|foreman|wave|tier; exact `renderArt()` output, baked by
  `p8-bake-ui.mjs ... portraits`: rebake when axo3d.js or the portrait framing changes, or the swap shows a jump).
  Any other look gets `placeholder()`: its disc with a soft code-drawn axolotl silhouette (`silhouette()`). Each
  canvas carries `data-por` = `ph` | `preset` | `live`. The idle card's `.hero-fm` also has the still as a CSS
  background until `data-por` is set. index.html preloads the two Foreman stills.
- portrait.js queue: an IntersectionObserver marks canvases on screen; `nextJob()` picks on-screen looks first (at
  least two a frame, up to `ON_SCREEN_MS` 26 ms even on a slow frame), then other wanted looks (`BUDGET_MS` 9 ms, at
  least one), then prefetched looks (one a frame, only when nothing else rendered). Jobs whose canvases all left or
  changed look are dropped. `prefetchPortraits(specs)` queues looks with no canvas yet; app.js `prefetchHall()`
  (from `renderProfiles()`) prefetches every saved hire's 38 px sticker and the five template cards, so the Hiring
  hall opens fully painted during rush hour (measured: 0 unpainted hall avatars at open, both tabs).
- Placeholder sweep: the Foreman panel's tiles are Hires, Tool calls (his tools plus one Agent call per hire), Tokens
  and Cost ("demo" in a demo, "…" until usage arrives, else his share); the worker panel's Cost reads "demo" in a demo
  and "…" before usage, never a bare dash. The Crew head reads "5 working · 7 done", "12 working" or "12 clocked out"
  and is one line with an ellipsis (`#crewCount`), checked at 1280, 1600 and 1920 wide. Ghost slots are 72 px with
  38 px sleepers at 45 %. The status pill's dot is a beacon (`.pill i::after`, `--bc` per status, gold only for
  running) with tabular text. Factory icons shown large use the sprite's fill weight (`facIconBig()`, `i-<name>-fill`:
  the tile at 26 px, the Icon field at 24, its menu at 20). lab.html `?focus=foreman` hides the rest of the crew (a
  near-plane-cut head showed as a flat lavender disc).

WS1 (crew on the floor):
- Floor detail (`buildAxo(..., { detail: 'floor' })`, the default) draws a worker in 4 draws: one skinned skin draw
  (`floorSkinGeo`: body, limbs, tail, fins, head and both gill sets), one skinned matte draw (`parts.matte`: overalls
  or waistcoat, hat cloth, Foreman headset, clipboard, velvet crown cap; `VC.floorMatte`), the eyes (`parts.face`) and
  the ink (`parts.ink`). The head and the hat group each get a Bone (indices 11 and 12, after the gill bones), so head
  looks, nods and hat moves still carry them; the joint contract, `setFace`, `setEyes`, `setMood` and `setGills` are
  unchanged. Gold (the crown), the party paper and the antenna light stay their own meshes. Foreman: skin, matte, gold
  crown, eyes, ink (+ scene3d's mug) = 6. 'high' detail (portrait.js, lab.html, animlab.html) is the old build.
- Gills in the skin draw sample one texel of the clay map that is exactly the body colour (`GILL_UV` = u 0.75, v 0.45,
  the plain band clear of the belly patch and speckles); their vertex colour is the wanted colour divided by it (x 1.12
  for the lost faint gill glow). If `clayTexture()` changes its gradient stops, move `GILL_UV`. `merge()` keeps an
  already skinned piece's own bone indices and weights when the item gives no `b` / `w`.
- Outline: `AXO_LOOK.outline` (vec4 rgb + strength) and `AXO_LOOK.edge` (band in 1 - n.v) drive a soft silhouette band
  on the floor-detail skin and matte only (`addOutline`; separate floor materials, so portraits never get it).
  scene3d.js sets it per theme from `CREW_OUTLINE` (night `#1b1730` at 0.6, day `#6b5a48` at 0.45).
- axoanim.js open side: standing still, a worker whose heading points away from +z (the floor's south, the default
  camera side; a fixed direction, nothing reads the camera) turns the root up to `SHOW_ROOT` (0.9 rad) toward +z and
  the head up to `SHOW_HEAD` (0.44 rad) more, so the face reads three-quarter at the station. Headings within
  `SHOW_FREE` (0.3 rad) of +z get nothing. Eased in on a critically damped spring (about 0.4 s) after arrival, out
  fast once a walk is planned or starts; facing nearly straight north keeps its seeded side (`A.showSide`). Display
  only: `A.turn` = the Archive reading turn + the open-side turn; scene3d adds it to `w.face` for the root; the sim
  heading, footprint and PROPS are untouched.
- Dynamic resolution (`watchPerf`, `DYN`): a still camera always draws at 100 %, back within `DYN.settle` (1.5 s) of
  coming to rest; a busy shift alone never lowers it. While the camera moves: 85 % after 2 s over 20 ms, 72 % only
  after `DYN.deepAfter` (4 s) under 24 fps (`DYN.deepMs`).
- Crowds: `CROWD_MIN` (4) or more standing in one room fold their name chips into one room chip (`crowdRooms()`,
  `crowdChips()`, `.f3-tag.crowd`): up to three 16 px portraits (portrait.js `paintPortrait`), the room name and
  "· 6 reading" (`CROWD_VERB`). The selected or hovered worker keeps their own chip. A crowded room shows one speech
  bubble at a time (the selected worker's always).
- Head puffs: Archive pages and Engine puffs near a head are capped at `HEAD_PUFFS` (2) live a room (`headPuff()`) and
  spawn above and behind the head (north, away from the open side), never over a face.

WS2 (block view postcard; no new asset files):
- Far bank (`city.js` `layoutFar`, `buildSkyline`, `paintFar`): each pad is built plot by plot, first along its south
  street, then the gaps along its north street, from six kinds (`TYPES`: terrace, villa, shop, flats, works, tree
  clump; weights by row, footprint and height ranges in metres, a storey is 0.36 m): terraces gabled with chimneys,
  hipped villas set back behind a front garden bush or tree, flat-roofed shops with a canvas awning (`awnA/B/C`
  instance rows), 3 to 4 storey flats (full pad depth, set-back top or L), low gabled works. Each has its own
  set-back, wall tint and roof colour (never the neighbour's; `s.tint`, `s.roofC`), and no two side by side share
  both width and height. Heights step down with the haze distance (`hk`, 27 to 39 m), and buildings now carry on to
  BACKDROP - 0.7, so the town sinks into the backdrop with no last-row line. Pads behind the pavement ring are painted
  as back gardens (`yard`). Roof colours: terracotta, slate blue, sage, cream (`roofs[3]`), plum grey.
- `F.avenue`: one diagonal avenue from the quay road (x = centre + 4.2) off to the north-east at 0.62 rad, painted
  into the far ground (curbs, asphalt, dashes) and lined with trees; no building stands on it (`offAv`). `F.pads[].square`
  (pad 1,2) is a tree square (striped lawn, crossing gravel paths, clumps of trees); pad 0,4 keeps the fountain plaza.
- Far trees: `this.farTrees`, one instanced set of a cheap two-blob tree (`treeGeometry('far')`, BLOB_LO 6 x 4,
  84 triangles), hidden in the floor view with the far blocks. Near trees use BLOB 7 x 4 (was 7 x 5).
- Far blocks use `softPrism()` (38 triangles: chamfered vertical corners and a chamfered top edge, flat shaded, no
  bottom) instead of the 60-triangle bevelled slab. Far street lamp posts only along the quay (pools everywhere).
- Floor view: the lane marks are hidden too (`applyView`): from the floor camera the ring road's centre dashes were a
  lone white '/' at the panel's top-left corner.
- Haze: `uHazeB` starts at 31.5 / 33 m (night / day; was 34 / 36.5), ends at BACKDROP - 0.4.
- Night level (panel 35 to 45): ground `#22202c`, road `#1d1b27`, sidewalk `#34313f`, curb `#433e4c`, grass
  `#36513f`, park paths `#625b6b` / `#7a7166`, houseMul `#a8a5b8`, lamp pool cookies 0.21 (was 0.25), far ground lamp
  pools 0.88 (was 1.1); shell night decks a shade deeper (roof0 `#594f5e`, roof1 `#6f675d`, roof2 `#6a7c6f`); skyline
  night sky gradient a shade deeper and the peach horizon glow 0.24 (was 0.3). ART_BIBLE section 3's night ground
  row now reads `#22202c` (was `#24222f`).
- Measured (1600 x 1000, headless, standard tour): block view 74 draws at night, 69 by day, 217.8k triangles (city
  about 127k); floor-view city 51.5k triangles (setView('floor', 0)); 3D panel mean luminance 44.5 night, 144.7 day
  (whole screenshot 37.6 night, 191.9 day: the cream UI columns hold the day page above 165).
- Houses: Kenney houseF (about 650 triangles) is one house in five, houseA and houseJ (about 390) two in five each.
- Parks (`buildParks`): stronger mown stripes; the north park has a bandstand (stone plinth, eight posts, a scalloped
  terracotta roof, a warm lamp under it at night, four benches round it), the south park a playground (sand pit,
  slide, swings, seesaw, climbing dome, two benches); trees in five clumps of three to five per park. Still one
  `parkMesh` draw plus the lawn.
- `skyline.js`: the night sky a shade deeper; by day the blue-grey band over the photo's horizon is 3.6 m (was 2.4)
  with a softer curve; the near silhouette layer is smaller and closer set (0.45 to 1.3 m, 16 to 44 px) and less
  hazed by day, so the 3D back rows carry on in paint.
- Roofs (`shell.js`): Building 2's deck is a light sand gravel (`roof1`, was brown) with a terracotta monitor roof
  (`saw1`); the monitor is taller (0.8 m) and its south slope has five skylights (roof glass, warm at night) with cream
  curbs; three big condensers with twin fans under cream guards (`acBig`, `fanRing`) replace four small AC units;
  planter beds down the west edge (`bedZ`) and pots along the middle walkway. Building 3's vaults carry a baked
  light-crest / dark-valley shade and nine cream ribs (were seven, roof-coloured). Idle roof glass glows at 0.3 (was
  0.14), the greenhouse at 0.66 (was 0.5). Same draws per shell (all in body / metal); small parts still drop at
  farCount.
- README media refreshed at the end of polish round 1 (same scripts, `?showFolder=~/projects/demo`): demo.gif 0.55 MB,
  buildings.gif 1.83 MB (quality 55), replay.gif 0.55 MB, 3.0 MB in all; every still re-encoded.

WS4 (rush hour staging and floor-world polish):
- `server/demo.js` rush hour opening: only three workers read the incident brief (4 s hold); everyone else starts in
  their own room (Grep in the Archive, Bash in the Engine, WebFetch/WebSearch in the Radio Room, an MCP call at the
  Switchboard, TodoWrite in Planning, Edit in Assembly). Hires are 0.8 s apart (was 0.32 s) with a short walk-in.
  The background test run's two Bash calls take 9 s and 18 s, so the shift lasts about 85 s (was 64 s); the replay
  marks test that merges the 11 hires into one tick depends on that. "stress" in the prompt brings back the old
  opening (all 11 read the brief for 11 s, still 0 squeezes). Still seeded and repeatable.
- `public/decor.js`: Planning gets a walnut inlay band inside its walls, a two-tone parquet square under the table and
  a runner from the door; Assembly a border band and a two-tone tile walkway. 0 extra draws, no footprint changes.
- Static floor world: 120 meshes / 160 draws down to 92 / 133 on the idle floor.
- Lobby street-door frame (scene3d.js `buildLobby` and its basic fallback): walnut `#8a6a50`, matte (was metallic
  gold `#d9b25f`, which read as a stray gold A-frame; gold belongs to the UI).

Integrated polish round 1 tour (1600 x 1000, angle GPU, headless): floor 01 shot about 185 draws / 274k triangles
(budget 250k missed: crew 48k, interior and decor about 102k, city about 50k), shot 13 about 138 draws / 231k, block
74 draws / 218k, 0 console errors across the standard tour and a day-theme first load. Open from WS1: at 6 s into
rush hour most of the crew is still walking the corridor seen from above, so only 3 to 4 of 11 show an eye in 01;
the open-side turn can exceed 50 degrees (up to about 115) for workers facing well away from the camera side.
`server.test.js` "the server picks the no-claude stub" can flake on a slow machine (reads startup stdout); rerun.

## Polish round 2 (2026-12-15)
Goal: lift the critic's 6/10 toward 8. Four workstreams: characters that read (WS1), the floor camera, night grade,
overlay and perf (WS2), the block view postcard (WS3), first load, chrome and copy (WS4).

WS1 (characters, not hats):
- Crew Desks flipped (`sim.js`): one row of 6 desks along the SOUTH wall (`DESK_COLS` 480 to 980 step 100, `DESKS` y
  580), the worker spot `y - 32` = 548 facing due south (+z); `DESK_SPARE` 8 places along the north wall at y 460
  facing south (14 places in all, was 15); `DESK_AISLE_Y` 504. 2D PROPS desk row spans 578 to 604.
- Facing pass: Archive, Radio (antenna) and Engine spots face straight south; Radio spots at y 150 / 252; Planning
  spots face south; the workbench back pair at y 962; the inbox faces south; the lobby break spot at (316, 544).
  Audit: 50 of 61 standing spots (82 %) within 50 degrees of +z (`test/sim.test.js` "most standing spots face the open
  side", at least 80 %, and "Crew Desks faces the camera").
- Crew scale on the floor (`axoanim.js`, floor only, `simNow != null`; lab and animlab unchanged): `FLOOR_SCALE` 1.28
  for workers, `FOREMAN_FLOOR_SCALE` 1.15 on top of scene3d's 1.55. 1.28 is the largest that does not clip desks, door
  frames or walls; the median worker is about 20 to 22 px tall in the 01 shot (the 28 px target is not met at the
  whole-building fit).
- Open-side turn capped: `SHOW_ROOT` 0.87 rad (50 degrees), `SHOW_FREE` 0.15, aimed at `OPEN_HEADING` 0.56 rad (a fixed
  constant equal to scene3d's `HERO_THETA`). Archive readers face the camera and turn to the shelf for about 2.5 s
  every 36 s. On the floor 'focus' shows as neutral; standing heads lift (`headX * 0.35 - FLOOR_CHIN`, 0.08) so eyes
  and smile read under the hat brim.
- `axo3d.js` `FACE_FLOOR` (floor LOD only): eyes and mouth x1.15, line x1.2, blush 0.8 alpha at x1.12 size,
  catch-lights x1.25, darker floor ink (`#3a1a26`, lines `#26141c`). 'high' detail is untouched.
- `server/demo.js` rush hour (not "stress"): first step held 6.5 s + (i % 4) x 0.4 s, no thinking pause before the
  first tool, hires 0.75 s apart with the last five 0.3 s after the sixth. Still seeded. Measured at +6 s: 8 to 9 of
  11 at a station or desk over seeds 1, 2, 3, 7, 9, 42, 0 squeezes; the replay marks still merge the 11 hires.
- Blueprint: `deskPlan(i)` draws desks from `DESKS` / PROPS; "Clocking out" bubbles fold into one "N clocking out"
  balloon over the leaver nearest the lobby door.

WS2 (floor camera, night grade, overlay, floor perf):
- Floor fit (`scene3d.js` `fit()`, `fitPoints()`, `frameDiorama()`): a composed diorama of the whole building. Yaw
  `HERO_THETA` 0.56 rad (32 degrees), tilt `heroPhi(aspect)` 0.61 to 0.72 rad from vertical (55 to 49 degrees above
  the floor). The perimeter wall's outer corners, the rooms' corners and every room label stay `FIT_MARGIN` (24) px
  inside the live panel, under the top controls (`FIT_TOP` / `FIT_TOP_NARROW`, at least 8 % of the height), centred;
  the fit reads the panel size every time (WS4's wider grid needs nothing from it). `frameHero`, `HERO_KEEP`,
  `HERO_ALL` and `SPOTS_X/Y` are gone; `heroSlide` stays with its range zeroed at the fit.
- Canvas edge feather: overlay.css masks `#canvas3d` with two 24 px linear gradients (`mask-composite: intersect`).
- Close-up: wheeling in still eases to `CLOSE_PHI` (40 degrees above the floor); the floor tilt-shift is fully off
  past 0.9 x the fitted distance (`updateTilt`).
- Night grade (`THEMES.night`, post.js): lift 0.1 (was 0.32), contrast 1.38 about a pivot of 0.45 (new `uPivot`,
  `setLook({ pivot })`, default 0.5), saturation 1.12 (was 1.04), bloom 0.4 / 0.45 / threshold 1.0 (was 0.65 / 0.9),
  hemi 0.5 (was 0.88; ground `#17142a`, sky `#8e9ad8`), room lamps 4.7 (was 3.8), slab `#463d52` (was `#4e445a`),
  walkway `#5c5066` (was `#675a6f`). AgX stays. Floor-view fog starts at least `cam.r + 11` m. High glow 5 levels.
- Overlay (`renderOverlay`): floaters are never free text (`renderFloaters`, `floatLook`, `FLOAT_LIFE` 0.9 s): an
  opaque chip with an icon in the worker colour and one word (Ticket, Report in, Sub-hire) or an icon puff, placed by
  the layout at low priority so it never covers a label, tag or bubble. `placeTags()` folds three or more touching
  name tags into one group chip (`.f3-tag.crowd.fold`, "Echo, Rook +2"); `tagHidden()` hides a tag whose head is
  behind a wall (`this.wallBoxes`, per-room Box3 from `buildRoom`) or whose model is not drawn; anchors follow the
  drawn size (head at `(0.62 x scale + 0.05) m`). Speech bubbles sit above and right of the head (`BUBBLE_SIDE` 18 px).
  Radio Room wave rings fade 30 px inside the walls (`stations.js` `clipToRoom`).
- Perf: walls and perimeter one bevel step (`seg: 1`), rails as open 10-sided cylinders with 10 x 3 knobs, tubes
  120 x 8, decor cylinders x 0.6 segments, rounded boxes only from 12 cm, pendant shades 14 segments. Closed
  neighbour shells are tested by their own bounds (`sh.ownBox`) against the feathered screen (`boxOnScreen`).
  interior.glb 25.9k to 16.9k triangles (484 to 401 KB), stations.glb 34.7k to 18.0k (317 to 224 KB), re-simplified
  from themselves; node transforms and footprints unchanged.
- Block fly-out: the open floor hides the moment its lid starts closing (`updateShells`), so no frame draws both.
- Crew Desks lamp pools (decor.js) at `DESKS[1|3|5].x`, y 556.

WS3 (block view postcard; no new asset files):
- Near town (`city.js` `layoutNear()`, `buildNearGround()`, `paintNear()`, `buildNearTown(villas)`): a residential
  street grid south, west and east of the block (`this.nearTown`). East-west streets every 8.2 m (`NP`) from `laneZ`
  (the lamp-lit main lane), cross streets every 12.6 m; terrace rows of 2 to 4.6 m segments, bungalow / two / three
  storeys (0.66 / 1.0 / 1.38 m), gabled or hipped (`nearRoofs`), chimneys, `homeTints` per theme, hedges and street
  trees on the main lane, parked cars (`parked`). Rows narrow to a wedge south of cz + 24. About 20 % of window pairs
  lit. Ground: three painted quads round the clear rect (colour canvas plus a half-size emissive canvas for night lamp
  pools), contact shade round every house. Lane lamps every 4.1 m, staggered. The Kenney flank and south houses and
  `fallbackHouses` are gone (`houseSlots` is empty); city.glb's houses now only feed the cars.
- Haze: lights carry through it (`totalEmissiveRadiance * hzK * 0.7`, off in the last 18 %), so the far bank's back
  rows glimmer at night. `uHazeB` 35 / 37.5 m (night / day) to BACKDROP - 0.1, `uHazeL` 37 / 38.5, `HAZE_LAT` 0.68.
- Floor view culls nearBlocks, nearRoofs and parked (`applyView`).
- `shell.js`: Building 1 a true five-tooth sawtooth with lit glazing on the leaning faces, mullions, ridge cap, cream
  gable trim, dark valley gutters and baked AO per tooth; Building 2's monitor 1.0 m with a baked shadow, a blotchy
  gravel deck (`aPat` 5), lit parapet coping at night, condensers with shadowed fan wells (`fanWell`); Building 3 a
  stronger vault crest. Beacon halo 3.8 m at 0.75 (was 5.4 at 1.5).
- `skyline.js`: night fbm wisp clouds (`skN`, `skF`, `uWisp`, `uHorV`), cool lavender above and a muted peach
  underside, masked off the moon, stars dimmed under them; more lit windows (0.12 / 0.18 / 0.24). Day: the painted
  skyline as a pastel town (tintMix 0.38), the photo blending from 0.2 to 2.6 m, an alpha haze ramp over 3.2 m and the
  blue-grey overlay over 3.4 m at 0.4.

WS4 (first load, chrome and copy, wider floor, docs):
- Layout (style.css `.grid`): columns 324 / 1fr / 284 px with 12 px gutters (340 / 300 from 1760 px, 316 / 276 at
  1500 px and below). Floor panel: 944 px at 1600 x 1000 (was 872), 1232 at 1920 x 1080. At 1366 px and below (down
  to 1101) the Crew column is an 84 px rail (panels.css "crew rail": `.crew:not(.open):not(:hover):not(:has(.detail:not(.hidden)))`
  nests the rail rules): the word Crew, the station bar, 36 px portraits whose status pip is the canvas's own
  (`canvas.av[data-st]`), the problems pill as a dot. Hover, a touch tap (app.js adds `.open`, a tap outside removes
  it) or an open worker or Foreman panel turns `.crew` into a 300 px absolute overlay sheet (`.grid` is
  `position: relative`); the grid track stays 84 px, so the floor panel never resizes (832 px at 1280 x 800, 918 at
  1366 x 768). The camera fit reads the live panel size; nothing here hardcodes it.
- Idle invitation moved off the floor into the Main terminal's empty state (`#welcome`, top-aligned, `container:
  welcome / size`): `.wl-hero` (the waving Foreman `#emptyForeman` canvas `.av.hero-fm` with `data-bare/data-wave`,
  the shift chip, the greeting, "The floor is quiet. What should the crew build?"; flex-grows up to 186 px),
  `.wl-actions` (`#btnDemo2` lavender `.soft`, `#btnFocusPrompt` ghost, one row), `#emptyTry` sample orders, `.wl-how`
  (third line `.wl-how3` only when the column is 570 px or taller; the list drops under 430, the long sample order
  under 300). `justify-content: space-between` shares out what is left after the hero hits its cap: measured gaps
  are at most 36 px at 1280 x 800, 1366 x 768, 1600 x 1000 and 1920 x 1080. The floor keeps only `#empty`, now one
  slim chip `#btnQuietDemo` ("Quiet floor" + lavender "Watch a demo", 34 px, bottom-centre over the street; hidden in
  the Blueprint and during a replay). `#btnDemo` (composer) is unchanged; the three demo buttons disable together.
- Greeting (`greeting(day, hour)`): follows the theme chip. Day shift: "Morning." before noon, else
  "Afternoon."; Night shift: "Evening." from 4 am to 10 pm, else "Late one tonight.". Repainted every minute and on
  `setTheme`.
- Empty Crew (`CREW_GHOSTS`): `.nap`, the three sleepers (`data-face="sleep"`, S stills) dozing on a soft oval rug
  (`.nap-rug`, stitched ring) with CSS z marks (`.nap-z i`, `@keyframes nap-z`), then "The crew is off the clock" and
  one line. No placeholder bars.
- Shift-complete toast: `shiftDone()` no longer fires on `job.result` (that plays `whoosh` + `chord` only; an error
  result still toasts at once). On `job.end` done it waits (400 ms poll, 60 s cap, cancelled if another shift is
  viewed) until `onFloor(viewed building)` is 0, then shows. The `#toast` is a slim in-flow banner at the top of the
  composer (30 px portrait, one line), so it never covers a terminal card; auto-hides after 6 s.
- Live feed: `ticker()` keeps three lines at most (a fourth, display:none line that had not faded yet kept the
  "Live feed" card on screen with nothing in it).
- Main terminal head: `.terminal` is `container: term / inline-size`; under 360 px Copy is icon only; the title div
  keeps 108 px and `.ch-acts` wraps under it if it still does not fit (`flex-wrap`), so the Files changed pill never
  overlaps the title.
- Folder display: `tildify()` shows the home folder as `~` in `#optCwd` (via `markCwd()`), the `#cwdList` options and
  the factory `#pfCwd` value and placeholder; `expandHome()` (in `realCwd()` and the factory read) restores the real
  path before it is stored or sent. `HOME_RE` knows `X:\Users\<name>`, `/Users/<name>`, `/home/<name>`.
- Hiring hall: `facTile()` gives the built-in General factory (`builtinStack()`: id `general`, no saved crew, stock
  icon) the Foreman plus two built-in looks (`BUILTIN_LOOKS`); its Icon field shows the same tile at 78 % until another
  icon is picked. A tab click moves the highlight at once and builds the tab body a frame later
  (rAF + setTimeout), so a slow hero render never delays the highlight (correct in a shot 250 ms after the click).
- index.html no longer preloads `por-foreman-M.webp` (the welcome uses the waving L still).

WS4 addendum: on tall terminals (welcome container 550 px or more, 1920x1080) the hero grows to 260 px with a 156 px
Foreman and the steps spread, so no gap in the terminal invitation tops 40 px (measured 36 at 1920x1080, 29 at
1600x1000, 24 at 1280x800).

Budgets and numbers after round 2: the README media were remade at the end of the round (demo.gif 0.8 MB,
buildings.gif 4.2 MB, replay.gif 1.0 MB, stills 47 to 279 KB) and the first-load stills rebaked (veils 10 / 13 KB);
`npm test` 231 tests. See each workstream for measured fps, draws and triangles; the ART_BIBLE section 9a budgets are unchanged
except High glow (5 levels).

Integration (polish round 2): `THEMES.night.blockPost` ({ lift 0.32, contrast 1.16 }) is a softer blue-hour grade for
the block view only; `updateTilt()` blends the grade's lift and contrast from `T.post` toward it by `tiltAmt` (the
block tilt-shift ease), so the floor keeps WS2's crisp grade and the postcard sits back inside its night level
(3D panel mean luminance 37.3 idle at 1600 x 1000, was 31.5 to 34 with the floor grade). Integrated standard tour
(1600 x 1000, angle GPU, headless): 16 shots, 0 console errors; `npm test` 231 tests, 229 pass, 2 todo.

## Polish round 3 (2026-12-18)
Goal: lift both judges' 7/10 toward 7.5 and 8. Round 3's builders hit a usage limit mid-work (their edits were kept as
one WIP commit); a finishing round completed each workstream.

WS1 (floor hero; from its notes):
- Floor fit (scene3d.js): `HERO_THETA` = axoanim `OPEN_HEADING` 0.38 rad (22 degrees off axis, was 32); `heroPhi(aspect)`
  0.66 to 0.74 rad from vertical (52 to 48 degrees above the floor). The fit may crop the slab's two short ends by
  `fitCrop(aspect)` m (3.8 on a squarish panel down to 2.2 on wide ones; `fitPoints(l, crop)`), `FIT_MARGIN` 18 px
  (was 24). Room labels whose anchor is on the panel slide in from the edge instead of hiding. Slab coverage
  (`scene3d.slabProbe().frac`) about 64 % at 1280x800, 1600x1000 and 1920x1080 (was about 50 %).
  `scene3d.tune = { phi, theta, top, margin, crop }` overrides the fit for experiments (null in production).
- Crew: `CREW_K` 1.08 (floor display scale); floor-detail brimmed hats `FLOOR_HAT` 0.78 and tilted back a further
  0.14 rad (axo3d.js); 'high' detail (lab, portraits) unchanged. Median worker about 36 px at the 1600x1000 fit.
- Facing: standing still, a worker turns the root up to `SHOW_ROOT` 1.22 rad (70 degrees) toward the fixed
  `OPEN_HEADING` and the head up to `SHOW_HEAD` 0.6 rad more; nothing reads the live camera. sim.js face angles were
  not changed (rotating the switchboard and workbench spots breaks the PROPS footprint test).
- Honest pills: `occludedFrac(w, rs)` raycasts five head points against `wallBoxes` every third frame per worker; over
  `OCC_HIDE` 0.6 the worker gets no chip and no bubble, nor does a worker whose head is above the panel top. Room labels
  outrank every chip (priority 1e7). All floor chips hide in the block view and from the moment the camera heads out.
- Block camera: tilt searched in `BLOCK_PHI` 0.733 to 0.908 rad (48 to 38 degrees above the ground); the frame keeps
  the south lane's far kerb (`city.laneZ`).
- fx.js `doorSpill`: one small warm amber pool (0.95 m, alpha 0.2, 0.6 s), at most one alive (`DOOR_GAP`); the spawn
  ring uses `DOOR_RING` (`#e9b585`, 0.32).
- `prewarm()`: `renderer.compileAsync(scene, camera)` once at the start of the arrival flight.
- Probes: `window.factory.scene3d.crewProbe()` -> { n, median, facing, crew: [...] }; `slabProbe()` -> { frac, theta,
  phi, elevDeg, r }. Numbers (1600x1000, headless, contended GPU): floor 01 shot 156 to 167 draws / 192k to 198k
  triangles; block 72 draws.

WS2 (block view; `city.js`, `shell.js`, `skyline.js`): the far bank gained hero buildings from Kenney's City Kit
(`assets/p8-2/far.glb`, CC0, eight buildings merged into the landmark mesh by `useFarHeroes()`) inside a lot-based far
town (`buildFarTown`: terrace, corner, court, civic, market, villas, flats, green and hero lots). See the code
comments in city.js for the lot kinds.
- Far bank grid (`layoutFar`): turned 0.11 rad and bowed (rows are arcs round a centre 300 m north, `F.gridAt`,
  `F.frame`); lots are 1 x 1, 2 x 1 or 1 x 2 cells, one typology each, never the same as a lot they touch (0 of 31 at
  seed 2027). No diagonal avenue. The quay wedge is a garden with a terrace row where deeper than 2.5 m; corner and hero
  lots get a short `backRow` terrace. Lots run to the backdrop (BACKDROP + 2.2), trees stop at BACKDROP - 2.6, bushes
  at BACKDROP - 4; hazed back rows (`plain`) have wider houses and no chimneys.
- Heroes: six of far.glb's models are placed (heroA, heroSb, heroE, heroSd, heroC, heroSg; a 2 x 1 lot takes two),
  baked into the landmark draw (`useFarHeroes`, `paintHeroes`): 0 extra draws, about 900 triangles each. `heroH` (a
  glass tower) is not placed: it read as a black slab (drop it in a later rebake).
- Day haze: `uHazeB` 36.6 m to BACKDROP - 0.1 and a shared cap `uHazeMax` (night 1, day 0.72), so the back streets still
  read; skyline.js by day continues the nearest painted row below the horizon (feet fade to 60 % haze), `tintMix` 0.44,
  lighter painted haze. No flat milky band between the 3D town and the painted skyline.
- Lamps: street lamp pools (`cookieMat`) MULTIPLY the ground (CustomBlending dst x (1 + src)), at most about 1.25x the
  paving under them; ellipses along their street, at most 1.5 x 0.85 m. Shell dock and street-door lantern pools are
  retired (`pool.visible` false, also in `setTheme`, which used to turn them back on at night: the orange discs).
- Landmark tower windows 0.34 / 0.26, clock 0.42 (under the bloom knee). post.js: day vignette eases toward warm grey
  (`uVigTone`), never white; FXAA (simplified 3.11, `uFxaa`, whenever post runs) before CAS, which backs off on edges.
- Triangle cuts: deck AO grid 0.45 m (1840 triangles a deck, was 4200), porthole rims 48, boat windows and cabins
  simpler, far tree crowns `BLOB_LO` 5 x 4. Block view at 1600 x 1000 rush: about 69 draws / 199k triangles.

WS4 (perf diet):
- decor.js: pendant shades, lips and cords are one mesh (cords fade upward); round rugs are only their top face. Decor
  is 7 draws / about 26k triangles. interior.js and stations.js share one material per plain colour so each merges into
  one draw; every moving station part is one mesh. interior.glb simplified again (16.9k to 13.8k triangles, meshopt,
  error 0.06). stations.glb stays at its round-2 version: any simplification erases the small props.
- textures.js: on Balanced, roughness maps are replaced by a 1 x 1 texture of the map's average value.
- Rush hour, High, full tree: 164 draws, about 202k triangles (round 2: about 190+ draws). GPU time did NOT move
  (about 30 ms both ways): the floor is fill bound and the post stack is about half the GPU frame. A cheaper Balanced
  needs a cheaper post path (lower aoDiv, half-res bloom, or no AO on Balanced). Auto on this iGPU starts Balanced.

WS3 (chrome, the gold diet, empty and early states, Foreman panel spike):
- Gold diet (style.css tokens): `--accent` (night `#b4a8f4`, day `#6e62b8`, `--accent-glow`, `--on-accent`) replaces
  `--gold` for every selection, focus ring, toggle, tab, chip outline, checkbox, slider focus and link in style.css,
  panels.css, overlay.css and the add-on modules (attention.js inbox badge and switch, guard.js, problems.js; the
  problems pill's warning dot is `--peach`). `--live` (`#f3b48a` / `#e0915e`) is the running status (status pill,
  building chip dot, crew pips, live tabs, `.st.working`). Gold stays on the logo crown, `.primary` (Start shift on an
  idle composer, Save factory in the hall) and the replay answer tick. `renderStatus()`: while a shift is open
  `#btnSend` is a ghost "New shift" (a demo alongside) or a lavender `.soft` "Send" (follow-up to a real shift).
  overlay.css maps the gold room tint (`#e2bd6a` / `#e6c27a` written inline by the scene for the Foreman's Office and
  the Shipping Dock) to peach cream on room-label dots, bubbles and ticker dots. Focus rings only on `:focus-visible`;
  view segments and building chips blur after a mouse click. Day `.primary` shadow is neutral (its gold glow counted
  as extra gold).
- Sheets: `.sheet` backdrop is a 62 % dusk scrim with a 6 px blur and 0.35 saturation (day: warm 34 % scrim); the 3D
  overlay labels and the ticker are `visibility: hidden` while any `body > .sheet` is open; `.hall-edit` has the same
  opaque surface as the Saved crew cards.
- Main terminal live card (`#liveCard` under `#log` in index.html; app.js `renderLiveCard()` from `renderPanels`):
  shown while a shift is on screen. Foreman M portrait, a title ("Directing n workers", "Writing the answer", "Shift
  complete", "Paused for the usage limit", ...), up to three counts (tool calls only join a shorter line), the crew's
  faces (`.lc-crew`, container query: hidden under 118 px, larger over 200 px) and `.lc-strip` (one segment per worker,
  done first). It also prewarms each crew look's L banner (`prewarmPortraits`). panels.css: `.terminal > .live-card`
  is `flex: 1 0 84px`; with it shown `#log` is `flex: 0 1 auto`, so the log keeps its content height and the card
  takes what is left (measured terminal gaps 12 to 29 px).
- Log pinning: `#log` no longer uses `scroll-behavior: smooth` (a smooth scroll in flight read as "scrolled back" and
  the log stopped following; the answer ended below the fold, at 1280x800 the log stayed on its first line). A
  ResizeObserver and a subtree MutationObserver keep it on the newest entry while `logPinned`; only the owner's own
  scroll (wheel, touch, pointer, key within 800 ms) unpins it, reaching the bottom pins it again. `updateFold()` (on
  scroll and from those observers, no longer from every `renderPanels`) sets `.more-below` (30 px fade at the foot)
  and `.more-above` (26 px fade at the top).
- Live feed (`ticker()`, `syncTicker()`): `.ticker.one` is a single-line pill (heading and row side by side),
  `.ticker.none` hides it; a fading row folds away (removed at 5.6 s).
- Done banner (`.toast .tt`): two lines (duration, then reports and tool calls), wraps, never an ellipsis; checked at
  1280x800 and 1600x1000.
- Veil (`#floorVeil`): a CSS dusk title moment (indigo sky, lavender and peach horizon glows, eight painted stars at
  night; cream sky by day), `.fv-word` "Lotlworks" in Fraunces at 44 px in `--text`, the shift chip with the moon
  or sun sprite; no blur. `liftVeil()` sets `data-state="out"`: the title lifts 10 px and the veil fades over 700 ms,
  removed at 900 ms. `assets/ui/floor-veil-*.webp` are no longer used (kept on disk; safe to delete with the bake step).
- Portraits (portrait.js): a stand-in is the look's own 2D figure (`sketch()`: scene2d `drawAxoPreview` in its real
  colours, cached per look and tier; `silhouette()` only if it throws). At most one 3D render a frame (`loop`). The
  shared buffer only grows (`fitBuffer`: a resize stalled the GPU) and each render reads its top-left corner
  (`copyOut`). `prewarmPortraits(specs)` renders looks in idle time (12 ms or more left); `urgent: true` goes first and
  runs after 1.5 s even if the page never idles. `portraitHooks(canvas, spec)` lets `paintAvatars` read every
  canvas's size and CSS hooks before painting any (painting resizes a canvas, so interleaved reads forced one layout
  per portrait). `portraitStats().recent` lists the last six looks rendered with their cost.
- Foreman panel spike: app.js boot asks for the Foreman's L banner (`urgent`) at +3.2 s, and at +3.6 s
  `prewarmFloorPrograms()` runs `compileAsync` for the post stack's scene target (`post.sceneRT`; a program compiled
  for the canvas is a different variant), then `drawHiddenOnce()` draws every hidden part (selection rings, block-only
  meshes) into one scissored pixel of that target: ANGLE on Direct3D 11 builds a draw's real shader only at its first
  draw. Measured (headless, CPU at 100 % from other sessions, so frame times are inflated): baseline c2c092a opening
  the panel produced a 861 ms long task next to 57 to 180 ms floor frames; now the worst frame in the second after the
  click is 150 to 234 ms next to floor frames of 100 to 150 ms, with the click handler itself 3 to 17 ms and no shader
  compile in the profile. The 120 ms target was not provable on this machine.
- Measuring tour (local cf-tools folder, `p9b3/run.mjs`, shoot.mjs steps plus gold count, hall diff, portraits, gap,
  feed, segment, toast and Foreman cost checks): night and day standard tours, done banner at 1280 and 1600, 0 console
  errors. Gold in chrome (hue 35 to 50, saturation over 45 %, area over 40 px, outside the logo, the 3D canvas and
  portraits) at most 1 per shot in the app (the lab page shows 2); the remaining hits are character colours (a yellow
  worker's name-tag dot).

## Polish round 4 (2026-12-19)
Goal: lift both judges' 7.5 (52cd31d) toward 8. Four builders worked side by side in one worktree; a permanent Lobby
character, Danielle, is being built in the live checkout at the same time, so this round made no change to the Lobby
layout, its props or break spots, renamed nothing exported from sim.js / axo3d.js / axoanim.js, and kept the
look / hat / portrait plumbing table-driven (additive only).

WS1 (crew read as axolotls, walkers too; axoanim.js, axo3d.js; from its notes):
- Walking (floor only): the root stays on the path heading; the chest yaws up to `WALK_CHEST` 0.3 rad and the head up
  to `WALK_HEAD` 0.9 rad toward `OPEN_HEADING`, chin up `WALK_CHIN` 0.12, eased in over `WALK_EASE` 0.2 s (0.08 s out).
  Walking away (heading 2.3 rad or more from it, `WALK_AWAY`) holds `WALK_AWAY_BASE` 0.3 rad and glances back by
  `GLANCE` 0.6 rad about 60 % of a 1.5 to 2.5 s period. New export `walkTwist(A, h, t)`; `crewProbe().facing` counts
  root plus head yaw.
- Floor-detail hats: `FLOOR_HAT` = { scale 0.62, tilt 0.24, tone 0.9, keep: ['crown', 'tiara'] } (hat cloth saturation
  and value x 0.9; the Foreman's crown and Danielle's tiara keep their colours). `FACE_FLOOR.eye` 1.27,
  `blushSize` 1.29. 'high' detail (lab, portraits) unchanged; 0 extra draws.
- Left: a walker heading straight away still shows the back of the head between glances.

WS2 (floor stage; scene3d.js, stations.js; notes in `cf-tools/notes/r4-ws2.md`):
- Fit: the whole slab again (`fitCrop = () => 0`; the slab's own corners are fit points), `FIT_MARGIN` 14 px, crew
  display scale `CREW_K` 1.5 (`scene3d.tune.crewK` overrides). `scene3d.fitProbe()` -> px from each panel edge to the
  slab and wall corners, `inFrame` when all >= 12 (1600x1000: l14 r14 t201 b122).
- Pills: anchored every frame on the drawn head (`headTop(parts)`, `HEAD_TOP` 0.24, `TAG_SINK` 3 px), nudged at most
  `OFF_TAG` 6 px. No pill for `tagGone(w)` (hidden, gone, fading at the clock) or an occluded head; `occBoxes()` =
  wallBoxes plus one box per 3D PROPS footprint as tall as its measured geometry (`measurePropBoxes`). Standing crew
  pills outrank room labels (`TAG_PRI`). `scene3d.pillProbe()` reports offsets and orphans.
- Crowd chips: `crowdCountable()` counts only present, visible, standing workers (in tool rooms only with a tool open
  there); fixed a pool bug that reused a crowd entry with its old worker list. Test: `test/render-r4.test.js`.
- Crew Desks south wall is a 0.14 m curb (`POD_CURB`, wallBoxes match); sim.js desk spots unchanged.
- No prop pop-in: scene3d awaits `ST.preloadModels()` (new export in stations.js) next to `loadInterior()`.
- Close zoom: floor tilt-shift reads the dolly goal; the vignette eases to 35 % of the theme's as the camera closes in.
- Draw diet: Office screens + coffee light join the Crew Desks screen draw, the two rugs share one material, intake
  receiver / Archive rail / intake tube merge into existing draws, the perimeter wall casts like the room walls, the
  Radio wave rings are one mesh (`waveRings`; `s.waves` are handles with the old fields).
- Left: Crew Desks still holds only 0 to 1 workers in rush hour (the demo sends nobody idle there).

WS3 (block postcard and post grade; city.js, skyline.js, shell.js, post.js; notes in `cf-tools/notes/r4-ws3.md`):
- Far bank: four seeded districts by distance east (`F.district`): old town (narrow terraces, clock tower, market),
  centre (flats, courts, the Kenney heroes, two slim towers), garden suburb (wide villas and greens, low), works (new
  `works` kind: sawtooth sheds, an office, a brick stack). All eight far.glb heroes are placed; `heroH`'s glass is a
  pale sky blue-grey by day (`paintHeroes`).
- Aerial perspective, never translucency: day haze from 32 m, capped at `uHazeMax` 0.36 (was 0.72), toward a cool
  `DAY_AIR`; night cap 0.9. Pitched roofs get a fixed south-west key (lit and shaded slope, darker eaves, ridge line).
- Near bank south of the lane is a linear park (lawn, gravel walk, loose tree line), so the block frame's bottom edge
  lands on lawn and trees.
- skyline.js day: no pale band (furthest painted layer off, mid row solid blue-grey `midC`, near row `#77849f`),
  horizon glow 0.06, low overlay 0.1, photo lift about x1.1.
- shell.js: beacon halo 1.2 / 1.0 m at alpha <= 0.35, the day core a small amber bead; hover tint a warm neutral (the
  gold emissive washed Factory 1 into mustard); Factory 1 night brick a touch redder. Exports unchanged.
- post.js: the vignette only multiplies, capped at 12 % (day toward neutral grey, early ramp; night late ramp). Block
  tilt-shift blurs only the bottom 12 %, `tiltSpread` 0.9, `skyBlur` 0.1.

Integration: by day overlay.css's 24 px canvas feather showed the cream panel behind the canvas as a milky rim (WS3's
finding); the day feather is now 8 px (`[data-theme="day"] .floor #canvas3d { --fe: 8px }`), night keeps 24 px.
Integrated tours (1600 x 1000, seed 1, angle GPU, headless, indicative): rush hour 01 shot 155 draws night / 156 day,
202k triangles; block view 69 / 67 draws, 194k; idle floor about 100 draws, 150k; 0 console errors on the standard
tour night and day and the first load both themes; `npm test` 249 tests, 247 pass, 2 todo.

WS4 (truthful counts, a rush hour that stays busy, UI finish, docs):
- One "on the floor" count. app.js `crewOnFloor(workers)` counts `!w.gone && w.state !== 'hidden'`; `onFloor(b)` reads
  it from the scene on screen (3D or Blueprint: each scene runs its own sims). The header stat (`paintFloorCount()`:
  `onFloor(viewed building)/hired`, plain text, no count-up), the building chips, the P readout ("N on floor", the
  focused building), the done-toast wait, scene3d's block labels (`updateShells`) and the Blueprint site plan all use
  that rule. `watchFloorCounts()` (started right after `load3D()`, so its rAF runs after the scenes step their sims)
  repaints header, chips and readout the frame a count changes, not only on events. Status words ("10 working ·
  2 done") stay in the Crew panel. Measured on both tours: every eval line had header = chip = readout = block label
  (or site plan in the Blueprint).
- Rush hour (`server/demo.js`, not "stress"): the foreman plans faster and hires sooner (`brisk`: about 1.2 s); each
  worker gets one or two follow-up steps (`RUSH_MORE`, fixed outcomes) and a staggered finish (`RUSH_UNTIL`, 21 to 40
  s on the shift clock: later holds stretch up to `UNTIL_MAX` 9 s); the background run keeps its 30 s wait (that is
  where it takes its break) but its two Bash holds are 5 s and 8 s (`RUSH_BG_HOLDS`); the final answer thinks longer
  (22 thinking ticks), so the floor is empty at about 70 s and the shift ends at about 75 s (the replay marks test
  needs the shift over about 75 s so the 11 hires still merge into one tick on a 600 px bar). The follow-up steps draw
  from their own seeded stream (`extra`), so every earlier draw for a seed is what it was before (the 50k token guard
  test relies on seed 1's usage passing through 40k to 50k). Seed 1 through the sim: 10 of 11 on the floor at 10 s,
  12 of 12 from 23 to 37 s, 9 at 40 s, empty at 70 s; 6 s after the sixth hire 9 of 11 stand still at a station
  or desk (base 9); 0 squeezes. In the browser the same: 10/11 at 0:10, 12/12 at 0:28 to 0:32, 9 or 10 at 0:40.
  `cf-tools/r4-ws4/rushprobe.cjs <worktree> [seeds]` prints the curve.
- Foreman panel: `sceneOpts.onPick('foreman')` with no shift in the focused building sets `S.foremanIdle` and opens
  `renderForemanIdle()`: the crown banner, an "Off the clock" pill, one line on his job, the last shift (title, day and
  time, workers, tool calls, time, outcome) or "No shifts yet", up to three earlier shifts (open the Shift log), and
  "Start a shift" (focuses the composer) and "Watch a demo". Any other selection clears the flag. In a shift his
  Tokens tile is now "Shift tokens", the header's own sum and formatter (his own count is in its tooltip).
- Day switches (style.css): a white knob on a recessed warm well; on is the lavender accent with a white knob.
- Hiring hall hero card: the panel surface (`--card-hi` to `--card`, day white to `--panel`) with only a faint halo of
  the worker's pastel behind the figure (no morph-coloured wash); the intro's card is 284 px tall and a "Your crew" row
  (`yourCrew()`: every saved worker's face and name, click to edit, plus New worker) fills the space under the
  templates.
- Blueprint site plan: the focused building's ring and label plate use the accent (`SITE_ACCENT`, night `#b4a8f4`,
  day `#6e62b8`), no longer gold.
- Tests: `test/app-r4.test.js` (the shared count rule run from source, every counter wired to it, the idle Foreman
  panel, Shift tokens, Your crew, the site plan outline, and the rush hour curve through `public/sim.js` on seeds 1,
  2, 3, 42).
- Tours: `cf-tools/r4-ws4/tour-n.json` / `tour-d.json` (`mktour.cjs` builds them) print `COUNTS {...}` lines at 0:10,
  0:28 to 0:32, 0:40, in the block view and the Blueprint, and `TOKENS {...}` for the Foreman panel.
- Numbers (1600 x 1000, headless, contended iGPU, indicative): rush hour 01 shot 168 draws / 202k triangles; block
  view 69 draws / 199k; 0 console errors on both tours and the standard tour (the lab page timed out loading once on a
  busy machine).

## The Secretary: built-in front desk, and the Staff tab (2026-12-18, built in 2026-12-19)
The Secretary, the front-desk prompt translator, is a built-in staple like the Foreman: a permanent character in the
Lobby and a subagent the Foreman briefs first, in every install, with nothing in crew.json. (She started on
2026-12-18 as a saved hire with id `danielle`; that id is now reserved.)
- Server (`server/front-desk.js`): `FRONT_DESK_ID = 'secretary'` (stable subagent_type), a fixed general `PROMPT`
  where only `{{NAME}}` (her display name) is swapped in, `frontDeskAgent({ name, roster, notes })` (tools Read, Glob,
  Grep; roster = the saved workers on call this shift), `readNotes(dataDir)`: the owner's private house notes from
  `<FACTORY_DATA>/front-desk.md` (BOM stripped, capped at 24k chars, data/ is gitignored), appended last under
  "OWNER'S HOUSE NOTES". Never put personal names or local paths in the shipped prompt (a test checks).
- `server/crew.js`: `agentsFor(profile, crew, { staff, notes })` always puts `secretary` first (every profile,
  only-crew ones too, Auto, an empty crew). `foremanPrompt({ ..., staff })` always adds the "Front desk" rule (first
  hire `secretary` in the foreground with the owner's exact words plus the factory brief; skip her for trivial
  one-liners) using her display name; an only-crew factory's line names the front desk as the exception; a renamed
  Foreman gets " Your name is X." after the first sentence. `RESERVED_IDS` = secretary, danielle: `cleanHire` refuses
  them, so a factory-save cannot make one and an old crew.json with a `danielle` hire loads without it (lenient load,
  the file kept as `crew.json.bad-<ts>`).
- Staff settings (`server/staff.js`): data/config.json `staff` = { foreman: { name, morph, hat }, secretary: { name,
  morph, hat } }. Defaults: Foreman gold + crown, Secretary sky + tiara (her rose dress is fixed, no outfit choice).
  Third role `harborer` (one for all factories): mint + pirate hat, the pirate's coat and hook are fixed. Display only: no
  prompt, never hired or counted. The page reads `STAFF.harborer`; a portrait needs `data-pirate="1"`.
  He hosts the Harbor sheet: `watchOf()` in harbor-data.js gives his sentence and the facts (what is not known is left out),
  `paintHost()` in harbor.js draws them. app.js sends `factory:lost` when the stream breaks off, so old facts go away.
  Its History tab (`public/harbor-history.js`): `historyOf()` merges `checks` and the `moves` of the ideas by time and day, the
  page saves nothing. A row of equal checks has the counts of one check, so it says "each time" and never adds them up.
  "Nothing new" only without a problem. An answer without `checks` is an older server.
  `normalizeStaff` (lenient, on load), `applyStaffPatch` (strict): name 1..24 chars plain text (no control chars,
  angle/curly/square brackets, backticks, double quotes, backslashes), morph in MORPHS, hat in `STAFF_HATS` (the saved-crew hats + tiara + crown); any other field
  (prompt, instructions, style...) is a 400 "their instructions are built in". API: `GET /api/staff` ->
  { staff, defaults }; `PUT /api/staff` { foreman?: {name?, morph?, hat?} | null, secretary?: ... } (null = back to
  the default) -> { staff }, broadcast `{ type: 'staff', staff }`. `/api/state` carries `staff`, `staffDefaults`
  and `options.staffHats`.
- Client: `sim.js` `STAFF_DEFAULTS`, live `STAFF`, `setStaff(s)` (returns which of them changed) and
  `FRONT_DESK_LOOK` (live: morph, hat, name follow `STAFF.secretary`; `FRONT_DESK_DEFAULT_LOOK` is the frozen
  default). `FRONT_DESK_TYPE = 'secretary'`; `isFrontDeskType()` also accepts `danielle` so old shifts replay at the
  desk. `sim.frontDesk.name` is a getter on `STAFF.secretary.name`. app.js `applyStaff()` (boot and the `staff`
  broadcast) updates desk idents/workers, every `canvas.av[data-fm]` / `[data-dress]` (not `.staff-prev`), `.fm-name`
  labels, the session label, then `views.call('setStaff', changed)`: scene3d rebuilds the Foreman / clerk model and
  renames their tags; scene2d reads `STAFF` every frame (nameplate stamps keyed by name, `fitText()` shrinks or clips
  long names). Names shown as a character name (Main terminal, panels, tooltips, transcripts, files changed,
  problems via `window.factory.staff`) use the staff name; role labels ("Foreman's Office", "Main agent", "Front desk")
  stay.
- Hiring hall, Staff tab (`renderStaffTab`, `staffCard`, `bindStaffCard`; tabs Factories / Saved crew / Staff /
  Settings): a card per Foreman, one for the Secretary and one for the harborer, each with a banner portrait (bare, panel-header recipe `.staff-dh`), name field (saves on change /
  Enter, Esc reverts), colour swatches and hat chips (save on click), "Reset to default" and a note that their
  instructions are built in. Every change saves right away, like Settings.
- Sim (`public/sim.js`): `FRONT_DESK` { x 205, y 536, face [55, 536] }: mid-Lobby, facing west toward the street door
  (`LOBBY_GATE`), so every new hire walks in toward her. It is her stand spot (kind `frontdesk` in `standSpots()`;
  `blockers()`, `timelines()` and `solids()` include her, so walkers keep `CLEAR` from her; tests that count visible
  crew subtract 2). PROPS row `['lobby', 'both', 'front desk', 157, 513, 178, 559]`, the counter on her west side
  (her hands rest on it like a pods desk; the footprint test allows that). To fit her: the ticket pool (`POOLS.pickup`)
  has a second spot at the kiosk's east side (182, 474, facing west, reached round its north); break spot lobby-a moved
  to the Archive (key `archive`, 240, 300), lobby-b is now key `lobby` (316, 549); coat rack 314,480,338,504 (2D row
  311,477,341,507), snake plant 316,578,340,602. `FRONT_DESK_LOOK` (see above), `FRONT_DESK_TYPE`, `CALL_TIME` 2.6 s.
  `sim.frontDesk` = { bubble, call: { at, dur, followUp }, work, typingUntil, ids, finished }.
- The call: `prompt()` (app.js feeds it for `job.created` and every non-auto `job.message`) runs `ringFrontDesk()` when
  the order letter reaches the Foreman: `frontDesk.call`, her bubble ("Rewriting it..." / "Updating the brief..."), a
  `call` hand-off arc Foreman to desk, `onCall` hook. Never while `instant` (rebuilds and replay scrubs do not ring).
  app.js plays the `ring` cue (sound.js, a soft double trill starting 1.1 s in) with `order`.
- A front-desk subagent (`worker.spawn` with `isFrontDeskType(type)`) never becomes a walking worker: `spawn()` calls
  `deskSpawn()` (Foreman bubble "Briefing <her name>", a `hire` arc to the desk), her `tool`/`thinking`/`text` events
  become her bubble and typing (`typingUntil`), `done()` once per id (`deskDone()`) sends a `report` arc from the desk
  to the inbox and bumps `inboxCount`. She still shows in the Crew panel and terminal like any hire (app.js identity
  from the crew snapshot); clicking her card selects her but the camera has no worker to follow.
- 3D (`scene3d.js`): `buildFrontDesk()` (counter, rose band, slips, succulent, `buildPhone()`) in both lobby builders
  (inside the PROPS row), `buildPhone()` also on the Foreman's desk (`fmPhone`), `buildFrontDeskClerk()` (her model),
  `renderFrontDesk()` each frame, her name tag (`deskTag`) and bubble (`deskBubble`, counts toward `BUBBLE_MAX`) in the
  overlay pass. The cradle handset hides while its owner holds the phone. A `call` arc flies like a `hire` one.
- Motion (`axoanim.js`): `callEnv(call, now)` (0..1, 0.35 s lift and hang-up), `animateForeman(..., phone)`,
  `animateFrontDesk(P, A, d, t, dt, phone)` (idle life, blinks, typing while working, the phone pose), clips
  `fm-phone`, `dn-idle`, `dn-typing`, `dn-phone` in animlab.html. `setCarry(parts, 'phone')` (axo3d.js) puts the
  handset at the side of the head on the right arm's side (the short arm only reaches the cheek), not in the mitten.
- Blueprint: `blueprint-art.js` draws the counter and a phone symbol (and one on the Foreman's desk); `scene2d.js`
  `drawFrontDesk()` draws her token, her nameplate (her colour, never gold), her bubble and, during a call, ring pulses
  and sound-wave arcs at both seats; the `call` arc draws like a hire.

## Merge of main (built-in Secretary, Staff tab) into polish round 4 (2026-12-20)
- Lobby layout, PROPS, her desk, `FRONT_DESK`, the ticket pool and the Lobby break spot are main's, untouched. The
  inbox pool keeps polish round 4's camera-facing spots; `FOREMAN_LOOK` is gone everywhere in favour of main's
  `foremanLook()` (the idle Foreman panel and the General factory stack too). axo3d.js: the Secretary's `dressGeo`
  goes through the floor-detail matte merge like the overalls; `paintAvatars` passes `dress` and the portrait hooks.
- `BREAK_SPOTS`: the Lobby spot is tried first, the Archive one second (at 240, 296 facing south, 4 px north of main's
  240, 300 so its footprint keeps off the wall while facing the open side). With the Archive spot first, by the
  Archive door, the busier round 4 rush hour (seed 42, the mixed three-building run) had a tool 6.15 s late.
- 3D overlay: her name tag rides on her drawn head (`headTop(deskParts)`, priority `TAG_PRI + 50`, `OFF_TAG`) with
  her bubble over it, and her face is a taken place in `ovBodies`, so the Planning Room label steps aside instead of
  covering her; it falls back to the spot in front of the counter without a drawn head.
- Tests: the open-side facing test skips the `frontdesk` seat like the Foreman's; crew-r4.test.js swaps axoanim's
  whole sim.js import (it now also takes CALL_TIME, CARD_LEAD, CARD_HOLD). `npm test`: 257 tests, 255 pass, 2 todo.
- Numbers (1600 x 1000, headless, contended iGPU, indicative): rush hour 01 shot 173 draws / 210k triangles (the
  Secretary, her desk and phone add about 18 draws over round 4's 155); 0 console errors on the night and day standard
  tours and the Staff tour (views-staff2.json).

## Polish round 5 (2026-12-20 to 12-21)
Goal: lift both judges' 8/10 (b610300) to 8.5.

Sim and demo (`sim.js`, `server/demo.js`):
- Crew Desks first: a worker with nothing at a station goes to a free row desk (`deskFor`, `freeDesk`, `toFreeDesk`),
  thinks there (`THINK_DESK` 2.2 s), and the rush hour sends some hires there first (`RUSH_DESK`), so the desk row is
  staffed. A worker stands at a spare place while a row desk is free only for its reaction time (0.75 s, tested).
- The street door is a line: `claimPool('pickup')` serves hidden hires in hiring order. Before, whoever retried first
  won, and at 60 fps steps one hire kept losing (first tool 8 s late).
- `skipStale(w, keep)`: when several tools came in at once (a hidden tab), queued tools that already have a result are
  skipped down to `STALE_KEEP` (2); never a running tool or anything behind it.
- Always probe lateness at 0.05, 1/30 AND 1/60 s steps: they fail differently.

Characters (`axo3d.js`, `axoanim.js`): the Secretary turns to the floor between jobs (`deskTurn*`), a one-piece tiara,
seated floor hats (`FLOOR_HAT` scale 0.66, dome 1.35, closed crowns). On the floor a brim edge is a shade of the hat
itself (`rimC(high, floor)`) and the antenna hat is a pale dome: a bright rim or a dark disc read as an open bowl.

Floor and overlay: overhead glass tubes became floor rails; the Secretary's tag folds into "Lobby · Secretary" at the
fitted zoom (`deskMerge`); `FIT_FOOT` 56 keeps the HUD strip clear; the Lobby pendant is only its light pool (the cord
read as a stray rod); eyes and ink are instanced (`faceInstances`). `pillProbe()` also lists overlaps.

Block view: the bottom row is whole, night parks have lamps; by day the painted mid row stays under 1.1 m with no
window dots (`midH`), so no ghost towers stand against the clouds.

First load and the first seconds of a shift (`scene3d.js`, `portrait.js`, `app.js`):
- `linkFirst()`: the first frame waits (at most `LINK_MAX` 20 s, behind the veil) until the visible materials are linked
  in parallel, instead of linking one by one inside that frame, which froze the page.
- `compileFor(root)` compiles for `post.sceneRT`, the target the floor really draws into. A program compiled for the
  canvas is another variant, so the old `prewarm()` built every shader twice. `scene3d.linkInfo` has the time and count.
- `linkLook()`: a new look for the Foreman, the Secretary or the harborer is compiled first and takes the old one's place when
  it is linked (the party hat's paper and the antenna's light are shaders of their own).
- `renderer.debug.checkShaderErrors` is off (reading each program's log blocks until it is linked); `?debug` turns it on.
  Run one tour with `?debug` after changing a shader.
- `releasePortraits()` (from `liftVeil`): the portrait renderer starts after the floor's first frame; its warm-up links
  and draws one look at a time. `afterHiring()`: the floor's hidden-part warm-up runs `HIDDEN_SLICE` parts at a time and
  only once nobody was hired for 6 s. Avatars are painted in a per-frame budget that grows when frames are long.
- Measured on a machine busy with three shifts (headless, no shader cache): floor open after 17 s (was 30 to 39 s), first
  6 s after Demo 75 frames, worst 615 ms (was 17 frames, worst 2.2 s).
- Tests: `test/{sim,app,render}-r5.test.js`.

## Polish round 6 (2026-12-21)
Goal: both round 5 judges gave 8/10 (5e8345b); fix what they listed, for 8.5.
- Rush hour (`server/demo.js`): `RUSH_DESK`, `RUSH_HOLDS` and `RUSH_SUB_HOLDS` stage every worker's steps so work rooms
  stay occupied (about 1.2 of 7 empty on average from 10 to 38 s, was 2.9) with about two people at Crew Desks. Tested in
  `test/sim-r5.test.js` ("every room is alive in rush hour").
- Panels: `setHTML()` calls `keepPortraits()`: a rebuilt panel reuses its painted portrait canvases (same look) or shows
  the old picture until the repaint. Before, a busy shift rebuilt the Foreman panel faster than the queue painted it.
- Counts and words: a room label counts people standing in the room (`headCountable`), not open tool calls; a crowd chip
  and its label use one number. Crew words say "failed" or "stopped" like the worker's card; "Directing N" never exceeds
  the number still working; the Foreman panel explains hires made by the crew.
- Secretary: on a call, typing or greeting a hire she keeps `DESK_BUSY_TURN` of her turn, so her face reads from the
  floor camera; taller, lighter tiara. Floor gills use `STALKS_FLOOR` (the top stalk no longer points at the camera)
  growing out of a pad (`GILL_PAD`); 'high' detail and the baked portraits are unchanged.
- Block view (`city.js`, `shell.js`, `skyline.js`): the strip south of the lane is a garden (`N.park`: `walk(x)`, ponds,
  beds, tree clumps, lamp pools; `paintNearPark()`), cross streets end at the lane; night streets are a clear slate and
  `blockPost` is lighter; larger FACTORY boards; the shell cap sits 7.5 cm under the deck (3 cm z-fought); the sky flat is
  widened by the camera's sideways offset (a pan used to show its end).
- Floor: no cable covers and no south wall sconce bodies (stray rods and balls from above; the light stays), daylight in
  the office windows by day, sun shadow radius 1.1 (wider only spreads the filter's noise), a fainter search beam.
- First seconds of a shift: `settlePrograms()` reads each linked program's uniforms ahead of its first draw; the
  portrait buffer starts at `BUF_MIN` 640 px so it never resizes mid-shift.

## Front desk by the east wall (merged 2026-12-22, after polish round 6)
This replaces the mid-room Lobby layout described in the sections above.
- `FRONT_DESK` { x 320, y 566, face [55, 566] }: her back to the Lobby's east wall, south-east corner; PROPS row 'front desk' 272..293 x 543..589.
- Everyone clocks in at her counter: `POOLS.pickup` is (240, 576) and (242, 516), both facing her, for sub-hires and later-turn hires too.
  The kiosk is only where the Foreman's hiring ticket lands. Round 5's street-door line in `claimPool` is kept.
- Break spots: Lobby (304, 502) first, Archive (240, 296, facing its open side) second. Bench at 155 on the south wall; coat rack, umbrella
  stand and snake plant in the north-west corner.
- The task card flies over the counter for its last `CARD_FLY` (0.55 s): `cardFlight()` (axoanim.js) drives two loose `buildCard()` meshes in
  scene3d.js `flyCards()`. Her body turn toward a worker stays round 6's small look, so her face stays visible.
- Her counter is laid out from `FRONT_DESK.face` with `at(u, v)` in both views, so moving the desk moves every part.

## Polish round 7 (2026-12-22)
Goal: fix what round 6's judge listed (8/10). Merged from three branches: floor, panels, outside. Tests: `render-r7`, `city-r7`, `counts`,
`dock`, `waiting`, `idle-background`.
- Overlay: heads are taken places before any chip is placed (`takeHead()`, `HEAD_BOX`), the Foreman's and the Secretary's too; only a
  worker's own pill may touch its own head (`own`). A room label picks from `labelSpots()` through `pickSpot()`: it avoids planned walks
  (`softWalk()`), learns busy places (`el.hot`, halves every `SPOT_COOL` s) and goes home after `HOME_BACK` s clear.
- First hires: `warmCrew()` builds what they draw through with the floor, so the background compile links it; `warmDraw()` draws each once at
  size zero when its program is ready (Direct3D builds the shader at the first draw).
- Floor shadow frame: the near town never casts into it (its shadows were cut into dark shards by the edge of the shadow box).
- Night: post.js eases into black under the pivot (a power curve, not a cut). Street light comes from ONE place per view: `STREET_LIFT` and
  `KERB_LIFT` (city.js) in the floor view, `blockPost` (lift, contrast, exposure) in the block view. Do not also raise `THEMES.night.post.lift`. Measure the night level on the 3D
  panel only: the whole page averages about 10 lower.
- Outside: painted day sky, the town on every heading, ground that dissolves into the painted horizon colour, `cullBlock()`.
- One count rule: `census()`, `tallyCrew()` and `crewPhase()` (sim.js) feed every number about people. Never count workers anywhere else.
- A waiting shift says "Finished" and when it closes itself. Idle close (`armIdle()`) waits while a background worker is open and the shift still
  produces output; a worker that goes quiet does not hold it open.
- Shipping Dock: `shipsOut()` in `stationOf()` sends pushes, deploys, messages and handed-over files there.
- After round 7's judges (8 and 7.5): name pills use `tagSpots()` (head first, then beside or above on a hairline), a fold chip owns every head in
  its group, walkers' pills beat room labels (`WALK_PRI`), the selected worker's pill always shows (`must`), pills sit on the hat's drawn top
  (`HAT_RISE`). Rush hour: 89 % of visible workers have a name on screen (was 65 %).
- Room numbers count everybody inside the room, walkers too: `census()` and `headCountable()` are the same rule.
- Blueprint: `staffRects()` and other people's tokens are taken space for tags and bubbles; a bubble with no room waits as a dot.
- The terminal lands on the first line of a long answer (`landOnAnswer()`); the next real entry follows the news again. The log's edge fade is one
  mask that is always on (`--ft`, `--fb`): never toggle `mask-image` on it.
- Done cards are quieter by colour, never by `opacity` on text. At 1366 px and below an open worker's sheet starts under the view buttons.
- Round 8 (judges 8 and 7.5 again): only FOLD_MIN (4) or more piled-up names fold, and a group chip with no room for FOLD_TRY s gives the names back;
  `tagSpots(el, w, under)` has three places under the feet; TAG_SINK is 0 (pills stand clear of hats). Rush hour at night: 92 % named. Crew Desks has
  five more label places in the corridor. Blueprint: people are drawn over room plates and numbers, never under them. The hover card leaves with its
  worker (`tip`). A failed worker is listed before the finished ones. At 860 px tall or less the summary card hides once the shift has ended.
- Loading (round 8): a draw with a shader that is not linked yet waits for the driver's WHOLE build queue, so one stray program freezes the page for
  seconds. `linkFirst()` now also links the post passes (`Post.compileAsync()`, same geometry attributes as FullScreenQuad or three makes a twin) and
  the hidden particle pools (`userData.linkEarly`). `this.pmrem` is one PMREM generator for the studio light and every sky; `loadEnv()` starts its
  shader during the download and waits for an empty queue.
- A shift that gets two limit notices in one pause is resumed once: `scheduleResume()` clears the replaced entry's timer (test/resume-once.test.js).
- Quality switches go through `changeTier()`, never `setTier()` straight: Low <-> the others changes every material's shader, so the new set links while
  the old tier keeps drawing (one frozen frame of 25 s before, 3.7 s after, night floor on the owner's laptop with three shifts running).
  `linkTier()` does it in parts (2026-12-31): three's `compileAsync()` is not enough, it waits only for the program a material used last, and the old tier
  takes that place back with every frame. The sky's own shader (`skyTwin()`) and the post stack's are linked with the rest. A change of tier sets
  `tierLook()`, never `applyTheme()`, which paints the town's ground again.
- `skinIndex` is a float attribute on purpose (2027-01-01): as whole numbers ANGLE builds the vertex shader of every skinned material a second time, inside
  its first draw (150 to 185 ms each on the laptop's Direct3D). No "draw it once ahead" finds that; a Chrome trace with the `gpu.angle` category does (`D3DCompile`).

## Continue, overnight, and the front desk in the corner (2026-12-23)
- Continue is a reply (2026-12-27; `continueShift()`, `replyIn()`, `canReply()`, `pickUpShift()` in app.js, `reply()` in layout.js): it opens an empty box
  addressed to that factory ("To the Foreman in Factory 2", `#orderTo`) and sends nothing by itself. Same button on the sign over a factory (`.sg-re`), in the
  strip under a finished shift (`#btnMsg`, "Message" while it works), on the replay bar (`#rpCarry`), in the Shift log and on the start screen (`#wlContinue`).
  Rule: whatever real shift is on screen, the box writes to it; only New order and New shift start another one. No tick box decides where text goes.
  A reply to a shift that closes itself meanwhile (409) waits until it is out and reopens the session. The continued shift takes over the building
  (`seat()`, `takeOver()` in block.js) and the last answers of its session stand above its log (`showEarlier()`).
  `nameShifts()` shows a continued shift under the name its session began with. Test: `test/continue-shift.test.js`.
- Overnight (`server/overnight.js`, wired in index.js): schedule entries have a `kind`: `limit`, `network` (`scheduleRetry()`: an error result or an exit
  whose text is `isConnectionTrouble()`; 1, 2, 5, 10, then every 15 min, 12 tries) or `restart` (`cutOff()`: status running at startup, seen in the last
  24 h, at most 3 restarts in a row without a finished turn). Every timed resume goes through `fireWhenOnline()`: it waits for a plain TCP
  connection to the API (or HTTPS_PROXY / ANTHROPIC_BASE_URL) and, after a restart, for the old process to be gone. Waiting costs no tries.
  `config.autoResume` switches all of it.
- A run that fails before `system init` reports a made-up session id: the normalizer drops it, and `meta.sessionId` starts as the session being
  resumed. The id is saved on init (`saveIndex()`), so a shift cut off in its first turn can go on.
- Env for tests: `FACTORY_ONLINE_HOST` (`off` or host:port), `FACTORY_ONLINE_EVERY_MS`, `FACTORY_NET_RETRY_MS`, `FACTORY_RESTART_WAIT_MS`,
  `FACTORY_ORPHAN_WAIT_MS`, `FACTORY_PLAN_MIN_MS` (shortest wait of a planned start), `FACTORY_DEMO_MAX_SPEED`. Server tests set `FACTORY_ONLINE_HOST: 'off'`, so they never need a network. Test: `test/overnight.test.js`.
- Front desk (replaces "Front desk by the east wall"): `FRONT_DESK` { x 312, y 464, face [312, 700] }, the Lobby's north-east corner, back to the north
  wall, facing due south. Her head is straight: no greet turn any more (`deskTurn*`, `DESK_BUSY*`, `DESK_GLANCE_*` are gone), only `DESK_SWAY` and a chin
  lift (`DESK_CHIN`). Clock-in spots (246, 534) first, then (312, 552); a spot right by the north door (244, 494) forced walks in a heavy churn.
  Time clock at x 166 between the kiosk and the north door, snake plant in the south-east corner, Lobby break spot (150, 550).

## Rooms by real use: the Test Lab (2026-12-23)
- Counted over every recorded shift (17.7k tool calls): the Engine Room got 50 % of them (every shell command) and the Planning Room none at all.
  `shellRoom(input)` in sim.js now reads the command: looking goes to the Archive, writing files (also a script typed in that saves one) to Assembly,
  `curl` and `wget` to other machines to the Radio Room, tests, checks and scripts typed into the shell to the Test Lab; the Engine Room keeps builds,
  servers, installs, git and programs run from a file. New split: Archive 38, Radio 27, Engine 13, Assembly 10.5, Test Lab 10.5 %.
- It runs in the page (`stationOf()`, used by the sim and by `placeEvent()` in app.js), so old shifts replay with it and the server is untouched:
  `server/normalize.js` still says `engine` for every shell command. `commandsOf()` splits a line and drops quotes, here-documents and comments.
- The Test Lab is the old Planning Room: the key is still `planning` (recorded events, spots, tests). Todos and plans still go there.
  The round table and five chairs (14 meshes) are gone; the lab bench is drawn by `buildClutter()` (decor.js) in the clutter batch, 0 extra draws.
- Its boards show real results: `sim.marks` (true passed, false failed, newest `MARKS_MAX`), pinned by `pinResult()` when a tool at `planning` gets its
  result; green and red are `MARK_COLOR`. `sim.stickies` is `marks.length`. No random notes any more.
- Tests: `test/shell-room.test.js` (cases per room, very long commands, the boards), `test/dock.test.js`.
- Memory, measured (High, 944 x 915): textures 165 MB, render targets 90 MB, all geometry 26 MB. A room is 1 to 2 MB, so rooms are not where memory
  goes: the biggest textures are the two painted town grounds (city.js, 2560 px wide, about 39 MB with their light layers).

## Visual round 11: the town outside (2026-12-23)
Replaces the box town. Older notes about `blocks`, `nearBlocks`, `nearRoofs`, `landmarks`, `useFarHeroes`, `softPrism`, `patch(... windows ...)`,
`paintFar/paintNear` and far.glb no longer apply.
- `public/town-mat.js`: the shared haze uniforms `U`, `townTextures()` (two 16-layer texture arrays from `assets/town/color.webp` and `data.webp`,
  256 px a layer, halved from 512 px masters by `scripts/town/half.py`, filled asynchronously) and `townMaterial({ ground })`, one program for all buildings and one for the ground. `LAYER` names the
  layers, `LAYER_M` their size in metres, `LAYER_MEAN` their mean colour (the shader divides by it, so tints are final linear colours). If a layer is
  baked again, its mean must be updated. `townTheme(mode)` sets night and day by uniforms only, never a recompile. `uRelief` 0 = no second read (Low).
- `public/town-kit.js`: `Pen` (geometry pen with uv in metres, layer, tint role, baked shade, window id), `KINDS` (house kinds), `SCHEMES`,
  `buildKind(name, lod)`. `public/town-green.js`: tree kinds. `public/town-build.js`: ground pads (`GROUND`, `pad`, `padPoly`, `ribbon`), `Homes`
  (`front()` fills a street front, `add()` one house, `build()` makes the instanced sets) and `plant()`.
- `public/townlab.html`: a street corner close up for judging the kit (`?t=day|night&d=<m>&a=&e=`).
- `city.js`: sets are now `bldSets[]`, `trees[]`, `farTrees[]` (arrays), `poles`, `parked`, `groundMesh`, `farGround`. `buildGroundLight()` /
  `paintGround()` paint only light and shade (2048 colour + 1024 glow canvas over 140 m), repainted per theme. Ground heights: road -0.014, paving
  0.012, lawn 0.028, path 0.044, then 0.058 up; keep 1.4 cm between layers. A house added by hand must go through `this.homes`, so trees and shade
  know about it.
- `shell.js`: factories sample the same layers through `SURF` (colour role -> layer).
- `City.setTier(t)` (called from scene3d.js): Low drops the relief and about half the far trees, Balanced a quarter of them. Ground, water and trees
  carry a `renderOrder` so what they hide behind is drawn first (about 1 ms of GPU time in the block view).
- Tests: `test/town-r11.test.js`, `test/city-r7.test.js`. The texture and leaf bakers live in the local cf-tools folder (`scripts/town/`).
- Memory (block view, night): the layers are 256 px, the painted light is one channel (`RedFormat`) and its canvases shrink to 1 x 1 after upload; the
  sky's and the layers' CPU copies are dropped too. After a lost graphics context `City.restoreContext()` (called from scene3d.js) brings all of it back:
  anything new that frees its source must be added there. Material uniforms set in `onBeforeCompile` are invisible to a scene scan of `material.*`.
- Low draws straight to the page's canvas, where alpha-to-coverage would let the page shine through leaves: `uHard` cuts them hard there.
- Speed: `TIERS.balanced.blockScale` 1 makes a resting camera draw the block view at `RENDER_SCALES[1]` (85 %) on Balanced (`watchPerf()`); every other
  still view stays at 100 %. At 2560 x 1440 the block view then costs about what it did before the rebuild.
- Night: `block()` in skyline.js gives every painted house its own roof (gable, hip, terrace, vault, church, stepped); `uLitFrac` (0.5 since round 12) and a street wash
  on the walls keep the town quieter than the factories.

## Visual round 12: outside, the block as a film's opening shot (2026-12-24)
- `shell.js`: every factory has a rooftop billboard on its north edge (`board()`, `BOARD_W` 9 m; `drawSign(c, n, name)`, enamel, neon line and crest per
  factory in `SIGN_INK`, bulbs in the body mesh). `signLayout` keeps any name of up to 24 characters inside the neon line, on one or two lines.
  `geo.boardZ` is where the lid's sweep takes it away. A negative `aGlow` on a deck vertex (`wash`) is lamp light lying on the roof.
- Roof glass is its own still mesh (`Shell.glass`, `glassMaterial()`), sharing the windows' buffers through a draw range: the shader walks the view ray
  through four flat layers (trusses, lamps, machines and crew, floor), so there is a hall behind the glass for one draw. Kind 2 is the greenhouse.
- `skyline.js`: the night is an afterglow (first sky stop = `FOOT.night` in city.js, tested). The moon (`MOON`) and layered clouds are drawn in the
  shader; `moonP` tells the river where to lay the moon's path.
- `city.js`: `WATER_FRAG` reads one ripple tile three ways, `lightsTexture(rows)` holds every lamp's streak on the water (repainted per theme).
  `quayCrane()`, `marketStreet()` (the park south of Building 1, `parks[1]`), `festoon(posts)`, `bigWheel()` / `turnWheel(t)` on `far.fair`, a lot of the
  first row. `paintGround()` paints main streets as ribbons of lamp light (`glow()`) under the pools; wet asphalt mirrors them (`uWet`, night only).
- `U.uFore`: at night the town in front of the block loses that share of its reflected light, its own lamps stay (block view only). Keep it near 0.1: at 0.5
  the bottom strip of the picture was mud.
- `userData.live = true` marks what moves by itself (wall windows, beacon, truck, smoke, water, cars, boats, ferry, wheel, walkers); everything else must
  stand still, because the resting picture is kept.
- Tests: `test/outside-r12.test.js`.

## Reports, and closing finished shifts after 10 minutes (2026-12-23)
- `public/reports-data.js` (pure) + `public/reports.js` (`#btnReports`, key A, `#reports`): one report per Claude session (`groupReports()`; auto-resumes
  and Continue are the same piece of work), `answersOf(events)` pairs each `job.result` with its order and leaves out limit notices. It needs nothing new
  from the server: it reads `window.factory.S` once a second and `/api/jobs/:id/events` for the shift on screen. Read marks: `factory.reports.seen`
  (key -> `<newest shift>:<turns>`). An add-on like the others: no app.js import; app.js offers `openShift`, `pickUpShift`, `reply`, `shiftBusy` on `window.factory`.
- `pickUpShift(id, text)` (app.js) messages the session's open shift, or starts a new one with `resumeSessionId` and the old shift's settings.
- `config.idleMinutes` is 10 by default. "Finished" means nothing runs behind the answer: Claude Code's `background_tasks_changed` line lists every open
  worker and command, `noteBackground()` keeps the count (`run.bgTasks`) and tells the page about commands (`job.background`), and `armIdle()` waits
  while there are any, up to `BG_QUIET_MS` (45 min, `FACTORY_BG_QUIET_MS`) of silence. Before this a Foreman ran 25 minute sleeps to hold his shift
  open; `foremanPrompt()` now says there is no need.
- Tests: `test/reports.test.js`, `test/idle-background.test.js`, `test/waiting.test.js`.

## Names of the three buildings (2026-12-24)
- The owner can name the BUILDINGS (not the Hiring hall's crew profiles, which the UI also calls factories). Default: "Factory N" in the UI,
  "FACTORY N" on the billboard. '' means the default, and typing a building's own default stores ''.
- `server/names.js`: `config.factories` (config.json) = one OBJECT per building, `{ name }`. `cleanName()` 24 characters, one line, no control or
  invisible characters; markup is allowed, so every name must be escaped in HTML. `PUT /api/factories/<0|1|2> { name }` -> `{ factories }`,
  broadcast `{ type: 'factories', factories }`; also in `/api/state` and the stream's `hello`.
- Planned, not built: a "saved factory", a building set up for one job that runs again and again with the same crew. It joins the same record
  (`{ name, profileId, cwd, order }`), no migration: `normalizeFactories()` keeps fields it does not know, `publicFactories()` lists what pages get.
- `public/names.js`: `factoryName(i)` is the ONE way to show a building; `setFactories()` (via `applyNames()` in app.js, which calls `setNames()` on
  both scenes), `signLayout()` (billboard: shrink, or two lines where that is clearly bigger), `openRename()` (the editor pill in `<body>`, because
  tabs and labels are rebuilt while a shift runs). Styles: `public/names.css`. `window.factory.rename(i)` opens it (the palette uses that).
- The billboard is redrawn into the same canvas and texture (`Shell.updateName()`). A renderer that keeps a still picture must redraw it on `setNames()`.
- Tests: `test/names.test.js`.

## The world is the page: the shell (2026-12-24)
Replaces every earlier note here about columns, the header, the Crew rail below 1366 px, glass and `backdrop-filter`, `#empty`, `#btnQuietDemo` and
the Main terminal's live card position. Design rules: ART_BIBLE section 7.
- The canvas fills the window; everything else floats. `public/index.html` is the DOM, `public/world.css` (loaded last, wins over style.css and
  panels.css) is the look of the shell, `public/layout.js` decides what is open. app.js still fills the same element ids; it does no layout.
- `createLayout(app)` is made once in boot, `sync()` runs after every `renderPanels()`. It writes `body[data-left|right|order|where|rail|shift]` and the
  classes `typing`, `zen`, `nums-open`, `no-msg`, `has-text`; CSS does the rest. `orderShape()` and `freeArea()` are pure (test/layout.test.js). `SIZE` in
  layout.js repeats widths that world.css uses: change both.
- One open panel per side. An answer opens the reading page by itself unless the owner folded that shift's page, a worker is open or the window is phone
  sized. Esc order: `esc()`. The layout's keys: `/` T W N M D `.` in `key()`; app.js handles the others. palette.js `SHORTCUTS` is the list people see.
- Camera: `setFree({ l, t, r, b })` (scene3d.js) shifts the picture with `camera.setViewOffset`, eased by `slideFree()`, so the point of interest sits in
  the free part; the fits use the same box. Anything that projects or picks must go through the camera, never assume the canvas centre.
- A floating piece labels must keep clear of carries `data-hud` (`hudRects()`).
- No `backdrop-filter`, in any stylesheet or add-on: a test fails. Surfaces are `--surface` + `--rim` + `--sh1`/`--sh2`. Sizes are rem: the root size
  follows the window width.
- Signs over the town are `.f3-label.shell` (scene3d.js places them): they never repeat the building's name (the billboard has it), a busy one says the shift; the faces row is written by `renderSigns()` in app.js through
  `scene3d.setSign()`. `scene3d.picked` is the free building the next order goes to.
- An add-on that wants a place: a row in `#menu`, a tab in `#wTabs`, a chip in `#orderOpts`, or a small mark in `#railFoot`. Not a new button on top.
- Class names in world.css are short and global: scope a new one, or use the id (`.crew` and `.tag` once hid the hall's tiles and the Shift log's tags).
- Hiring hall, Saved crew: the crew stands on `.stage`; the one in the light is the live preview of the editor under it (no hero card there).

## Woken helpers (2026-12-24)
A helper woken with SendMessage sends a new `task_started` with its old `task_id`; the `tool_use_id` there is the waking
call. Its own lines keep the `parent_tool_use_id` of the Agent call that first hired it (often in an earlier shift), and
`agent_id` is always its `task_id`. So `normalize.js` goes by `task_id` / `agent_id` (`workerOfTask`, `ownerOf`):
- Hired before this shift: `worker.spawn` with `woken: true` and the `task_id` as worker id. No new hire in crew stats.
- Finished in this shift and woken: `worker.reopened`, same worker id. The sim (`reopen`) keeps them, or lets them clock in
  again. A woken helper counts as open work for the idle close.
- `/transcript?worker=` takes either id. `test/woken-helpers.test.js` has the real event shape.
- Cut off by the usage limit or the network: `worker.done` with status `paused` and the `reason` (`cutReason()`), "interrupted" on the page, counted as
  stopped. The CLI itself says `failed`, or hands a foreground one back like a success with "Agent terminated early due to an API error: ..." first.
  The plan keeps them (`entry.helpers`, `noteCut()`), `cutText()` names them in the message that ends the pause, and a good turn of the Foreman after
  that clears them (`settle()`), once no message is held or queued behind it. One hired by another helper is left to that one, unless it had finished before.
  Problems shows the reason as a warning. The inbox waits for the end of the turn: `job.paused`, or `worker.cut` when the shift went on. Rounds of standing orders start a new session and are not told. Tests: `test/cut-off-helpers.test.js`, `overnight`.
Crew cards: the step in plain words (a command's own `description`), the helper's last line under it (`.says`). Reports:
"Latest update from the Foreman" while a shift works (`progressOf`, read from the page's own events).
## Visual round 12: the factory floor as a film set (2026-12-24)
Everything inside the outer wall. It replaces the loop over ten room lamps, the painted aisles with their lane arrows and the round 8 floor zones.
- `public/roomlook.js` (pure data): the colour script and the lamp plan, one row per room (`LOOK`: cap, paper, dado, outer, floor, amb, lamps, spill),
  plus `LANTERNS` and `NOOKS` for the corridors. A prop that seems to give light needs a row here, or its glow stops at the prop.
- `public/bakelight.js`: `bakeLight()` paints one picture of the floor from above, once, on the CPU: rgb = the light that reaches the spot (pools, light
  falling out through doors, lanterns), alpha = how open it is (dark along walls, soft lamp shadows behind `PROPS`). scene3d.js `roomLit()` reads it in every
  material on the open floor; two more reads give the slope, which is where the lamp stands. No shadow maps, nothing per frame. If furniture moves in
  `PROPS`, its shadow follows; the height comes from `TALL`.
- Strengths live in `THEMES`: `lampI`, `hall` (corridors), `fill` (sky light indoors), `sunIn`, `crew`. The crew use `crewLit()`: they keep some light of
  their own, so a worker is the brightest thing in a dark corner.
- `public/setdress.js`: `buildSet(scene)`: laid tiles and wool runners in the corridors, the machine rooms' tiles, one hero object per room (lit
  bookcases and a globe, tape racks and a neon wave, the cord beam, the dial scale, the test chamber, inspection arches, the firebox), the office windows'
  frames and drapes, the lab's pinned papers and try-out pads, wall lanterns, and the four alcoves nobody walks through. `Pen` merges by material; a colour is
  `'#hex'` or `[night, day]`, `k` over 1 glows. Things may stand only inside a `PROPS` footprint, on a wall or in an alcove; on the floor only flat things.
- What moves by itself there (the globe, the chamber's ring) has `userData.live = true`.
- Trap, fixed here: never copy the `onBeforeCompile` of a floor material (`scene.roomMats`) onto anything else. It also multiplies by the room's floor
  tint; decor.js did that and every wall, rug and print was a muddy version of its floor. `roomLit()` over the whole world is enough.
- By day decor.js washes paper and rugs toward cream (`wash()`), or the shaded walls read as dark slabs.
- `officeWindow(day)` (scene3d.js) paints what the office looks out on, one picture per theme.
- Tests: `test/inside-r12.test.js`.
## The kept picture: how a resting view is drawn (2026-12-24)

`public/still.js`, High and Balanced only. The factory is a diorama: at rest only the crew, a few machines, water and cars
move. `STILL.rest` s after the camera and the lids stop, the still part of the world is drawn `STILL.samples` times with the
pixel grid, the camera's lens, the sun, the room lamps and a sky direction moved a little each time, and averaged. From
then on a frame is that picture (one quad that also writes depth) plus what moves. A moving camera uses the normal path.

- Who moves is found out by `Watch` (every frame it compares matrices, geometry and material values with the last one).
  Three changes within 4 s make a thing live; after 5 s of rest it goes back into the picture (15, 45 s and so on the next
  times). What turns up while a picture is shown (a parcel in
  a pipe, a carried book) starts as live, so coming and going costs no new picture. A change made only inside a shader is invisible to it: put `userData.live = true` on the mesh, a parent or the
  material. `setupStill()` (scene3d.js) does that for the swinging lamp shades. `material.userData.over = true` (the wall
  caps' glow) keeps a thing in the picture and draws it on top too. Never let a big still mesh become live for a detail: things a
  few mm in front of it are in the picture, whose depth is pushed back a little, and vanish behind it (the wall clocks' hands did
  that to every framed print; `Watch` now skips updates of under 5 % of a mesh's vertices). Live things are
  drawn every frame: keep them few, small and cheap.
- Phases: `off` (normal path, first samples), `in` (fading), `up`, `again` (a new picture is taken behind the old one,
  copied into `hold`). A change never blends into a running average (that left a quarter of the old state in for good): the
  thing is drawn on top at once and the whole picture is taken again. Repeated changes are answered ever more slowly
  (`STILL.cool`), at most 3 s late for things that would leave a ghost.
- `update(dt, rest, look, view, near, paced)`: another `look` (theme, tier, scale) or size cuts to the normal path; another
  `view` or a moved camera leaves with `leaveK`, 0.28 s in which post.js's grade looks each pixel's point up in the old
  picture (`oldAt`, uniforms `uOld*`); `near` (sky light, fog, hovered building) takes the picture again. 3 s after a new view it
  is taken once more if fog or paving was still easing in while it was taken (`ease`, set in `updateStill()`); then every 90 s
  for whatever nobody could see.
- Room lamp light is a picture of its own (`accL`), multiplied by each room's present lamp level, and the crew's lamp shadows
  are worked out on it per pixel (two soft balls a figure, `setCrew`). They exist only in the kept picture.
- The samples use their own sun shadow map (swapped in and out in `step()`), so live things always read the normal one;
  on the open floor it reaches `STILL.town` times further and trees, houses and lamp posts cast into it as well.
- Memory at the panel's size: about 28 bytes a pixel while shown and 24 more while sampling, given back `STILL.keep` s after the last
  sample (`slim()`), and 8 of the 28 with it while one picture is all there is; all of it goes in the blueprint, in a hidden tab and on Low (`free()`, `rest()`).
- Off switch: `?still=0`, or `factory.scene3d.stillOff = true` for an A/B in one page. No float targets, a shader that does
  not link or a draw that throws: `dropStill()` warns once and the normal path goes on.
- Auto never steps up because of a finished picture and ignores frames that take samples.
- What a frame at rest costs (2026-12-26): `render()` works matrices out once and turns three.js's own walk off for the
  frame's renders, so whatever is added or moved after that needs its own `updateMatrixWorld()`. `show()` gives three.js
  `watch.tops` (lights, topmost live things) instead of the whole scene; the lights must always be in it, another set of
  lights makes every shader be looked up again. A figure with `userData.reach` is left out while it is off the screen.
- Shader lookups on every frame come from: a see-through two-sided material without `forceSinglePass`, one material on plain
  and instanced (or skinned) meshes, instanced sets with and without instance colours on one material (`whiten()`, city.js).
- A window without the focus draws every second frame of a 60 Hz screen (24 ms gate in the loop).
- An endless CSS animation in a folded panel keeps the browser going through styles, layout, paint and layers on every refresh of
  the screen: `.p[inert]` pauses them (panels.css), layout.js writes `inert` only when it changes, `tickText()` does not count there.
- Tried and dropped (2026-12-28): not asking for the skipped frame (a 20 ms timer, then `requestAnimationFrame()`). Switched on and
  off in one page it saved nothing that repeats, and on a busy computer the steps got less even.
- Copies added to an instanced mesh (notes on the Test Lab's board) are drawn on top of the picture and wait for the next one
  until they have rested `STILL.grow` s: each used to cost a whole new picture. Copies taken away or moved are still urgent.

### Landing the next look (2026-12-25)

- Tone curves: the scene renderer always uses `CustomToneMapping`; `setTone()` in scene3d.js writes the exposure, and its
  SIGN picks the curve (negative: AgX, night). Never set `renderer.toneMapping` per theme again: on Low the curve is part of
  every material, and the switch rebuilt 57 programs (17 s frozen on an integrated card; 0.8 s now). post.js reads `sceneTone`.
- `Shell.setBoardDown()`: the billboard of a neighbour south of the open floor fades out (it filled the lower left corner).
- `#liveTabs` only shows shifts that wait for a building; seated ones have their tab in `#bldgBar` (class `seated`, still in
  the DOM, attention.js and palette.js click them there).
- The composer fires `sent` when an order went out; layout.js folds the box and lets go of the keys.
- README pictures are stills now (demo, buildings and replay were GIFs of the old shell).

## Standing orders (2026-12-26)
`server/standing.js` (pure) + the "standing orders" block in index.js; saved in `data/standing.json`. An order = prompt, folder, state file, mode, effort, worker cap. Each round is a new session (never `--resume`) that reads the state file, does one batch, rewrites it and ends; `armIdle()` closes a finished round after 30 s (open workers and background commands still hold it) and `roundEnded()` plans the next one as a schedule entry of kind `round`.
A limit, a lost connection or a restart starts the round over in a new session (`fireSchedule()`). Failures and rounds under 2 minutes back off 2 to 60 min; an answer with `ROUND: NOTHING LEFT` waits 30 min to 4 h. `keepStanding()` checks every 5 min that an order that is on has a round working or planned.
Stop or Clock out on a round, Stop in the Shift log, or cancelling its planned round all stop the order. API: `POST /api/standing`, `PUT|DELETE /api/standing/:id`, `POST /api/standing/:id/start|stop` (`{ now: true }` also ends the working round). Test: `test/standing.test.js`.
Same day: static files answer 304 by ETag, `/events?kinds=a,b` filters by kind, `attachPanels()` paints a history's portraits once at the end (`S.bulk`).

## What every shift gets (2026-12-27)
`shiftEnv()` in standing.js: commands move to the background after 4.5 minutes, before the workers' 5 minute cache runs out. Not where the owner switched background tasks off (environment or settings `env`): there the command would be killed. A foreground worker hears of the end of a moved command only while it is still at work, and its report stops the command (2 of 101 moved ones were lost that way in 4 days, before this), so the waiting rule in `workerRules()` covers moved commands. `output.js`: a PostToolUse http hook (`--settings data/runs/<id>/hooks.json`) posts each command's result to `POST /api/jobs/:id/output`; a success over 12,000 characters is saved in the session's own `tool-results` folder and answered with its beginning, end and path. Not `BASH_MAX_OUTPUT_LENGTH` or `bashOutputMaxChars`: both also cut a failed command's output to its first so many characters, with no file (tested on 2.1.354), so the error at the end was lost. No answer from the server means the whole output, as before.
Measured on a week of real shifts and left alone: 1 hour cache for foremen and 5 minutes for workers are the cheaper ones (the workers' is a setting since 2027-01-01, see "Cheaper by default"); a 200k compaction window is within 2% of the best.

## The server over weeks (2026-12-26)
- `server/history.js`: a shift's files are read in 1 MB pieces and events pass through as bytes. Never read a whole `.events.jsonl` or `.raw.jsonl` into a text: single files pass 100 MB. A line is an event when it ends in `"job":"<id>"}`; one cut short by a crash is skipped. `/transcript?from=<n>` sends only the entries after the first n.
- `server/log.js`: a line stays in memory until it is known to be on disk; after a failed write (full disk) the file goes on from its last good byte, nothing lost or doubled.
- An ended shift's raw stream is packed: `packLog()` in log.js leaves `<id>.raw.jsonl.gz` (22 real logs: a quarter of the size, 0.08 s of work per MB) once it is on the disk and reads back the same. Under 64 KB, or when anything fails, the plain file stays. Read one only through `rawLines()` or `openPacked()`: the pack counts, also when a plain file is still beside it. What a restart, shutdown or crash left is packed at the next start (`packRest()`), but only shifts with `packs` in their row, so those from before this keep their plain files. A damaged pack shows what still comes out of it, with a note at the end. A version from before this answers 404 for packed logs and leaves the `.gz` behind when a shift is removed: before going back, stop the server and run `gunzip data/jobs/*.raw.jsonl.gz` (Git Bash has it).
- `/api/stream?rows=1`: a `jobs` message brings `rows` (changed ones) and `ids` (the order) instead of the whole list; `connect()` in app.js puts them together. Rows of ended shifts must not be changed after `endRun()`: pages have them already (`settled`).
- `stuck()` in standing.js decides, `endStuck()` acts every minute, and only for rounds of standing orders (an ordinary shift may keep a dev server on purpose). 45 minutes of silence while a turn, a worker or a background command is open (longest silence of a healthy turn in 110 real shifts: about 10); 10 minutes for a round that never said a word, and for one that was told to end, has nothing open and is held by something it had started. A clock out in the middle of a turn changes nothing about that. Cut off in its turn = status `failed`, reason `stuck`. Silence is measured with `awake()`, which stands still while the computer sleeps. A session whose process ended counts as over after 10 s, also when a program it left behind still holds its output.
- Clocking out a round by hand sets its order to off at that moment and drops its plan (`endShift()`); an ordinary shift that is clocked out during a limit pause keeps its resume.
- A plan that finds its order's last round still alive is not dropped (`fireSchedule()`): it ends that round if it was told to end and has nothing open, and tries again after 5 s, or after a minute while it works.
- Restart without cutting work off: `POST /api/restart` (header `x-factory: 1`, from this computer only), `DELETE` takes it back, `/api/state` says `restarting: true` meanwhile. Working shifts finish, nothing starts by itself, shifts that only wait for an order are clocked out after 10 minutes at most. Planned rounds stand still meanwhile, so it is given up after 90 minutes, or after 20 with only ordinary shifts left (`restartGivenUp()` says why these).
- The hand-over has one rule: one server at a time owns the data and the orders (`owner` in index.js). Only the owner writes the shared lists, starts plans and takes changing requests (503 otherwise). The new files are loaded once as a trial (`FACTORY_CHECK`); then the old server stops owning, saves once, closes its port and starts the new one with its own process number in `FACTORY_AFTER`. The new one answers on the port but stays on standby until that process has ended (`ownWhenAlone()`; the launcher or the closed line to the old server says so too, because Windows reuses process numbers within seconds), which it does once the new one has answered `/api/pid` for 2 seconds. If the new one dies or says nothing for 30 s, the old one ends it and waits until it is gone for certain, however long that takes (the log says so), then takes the port back and owns again. A new version that fails after those 2 seconds is not caught. Why a restart was given up is in the server's log, in `restartNote` and on one line under the shift's status. Under `bin/lotlworks.js` the launcher starts the new one (`{ start: true }`) and the old one ends with code 85; otherwise it is started hidden and prints to `data/restart.log`.
- A server that fails (an error nobody caught) writes nothing more and leaves with code 70. `bin/lotlworks.js` ends the sessions it left (`server/leftovers.js`: a session that lives on would do the next round's work a second time), then (on Windows only once the list of running programs shows that none is left: without a list, which a very busy computer can fail to give in time, it ends nothing by number, says so in `data/crash.log` and waits) starts it again, three times in half an hour and ten times a day at most, also after a hard crash (out of memory) and when it does not come up after one. Why is in `data/crash.log`. What was cut off goes on as after any restart: a shift in its session, an order with its next round. A server that is closed, or ended from outside, stays closed. `scripts/launch-windows.ps1` therefore starts the launcher, not the server itself. Started with `node server/index.js`, nothing brings it back.
- From the failure until the next start the launcher holds the factory's port itself (127.0.0.1, same Host check): `/` says why nothing opens (what `say()` wrote since the failure, status 503, header `x-lotlworks-waiting`) and turns into the factory by itself; everything else is cut off as if nobody were there, because an open page's stream (EventSource) gives up for good on an answer that is not 200. A launcher that finds the port taken looks for that header and starts no server; `scripts/launch-windows.ps1` does too and opens the page. A port that somebody else holds is tried again every second, the wait goes on without the page. No lock file: it would stay after a power cut. Closed while it waits, it says that old sessions may still be running. On Windows what still has to end is also in `data/leftovers.json` from the first moment of the wait until a look finds none of it: closing the window, the Task Manager or signing out leave no time for a word, so the next start of the launcher reads the file, says so (page, `crash.log`) and first ends what is left, known by number and moment of birth as in the wait itself. That says enough only on the same computer, not restarted since and with a steady clock, so the file also holds the computer's name, its uptime and the time: when one of them does not fit, nothing is ended by it, the server just starts (`leftOpen()`, which says so unless it was surely a restart, after which nothing can be left). Clock and uptime drift apart by themselves, so nearly nine seconds a day more are allowed; what began in the last seconds before the failure, as many as the drift, is then left alone, because after a clock put back by as much a stranger looks the same. Not elsewhere: there is only the number, which can be another program's by then, and all of them are told to end in the moment the wait begins.
- Closing the terminal window is SIGHUP (Windows: about 5 seconds, then everything in it is ended; a process that does not listen for it ends at once). `shutdown()` in server/index.js saves as for Ctrl+C. On Windows it also writes what has to end into `data/leftovers.json` first, waits up to 4 seconds until `taskkill` is through (that one ends with the server: leaving after 0.3 seconds, as it used to, left the sessions under `claude.cmd` working) and deletes the file when all of them ended; if not, the next start ends them. The launcher needs no SIGHUP of its own.
- `data/leftovers.json` from another computer (a shared or copied folder) is never written over or deleted: this one writes `leftovers-<8 characters>.json` beside it. What the launcher says about a note it will not use reaches the page through `FACTORY_START_NOTE` (`startNote` in the state, the line under the update text, for a day). Its time goes along (`FACTORY_START_NOTE_AT`), to each next server too, so the day does not start over after a failure or an update.
- An open page whose stream breaks off: `public/link.js` opens it again every second and decides, `goneQuiet()` in app.js shows it. Only a `hello` counts as the factory (not any answer on the port), and only a try that failed 5 s after the break says it is gone (20 s while a queued restart hands over), never a timer, so a laptop that wakes up says nothing wrong. Until the next `hello`, `S.live` is empty and the open shifts in `S.jobs` carry `gone: true`; their tracks stay open and go on through `resync()`.
- A server that hangs keeps its connections, so it says `{"type":"beat"}` every 20 s and promises that in its hello (`beat`, in ms; without it nothing is expected: the page files may be newer than the server). `link.js` counts its own steps without a word (three), not time, so a sleeping or slowed page is not fooled; the notice comes about 60 to 80 s after the last word. The outage is measured with `performance.now()`.
- Inbox after loading or an outage: `catchUp()` (attention.js) looks up the newest question of each shift that waits with every hello. `factory.inbox.told` in the browser's storage holds the newest one the inbox has had per open shift, so a cleared one stays away.
- `catchUp()` waits 10 s for all its look-ups together, lands what is there, and a late answer lands by itself (given up after 60 s; of the late ones only the first rings).
- Tests: `test/rig.js` is a real server with a stand-in for Claude Code. `test/stuck.test.js`, `test/stuck-close.test.js`, `test/restart.test.js`, `test/crash.test.js`.

## The whole town's numbers, and names for the jobs (2026-12-27)
- `server/usage.js` (pure) + `data/usage.json`: money in half-hour steps, the last cost of each session, the last reading of the plan's two windows. Never add up `costUsd` of the shifts: Claude Code's number is that of the whole session and grows on through every shift that continues it. It is saved only when Claude Code ends by itself, so a session goes on from its last clean end, not from where a stopped shift had got to. `book()` takes the difference per shift, `close()` adds our estimate of a turn that was stopped and remembers a clean end, `catchUp()` at the start what the shift list knows and the ledger does not (so the first start needs no import). Demos never count.
- Pages get `usage` in `hello`, `/api/state` and a `usage` message (`tellUsage()`: when it changed, 1.5 s apart at most). The two windows are the account's own numbers from `rate_limit_event`, so they also move by work outside the factory, and only a working shift brings a new one; a window whose reset time has passed reads 0%.
- `#stats` is for all factories, whatever is on screen; the numbers of the shift on screen are in `#shiftNums` in its panel.
- `server/label.js` + `nameJob()`: the Secretary names each order given by hand (first one, and later messages of more than three words) with one small Haiku call beside the shift: no tools, no session, no settings. The Foreman has no part in it, so it also works when the front desk is skipped. The name is `meta.title` with `meta.named`; a continued shift shows the newest name of its session (`nameShifts()`). Until it comes, and when it fails, `shortTitle()`. Standing orders keep their own title. `FACTORY_NAMING=off` turns it off (the tests do, or their stand-in Claude gets calls it does not expect).

## A Foreman per factory (2026-12-27)
- **Who works where is the server's to say.** `server/buildings.js`: `pick()` gives a shift the building the owner chose
  (`building` in POST /api/jobs), else the one its session or standing order was in last, else the one quiet longest; null
  when all three are taken, and `moveIn()` hands out the one that comes free. It is `meta.building` and in `job.created`.
  The page seats by it (`settle()` in app.js, `seatIn()` in block.js); replays, older servers and a building still busy on
  this page fall back to the old rules. Before, every page decided for itself and a reload could move a shift.
- **Names and looks**: `config.factories[i].foreman` = { name, morph, hat }, changed with PUT /api/factories/<i>
  { foreman: {...} | null }. `staff.foreman` stays as the shared one: older data takes it over, and PUT /api/staff
  { foreman } changes all three. The Foreman's prompt gets the name of his own building (`staffFor`).
- **Page**: `STAFF.foreman` (sim.js) is a getter: the Foreman of the factory on screen. `syncForeman()` keeps it right on
  every change of view; for any other building ask `foremanOf(b)`. scene3d keeps one model per look (`seatForeman`).
- **The order box's live line** (`#lcFeed`) used to copy every row of the live feed, so it could show news of another
  factory. Now only steps of the shift on screen reach it (`ticker(text, color, true)`), it is emptied on a change of view,
  and `#lcWho` names its Foreman (the factory, while he has no name of his own).
- Colour `black`: for picking only, never dealt out to a hire (not in `MORPH_ORDER`).

## What the crew is told, and what it costs (2026-12-27)
- Measured on one day, 27 Dec (7 ordinary shifts, 110 workers; tokens weighted by price), the first since sessions compact at
  200k: workers are 90% of the cost, 73% of that in built-in general-purpose ones. 14% of the workers' cost is in steps with more
  than 150k tokens of conversation and 14% is rebuilding the cache after a pause over 5 minutes. Before (22 to 25 Dec) that was
  79 to 88% and 17 to 40%: do not use the old numbers. A new worker starts at about 35k.
- `workerRules()` (crew.js) goes to every worker, built-in and nested ones too (not to a forked one: it keeps the
  conversation's own prompt), with `--append-subagent-system-prompt-file`
  (`data/runs/<id>/workers.md`; Claude Code 2.1.261+, `--agents <file>` already needs 2.1.281). Tried with a real session: a
  general-purpose and a saved worker both had the text, the Foreman did not. Keep it short, and true for every job and toolset.
- 4 minutes, because a worker's cache lives 5: a longer quiet wait writes the whole conversation again at 12 times the price.
  The Foreman is not told so: his cache lives an hour, and looking in more often would cost him more.
- `foremanPrompt()` names each worker (id, name, title) and not what to hire him for: Claude Code lists all `--agents` with their
  descriptions and lists them again after each summary (`agent_listing_delta` in the session file). Factory briefs stay in the
  prompt whole: they hold the owner's "never" rules.
- Tests: `test/prompts.test.js`.

## The Shipping Dock shows what leaves (2026-12-28)

- `sim.parcels` is for the eye only (sim.js `layParcel`, `sendParcel`, `stepParcels`): a parcel lies on the rollers until its tool's
  result is in, then rides through the door (`RIDE` s) and its words (`shipWords`) stay on the label a moment longer. A failed tool's
  parcel goes away. Nothing in the sim waits for it, and `truck.crates` counts as before; renderers draw `sim.loaded`, which
  goes up when a parcel lands. `parcelAt()`, `parcelsSeen()` and `shipping()` are shared by both views. A replay jump clears the list.
- The truck does not leave while a parcel is still to be loaded, so a worker in the background gets theirs away. What will never
  have a result is taken off the rollers by `dropUnsent()`: the Foreman's at the end of the turn, a worker's when they are done,
  everybody's at the end of the shift, and a tool given up after `TOOL_CAP`.
- The Foreman stays in the office, so their shipment comes through the ship pipe (`pipeParcel`) and hops onto the rollers; from there
  it goes like a worker's. The result may be in before it lands (`p.ok`). It is not in `truck.crates`: the answer's crate sends the truck off.
  After a jump, one whose tool still runs lies on the rollers. `SendMessage` gets no parcel, from anybody: it goes to another agent.
- 3D: three copies of a truck crate are in the one skinned mesh of the moving parts, so they cost no draw; the lamp over the door is one.
  `skinNodes()` takes rest poses from the meshes: taken from the bones, whatever was hidden at that moment (the truck's
  crates) had scale 0 as its rest pose and never showed again. The two boxes modelled onto the rollers are cut away (`clearBelt`).

## Low windows (2026-12-31)
- 2D town: the scale of the plan decides, not the width of the panel. Under `FULL_PLATES` px per metre the plates have fixed places (`smallTown()`).
- Upright phone up to 780 px high, 2D view: the open order box leaves the sheet 7rem (style.css, next to `.sheet2d`); its buttons stick to its lower edge.
- Shift log under 500 px high: the sheet scrolls as one (panels.css), its title and Close stay on top. Both boxes have `scroll-padding-block`, or Tab leaves the focus behind the bar that stays.
- Shift log, any height: many plans scroll in `.sched`; `.shift-list` keeps 10rem, a day and two rows.
- Phone held sideways, 2D view: the open order box stands beside the sheet (`--side`, style.css), not over it.
- Phone held sideways, 3D view: the order box has a two-line field and its buttons stay at the bottom edge (`sticky`, style.css). Under 360 px wide the numbers at the top stand under their words (world.css).
- `.order` is never wider than twice the way from `--cx` to the nearer edge of the window, else Talk pushes Send off the right side.

## Cheaper by default (2027-01-01)
Settings of new shifts, in config.json, set in Hiring hall > Settings (`THRIFTY` and `CLEAN` in index.js). The environment's own value of a variable wins; an older Claude Code ignores those it does not know.
- `effort` (medium; '' = Claude Code's own): `--effort` and `CLAUDE_CODE_SUBAGENT_EFFORT`. A standing order's own effort wins for its rounds, a saved worker's `effort` for that worker. `code-reviewer` and `pr-reviewer` are high until their row has an `effort`, also an empty one.
- `maxWorkers` (0 = no cap): for a request that names none, a factory with 0 and a standing order with 0. Passed as `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`.
- No spending limit unless the owner sets one. A round stopped by one is followed by the next. For one version (#110) 3 workers and $25 were the defaults: a config.json with `guardSeen` is from it, and a 3 or a $25 in it is cleared once, at the next start, also where the owner had typed it (the file cannot tell).
- `workerCache` (5m or 1h): `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL`. Measured on a week of real shifts, 479 workers: 1 hour came out about 5% dearer, because most steps follow within 5 minutes and an hour-long write costs 2x input against 1.25x.
- Model and effort of a hire: the Foreman passes both on the Agent call (`PICKS` and `pickLines()` in crew.js; rounds and resumed shifts have the same prompt). The prompt has to say that the owner asks for it: the tool's own text says to pass `effort` only then. A call's value beats the worker's definition (effort: Claude Code 2.1.292+), so the crew list says what the owner has set on a saved worker and the Foreman leaves that out. It cannot know the model of a worker from the user's own agents folder. The front desk is fixed: Sonnet, medium. In a shift on Haiku the prompt and the front desk say haiku, so no hire is dearer than the Foreman. With `crewModel` on, FORCE decides the model and the prompt asks for an effort only.
- `CLAUDE_CODE_SUBAGENT_MODEL`, its `_FORCE` and `CLAUDE_CODE_EFFORT_LEVEL` in the server's own environment never reach a shift: a server started from inside a shift has the first two, and they would overrule the Foreman. Such a server (`CLAUDECODE` is set) also drops that shift's `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` and `CLAUDE_CODE_SUBAGENT_EFFORT`; outside a shift those two are the owner's and win.
- `total_cost_usd` counts from the start of the session, so a shift that continues one takes off what it began with (`costBefore` on `job.result`): from the ledger (`before()` in usage.js), or else the first report minus our own estimate of this shift.
- Test: `test/cheaper.test.js`.
