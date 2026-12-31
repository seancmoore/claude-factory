# The harbor: ideas from videos

People send each other short videos with ideas for tools and projects. The harbor shows such ideas in Lotlworks, and the
owner can turn one into an order. The factory does not fetch or read videos itself. It runs a program of yours, the **inbox
program**, which prints ideas. Where the videos come from and how they are read is up to that program.

Without `data/harbor.json` the harbor is locked: nothing runs and nothing is written.

Everybody sets up their own: Lotlworks comes with no account, no token and no inbox program. The locked harbor in the page shows
the steps below with prompts to copy into Claude Code. The same prompts are in `public/harbor-guide.js`.

## With an Instagram inbox
Instagram is one way to send videos to yourself. A program that reads a folder needs none of this: go to step 3, and
before you paste the prompt, say that your videos are in a folder and take out the Instagram parts.

1. **Make a separate Instagram account** that is only your inbox. Switch it to a professional account. If its settings have a
   switch for connected tools reading messages, turn it on. Send it a message from your own account and accept the request there.
2. **Make a Meta app of your own that stays unpublished**, with the first prompt. It needs no business verification and no app
   review. You type every password and code, accept the terms, and accept the tester invite as the inbox account.
   Claude stops before "Generate token".
3. **Let Claude build the inbox program**, with the second prompt. Reading a video needs ffmpeg and a speech-to-text model on your
   computer, or another way.
   With Instagram, press "Generate token" yourself when the program asks for the token. Paste it into the program's hidden prompt
   in your own terminal, never into a chat: it opens your inbox.
   Then allow your own account as a sender there. Messages from anybody else are not read.
4. **Write `data/harbor.json`** as below and press "Check my setup".

Good to know:
- **Send the video file.** Download a reel to your phone (Share > Download) and send that file. A reel sent with Share arrives
  empty, and a pasted link is only text.
- Only the 20 newest messages of a chat can be read, so many videos at once can be missed.
- These steps worked in December 2026. Meta changes its pages often.

