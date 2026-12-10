# Claude Factory

**Watch Claude Code's subagents work on a 3D factory floor.**

You give an order to the foreman (the main Claude Code agent). It splits the job up and hires a crew of axolotl workers (subagents). Every tool call is a trip across the floor. Reading files sends a worker to the Archive, shell commands go to the Engine Room, and web searches go to the Radio Room. When a worker finishes, it carries its report back to the foreman's inbox, and the final answer ships out on the truck.

![The factory floor mid-shift](docs/floor.jpg)

There are three factory buildings on one city block, so up to three shifts can each have a floor of their own at the same time.

It runs on your machine on top of the real `claude` CLI, so you see what your agents are actually doing, live.

<p>
  <img src="docs/closeup.png" width="49%" alt="A worker running a command, up close">
  <img src="docs/hiring-hall.png" width="49%" alt="The Hiring hall with a saved stingy-shopper worker">
</p>

## Features

- **3D factory floor** (Three.js, no build step). It has ten rooms with working machines: a satellite dish that spins faster during web searches, pistons and blinking server racks during shell commands, robot arms and a conveyor belt during edits, and a switchboard that lights up for MCP tools. Pneumatic tubes carry tickets, orders and answers between rooms. You can orbit, pan, zoom and follow any worker. There's also a flat **Blueprint** view, and day and night themes.
- **Three factories on one block.** Each live shift gets a building to itself, and a new shift takes the first free one. The building you are looking at is opened up so you can see the whole floor. The other two stay closed, but their windows light up as their crews grow, a light on the roof shows the status (running, waiting for you, done or failed), and a label shows how many workers are inside. Crews in the closed buildings keep working the whole time, so when you switch over everyone is already where they should be.
- **Switch buildings, or see the whole block.** The chips at the top left of the floor show each building's status, its shift and how many workers are on its floor. Click a chip, or click a building, and the camera flies there while the log, roster and stats switch to that shift. Press **B** or the **Block** chip to pull back and see all three at once. In 3D, zooming far out does the same, and zooming into a building opens it. In the Blueprint view the block is three small plans side by side.
- **Finished floors stay on show.** When a shift ends, its building keeps the floor as it was until a new shift needs the space. With all three in use, the building that finished longest ago is cleared first. The shift itself is still in the shift log.
- **Axolotl crew.** Twelve color morphs and twelve hats (bucket, flower and party hats among them), and the hat shows the worker type. Workers walk, carry tools, think with their chin in their hand, glance around when they have a moment and wave when they clock in.
- **Nobody walks through anybody.** Every worker has a floor footprint, every standing spot keeps clear of furniture, walls and the next worker, and every walk is planned so that no two characters ever come within 40 floor pixels of each other. Walkers keep right in the aisles, take turns at doors, and wait where they stand until the way is clear. A full room means waiting at your desk for the next free spot, never doubling up.
- **Breaks.** A worker with nothing to do for a while wanders off to the lobby for a breather with a cup, and heads straight back when work arrives.
- **Hand-offs you can see.** A finished report flies to the foreman's inbox in an arc, and so does the call when a worker hires a helper of their own.
- **The Foreman panel.** Click the foreman to see what the main agent has been doing: turns, tools, tokens, who it hired, its recent activity and its latest answer.
- **Sound (off by default).** A soft synthesized soundscape: a hum that follows how busy the floor is, and a small cue for each station, each hire and each report. Switch it on with the speaker button in the header or in Hiring hall, Settings, where the volume slider also lives. No audio files, and nothing plays until you turn it on.
- **Workers for rehire.** In the Hiring hall you can save a worker with a name, a look, a working style and a toolset, for example *Penny, a stingy shopper who always checks coupon codes and the price after shipping and tax*. Saved workers become real Claude Code custom subagents (`--agents`).
- **Factories.** A factory groups saved workers with a brief and some defaults, such as "Personal shopping", "Code shop" or "Research desk". The foreman reads the brief and rehires your saved crew when their specialty fits. You can also limit it to *only* your saved crew.
- **✨ Auto (default).** You don't have to pick anything. Every saved worker is on call and the foreman decides which factory each order belongs to. A grocery question goes to your grocery crew, and a code review goes to your code shop.
- **The foreman builds crews for you.** Say "set up a reusable factory for my weekly grocery shopping" and the foreman designs the workers (names, styles, tools, looks) and saves them to the Hiring hall. Next time, just give the order.
- **Talk to a running shift.** Sessions stay open, so you can send follow-up orders to the foreman while the crew works.
- **Run as many shifts as you like** at the same time, and switch between them with the live tabs or the building chips. Each tab shows which building its shift is in. A fourth shift runs like any other while all three buildings are busy: its log, roster and stats are live, its tab says "waiting", and its crew moves into the first building that finishes, first come first served. If you refresh the page, the running shifts are given buildings again in the order they started.
- **Per-worker cost.** See tokens and an estimated cost for each worker, calibrated against the cost Claude Code reports.
- **Auto-resume after usage limits.** If a shift hits your plan's limit, the factory pauses and picks it back up when the limit resets.
- **Replay.** Every shift is saved. Scrub through it at 1× to 8×, or download the raw Claude stream. A replay plays in a building just like a live shift (a free one, or the one that finished longest ago) and gives it back when you close the replay.
- **Shift log.** Search past shifts by their order text, filter them with the All, Live, Done and Failed chips, and press **Run again** to put an old order back in the terminal. A demo you run again stays a demo: it never turns into a real shift.
- **Demo shifts.** Scripted shifts that use no tokens, so you can see it working before you spend anything. Type "rush hour" before pressing Demo for a packed floor with twelve workers, or "find me a winter jacket" for the shopping crew. Add `?seed=42` to the address to make every demo from that tab play out the same way each time.
- **Keeps up in a background tab.** If the browser throttles the page, the floor replays the time it missed as soon as it gets a frame, so the workers are always where the event stream says they are.
- **Performance readout.** Press **P** to show frames per second, the worst frame, and (in 3D) draw calls and triangles.

