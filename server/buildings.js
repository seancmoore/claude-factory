'use strict';
// Which of the three buildings a shift works in. The server decides it once, when the shift starts, so every page shows
// it in the same place, a reload moves nobody, and the Foreman of that building is the one who runs it.
const { BUILDINGS } = require('./names');

const valid = (b) => Number.isInteger(b) && b >= 0 && b < BUILDINGS;
// meta: the shift about to start; live: the metas of the shifts at work now; jobs: every known shift, newest first.
// In this order: the building the owner picked, the one its session (or its standing order's last round) was in, the one
// that has been quiet longest. null: all are taken, the shift waits in line.
function pick(meta, want, live, jobs) {
  const taken = new Set(live.filter((m) => m !== meta && valid(m.building)).map((m) => m.building));
  const free = (b) => valid(b) && !taken.has(b);
  if (free(want)) return want;
  const before = jobs.find((j) => j !== meta && valid(j.building)
    && ((meta.resumeFrom && j.sessionId === meta.resumeFrom) || (meta.standing && j.standing?.id === meta.standing.id)));
  if (before && free(before.building)) return before.building;
  let best = null, quietest = Infinity;
  for (let b = 0; b < BUILDINGS; b++) {
    if (!free(b)) continue;
    const last = Math.max(0, ...jobs.filter((j) => j !== meta && j.building === b).map((j) => j.endedAt || j.createdAt || 0));
    if (last < quietest) { best = b; quietest = last; }
  }
  return best;
}
// A building came free: the shift that has waited longest moves in. Returns the shifts that got one.
function moveIn(live, jobs) {
  const moved = [];
  for (const m of live.filter((x) => !valid(x.building)).sort((a, b) => a.createdAt - b.createdAt)) {
    const b = pick(m, null, live, jobs);
    if (b == null) break;
    m.building = b;
    moved.push(m);
  }
  return moved;
}

module.exports = { pick, moveIn };
