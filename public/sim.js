// Floor simulation shared by the 3D renderer (scene3d.js) and the 2D blueprint renderer (scene2d.js).
// The app calls the event hooks (spawn, tool, done, ...); the sim turns them into queued actions that workers act
// out over time. Renderers subclass FloorSim and only draw. World units are "floor pixels": W x H.

export const W = 1800;
export const H = 1060;
export const UA = 380; // upper aisle center y
export const LA = 665; // lower aisle center y
export const CORRIDORS = [385, 1075, 1445];

export const STATIONS = {
  archive: { label: 'Archive', sub: 'Read · Grep · Glob', tint: '#8fb3ff', icon: '📚' },
  office: { label: "Foreman's Office", sub: 'Main agent', tint: '#e2bd6a', icon: '★' },
  antenna: { label: 'Radio Room', sub: 'Web search · fetch', tint: '#b59cff', icon: '📡' },
  planning: { label: 'Planning Room', sub: 'Todos · plans', tint: '#ffb38a', icon: '📌' },
  workbench: { label: 'Assembly Line', sub: 'Edit · Write', tint: '#ff9f86', icon: '🔧' },
  engine: { label: 'Engine Room', sub: 'Bash · PowerShell', tint: '#7fe0b0', icon: '⚙' },
  switchboard: { label: 'Switchboard', sub: 'MCP · skills · other', tint: '#7ad3e8', icon: '🔌' },
  pods: { label: 'Crew Desks', sub: 'Thinking · writing', tint: '#c9c3b5', icon: '' },
  lobby: { label: 'Lobby', sub: 'Hiring · clock out', tint: '#c9c3b5', icon: '' },
  dock: { label: 'Shipping Dock', sub: 'Final answer', tint: '#e6c27a', icon: '' },
};

export const ROOMS = {
  archive: { x: 50, y: 50, w: 440, h: 280, aisle: 'U', doorX: 270 },
  office: { x: 620, y: 30, w: 560, h: 300, aisle: 'U', doorX: 900 },
  antenna: { x: 1310, y: 50, w: 440, h: 280, aisle: 'U', doorX: 1530 },
  lobby: { x: 50, y: 430, w: 300, h: 180, aisle: 'U', doorX: 230 },
  pods: { x: 420, y: 430, w: 620, h: 180, aisle: 'U', doorX: 730 },
  switchboard: { x: 1110, y: 430, w: 300, h: 180, aisle: 'U', doorX: 1260 },
  dock: { x: 1480, y: 430, w: 270, h: 180, aisle: 'U', doorX: 1560 },
  planning: { x: 50, y: 720, w: 440, h: 290, aisle: 'L', doorX: 270 },
  workbench: { x: 620, y: 720, w: 560, h: 290, aisle: 'L', doorX: 900 },
  engine: { x: 1310, y: 720, w: 440, h: 290, aisle: 'L', doorX: 1530 },
};

// Where workers stand while using a station.
export const SLOTS = {
  archive: [[110, 175], [190, 175], [270, 175], [350, 175], [430, 175], [150, 270], [390, 270], [270, 290]],
  antenna: [[1390, 260], [1670, 260], [1400, 160], [1660, 160], [1470, 290], [1590, 290]],
  planning: [[130, 870], [210, 870], [290, 870], [370, 870], [130, 960], [410, 960]],
  workbench: [[700, 860], [800, 860], [1000, 860], [1100, 860], [700, 960], [900, 960], [1100, 960]],
  engine: [[1370, 880], [1450, 880], [1530, 880], [1610, 880], [1690, 880], [1420, 970], [1640, 970]],
  switchboard: [[1160, 540], [1220, 540], [1280, 540], [1340, 540], [1190, 590], [1320, 590]],
  office: [[760, 280], [1060, 280], [840, 300], [980, 300]],
};

// What a worker faces while working at a station (the machine).
export const FACE = {
  archive: (x, y) => [x, y < 220 ? 90 : 200], antenna: () => [1530, 140], planning: (x) => [x, 760],
  workbench: (x) => [x, 800], engine: (x) => [x, 790], switchboard: (x) => [x, 445], office: () => [900, 150],
};

export const DESKS = [];
for (let r = 0; r < 2; r++) for (let c = 0; c < 6; c++) DESKS.push({ x: 475 + c * 102, y: r === 0 ? 488 : 570, row: r });

export const LOBBY_IN = { x: -40, y: 520 };
export const LOBBY_DISPENSER = { x: 125, y: 548 };
export const INBOX = { x: 1015, y: 262 };
export const INBOX_STAND = { x: 1015, y: 300 };
export const FOREMAN_POS = { x: 900, y: 150 };

