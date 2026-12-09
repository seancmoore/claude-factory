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

// Minimum distance between the centres of two standing characters: about one axolotl body width.
export const BODY = 26;

// Where workers stand while using a station. Every spot here, in OVERFLOW, POOLS, BREAK_SPOTS and deskSpot() is
// on open floor in BOTH views (see PROPS) and at least BODY from every other spot. test/sim.test.js checks that.
export const SLOTS = {
  archive: [[110, 160], [190, 160], [270, 160], [350, 160], [430, 160], [150, 215], [270, 215], [390, 215]],
  antenna: [[1390, 260], [1670, 260], [1400, 160], [1660, 160], [1470, 290], [1590, 290]],
  planning: [[130, 835], [210, 835], [290, 835], [370, 835], [130, 960], [410, 960]],
  workbench: [[700, 860], [800, 860], [1000, 860], [1100, 860], [700, 960], [900, 955], [1100, 960]],
  engine: [[1370, 880], [1450, 880], [1530, 880], [1610, 880], [1690, 880], [1420, 970], [1640, 970]],
  switchboard: [[1160, 540], [1220, 540], [1280, 540], [1340, 540], [1190, 590], [1320, 590]],
  office: [[710, 295], [760, 285], [810, 295], [850, 280]],
};

// Second row for a full room. Each spot is handed to one extra worker at a time, so a pile-up spreads out
// instead of stacking on a random slot. Only when these run out too do workers double up (nudged apart).
export const OVERFLOW = {
  archive: [[210, 215], [330, 215], [90, 215], [450, 215], [230, 262], [310, 262], [190, 118], [310, 118]],
  antenna: [[1450, 232], [1610, 232], [1530, 240], [1440, 190], [1620, 190]],
  planning: [[85, 890], [170, 890], [370, 895], [440, 935], [85, 960]],
  workbench: [[800, 960], [1000, 960], [650, 960], [1150, 960], [650, 860], [1150, 860]],
  engine: [[1530, 970], [1475, 925], [1585, 925], [1365, 930], [1695, 930], [1530, 925]],
  switchboard: [[1255, 590], [1135, 575], [1385, 575]],
  office: [[735, 245], [700, 250]],
};

// What a worker faces while working at a station (the machine).
export const FACE = {
  archive: (x) => [x, 90], antenna: () => [1530, 140], planning: (x) => [x, 760],
  workbench: (x) => [x, 800], engine: (x) => [x, 790], switchboard: (x) => [x, 445], office: () => [900, 150],
};

// Two rows of six desks with a walkway between the third and fourth column, in line with the room's door.
// Both renderers draw desks, chairs and screens from this list.
export const DESK_COLS = [467, 569, 671, 789, 891, 993];
export const DESK_AISLE_Y = 521; // the strip between the two rows; everyone reaches their chair along it
export const DESKS = [];
for (let r = 0; r < 2; r++) for (const x of DESK_COLS) DESKS.push({ x, y: r === 0 ? 460 : 598, row: r });
// Workers past the last desk wait on the strip, between columns (never in front of the door walkway).
export const DESK_SPARE = [[518, DESK_AISLE_Y], [620, DESK_AISLE_Y], [840, DESK_AISLE_Y], [942, DESK_AISLE_Y]];

export const LOBBY_DISPENSER = { x: 125, y: 548 };
export const INBOX = { x: 1015, y: 262 };
export const INBOX_STAND = { x: 1015, y: 304 };
export const FOREMAN_POS = { x: 900, y: 150 };
export const FOREMAN_SEAT = { x: 900, y: 124 }; // where both views actually draw him: on his pouf behind the desk

// Short-stay standing spots that are not stations: the ticket machine queue and the inbox drop-off.
export const POOLS = {
  pickup: { room: 'lobby', face: [125, 490], spots: [[125, 527], [158, 531], [141, 560], [175, 562], [191, 533], [108, 560]] },
  inbox: { room: 'office', face: [INBOX.x, INBOX.y - 40], spots: [[1015, 304], [1047, 308], [983, 308], [1079, 304], [951, 304], [955, 262], [1075, 262], [923, 275], [1107, 275]] },
};

// Where an idle worker takes a break. One worker per spot.
export const BREAK_SPOTS = [
  { key: 'cooler', x: 1016, y: 516, room: 'pods', face: [1022, 486], say: 'Water break' },
  { key: 'bench-a', x: 228, y: 566, room: 'lobby', face: [228, 500], say: 'Quick breather' },
  { key: 'bench-b', x: 284, y: 566, room: 'lobby', face: [284, 500], say: 'Stretching my gills' },
];
export const BREAK_AFTER = 12; // seconds idle at the desk before a break
export const BREAK_LENGTH = 16; // seconds spent at the spot before heading back

