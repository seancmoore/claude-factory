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
  planning: { label: 'Test Lab', sub: 'Tests · tryouts · plans', tint: '#ffb38a', icon: '🧪' },
  workbench: { label: 'Assembly Line', sub: 'Edit · Write', tint: '#ff9f86', icon: '🔧' },
  engine: { label: 'Engine Room', sub: 'Builds · servers · git', tint: '#7fe0b0', icon: '⚙' },
  switchboard: { label: 'Switchboard', sub: 'MCP · skills · other', tint: '#7ad3e8', icon: '🔌' },
  pods: { label: 'Crew Desks', sub: 'Thinking · writing', tint: '#c9c3b5', icon: '' },
  lobby: { label: 'Lobby', sub: 'Hiring · clock out', tint: '#c9c3b5', icon: '' },
  dock: { label: 'Shipping Dock', sub: 'Push · publish · send', tint: '#e6c27a', icon: '' },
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

// How much floor one character takes up, in floor pixels at character scale 1: half the width across the gills,
// the reach ahead of the centre (hat brim, hands) and the reach behind it (tail). Both renderers draw workers to
// fit inside this at every zoom. A standing spot's footprint is this rectangle turned to face what the worker
// looks at; footprint() builds it.
export const FOOT = { half: 30, front: 30, back: 26 };
// The closest two characters' centres may ever come, standing or walking. Walks are planned so this holds.
export const CLEAR = 40;

// Where workers stand while using a station: [x, y] or [x, y, faceX, faceY] (FACE gives the default facing).
// Every spot here and in OVERFLOW, POOLS, BREAK_SPOTS and deskSpot() has a footprint that touches no furniture in
// either view (see PROPS), no wall (4 px margin) and no other footprint, and can be reached from the room's door
// without passing within CLEAR of any other spot, so a full room never traps anyone. test/sim.test.js checks it.
// Polish round 2 (WS1): every spot whose work does not need a wall in front of it faces the open side of the floor
// (+z, south, where the default camera stands), within 50 degrees: readers turn out of the shelves with the book,
// Radio and Engine crew face the room, Planning faces the table three-quarter. Only the ticket machine, the patch
// panels, the conveyor, the whiteboard and the Foreman's visitor spot still face their machine.
export const SLOTS = {
  archive: [[270, 136], [208, 136], [332, 136], [146, 136], [394, 136], [84, 136], [210, 234], [330, 234]],
  antenna: [[1400, 150], [1660, 150], [1400, 252], [1660, 252]],
  planning: [[112, 824, 112, 924], [428, 824, 428, 924], [112, 900, 112, 1000]],
  workbench: [[850, 860], [950, 860], [838, 962, 838, 1062], [962, 962, 962, 1062]],
  engine: [[1482, 866], [1578, 866], [1420, 974], [1640, 974]],
  switchboard: [[1184, 516], [1336, 516], [1198, 578], [1322, 578]],
  office: [[722, 200, 900, 200]],
  // one place, at the head of the roller conveyor, half turned to the open side: the chute, the crates and the door leave
  // room for one person with CLEAR (whoever comes second waits at their desk, like for any full room)
  dock: [[1570, 534, 1640, 617]],
};

// More places for a full room, handed out one worker each after the slots. When these are taken too, the next
// worker waits at their desk until a spot frees up: nobody ever doubles up.
export const OVERFLOW = {
  archive: [[148, 234], [392, 234], [86, 234], [454, 234]],
  antenna: [[1464, 258], [1596, 258]],
  planning: [[112, 962, 112, 1062], [428, 960, 428, 890]],
  workbench: [[900, 952, 900, 1052]],
  engine: [[1530, 968]],
  switchboard: [[1260, 578]],
  office: [],
  dock: [],
};

// What a worker faces while working at a station (the machine), unless the spot names its own facing.
export const FACE = {
  archive: (x, y) => [x, y + 100], antenna: (x, y) => [x, y + 100], planning: (x) => [x, 760],
  workbench: (x) => [x, 800], engine: (x, y) => [x, y + 100], switchboard: (x) => [x, 445], office: () => [900, 150], dock: (x, y) => [x + 70, y + 83],
};
const faceOf = (station, s) => (s.length > 2 ? [s[2], s[3]] : FACE[station](s[0], s[1]));

// One row of six standing desks along the south wall (polish round 2: the classic sim-game layout). Each worker
// stands on the NORTH side of their desk facing +z (south, toward the camera) over the back of their monitor. d.y is
// the line the worker faces (the desk row). Both renderers draw desks and screens from this list. (Two facing rows
// do not fit: the room is 180 px deep, and a walkway between two rows of people needs CLEAR on each side of it.)
export const DESK_COLS = [480, 580, 680, 780, 880, 980];
export const DESK_AISLE_Y = 504; // the walkway through the room; everyone reaches their place along it
export const DESKS = DESK_COLS.map((x) => ({ x, y: 580, row: 0 }));
// Workers past the last desk get a place along the north wall, back to the wall, facing south, nearest the door
// first; the door (x 730) stays clear, and the water cooler by the east wall bounds the row.
export const DESK_SPARE = [668, 792, 606, 854, 544, 916, 482, 978].map((x) => [x, 460]);
// How many workers have somewhere to stand in Crew Desks. Past this, new hires wait outside for a place.
export const DESK_PLACES = DESKS.length + DESK_SPARE.length;

export const LOBBY_DISPENSER = { x: 125, y: 548 };
export const INBOX = { x: 1015, y: 262 };
export const INBOX_STAND = { x: 951, y: 292 };
export const FOREMAN_POS = { x: 900, y: 150 };
export const FOREMAN_SEAT = { x: 900, y: 124 }; // where both views actually draw him: on his pouf behind the desk
// The Secretary (the front desk), the built-in prompt translator: always behind the reception desk in the Lobby (like the Foreman in his
// office). She stands in the north-east corner with her back to the north wall and faces straight south, the floor's open side, so
// her face reads from the floor camera without turning her head (23 Dec 2026, the owner's call; before: the south-east corner facing the
// street door with her head turned). The counter is in front of her. Every hire clocks in there (POOLS.pickup: one place south-west
// of the counter, one in front of it); the kiosk is only where the Foreman's hiring ticket arrives. The time clock stands by the
// kiosk, the snake plant in the south-east corner, the Lobby break spot by the bench.
// The desk is the 'front desk' row in PROPS; her own footprint is a stand spot (kind 'frontdesk'), and the
// planner gives her CLEAR like everybody else (blockers, timelines, solids).
export const FRONT_DESK = { x: 312, y: 464, face: [312, 700] };
// The built-in subagent whose work she does at the desk: a worker of this subagent_type never walks the floor.
// 'danielle' was her id when she was a saved hire; shifts recorded then still replay at the desk.
export const FRONT_DESK_TYPE = 'secretary';
export const isFrontDeskType = (t) => t === FRONT_DESK_TYPE || t === 'danielle';
// The built-in staff, as the owner named and dressed them in the Hiring hall (Staff tab; server/staff.js keeps the
// same defaults). Only names and looks: their instructions are built into the server.
export const STAFF_DEFAULTS = Object.freeze({
  foreman: Object.freeze({ name: 'Foreman', morph: 'gold', hat: 'crown' }),
  secretary: Object.freeze({ name: 'Secretary', morph: 'sky', hat: 'tiara' }),
  harborer: Object.freeze({ name: 'Harborer', morph: 'mint', hat: 'pirate' }),
});
// Every factory has its own Foreman (setForemen); one without follows the shared one from the staff settings.
// STAFF.foreman is the Foreman of the factory on screen (showForeman): what the panels and the order box speak of.
const sharedForeman = { ...STAFF_DEFAULTS.foreman };
let foremen = [], shownForeman = 0;
export const foremanOf = (b) => foremen[b] || sharedForeman;
export const STAFF = { get foreman() { return foremanOf(shownForeman); }, secretary: { ...STAFF_DEFAULTS.secretary }, harborer: { ...STAFF_DEFAULTS.harborer } };
const sameLook = (a, b) => a.name === b.name && a.morph === b.morph && a.hat === b.hat;
const cleanLook = (src, d) => ({
  name: typeof src.name === 'string' && src.name.trim() ? src.name.trim() : d.name,
  morph: MORPHS[src.morph] ? src.morph : d.morph,
  hat: typeof src.hat === 'string' && src.hat ? src.hat : d.hat,
});
// Another factory comes on screen. Returns whether its Foreman is anybody else.
export function showForeman(b) {
  const was = STAFF.foreman;
  if (b >= 0) shownForeman = b;
  return !sameLook(was, STAFF.foreman);
}
// The server's factories ([{ name, foreman }]; an older server sends no Foremen). Returns whether any Foreman changed.
export function setForemen(factories) {
  const next = (Array.isArray(factories) ? factories : []).map((f) => (f && f.foreman ? cleanLook(f.foreman, STAFF_DEFAULTS.foreman) : null));
  const was = foremen, n = Math.max(was.length, next.length);
  const changed = [...Array(n).keys()].some((b) => !sameLook(was[b] || sharedForeman, next[b] || sharedForeman));
  foremen = next;
  return changed;
}
// Her look in both views and her portraits: by default pastel sky and a silver tiara; always the rose dress (trim and
// sky sash, axo3d.js dressGeo) instead of the crew overalls. Live: setStaff() updates morph, hat and name.
export const FRONT_DESK_DEFAULT_LOOK = Object.freeze({ ...STAFF_DEFAULTS.secretary, vest: '#d98fa6', dress: Object.freeze({ trim: '#fff4ec', sash: '#9cc8ea' }) });
export const FRONT_DESK_LOOK = { ...FRONT_DESK_DEFAULT_LOOK };
// Apply staff settings from the server ({ foreman, secretary, harborer }, each { name, morph, hat }); missing or unknown
// values keep the defaults. Returns which of them changed ({ foreman, secretary, harborer } booleans).
export function setStaff(s) {
  const changed = { foreman: false, secretary: false, harborer: false };
  for (const role of Object.keys(changed)) {
    const src = (s && s[role]) || {}, d = STAFF_DEFAULTS[role];
    const next = cleanLook(src, d), cur = role === 'foreman' ? sharedForeman : STAFF[role];
    if (!sameLook(cur, next)) { Object.assign(cur, next); changed[role] = true; }
  }
  Object.assign(FRONT_DESK_LOOK, STAFF.secretary);
  return changed;
}
export const CALL_TIME = 2.6; // seconds the Foreman and the front desk are on the phone about a new order
// The task card: she hands every worker who walks in from the street their rewritten brief as they pass closest
// to her desk. Display only: she holds it out for CARD_LEAD seconds before that moment, the worker holds it for
// CARD_HOLD seconds after (sim.frontDesk.cards; renderers pose both from it).
export const CARD_LEAD = 0.8;
export const CARD_HOLD = 1.5;

// Short-stay standing spots that are not stations: the clock-in places at the Secretary's counter and the inbox drop-off.
// Spots are [x, y, faceX, faceY]. A full pool means waiting (outside the street door to clock in, at the desk for the inbox).
export const POOLS = {
  // clocking in is at the Secretary's counter: first the place south-west of her (96 px from her), so nobody hides
  // her face from the floor camera, then the one in front of her (88 px).
  // Neither may be nearer the north door: right beside it (244, 494) five walks in a heavy churn had to be forced
  pickup: { room: 'lobby', spots: [[246, 534, 246, 464], [312, 552, 312, 464]] },
  // the report is held up for the camera while waiting to hand it in (the arc flies back to the tray)
  inbox: { room: 'office', spots: [[951, 292, 951, 392], [847, 292, 847, 392], [785, 292, 785, 392], [723, 292, 723, 392]] },
};

// Where an idle worker takes a break. One worker per spot. (There is no spot at the water cooler: nobody fits
// between it, the wall and the desks without touching one of them. The Lobby keeps one, in front of the bench.)
// The Lobby spot is tried first and the Archive one second, which keeps the busier rush hour inside its 6 s tool
// bound; the Archive spot faces the open side like the rest of that room.
export const BREAK_SPOTS = [
  { key: 'lobby', x: 150, y: 550, room: 'lobby', face: [150, 700], say: 'Stretching my gills' },
  { key: 'archive', x: 240, y: 296, room: 'archive', face: [240, 396], say: 'Quick breather' },
];
export const BREAK_AFTER = 12; // seconds idle at the desk before a break
export const BREAK_LENGTH = 16; // seconds spent at the spot before heading back

