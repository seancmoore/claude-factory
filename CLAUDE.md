# Claude Factory

Visual front end for Claude Code multi-agent runs. You type an order in the "Main terminal"; the server runs
`claude -p --input-format stream-json --output-format stream-json --verbose` with a Foreman system prompt that tells the
main agent to delegate to subagents in parallel. Every subagent is an axolotl worker that walks to a station on a 3D
factory floor for each tool call. v1 2026-12-05 (2D canvas), v2 same day (3D, saved crew, live follow-ups, concurrent
shifts, per-worker cost, auto-resume). Zero npm dependencies, no build step. Open source (MIT); see README.md.
Rounds 1 to 3 (2026-12-08/09): dusk-and-gold 3D pass, rush hour demo, sound, Foreman panel, breaks, hand-off arcs,
seeded demos, catch-up stepping, and the planned-walk floor where nobody phases through anybody.
Round 4 (2026-12-09): three buildings on one block. Up to three shifts each get their own floor (one `FloorSim` per
building in each scene); the focused building is drawn in full, the other two are closed shells.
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
  `assignAvoiding()` keeps the owner's picked building free for other shifts until it is the last one; the Hiring hall
  waits for focus to leave a field before re-rendering on a crew broadcast; single-key shortcuts ignore Ctrl/Alt/Meta
  and the open hall.
- Render: no particles spawn while the blueprint is shown; the unused skyline theme's GPU texture is disposed; fewer
  per-frame allocations. Sound: a gesture that wakes audio re-arms the idle suspend.
- CI: Linux and Windows on Node 18/22/24 gate; macOS on Node 22 is advisory; 10 min job timeout.
Code pass 3 (2026-12-15), behavior worth knowing:
- Server: `readBody` joins raw chunks before UTF-8 decoding; the cap is `BODY_MAX` = 2,000,000 bytes (one 413).
  Ended shifts' parsed raw.jsonl lines are cached (`endedCache`, last 2 shifts, 60 s, checked by size + mtime).
  Clock out during a usage-limit pause keeps the scheduled resume on purpose; Stop cancels it.
- Normalizer: worker records keep their `parent`. A turn's `result` does not close foreground helpers under a still
  running background worker; that worker's task_notification closes any it left open. A launch ack after a fast
  background worker already finished is dropped. `compactInput` clips nested values too, in tiers, to about 6 KB of
  JSON per event (full input stays in raw.jsonl). `summarize` tolerates a null input.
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
- Inbox: `public/attention-rules.js` (pure: `classify(ev, job)`, dedupe by `job:seq`, 12-hour clock) +
  `public/attention.js` (own EventSource, `#btnInbox` bell + `#inbox` popover, opt-in desktop notifications).
  A demo's `job.result` counts as "Answer ready" (demos never send `job.status waiting`).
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
  after a limit stop "Stopped by its limit" + "Continue with a higher limit" (raises the saved caps 50%, checks
  `#optResume`, focuses `#prompt`). It also adds the limit lines to `#log` (app.js only shows error-looking stderr).
  Reads the viewed track's events, polls once a second, no own EventSource. Tests: `test/guard.test.js` (pure +
  spawned-server demos with `guard`).

## Run
- `npm start` (bin/claude-factory.js) starts the server and opens the browser. `npm test` runs node:test suites.
- Windows: `scripts/launch-windows.ps1` (desktop shortcut "Claude Factory") starts it hidden + Chrome `--app`.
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
  - Crew Desks has one row of 6 desks (`DESKS`) plus 9 places along the south wall (`DESK_SPARE`): two facing rows cannot
    fit a walkway with `CLEAR` on both sides in a 180 px room. `w.desk` is always a valid index; `w.hasDesk` says if it is real.
- `public/sound.js`: WebAudio synth (no audio files), off by default (header button, Settings switch and volume); all
  tuning lives in its MIX, HUM and CUES tables.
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
- `public/scene3d.js`: Three.js renderer (vendored in `public/vendor`, import map not needed). HTML overlay for labels,
  tags, bubbles. Quality auto-drops shadows if slow. `window.factory.scene3d` is exposed for console debugging.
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
- `public/city.js`: `City` (everything outside the buildings, laid out from `{ lots, truckReach, streets, parks }`:
  sidewalks, ring road with cabs around the whole block, river, bridge and skyline rows behind it, lamps, infill
  blocks) and `Shell` (a closed building: walls and roof, windows, beacon, truck; four draw calls, no per-worker
  meshes; `STATUS_COLORS`, the same colours as the DOM chips `.bc > i.<status>` and `STATUS_TINT` in scene2d.js:
  running gold, waiting green, done blue, failed red). Every truck leaves east from its dock; building 1's runs down the cross street between
  2 and 3. The ring road lies east of every truck's turning point, so no cab crosses a truck road.
- `public/scene2d.js`: 2D blueprint renderer + `drawAxoPreview` used by roster/Hiring hall avatars. Draws building
  `focus` as before (drawing code reads the focused sim through getters; the title block says "BUILDING n OF 3");
  the block view (`drawBlock()`) is all three plans side by side with crew as dots, and a click picks a building.
- `public/app.js`: event reducer, scenes proxy (both scenes get every event), cost estimates calibrated from
  `modelUsage`, live tabs, Hiring hall (Factories / Saved crew / Settings), replay.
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
  Also: the Foreman panel (click him in either view), shift log search + All/Live/Done/Failed chips + "Run again"
  (a demo re-arms as a demo, never a real shift), `?seed=` for repeatable demos, roster DOM diffing (`setHTML`), the
  P perf readout (`window.factory.perf`), hats incl. bucket/flower/party, and unsaved-edit warnings on every way out of
  a Hiring hall editor (close, tab, list row).

## Raw shapes (claude 2.1.296)
`parent_tool_use_id` on subagent lines; system `task_started|task_progress|task_updated|task_notification`;
`result` has `modelUsage{model:{costUSD,...}}`, `total_cost_usd` (cumulative per session), `subagent_stats`.
Usage-limit result: `is_error:true`, text "You've hit your session limit · resets 2:30am (TZ)".

## Access modes
- Read only: `dontAsk` + allowedTools read set + `--disallowedTools Bash PowerShell`.
- Read + edit: same plus Edit/Write/NotebookEdit.
- Full: `--dangerously-skip-permissions` (the user's own Claude Code hooks still apply).