export const PIPE_TICKETS = [[668, 128], [590, 128], [590, 395], [125, 395], [125, 512]];
export const PIPE_SHIP = [[1132, 128], [1245, 128], [1245, 395], [1612, 395], [1612, 470]];
export const PIPE_INTAKE = [[900, -40], [900, 62]];

// Workers are axolotls. Each morph is a palette: body, belly, gills, and a UI accent color.
export const MORPHS = {
  pink: { body: '#f7b9cb', belly: '#fde0e8', gill: '#e0577d', ui: '#f28ba8' },
  blue: { body: '#93cdf2', belly: '#cdeafc', gill: '#5b6fd6', ui: '#6cb4ff' },
  gold: { body: '#f6d27c', belly: '#fcebc0', gill: '#e8863c', ui: '#f2b84b' },
  wild: { body: '#8f9f6e', belly: '#b9c69a', gill: '#5c6b44', ui: '#9bc27a' },
  lavender: { body: '#cbb7f0', belly: '#e7dcfb', gill: '#8a66d1', ui: '#b59cff' },
  melanoid: { body: '#545a70', belly: '#6c738c', gill: '#323648', ui: '#8d96b8' },
  mint: { body: '#a3e2c6', belly: '#d4f4e5', gill: '#3fa883', ui: '#5fd4a6' },
  peach: { body: '#ffc9a8', belly: '#ffe5d4', gill: '#ee7b55', ui: '#ffa77a' },
  copper: { body: '#cf9265', belly: '#e7bf9f', gill: '#8c5232', ui: '#d99a6a' },
  snow: { body: '#f4f1ec', belly: '#ffffff', gill: '#ff7f9e', ui: '#ff9fb8' },
  coral: { body: '#ffa192', belly: '#ffd2c9', gill: '#d9452f', ui: '#ff7f6e' },
  sky: { body: '#ade0ff', belly: '#dcf2ff', gill: '#3f97dd', ui: '#5fb8ff' },
};
const MORPH_ORDER = ['pink', 'blue', 'mint', 'gold', 'lavender', 'peach', 'sky', 'coral', 'wild', 'snow', 'copper', 'melanoid'];
export function morphOf(c) {
  if (MORPHS[c]) return MORPHS[c];
  if (/^#[0-9a-f]{6}$/i.test(c || '')) return { body: c, belly: mix(c, '#ffffff', 0.5), gill: mix(c, '#000000', 0.35), ui: c };
  return MORPHS.pink;
}

export const HAT_OF_TYPE = { 'general-purpose': 'hardhat', Explore: 'explorer', Plan: 'beret', 'web-fetch': 'antenna', claude: 'hardhat' };
export const CARRY = { archive: 'book', workbench: 'wrench', engine: 'laptop', antenna: 'radio', planning: 'clipboard', switchboard: 'plug' };

const NAMES = ['Pip', 'Juno', 'Moss', 'Rook', 'Echo', 'Fern', 'Bolt', 'Nova', 'Kit', 'Sage', 'Wren', 'Taz', 'Ivy', 'Ozzy', 'Lux', 'Mika', 'Dot', 'Remy', 'Clay', 'Blu', 'Zed', 'Poppy', 'Hugo', 'Tilly', 'Gus', 'Nell', 'Otto', 'Bean', 'Coco', 'Finn', 'Lulu', 'Milo'];
export function crewIdentity(index) {
  const morph = MORPH_ORDER[index % MORPH_ORDER.length];
  return { name: NAMES[index % NAMES.length] + (index >= NAMES.length ? ' ' + (Math.floor(index / NAMES.length) + 1) : ''), morph, color: MORPHS[morph].ui };
}

// ---------- helpers ----------
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export function clipText(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
export function fmtTok(n) { return n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n); }
export function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = Math.round(lerp((pa >> 16) & 255, (pb >> 16) & 255, t)), g = Math.round(lerp((pa >> 8) & 255, (pb >> 8) & 255, t)), bl = Math.round(lerp(pa & 255, pb & 255, t));
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}
export function polyLen(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
export function polyAt(pts, t) {
  const L = polyLen(pts) * t;
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc + seg >= L) { const k = seg ? (L - acc) / seg : 0; return [lerp(pts[i - 1][0], pts[i][0], k), lerp(pts[i - 1][1], pts[i][1], k)]; }
    acc += seg;
  }
  return pts[pts.length - 1];
}
const aisleY = (a) => (a === 'U' ? UA : LA);
export function doorOf(roomKey) {
  const r = ROOMS[roomKey];
  return r.aisle === 'U' && r.y < UA ? { x: r.doorX, y: r.y + r.h } : { x: r.doorX, y: r.y };
}
function spot(room, x, y) {
  const r = ROOMS[room];
  return { x, y, room, door: doorOf(room), aisle: r.aisle };
}
export function deskSpot(i) {
  const d = DESKS[i % DESKS.length];
  const off = Math.floor(i / DESKS.length) * 14;
  if (d.row === 0) return { x: d.x + off, y: d.y + 22, room: 'pods', door: { x: d.x + off, y: 430 }, aisle: 'U', desk: i, face: [d.x + off, d.y] };
  return { x: d.x + off, y: d.y - 30, room: 'pods', door: { x: d.x + off, y: 610 }, aisle: 'L', desk: i, face: [d.x + off, d.y] };
}