## Quick start

You need [Node.js](https://nodejs.org) 18+ and [Claude Code](https://docs.anthropic.com/en/docs/claude-code) installed and logged in (`claude` should work in your terminal).

```bash
git clone https://github.com/seancmoore/claude-factory.git
cd claude-factory
npm start
```

That opens http://127.0.0.1:8795. There are no dependencies to install. Click **Watch a demo shift** to see it without spending tokens, or type an order and press **Start shift**.

Options: `npm start -- --port 9000 --no-open`. Environment variables:

| Variable | What it does |
|---|---|
| `FACTORY_PORT` | Port (default `8795`) |
| `FACTORY_WORKSPACE` | Default working folder for shifts (default `./workspace`) |
| `FACTORY_DATA` | Where shifts, saved crew and settings are stored (default `./data`) |
| `CLAUDE_BIN` | Path to the `claude` binary if it isn't found automatically |

On Windows, `scripts/launch-windows.ps1` starts the server in the background and opens it as a Chrome app window. Point a desktop shortcut at it.

## Access levels

Each shift runs with one of three access levels:

| Access | What the crew can do |
|---|---|
| **Read only** (default) | Read files, search the web, plan. Shell commands and edits are blocked. |
| **Read + edit files** | Also edit and create files. Shell commands are still blocked. |
| **Full** | Everything, using `--dangerously-skip-permissions`. Use it only in folders you trust the crew with. |

The server binds to `127.0.0.1` only and rejects requests from other origins. Don't expose it to a network: it can run Claude Code on your machine.

## Saved workers, explained

A saved worker is a Claude Code custom subagent that Claude Factory manages for you:

| Field | Becomes |
|---|---|
| Worker id (`stingy-shopper`) | the `subagent_type` the foreman hires |
| Name, role, "hire them for" | the agent's description, which the foreman reads |
| Working style | the agent's system prompt |
| Tools | the agent's tool allowlist: read only, research, research + edits, or everything |
| Model | the agent's model (or the same as the shift) |

Put workers on a factory and they're passed to every shift run under it. Your crew lives in `data/crew.json`, and each saved worker keeps a record of how often it has been hired.

## How it works

```
your order ─▶ server (Node, zero deps) ─▶ claude -p --input-format stream-json --output-format stream-json --verbose
                     │                                        │
                     │◀──────────── stream-json lines ─────────┘
                     ▼
              normalize.js  ─▶ factory events (worker.spawn, worker.tool, worker.done, …) ─▶ SSE ─▶ browser
                                                                                              │
                                    app.js + block.js (which shift is in which building) ◀────┘
                                                     │
                                    sim.js, one per building (who walks where) ─▶ scene3d.js / scene2d.js
```

- `server/normalize.js` turns Claude Code's stream into factory events. Subagent traffic is tagged with `parent_tool_use_id`, which ties every tool call to the worker that made it.
- `public/block.js` holds the rules for who gets which building: first free building, then the one that finished longest ago, otherwise wait in line. It is a small file with no page code in it, so `npm test` can check every rule.
- `public/sim.js` is the shared simulation: rooms, standing spots, the action queue, walk planning, and catch-up logic so animation keeps pace with fast streams and throttled tabs. It describes one factory floor, and each view runs three copies of it, one per building, all the time. Three tables in it are worth knowing:
  - `FOOT` is the floor one character takes up (`{ half: 30, front: 30, back: 26 }` floor pixels: half the width, the reach ahead, the reach behind). Both renderers draw workers to fit it at every zoom.
  - `PROPS` lists the footprint of every solid piece of furniture as each view draws it. Standing spots and walking routes are tested against it, so if you move furniture in a renderer, update its row.
  - `SLOTS`, `OVERFLOW`, `POOLS` and `BREAK_SPOTS` are the places workers may stand. `npm test` checks every one of them against `FOOT`, `PROPS` and the walls, and plays whole seeded demos to check that nobody ever comes within `CLEAR` (40 px) of anybody else.
- `public/sound.js` is the synthesized sound layer. All of its tuning lives in three tables at the top (`MIX`, `HUM`, `CUES`).
- `public/scene3d.js` renders the block in 3D: the building you are looking at in full, the other two as closed buildings. `public/city.js` draws those closed buildings and the city around the block (the ring road with its cabs, the river and bridge, the skyline). `public/scene2d.js` renders the flat blueprint view.
- `public/app.js` keeps one record per shift, sends each shift's events to its own building whether or not you are looking at it, and fills the log, roster and stats for the shift you are viewing.
- Shifts are saved as JSONL in `data/jobs/` and replayed through the same code path.

Run the tests with `npm test`.

## Contributing

Issues and pull requests are welcome. Some ideas: new rooms or machines, more hats, more break spots, a mobile layout, or one shared furniture table that both renderers draw from. Keep the zero-dependency, no-build setup, and keep `npm test` green: it is what stops workers walking through each other.

## License

MIT. Three.js is bundled under its own MIT license in `public/vendor/`.

Claude Factory is an independent project and isn't affiliated with or endorsed by Anthropic.
