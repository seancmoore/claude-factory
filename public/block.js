// Which shift is in which building on the block. Pure and DOM-free: app.js keeps one of these and the node tests
// (test/block.test.js) pin the rules down.
//
//   - A shift that needs a floor (a new live shift, or a replay) takes the first free building.
//   - A finished shift keeps its building, so its floor stays on show, until somebody needs one. Then the building
//     that finished longest ago is reused.
//   - With every building busy the shift waits in line, first come first served, and moves in the moment one is
//     finished or released. A shift that ends while still in line just leaves the line.
//   - After a page refresh nothing is remembered: seat the live shifts again in startOrder().
export const BUILDINGS = 3;

// slots[i]: null (free) or { job, busy, at }. busy: a live shift or an open replay; at: when it finished (a counter).
export function createBlock(n = BUILDINGS) {
  return { slots: Array.from({ length: n }, () => null), queue: [], clock: 0 };
}

export function buildingOf(block, job) { return block.slots.findIndex((s) => s && s.job === job); }
export function jobIn(block, i) { const s = block.slots[i]; return s ? s.job : null; }
export function isBusy(block, i) { const s = block.slots[i]; return !!(s && s.busy); }
export function waiting(block) { return [...block.queue]; }

// The building the next shift would get: the first free one, else the one that finished longest ago, else -1.
function pick(block) {
  const free = block.slots.indexOf(null);
  if (free >= 0) return free;
  let best = -1;
  block.slots.forEach((s, i) => { if (!s.busy && (best < 0 || s.at < block.slots[best].at)) best = i; });
  return best;
}
function moveIn(block, i, job) {
  const evicted = block.slots[i] ? block.slots[i].job : null;
  block.slots[i] = { job, busy: true, at: 0 };
  return { job, building: i, evicted };
}

// Give `job` a building. Returns { building, evicted }: building is -1 when it has to wait (it is then in the
// queue); evicted is the finished shift whose floor was cleared to make room, or null. A job that already has a
// building keeps it (and is busy again: a finished shift being replayed). `prefer`: a building the owner picked
// for this shift; it is used when it is free, otherwise the usual rules apply.
export function assign(block, job, prefer = -1) {
  const have = buildingOf(block, job);
  if (have >= 0) { block.slots[have].busy = true; return { building: have, evicted: null }; }
  const ahead = block.queue.length > 0 && block.queue[0] !== job; // nobody jumps the line
  const i = ahead ? -1 : prefer >= 0 && prefer < block.slots.length && block.slots[prefer] === null ? prefer : pick(block);
  if (i < 0) {
    if (!block.queue.includes(job)) block.queue.push(job);
    return { building: -1, evicted: null };
  }
  block.queue = block.queue.filter((j) => j !== job);
  const { evicted } = moveIn(block, i, job);
  return { building: i, evicted };
}

// `job` moves into building `i`, which the server gave it. Returns { building, evicted } like assign(); building is -1,
// and nothing changes, when somebody is at work there or `job` has a building already.
export function seatIn(block, job, i) {
  const s = block.slots[i];
  if (s === undefined || (s && s.busy) || buildingOf(block, job) >= 0) return { building: -1, evicted: null };
  block.queue = block.queue.filter((j) => j !== job);
  const { building, evicted } = moveIn(block, i, job);
  return { building, evicted };
}

// `job` goes on where the finished `from` left off (a shift that is continued): it gets that very building, whatever
// else is free. Returns the building, or -1 when `from` has none or is still at work there.
export function takeOver(block, from, job) {
  const i = buildingOf(block, from);
  if (i < 0 || block.slots[i].busy || buildingOf(block, job) >= 0) return -1;
  block.queue = block.queue.filter((j) => j !== job);
  return moveIn(block, i, job).building;
}

// Shifts at the head of the line move into whatever is available now. Returns [{ job, building, evicted }].
// block.want(job), when set: the building the server gave the job; a job that can have its own goes there first.
function promote(block) {
  const moves = [], own = (job) => { const i = block.want ? block.want(job) : null, s = block.slots[i]; return s === undefined || (s && s.busy) ? -1 : i; };
  while (block.queue.length) {
    const sure = block.queue.find((job) => own(job) >= 0);
    if (sure !== undefined) {
      const at = own(sure);
      block.queue = block.queue.filter((job) => job !== sure);
      moves.push(moveIn(block, at, sure));
      continue;
    }
    const i = pick(block);
    if (i < 0) break;
    moves.push(moveIn(block, i, block.queue.shift()));
  }
  return moves;
}

// `job` ended. It keeps its building (finished) unless somebody is waiting, in which case the line moves up.
// Returns the moves that made: [{ job, building, evicted }].
export function finish(block, job) {
  const i = buildingOf(block, job);
  if (i < 0) { block.queue = block.queue.filter((j) => j !== job); return []; }
  if (block.slots[i].busy) { block.slots[i].busy = false; block.slots[i].at = ++block.clock; }
  return promote(block);
}

// `job` gives its building up altogether (a replay was closed): the building is free again. Returns the moves.
export function release(block, job) {
  const i = buildingOf(block, job);
  if (i >= 0) block.slots[i] = null;
  block.queue = block.queue.filter((j) => j !== job);
  return promote(block);
}

// Live shifts in the order they started (ties by id), for seating them again after a refresh. `jobs` is the
// server's job list ({ id, createdAt }); ids it does not know go last, in the order given.
export function startOrder(ids, jobs = []) {
  const at = new Map(jobs.map((j) => [j.id, j.createdAt ?? Infinity]));
  const when = (id) => (at.has(id) ? at.get(id) : Infinity);
  return [...ids].map((id, n) => ({ id, n })).sort((a, b) => when(a.id) - when(b.id) || (when(a.id) === Infinity ? a.n - b.n : String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0)).map((x) => x.id);
}