// Solid furniture footprints in floor pixels, as each renderer draws them: [room, view, name, x0, y0, x1, y1].
// view '3d' is scene3d.js, '2d' is scene2d.js, 'both' is the same in both. The two views lay some rooms out
// differently, so standing spots and walking routes are checked against both. Thin poles and things mounted on
// walls are left out. There is no shared source yet: when furniture moves in a renderer, change its row here
// (npm test then says which standing spots or routes it now touches). Each room's rows mirror:
//   room         scene3d.js           scene2d.js (drawRoom)
//   archive      buildArchive()       case 'archive'
//   office       buildOffice()        case 'office'
//   antenna      buildRadio()         case 'antenna'
//   lobby        buildLobby()         case 'lobby'
//   pods         buildPods()          case 'pods'        (desks are generated below from DESKS and deskSpot())
//   switchboard  buildSwitchboard()   case 'switchboard'
//   planning     buildPlanning()      case 'planning'
//   workbench    buildAssembly()      case 'workbench'
//   engine       buildEngine()        case 'engine'
//   dock         buildDock()          case 'dock'
const PROP_ROWS = [
  ['archive', 'both', 'shelf', 75, 64, 200, 105], ['archive', 'both', 'shelf', 209, 64, 331, 105], ['archive', 'both', 'shelf', 340, 64, 465, 105],
  ['archive', '3d', 'armchair', 60, 264, 132, 322], ['archive', '3d', 'floor lamp', 132, 294, 152, 314], ['archive', '3d', 'low bookcase', 390, 275, 480, 305], ['archive', '3d', 'ladder', 443, 95, 473, 127],
  ['archive', '2d', 'book stack', 64, 278, 160, 308], ['archive', '2d', 'book stack', 380, 278, 476, 308],
  ['office', 'both', "foreman's desk", 775, 161, 1025, 224], ['office', 'both', "foreman's pouf", 870, 94, 930, 154],
  ['office', '3d', 'printer', 643, 107, 693, 149], ['office', '3d', 'chute', 1107, 107, 1157, 149], ['office', '3d', 'inbox tray', 990, 250, 1040, 274],
  ['office', '3d', 'plant', 655, 257, 681, 283], ['office', '3d', 'plant', 1129, 261, 1151, 283], ['office', '3d', 'coffee', 1136, 48, 1164, 73],
  ['office', '3d', 'credenza', 665, 44, 805, 68], ['office', '3d', 'credenza', 980, 44, 1120, 68],
  ['office', '2d', 'ticket machine', 642, 106, 694, 148], ['office', '2d', 'shipping machine', 1106, 106, 1158, 148],
  ['office', '2d', 'inbox', 983, 236, 1047, 272], ['office', '2d', 'intake', 885, 47, 915, 77],
  ['office', '2d', 'plant', 632, 274, 672, 314], ['office', '2d', 'plant', 1131, 277, 1169, 315], ['office', '2d', 'cabinet', 1128, 44, 1162, 72],
  ['antenna', '3d', 'dish pad', 1498, 123, 1562, 187], ['antenna', '3d', 'mast', 1704, 74, 1716, 86],
  ['antenna', '3d', 'console', 1325, 285, 1387, 317], ['antenna', '3d', 'console', 1673, 285, 1735, 317],
  ['antenna', '3d', 'console', 1354, 77, 1416, 109], ['antenna', '3d', 'console', 1644, 77, 1706, 109],
  ['antenna', '2d', 'dish pad', 1470, 80, 1590, 200], ['antenna', '2d', 'mast', 1671, 71, 1685, 85],
  ['antenna', '2d', 'console', 1324, 112, 1356, 196], ['antenna', '2d', 'console', 1324, 216, 1356, 300],
  ['antenna', '2d', 'console', 1704, 112, 1736, 196], ['antenna', '2d', 'console', 1704, 216, 1736, 300],
  ['lobby', '3d', 'dispenser', 103, 480, 147, 500], ['lobby', '3d', 'time clock', 153, 438, 179, 452], ['lobby', '3d', 'bench', 100, 583, 210, 603],
  ['lobby', '3d', 'plant', 318, 582, 342, 606], ['lobby', '3d', 'coat rack', 60, 436, 84, 460], ['lobby', '2d', 'coat rack', 57, 433, 87, 463], ['lobby', '3d', 'umbrella stand', 88, 440, 104, 456],
  ['lobby', '2d', 'dispenser', 101, 470, 149, 496], ['lobby', '2d', 'time clock', 153, 445, 179, 471], ['lobby', '2d', 'bench', 98, 580, 212, 600],
  ['lobby', '2d', 'plant', 316, 580, 344, 608], ['lobby', '2d', 'plant', 59, 575, 89, 605],
  ['lobby', 'both', 'front desk', 289, 491, 335, 512],
  ['pods', 'both', 'water cooler', 1012, 476, 1032, 496],
  ['switchboard', '3d', 'patch panel', 1124, 444, 1190, 485], ['switchboard', '3d', 'patch panel', 1330, 444, 1396, 485],
  ['switchboard', '3d', 'stool', 1130, 484, 1150, 504], ['switchboard', '3d', 'stool', 1370, 484, 1390, 504],
  ['switchboard', '2d', 'patch panel', 1126, 442, 1218, 482], ['switchboard', '2d', 'patch panel', 1302, 442, 1394, 482],
  ['planning', '3d', 'lab bench', 195, 850, 345, 1000], ['planning', '3d', 'whiteboard', 402, 867, 474, 909],
  ['planning', '2d', 'pin board', 70, 734, 232, 794], ['planning', '2d', 'pin board', 308, 734, 470, 794], ['planning', '2d', 'lab bench', 203, 897, 337, 995],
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
  ['dock', '2d', 'chute', 1590, 450, 1634, 490], ['dock', '2d', 'roller conveyor', 1616, 526, 1748, 552],
  ['dock', '2d', 'crates', 1490, 440, 1516, 534], ['dock', '2d', 'crates', 1498, 564, 1532, 598], ['dock', '2d', 'crates', 1568, 579, 1592, 603],
  // Visual round 8 (decor.js): corner and wall-hugging set dressing, drawn inside these footprints.
  ['archive', '3d', 'file boxes', 162, 292, 204, 319], ['archive', '3d', 'file boxes', 340, 294, 382, 319], ['archive', '3d', 'potted plant', 458, 134, 480, 160],
  ['antenna', '3d', 'potted plant', 1320, 60, 1348, 92],
  ['lobby', '3d', 'potted plant', 60, 574, 88, 602],
  ['switchboard', '3d', 'ladder', 1119, 520, 1137, 592], ['switchboard', '3d', 'cable reel', 1372, 570, 1400, 600],
  ['dock', '3d', 'shelving', 1489, 440, 1519, 540], ['dock', '3d', 'pallet', 1652, 442, 1730, 500],
  ['planning', '3d', 'potted plant', 60, 736, 86, 772], ['planning', '3d', 'flip chart', 436, 742, 478, 786],
  ['workbench', '3d', 'tool cart', 629, 836, 671, 882], ['workbench', '3d', 'parts rack', 1140, 838, 1171, 934],
  ['workbench', '3d', 'parcels', 629, 944, 690, 1001], ['workbench', '3d', 'crates', 1110, 944, 1171, 1001],
  ['engine', '3d', 'water heater', 1696, 946, 1741, 1001], ['engine', '3d', 'tool chest', 1319, 956, 1372, 1001],
];
// Standing desks, as each view draws them. scene3d (buildPods) places each desk DESK_CLEAR px beyond where its
// worker stands (deskSpot), clamped inside the room; scene2d draws from DESKS. DESK_CLEAR mirrors CLEAR in scene3d.js.
const DESK_CLEAR = FOOT.front + 1, DESK_DEPTH = 24;
DESKS.forEach((d, i) => {
  const sp = deskSpot(i), dir = Math.sign(sp.face[1] - sp.y) || -1, r = ROOMS.pods;
  const top = Math.max(r.y + 8 + DESK_DEPTH / 2, Math.min(r.y + r.h - 8 - DESK_DEPTH / 2, sp.y + dir * (DESK_CLEAR + DESK_DEPTH / 2)));
  const top2 = top - DESK_DEPTH / 2; // the blueprint desk: 26 px deep from the 3D desk's north edge, inside the room
  PROP_ROWS.push(['pods', '3d', 'desk', d.x - 37, top - DESK_DEPTH / 2, d.x + 37, top + DESK_DEPTH / 2], ['pods', '2d', 'desk', d.x - 36, top2, d.x + 36, Math.min(top2 + 26, r.y + r.h)]);
});
export const PROPS = PROP_ROWS.map(([room, view, name, x0, y0, x1, y1]) => ({ room, view, name, x0, y0, x1, y1 }));
// The four corners of the floor a character standing at s = { x, y, face: [x, y] } takes up (see FOOT).
export function footprint(s) {
  const f = s.face || [s.x, s.y - 1];
  let dx = f[0] - s.x, dy = f[1] - s.y;
  const d = Math.hypot(dx, dy) || 1;
  dx /= d; dy /= d;
  const c = (a, b) => ({ x: s.x + dx * a - dy * b, y: s.y + dy * a + dx * b });
  return [c(FOOT.front, -FOOT.half), c(FOOT.front, FOOT.half), c(-FOOT.back, FOOT.half), c(-FOOT.back, -FOOT.half)];
}
// Every place a character can be told to stand: [{ x, y, room, kind, face }]. Desk spots cover the desks and
// the places along the north wall.
export function standSpots() {
  const out = [{ x: FOREMAN_SEAT.x, y: FOREMAN_SEAT.y, room: 'office', kind: 'foreman', face: [FOREMAN_SEAT.x, 200] }];
  out.push({ x: FRONT_DESK.x, y: FRONT_DESK.y, room: 'lobby', kind: 'frontdesk', face: FRONT_DESK.face });
  for (const [room, list] of Object.entries(SLOTS)) for (const s of list) out.push({ x: s[0], y: s[1], room, kind: 'slot', face: faceOf(room, s) });
  for (const [room, list] of Object.entries(OVERFLOW)) for (const s of list) out.push({ x: s[0], y: s[1], room, kind: 'overflow', face: faceOf(room, s) });
  for (const [name, P] of Object.entries(POOLS)) for (const s of P.spots) out.push({ x: s[0], y: s[1], room: P.room, kind: name, face: [s[2], s[3]] });
  for (const b of BREAK_SPOTS) out.push({ x: b.x, y: b.y, room: b.room, kind: 'break', face: b.face });
  for (let i = 0; i < DESK_PLACES; i++) { const d = deskSpot(i); out.push({ x: d.x, y: d.y, room: 'pods', kind: 'desk', face: d.face, desk: i }); }
  return out;
}

// The props a point (grown by `margin` px) touches. view: '3d', '2d' or leave out for either.
export function propsAt(x, y, margin = 0, view) {
  return PROPS.filter((p) => (!view || p.view === view || p.view === 'both') && x > p.x0 - margin && x < p.x1 + margin && y > p.y0 - margin && y < p.y1 + margin);
}