export function routeBetween(from, fromSpot, to, lane) {
  const pts = [];
  let curAisle;
  let curX;
  if (fromSpot) {
    if (fromSpot.room === to.room && fromSpot.room !== 'pods') { pts.push({ x: to.x, y: to.y }); return pts; }
    pts.push({ x: fromSpot.door.x, y: fromSpot.door.y });
    curAisle = fromSpot.aisle;
    curX = fromSpot.door.x;
  } else {
    curAisle = Math.abs(from.y - UA) < Math.abs(from.y - LA) ? 'U' : 'L';
    curX = from.x;
  }
  pts.push({ x: curX, y: aisleY(curAisle) + lane });
  if (to.aisle !== curAisle) {
    const mid = (curX + to.door.x) / 2;
    const cx = CORRIDORS.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
    pts.push({ x: cx + lane, y: aisleY(curAisle) + lane });
    pts.push({ x: cx + lane, y: aisleY(to.aisle) + lane });
  }
  pts.push({ x: to.door.x, y: aisleY(to.aisle) + lane });
  pts.push({ x: to.door.x, y: to.door.y });
  pts.push({ x: to.x, y: to.y });
  return pts;
}

// ---------- simulation ----------
export class FloorSim {
  constructor(opts = {}) {
    this.opts = opts;
    this.speed = 1;
    this.time = 0;
    this.selected = null;
    this.hover = null;
    this.followMode = false;
    this.reset();
  }

  reset() {
    this.workers = new Map();
    this.order = [];
    this.particles = [];
    this.capsules = [];
    this.floaters = [];
    // Hand-off arcs for renderers: { from: {x, y}, to: {x, y}, color, t, dur, kind: 'report' | 'hire' }.
    // t runs 0..1 over dur seconds (same convention as capsules); finished ones are pruned in update().
    this.handoffs = [];
    this.inboxCount = 0;
    this.stickies = 0;
    this.slotUse = {};
    this.deskUse = [];
    this.stationLight = {};
    this.occupancy = {};
    for (const k of Object.keys(STATIONS)) this.stationLight[k] = 0;
    this.foreman = { state: 'idle', bubble: null, tokens: 0, typingUntil: 0, toolUntil: 0, station: null, look: 0, blink: 0 };
    this.truck = { x: 0, state: 'parked', t: 0, crates: 0 };
    this.shift = { state: 'idle' };
    this.instant = false;
  }

  setSpeed(s) { this.speed = s; }

