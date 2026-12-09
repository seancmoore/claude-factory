# Claude Factory

Visual front end for Claude Code multi-agent runs. You type an order in the "Main terminal"; the server runs
`claude -p --input-format stream-json --output-format stream-json --verbose` with a Foreman system prompt that tells the
main agent to delegate to subagents in parallel. Every subagent is an axolotl worker that walks to a station on a 3D
factory floor for each tool call. v1 2026-12-05 (2D canvas), v2 same day (3D, saved crew, live follow-ups, concurrent
shifts, per-worker cost, auto-resume). Zero npm dependencies, no build step. Open source (MIT); see README.md.
Rounds 1 to 3 (2026-12-08/09): dusk-and-gold 3D pass, rush hour demo, sound, Foreman panel, breaks, hand-off arcs,
seeded demos, catch-up stepping, and the planned-walk floor where nobody phases through anybody.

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
- `public/sim.js`: shared simulation (rooms, standing spots, worker action queue with lag-aware hurry, morph palettes).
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
  starts within 6 s) and `test/sound.test.js` (fake AudioContext).
- `public/scene3d.js`: Three.js renderer (vendored in `public/vendor`, import map not needed). HTML overlay for labels,
  tags, bubbles. Quality auto-drops shadows if slow. `window.factory.scene3d` is exposed for console debugging.
- `public/scene2d.js`: 2D blueprint renderer + `drawAxoPreview` used by roster/Hiring hall avatars.
- `public/app.js`: event reducer, scenes proxy (both scenes get every event), cost estimates calibrated from
  `modelUsage`, live tabs, Hiring hall (Factories / Saved crew / Settings), replay.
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