// Solid furniture footprints in floor pixels, as each renderer draws them: [room, view, name, x0, y0, x1, y1].
// view '3d' is scene3d.js (the Designer's round 2 list), '2d' is scene2d.js, 'both' is the same in both.
// The two views lay some rooms out differently, so standing spots and walking routes are checked against both.
// Thin poles and things mounted on walls are left out. Keep this in step with the renderers when furniture moves.
const PROP_ROWS = [
  ['archive', 'both', 'shelf', 75, 64, 200, 105], ['archive', 'both', 'shelf', 209, 64, 331, 105], ['archive', 'both', 'shelf', 340, 64, 465, 105],
  ['archive', '3d', 'book stack', 60, 275, 150, 305], ['archive', '3d', 'book stack', 390, 275, 480, 305], ['archive', '3d', 'ladder', 443, 95, 473, 125],
  ['archive', '2d', 'book stack', 64, 278, 160, 308], ['archive', '2d', 'book stack', 380, 278, 476, 308],
  ['office', 'both', "foreman's desk", 775, 161, 1025, 224], ['office', 'both', "foreman's pouf", 870, 94, 930, 154],
  ['office', '3d', 'printer', 643, 107, 693, 149], ['office', '3d', 'chute', 1107, 107, 1157, 149], ['office', '3d', 'inbox tray', 990, 250, 1040, 274],
  ['office', '3d', 'plant', 655, 257, 681, 283], ['office', '3d', 'plant', 1129, 261, 1151, 283], ['office', '3d', 'coffee', 1136, 48, 1164, 73],
  ['office', '2d', 'ticket machine', 642, 106, 694, 148], ['office', '2d', 'shipping machine', 1106, 106, 1158, 148],
  ['office', '2d', 'inbox', 983, 236, 1047, 272], ['office', '2d', 'intake', 885, 47, 915, 77],
  ['office', '2d', 'plant', 632, 274, 672, 314], ['office', '2d', 'plant', 1131, 277, 1169, 315], ['office', '2d', 'cabinet', 1128, 44, 1162, 72],
  ['antenna', '3d', 'dish pad', 1498, 123, 1562, 187], ['antenna', '3d', 'mast', 1704, 74, 1716, 86],
  ['antenna', '3d', 'console', 1325, 285, 1387, 317], ['antenna', '3d', 'console', 1673, 285, 1735, 317],
  ['antenna', '3d', 'console', 1354, 77, 1416, 109], ['antenna', '3d', 'console', 1644, 77, 1706, 109],
  ['antenna', '2d', 'dish pad', 1470, 80, 1590, 200], ['antenna', '2d', 'mast', 1671, 71, 1685, 85],
  ['antenna', '2d', 'console', 1324, 112, 1356, 196], ['antenna', '2d', 'console', 1324, 216, 1356, 300],
  ['antenna', '2d', 'console', 1704, 112, 1736, 196], ['antenna', '2d', 'console', 1704, 216, 1736, 300],
  ['lobby', '3d', 'dispenser', 103, 480, 147, 500], ['lobby', '3d', 'time clock', 311, 438, 337, 452], ['lobby', '3d', 'bench', 200, 583, 310, 603],
  ['lobby', '3d', 'plant', 312, 480, 336, 504], ['lobby', '3d', 'plant', 66, 442, 86, 462],
  ['lobby', '2d', 'dispenser', 101, 470, 149, 496], ['lobby', '2d', 'time clock', 309, 445, 335, 471], ['lobby', '2d', 'bench', 198, 580, 312, 600],
  ['lobby', '2d', 'plant', 313, 575, 343, 605], ['lobby', '2d', 'plant', 59, 575, 89, 605],
  ['pods', 'both', 'water cooler', 1012, 476, 1032, 496],
  ['switchboard', '3d', 'patch panel', 1124, 444, 1190, 485], ['switchboard', '3d', 'patch panel', 1330, 444, 1396, 485],
  ['switchboard', '3d', 'stool', 1130, 484, 1150, 504], ['switchboard', '3d', 'stool', 1370, 484, 1390, 504],
  ['switchboard', '2d', 'patch panel', 1126, 442, 1218, 482], ['switchboard', '2d', 'patch panel', 1302, 442, 1394, 482],
  ['planning', '3d', 'round table', 195, 850, 345, 1000], ['planning', '3d', 'whiteboard', 402, 867, 474, 909],
  ['planning', '2d', 'pin board', 70, 734, 232, 794], ['planning', '2d', 'pin board', 308, 734, 470, 794], ['planning', '2d', 'round table', 203, 897, 337, 995],
  ['workbench', '3d', 'conveyor', 655, 772, 858, 828], ['workbench', '3d', 'conveyor', 942, 772, 1145, 828],
  ['workbench', '3d', 'robot arm', 774, 739, 806, 771], ['workbench', '3d', 'robot arm', 1004, 739, 1036, 771],
  ['workbench', '3d', 'bench', 690, 890, 810, 926], ['workbench', '3d', 'bench', 990, 890, 1110, 926], ['workbench', '3d', 'crate', 870, 984, 930, 1004],
  ['workbench', '2d', 'conveyor', 650, 772, 850, 806], ['workbench', '2d', 'conveyor', 950, 772, 1150, 806],
  ['workbench', '2d', 'robot arm', 739, 739, 761, 761], ['workbench', '2d', 'robot arm', 1039, 739, 1061, 761],
  ['workbench', '2d', 'bench', 702, 906, 798, 930], ['workbench', '2d', 'bench', 1002, 906, 1098, 930], ['workbench', '2d', 'crate', 870, 982, 930, 1000],
  ['engine', '3d', 'engine block', 1332, 745, 1482, 815], ['engine', '3d', 'flywheel', 1486, 748, 1494, 812], ['engine', '3d', 'server racks', 1604, 740, 1736, 780],
  ['engine', '3d', 'terminal', 1320, 824, 1370, 852], ['engine', '3d', 'terminal', 1691, 824, 1741, 852],
  ['engine', '2d', 'engine block', 1328, 736, 1494, 800], ['engine', '2d', 'server rack', 1572, 736, 1618, 800],
  ['engine', '2d', 'server rack', 1628, 736, 1674, 800], ['engine', '2d', 'server rack', 1684, 736, 1730, 800],
  ['engine', '2d', 'terminal', 1389, 916, 1451, 942], ['engine', '2d', 'terminal', 1609, 916, 1671, 942],
  ['dock', '3d', 'chute', 1597, 452, 1631, 488], ['dock', '3d', 'roller conveyor', 1615, 522, 1750, 558],
  ['dock', '3d', 'crates', 1507, 567, 1539, 593], ['dock', '3d', 'crates', 1567, 577, 1599, 603],
];
// Standing desks, as each view draws them. scene3d places each desk DESK_CLEAR px beyond where its worker
// stands (deskSpot), clamped inside the room; scene2d draws from DESKS.
const DESK_CLEAR = 27, DESK_DEPTH = 24;
DESKS.forEach((d, i) => {
  const sp = deskSpot(i), dir = Math.sign(sp.face[1] - sp.y) || -1, r = ROOMS.pods;
  const top = Math.max(r.y + 8 + DESK_DEPTH / 2, Math.min(r.y + r.h - 8 - DESK_DEPTH / 2, sp.y + dir * (DESK_CLEAR + DESK_DEPTH / 2)));
  const top2 = d.row === 0 ? d.y - 24 : d.y - 16;
  PROP_ROWS.push(['pods', '3d', 'desk', d.x - 37, top - DESK_DEPTH / 2, d.x + 37, top + DESK_DEPTH / 2], ['pods', '2d', 'desk', d.x - 36, top2, d.x + 36, Math.min(top2 + 26, r.y + r.h)]);
});
export const PROPS = PROP_ROWS.map(([room, view, name, x0, y0, x1, y1]) => ({ room, view, name, x0, y0, x1, y1 }));
// Every place a character can be told to stand: [{ x, y, room, kind }]. Desk spots cover the real desks and
// the spare places on the strip.
export function standSpots() {
  const out = [{ x: FOREMAN_SEAT.x, y: FOREMAN_SEAT.y, room: 'office', kind: 'foreman' }];
  for (const [room, list] of Object.entries(SLOTS)) for (const [x, y] of list) out.push({ x, y, room, kind: 'slot' });
  for (const [room, list] of Object.entries(OVERFLOW)) for (const [x, y] of list) out.push({ x, y, room, kind: 'overflow' });
  for (const [name, P] of Object.entries(POOLS)) for (const [x, y] of P.spots) out.push({ x, y, room: P.room, kind: name });
  for (const b of BREAK_SPOTS) out.push({ x: b.x, y: b.y, room: b.room, kind: 'break' });
  for (let i = 0; i < DESKS.length + DESK_SPARE.length; i++) { const d = deskSpot(i); out.push({ x: d.x, y: d.y, room: 'pods', kind: 'desk' }); }
  return out;
}

