# Claude Factory

**Watch Claude Code's subagents work on a 3D factory floor.**

You give an order to the foreman (the main Claude Code agent). It splits the job up and hires a crew of axolotl workers (subagents). Every tool call is a trip across the floor. Reading files sends a worker to the Archive, shell commands go to the Engine Room, and web searches go to the Radio Room. When a worker finishes, it carries its report back to the foreman's inbox, and the final answer ships out on the truck.

![The factory floor mid-shift](docs/floor.jpg)

It runs on your machine on top of the real `claude` CLI, so you see what your agents are actually doing, live.

<p>
  <img src="docs/closeup.png" width="49%" alt="A worker running a command, up close">
  <img src="docs/hiring-hall.png" width="49%" alt="The Hiring hall with a saved stingy-shopper worker">
</p>

## Features

- **3D factory floor** (Three.js, no build step). It has ten rooms with working machines: a satellite dish that spins faster during web searches, pistons and blinking server racks during shell commands, robot arms and a conveyor belt during edits, and a switchboard that lights up for MCP tools. Pneumatic tubes carry tickets, orders and answers between rooms. You can orbit, pan, zoom and follow any worker. There's also a flat **Blueprint** view, and day and night themes.
- **Axolotl crew.** Twelve color morphs and ten hats, and the hat shows the worker type. Workers walk, carry tools, think with their chin in their hand, glance at the camera and wave when they clock in.
- **Workers for rehire.** In the Hiring hall you can save a worker with a name, a look, a working style and a toolset, for example *Penny, a stingy shopper who always checks coupon codes and the price after shipping and tax*. Saved workers become real Claude Code custom subagents (`--agents`).
- **Factories.** A factory groups saved workers with a brief and some defaults, such as "Personal shopping", "Code shop" or "Research desk". The foreman reads the brief and rehires your saved crew when their specialty fits. You can also limit it to *only* your saved crew.
- **✨ Auto (default).** You don't have to pick anything. Every saved worker is on call and the foreman decides which factory each order belongs to. A grocery question goes to your grocery crew, and a code review goes to your code shop.
- **The foreman builds crews for you.** Say "set up a reusable factory for my weekly grocery shopping" and the foreman designs the workers (names, styles, tools, looks) and saves them to the Hiring hall. Next time, just give the order.
- **Talk to a running shift.** Sessions stay open, so you can send follow-up orders to the foreman while the crew works.
- **Run as many shifts as you like** at the same time, and switch between them with the live tabs.
- **Per-worker cost.** See tokens and an estimated cost for each worker, calibrated against the cost Claude Code reports.
- **Auto-resume after usage limits.** If a shift hits your plan's limit, the factory pauses and picks it back up when the limit resets.
- **Replay.** Every shift is saved. Scrub through it at 1× to 8×, or download the raw Claude stream.
- **Demo shifts.** Scripted shifts that use no tokens, so you can see it working before you spend anything.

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
                                                     sim.js (who walks where) ─▶ scene3d.js / scene2d.js
```

- `server/normalize.js` turns Claude Code's stream into factory events. Subagent traffic is tagged with `parent_tool_use_id`, which ties every tool call to the worker that made it.
- `public/sim.js` is the shared simulation: routes, stations, the action queue, and catch-up logic so animation keeps pace with fast streams.
- `public/scene3d.js` renders it in 3D. `public/scene2d.js` renders the flat blueprint view.
- Shifts are saved as JSONL in `data/jobs/` and replayed through the same code path.

Run the tests with `npm test`.

## Contributing

Issues and pull requests are welcome. Some ideas: new rooms or machines, more hats, sound design, a mobile layout, or agent-to-agent hand-off animations. Keep the zero-dependency, no-build setup.

## License

MIT. Three.js is bundled under its own MIT license in `public/vendor/`.

Claude Factory is an independent project and isn't affiliated with or endorsed by Anthropic.
