# Contributing

These rules are for people and for AI workers. AI workers also read `CLAUDE.md` first.

## Before you start
- A small fix can go straight to a pull request. For anything bigger, open an issue first and wait for an answer.
- No npm dependencies and no build step. Plain Node (18 or newer) and browser code.
- This repo is public. No keys, emails, names of people, private paths, or anything from `data/`.

## Making a change
1. Branch from the newest `main`: `feat/short-name`, `fix/...`, `perf/...`, `docs/...` or `chore/...`. With an issue: `fix/12-short-name`.
2. One topic per pull request, under 400 changed lines with tests. Split bigger work into steps that are useful alone.
3. Add a test that fails without your change. Run `npm test`.
4. Open the pull request into `main` and fill in the form: what, why, how you checked it, risks.
   It needs `Closes #N`, or without an issue a line `No issue: <reason>`. The merge gate refuses one with neither.

Nobody pushes to `main` directly or rewrites it. A pull request is merged as one commit (squash), after CI is green and
the change had the reviews it needs. GitHub checks the first, `scripts/merge-pr.mjs` the second. `.github/rulesets/` holds the GitHub rules for this. To see whether GitHub enforces them today,
run `node scripts/github-rules.mjs --check`. It changes nothing. It needs the `gh` command, and admin access to this
repo for a full answer: GitHub hides part of its settings from everybody else.

## Pull requests from outside
- CI waits until a maintainer has read the diff. A maintainer merges it, never an AI worker. This can take a while.
- Changes to `.github/`, `.githooks/`, `scripts/`, `.claude/`, `bin/` or `package.json` are not merged from a fork. If the
  idea is good, we build it ourselves and credit you. An issue is the quicker way.

## Releases and going back
- `main` is what everybody gets with `git pull`. A release is a tag `vX.Y.Z` on a commit of `main`, listed on the
  Releases page with its changes. If that page is empty, there is no release yet.
- X changes when your data or the start-up changes, Y for new things, Z for repairs. A tag is never moved.
- To go back: `git checkout <older tag>` and restart. To go forward: `git checkout main`, `git pull --ff-only`, restart.
- Do not go back to code older than commit `72b2036`: it cannot read the packed logs (`.gz`) newer versions leave.
- A bad change on `main` is undone with a revert pull request, not by rewriting history.