// The props a point (grown by `margin` px) touches. view: '3d', '2d' or leave out for either.
export function propsAt(x, y, margin = 0, view) {
  return PROPS.filter((p) => (!view || p.view === view || p.view === 'both') && x > p.x0 - margin && x < p.x1 + margin && y > p.y0 - margin && y < p.y1 + margin);
}

// Catch-up: when the real gap between two update() calls is longer than CATCHUP_GAP seconds (a throttled or
// hidden tab), the missing time is simulated in CATCHUP_STEP slices, up to CATCHUP_MAX seconds of floor time.
export const CATCHUP_GAP = 0.25;
export const CATCHUP_STEP = 0.05;
export const CATCHUP_MAX = 30;

export const LOBBY_IN = { x: -40, y: 520 };
// Just inside the street door: where arrivals step in and leavers step out.
export const LOBBY_GATE = { x: 66, y: 525 };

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
// Desk spots sit on the chair side of the desk. Everyone enters the room by its one real door and walks the
// strip between the rows, so nobody passes through a desk to reach their chair.
export function deskSpot(i) {
  const base = { room: 'pods', door: doorOf('pods'), aisle: ROOMS.pods.aisle, desk: i };
  if (i < DESKS.length) {
    const d = DESKS[i];
    return { ...base, x: d.x, y: d.row === 0 ? d.y + 30 : d.y - 46, face: [d.x, d.y] };
  }
  // No desk left: wait on the strip. Past the spare spots too, double up beside one (this can overlap).
  const k = i - DESKS.length;
  const [x, y] = DESK_SPARE[k % DESK_SPARE.length];
  const lap = Math.floor(k / DESK_SPARE.length);
  return { ...base, x: x + lap * 14, y, face: [x, y - 60] };
}