// Catch-up: whatever real time a frame's clamped dt did not cover is simulated in CATCHUP_STEP slices, up to
// CATCHUP_MAX seconds of floor time. Shortfalls longer than CATCHUP_GAP (a throttled or hidden tab) run quietly.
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
  black: { body: '#2a2b33', belly: '#3c3e4a', gill: '#14151b', ui: '#9a9eb0' }, // picked by hand only: never dealt out (MORPH_ORDER)
};
const MORPH_ORDER = ['pink', 'blue', 'mint', 'gold', 'lavender', 'peach', 'sky', 'coral', 'wild', 'snow', 'copper', 'melanoid'];
export function morphOf(c) {
  if (MORPHS[c]) return MORPHS[c];
  if (/^#[0-9a-f]{6}$/i.test(c || '')) return { body: c, belly: mix(c, '#ffffff', 0.5), gill: mix(c, '#000000', 0.35), ui: c };
  return MORPHS.pink;
}

export const HAT_OF_TYPE = { 'general-purpose': 'hardhat', Explore: 'explorer', Plan: 'beret', 'web-fetch': 'antenna', claude: 'hardhat' };
export const MARKS_MAX = 13; // with the three plans always up, the sixteen places on the two boards
export const MARK_COLOR = { pass: '#7fdc9c', fail: '#ff8f86' };
// The dock's conveyor: where a parcel of `parcels` is, in floor px, with its height in metres and its size (0 to 1).
// The Foreman's comes out of the chute at the end of the ship pipe and hops onto the rollers (DROP s); a worker lays theirs
// down. It waits at the west end, rides the rollers through the door (x 1750) and comes down in the truck, behind the others.
const RIDE = 3.4, DROP = 0.5;
const CHUTE = { x: 1614, y: 484, h: 0.36 };
export const BELT = { x: 1640, y: 540, end: 1772, top: 0.42, truckX: 1788, truckY: 533, bed: 0.32 };
export function parcelAt(p) {
  if (p.state === 'wait' && p.boss && p.t < DROP) {
    const v = p.t / DROP;
    return { x: lerp(CHUTE.x, BELT.x, v), y: lerp(CHUTE.y, BELT.y, v), h: lerp(CHUTE.h, BELT.top, v) + Math.sin(Math.PI * v) * 0.2, size: lerp(0.6, 1, v) };
  }
  if (p.state !== 'ride') return { x: BELT.x, y: BELT.y, h: BELT.top, size: p.state === 'back' ? Math.max(0, 1 - p.t / 0.4) : Math.min(1, p.t / 0.25) };
  const u = Math.min(1, p.t / 2.5), v = ease(Math.max(0, Math.min(1, (p.t - 2.5) / (RIDE - 2.5)))), x = BELT.x + (BELT.end - BELT.x) * u;
  return { x: x + (BELT.truckX + p.slot * 40 - BELT.end) * v, y: BELT.y + (BELT.truckY - BELT.y) * v, h: BELT.top + (BELT.bed - BELT.top) * v + Math.sin(Math.PI * v) * 0.12, size: 1 };
}
// The shipment the door's lamp and label are about: the newest one that is on its way or has just gone.
export function shipping(parcels) { let last = null; for (const p of parcels) if (p.state === 'ride') last = p; return last; }
// The ones to draw, three at most: those under way, and of those that wait the first. (In the pipe it is a capsule.)
export function parcelsSeen(parcels) {
  const first = parcels.find((p) => p.state !== 'ride' && p.state !== 'pipe');
  return parcels.filter((p) => p === first || (p.state === 'ride' && !p.in)).slice(0, 3);
}

export const CARRY = { archive: 'book', workbench: 'wrench', engine: 'laptop', antenna: 'radio', planning: 'clipboard', switchboard: 'plug', dock: 'package' };

const NAMES = ['Pip', 'Juno', 'Moss', 'Rook', 'Echo', 'Fern', 'Bolt', 'Nova', 'Kit', 'Sage', 'Wren', 'Taz', 'Ivy', 'Ozzy', 'Lux', 'Mika', 'Dot', 'Remy', 'Clay', 'Blu', 'Zed', 'Poppy', 'Hugo', 'Tilly', 'Gus', 'Nell', 'Otto', 'Bean', 'Coco', 'Finn', 'Lulu', 'Milo'];
export function crewIdentity(index) {
  const morph = MORPH_ORDER[index % MORPH_ORDER.length];
  return { name: NAMES[index % NAMES.length] + (index >= NAMES.length ? ' ' + (Math.floor(index / NAMES.length) + 1) : ''), morph, color: MORPHS[morph].ui };
}

// ---------- what goes out through the Shipping Dock ----------
// The dock is where work leaves the building: a push, a pull request, a release, a deploy, a message to somebody, a
// finished file handed over. The server names a station by tool (server/normalize.js); this looks at the command or the
// connector's action as well, on the page, so shifts recorded earlier replay with it too. shipsOut() is the whole rule.
const SHIP_TOOLS = new Set(['SendUserFile', 'SendMessage', 'PushNotification', 'Artifact']);
const SHIP_CMD = [
  /^git(\s+-\S+(\s+(?!push\b)\S+)?)*\s+push\b/,
  /^gh\s+(pr\s+(create|merge|comment|review)|issue\s+(create|comment)|release\s+(create|upload)|workflow\s+run)\b/,
  /^(npm|pnpm|yarn|bun|cargo|poetry)\s+publish\b/,
  /^(npm|pnpm|yarn|bun)\s+(run\s+)?(deploy|release|publish)\b/,
  /^(firebase|netlify|wrangler(\s+pages)?|fly|flyctl|serverless|sls|cdk|railway|vercel)\s+(deploy|publish|up)\b/,
  /^vercel\b.*--prod\b/, /^gcloud\b.*\sdeploy\b/,
  /^(docker(\s+(compose|image))?|gem)\s+push\b/, /^twine\s+upload\b/,
  /^aws\s+s3\s+(cp|sync|mv)\b/, /^(kubectl|terraform)\s+apply\b/, /^scp\s/, /^rsync\b.*\s\S+:\S*/,
];
// The commands of a shell line, each on its own. Quoted text never counts (grep "git push" reads, it does not push), nor
// does the body of a here-document, a comment, or what only leads up to a command (FOO=1, sudo, npx, cd).
function commandsOf(input) {
  return String((input && input.command) || '').replace(/\\\r?\n/g, ' ')
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?(?:\n[ \t]*\2(?=\s|$)|$)/g, '<<HERE$3')
    .replace(/@(['"])\r?\n[\s\S]*?\n\1@/g, '""')
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""')
    .split(/&&|\|\||[;|\n]|(?<![<>&\d])&(?![>&])/)
    .map((c) => c.trim().replace(/^[({]\s*/, '').replace(/^(?:(?:do|then|else|if|while|until|!)\s+)*/, '')
      .replace(/^\$?\w+\s*=\s*\$?\(\s*/, '').replace(/^(?:\w+=\S*\s+|(?:sudo|npx|bunx|time|command|nohup)\s+(?:-y\s+)?|timeout\s+\S+\s+)*/, ''))
    .filter((c) => c && !c.startsWith('#'));
}
const actOf = (name) => String(name || '').split('__').slice(2).join('__').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().replace(/-/g, '_'); // a connector's action
export function shipsOut(name, input) {
  name = String(name || '');
  if (SHIP_TOOLS.has(name)) return true;
  if (name === 'Bash' || name === 'PowerShell') {
    return commandsOf(input).some((c) => !/\s--dry-run\b/.test(c) && SHIP_CMD.some((re) => re.test(c)));
  }
  if (!name.startsWith('mcp__')) return false;
  const act = actOf(name);
  if (/^(\w+_)?(get|list|search|read|find|fetch|query|check|validate)(_|$)/.test(act)) return false;
  return /(^|_)(send|publish|deploy|forward|reply|share|upload|submit)(_|$)/.test(act) || /^post(_|$)/.test(act)
    || /(create|merge)_(pull_request|release)/.test(act) || /(add|create)_(\w+_)?comment/.test(act) || /^push_files/.test(act);
}
// What left, in the plain words of the label at the dock door. The last command of a line that ships says it. A command and a
// connector's action are looked up apart: in a command the action's words may be a branch or a file (git push origin fix_comment_box).
const SHIP_WORDS = [
  [/^gh\s+pr\s+merge\b/, 'Pull request merged'], [/^gh\s+pr\s+create\b/, 'Pull request sent'], [/^gh\s+pr\s+review\b/, 'Review sent'],
  [/^gh\s+(pr|issue)\s+comment\b/, 'Comment sent'], [/^gh\s+issue\s+create\b/, 'Issue opened'], [/^gh\s+workflow\b/, 'Workflow started'],
  [/^gh\s+release\b|^\w+\s+(run\s+)?release\b/, 'Release published'], [/^git\b.*\spush\b/, 'Pushed'],
  [/^(docker|gem)\b.*\spush\b|^twine\b|^(npm|pnpm|yarn|bun|cargo|poetry)\s+publish\b/, 'Package published'],
  [/^(aws|scp|rsync)\b/, 'Files uploaded'], [/\b(deploy|up|apply)\b|\s--prod\b/, 'Deployed'], [/publish/, 'Published'],
];
const ACT_WORDS = [
  [/merge_pull_request/, 'Pull request merged'], [/create_pull_request/, 'Pull request sent'], [/(^|_)comment(_|$)/, 'Comment sent'],
  [/create_release/, 'Release published'], [/^push_files/, 'Pushed'], [/(^|_)upload(_|$)/, 'Files uploaded'], [/(^|_)deploy(_|$)/, 'Deployed'],
  [/publish/, 'Published'], [/(^|_)(send|reply|forward|post)(_|$)/, 'Message sent'],
];
// SendMessage has none: it goes to the crew, a helper or the Foreman, never out of the factory, so there is no parcel.
const SHIP_NAMES = { SendUserFile: 'File handed over', SendMessage: '', PushNotification: 'Notification sent', Artifact: 'Page published' };
export function shipWords(name, input) {
  if (name in SHIP_NAMES) return SHIP_NAMES[name];
  const shell = name === 'Bash' || name === 'PowerShell';
  const what = shell ? commandsOf(input).filter((c) => SHIP_CMD.some((re) => re.test(c))).pop() || '' : actOf(name);
  const hit = (shell ? SHIP_WORDS : ACT_WORDS).find(([re]) => re.test(what));
  return hit ? hit[1] : 'Sent';
}
// ---------- which room a shell command belongs in ----------
// Half of all tool calls are shell commands, and most of them are not machine work: they look at files, write files, fetch
// a page or run a check. Each goes to the room that does that job; the Engine Room keeps builds, servers, installs, git and
// programs being run. A script typed straight into the shell is somebody trying something out (the Lab), unless it writes a
// file: that is an edit, whatever the tool is called (Assembly). The strongest thing a line does decides (a check that also prints a log is a check).
const RUNNER = /^(python[\d.]*|py|node|deno|bun|ruby|perl|php|Rscript|tsx|ts-node)\b/;
const INLINE = /^(python[\d.]*|py|node|deno|bun|ruby|perl|php|Rscript)\b.*?(\s-(?!-)\w*[ecp]\b|<<HERE|\s-\s*$)/;
const SAVES = /open\([^)\n]*,\s*(?:mode=)?['"][wax]b?\+?['"]|write_(?:text|bytes)\(|(?:write|append)File(?:Sync)?\(|\.save\(|json\.dump\(/;
const TEST_CMD = [
  /^(npm|pnpm|yarn|bun)\s+(run\s+)?(t|test|lint|check|typecheck|e2e|coverage)(:\S+)?(\s|$)/,
  /^(vitest|jest|mocha|ava|pytest|tox|eslint|prettier|stylelint|ruff|mypy|flake8|pylint|playwright|cypress|phpunit|rspec|shellcheck|lighthouse)\b/,
  /^tsc\b.*--noEmit\b/, /^(cargo|go|dotnet|deno|swift|mvn|gradle|\.\/gradlew|make)\s+(test|vet|clippy|check|bench|verify)\b/,
];
const WEB_CMD = /^(curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|yt-dlp)\b/i;
const LOCAL_URL = /(localhost|127\.0\.0\.1|\[::1\])/;
const WRITE_CMD = [
  /^(sed|perl)\s+(-\S+\s+)*-\w*i/, /^(tee|cp|mv|mkdir|rm|rmdir|touch|ln|install|patch|unzip|tar|zip|chmod)\b/, /^git\s+(-C\s+\S+\s+)?(apply|mv|rm)\b/,
  /^(Set-Content|Add-Content|Out-File|New-Item|Copy-Item|Move-Item|Remove-Item|Rename-Item)\b/i,
  /^(cat|echo|printf)\b.*(?<![\d&])>{1,2}\s*(?!&|\/dev\/null)\S/,
];
const LOOK_CMD = [
  /^(ls|dir|cat|head|tail|less|grep|egrep|rg|ag|find|fd|wc|stat|du|df|tree|diff|cmp|jq|yq|awk|sed|cut|sort|uniq|tr|column|nl|xxd|od|strings|file|basename|dirname|realpath|readlink|pwd|which|identify|md5sum|sha\d*sum|xargs)\b/,
  /^git\s+(-C\s+\S+\s+|--no-pager\s+)*(status|log|diff|show|blame|ls-files|ls-tree|grep|rev-parse|rev-list)\b/,
  /^(Get-Content|Get-ChildItem|Select-String|Get-Item|Test-Path|Resolve-Path|Measure-Object|Select-Object|Where-Object|ForEach-Object|Sort-Object|Format-\w+)\b/i,
];
const ASIDE = /^(cd|pushd|popd|echo|printf|export|set|sleep|true|false|exit|wait|date|for|done|fi|esac|break|continue|\w+=\S*$|Set-Location|Write-(Output|Host))\b|^[)}]|^\w+=/i;
export function shellRoom(input) {
  const cmds = commandsOf(input), any = (list) => cmds.some((c) => list.some((re) => re.test(c)));
  if (any(TEST_CMD) || cmds.some((c) => RUNNER.test(c) && /\s(--test\b|--check\b|-m\s+(pytest|unittest|py_compile)\b)/.test(c))) return 'planning';
  if (cmds.some((c) => WEB_CMD.test(c)) && !LOCAL_URL.test(String(input.command))) return 'antenna';
  const raw = String((input && input.command) || '');
  if (cmds.some((c) => INLINE.test(c))) return SAVES.test(raw) ? 'workbench' : 'planning';
  const main = cmds.filter((c) => !ASIDE.test(c) || WRITE_CMD.some((re) => re.test(c)));
  if (main.length && main.every((c) => [...WRITE_CMD, ...LOOK_CMD].some((re) => re.test(c)))) return any(WRITE_CMD) ? 'workbench' : 'archive';
  return 'engine';
}
// The station a tool call is worked at. ev: { name, input, station } (station: the server's, by tool name).
export function stationOf(ev) {
  if (shipsOut(ev.name, ev.input)) return 'dock';
  if ((ev.name === 'Bash' || ev.name === 'PowerShell') && ev.station === 'engine' && ev.input && ev.input.command) return shellRoom(ev.input);
  return ev.station in SLOTS ? ev.station : 'switchboard';
}

// ---------- one truth for every number about people ----------
// The count rule (every counter on the page and in both views; test/counts.test.js holds them to it):
//   on the floor   a hired worker who has walked in by the street door and has not left yet (onTheFloor). The header, the
//                  building chips, the block labels and the site plan show this number.
//   arriving       hired, but still outside: their ticket is in the pipe or they wait their turn at the door
//   working        on the floor with their job still open. "Directing N workers" is this number.
//   done, failed, stopped    their report is in, by how it ended
//   leaving        how many of those are still on the floor (handing the report over, walking out)
// So on the floor = working + leaving, and hired = arriving + working + done + failed + stopped. Every person on the floor is either standing in a
// room (the number on that room's plate) or on the move between two places: on the floor = all rooms + on the move.
// The Foreman and the Secretary are staff: they have seats of their own and are never in any of these numbers.
export const onTheFloor = (w) => !!w && !w.gone && w.state !== 'hidden' && w.state !== 'gone';
// standing somewhere (the same people scene3d.js counts for a room label): not walking, not on their way out
export const standing = (w) => onTheFloor(w) && !(w.path && w.path.length) && !(w.cur && w.cur.kind === 'exit');
export function roomAt(x, y) {
  for (const key in ROOMS) { const r = ROOMS[key]; if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return key; }
  return null;
}
// Where everybody on one floor is: { onFloor, rooms: { key: n }, moving }. moving: out in the corridors.
export function census(workers) {
  const out = { onFloor: 0, rooms: {}, moving: 0 };
  for (const w of workers) {
    if (!onTheFloor(w)) continue;
    out.onFloor++;
    const k = roomAt(w.x, w.y); // walking through it or standing in it: whoever you can see inside (round 7 judges)
    if (k) out.rooms[k] = (out.rooms[k] || 0) + 1; else out.moving++;
  }
  return out;
}
// One worker's word (the same one their own card shows). status: what the shift says (working, completed, failed...); body: their figure on the floor, or
// nothing when the shift has no building (then the status is all there is to go by).
export function crewPhase(status, body) {
  if (status === 'working') return body && !onTheFloor(body) ? 'arriving' : 'working';
  return status === 'failed' || status === 'error' ? 'failed' : ['killed', 'interrupted', 'stopped', 'paused'].includes(status) ? 'stopped' : 'done';
}
// The whole crew in those words. crew: [{ status, body }], staff left out.
export function tallyCrew(crew) {
  const t = { hired: 0, onFloor: 0, arriving: 0, working: 0, leaving: 0, done: 0, failed: 0, stopped: 0 };
  for (const c of crew) {
    t.hired++;
    t[crewPhase(c.status, c.body)]++;
    if (!onTheFloor(c.body)) continue;
    t.onFloor++;
    if (c.status !== 'working') t.leaving++;
  }
  return t;
}
// What a worker who has not used a tool yet is doing, read off their figure, so the Crew panel never says "Clocking in"
// about somebody who sits at a desk.
export function firstSteps(body) {
  if (!body) return 'Clocking in';
  if (!onTheFloor(body)) return 'On the way in';
  const room = roomAt(body.x, body.y);
  if (body.path && body.path.length) return body.walk && body.walk.target && body.walk.target.room !== 'lobby' && room !== 'lobby' ? 'Walking to a desk' : 'Clocking in';
  if (room === 'pods') return 'Reading the brief';
  return room === 'lobby' && !(body.cur && body.cur.kind === 'break') && !body.breakSpot && body.state !== 'break' ? 'Clocking in' : 'Taking a breather';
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
// A worker's own place in Crew Desks: desks first, then the places along the north wall. null past the last one.
// Everyone comes in by the room's one door and walks the middle of the room, CLEAR away from both rows.
export function deskSpot(i) {
  const base = { room: 'pods', door: doorOf('pods'), aisle: ROOMS.pods.aisle, desk: i };
  if (i < DESKS.length) {
    const d = DESKS[i];
    return { ...base, x: d.x, y: d.y - 32, face: [d.x, d.y + 100] };
  }
  const s = DESK_SPARE[i - DESKS.length];
  return s ? { ...base, x: s[0], y: s[1], face: [s[0], s[1] + 100] } : null;
}

// ---------- walking between rooms: keep right ----------
// Each aisle and corridor has two lanes KEEP px either side of its centre line, one per direction, so walkers
// going opposite ways pass side by side instead of through each other.
export const KEEP = 22;
const laneY = (aisle, dir) => aisleY(aisle) + (dir >= 0 ? KEEP : -KEEP); // eastbound walks the south lane
// The points to walk from door a to door b (a itself is left out; the last point is b).
export function aisleRoute(a, aAisle, b, bAisle) {
  const pts = [];
  if (aAisle === bAisle) {
    if (Math.abs(b.x - a.x) >= 1) { const y = laneY(aAisle, b.x - a.x); pts.push({ x: a.x, y }, { x: b.x, y }); }
  } else {
    const mid = (a.x + b.x) / 2;
    const cx = CORRIDORS.reduce((p, q) => (Math.abs(q - mid) < Math.abs(p - mid) ? q : p)) + (aAisle === 'U' ? -KEEP : KEEP); // southbound walks the west lane
    const y1 = laneY(aAisle, cx - a.x), y2 = laneY(bAisle, b.x - cx);
    pts.push({ x: a.x, y: y1 }, { x: cx, y: y1 }, { x: cx, y: y2 }, { x: b.x, y: y2 });
  }
  pts.push({ x: b.x, y: b.y });
  return pts;
}

// ---------- walking inside a room: around the furniture and around whoever is standing there ----------
// Each room is a small grid. Floor costs 1 per pixel; a cell inside a prop costs a lot more, and a cell within
// ROUTE_PAD of one a little more. Cells within BLOCK_R of a standing character cost the most of all. A* then
// finds the cheapest way: around furniture and people where there is a way, and straight through only where a
// renderer has furniture across a doorway (propCrossings() in the tests lists exactly where that happens).
const ROUTE_CELL = 4;
const ROUTE_PAD = 11;
const PROP_COST = 60;
const PAD_COST = 5;
const WALL_PAD = 10;
const BLOCK_R = CLEAR + 4;
const BLOCK_COST = 400;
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
  // street openings.
  const door = doorOf(room);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = r.x + (i + 0.5) * ROUTE_CELL, y = r.y + (j + 0.5) * ROUTE_CELL;
    const edge = Math.min(x - r.x, r.x + r.w - x, y - r.y, r.y + r.h - y);
    const inDoor = Math.abs(x - door.x) < 30 && Math.abs(y - door.y) < WALL_PAD + 2;
    const inGate = (room === 'lobby' && x < r.x + WALL_PAD && y > 494 && y < 556) || (room === 'dock' && x > r.x + r.w - WALL_PAD && y > 470 && y < 596);
    if (edge < WALL_PAD && !inDoor && !inGate) cost[j * nx + i] += PROP_COST * 2;
  }
  // Scratch buffers reused by every search in this room (A* runs often; fresh arrays each time cost more than the
  // search). `gen` stamps which entries of dist/done belong to the current search, so nothing needs clearing.
  const n = nx * ny;
  g = {
    r, nx, ny, cost, work: new Float32Array(n), dist: new Float32Array(n), prev: new Int32Array(n),
    seen: new Uint32Array(n), done: new Uint32Array(n), gen: 0, hk: new Float64Array(1024), hc: new Int32Array(1024),
  };
  grids.set(room, g);
  return g;
}
const cellOf = (g, x, y) => {
  const i = Math.max(0, Math.min(g.nx - 1, Math.floor((x - g.r.x) / ROUTE_CELL)));
  const j = Math.max(0, Math.min(g.ny - 1, Math.floor((y - g.r.y) / ROUTE_CELL)));
  return j * g.nx + i;
};
function lineCost(g, cost, a, b) {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(d / 2));
  let sum = 0;
  for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; sum += cost[cellOf(g, lerp(a.x, b.x, t), lerp(a.y, b.y, t))]; }
  return (sum / n) * d;
}
const legCache = new Map();
// Points to walk from a to b inside one room (a itself is left out; the last point is exactly b).
// blockers: [{ x, y }] of characters standing in the room (or about to), to be given BLOCK_R of room.
export function roomLeg(room, a, b, blockers = []) {
  if (!ROOMS[room]) return [{ x: b.x, y: b.y }];
  const g = roomGrid(room);
  const near = blockers.filter((p) => p.x > g.r.x - BLOCK_R && p.x < g.r.x + g.r.w + BLOCK_R && p.y > g.r.y - BLOCK_R && p.y < g.r.y + g.r.h + BLOCK_R)
    .map((p) => [Math.round(p.x), Math.round(p.y)]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const key = `${room}|${Math.round(a.x)}|${Math.round(a.y)}|${Math.round(b.x)}|${Math.round(b.y)}|${near.join(';')}`;
  let pts = legCache.get(key);
  if (!pts) {
    let cost = g.cost;
    if (near.length) {
      cost = g.work;
      cost.set(g.cost);
      for (const [bx, by] of near) {
        const i0 = Math.max(0, Math.floor((bx - BLOCK_R - g.r.x) / ROUTE_CELL)), i1 = Math.min(g.nx - 1, Math.ceil((bx + BLOCK_R - g.r.x) / ROUTE_CELL));
        const j0 = Math.max(0, Math.floor((by - BLOCK_R - g.r.y) / ROUTE_CELL)), j1 = Math.min(g.ny - 1, Math.ceil((by + BLOCK_R - g.r.y) / ROUTE_CELL));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = g.r.x + (i + 0.5) * ROUTE_CELL - bx, y = g.r.y + (j + 0.5) * ROUTE_CELL - by;
          if (x * x + y * y < BLOCK_R * BLOCK_R) cost[j * g.nx + i] += BLOCK_COST;
        }
      }
    }
    pts = findLeg(g, cost, near, a, b);
    if (legCache.size > 3000) legCache.clear();
    legCache.set(key, pts);
  }
  return pts.map((p) => ({ x: p.x, y: p.y }));
}
function findLeg(g, cost, near, a, b) {
  const { nx, ny } = g;
  const start = cellOf(g, a.x, a.y), goal = cellOf(g, b.x, b.y);
  const centre = (c) => ({ x: g.r.x + ((c % nx) + 0.5) * ROUTE_CELL, y: g.r.y + (Math.floor(c / nx) + 0.5) * ROUTE_CELL });
  let cells = [start];
  if (start !== goal) {
    // A* over the 8 neighbours with a binary heap kept in two parallel typed arrays (key, cell), on the room's
    // reusable buffers: a cell's dist counts only when seen[cell] === gen (else it is Infinity), done likewise.
    const { dist, prev, seen, done } = g;
    const gen = ++g.gen;
    let hk = g.hk, hc = g.hc, size = 0;
    const gx = goal % nx, gy = Math.floor(goal / nx);
    const h = (c) => Math.hypot((c % nx) - gx, Math.floor(c / nx) - gy) * ROUTE_CELL;
    const push = (key, cell) => {
      if (size === hk.length) {
        const k2 = new Float64Array(size * 2), c2 = new Int32Array(size * 2);
        k2.set(hk); c2.set(hc); g.hk = hk = k2; g.hc = hc = c2;
      }
      let i = size++;
      while (i > 0) { const up = (i - 1) >> 1; if (hk[up] <= key) break; hk[i] = hk[up]; hc[i] = hc[up]; i = up; }
      hk[i] = key; hc[i] = cell;
    };
    const pop = () => {
      const top = hc[0];
      size--;
      if (size > 0) {
        const key = hk[size], cell = hc[size];
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = -1, mk = key;
          if (l < size && hk[l] < mk) { m = l; mk = hk[l]; }
          if (r < size && hk[r] < mk) m = r;
          if (m < 0) break;
          hk[i] = hk[m]; hc[i] = hc[m]; i = m;
        }
        hk[i] = key; hc[i] = cell;
      }
      return top;
    };
    seen[start] = gen; dist[start] = 0; prev[start] = -1;
    push(h(start), start);
    while (size) {
      const c = pop();
      if (done[c] === gen) continue;
      done[c] = gen;
      if (c === goal) break;
      const ci = c % nx, cj = (c - ci) / nx, dc = dist[c], cc = cost[c];
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
        const n = j * nx + i;
        if (done[n] === gen) continue;
        const nd = dc + (di && dj ? 1.4142 : 1) * ROUTE_CELL * (cc + cost[n]) / 2;
        if (seen[n] !== gen || nd < dist[n]) { seen[n] = gen; dist[n] = nd; prev[n] = c; push(nd + h(n), n); }
      }
    }
    cells = [];
    for (let c = goal; c !== -1; c = prev[c]) cells.push(c);
    cells.reverse();
  }
  // Exact ends, cell centres in between, then pull the string tight wherever a straight line costs no more.
  const raw = [{ x: a.x, y: a.y }, ...cells.slice(1, -1).map(centre), { x: b.x, y: b.y }];
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + lineCost(g, cost, raw[i - 1], raw[i]));
  // A shortcut may not pass anyone closer than the grid path it replaces did (inside BLOCK_R of them).
  const segDist = (p, a0, b0) => {
    const vx = b0.x - a0.x, vy = b0.y - a0.y;
    const t = Math.max(0, Math.min(1, ((p[0] - a0.x) * vx + (p[1] - a0.y) * vy) / (vx * vx + vy * vy || 1)));
    return Math.hypot(p[0] - a0.x - vx * t, p[1] - a0.y - vy * t);
  };
  const closer = (i0, j0) => {
    for (const p of near) {
      const d = segDist(p, raw[i0], raw[j0]);
      if (d >= BLOCK_R - 0.5) continue;
      let was = Infinity;
      for (let k = i0; k <= j0; k++) was = Math.min(was, Math.hypot(raw[k].x - p[0], raw[k].y - p[1]));
      if (d < was - 0.01) return true;
    }
    return false;
  };
  const out = [];
  let i = 0;
  while (i < raw.length - 1) {
    let j = raw.length - 1;
    while (j > i + 1 && (lineCost(g, cost, raw[i], raw[j]) > (cum[j] - cum[i]) * 1.04 + 0.5 || closer(i, j))) j--;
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
// Nobody walks through anybody. A walk is planned in full before it starts: the route (keep-right lanes between
// rooms, roomLeg() inside them) and the moment of setting off. The planner plays the walk forward against what
// everyone else is already committed to (standing, waiting to set off, walking, leaving) and picks the earliest
// start that keeps every pair of centres at least CLEAR apart the whole way. So a queue at a door is workers
// waiting where they stand, one setting off after another, and a late worker walks faster but still takes turns.
// A walk that is under way is never stopped or re-routed, which is what makes the promise hold.
const WALK_SPEED = 235; // px per second at normal pace
const TICK = 0.01; // seconds between the samples a planned walk is checked at
const PLAN_CLEAR = CLEAR + 2; // planned spacing: CLEAR plus what can hide between two samples
const DELAY_STEP = 0.1; // seconds between the start times tried
const DELAY_MAX = 6; // the longest a worker will commit to waiting before setting off
const RETRY = 0.25; // seconds between attempts when no start time works yet or there is no free spot
const STUCK_MAX = 4; // seconds of failed attempts before a worker sets off regardless (counted in sim.squeezes)
const DUE = 3.5; // seconds a walk should take at most, before lateness shortens it further
const FADE = 0.5; // seconds a leaver takes to fade out on the street
const WALKS = { goto: 1, break: 1, tool: 1, deliver: 1, exit: 1 }; // actions that start with a planned walk
const TOOL_WAIT = 3; // seconds a worker waits for a full station once that tool is done or newer work is queued
const BACKLOG_LAG = 10; // seconds behind the event stream at which a worker's backlog is collapsed (collapseBacklog)
export const STALE_KEEP = 2; // queued tools a worker still plays out when the older ones are already over (skipStale)
export const THINK_DESK = 2.2; // seconds of thinking with nothing queued before a worker takes it back to their desk
const TOOL_CAP = 600; // seconds a tool with no result and nothing queued after it is shown running before giving up

const GLYPHS = '01>$_{}'; // Engine Room sparks
const LIT = Object.keys(STATIONS); // the stations with a light, listed once: step() runs through them every frame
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
    this.stickies = 0; // results pinned up in the Test Lab (marks.length)
    this.marks = []; // the results themselves, oldest first: true passed, false failed
    this.slotUse = {};
    this.overUse = {};
    this.poolUse = {};
    this.breakUse = [];
    this.deskUse = [];
    this.squeezes = 0; // walks that had to start without a clear way (should stay 0)
    this.stationLight = {};
    this.occupancy = {};
    for (const k of Object.keys(STATIONS)) this.stationLight[k] = 0;
    this.foreman = { state: 'idle', bubble: null, tokens: 0, typingUntil: 0, toolUntil: 0, station: null, look: 0, blink: 0 };
    // The front desk. call: the phone call about a new order ({ at, dur, followUp }); work: the id of the front-desk
    // subagent she is working as right now (typing at the desk); ids: every front-desk worker of this shift.
    // name: her display name (Staff tab), read live.
    // cards: task cards still being handed over ({ id, at, x, y, color, flown }, see cardFor); cardCount: all so far.
    this.frontDesk = { bubble: null, call: null, work: null, typingUntil: 0, ids: new Set(), finished: new Set(), get name() { return STAFF.secretary.name; }, cards: [], cardCount: 0 };
    this.truck = { x: 0, state: 'parked', t: 0, crates: 0 };
    this.parcels = []; // what is on its way out over the dock's conveyor, for renderers only (see layParcel)
    this.loaded = 0; // crates seen in the truck: a parcel counts at once (truck.crates) but is in there when it has landed
    this.shift = { state: 'idle' };
    this.instant = false;
  }

  setSpeed(s) { this.speed = s; }

  // ---------- event hooks ----------
  prompt(text, followUp) {
    this.shift.state = 'running';
    this.launchCapsule(PIPE_INTAKE, '#d9b25f', 1.1, () => {
      this.foreman.bubble = { text: (followUp ? 'Follow-up: ' : 'New order: ') + clipText(text, 42), kind: 'say', until: this.time + 4 };
      this.ringFrontDesk(followUp);
      this.onIntake && this.onIntake();
    }, 'letter');
  }
  // The Foreman phones the front desk about every order from the owner: both hold a handset for CALL_TIME seconds
  // (renderers pose them from frontDesk.call) and a soft arc runs between the two desks. Not while fast-forwarding.
  ringFrontDesk(followUp) {
    if (this.instant) return;
    const d = this.frontDesk;
    d.call = { at: this.time, dur: CALL_TIME, followUp: !!followUp };
    d.bubble = { text: followUp ? 'Updating the brief...' : 'Rewriting it...', kind: 'say', until: this.time + CALL_TIME + 0.6 };
    this.handoff({ x: FOREMAN_SEAT.x, y: FOREMAN_SEAT.y }, { x: FRONT_DESK.x, y: FRONT_DESK.y }, '#9fd8c0', 'call');
    this.onCall && this.onCall(d.call);
  }
  // A front-desk subagent is the Secretary herself: she works at the front desk instead of walking in as a new worker.
  deskSpawn(w) {
    const d = this.frontDesk;
    if (d.ids.has(w.id)) return;
    d.ids.add(w.id);
    d.work = w.id;
    d.color = w.color || d.color;
    d.typingUntil = this.time + 3;
    if (this.instant) return;
    this.foreman.state = 'dispatching';
    this.foreman.bubble = { text: `Briefing ${d.name}: ${clipText(w.description, 30)}`, kind: 'say', until: this.time + 3 };
    d.bubble = { text: 'On it!', kind: 'say', until: this.time + 2.2 };
    this.handoff({ x: FOREMAN_SEAT.x, y: FOREMAN_SEAT.y }, { x: FRONT_DESK.x, y: FRONT_DESK.y }, w.color, 'hire');
  }
  // Her report: a parcel from the front desk to the Foreman's inbox, like any worker's.
  deskDone(id, status) {
    const d = this.frontDesk;
    if (d.work === id) d.work = null;
    if (this.instant) return;
    const good = status === 'completed';
    d.typingUntil = 0;
    d.bubble = { text: good ? 'Brief is on its way!' : 'Had to stop here', kind: good ? 'say' : 'err', until: this.time + 2.4 };
    this.inboxCount++;
    this.floatText(INBOX.x, INBOX.y, good ? 'brief in' : status, good ? '#e6c27a' : '#ff7a7a', 60);
    this.handoff({ x: FRONT_DESK.x, y: FRONT_DESK.y }, { x: INBOX.x, y: INBOX.y }, d.color || '#9fd8c0', 'report');
  }
  // A worker's walk in from the street is committed (wk): the front desk hands them their task card at the moment that walk
  // passes closest to her desk. Read off the planned samples only, so the walk itself is never touched. Once per
  // worker; never while fast-forwarding.
  cardFor(w, wk) {
    if (this.instant || w.carded) return;
    w.carded = true;
    let best = Infinity, k = 0;
    for (let i = 0; i <= wk.n; i++) {
      const dx = wk.xs[i] - FRONT_DESK.x, dy = wk.ys[i] - FRONT_DESK.y, d = dx * dx + dy * dy;
      if (d < best) { best = d; k = i; }
    }
    const d = this.frontDesk;
    d.cards.push({ id: w.id, at: wk.t0 + k * TICK, x: wk.xs[k], y: wk.ys[k], color: w.color, flown: false });
    d.cardCount++;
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
  // t: the event itself (toolId, name, input), for what ships; without it only the room lights up.
  foremanTool(summary, station, t) {
    this.foreman.state = 'tool';
    this.foreman.toolUntil = this.time + 2.5;
    this.foreman.station = station;
    this.foreman.bubble = { text: summary, kind: 'say', until: this.time + 3 };
    if (station && this.stationLight[station] !== undefined) this.pulse(station);
    if (t && t.toolId != null && stationOf(t) === 'dock') this.pipeParcel(t.toolId, shipWords(t.name, t.input));
  }
  foremanToolResult(isError, toolId) {
    if (toolId != null) this.sendParcel(toolId, !isError);
    if (isError) this.floatText(FOREMAN_POS.x, FOREMAN_POS.y, '!', '#ff7a7a', 90);
  }

  spawn(w) {
    if (isFrontDeskType(w.type)) { this.deskSpawn(w); return; }
    if (this.workers.has(w.id)) return;
    const idx = this.order.length;
    const deskIdx = this.claimDesk(w.id);
    const parent = w.parentWorker && this.workers.get(w.parentWorker);
    const ent = {
      id: w.id, name: w.name, color: w.color, morph: w.morph || 'pink', hat: w.hat || HAT_OF_TYPE[w.type] || 'hardhat',
      type: w.type || 'general-purpose', description: w.description, hire: !!w.hire,
      // desk is always a real index (renderers read it); hasDesk says whether the place is really theirs yet.
      x: LOBBY_IN.x, y: LOBBY_IN.y, path: [], walk: null, spot: null, desk: Math.max(0, deskIdx), hasDesk: deskIdx >= 0,
      lane: ((idx % 5) - 2) * 7, // only a per-worker animation offset now; routes no longer use it
      held: null, slot: null, breakSpot: null, ready: false,
      state: 'hidden', queue: [], cur: null, bubble: null, carry: 'ticket', alpha: 1, phase: Math.random() * 6,
      dir: 1, face: 0, blink: Math.random() * 4, idleT: 0, gone: false, workT: 0, delivered: false, status: 'working', toolCount: 0,
      parent: w.parentWorker || null, spawnAt: this.time, appear: 0, hurry: 1,
    };
    this.workers.set(w.id, ent);
    this.order.push(w.id);
    // The worker stays out of sight (state 'hidden') until the moment their first walk starts.
    const go = () => {
      ent.ready = true;
      ent.carry = null;
      const walkIn = [];
      // Everyone clocks in through the Lobby: in by the street door to a free place at the Secretary's counter, where she
      // hands them their task card (cardFor: the walk ends there, its closest point to her). Sub-hires too.
      ent.spot = { x: ent.x, y: ent.y, room: 'lobby', door: doorOf('lobby'), aisle: 'U' };
      walkIn.push({ kind: 'goto', pool: 'pickup', label: 'Clocking in' });
      walkIn.push({ kind: 'pickup' });
      walkIn.push({ kind: 'goto', desk: true, label: 'Heading to desk', walkIn: true });
      walkIn.push({ kind: 'settle', walkIn: true });
      // Clocking in comes first even if work was already queued while the hiring ticket was still in the pipe.
      ent.queue.unshift(...walkIn);
    };
    if (parent && !parent.gone) {
      // A sub-hire: the parent worker calls them over. No ticket from the Foreman's machine, but they come in from the
      // street like everyone else (Lobby door, the Secretary's counter and card); the call arc runs from the parent
      // to the street door the moment they step in.
      ent.onReveal = () => {
        // the parent may have clocked out (or not be in sight) by the time the sub-hire steps in: then no call
        if (parent.gone || parent.state === 'hidden') return;
        parent.bubble = { text: `Calling in ${w.name}`, kind: 'say', until: this.time + 2.5 };
        this.floatText(parent.x, parent.y, 'sub-hire!', w.color, 70);
        if (!this.quiet) this.burst(LOBBY_GATE.x, LOBBY_GATE.y, 'confetti', 12, 30);
        this.handoff({ x: parent.x, y: parent.y }, { x: LOBBY_GATE.x, y: LOBBY_GATE.y }, w.color, 'hire');
      };
      go();
      return;
    }
    this.foreman.state = 'dispatching';
    this.foreman.bubble = { text: `Hiring ${w.name}: ${clipText(w.description, 30)}`, kind: 'say', until: this.time + 3 };
    if (this.instant) go();
    else this.launchCapsule(PIPE_TICKETS, w.color, 1.2, () => { go(); this.floatText(LOBBY_DISPENSER.x, LOBBY_DISPENSER.y - 58, 'new hire!', w.color, 40); }, 'ticket');
  }

  tool(id, t) {
    const d = this.frontDesk;
    if (d.ids.has(id)) { d.typingUntil = this.time + 3; d.bubble = { text: t.summary, kind: 'say', until: this.time + 3 }; return; }
    const w = this.workers.get(id);
    if (!w) return;
    const station = stationOf(t);
    w.toolCount++;
    w.queue.push({ at: this.time, kind: 'tool', toolId: t.toolId, station, summary: t.summary, name: t.name, result: null, ...(station === 'dock' && { ships: shipWords(t.name, t.input) }) });
  }
  // A finished test or tryout goes up on the Test Lab's boards: green passed, red failed (the newest MARKS_MAX stay up).
  pinResult(ok) {
    this.marks.push(!!ok);
    if (this.marks.length > MARKS_MAX) this.marks.shift();
    this.stickies = this.marks.length;
    this.markN = (this.markN || 0) + 1;
  }
  toolResult(id, toolId, isError) {
    const w = this.workers.get(id);
    if (!w) return;
    const act = (w.cur && w.cur.toolId === toolId) ? w.cur : w.queue.find((a) => a.toolId === toolId);
    if (act) { act.result = isError ? 'error' : 'ok'; if (act.station === 'planning') this.pinResult(!isError); return; }
    // A tool the worker already walked away from (parallel calls: the next one was waiting). Show its result
    // where the worker stands now, so a failure is never passed off as a success.
    if (!w.openTools || !w.openTools.delete(toolId)) return;
    this.sendParcel(toolId, !isError);
    if (this.instant || w.gone || w.state === 'hidden' || !w.ready) return;
    if (isError) {
      this.floatText(w.x, w.y, '!', '#ff7a7a', 70);
      if (!this.quiet) this.burst(w.x, w.y, 'smoke', 8, 30);
      // Keep the summary bubble of a tool they are working on now; otherwise say what happened.
      if (!(w.cur && w.cur.kind === 'tool' && w.cur.arrived)) w.bubble = { text: 'That failed, adjusting', kind: 'err', until: this.time + 1.8 };
    } else {
      this.floatText(w.x + 12, w.y, '✓', '#8ee6a8', 66);
    }
  }
  thinking(id) {
    const d = this.frontDesk;
    if (d.ids.has(id)) { d.typingUntil = this.time + 3; if (!d.bubble) d.bubble = { kind: 'think', until: this.time + 4 }; return; }
    const w = this.workers.get(id);
    if (!w) return;
    if (!w.queue.some((a) => a.kind === 'think')) w.queue.push({ at: this.time, kind: 'think' });
  }
  text(id, text) {
    const d = this.frontDesk;
    if (d.ids.has(id)) { d.typingUntil = this.time + 3; d.bubble = { text: clipText(text.replace(/[#*`|>]/g, ' '), 50), kind: 'say', until: this.time + 3 }; return; }
    const w = this.workers.get(id);
    if (!w) return;
    w.queue.push({ at: this.time, kind: 'think', say: clipText(text.replace(/[#*`|>]/g, ' '), 50) });
  }
  done(id, status) {
    const d = this.frontDesk;
    if (d.ids.has(id)) { if (!d.finished.has(id)) { d.finished.add(id); this.deskDone(id, status); } return; }
    const w = this.workers.get(id);
    if (w && w.comeBack) { w.comeBack.over = true; return; } // done again before they were even out of the door
    if (!w || w.doneQueued) return;
    w.doneQueued = true;
    w.status = status;
    this.dropUnsent((p) => p.by === w.id);
    w.queue.push({ at: this.time, kind: 'deliver', status });
    w.queue.push({ kind: 'exit' });
  }
  // A worker who had finished is at work again (the Foreman, or another worker, sent them a message). Still on the floor:
  // they simply stay. On their way out: they finish that walk and clock in again. Gone: they clock in again.
  reopen(w) {
    const d = this.frontDesk;
    if (d.ids.has(w.id)) { d.finished.delete(w.id); d.work = w.id; d.typingUntil = this.time + 3; return; }
    const ent = this.workers.get(w.id);
    if (!ent) { this.spawn(w); return; }
    if (ent.comeBack) { ent.comeBack.over = false; return; }
    if (!ent.doneQueued) return;
    if (ent.gone) { this.clockInAgain(ent, w); return; }
    if (ent.cur && ent.cur.kind === 'exit') { ent.comeBack = { w, over: false }; return; }
    ent.doneQueued = false;
    ent.status = 'working';
    ent.queue = ent.queue.filter((a) => a.kind !== 'deliver' && a.kind !== 'exit');
  }
  clockInAgain(ent, w) {
    const waiting = ent.queue; // what they were given to do on their way out
    this.workers.delete(w.id);
    this.order = this.order.filter((id) => id !== w.id);
    this.spawn(w);
    this.workers.get(w.id).queue.push(...waiting);
  }
  result(ok, paused) {
    this.foreman.bubble = { text: paused ? 'Usage limit hit. Pausing the line.' : ok ? 'Shipping it!' : 'That turn ended with an error', kind: 'say', until: this.time + 5 };
    this.foreman.state = 'typing';
    this.foreman.typingUntil = this.time + 1.5;
    this.dropUnsent();
    if (paused) return;
    if (!this.instant) this.launchCapsule(PIPE_SHIP, '#d9b25f', 1.6, () => { this.truck.crates++; this.loaded++; if (!this.quiet) this.burst(1640, 520, ok ? 'confetti' : 'smoke', 30, 40); }, 'crate');
    else { this.truck.crates++; this.loaded++; }
  }
  // A shipment, to look at: the parcel a worker brings lies on the conveyor until the tool's result is in. Gone well, it
  // rides through the door into the truck and the label says what left; failed, it goes away. Nothing in the sim waits for it.
  // One whose tool will never answer (its worker was stopped on the way here) is not laid down: nothing would take it away.
  layParcel(w, a) {
    if (!this.instant && a.ships && (a.result || !w.doneQueued)) this.parcels.push({ id: a.toolId, state: 'wait', t: 0, words: a.ships, by: w.id, act: a });
  }
  // The Foreman stays in the office: their parcel comes through the ship pipe and then goes the same way. It is not counted
  // (truck.crates): the answer's own crate is what sends the truck off. Its result may be in before it has landed (p.ok).
  pipeParcel(id, words) {
    if (!words || this.parcels.some((q) => q.id === id)) return;
    const p = { id, state: 'pipe', t: 0, words, boss: true };
    this.parcels.push(p);
    this.launchCapsule(PIPE_SHIP, '#d9b25f', 1.6, () => { p.state = 'wait'; p.t = 0; }, 'crate');
  }
  sendParcel(id, ok) {
    const p = this.parcels.find((q) => (q.state === 'wait' || q.state === 'pipe') && q.ok === undefined && q.id === id);
    if (p && p.boss && (p.state === 'pipe' || p.t < DROP)) p.ok = ok;
    else if (p) { p.state = ok ? 'next' : 'back'; p.t = 0; }
  }
  // The Foreman's turn, a worker or the whole shift is over: a tool of theirs without a result (stopped) will not get one any
  // more. One that has its result (p.act) still goes, as soon as the worker is through with it (closeTool).
  dropUnsent(whose = (p) => p.boss) { for (const p of this.parcels) if (whose(p) && !(p.act && p.act.result)) this.sendParcel(p.id, false); }
  stepParcels(dt) {
    if (!this.parcels.length) return;
    const parked = this.truck.state === 'parked';
    let clear = parked; // one at a time through the door, and only to a truck that is there
    for (const p of this.parcels) {
      p.t += dt;
      if (p.state === 'wait' && p.ok !== undefined && p.t >= DROP) { p.state = p.ok ? 'next' : 'back'; p.t = 0; }
      if (p.state === 'ride') {
        if (!p.in && (p.t >= RIDE || !parked)) { p.in = true; p.t = Math.max(p.t, RIDE); if (this.truck.state !== 'returning') this.loaded++; }
        if (p.t < RIDE * 0.6) clear = false;
      } else if (p.state === 'next' && clear) { p.state = 'ride'; p.t = 0; p.slot = Math.min(2, this.loaded); clear = false; }
    }
    this.parcels = this.parcels.filter((p) => (p.state === 'ride' ? p.t < RIDE + 2.6 : p.state !== 'back' || p.t < 0.4));
  }
  waiting() {
    this.shift.state = 'waiting';
    if (this.foreman.bubble && this.foreman.bubble.kind !== 'think') this.foreman.bubble.until = Math.min(this.foreman.bubble.until, this.time + 2);
  }
  end(status) {
    this.shift.state = status;
    this.dropUnsent(() => true);
    if (status === 'stopped') this.foreman.bubble = { text: 'Shift stopped.', kind: 'say', until: this.time + 4 };
  }

  // After an instant fast-forward (replay scrub), put everyone where their latest action would leave them.
  settle() {
    const all = [...this.workers.values()];
    // of the parcels only one of the Foreman's whose tool still runs stays: it lies on the rollers
    this.parcels = this.parcels.filter((p) => p.boss && p.ok === undefined && (p.state === 'pipe' || p.state === 'wait')).map((p) => ({ ...p, state: 'wait', t: 1 }));
    this.loaded = this.truck.crates;
    // First hand back every spot, so the floor is dealt out afresh.
    for (const w of all) {
      if (w.cur && w.cur.target) this.release(w.cur.target.claim, w.id);
      this.hold(w, null);
      w.walk = null; w.path = [];
    }
    for (const w of all) {
      if (w.gone) continue;
      if (w.comeBack) { if (!w.comeBack.over) { w.doneQueued = false; w.status = 'working'; w.alpha = 1; } w.comeBack = null; }
      if (w.doneQueued) { w.gone = true; w.state = 'gone'; w.queue = []; w.cur = null; this.releaseDesk(w); this.onWorkerGone && this.onWorkerGone(w); continue; }
      if (!w.ready) continue; // ticket still in the pipe
      const lastTool = [...w.queue].reverse().find((a) => a.kind === 'tool') || (w.cur && w.cur.kind === 'tool' ? w.cur : null);
      if (!w.hasDesk) {
        const i = this.claimDesk(w.id);
        if (i < 0) {
          // Still no place in Crew Desks: they keep waiting outside, but only with what is still ahead of them
          // (the walk in and, if it has no result yet, their latest tool), not every action of the past.
          w.queue = w.queue.filter((a) => a.walkIn || a.kind === 'pickup' || (a.kind === 'goto' && a.pool))
            .concat(lastTool && !lastTool.result && lastTool !== w.cur ? [lastTool] : []);
          continue;
        }
        w.desk = i; w.hasDesk = true;
      }
      // They are posed at the station only while that tool is still what they are doing: it has no result yet, or
      // nothing came after it. A tool that finished long ago (the report is being written since) leaves them at
      // their desk, so a scrub or rebuild never replays an old failure or holds a spot live work needs.
      const after = lastTool && lastTool !== w.cur ? w.queue.slice(w.queue.indexOf(lastTool) + 1) : w.queue;
      const current = lastTool && (!lastTool.result || !after.some((q) => q.at != null || q.kind === 'think'));
      let target = current ? this.claimSlot(w, lastTool.station) : null;
      if (target) {
        this.hold(w, target.claim);
        // settled: a result it already had closes quietly (no second check mark, '!' or 'That failed').
        w.cur = { ...lastTool, arrived: true, t: 0, target, walks: true, settled: !!lastTool.result };
        w.state = 'work';
        w.bubble = { text: lastTool.summary, kind: 'say', until: this.time + 999 };
        if (lastTool.ships && !lastTool.result) this.parcels.push({ id: lastTool.toolId, state: 'wait', t: 1, words: lastTool.ships, by: w.id, act: w.cur });
      } else {
        // No tool yet, or the station is full: at their own place in Crew Desks.
        target = deskSpot(w.desk);
        w.cur = null;
        w.state = 'idle';
        w.bubble = null;
      }
      // Older tools still waiting for a result are dropped from the queue; their result still shows when it comes.
      for (const a of w.queue) if (a.kind === 'tool' && !a.result && a.toolId != null && !(w.cur && w.cur.toolId === a.toolId)) (w.openTools = w.openTools || new Set()).add(a.toolId);
      w.queue = [];
      w.x = target.x; w.y = target.y; w.spot = target; w.carry = null; w.appear = 1; w.idleT = 0;
      this.faceToward(w, target, true);
    }
    this.particles = [];
    this.capsules = [];
    this.handoffs = [];
    // don't leave a stale speech bubble over the foreman after a fast-forward
    this.foreman.bubble = null;
    this.foreman.state = 'idle';
    this.frontDesk.bubble = null;
    this.frontDesk.call = null;
    this.frontDesk.cards = [];
  }

  // ---------- internals: who holds which spot ----------
  // deskUse[i] holds the id of the worker who owns place i in Crew Desks (null when free). -1: no place left.
  claimDesk(id) {
    for (let i = 0; i < DESK_PLACES; i++) if (this.deskUse[i] == null) { this.deskUse[i] = id; return i; }
    return -1;
  }
  // Polish round 5, desks first: where a worker goes when they head for their own place. A worker whose place is
  // one of the spare spots along the north wall takes a real desk that nobody is at or on the way to, swapping
  // places with its owner (who gets the spare spot until they too head back and find a free desk). So the desk
  // row fills before the wall, and Crew Desks reads as staffed.
  // The first desk of the row nobody is at or on the way to (its owner, if any, is away), or -1.
  freeDesk() {
    const bound = (o, i) => (o.spot && o.spot.desk === i && !o.walk) || (o.walk && o.walk.target && o.walk.target.desk === i)
      || (o.cur && o.cur.target && o.cur.target.desk === i);
    for (let i = 0; i < DESKS.length; i++) {
      const oid = this.deskUse[i];
      const o = oid == null ? null : this.workers.get(oid);
      if (o && (o.state === 'hidden' || !o.hasDesk || bound(o, i))) continue;
      return i;
    }
    return -1;
  }
  deskFor(w) {
    if (!w.hasDesk || w.desk < DESKS.length) return deskSpot(w.desk);
    const i = this.freeDesk();
    if (i >= 0) {
      const oid = this.deskUse[i];
      const o = oid == null ? null : this.workers.get(oid);
      const j = w.desk;
      this.deskUse[i] = w.id;
      this.deskUse[j] = o ? o.id : null;
      w.desk = i;
      if (o) o.desk = j;
    }
    return deskSpot(w.desk);
  }
  // Someone thinking or idle at a spare place while a desk of the row is free moves over to it.
  toFreeDesk(w) {
    if (w.walk || !w.hasDesk || !w.spot || w.spot.desk == null || w.spot.desk < DESKS.length || w.queue.length || w.doneQueued) return false;
    return this.freeDesk() >= 0;
  }
  // Only the owner can free a desk, so a second release (exit starts, then the fade-out ends) cannot pull the
  // desk out from under whoever claimed it in between.
  releaseDesk(w) { if (w.hasDesk && this.deskUse[w.desk] === w.id) this.deskUse[w.desk] = null; }
  // The claim functions mark a free spot as the worker's and return where to stand, with the claim attached,
  // or null when every spot is taken. A worker keeps the spot they stand on until the walk away from it is
  // planned (hold()), so nobody is ever sent to a spot that somebody is still standing on with nowhere to go.
  claimSlot(w, station) {
    const take = (list, use, owned) => {
      for (let k = 0; k < list.length; k++) {
        if (use[k]) continue;
        use[k] = w.id;
        return { ...spot(station, list[k][0], list[k][1]), station, face: faceOf(station, list[k]), claim: { kind: 'slot', station, i: k, owned, over: !owned } };
      }
      return null;
    };
    return take(SLOTS[station], (this.slotUse[station] = this.slotUse[station] || []), true)
      || take(OVERFLOW[station] || [], (this.overUse[station] = this.overUse[station] || []), false);
  }
  // Pools (POOLS): the clock-in places at the Secretary's counter and the inbox drop-off. One worker per spot, like slots.
  claimPool(w, name) {
    const P = POOLS[name];
    // Polish round 5: the street door is a line, first hired first in. Without it whoever happened to retry first took
    // the spot that had just freed up, and at 60 fps one hire kept losing it (a first tool 8 s late).
    if (name === 'pickup' && w.state === 'hidden') {
      for (const o of this.workers.values()) {
        if (o === w) break;
        if (!o.gone && o.state === 'hidden' && o.cur && o.cur.pool === 'pickup' && !o.cur.target) return null;
      }
    }
    const use = (this.poolUse[name] = this.poolUse[name] || []);
    for (let k = 0; k < P.spots.length; k++) {
      if (use[k]) continue;
      use[k] = w.id;
      const s = P.spots[k];
      return { ...spot(P.room, s[0], s[1]), face: [s[2], s[3]], claim: { kind: 'pool', name, i: k } };
    }
    return null;
  }
  // Break spots: breakUse[k] holds the id of the worker standing at (or heading for) BREAK_SPOTS[k].
  claimBreak(w) {
    for (let k = 0; k < BREAK_SPOTS.length; k++) {
      if (this.breakUse[k]) continue;
      this.breakUse[k] = w.id;
      const b = BREAK_SPOTS[k];
      return { ...spot(b.room, b.x, b.y), face: b.face, breakSpot: k, claim: { kind: 'break', i: k } };
    }
    return null;
  }
  release(c, id) {
    if (!c) return;
    const use = c.kind === 'slot' ? (c.owned ? this.slotUse : this.overUse)[c.station] : c.kind === 'pool' ? this.poolUse[c.name] : this.breakUse;
    if (use && use[c.i] === id) use[c.i] = null;
  }
  // The worker now holds claim c (or nothing) and gives up what they held before.
  hold(w, c) {
    if (w.held && w.held !== c) this.release(w.held, w.id);
    w.held = c || null;
    w.slot = c && c.kind === 'slot' ? c : null;
    w.breakSpot = c && c.kind === 'break' ? c.i : null;
  }
  // New work arrived while the worker was on (or setting off for) a break. A walk that is already planned is
  // finished first (others have planned around it); otherwise the break ends on the spot.
  endBreak(w) {
    const a = w.cur;
    if (w.walk) { a.cut = true; return; }
    if (a.target && a.target.claim !== w.held) this.release(a.target.claim, w.id);
    if (w.carry === 'cup') w.carry = null;
    if (w.bubble && w.bubble.breakTalk) w.bubble = null;
    w.state = 'idle';
    w.cur = null;
  }

  launchCapsule(pts, color, dur, onArrive, kind) {
    if (this.instant) { onArrive && onArrive(); return; }
    this.capsules.push({ pts, color, t: 0, dur, onArrive, kind });
  }
  handoff(from, to, color, kind, dur = 0.9, id = null) {
    if (this.instant || this.quiet) return;
    this.handoffs.push({ from, to, color, t: 0, dur, kind, id, born: this.time });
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
      if (st === 'engine' && r < dt * 5) this.particles.push({ x: w.x + (Math.random() - 0.5) * 20, y: w.y - 36, vx: 0, vy: -40, life: 0, max: 1, kind: 'glyph', ch: GLYPHS[(Math.random() * GLYPHS.length) | 0], color: '#7fe0b0' });
      if (st === 'antenna' && r < dt * 1.6) this.particles.push({ x: w.x, y: w.y - 40, vx: 0, vy: 0, life: 0, max: 1.2, kind: 'wave', color: '#b59cff' });
      if (st === 'switchboard' && r < dt * 4) this.particles.push({ x: w.x + (Math.random() - 0.5) * 30, y: w.y - 40, vx: (Math.random() - 0.5) * 30, vy: -20, life: 0, max: 0.6, kind: 'dot', color: '#7ad3e8' });
    }
  }

  // ---------- internals: planning a walk ----------
  // Where other characters stand, or will come to rest, in one room: the route gives each of them a wide berth.
  blockers(w) {
    const out = [FOREMAN_SEAT, FRONT_DESK];
    for (const o of this.workers.values()) {
      if (o === w || o.gone) continue;
      if (o.walk) {
        if (!o.walk.exit) out.push(o.walk.target);
        if (this.time < o.walk.t0 && o.state !== 'hidden') out.push({ x: o.x, y: o.y });
      } else if (o.state !== 'hidden') out.push({ x: o.x, y: o.y });
    }
    return out;
  }
  // The way to a spot: out of this room by its door, along the keep-right lanes, in by the other room's door.
  // Returns the points after the worker's own position.
  pathTo(w, target) {
    const here = { x: w.x, y: w.y };
    const from = w.spot || { room: null, door: here, aisle: Math.abs(w.y - UA) < Math.abs(w.y - LA) ? 'U' : 'L' };
    const stand = this.blockers(w);
    let pts;
    if (from.room && from.room === target.room) pts = roomLeg(target.room, here, target, stand);
    else {
      pts = from.room ? roomLeg(from.room, here, from.door, stand) : [];
      pts.push(...aisleRoute(from.door, from.aisle, target.door, target.aisle));
      pts.push(...roomLeg(target.room, target.door, target, stand));
    }
    if (target.then) pts.push({ x: target.then.x, y: target.then.y });
    return pts;
  }
  // Plan the walk to target and commit to it. Returns false when no start time in the next DELAY_MAX seconds
  // keeps clear of everyone (the caller tries again shortly). force: commit to starting now whatever is in the way.
  plan(w, target, pace = 1, force = false) {
    const pts = [{ x: w.x, y: w.y }, ...this.pathTo(w, target)];
    // Pace: the worker's hurry, or faster when the way is long, so the walk itself takes no more than about
    // DUE seconds less however late they already are.
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const speed = Math.min(WALK_SPEED * 4, Math.max(WALK_SPEED * (w.hurry || 1), len / Math.max(0.6, DUE - (w.lag || 0)))) * pace;
    // The walk at a given speed, sampled every TICK seconds from the moment of setting off.
    const traj = (sp) => {
      const stride = sp * TICK;
      const xs = [pts[0].x], ys = [pts[0].y];
      let seg = 1, px = pts[0].x, py = pts[0].y;
      while (seg < pts.length) {
        let left = stride;
        while (seg < pts.length) {
          const d = Math.hypot(pts[seg].x - px, pts[seg].y - py);
          if (d <= left) { px = pts[seg].x; py = pts[seg].y; left -= d; seg++; } else { px += ((pts[seg].x - px) / d) * left; py += ((pts[seg].y - py) / d) * left; break; }
        }
        xs.push(px); ys.push(py);
      }
      return { xs, ys, N: xs.length - 1 };
    };
    let T = traj(speed);
    const exit = !!target.then;
    let dk = 0;
    if (!force) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      const others = this.timelines(w).filter((o) => o.x1 > x0 - PLAN_CLEAR && o.x0 < x1 + PLAN_CLEAR && o.y1 > y0 - PLAN_CLEAR && o.y0 < y1 + PLAN_CLEAR);
      const last = Math.round(DELAY_MAX / TICK), each = Math.round(DELAY_STEP / TICK);
      const C2 = PLAN_CLEAR * PLAN_CLEAR;
      // The first start delay (in ticks) at which walk P keeps clear of everyone, or -1 within DELAY_MAX.
      const search = (P) => {
        const { xs, ys, N } = P;
        const gone = exit ? N + Math.ceil(FADE / TICK) + 6 : Infinity; // ticks after setting off until the worker is no longer there
        const clearAt = (d) => {
          for (const o of others) {
            const end = Math.min(d + gone, Math.max(d + N, o.arr), o.to);
            for (let k = Math.max(d, o.from); k <= end; k++) {
              const m = Math.min(k - d, N);
              let ox = o.x, oy = o.y;
              if (o.xs) {
                const j = k + o.off;
                if (j <= 0) { ox = o.xs[0]; oy = o.ys[0]; } else if (j >= o.n) { ox = o.xs[o.n]; oy = o.ys[o.n]; } else { const j0 = Math.floor(j), f = j - j0; ox = o.xs[j0] + (o.xs[j0 + 1] - o.xs[j0]) * f; oy = o.ys[j0] + (o.ys[j0 + 1] - o.ys[j0]) * f; }
              }
              const dx = xs[m] - ox, dy = ys[m] - oy;
              if (dx * dx + dy * dy < C2) return false;
            }
          }
          return true;
        };
        let d = 0;
        while (d <= last && !clearAt(d)) d += each;
        return d > last ? -1 : d;
      };
      dk = search(T);
      if (dk < 0) return false;
      // Polish round 5: a walk that has to wait for a clear start makes the wait up on the way, so the wait does not
      // push the arrival past DUE: the same route, faster, is checked the same way and kept only if it arrives sooner.
      if (dk > 0 && w.cur && w.cur.kind === 'tool') {
        const fast = Math.min(WALK_SPEED * 4, len / Math.max(0.6, DUE - (w.lag || 0) - dk * TICK)) * pace;
        if (fast > speed * 1.1) {
          const T2 = traj(fast), d2 = search(T2);
          if (d2 >= 0 && d2 + T2.N < dk + T.N) { T = T2; dk = d2; }
        }
      }
    }
    const { xs, ys, N } = T;
    const t0 = this.time + dk * TICK;
    w.walk = { xs, ys, n: N, t0, t1: t0 + N * TICK, pts: pts.slice(1), target, exit, started: false };
    this.hold(w, target.claim);
    // the first walk of someone out of sight is the walk in from the street (everyone's, sub-hires included)
    if (w.state === 'hidden') this.cardFor(w, w.walk);
    return true;
  }
  // What every other character is committed to, in ticks from now: { x, y } for someone standing, or
  // { xs, ys, n, off } for a planned walk (sample index = tick + off). Present from tick `from` to tick `to`,
  // at rest from tick `arr`. x0..y1 is the box they stay inside.
  timelines(w) {
    const out = [FOREMAN_SEAT, FRONT_DESK].map(({ x, y }) => ({ x, y, from: 0, to: Infinity, arr: 0, x0: x, x1: x, y0: y, y1: y }));
    for (const o of this.workers.values()) {
      if (o === w || o.gone) continue;
      const wk = o.walk;
      if (!wk) {
        if (o.state !== 'hidden') out.push({ x: o.x, y: o.y, from: 0, to: o.goneAt != null ? Math.ceil((o.goneAt - this.time) / TICK) : Infinity, arr: 0, x0: o.x, x1: o.x, y0: o.y, y1: o.y });
        continue;
      }
      if (!wk.box) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (let i = 0; i <= wk.n; i++) { x0 = Math.min(x0, wk.xs[i]); x1 = Math.max(x1, wk.xs[i]); y0 = Math.min(y0, wk.ys[i]); y1 = Math.max(y1, wk.ys[i]); }
        wk.box = { x0, x1, y0, y1 };
      }
      const off = (this.time - wk.t0) / TICK;
      out.push({
        xs: wk.xs, ys: wk.ys, n: wk.n, off, ...wk.box,
        from: o.state === 'hidden' ? Math.max(0, Math.floor(-off)) : 0, // out of sight until they set off
        to: wk.exit ? Math.ceil(wk.n - off + FADE / TICK) + 6 : Infinity,
        arr: Math.max(0, Math.ceil(wk.n - off)),
      });
    }
    return out;
  }
  // Everyone on the floor right now: workers who can be seen, plus the foreman and the front desk. standing: not mid-walk.
  solids() {
    const out = [{ id: 'foreman', x: FOREMAN_SEAT.x, y: FOREMAN_SEAT.y, standing: true }, { id: 'frontdesk', x: FRONT_DESK.x, y: FRONT_DESK.y, standing: true }];
    for (const w of this.workers.values()) {
      if (w.gone || w.state === 'hidden') continue;
      out.push({ id: w.id, x: w.x, y: w.y, standing: !w.path.length, w });
    }
    return out;
  }
  // The ones standing still (not walking, not fading out).
  standing() { return this.solids().filter((c) => c.standing && (!c.w || c.w.alpha >= 1)); }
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
    const first = this.lastNow == null;
    const gap = first ? 0 : (now - this.lastNow) / 1000;
    this.lastNow = now;
    if (first) { this.step(dt); return; }
    // Every frame's shortfall (real time minus the clamped dt) is owed, not only long gaps: a steady 10 fps frame
    // loses 50 ms each time. The debt may go slightly negative so frame-timing jitter evens out instead of adding up.
    this.debt = Math.max(-CATCHUP_GAP, Math.min(CATCHUP_MAX, (this.debt || 0) + gap * this.speed - dt));
    if (this.debt > 1e-3) {
      const missing = this.debt;
      this.debt = 0;
      // Long gaps (a throttled or hidden tab) are played quietly; a slow frame's small shortfall plays as normal.
      this.quiet = missing > CATCHUP_GAP;
      const n = Math.floor(missing / CATCHUP_STEP + 1e-6);
      // opts.catchupSlices (off by default) spreads a long catch-up over several frames: at most that many slices
      // run per update() and the rest stays owed, so several busy sims cannot freeze one frame when a tab returns.
      const cap = this.opts.catchupSlices > 0 ? Math.floor(this.opts.catchupSlices) : Infinity;
      if (n > cap) {
        for (let i = 0; i < cap; i++) this.step(CATCHUP_STEP);
        this.debt = missing - cap * CATCHUP_STEP;
        this.step(dt); // still behind: this frame's own step stays quiet too
        this.quiet = false;
        return;
      }
      for (let i = 0; i < n; i++) this.step(CATCHUP_STEP);
      const rest = missing - n * CATCHUP_STEP;
      if (rest > 1e-6) this.step(rest);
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
    const fd = this.frontDesk;
    if (fd.bubble && this.time > fd.bubble.until) fd.bubble = null;
    if (fd.call && this.time > fd.call.at + fd.call.dur) fd.call = null;
    if (fd.cards.length) {
      // the card's little hop from her hand lands on the worker at the hand-off; spent cards are dropped
      let spent = false;
      for (const c of fd.cards) {
        // (a hurried walk-in can be committed less than CARD_LEAD before its hand-off: the hop is shortened to land on time)
        if (!c.flown && this.time >= c.at - CARD_LEAD) { c.flown = true; this.handoff({ x: FRONT_DESK.x, y: FRONT_DESK.y }, { x: c.x, y: c.y }, c.color, 'card', Math.min(CARD_LEAD, Math.max(0.2, c.at - this.time)), c.id); }
        if (this.time > c.at + CARD_HOLD) spent = true;
      }
      if (spent) fd.cards = fd.cards.filter((c) => this.time <= c.at + CARD_HOLD);
    }

    // station light decays toward occupancy
    const occ = {};
    for (const w of this.workers.values()) if (w.state === 'work' && w.cur && w.cur.station && !w.path.length) occ[w.cur.station] = (occ[w.cur.station] || 0) + 1;
    if (f.state === 'thinking' || f.state === 'typing' || f.state === 'dispatching') occ.office = (occ.office || 0) + 1;
    const fade = 1 - Math.pow(0.2, dt), light = this.stationLight;
    for (const key of LIT) {
      const target = Math.min(1, (occ[key] || 0) * 0.45);
      if (light[key] !== target) light[key] = lerp(light[key], target, fade);
    }
    this.occupancy = occ;

    for (const w of this.workers.values()) this.updateWorker(w, dt);

    for (const c of this.capsules) {
      c.t += dt / c.dur;
      if (c.t >= 1 && !c.done) { c.done = true; c.onArrive && c.onArrive(); }
    }
    if (this.capsules.length) this.capsules = this.capsules.filter((c) => !c.done);
    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === 'confetti' || p.kind === 'spark') p.vy += 260 * dt;
      if (p.kind === 'page') { p.vx *= 0.98; p.rot += dt * 3; }
    }
    if (this.particles.length) this.particles = this.particles.filter((p) => p.life < p.max);
    if (this.handoffs.length) {
      for (const h of this.handoffs) h.t += dt / h.dur;
      this.handoffs = this.handoffs.filter((h) => h.t < 1);
    }
    for (const ft of this.floaters) ft.t += dt;
    if (this.floaters.length) this.floaters = this.floaters.filter((ft) => ft.t < 1.6);

    // truck: leaves once the shift's answer is shipped, nobody is mid-turn and no parcel is still to be loaded: one on the
    // rollers belongs to a tool that is still running (a worker in the background) or is on its way in
    const tr = this.truck;
    if (tr.crates >= 1 && tr.state === 'parked' && this.shift.state !== 'running' && this.shift.state !== 'idle' && this.parcels.every((p) => p.in || p.state === 'back')) { tr.state = 'leaving'; tr.t = 0; }
    if (tr.state === 'leaving') { tr.t += dt; tr.x = Math.pow(tr.t, 2) * 160; if (tr.t > 2.4) { tr.state = 'returning'; tr.t = 0; tr.crates = 0; this.loaded = 0; } }
    if (tr.state === 'returning') { tr.t += dt; tr.x = Math.max(0, 900 * (1 - ease(Math.min(1, tr.t / 2.2)))); if (tr.t >= 2.2) { tr.state = 'parked'; tr.x = 0; if (this.shift.state !== 'waiting') this.shift.state = 'idle'; } }

    this.stepParcels(dt);

    if (!this.instant && !this.quiet) this.emitAmbient(dt);
  }

  updateWorker(w, dt) {
    if (w.gone) return;
    w.phase += dt * (w.path.length ? 11 : 2);
    w.blink -= dt; if (w.blink < -0.15) w.blink = 2 + Math.random() * 4;
    if (w.bubble && this.time > w.bubble.until) w.bubble = null;
    if (!w.ready) return; // hiring ticket still in the pipe
    if (!w.hasDesk) {
      // Crew Desks is full: wait outside until someone clocks out. A worker who is already done and has no tool
      // left needs no desk: they skip the walk to one and go straight to handing in the report and clocking out.
      // So does one who is already leaving: work they are woken for waits until they have clocked in again.
      const finished = (w.cur && w.cur.kind === 'exit') || (w.doneQueued && !(w.cur && w.cur.kind === 'tool') && !w.queue.some((q) => q.kind === 'tool'));
      if (finished) {
        if (w.queue.some((q) => q.walkIn)) w.queue = w.queue.filter((q) => !q.walkIn);
      } else {
        const i = this.claimDesk(w.id);
        if (i < 0 && !w.walk) return; // a planned walk goes on (woken on the way in): others have planned around it
        if (i >= 0) { w.desk = i; w.hasDesk = true; }
      }
    }
    if (w.state !== 'hidden') w.appear = Math.min(1, w.appear + dt * 3);
    if (w.faceTarget != null && !w.path.length) {
      let d = w.faceTarget - w.face;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      w.face += d * Math.min(1, dt * 8);
    }

    // Catch up when the animation lags behind the real event stream: a late worker walks and works faster.
    let backlog = 0;
    for (const q of w.queue) if (q.kind === 'tool') backlog++;
    let oldest = w.cur ? w.cur.at : null;
    for (let k = 0; oldest == null && k < w.queue.length; k++) oldest = w.queue[k].at;
    const lag = this.time - (oldest ?? this.time);
    w.lag = lag;
    let hurry = lag > 10 ? 4 : lag > 5 ? 2.8 : lag > 2.5 ? 1.8 : backlog > 0 ? 1.3 : 1;
    if (w.doneQueued && w.queue.some((a) => a.kind === 'tool')) hurry = Math.max(hurry, 2.6);
    w.hurry = hurry;

    // Work always wins over a break.
    if (w.cur && w.cur.kind === 'break' && w.queue.length && !w.cur.cut) this.endBreak(w);

    if (!w.cur) {
      if (lag > BACKLOG_LAG && w.queue.length > 1) this.collapseBacklog(w);
      else if (backlog > (this.quiet ? 1 : STALE_KEEP)) this.skipStale(w, this.quiet ? 1 : STALE_KEEP);
      w.cur = w.queue.shift() || null;
      // Work is already waiting for a new arrival: straight to the station, the desk can wait.
      while (w.cur && (w.cur.walkIn) && w.queue.some((q) => q.kind === 'tool' || q.kind === 'deliver')) w.cur = w.queue.shift() || null;
      // Someone still out of sight can only show up by walking in (plan() is what makes room for them). If the
      // skipped walk-in leaves a 'think' first, the first walking action goes ahead of it and the thinking waits.
      if (w.cur && w.state === 'hidden' && !WALKS[w.cur.kind]) {
        const k = w.queue.findIndex((q) => WALKS[q.kind]);
        if (k >= 0) { w.queue.unshift(w.cur); w.cur = w.queue.splice(k + 1, 1)[0]; }
      }
      if (w.cur) this.beginAction(w, w.cur);
      else {
        w.idleT += dt;
        const atDesk = w.spot && w.spot.desk != null;
        if (w.idleT > 0.5 && this.toFreeDesk(w)) {
          w.cur = { kind: 'goto', desk: true };
          this.beginAction(w, w.cur);
        } else if (w.idleT > 9 && !atDesk && !w.doneQueued) {
          w.cur = { kind: 'goto', desk: true };
          this.beginAction(w, w.cur);
        } else if (w.idleT > BREAK_AFTER && atDesk && !w.doneQueued) {
          const target = this.claimBreak(w);
          if (target) { w.cur = { kind: 'break', target }; this.beginAction(w, w.cur); }
          else w.idleT = 0; // every spot is taken; look again later
        }
        if (!w.cur) return;
      }
    }

    const a = w.cur;
    if (w.walk) { this.advanceWalk(w, a, dt); return; }
    if (a.walks && !a.arrived) { this.tryStart(w, a); return; }

    a.t = (a.t || 0) + dt;
    if (w.state === 'hidden') {
      // Backstop: nobody appears on the floor without a planned walk in. Wait out of sight for one.
      if (a.kind !== 'think' || w.queue.length || a.t > 25) w.cur = null;
      return;
    }
    switch (a.kind) {
      case 'goto':
      case 'settle':
        w.state = 'idle';
        w.cur = null;
        break;
      case 'break':
        if (a.back || a.cut) { w.state = 'idle'; w.cur = null; if (w.carry === 'cup') w.carry = null; if (a.back) w.idleT = -2 * BREAK_AFTER; break; } // back at the desk: no new break for a while
        w.state = 'break';
        if (a.t > BREAK_LENGTH) {
          // Time to head back. They keep the spot (and stay put) until the walk to the desk is planned.
          w.carry = null;
          w.state = 'idle';
          a.back = true; a.arrived = false; a.target = this.deskFor(w); a.retryAt = 0; a.stuck = 0;
        }
        break;
      case 'pickup':
        w.state = 'idle';
        // clocking in at the Secretary's counter: her card changes hands on arrival (cardFor), a beat, and on they go
        if (a.t > 0.1) { w.carry = 'ticket'; w.cur = null; }
        break;
      case 'tool': {
        w.state = 'work';
        const minWork = hurry > 2.5 ? 0.15 : hurry > 1.5 ? 0.35 : 1.1;
        // A tool with no result yet keeps the worker at the station (builds and test runs take minutes). It is
        // only closed early when newer work is waiting for this worker, or after TOOL_CAP with no word at all.
        const resolved = a.result || (w.queue.length && a.t > 3.2) || a.t > TOOL_CAP;
        if (a.t > minWork && resolved) this.closeTool(w, a);
        break;
      }
      case 'think':
        w.state = 'think';
        if (a.say) w.bubble = { text: a.say, kind: 'say', until: this.time + 2.5 };
        else if (!w.bubble || w.bubble.kind !== 'think') w.bubble = { kind: 'think', until: this.time + 30 };
        // Polish round 5: a long think with nothing queued behind it is done at their own place in Crew Desks
        // (Thinking · writing), not at the station or in an aisle. The think carries on at the desk.
        if (!w.queue.length && ((a.t > THINK_DESK && !a.toDesk && w.hasDesk && !w.doneQueued && !(w.spot && w.spot.desk != null)) || (a.t > 0.5 && this.toFreeDesk(w)))) {
          a.toDesk = true;
          w.queue.unshift(a);
          w.cur = { kind: 'goto', desk: true, at: this.time, label: 'Back to my desk' };
          this.beginAction(w, w.cur);
          break;
        }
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
          w.bubble = { text: good ? 'Report delivered!' : a.status === 'paused' ? 'Paused for now' : 'Had to stop here', kind: 'say', until: this.time + 1.8 };
          this.handoff({ x: w.x, y: w.y }, { x: INBOX.x, y: INBOX.y }, w.color, 'report');
          this.onDeliver && this.onDeliver(w);
        }
        if (a.t > 0.9) w.cur = null;
        break;
      case 'exit':
        w.alpha = Math.max(0, w.alpha - dt / FADE);
        if (w.alpha <= 0) { w.gone = true; w.state = 'gone'; this.hold(w, null); this.releaseDesk(w); this.onWorkerGone && this.onWorkerGone(w); this.opts.onGone && this.opts.onGone(w.id); if (w.comeBack && !w.comeBack.over) this.clockInAgain(w, w.comeBack.w); }
        break;
      default:
        w.cur = null;
    }
  }

  // A tool is over for this worker: show how it went where they stand and move on. With no result yet (newer work
  // is waiting, TOOL_CAP ran out, or the station never had room) there is no check mark: the tool is still running,
  // so its result is shown where the worker is when it arrives (toolResult()). a.settled (settle()) closes quietly.
  closeTool(w, a) {
    const seen = w.state !== 'hidden';
    if ((a.result || a.t > TOOL_CAP) && a.station === 'dock') this.sendParcel(a.toolId, a.result === 'ok'); // given up: it does not hold the truck
    if (!a.result) {
      if (a.toolId != null) (w.openTools = w.openTools || new Set()).add(a.toolId);
      if (w.bubble) w.bubble.until = this.time + 0.9;
    } else if (a.settled || !seen) {
      if (w.bubble) w.bubble.until = this.time + 0.9;
    } else if (a.result === 'error') { this.floatText(w.x, w.y, '!', '#ff7a7a', 70); if (!this.quiet) this.burst(w.x, w.y, 'smoke', 8, 30); w.bubble = { text: 'That failed, adjusting', kind: 'err', until: this.time + 1.8 }; }
    else {
      this.floatText(w.x + 12, w.y, '✓', '#8ee6a8', 66);
      if (w.bubble) w.bubble.until = this.time + 0.9;
      if (a.station === 'dock' && a.arrived) this.truck.crates++; // loaded: it leaves with the truck once the turn is over
    }
    const next = w.queue[0];
    if (!(a.arrived && next && next.kind === 'tool' && next.station === a.station)) w.carry = null;
    w.cur = null;
    w.idleT = 0;
  }
  // A worker far behind the event stream (waited outside for a desk, or stuck behind a full station) does not play
  // out every action of the past: only the latest tool is kept (older ones still waiting for a result go into
  // w.openTools, so their result shows when it comes), thinks before it are dropped and a run of thinks becomes
  // its last one. The walk in, the report and the clock-out are always kept.
  collapseBacklog(w) {
    const q = w.queue;
    let last = -1;
    for (let k = q.length - 1; k >= 0; k--) if (q[k].kind === 'tool') { last = k; break; }
    const out = [];
    for (let k = 0; k < q.length; k++) {
      const a = q[k];
      if (a.kind === 'tool' && k !== last) {
        if (!a.result && a.toolId != null) (w.openTools = w.openTools || new Set()).add(a.toolId);
        continue;
      }
      if (a.kind === 'think' && (k < last || (q[k + 1] && q[k + 1].kind === 'think'))) continue;
      out.push(a);
    }
    w.queue = out;
  }

  // Polish round 5: a pile of tools that came in at once (a tab hidden for a few seconds, a burst of quick calls).
  // The oldest ones that already have their result are over before their turn came: they are skipped, with the
  // thinks before them, until STALE_KEEP tools are left (only the newest while lost time is played quietly: nobody
  // was looking), so the newest ones still start on time. A tool that is
  // still running is never skipped, and neither is anything behind it.
  skipStale(w, keep = STALE_KEEP) {
    let left = w.queue.filter((a) => a.kind === 'tool').length;
    while (left > keep) {
      const k = w.queue.findIndex((a) => a.kind !== 'think' && !a.walkIn);
      if (k < 0 || w.queue[k].kind !== 'tool' || !w.queue[k].result) return;
      w.queue = w.queue.filter((a, i) => i > k || a.walkIn);
      left--;
    }
  }

  beginAction(w, a) {
    w.idleT = 0;
    a.t = 0;
    a.retryAt = 0;
    a.stuck = 0;
    switch (a.kind) {
      case 'goto':
      case 'break':
        a.walks = true;
        break;
      case 'tool':
        a.walks = true;
        w.carry = CARRY[a.station] || null;
        w.bubble = { text: a.summary, kind: 'say', until: this.time + 999 };
        break;
      case 'deliver':
        a.walks = true;
        w.carry = 'package';
        w.bubble = { text: 'Bringing the report back', kind: 'say', until: this.time + 999 };
        break;
      case 'exit':
        a.walks = true;
        w.bubble = { text: 'Clocking out 👋', kind: 'say', until: this.time + 999 };
        this.releaseDesk(w);
        break;
      default:
        break;
    }
  }
  // Where an action happens. Claims the spot; null when there is no free spot yet.
  targetFor(w, a) {
    switch (a.kind) {
      case 'goto': return a.pool ? this.claimPool(w, a.pool) : a.desk ? this.deskFor(w) : a.spot;
      case 'tool': return w.held && w.held.kind === 'slot' && w.held.station === a.station && w.spot ? w.spot : this.claimSlot(w, a.station);
      case 'deliver': return this.claimPool(w, 'inbox');
      // Out through the lobby and its street door, then off down the street.
      case 'exit': return { ...spot('lobby', LOBBY_GATE.x, LOBBY_GATE.y), then: { x: LOBBY_IN.x, y: LOBBY_GATE.y } };
      default: return null;
    }
  }
  // An action that needs a walk and has not set off: find the spot, then a clear moment to go.
  tryStart(w, a) {
    if (this.time < a.retryAt) return;
    a.retryAt = this.time + RETRY;
    if (w.state !== 'hidden' && w.state !== 'break') w.state = 'idle';
    if (!a.target) {
      a.target = this.targetFor(w, a);
      if (!a.target) {
        // The station is full. Waiting for it must not hold up the rest of this worker's day: once the tool has
        // its result or newer work is queued, after TOOL_WAIT seconds it is closed where they stand and they move
        // on. A lone tool still running keeps waiting for the next free spot (it is all they have to show).
        if (a.kind === 'tool') {
          if (a.waitFrom == null) a.waitFrom = this.time;
          const newer = a.result || w.queue.some((q) => q.kind === 'tool' || q.kind === 'deliver');
          if (newer && this.time - a.waitFrom >= TOOL_WAIT) { this.closeTool(w, a); return; }
        }
        // The room is full. Wait at the desk (walking there first if need be) and take the next spot that frees up.
        const atDesk = w.spot && w.spot.desk != null;
        // (A finished worker without a desk waits where they are: hidden outside, or on the spot they hold.)
        if ((a.kind === 'tool' || a.kind === 'deliver') && !atDesk && w.hasDesk) {
          w.queue.unshift(a);
          w.cur = { kind: 'goto', desk: true, at: a.at };
          this.beginAction(w, w.cur);
        }
        return;
      }
    }
    const t = a.target;
    if (w.spot && w.state !== 'hidden' && Math.hypot(w.x - t.x, w.y - t.y) < 4) {
      // Already standing there.
      this.hold(w, t.claim || (t === w.spot ? w.held : null));
      w.spot = t;
      a.arrived = true; a.t = 0;
      this.faceToward(w, t);
      this.arrive(w, a);
      return;
    }
    const pace = a.kind === 'exit' ? 1.1 : 1;
    if (this.plan(w, t, pace)) return;
    a.stuck += RETRY;
    if (a.stuck >= STUCK_MAX) { this.squeezes++; this.plan(w, t, pace, true); }
  }
  // A planned walk: stand until it is time to set off, then follow it exactly.
  advanceWalk(w, a, dt) {
    const wk = w.walk;
    if (this.time < wk.t0) return;
    if (!wk.started) {
      wk.started = true;
      if (w.state === 'hidden') { w.appear = 0; if (w.onReveal) { w.onReveal(); w.onReveal = null; } }
      w.state = 'walk';
      w.path = wk.pts;
    }
    const j = (this.time - wk.t0) / TICK;
    if (j >= wk.n) {
      w.x = wk.xs[wk.n]; w.y = wk.ys[wk.n];
      w.path = [];
      w.walk = null;
      w.spot = wk.exit ? { x: w.x, y: w.y, room: 'out', door: { x: 0, y: w.y }, aisle: 'U' } : wk.target;
      if (wk.exit) w.goneAt = this.time + FADE;
      a.arrived = true; a.t = 0;
      this.faceToward(w, wk.target);
      this.arrive(w, a);
      return;
    }
    const j0 = Math.floor(j), f = j - j0;
    const dx = wk.xs[j0 + 1] - wk.xs[j0], dy = wk.ys[j0 + 1] - wk.ys[j0];
    if (Math.abs(dx) > 0.05) w.dir = dx > 0 ? 1 : -1;
    if (Math.hypot(dx, dy) > 0.05) {
      let df = Math.atan2(dx, dy) - w.face;
      while (df > Math.PI) df -= Math.PI * 2;
      while (df < -Math.PI) df += Math.PI * 2;
      w.face += df * Math.min(1, dt * 14);
    }
    w.x = wk.xs[j0] + dx * f; w.y = wk.ys[j0] + dy * f;
  }
  arrive(w, a) {
    if (a.kind === 'tool' && a.station === 'dock') { w.carry = null; this.layParcel(w, a); } // the parcel they came with goes on the conveyor
    if (a.kind === 'tool') { w.state = 'work'; w.bubble = { text: a.summary, kind: 'say', until: this.time + 999 }; }
    if (a.kind === 'break' && !a.back && !a.cut) {
      w.state = 'break';
      w.carry = 'cup';
      w.bubble = { text: BREAK_SPOTS[a.target.breakSpot].say, kind: 'say', until: this.time + 2.2, breakTalk: true };
    }
    if (a.kind === 'goto') w.bubble = w.bubble && w.bubble.kind === 'say' && w.bubble.until > this.time + 500 ? null : w.bubble;
  }
}