  // ---------- event hooks ----------
  prompt(text, followUp) {
    this.shift.state = 'running';
    this.launchCapsule(PIPE_INTAKE, '#d9b25f', 1.1, () => {
      this.foreman.bubble = { text: (followUp ? 'Follow-up: ' : 'New order: ') + clipText(text, 42), kind: 'say', until: this.time + 4 };
      this.onIntake && this.onIntake();
    }, 'letter');
  }
  foremanThinking(tokens) {
    this.foreman.state = 'thinking';
    if (tokens) this.foreman.tokens = tokens;
    this.foreman.bubble = { kind: 'think', until: this.time + 6, text: tokens ? `${fmtTok(tokens)} tokens` : '' };
  }
  foremanText(text) {
    this.foreman.state = 'typing';
    this.foreman.typingUntil = this.time + Math.min(6, 1.5 + text.length / 120);
    this.foreman.bubble = { text: clipText(text.replace(/[#*`|>-]/g, ' '), 54), kind: 'say', until: this.time + 4.5 };
  }
  foremanTool(summary, station) {
    this.foreman.state = 'tool';
    this.foreman.toolUntil = this.time + 2.5;
    this.foreman.station = station;
    this.foreman.bubble = { text: summary, kind: 'say', until: this.time + 3 };
    if (station && this.stationLight[station] !== undefined) this.pulse(station);
  }
  foremanToolResult(isError) {
    if (isError) this.floatText(FOREMAN_POS.x, FOREMAN_POS.y, '!', '#ff7a7a', 90);
  }

  spawn(w) {
    if (this.workers.has(w.id)) return;
    const idx = this.order.length;
    const deskIdx = this.claimDesk(w.id);
    const lane = ((idx % 5) - 2) * 7;
    const parent = w.parentWorker && this.workers.get(w.parentWorker);
    const ent = {
      id: w.id, name: w.name, color: w.color, morph: w.morph || 'pink', hat: w.hat || HAT_OF_TYPE[w.type] || 'hardhat',
      type: w.type || 'general-purpose', description: w.description, hire: !!w.hire,
      x: LOBBY_IN.x, y: LOBBY_IN.y + lane * 0.5, path: [], spot: null, desk: deskIdx, lane,
      state: 'waiting', queue: [], cur: null, bubble: null, carry: 'ticket', alpha: 1, phase: Math.random() * 6,
      dir: 1, face: 0, blink: Math.random() * 4, idleT: 0, gone: false, workT: 0, delivered: false, status: 'working', toolCount: 0,
      parent: w.parentWorker || null, spawnAt: this.time, appear: 0,
    };
    this.workers.set(w.id, ent);
    this.order.push(w.id);
    const go = () => {
      ent.state = 'walk';
      ent.carry = null;
      const walkIn = [];
      if (!parent) {
        walkIn.push({ kind: 'goto', spot: { x: LOBBY_DISPENSER.x + 20, y: LOBBY_DISPENSER.y + 22, room: 'lobby', door: doorOf('lobby'), aisle: 'U' }, label: 'Clocking in' });
        walkIn.push({ kind: 'pickup' });
      }
      walkIn.push({ kind: 'goto', spot: deskSpot(deskIdx), label: 'Heading to desk' });
      walkIn.push({ kind: 'settle' });
      // Clocking in comes first even if work was already queued while the hiring ticket was still in the pipe.
      ent.queue.unshift(...walkIn);
    };
    if (parent && !parent.gone) {
      // A sub-hire: the parent worker calls them over; they appear next to the parent.
      ent.x = parent.x + 24; ent.y = parent.y + 10; ent.spot = parent.spot;
      parent.bubble = { text: `Calling in ${w.name}`, kind: 'say', until: this.time + 2.5 };
      this.floatText(parent.x, parent.y, 'sub-hire!', w.color, 70);
      this.burst(ent.x, ent.y, 'confetti', 12, 30);
      this.handoff({ x: parent.x, y: parent.y }, { x: ent.x, y: ent.y }, w.color, 'hire');
      go();
      return;
    }
    this.foreman.state = 'dispatching';
    this.foreman.bubble = { text: `Hiring ${w.name}: ${clipText(w.description, 30)}`, kind: 'say', until: this.time + 3 };
    if (this.instant) { go(); } else {
      ent.x = LOBBY_IN.x; ent.y = LOBBY_IN.y;
      ent.state = 'hidden';
      this.launchCapsule(PIPE_TICKETS, w.color, 1.2, () => { go(); this.floatText(LOBBY_DISPENSER.x, LOBBY_DISPENSER.y, 'ticket!', w.color, 40); }, 'ticket');
    }
  }

  tool(id, t) {
    const w = this.workers.get(id);
    if (!w) return;
    w.toolCount++;
    w.queue.push({ at: this.time, kind: 'tool', toolId: t.toolId, station: t.station in SLOTS ? t.station : 'switchboard', summary: t.summary, name: t.name, result: null });
  }
  toolResult(id, toolId, isError) {
    const w = this.workers.get(id);
    if (!w) return;
    const act = (w.cur && w.cur.toolId === toolId) ? w.cur : w.queue.find((a) => a.toolId === toolId);
    if (act) act.result = isError ? 'error' : 'ok';
  }
  thinking(id) {
    const w = this.workers.get(id);
    if (!w) return;
    if (!w.queue.some((a) => a.kind === 'think')) w.queue.push({ at: this.time, kind: 'think' });
  }
  text(id, text) {
    const w = this.workers.get(id);
    if (!w) return;
    w.queue.push({ at: this.time, kind: 'think', say: clipText(text.replace(/[#*`|>]/g, ' '), 50) });
  }
  done(id, status) {
    const w = this.workers.get(id);
    if (!w || w.doneQueued) return;
    w.doneQueued = true;
    w.status = status;
    w.queue.push({ at: this.time, kind: 'deliver', status });
    w.queue.push({ kind: 'exit' });
  }
  result(ok, paused) {
    this.foreman.bubble = { text: paused ? 'Usage limit hit. Pausing the line.' : ok ? 'Shipping it!' : 'That turn ended with an error', kind: 'say', until: this.time + 5 };
    this.foreman.state = 'typing';
    this.foreman.typingUntil = this.time + 1.5;
    if (paused) return;
    if (!this.instant) this.launchCapsule(PIPE_SHIP, '#d9b25f', 1.6, () => { this.truck.crates++; this.burst(1640, 520, ok ? 'confetti' : 'smoke', 30, 40); }, 'crate');
    else this.truck.crates++;
  }
  waiting() {
    this.shift.state = 'waiting';
    if (this.foreman.bubble && this.foreman.bubble.kind !== 'think') this.foreman.bubble.until = Math.min(this.foreman.bubble.until, this.time + 2);
  }
  end(status) {
    this.shift.state = status;
    if (status === 'stopped') this.foreman.bubble = { text: 'Shift stopped.', kind: 'say', until: this.time + 4 };
  }

  // After an instant fast-forward (replay scrub), put everyone where their latest action would leave them.
  settle() {
    for (const w of this.workers.values()) {
      const lastTool = [...w.queue].reverse().find((a) => a.kind === 'tool');
      if (w.doneQueued) { w.gone = true; w.state = 'gone'; w.queue = []; w.cur = null; this.releaseSlot(w); this.releaseDesk(w); this.onWorkerGone && this.onWorkerGone(w); continue; }
      let target;
      if (lastTool) {
        target = this.claimSlot(w, lastTool.station);
        w.cur = { ...lastTool, arrived: true, t: 0 };
        w.state = 'work';
        w.bubble = { text: lastTool.summary, kind: 'say', until: this.time + 999 };
      } else {
        target = deskSpot(w.desk);
        w.cur = null;
        w.state = 'idle';
      }
      w.queue = [];
      w.x = target.x; w.y = target.y; w.spot = target; w.path = []; w.carry = null; w.appear = 1;
      this.faceToward(w, target, true);
    }
    this.particles = [];
    this.capsules = [];
    this.handoffs = [];
    // don't leave a stale speech bubble over the foreman after a fast-forward
    this.foreman.bubble = null;
    this.foreman.state = 'idle';
  }

  // ---------- internals ----------
  // deskUse[i] holds the id of the worker who owns desk i (null when free).
  claimDesk(id) {
    let i = this.deskUse.findIndex((u) => u == null);
    if (i === -1) i = this.deskUse.length;
    this.deskUse[i] = id;
    return i;
  }
  // Only the owner can free a desk, so a second release (exit starts, then the fade-out ends) cannot pull the
  // desk out from under whoever claimed it in between.
  releaseDesk(w) { if (this.deskUse[w.desk] === w.id) this.deskUse[w.desk] = null; }
  claimSlot(w, station) {
    const slots = SLOTS[station];
    const use = (this.slotUse[station] = this.slotUse[station] || []);
    let i = -1;
    for (let k = 0; k < slots.length; k++) if (!use[k]) { i = k; break; }
    let extra = 0;
    if (i === -1) { i = Math.floor(Math.random() * slots.length); extra = 1; } else use[i] = w.id;
    const [x, y] = slots[i];
    const jitter = extra ? (Math.random() - 0.5) * 36 : 0;
    w.slot = { station, i, owned: !extra };
    return { ...spot(station, x + jitter, y + (extra ? 22 : 0)), station };
  }
  releaseSlot(w) {
    if (w.slot && w.slot.owned) {
      const use = this.slotUse[w.slot.station];
      if (use && use[w.slot.i] === w.id) use[w.slot.i] = null;
    }
    w.slot = null;
  }

  launchCapsule(pts, color, dur, onArrive, kind) {
    if (this.instant) { onArrive && onArrive(); return; }
    this.capsules.push({ pts, color, t: 0, dur, onArrive, kind });
  }
  handoff(from, to, color, kind) {
    if (this.instant) return;
    this.handoffs.push({ from, to, color, t: 0, dur: 0.9, kind });
  }
  // h = height above the floor, in floor pixels.
  floatText(x, y, text, color, h = 50) {
    if (this.instant) return;
    this.floaters.push({ x, y, h, text, color, t: 0 });
  }
  pulse(station) { this.stationLight[station] = Math.max(this.stationLight[station], 0.9); }
  burst(x, y, kind, n, h = 30) {
    if (this.instant) return;
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = 60 + Math.random() * 140;
      this.particles.push({
        x, y: y - h, vx: Math.cos(ang) * sp, vy: kind === 'smoke' ? -30 - Math.random() * 40 : Math.sin(ang) * sp - 120, life: 0,
        max: kind === 'smoke' ? 1.2 : 1 + Math.random() * 0.6, kind, rot: Math.random() * 6,
        color: kind === 'smoke' ? 'rgba(160,160,170,0.5)' : Object.values(MORPHS)[(Math.random() * 12) | 0].ui,
      });
    }
  }
  // Ambient effects while someone works at a station. Renderers override this to emit their own particles.
  emitAmbient(dt) {
    for (const w of this.workers.values()) {
      if (w.state !== 'work' || !w.cur || w.path.length) continue;
      const st = w.cur.station;
      const r = Math.random();
      if (st === 'workbench' && r < dt * 14) this.particles.push({ x: w.x + w.dir * 16, y: w.y - 14, vx: (Math.random() - 0.5) * 160, vy: -80 - Math.random() * 120, life: 0, max: 0.5, kind: 'spark', color: '#ffd27a' });
      if (st === 'archive' && r < dt * 2.5) this.particles.push({ x: w.x, y: w.y - 30, vx: (Math.random() - 0.5) * 50, vy: -25, life: 0, max: 1.4, kind: 'page', rot: 0, color: '#f4efe2' });
      if (st === 'engine' && r < dt * 5) this.particles.push({ x: w.x + (Math.random() - 0.5) * 20, y: w.y - 36, vx: 0, vy: -40, life: 0, max: 1, kind: 'glyph', ch: '01>$_{}'[(Math.random() * 8) | 0], color: '#7fe0b0' });
      if (st === 'antenna' && r < dt * 1.6) this.particles.push({ x: w.x, y: w.y - 40, vx: 0, vy: 0, life: 0, max: 1.2, kind: 'wave', color: '#b59cff' });
      if (st === 'switchboard' && r < dt * 4) this.particles.push({ x: w.x + (Math.random() - 0.5) * 30, y: w.y - 40, vx: (Math.random() - 0.5) * 30, vy: -20, life: 0, max: 0.6, kind: 'dot', color: '#7ad3e8' });
      if (st === 'planning' && r < dt * 1.2) this.stickies = Math.min(18, this.stickies + 1);
    }
  }

  walkTo(w, target) {
    w.path = routeBetween({ x: w.x, y: w.y }, w.spot, target, w.lane);
    w.target = target;
    w.state = 'walk';
  }
  faceToward(w, target, snap) {
    let fx, fy;
    if (target && target.face) [fx, fy] = target.face;
    else if (target && target.station && FACE[target.station]) [fx, fy] = FACE[target.station](target.x, target.y);
    else return;
    const a = Math.atan2(fx - w.x, fy - w.y);
    w.faceTarget = a;
    if (snap) w.face = a;
  }

  update(dt) {
    this.time += dt;
    const f = this.foreman;
    if (f.bubble && this.time > f.bubble.until) f.bubble = null;
    if (f.state === 'typing' && this.time > f.typingUntil) f.state = 'idle';
    if (f.state === 'tool' && this.time > f.toolUntil) f.state = 'idle';
    if (f.state === 'dispatching' && !f.bubble) f.state = 'idle';
    if (f.state === 'thinking' && !f.bubble) f.state = 'idle';
    f.blink -= dt; if (f.blink < -0.15) f.blink = 2 + Math.random() * 3;

    // station light decays toward occupancy
    const occ = {};
    for (const w of this.workers.values()) if (w.state === 'work' && w.cur && w.cur.station && !w.path.length) occ[w.cur.station] = (occ[w.cur.station] || 0) + 1;
    if (f.state === 'thinking' || f.state === 'typing' || f.state === 'dispatching') occ.office = (occ.office || 0) + 1;
    for (const key of Object.keys(this.stationLight)) {
      const target = Math.min(1, (occ[key] || 0) * 0.45);
      this.stationLight[key] = lerp(this.stationLight[key], target, 1 - Math.pow(0.2, dt));
    }
    this.occupancy = occ;

    for (const w of this.workers.values()) this.updateWorker(w, dt);

    for (const c of this.capsules) {
      c.t += dt / c.dur;
      if (c.t >= 1 && !c.done) { c.done = true; c.onArrive && c.onArrive(); }
    }
    this.capsules = this.capsules.filter((c) => !c.done);
    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === 'confetti' || p.kind === 'spark') p.vy += 260 * dt;
      if (p.kind === 'page') { p.vx *= 0.98; p.rot += dt * 3; }
    }
    this.particles = this.particles.filter((p) => p.life < p.max);
    if (this.handoffs.length) {
      for (const h of this.handoffs) h.t += dt / h.dur;
      this.handoffs = this.handoffs.filter((h) => h.t < 1);
    }
    for (const ft of this.floaters) ft.t += dt;
    this.floaters = this.floaters.filter((ft) => ft.t < 1.6);

    // truck: leaves once the shift's answer is shipped and nobody is mid-turn
    const tr = this.truck;
    if (tr.crates >= 1 && tr.state === 'parked' && this.shift.state !== 'running' && this.shift.state !== 'idle') { tr.state = 'leaving'; tr.t = 0; }
    if (tr.state === 'leaving') { tr.t += dt; tr.x = Math.pow(tr.t, 2) * 160; if (tr.t > 2.4) { tr.state = 'returning'; tr.t = 0; tr.crates = 0; } }
    if (tr.state === 'returning') { tr.t += dt; tr.x = Math.max(0, 900 * (1 - ease(Math.min(1, tr.t / 2.2)))); if (tr.t >= 2.2) { tr.state = 'parked'; tr.x = 0; if (this.shift.state !== 'waiting') this.shift.state = 'idle'; } }

    if (!this.instant) this.emitAmbient(dt);
  }

  updateWorker(w, dt) {
    if (w.gone) return;
    w.phase += dt * (w.state === 'walk' ? 11 : 2);
    w.blink -= dt; if (w.blink < -0.15) w.blink = 2 + Math.random() * 4;
    if (w.bubble && this.time > w.bubble.until) w.bubble = null;
    if (w.state === 'hidden') return;
    w.appear = Math.min(1, w.appear + dt * 3);
    if (w.faceTarget != null && !w.path.length) {
      let d = w.faceTarget - w.face;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      w.face += d * Math.min(1, dt * 8);
    }

    // Catch up when the animation lags behind the real event stream.
    const backlog = w.queue.filter((a) => a.kind === 'tool').length;
    const oldest = w.cur ? w.cur.at : w.queue.length ? w.queue[0].at : this.time;
    const lag = this.time - (oldest ?? this.time);
    let hurry = lag > 10 ? 4 : lag > 5 ? 2.8 : lag > 2.5 ? 1.8 : backlog > 0 ? 1.3 : 1;
    if (w.doneQueued && w.queue.some((a) => a.kind === 'tool')) hurry = Math.max(hurry, 2.6);
    w.hurry = hurry;

    if (!w.cur) {
      w.cur = w.queue.shift() || null;
      if (w.cur) this.beginAction(w, w.cur);
      else {
        w.idleT += dt;
        if (w.idleT > 9 && (!w.spot || w.spot.room !== 'pods') && !w.doneQueued) {
          w.cur = { kind: 'goto', spot: deskSpot(w.desk) };
          this.beginAction(w, w.cur);
        }
        return;
      }
    }

    const a = w.cur;
    if (w.path.length) {
      const sp = 235 * hurry * (a && a.kind === 'exit' ? 1.1 : 1);
      let step = sp * dt;
      while (step > 0 && w.path.length) {
        const p = w.path[0];
        const dx = p.x - w.x, dy = p.y - w.y;
        const d = Math.hypot(dx, dy);
        if (Math.abs(dx) > 0.5) w.dir = dx > 0 ? 1 : -1;
        if (d > 0.5) {
          const want = Math.atan2(dx, dy);
          let df = want - w.face;
          while (df > Math.PI) df -= Math.PI * 2;
          while (df < -Math.PI) df += Math.PI * 2;
          w.face += df * Math.min(1, dt * 14);
        }
        if (d <= step) { w.x = p.x; w.y = p.y; w.path.shift(); step -= d; } else { w.x += (dx / d) * step; w.y += (dy / d) * step; step = 0; }
      }
      if (!w.path.length) { w.spot = w.target; a.arrived = true; a.t = 0; this.faceToward(w, w.target); this.arrive(w, a); }
      return;
    }

    a.t = (a.t || 0) + dt;
    switch (a.kind) {
      case 'goto':
        w.state = 'idle';
        w.cur = null;
        break;
      case 'settle':
        w.state = 'idle'; w.cur = null; break;
      case 'pickup':
        w.state = 'idle';
        if (a.t > 0.45) { w.carry = 'ticket'; w.cur = null; }
        break;
      case 'tool': {
        w.state = 'work';
        const minWork = hurry > 2.5 ? 0.15 : hurry > 1.5 ? 0.35 : 1.1;
        const resolved = a.result || (w.queue.length && a.t > 3.2) || a.t > 45;
        if (a.t > minWork && resolved) {
          if (a.result === 'error') { this.floatText(w.x, w.y, '!', '#ff7a7a', 70); this.burst(w.x, w.y, 'smoke', 8, 30); w.bubble = { text: 'That failed, adjusting', kind: 'err', until: this.time + 1.8 }; }
          else {
            this.floatText(w.x + 12, w.y, '✓', '#8ee6a8', 66);
            if (w.bubble) w.bubble.until = this.time + 0.9;
          }
          const next = w.queue[0];
          if (!(next && next.kind === 'tool' && next.station === a.station)) { this.releaseSlot(w); w.carry = null; }
          w.cur = null;
          w.idleT = 0;
        }
        break;
      }
      case 'think':
        w.state = 'think';
        if (a.say) w.bubble = { text: a.say, kind: 'say', until: this.time + 2.5 };
        else if (!w.bubble || w.bubble.kind !== 'think') w.bubble = { kind: 'think', until: this.time + 30 };
        if ((w.queue.length && a.t > (w.hurry > 1.5 ? 0.1 : 0.6)) || a.t > 25) { w.cur = null; if (w.bubble && w.bubble.kind === 'think') w.bubble = null; w.idleT = 0; }
        break;
      case 'deliver':
        w.state = 'idle';
        if (a.t > 0.35 && !a.dropped) {
          a.dropped = true;
          w.carry = null;
          this.inboxCount++;
          const good = a.status === 'completed';
          this.burst(INBOX.x, INBOX.y, 'confetti', good ? 14 : 0, 40);
          this.floatText(INBOX.x, INBOX.y, good ? 'report in' : a.status, good ? '#e6c27a' : '#ff7a7a', 60);
          w.bubble = { text: good ? 'Report delivered!' : a.status === 'paused' ? 'Paused for the limit' : 'Had to stop here', kind: 'say', until: this.time + 1.8 };
          this.handoff({ x: w.x, y: w.y }, { x: INBOX.x, y: INBOX.y }, w.color, 'report');
          this.onDeliver && this.onDeliver(w);
        }
        if (a.t > 0.9) w.cur = null;
        break;
      case 'exit':
        w.alpha = Math.max(0, w.alpha - dt * 2);
        if (w.alpha <= 0) { w.gone = true; w.state = 'gone'; this.releaseDesk(w); this.onWorkerGone && this.onWorkerGone(w); this.opts.onGone && this.opts.onGone(w.id); }
        break;
      default:
        w.cur = null;
    }
  }

  beginAction(w, a) {
    w.idleT = 0;
    a.t = 0;
    switch (a.kind) {
      case 'goto':
        if (w.spot && Math.hypot(w.x - a.spot.x, w.y - a.spot.y) < 4) { a.arrived = true; this.faceToward(w, a.spot); return; }
        this.walkTo(w, a.spot);
        break;
      case 'tool': {
        if (w.slot && w.slot.station === a.station && w.spot && !w.path.length) {
          w.carry = CARRY[a.station] || null;
          w.bubble = { text: a.summary, kind: 'say', until: this.time + 999 };
          a.arrived = true;
          return;
        }
        this.releaseSlot(w);
        const target = this.claimSlot(w, a.station);
        w.carry = CARRY[a.station] || null;
        w.bubble = { text: a.summary, kind: 'say', until: this.time + 999 };
        if (this.instant) { w.x = target.x; w.y = target.y; w.spot = target; a.arrived = true; this.faceToward(w, target, true); return; }
        this.walkTo(w, target);
        break;
      }
      case 'think':
        break;
      case 'deliver':
        w.carry = 'package';
        w.bubble = { text: 'Bringing the report back', kind: 'say', until: this.time + 999 };
        this.releaseSlot(w);
        this.walkTo(w, { x: INBOX_STAND.x + (Math.random() - 0.5) * 30, y: INBOX_STAND.y, room: 'office', door: doorOf('office'), aisle: 'U', face: [INBOX.x, INBOX.y - 40] });
        break;
      case 'exit':
        w.bubble = { text: 'Clocking out 👋', kind: 'say', until: this.time + 999 };
        this.releaseDesk(w);
        w.path = routeBetween({ x: w.x, y: w.y }, w.spot, { x: LOBBY_DISPENSER.x + 20, y: 525, room: 'lobby', door: doorOf('lobby'), aisle: 'U' }, w.lane);
        w.path.push({ x: LOBBY_IN.x, y: 525 });
        w.target = { x: LOBBY_IN.x, y: 525, room: 'out', door: { x: 0, y: 525 }, aisle: 'U' };
        w.state = 'walk';
        break;
      default:
        break;
    }
  }
  arrive(w, a) {
    if (a.kind === 'tool') { w.state = 'work'; w.bubble = { text: a.summary, kind: 'say', until: this.time + 999 }; }
    if (a.kind === 'goto') w.bubble = w.bubble && w.bubble.kind === 'say' && w.bubble.until > this.time + 500 ? null : w.bubble;
  }
}
