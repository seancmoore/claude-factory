# Lotlworks

**Watch Claude Code's subagents work on a 3D factory floor.**

Formerly Claude Factory.

![A rush hour shift at night: axolotl workers in hard hats, berets and beanies walk between the Archive, the Crew Desks, the Assembly Line and the Engine Room of a cut-away factory, the crowned Foreman at his desk](docs/hero.jpg)

<p>
  <img src="docs/strip-lineup.jpg" width="32%" alt="The crew line-up: the crowned Foreman in his waistcoat among axolotl workers in pastel colors and hats">
  <img src="docs/strip-block.jpg" width="32%" alt="The city block at dusk: three toy-brick factories with lit windows, a river and the far city, under a soft tilt-shift blur">
  <img src="docs/strip-blueprint.jpg" width="32%" alt="The Blueprint view: the same factory drawn as a cyanotype plan with room plates, furniture symbols and crew tokens">
</p>

You give an order to the foreman (the main Claude Code agent). It splits the job up and hires a crew of axolotl workers (subagents). Every tool call is a trip across the floor. Reading files sends a worker to the Archive, shell commands go to the Engine Room, and web searches go to the Radio Room. When a worker finishes, it carries its report back to the foreman's inbox, and the final answer ships out on the truck.

![The conversation open during a rush hour shift: the Foreman's plan and hires on the left, twelve workers on the 3D floor, their faces along the right edge](docs/floor.jpg)

There are three factory buildings on one city block, so up to three shifts can each have a floor of their own at the same time.

It runs on your machine on top of the real `claude` CLI, so you see what your agents are actually doing, live.

![The first seconds of a demo shift: the Foreman says how he splits the work and the first workers clock in at the Lobby](docs/demo.jpg)

**Contents:** [Quick start](#quick-start) · [Update](#update-to-a-new-version) · [Tutorial](#tutorial) · [Keyboard shortcuts](#keyboard-shortcuts) · [Features](#features) · [Harbor](#the-harbor-ideas-from-videos-you-send) · [Access levels](#access-levels) · [Saved workers](#saved-workers-explained) · [How it works](#how-it-works) · [Troubleshooting](#troubleshooting)

## Quick start

You need [Node.js](https://nodejs.org) 18+ and [Claude Code](https://docs.anthropic.com/en/docs/claude-code) installed and logged in (`claude` should work in your terminal).

```bash
git clone https://github.com/seancmoore/lotlworks.git
cd lotlworks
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

On Windows, `scripts/launch-windows.ps1` starts the server in the background and opens it as a Chrome app window. Point a desktop shortcut at it; its icon is `public/lotlworks.ico`.

## Update to a new version

**Cloned it as `claude-factory`?** Update as usual. Your folder can keep its name, the old repo address forwards to the new one, and `bin/claude-factory.js` still starts the app. Only a desktop shortcut that uses the old icon needs the new one, `public/lotlworks.ico`.

Your shifts, saved crew and settings live in `data/`, which git ignores, so an update leaves them alone. Restarting the server interrupts every running shift, so let those save their work first.

**Or let the factory do it.** Run `git pull`, then ask the running factory to restart once its shifts are done. Nothing is cut off, no planned work starts meanwhile, and the new version goes on with the plans by itself:

```bash
curl -X POST -H "x-factory: 1" http://127.0.0.1:8795/api/restart
```

By hand:

1. **Pause the work.** Send each running shift a message such as *Save your progress and the next steps, then stop.* When it says it is done, press **Clock out**.
2. **Stop the server.** Press Ctrl+C in its terminal. If you started it with `scripts/launch-windows.ps1` there is no terminal, so run this in PowerShell instead:

   ```powershell
   Get-NetTCPConnection -LocalPort 8795 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess }
   ```

3. **Get the new version** from the `lotlworks` folder (or whatever your clone is called):

   ```bash
   git pull
   npm test
   ```

   There is nothing to install or build. `npm test` is optional and takes about a minute.
4. **Start it again** with `npm start` (or your desktop shortcut) and reload any page that was open.
5. **Pick the work back up.** Press **Continue** on the start screen, or next to the shift in the **Shift log**. The shift opens with its old settings and an order ready to send, so press Enter or write your own. The crew keeps everything it knew, but helpers and background commands from before the restart are gone, so ask it to check what they left behind.

A shift that was still working when the server stopped carries on by itself about 15 seconds after the new one starts, so step 1 is there to give it a clean place to pick up from. Press **Clock out** or **Stop** first if you don't want that.

To go back, pick an older version from the [Releases page](https://github.com/seancmoore/lotlworks/releases) or from `git log --oneline`, then `git checkout <tag or commit>` and start the server again. Do not go back further than commit `72b2036`: older versions cannot read the packed shift logs. `git checkout main` returns you to the newest one.

## Tutorial

Every picture below comes from demo shifts, so you can follow along without spending a token.

### 1. Start it

Run `npm start`. The page opens over the town, with a sign over each of your three factories and one box at the bottom for your order. Everything else is folded away until you need it: the conversation opens on the left, the crew on the right, and **Menu** at the top right holds the rest (Hiring hall, Shift log, Reports, Insights, Settings, sound, day or night). Click a sign to choose the factory, click one of the sample orders to put it in the box, or press Watch a demo shift.

![The start screen: the town at night with a neon sign over each factory and the order box at the bottom](docs/start.jpg)

### 2. Watch a demo shift

Click **Watch a demo shift**. The foreman reads the order, says how it will split the work, and hires a crew. Each worker clocks in at the lobby, picks up a ticket and walks to the room that matches its tool call. The picture near the top of this page shows the first few seconds.

For a busier floor, type `rush hour` in the order box and press **Demo** (twelve workers), or type `find me a winter jacket` and press **Demo** (the saved shopping crew).

### 3. Send a real order

1. Type what you want in the order box (press **/** to jump to it), for example *Audit the landing page for performance and accessibility problems and fix the easy ones.*
2. Click into the box and its settings appear under your text. Pick the **Folder** the crew should work in.
3. Pick an **Access** level. Read only is the default and the safest. See [Access levels](#access-levels).
4. Leave **Factory** on Auto unless you want one particular crew, and set the **Crew** slider to the most workers the foreman may hire at once.
5. Press **Start shift**.

Real shifts use your Claude Code plan or API credit like any other Claude Code session. The numbers at the top right count all factories together: what they used today at API prices, and how much of your plan's 5-hour and weekly windows is gone. Hover them (or press **N**) for this week's total. What one shift took stands at the top of its own panel.

While the shift runs the box folds into one line that says what the crew is doing. Press **Message** (or **/**) to write to the foreman. Each message goes to the foreman as a follow-up order. **Clock out** lets the foreman finish its turn and then closes the session. **Stop** ends the shift at once. A shift with nothing left to do says **Finished** and closes itself after the idle time set in Hiring hall, Settings (10 minutes unless you change it). It stays open while a background worker or command is still running, unless a command has been silent for 45 minutes.

When the answer is ready it opens on the left as a page to read. Fold it and it waits behind the **Talk** button.

The answer does not close with the shift. Open **Reports** (or press **A**) to read every answer the crew gave you, with the new ones marked. Write what comes next under any report and press **Pick up**: the shift reopens in the same session, with the same folder and access. The factory keeps your newest 200 shifts and their reports.

To carry on with a shift that has ended, press **Continue**. The button is in the order box while the shift is on screen, next to every past shift in the **Shift log**, and on the start screen for your latest one. It goes on in the same session, so the crew still knows everything from it.

### 4. Read the floor

| Room | What happens there |
|---|---|
| Foreman's Office | The main agent. Reports and the final answer land here. |
| Lobby | Workers clock in at the front desk, clock out, and take breaks. |
| Crew Desks | Thinking and writing. |
| Archive | Read, Grep and Glob, and shell commands that only look (`ls`, `cat`, `git log`). |
| Engine Room | Builds, servers, installs, git and every other program run from the shell. |
| Radio Room | Web search, web fetch and downloads (`curl`). |
| Assembly Line | Edit and Write, and files written or moved from the shell. |
| Test Lab | Tests, checks and quick scripts tried out in the shell; todos and plans. Results are pinned to its boards, green or red. |
| Switchboard | MCP tools, skills and everything else. |
| Shipping Dock | Pushes, deploys, sent messages and handed-over files; the final answer leaves on the truck. |

The speech bubble over a worker is the tool call it is making right now, and the live feed at the bottom of the floor lists the latest ones. Drag to pan, right-drag (or Shift-drag) to orbit and scroll to zoom. Press **?** on the floor for the station legend.

### 5. Look closer at a worker or the foreman

Click a worker on the floor, or a face at the right edge of the window. **W** opens the whole crew list. The camera follows the worker, and a card on the right shows its job ticket, every tool call it has made, its tokens and its estimated cost.

![Following one worker into the Archive: the camera on the floor and a card with the job ticket, tool calls, tokens and cost](docs/worker.jpg)

Click the foreman to see what the main agent has been doing: turns, tokens, who it hired, recent activity and its latest answer.

![The Foreman panel: the main agent's turns, tokens, the workers it hired and its latest activity](docs/foreman-panel.jpg)

### 6. Run several shifts and switch buildings

Press **New shift** while one is running to start another next to it. Each live shift gets its own building. The tabs at the top left show each building's name, status and worker count. Click a tab, a building or the sign over it to go there, and press **B** (or **Town**) to see the whole town.

<p>
  <img src="docs/buildings.jpg" width="44%" alt="Inside Factory 2 while the other two factories have shifts of their own">
  <img src="docs/block.jpg" width="54%" alt="The block view at dusk with three factories, each labelled with its shift and worker count">
</p>

**Menu**, Day shift (or **D**) switches to the day.

![The block view on a sunny afternoon: cream sidewalks, green parks, the river and the three factories casting soft shadows](docs/block-day.jpg)

### 7. Switch to the Blueprint

The **Blueprint** button at the bottom right swaps the 3D floor for a flat plan of the same shift. It is lighter on slow machines and easier to read when the floor is crowded. Its block view shows all three plans at once.

<p>
  <img src="docs/blueprint.jpg" width="49%" alt="The Blueprint view of one building: a cyanotype plan with dimensions, room plates and crew tokens">
  <img src="docs/blueprint-block.jpg" width="49%" alt="The Blueprint block view: a site plan with all three factories">
</p>

### 8. Replay a shift

Open the **Shift log** (or press **H**). Every shift is saved there. You can search by order text, filter by status, press **Run again** to load an old order back into the order box, or press **Replay** to watch the shift again at 1× to 8× and drag the bar to any moment.

![The Shift log with four demo shifts, each ready to watch or replay](docs/replay.jpg)

### 9. Save workers and build factories

Open the **Hiring hall** (or press **R**). Under **Saved crew** you give a worker a name, a color, a hat, a description the foreman reads when deciding whom to hire, a working style and a toolset. Press **Save** and the worker is on call for future shifts.

![The Hiring hall's Saved crew tab: Penny the stingy shopper on a turntable card, with her look, hat, tools and working style](docs/hiring-hall.jpg)

Every factory has its own **Foreman**, and the **Secretary** at the front desk turns each order into a clear brief before he plans it. The **harborer** sails on the harbor's ship and shows you its ideas, but he never works on an order. Under **Staff** you can give all five any name, color and hat, so you see at a glance who runs what. Their instructions are built in. To teach the Secretary your own terms, projects or standing rules, put them in `data/front-desk.md`; that file stays on your machine.

Every worker is an axolotl built in code: a body color, a hat, a face that changes with the work. Open `/lab.html` on a running server to see the whole crew in one place.

![The crew line-up from lab.html: the crowned Foreman in his waistcoat and headset among fourteen axolotl workers in pastel colors with hard hats, berets, a chef's hat, a top hat and a flower crown](docs/lineup.jpg)

Under **Factories** you group saved workers with a brief and defaults for access, model and crew size. Tick **Only hire these** to keep the foreman to your own crew.

![The Personal shopping factory: its tile shows its first three workers, and five saved workers are on call](docs/hall-factory.jpg)

You can also skip the forms. Give the foreman an order such as *set up a reusable factory for my weekly grocery shopping* and it designs the workers and saves them for you.

## Keyboard shortcuts

| Key | What it does |
|---|---|
| **/** | Write an order, or a message to the Foreman |
| **Enter** | Send it (Shift+Enter for a new line) |
| **T** | Open or fold the conversation |
| **W** | The crew list |
| **1** to **9** | Follow worker 1 to 9 |
| **.** | Just the world: hide every panel |
| **M** | Menu |
| **N** | More numbers |
| **D** | Day or night |
| **B** | The whole town, or back into the building |
| **V** | 3D floor or Blueprint |
| **Q** / **E** | Rotate the floor left / right |
| **F** | Fit the floor in view |
| **R** | Hiring hall |
| **H** | Shift log |
| **A** | Reports: every answer, and picking a shift back up |
| **Space** | Play or pause a replay |
| **P** | Performance readout |
| **I** | Shift insights |
| **C** | Files changed in the shift |
| **X** | Problems |
| **]** / **[** | Next / previous chapter in a replay |
| **Ctrl+K** | Command palette: jump to any command, building, worker or past shift |
| **?** | All keyboard shortcuts |
| **Esc** | Fold what is on top |

## Features

- **3D factory floor** (Three.js, no build step). It has ten rooms with working machines: a satellite dish that spins faster during web searches, pistons and blinking server racks during shell commands, robot arms and a conveyor belt during edits, and a switchboard that lights up for MCP tools. Pneumatic tubes carry tickets, orders and answers between rooms. You can orbit, pan, zoom and follow any worker. There's also a flat **Blueprint** view, and day and night themes: blue hour with a moon and warm windows, or a sunny afternoon. The block view looks like a tilt-shift photo of a model town, with the sky and horizon above it.
- **The factory is the page.** The 3D floor fills the window. Panels float over it, open one at a time on each side and fold away, and the camera moves over so what you are looking at stays in the open part. Press **.** to hide everything and just watch.
- **Three factories on one block.** Each live shift gets a building to itself, and a new shift takes the first free one. The building you are looking at is opened up so you can see the whole floor. The other two stay closed, but their windows light up as their crews grow, a light on the roof shows the status (running, waiting for you, done or failed), and a label shows how many workers are inside. Crews in the closed buildings keep working the whole time, so when you switch over everyone is already where they should be.
- **Switch buildings, or see the whole block.** The tabs at the top left show each building's name, its status and how many workers are on its floor. Click a tab, a building or its sign, and the camera flies there while the log, roster and stats switch to that shift. Press **B** or **Town** to pull back and see all three at once. In 3D, zooming far out does the same, and zooming into a building opens it. In the Blueprint view the block is three small plans side by side.
- **Name your factories.** They start as Factory 1, 2 and 3. Click the pencil on a tab or on the sign over a building (or double-click the tab, or press **Ctrl+K** and type "rename") and the new name goes up on the billboard and everywhere else. An empty name brings the old one back.
- **Finished floors stay on show.** When a shift ends, its building keeps the floor as it was until a new shift needs the space. With all three in use, the building that finished longest ago is cleared first. The shift itself is still in the shift log.
- **Axolotl crew.** Twelve color morphs and twelve hats (bucket, flower and party hats among them), and the hat shows the worker type. Workers walk, carry tools, think with their chin in their hand, glance around when they have a moment and wave when they clock in.
- **Nobody walks through anybody.** Every worker has a floor footprint, every standing spot keeps clear of furniture, walls and the next worker, and every walk is planned so that no two characters ever come within 40 floor pixels of each other. Walkers keep right in the aisles, take turns at doors, and wait where they stand until the way is clear. A full room means waiting at your desk for the next free spot, never doubling up.
- **Breaks.** A worker with nothing to do for a while wanders off to the lobby for a breather with a cup, and heads straight back when work arrives.
- **Hand-offs you can see.** A finished report flies to the foreman's inbox in an arc, and so does the call when a worker hires a helper of their own.
- **The Foreman panel.** Click the foreman to see what the main agent has been doing: turns, tools, tokens, who it hired, its recent activity and its latest answer.
- **Sound (off by default).** A soft synthesized soundscape: a hum that follows how busy the floor is, and a small cue for each station, each hire and each report. Switch it on in the Menu or in Hiring hall, Settings, where the volume slider also lives. No audio files, and nothing plays until you turn it on.
- **Workers for rehire.** In the Hiring hall you can save a worker with a name, a look, a working style and a toolset, for example *Penny, a stingy shopper who always checks coupon codes and the price after shipping and tax*. Saved workers become real Claude Code custom subagents (`--agents`).
- **Factories.** A factory groups saved workers with a brief and some defaults, such as "Personal shopping", "Code shop" or "Research desk". The foreman reads the brief and rehires your saved crew when their specialty fits. You can also limit it to *only* your saved crew.
- **Auto (default).** You don't have to pick anything. Every saved worker is on call and the foreman decides which factory each order belongs to. A grocery question goes to your grocery crew, and a code review goes to your code shop.
- **The foreman builds crews for you.** Say "set up a reusable factory for my weekly grocery shopping" and the foreman designs the workers (names, styles, tools, looks) and saves them to the Hiring hall. They can work in the same shift already: give the job with the order, or in your next message.
- **Talk to a running shift.** Sessions stay open, so you can send follow-up orders to the foreman while the crew works.
- **Run as many shifts as you like** at the same time, and switch between them with the building tabs. A fourth shift runs like any other while all three buildings are busy: its log, crew and numbers are live, it has a tab of its own that says "waiting", and its crew moves into the first building that finishes, first come first served. If you refresh the page, the running shifts are given buildings again in the order they started.
- **Per-worker cost.** See tokens and an estimated cost for each worker, calibrated against the cost Claude Code reports.
- **Shifts that carry on by themselves.** After a usage limit, a lost connection, the computer sleeping, or a restart in the middle of the work, the factory picks the shift back up without you. See [Running overnight](#running-overnight).
- **Reports.** Every answer in one place, one entry per piece of work, however many shifts it took. Search them, copy or export them, and pick the work back up from there.
- **Continue any shift.** Every real shift that has ended has a **Continue** button that goes on in the same session.
- **One model for the whole crew.** In Hiring hall, Settings you can run the Foreman and every worker of new shifts on one model, whatever a saved worker is set to. Off by default: the Foreman picks.
- **The right model for each job.** The Foreman picks a model and an effort for every worker it hires: Sonnet with low effort to find a file, Opus with high effort to review code. What you set on a saved worker stays. The Foreman itself thinks with medium effort. There is no cap on workers and no spending limit unless you set one. All of it can be changed in Hiring hall, Settings and with the Limits button.
- **Replay.** Every shift is saved. Scrub through it at 1× to 8×, or download the raw Claude stream. A replay plays in a building just like a live shift (a free one, or the one that finished longest ago) and gives it back when you close the replay.
- **Shift log.** Search past shifts by their order text, filter them with the All, Live, Done and Failed chips, and press **Run again** to put an old order back in the order box. A demo you run again stays a demo: it never turns into a real shift.
- **Demo shifts.** Scripted shifts that use no tokens, so you can see it working before you spend anything. Type "rush hour" before pressing Demo for a packed floor with twelve workers, or "find me a winter jacket" for the shopping crew. Add `?seed=42` to the address to make every demo from that tab play out the same way each time.
- **Keeps up in a background tab.** If the browser throttles the page, the floor replays the time it missed as soon as it gets a frame, so the workers are always where the event stream says they are.
- **Full transcripts.** In a worker's panel or the Foreman panel, **Full transcript** shows everything that worker saw and said: the job ticket, messages, tool calls with their full results, and errors, with filters and search. It keeps updating during a live shift.
- **Export a shift.** **Export** in the shift log (or **Export shift** under an answer) downloads a readable markdown dossier: the order, every worker with its tools and report, the answer, and anything that went wrong.
- **Inbox.** The bell at the top right collects what needs you: an answer that is ready, a shift waiting for your next order, a usage limit, a failed worker. Turn on desktop notifications there to hear about it while the tab is in the background.
- **Command palette.** Press **Ctrl+K** and type to run any command, open a building, a worker or a past shift. Press **?** for every shortcut.
- **Shift insights.** Press **I** (or Menu, Insights) for cost, time and shift counts by day, factory and model, the most expensive and longest shifts, and how often each saved worker was hired.
- **Files changed.** Press **C** (or the **Files** tab of the conversation) for every file the shift edited or wrote, with a line diff per change, which worker made it, and whether it applied or failed. A file that two workers both changed is flagged as a possible conflict.
- **Problems.** Every tool error, blocked tool, failed worker and usage limit in one list, each with a plain-English fix. A small warning appears under the crew's faces only when something went wrong; click it or press **X**.
- **Replay chapters.** The replay bar shows ticks for orders, hires, reports, failures and the answer. Hover a tick to see what happened, click it to jump there, or press **]** and **[** to step through them. The Chapters button lists them all.
- **The harbor.** Send a video to an inbox of your own, and the ideas in it arrive by cargo ship for you to hand to a factory. A history shows what recent checks brought and what you did with each idea. Locked until you set it up. See [The harbor](#the-harbor-ideas-from-videos-you-send).
- **Shift limits.** Set a cost, token or time limit with the **Limits** button under your order. A shift gets a heads up at 80% and is stopped at 100%, and you can raise the limit and carry on.
- **Performance readout.** Press **P** to show frames per second, the worst frame, and (in 3D) draw calls and triangles.

## The harbor: ideas from videos you send

You see a short video with a good tip, and then never do anything with it. The harbor is for that. Send the video to an inbox of your own, and a cargo ship brings the ideas in it to your factory.

![The harbor at night: a cargo ship with the harborer on its bow lies at the quay under a sign that says 4 new ideas, and four crates stand on the quay, one for each idea](docs/harbor-ship.jpg)

1. **You send a video.** For example, by message to a separate Instagram account that is only your inbox.
2. **The ship checks for new ones** when the factory starts, every 15 minutes after that (you can change this), and when you press **Check for new videos**.
3. **The ideas are listed.** Each one says what it would change, how sure the reader is, and where in the video it was. Your inbox program can add a warning to an idea that asks for something risky, such as installing a program.
4. **You choose.** Read an idea first, then send it to a factory, where it becomes an order like any other, or dismiss it. You can tick several and send them as one order. Nothing reaches a factory until you send it.

![The Harbor panel with made-up ideas: the harborer says that 4 new ideas are waiting, below him are the last and the next check, and each idea has the buttons Details, Send to a factory and Dismiss](docs/harbor-panel.jpg)

The harborer at the top says what is waiting. Below him you see when the last check was, when the next one is, and how many videos were read, failed or still need a file.

**Details** opens everything about one idea: its warnings first, then how sure the reader is, what was done with it, and the other ideas from the same video. If you sent it, you also see the shift it started, with its cost, and can open that shift.

![Details of a made-up idea: a warning that it asks to install a program, its low confidence, the time in the video and when it came in](docs/harbor-details.jpg)

**History** lists, day by day, what the latest checks brought and which ideas you sent, dismissed or brought back. Older checks drop off the list.

![The History tab with made-up entries for today and yesterday: checks that read a video, quiet checks in one line, one idea sent and one dismissed](docs/harbor-history.jpg)

Open it with a click on the ship in the **Town** view, or with **Harbor** in the menu.

**The harbor is locked until you set up your own.** It comes with no account and no inbox, and nobody shares one: your videos, your sign-ins and your ideas stay yours. Open the locked harbor for a step-by-step guide, with prompts that let Claude do much of the work with you. You need:

- an inbox, such as a new Instagram account with a private Meta app of your own, or just a folder you drop videos into
- an **inbox program** on your computer that fetches the videos and reads them. Lotlworks does not include one; the guide has a prompt, written for Instagram, with which Claude Code builds it for you
- a way to turn a video into text, such as ffmpeg with a speech-to-text model

Setting up Instagram takes a while and part of it is by hand. All steps, and what the program has to do, are in [docs/HARBOR.md](docs/HARBOR.md).

## Running overnight

You can leave shifts working and walk away. This is what happens when something gets in the way:

| What happens | What the factory does |
|---|---|
| The usage limit is hit | Waits for the reset, then carries on. |
| The internet drops | Waits until Claude can be reached again, then carries on. Being offline for hours does not use up its tries. |
| The computer sleeps | Nothing runs while it sleeps. After it wakes, a shift that lost its connection carries on once the network is back. |
| The server or the computer restarts | A shift that was in the middle of its work carries on about 15 seconds after you start the factory again, if that is within a day. |

The factory cannot keep a sleeping computer working, so for a full night of work:

- **Plug it in.** A laptop on battery stops when the battery is empty.
- **Turn off automatic sleep.** On Windows: Settings, System, Power & battery, Screen and sleep.
- **Mind the power button and the lid.** On most laptops both put the computer to sleep, whatever the setting above says. On Windows, Control Panel, Power Options, *Choose what the power buttons do* lets you pick *Turn off the display* for the button and *Do nothing* for the lid. Don't put a laptop that is still working in a bag.

To turn all of this off, use *Pick shifts back up by themselves* in Hiring hall, Settings. **Stop** always ends a shift for good, and the Shift log lists every shift that is waiting, with **Resume now** and a cancel button.

### Standing orders: work that repeats until you stop it

A standing order runs in rounds. Every round is a fresh, cheap session that reads a short state file, does one batch, saves and writes down what is next; then the next round starts by itself. It survives usage limits, lost connections and restarts, and backs off when rounds fail or nothing is left to do. Your orders sit at the top of the **Shift log** with a **Stop** button. For now they are created with a request:

```bash
curl -X POST http://127.0.0.1:8795/api/standing -H "x-factory: 1" -H "content-type: application/json" \
  -d "{\"title\":\"Tidy the docs\",\"prompt\":\"Improve the docs, one page at a time.\",\"cwd\":\"/path/to/project\",\"stateFile\":\"/path/to/project/STATE.md\",\"mode\":\"edits\",\"maxWorkers\":2}"
```

Rounds are built to be cheap. They start with the everyday tools only (add `"allTools": true` if yours needs connectors, skills or others) and use the 5 minute prompt cache.

Every shift, yours too, keeps successful command output over 12,000 characters in a file (Claude gets the beginning, the end and the path; a failed command's output is left as it is), and moves a command that takes more than 4.5 minutes to the background, because after five idle minutes a worker's whole conversation is paid for again. Workers are told to look at a moved command until it has ended, because their report stops it. The page shows long output the way Claude got it: beginning, end and path. Your own limits win: set `BASH_MAX_OUTPUT_LENGTH` or `BASH_MAX_TIMEOUT_MS` before starting the factory or in Claude Code's settings. With background tasks switched off (`CLAUDE_CODE_DISABLE_BACKGROUND_TASKS`) commands keep Claude Code's own limit.

## Access levels

Each shift runs with one of three access levels:

| Access | What the crew can do |
|---|---|
| **Read only** (default) | Read files, search the web, plan. Shell commands and edits are blocked. |
| **Read + edit files** | Also edit and create files. Shell commands are still blocked. |
| **Full** | Everything, using `--dangerously-skip-permissions`. Use it only in folders you trust the crew with. |

The server binds to `127.0.0.1` only and rejects requests from other origins. Don't expose it to a network: it can run Claude Code on your machine.

## Saved workers, explained

A saved worker is a Claude Code custom subagent that Lotlworks manages for you:

| Field | Becomes |
|---|---|
| Worker id (`stingy-shopper`) | the `subagent_type` the foreman hires |
| Name, role, "hire them for" | the agent's description, which the foreman reads |
| Working style | the agent's system prompt |
| Tools | the agent's tool allowlist: read only, research, research + edits, or everything |
| Model | the agent's model (or the Foreman picks for each job) |
| Effort | how hard the agent thinks (or the Foreman picks for each job) |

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
- `public/scene3d.js` renders the block in 3D: the building you are looking at in full, the other two as closed buildings. `public/shell.js` draws those closed buildings (each factory has its own look), `public/city.js` the city around the block (sidewalks, the ring road with its cars, the river and bridge, the far city), `public/skyline.js` the sky and horizon, and `public/post.js` the High and Balanced finish (ambient occlusion, bloom, the colour grade and the block view's tilt-shift). `public/scene2d.js` renders the flat blueprint view.
- `public/app.js` keeps one record per shift, sends each shift's events to its own building whether or not you are looking at it, and fills the log, roster and stats for the shift you are viewing.
- Shifts are saved as JSONL in `data/jobs/` and replayed through the same code path.

Run the tests with `npm test`.

## Troubleshooting

- **"claude" is not found.** Install Claude Code and check that `claude` runs in the same terminal. If it lives somewhere unusual, set `CLAUDE_BIN` to its full path.
- **The port is taken.** Run `npm start -- --port 9000` or set `FACTORY_PORT`.
- **The 3D floor is slow.** Switch to **Blueprint**, or set 3D quality in Hiring hall, Settings. There are four choices: High, Balanced (nearly the same look for less work), Low (no shadows or effects) and Auto, which starts on Balanced on laptop graphics, steps up to High if the floor stays smooth and down if it struggles. The first load can take 20 to 40 seconds on a busy laptop while the graphics card prepares the floor. High and Balanced also lower the render resolution a little by themselves while frames are slow. Press **P** to see the numbers, the tier and the render scale.
- **A shift stopped with a usage limit message, or lost its connection.** Leave the page running: the shift picks itself back up (see [Running overnight](#running-overnight)). If it did not, press **Continue** next to it in the Shift log. Your work is still there.
- **The page looks old after an update.** Restart the server, then reload the page. See [Update to a new version](#update-to-a-new-version).
- **Nothing happens when a shift tries to edit or run commands.** The shift is on Read only. Start it again with a higher access level.

## Contributing

Issues and pull requests are welcome; [CONTRIBUTING.md](CONTRIBUTING.md) says how a change gets in. Some ideas: new rooms or machines, more hats, more break spots, a mobile layout, or one shared furniture table that both renderers draw from. Keep the zero-dependency, no-build setup, and keep `npm test` green: it is what stops workers walking through each other.

## License

MIT. Three.js is bundled under its own MIT license in `public/vendor/`.

The axolotl crew, the factories, the logo and every screenshot and recording in `docs/` are original to this project. Other art assets come from Poly Haven, ambientCG and Kenney (CC0), the Inter and Fraunces typefaces (SIL OFL), Phosphor Icons (MIT) and the three.js examples (MIT); every file, its author and licence are listed in [docs/ASSETS.md](docs/ASSETS.md).

Lotlworks is an independent project and isn't affiliated with or endorsed by Anthropic.