// The skeleton of a walk: out of one room by its door, along the aisles, in by the other room's door.
// Legs inside a room are straight here; FloorSim.walkTo() bends them around furniture with roomLeg().
export function routeBetween(from, fromSpot, to, lane) {
  const pts = [];
  let curAisle;
  let curX;
  if (fromSpot) {
    if (fromSpot.room === to.room) { pts.push({ x: to.x, y: to.y }); return pts; }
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

// ---------- walking inside a room: around the furniture ----------
// Each room is a small grid. Floor costs 1 per pixel; a cell inside a prop costs a lot more, and a cell within
// ROUTE_PAD of one a little more. A* then finds the cheapest way: around furniture where there is a way, hugging
// it where the gap is narrow, and straight through only where a renderer has furniture across a doorway (the
// route still arrives; propCrossings() in the tests lists exactly where that happens).
const ROUTE_CELL = 6;
const ROUTE_PAD = 11;
const PROP_COST = 60;
const PAD_COST = 5;
const WALL_PAD = 10;
const SPOT_PAD = 16;
const SPOT_COST = 4;
const grids = new Map();
function roomGrid(room) {
  let g = grids.get(room);
  if (g) return g;
  const r = ROOMS[room];
  const nx = Math.ceil(r.w / ROUTE_CELL), ny = Math.ceil(r.h / ROUTE_CELL);
  const cost = new Float32Array(nx * ny).fill(1);
  for (const p of PROPS) {
    if (p.room !== room) continue;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = r.x + (i + 0.5) * ROUTE_CELL, y = r.y + (j + 0.5) * ROUTE_CELL;
      if (x > p.x0 && x < p.x1 && y > p.y0 && y < p.y1) cost[j * nx + i] += PROP_COST;
      else if (x > p.x0 - ROUTE_PAD && x < p.x1 + ROUTE_PAD && y > p.y0 - ROUTE_PAD && y < p.y1 + ROUTE_PAD) cost[j * nx + i] += PAD_COST;
    }
  }
  // Walls count as furniture (hugging one looks like walking inside it), except in the doorway and the two
  // street openings. Other characters' standing spots get a small cost so routes pass between them, not over them.
  const door = doorOf(room);
  const spots = standSpots().filter((p) => p.room === room);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = r.x + (i + 0.5) * ROUTE_CELL, y = r.y + (j + 0.5) * ROUTE_CELL;
    const edge = Math.min(x - r.x, r.x + r.w - x, y - r.y, r.y + r.h - y);
    const inDoor = Math.abs(x - door.x) < 30 && Math.abs(y - door.y) < WALL_PAD + 2;
    const inGate = (room === 'lobby' && x < r.x + WALL_PAD && y > 494 && y < 556) || (room === 'dock' && x > r.x + r.w - WALL_PAD && y > 470 && y < 596);
    if (edge < WALL_PAD && !inDoor && !inGate) cost[j * nx + i] += PROP_COST * 2;
    for (const p of spots) if (Math.abs(p.x - x) < SPOT_PAD && Math.abs(p.y - y) < SPOT_PAD) { cost[j * nx + i] += SPOT_COST; break; }
  }
  g = { r, nx, ny, cost };
  grids.set(room, g);
  return g;
}
const cellOf = (g, x, y) => {
  const i = Math.max(0, Math.min(g.nx - 1, Math.floor((x - g.r.x) / ROUTE_CELL)));
  const j = Math.max(0, Math.min(g.ny - 1, Math.floor((y - g.r.y) / ROUTE_CELL)));
  return j * g.nx + i;
};
function lineCost(g, a, b) {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(d / 3));
  let sum = 0;
  for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; sum += g.cost[cellOf(g, lerp(a.x, b.x, t), lerp(a.y, b.y, t))]; }
  return (sum / n) * d;
}
const legCache = new Map();
// Points to walk from a to b inside one room (a itself is left out; the last point is exactly b).
export function roomLeg(room, a, b) {
  if (!ROOMS[room]) return [{ x: b.x, y: b.y }];
  const key = `${room}|${Math.round(a.x)}|${Math.round(a.y)}|${Math.round(b.x)}|${Math.round(b.y)}`;
  let pts = legCache.get(key);
  if (!pts) {
    pts = findLeg(roomGrid(room), a, b);
    if (legCache.size > 4000) legCache.clear();
    legCache.set(key, pts);
  }
  return pts.map((p) => ({ x: p.x, y: p.y, room }));
}
function findLeg(g, a, b) {
  const { nx, ny, cost } = g;
  const start = cellOf(g, a.x, a.y), goal = cellOf(g, b.x, b.y);
  const centre = (c) => ({ x: g.r.x + ((c % nx) + 0.5) * ROUTE_CELL, y: g.r.y + (Math.floor(c / nx) + 0.5) * ROUTE_CELL });
  let cells = [start];
  if (start !== goal) {
    // A* over the 8 neighbours with a small binary heap.
    const dist = new Float32Array(nx * ny).fill(Infinity), prev = new Int32Array(nx * ny).fill(-1), done = new Uint8Array(nx * ny);
    const gx = goal % nx, gy = Math.floor(goal / nx);
    const h = (c) => Math.hypot((c % nx) - gx, Math.floor(c / nx) - gy) * ROUTE_CELL;
    const heap = [[h(start), start]];
    dist[start] = 0;
    const push = (item) => { let i = heap.push(item) - 1; while (i > 0) { const up = (i - 1) >> 1; if (heap[up][0] <= heap[i][0]) break; [heap[up], heap[i]] = [heap[i], heap[up]]; i = up; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; }
      }
      return top;
    };
    while (heap.length) {
      const [, c] = pop();
      if (done[c]) continue;
      done[c] = 1;
      if (c === goal) break;
      const ci = c % nx, cj = Math.floor(c / nx);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
        const n = j * nx + i;
        if (done[n]) continue;
        const nd = dist[c] + (di && dj ? 1.4142 : 1) * ROUTE_CELL * (cost[c] + cost[n]) / 2;
        if (nd < dist[n]) { dist[n] = nd; prev[n] = c; push([nd + h(n), n]); }
      }
    }
    cells = [];
    for (let c = goal; c !== -1; c = prev[c]) cells.push(c);
    cells.reverse();
  }
  // Exact ends, cell centres in between, then pull the string tight wherever a straight line costs no more.
  const raw = [{ x: a.x, y: a.y }, ...cells.slice(1, -1).map(centre), { x: b.x, y: b.y }];
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + lineCost(g, raw[i - 1], raw[i]));
  const out = [];
  let i = 0;
  while (i < raw.length - 1) {
    let j = raw.length - 1;
    while (j > i + 1 && lineCost(g, raw[i], raw[j]) > (cum[j] - cum[i]) * 1.06 + 0.5) j--;
    out.push(raw[j]);
    i = j;
  }
  return out;
}
// Where a polyline runs through furniture: [{ name, view, room }] for every prop a sample point lands inside.
export function propCrossings(pts) {
  const hit = new Map();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3));
    for (let k = 0; k <= n; k++) for (const p of propsAt(lerp(a.x, b.x, k / n), lerp(a.y, b.y, k / n))) hit.set(p, p);
  }
  return [...hit.values()];
}