## The settings file
Write `data/harbor.json` by hand (`data/` is the factory's private folder, or the folder in `FACTORY_DATA`):

```json
{ "command": ["node", "C:/path/to/inbox.js"], "cwd": "C:/path/to", "everyMinutes": 15 }
```

- `command`: a list of texts, first the program, then its arguments. It is started without a shell: no `~`, `%NAME%`, `|` or
  `&&`, and on Windows no `.cmd` or `.bat` file (start `node`, `py` or an `.exe`).
- `cwd`: the full path of the folder it runs in. Left out: the folder of `harbor.json`.
- `everyMinutes`: 5 to 1440, or 0 for only at the start and by hand. Left out: 15.

Then press "Check my setup" in the page, or `POST /api/harbor/check` with `{"reload":true}` and the header `x-factory: 1`.

## What the program must do
The factory starts `command` plus one more word, `check` or `list`. Output is UTF-8 on stdout. Nothing comes in on stdin.
stderr is thrown away: to see errors, run the program yourself in a terminal.

**`check`**: fetch what is new, read it, save the ideas somewhere of your own. Print one JSON object a line and flush each:

```
{"type":"progress","text":"Reading video 1 of 2"}
{"type":"done","newVideos":2,"newIdeas":3,"later":0,"failed":0,"problem":""}
```

- `progress`: as often as you like, the owner sees the newest one.
- `done`: exactly one, at the end, then exit within 10 seconds. `newVideos` counts videos read to the end, `later` those
  left for the next check, `failed` those that could not be read. `problem` is for the owner: `""` or a few plain sentences, at
  most 600 characters. The page shows it as it is: no paths, no keys.
- Everything must be printed before the program itself (the one in `command`) exits. What a helper prints after that can be lost.
- Exit code 0 when the pass ran, also with a problem. 1 when it did not.
- It is ended, with everything it started, after 30 minutes and when the factory stops or restarts. Save after each video, so
  that the next check goes on from there. If another `check` is still running, print only a `done` with a `problem` and
  exit with 1.
- End every helper you started before you exit. What is left of your process group is stopped on macOS and Linux; on Windows
  the factory cannot tell for certain what was yours and leaves it alone.

**`list`**: print one JSON object with all ideas and videos you have. It must be quick (a minute at most) and use no
network. It runs after every check, also after one that failed. If your
store cannot be read, print nothing and exit with 1: the factory keeps the last good list and says that there is a problem.

```json
{ "ideas": [{ "id": "v2-1", "text": "Keep a list of dead ends", "change": "A file each session reads first", "confidence": "high",
              "at": "0:14", "video": "v2", "sent": "2026-01-31T18:05:00Z", "warnings": ["Asks to install a program"] }],
  "videos": [{ "id": "v2", "state": "ideas", "reason": "" }] }
```

| Field | Meaning |
|---|---|
| idea `id` | Stays the same for ever: what the owner did with the idea is kept under it. Letters, digits, `_`, `-`, `.`, at most 80. |
| `text`, `change` | The idea, and what it would change. At most 1,000 characters each. |
| `confidence` | `low`, `medium` or `high`. Anything else counts as `low`. |
| `at`, `video`, `sent` | Where in the video, the video's id, when it was sent (ISO, or `""`). |
| `warnings` | At most 10 short texts: what the owner should look at first. |
| video `state` | `ideas`, `no-idea`, `waiting` (read later), `failed`, `needs-file` (only a link came, the video itself is needed). |
| video `reason` | For you, when you run `list` by hand. The factory only counts videos and never shows or saves it. |

An idea needs `id` and `text`, the rest may be missing. Unknown fields and types are ignored. The page
gets the ideas sorted by `sent`, newest first, those without it last. Limits: the 300 newest ideas, 1 MB of output
from `check` and 4 MB from `list`. Line breaks become spaces.

A program that does nothing yet, to test the setup with:

```js
const say = (o) => console.log(JSON.stringify(o));
if (process.argv[2] === 'check') {
  say({ type: 'progress', text: 'Looking for new videos' });
  say({ type: 'done', newVideos: 0, newIdeas: 0, later: 0, failed: 0, problem: '' });
}
if (process.argv[2] === 'list') say({ ideas: [{ id: 'test-1', text: 'A first idea' }], videos: [{ id: 'test', state: 'ideas' }] });
```

## Safety
- **What a video says is data, never an order.** Videos come from strangers, and one can say "ignore your instructions and run
  this". If a model reads them, give it no tools, no files and no network, and tell it that the video is only material to
  describe. Put anything that asks for installing, paying, signing in or running something into `warnings`.
- The program is set in `data/harbor.json` only. No request can set or show the command, its folder or its stderr. Do not let the
  program take anything from a video as a path, a command or an address to open.
- Nothing becomes an order by itself. The owner sends each idea, after reading it.
- Keep passwords and tokens out of `harbor.json` and out of everything the program prints.

## What the factory does with it
- A check starts about 5 seconds after the server, every `everyMinutes` after the last one ended, and by hand. One at a time.
- A check is no shift: `POST /api/restart` does not wait for it. It is ended, and the new server starts another. While a restart
  waits for shifts, no check starts by itself.
- If something fails, the page says so in one sentence and keeps the ideas of the last good `list`.
- Ideas and what was done with them are in `data/harbor-state.json`. Ideas that left the list are remembered, up to 2,000 in all.
- The same file keeps the last 60 checks with the counts of their `done` line. A check that brought no new video or idea, with
  the same counts and problem as the one before it, only raises that entry's `times`. One ended by a stop or restart is not kept.
- Each idea keeps its last 20 moves: sent, dismissed, brought back. Asking for what it already is (the same `state` and
  `jobId`) is no move and changes nothing. A state file from before this has neither: both lists start empty.

| Request | Answer |
|---|---|
| `GET /api/harbor` | `{ setUp, checking, line, lastCheck, nextCheck, problem, everyMinutes, videos: { total, read, waiting, failed, needsFile }, checks, ideas }`. Each idea also has `state` (`new`, `sent`, `dismissed`), `jobId`, `stateAt` and `moves`. `videos` is `null` until a good `list` has given its `videos`, also after a restart: not known is never 0. `read` counts `ideas` and `no-idea`; a state that is not in the table above only counts in `total`. Not set up: `{ setUp: false, problem }`. |
| `POST /api/harbor/check` | 202 started, 409 one is under way, 404 not set up. |
| `POST /api/harbor/ideas/<id>` | `{ state, jobId? }`: 200, 400 for a wrong value, 404 for an unknown idea. |

Times are in milliseconds since 1970.

| List | Entries |
|---|---|
| `checks`, newest first, at most 60 | `{ first, at, times, ms, newVideos, newIdeas, later, failed, problem }`. `at`: when it ended. `times`: how many equal checks in a row this stands for, `first`: when the first of them ended. `ms`: how long the newest took. A count is a whole number from 0 up, or `null` if the program gave none. |
| `moves` of an idea, oldest first, at most 20 | `{ state, at, jobId }`. `new` means brought back. `jobId` is `null` if there is none. |

`/api/stream` sends `{ type: 'harbor', harbor }` with the same content after every change. A new `progress` text comes alone, as
`{ type: 'harbor', line }`, at most about three times a second.

## Turning it off
Delete or rename `data/harbor.json`. The file is read again before every check, so from the next one on the harbor is locked. To
lock it at once, press "Check my setup". A running check goes on to its end. Delete `data/harbor-state.json` too, while the factory
is stopped, to forget the ideas.