// ---------- simulation ----------
const AVOID_RANGE = 46; // px: how far a walker looks for others
const SIDESTEP = 12; // px: the most a walker moves off its path to pass someone
const YIELD_BUDGET = 0.7; // seconds per walk a worker may spend slowed behind someone

export class FloorSim {
  constructor(opts = {}) {
    this.opts = opts;
    this.speed = 1;
    this.time = 0;
    this.selected = null;
    this.hover = null;
    this.followMode = false;
    // Wall clock in ms. Injectable so tests can move time without sleeping.
    this.now = opts.now || (() => performance.now());
    this.lastNow = null;
    this.quiet = false; // true while catching up: no particles, floaters or hand-off arcs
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
    this.overUse = {};
    this.crowd = {};
    this.poolUse = {};
    this.breakUse = [];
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
      x: LOBBY_IN.x, y: LOBBY_IN.y + lane * 0.5, path: [], spot: null, desk: deskIdx, lane, side: 0, yieldLeft: 0,
      state: 'waiting', queue: [], cur: null, bubble: null, carry: 'ticket', alpha: 1, phase: Math.random() * 6,
      dir: 1, face: 0, blink: Math.random() * 4, idleT: 0, gone: false, workT: 0, delivered: false, status: 'working', toolCount: 0,
      parent: w.parentWorker || null, spawnAt: this.time, appear: 0, breakSpot: null,
    };
    this.workers.set(w.id, ent);
    this.order.push(w.id);
    const go = () => {
      ent.state = 'walk';
      ent.carry = null;
      const walkIn = [];
      if (!parent) {
        // In through the street door, then to a free place at the ticket machine.
        ent.spot = { x: ent.x, y: ent.y, room: 'lobby', door: doorOf('lobby'), aisle: 'U' };
        walkIn.push({ kind: 'goto', pool: 'pickup', label: 'Clocking in' });
        walkIn.push({ kind: 'pickup' });
      }
      walkIn.push({ kind: 'goto', spot: deskSpot(deskIdx), label: 'Heading to desk' });
      walkIn.push({ kind: 'settle' });
      // Clocking in comes first even if work was already queued while the hiring ticket was still in the pipe.
      ent.queue.unshift(...walkIn);
    };
    if (parent && !parent.gone) {
      // A sub-hire: the parent worker calls them over. They step in at the door of the parent's room (never on
      // top of the parent or inside the furniture around them) and head for a desk.
      const at = parent.spot && !parent.path.length ? parent.spot.door : { x: parent.x, y: parent.y };
      ent.x = at.x; ent.y = at.y; ent.spot = null;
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
    if (!this.instant) this.launchCapsule(PIPE_SHIP, '#d9b25f', 1.6, () => { this.truck.crates++; if (!this.quiet) this.burst(1640, 520, ok ? 'confetti' : 'smoke', 30, 40); }, 'crate');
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
      if (w.doneQueued) { w.gone = true; w.state = 'gone'; w.queue = []; w.cur = null; this.releaseSlot(w); this.releaseBreak(w); this.releasePool(w); this.releaseDesk(w); this.onWorkerGone && this.onWorkerGone(w); continue; }
      this.releaseBreak(w);
      this.releasePool(w);
      let target;
      if (lastTool) {
        this.releaseSlot(w);
        target = this.claimSlot(w, lastTool.station);
        w.cur = { ...lastTool, arrived: true, t: 0 };
        w.state = 'work';
        w.bubble = { text: lastTool.summary, kind: 'say', until: this.time + 999 };
      } else {
        this.releaseSlot(w);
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
    const take = (list, use, owned) => {
      for (let k = 0; k < list.length; k++) {
        if (use[k]) continue;
        use[k] = w.id;
        w.slot = { station, i: k, owned, over: !owned };
        return { ...spot(station, list[k][0], list[k][1]), station };
      }
      return null;
    };
    const slots = SLOTS[station];
    const over = OVERFLOW[station] || [];
    const got = take(slots, (this.slotUse[station] = this.slotUse[station] || []), true)
      || take(over, (this.overUse[station] = this.overUse[station] || []), false);
    if (got) return got;
    // Every spot is taken: double up beside an overflow spot, nudged by a fixed pattern so nobody stacks exactly.
    // (This is the one place two workers at a station can still overlap: more workers than spots in one room.)
    const n = (this.crowd[station] = (this.crowd[station] || 0) + 1);
    const pool = over.length ? over : slots;
    const [x, y] = pool[n % pool.length];
    const r = ROOMS[station];
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    w.slot = { station, i: -1, owned: false, over: false };
    return { ...spot(station, clamp(x + (((n * 37) % 29) - 14), r.x + 16, r.x + r.w - 16), clamp(y + 12 + (n % 3) * 5, r.y + 16, r.y + r.h - 16)), station };
  }
  releaseSlot(w) {
    if (w.slot && w.slot.i >= 0) {
      const use = (w.slot.owned ? this.slotUse : this.overUse)[w.slot.station];
      if (use && use[w.slot.i] === w.id) use[w.slot.i] = null;
    }
    w.slot = null;
  }
  // Pools (POOLS): the ticket machine queue and the inbox drop-off. One worker per spot, like slots.
  claimPool(w, name) {
    const P = POOLS[name];
    const use = (this.poolUse[name] = this.poolUse[name] || []);
    let k = 0;
    while (k < P.spots.length && use[k]) k++;
    let [x, y] = P.spots[k % P.spots.length];
    if (k < P.spots.length) { use[k] = w.id; w.pool = { name, i: k }; }
    else { const n = (this.crowd[name] = (this.crowd[name] || 0) + 1); [x, y] = P.spots[n % P.spots.length]; x += ((n * 37) % 21) - 10; y += 8; } // all taken: double up (can overlap)
    return { ...spot(P.room, x, y), face: P.face };
  }
  releasePool(w) {
    if (w.pool && this.poolUse[w.pool.name][w.pool.i] === w.id) this.poolUse[w.pool.name][w.pool.i] = null;
    w.pool = null;
  }
  // Break spots: breakUse[k] holds the id of the worker standing at BREAK_SPOTS[k].
  claimBreak(w) {
    for (let k = 0; k < BREAK_SPOTS.length; k++) {
      if (this.breakUse[k]) continue;
      this.breakUse[k] = w.id;
      w.breakSpot = k;
      const b = BREAK_SPOTS[k];
      return { ...spot(b.room, b.x, b.y), face: b.face, breakSpot: k };
    }
    return null;
  }
  releaseBreak(w) {
    if (w.breakSpot != null && this.breakUse[w.breakSpot] === w.id) this.breakUse[w.breakSpot] = null;
    w.breakSpot = null;
  }
  // The worker is about to walk away from wherever they stand: hand back every spot they hold there.
  // (A station slot is kept while they stand on it, even between tools, so nobody else is sent onto it.)
  leave(w, keepSlot) {
    if (!keepSlot) this.releaseSlot(w);
    this.releaseBreak(w);
    this.releasePool(w);
  }
  // Stop a walk part-way and work out where the worker is, so the next route starts from a sensible place.
  haltWalk(w) {
    if (!w.path.length) return;
    const next = w.path[0];
    // Tagged points belong to a leg inside a room; untagged ones are doors and aisles.
    w.spot = next.room && ROOMS[next.room] ? spot(next.room, w.x, w.y) : null;
    w.path = [];
    w.side = 0;
  }
  // New work arrived while the worker was on (or walking to or from) a break: drop the cup and let the queue run.
  endBreak(w) {
    this.haltWalk(w);
    this.releaseBreak(w);
    if (w.carry === 'cup') w.carry = null;
    if (w.bubble && w.bubble.breakTalk) w.bubble = null;
    w.state = 'idle';
    w.cur = null;
  }

  launchCapsule(pts, color, dur, onArrive, kind) {
    if (this.instant) { onArrive && onArrive(); return; }
    this.capsules.push({ pts, color, t: 0, dur, onArrive, kind });
  }
  handoff(from, to, color, kind) {
    if (this.instant || this.quiet) return;
    this.handoffs.push({ from, to, color, t: 0, dur: 0.9, kind });
  }
  // h = height above the floor, in floor pixels.
  floatText(x, y, text, color, h = 50) {
    if (this.instant || this.quiet) return;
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

  // Build the path to a spot: the aisle skeleton from routeBetween(), with each leg inside a room bent around
  // the furniture by roomLeg(). Points inside a room carry `room` (see haltWalk).
  pathTo(w, target) {
    const here = { x: w.x, y: w.y };
    const skel = routeBetween(here, w.spot, target, w.lane);
    if (w.spot && w.spot.room === target.room) return roomLeg(target.room, here, target);
    const out = [];
    let rest = skel;
    if (w.spot) { out.push(...roomLeg(w.spot.room, here, skel[0])); delete out[out.length - 1].room; rest = skel.slice(1); }
    out.push(...rest.slice(0, -1));
    out.push(...roomLeg(target.room, rest.length > 1 ? rest[rest.length - 2] : here, target));
    return out;
  }
  walkTo(w, target) {
    w.path = this.pathTo(w, target);
    w.target = target;
    w.state = 'walk';
    w.rx = w.x; w.ry = w.y; w.side = 0;
    w.yieldLeft = YIELD_BUDGET;
  }
  // Everyone solid on the floor: workers who are visible and inside the building, plus the foreman.
  solids() {
    const out = [{ id: 'foreman', x: FOREMAN_SEAT.x, y: FOREMAN_SEAT.y, standing: true }];
    for (const w of this.workers.values()) {
      if (w.gone || w.state === 'hidden' || w.x < ROOMS.lobby.x) continue;
      out.push({ id: w.id, x: w.x, y: w.y, standing: !w.path.length, w });
    }
    return out;
  }
  // The ones standing still (not walking, fully arrived, not fading out). No two of these may overlap.
  standing() { return this.solids().filter((c) => c.standing && (!c.w || (c.w.appear >= 1 && c.w.alpha >= 1))); }
  // Cheap local avoidance for one walker. Returns { slow, side }: a speed factor and a sideways offset (px, to
  // the walker's left when positive). Oncoming walkers and anyone standing in the way are passed on the side;
  // someone walking the same way just ahead is followed instead of walked through. Yielding draws on a small
  // per-walk time budget and is skipped when the worker is behind schedule, so it cannot deadlock or hold up a tool.
  avoid(w, hx, hy) {
    let slow = 1, side = 0;
    for (const o of this.solidsNow) {
      if (o.w === w) continue;
      const dx = o.x - w.rx, dy = o.y - w.ry;
      if (dx * dx + dy * dy > AVOID_RANGE * AVOID_RANGE) continue;
      const ahead = dx * hx + dy * hy, lat = dx * -hy + dy * hx;
      if (ahead < -4 || Math.abs(lat) > BODY) continue;
      const ow = o.w;
      const sameWay = ow && ow.path.length && ow.hx != null && ow.hx * hx + ow.hy * hy > 0.4;
      if (sameWay) { if (ahead > 0) slow = Math.min(slow, Math.max(0.3, (ahead - BODY * 0.6) / BODY)); continue; }
      // Pass with them on our left when they are dead ahead (both sides of a head-on pick the same rule, so they part).
      side += (lat >= -1 ? -1 : 1) * (BODY - Math.abs(lat)) * 0.6;
    }
    return { slow, side: Math.max(-SIDESTEP, Math.min(SIDESTEP, side)) };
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

  // Called once per rendered frame with the (clamped) frame time. Renderers clamp dt so one slow frame cannot
  // teleport anyone, which means a throttled or hidden tab would fall behind the real event stream. So the sim
  // keeps its own wall clock and plays the lost time here, quietly, before the normal step.
  update(dt) {
    const now = this.now();
    const gap = this.lastNow == null ? 0 : (now - this.lastNow) / 1000;
    this.lastNow = now;
    if (gap > CATCHUP_GAP) {
      const missing = Math.min(CATCHUP_MAX, gap * this.speed - dt);
      const n = Math.floor(missing / CATCHUP_STEP + 1e-6);
      this.quiet = true;
      for (let i = 0; i < n; i++) this.step(CATCHUP_STEP);
      const rest = missing - n * CATCHUP_STEP;
      if (rest > 1e-3) this.step(rest);
      this.quiet = false;
    }
    this.step(dt);
  }

  step(dt) {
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

    this.solidsNow = this.solids();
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

    if (!this.instant && !this.quiet) this.emitAmbient(dt);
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

    // Work always wins over a break, on the same frame it arrives.
    if (w.cur && w.cur.kind === 'break' && w.queue.length) this.endBreak(w);

    if (!w.cur) {
      w.cur = w.queue.shift() || null;
      if (w.cur) this.beginAction(w, w.cur);
      else {
        w.idleT += dt;
        if (w.idleT > 9 && (!w.spot || w.spot.desk == null) && !w.doneQueued) {
          w.cur = { kind: 'goto', spot: deskSpot(w.desk) };
          this.beginAction(w, w.cur);
        } else if (w.idleT > BREAK_AFTER && w.spot && w.spot.desk != null && !w.doneQueued) {
          const target = this.claimBreak(w);
          if (target) { w.cur = { kind: 'break', spot: target }; this.beginAction(w, w.cur); }
          else w.idleT = 0; // every spot is taken; look again later
        }
        return;
      }
    }

    const a = w.cur;
    if (w.path.length) {
      let sp = 235 * hurry * (a && a.kind === 'exit' ? 1.1 : 1);
      // Heading along the rail (the planned path); the body may be a little to one side of it.
      const p0 = w.path[0];
      const hd = Math.hypot(p0.x - w.rx, p0.y - w.ry) || 1;
      w.hx = (p0.x - w.rx) / hd; w.hy = (p0.y - w.ry) / hd;
      const av = this.avoid(w, w.hx, w.hy);
      if (av.slow < 1 && w.yieldLeft > 0 && hurry < 1.5) { sp *= av.slow; w.yieldLeft -= dt; }
      w.side += (av.side - w.side) * Math.min(1, dt * 9);
      let step = sp * dt;
      while (step > 0 && w.path.length) {
        const p = w.path[0];
        const dx = p.x - w.rx, dy = p.y - w.ry;
        const d = Math.hypot(dx, dy);
        if (Math.abs(dx) > 0.5) w.dir = dx > 0 ? 1 : -1;
        if (d > 0.5) {
          const want = Math.atan2(dx, dy);
          let df = want - w.face;
          while (df > Math.PI) df -= Math.PI * 2;
          while (df < -Math.PI) df += Math.PI * 2;
          w.face += df * Math.min(1, dt * 14);
        }
        if (d <= step) { w.rx = p.x; w.ry = p.y; w.path.shift(); step -= d; } else { w.rx += (dx / d) * step; w.ry += (dy / d) * step; step = 0; }
      }
      if (!w.path.length) { w.x = w.rx; w.y = w.ry; w.side = 0; w.spot = w.target; a.arrived = true; a.t = 0; this.faceToward(w, w.target); this.arrive(w, a); return; }
      // The sidestep fades out over the last stretch so the walk ends exactly on the spot.
      const last = w.path[w.path.length - 1];
      const k = w.path.length > 1 ? 1 : Math.min(1, Math.hypot(last.x - w.rx, last.y - w.ry) / 36);
      w.x = w.rx - w.hy * w.side * k; w.y = w.ry + w.hx * w.side * k;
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
      case 'break':
        if (a.back) { w.state = 'idle'; w.cur = null; w.idleT = -2 * BREAK_AFTER; break; } // back at the desk; no new break for a while
        w.state = 'break';
        if (a.t > BREAK_LENGTH) {
          this.releaseBreak(w);
          w.carry = null;
          a.back = true;
          this.walkTo(w, deskSpot(w.desk));
        }
        break;
      case 'pickup':
        w.state = 'idle';
        if (a.t > 0.45) { w.carry = 'ticket'; w.cur = null; }
        break;
      case 'tool': {
        w.state = 'work';
        const minWork = hurry > 2.5 ? 0.15 : hurry > 1.5 ? 0.35 : 1.1;
        const resolved = a.result || (w.queue.length && a.t > 3.2) || a.t > 45;
        if (a.t > minWork && resolved) {
          if (a.result === 'error') { this.floatText(w.x, w.y, '!', '#ff7a7a', 70); if (!this.quiet) this.burst(w.x, w.y, 'smoke', 8, 30); w.bubble = { text: 'That failed, adjusting', kind: 'err', until: this.time + 1.8 }; }
          else {
            this.floatText(w.x + 12, w.y, '✓', '#8ee6a8', 66);
            if (w.bubble) w.bubble.until = this.time + 0.9;
          }
          const next = w.queue[0];
          if (!(next && next.kind === 'tool' && next.station === a.station)) w.carry = null;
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
          if (!this.quiet) this.burst(INBOX.x, INBOX.y, 'confetti', good ? 14 : 0, 40);
          this.floatText(INBOX.x, INBOX.y, good ? 'report in' : a.status, good ? '#e6c27a' : '#ff7a7a', 60);
          w.bubble = { text: good ? 'Report delivered!' : a.status === 'paused' ? 'Paused for the limit' : 'Had to stop here', kind: 'say', until: this.time + 1.8 };
          this.handoff({ x: w.x, y: w.y }, { x: INBOX.x, y: INBOX.y }, w.color, 'report');
          this.onDeliver && this.onDeliver(w);
        }
        if (a.t > 0.9) w.cur = null;
        break;
      case 'exit':
        w.alpha = Math.max(0, w.alpha - dt * 2);
        if (w.alpha <= 0) { w.gone = true; w.state = 'gone'; this.leave(w); this.releaseDesk(w); this.onWorkerGone && this.onWorkerGone(w); this.opts.onGone && this.opts.onGone(w.id); }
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
        if (a.pool) { this.leave(w); a.spot = this.claimPool(w, a.pool); }
        if (w.spot && Math.hypot(w.x - a.spot.x, w.y - a.spot.y) < 4) { a.arrived = true; this.faceToward(w, a.spot); return; }
        if (!a.pool) this.leave(w);
        this.walkTo(w, a.spot);
        break;
      case 'break':
        this.releaseSlot(w);
        this.releasePool(w);
        this.walkTo(w, a.spot);
        break;
      case 'tool': {
        if (w.slot && w.slot.station === a.station && w.spot && !w.path.length) {
          w.carry = CARRY[a.station] || null;
          w.bubble = { text: a.summary, kind: 'say', until: this.time + 999 };
          a.arrived = true;
          return;
        }
        this.leave(w);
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
        this.leave(w);
        this.walkTo(w, this.claimPool(w, 'inbox'));
        break;
      case 'exit': {
        w.bubble = { text: 'Clocking out 👋', kind: 'say', until: this.time + 999 };
        this.leave(w);
        this.releaseDesk(w);
        // Out through the lobby and its street door.
        const gate = spot('lobby', LOBBY_GATE.x, LOBBY_GATE.y);
        this.walkTo(w, gate);
        w.path.push({ x: LOBBY_IN.x, y: LOBBY_GATE.y });
        w.target = { x: LOBBY_IN.x, y: LOBBY_GATE.y, room: 'out', door: { x: 0, y: LOBBY_GATE.y }, aisle: 'U' };
        break;
      }
      default:
        break;
    }
  }
  arrive(w, a) {
    if (a.kind === 'tool') { w.state = 'work'; w.bubble = { text: a.summary, kind: 'say', until: this.time + 999 }; }
    if (a.kind === 'break' && !a.back) {
      w.state = 'break';
      w.carry = 'cup';
      w.bubble = { text: BREAK_SPOTS[a.spot.breakSpot].say, kind: 'say', until: this.time + 2.2, breakTalk: true };
    }
    if (a.kind === 'goto') w.bubble = w.bubble && w.bubble.kind === 'say' && w.bubble.until > this.time + 500 ? null : w.bubble;
  }
}
