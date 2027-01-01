// 3D factory block (Three.js). Three factory buildings stand on one city block, each with its own FloorSim.
// The focused building is drawn in full: rooms with working machines, pneumatic tubes, a truck and the axolotl
// crew, with labels, name tags and speech bubbles as an HTML overlay projected from 3D positions. The other two
// are closed shells (city.js) whose windows, crew count and status light say what is going on inside.

import * as THREE from './vendor/three.module.js';
import { City, Shell, STATUS_COLORS } from './city.js';
import { readHarbor, harborWords, openHarbor, harborerTag, harborerYaw, HARBORER, SHIP, BERTH } from './harbor3d.js';
import { buildAxo, buildCard, setCarry, studioEnvironment, linkStudio, AXO_LOOK } from './axo3d.js';
import { createAnim, animateWorker, animateForeman, animateFrontDesk, animateHarborer, callEnv, cardCarry, cardFlight, CARD_FLY, deskCard, dressCrew, OPEN_HEADING } from './axoanim.js';
import { factoryName } from './names.js';
import { surfaceRepeat, assetMaps } from './textures.js';
import * as TX from './textures.js';
import * as DE from './decor.js';
import { setSteps } from './setdress.js';
import { bakeLight, BL_MAX, BL_PAD } from './bakelight.js';
import { LOOK } from './roomlook.js';
import * as ST from './stations.js';
import { loadInterior, InteriorMaterials } from './interior.js';
import { Post } from './post.js';
import { Still } from './still.js';
import { RoundedBoxGeometry } from './vendor/addons/geometries/RoundedBoxGeometry.js';
import * as FX from './fx.js';
import { paintPortrait } from './portrait.js';
import { drain, inSlices } from './slices.js';
import { shareShaders } from './programs.js';
import { flat } from './flat.js';
import { watched, skips } from './pace.js';
import { MARK_COLOR,
  FloorSim, W, H, UA, LA, CORRIDORS, STATIONS, ROOMS, DESKS, PROPS, FOREMAN_POS, INBOX, LOBBY_DISPENSER, LOBBY_GATE,
  PIPE_TICKETS, PIPE_SHIP, PIPE_INTAKE, MORPHS, morphOf, doorOf, deskSpot, FOOT, ease, clipText, lerp, mix, FRONT_DESK, FRONT_DESK_LOOK,
  CARD_LEAD, STAFF, foremanOf, parcelAt, parcelsSeen, shipping,
} from './sim.js';

// Sibling modules of visual round 3 are read through guards (ST.buildEngine ? ... : fallback), so a missing export never
// throws: stations.js (WS2) builds the five machine rooms, decor.js (WS3) the signage and set dressing, textures.js
// the real-size floors. interior.glb (interior.js) holds the warm rooms' furniture: it is loaded before the first
// floor is built (top-level await; app.js imports this module dynamically), and if it fails those rooms keep their
// built-in furniture.
// Polish round 4 (WS2): stations.glb (the five machine rooms) loads alongside it, so the first frame after the title
// veil already shows the final Assembly Line and Engine Room furniture (no stand-in boxes popping into models).
const [INTERIOR] = await Promise.all([loadInterior(), ST.preloadModels ? ST.preloadModels() : null]);

const S = 0.01; // floor pixels -> meters
const X = (x) => (x - W / 2) * S;
const Z = (y) => (y - H / 2) * S;
const WALL_H = 0.42;
// Where a room's label pill sits along its back wall (floor px): the middle, except the Office (west of the Foreman).
// Polish round 4 (WS2): a label no longer covers a worker standing under it (the drawn heads are taken places in
// layoutOverlay, so it steps aside).
const labelX = (key, r) => (key === 'office' ? r.x + r.w * 0.17 : r.x + r.w / 2);
const POD_CURB = 0.14; // polish round 4 (WS2): Crew Desks' south wall height (a curb), see buildRoom
const FLOOR_Y = 0.065; // where model furniture stands: the room floor slab top (0.04 + 0.03), less a hair
const PIPE_Y = 1.25;
const TAU = Math.PI * 2;
const FOREMAN_DY = -26; // floor pixels behind FOREMAN_POS: at full size his belly stops short of the desk edge
const FOREMAN_Y = 0.2; // seat height: high enough that his face clears the desk console
const LOBBY_GAP = [474, 576]; // street door: wide and tall enough for gills and a top hat
const CLEAR = FOOT.front + 1; // floor pixels kept between where a worker stands and the desk they face: just past their footprint

// The block: where each building's floor centre sits, in meters. Building 0 is on the west side with a park north
// and south of it; 1 and 2 are stacked on the east side. Every truck leaves east from its dock: building 0's runs
// down the cross street between 1 and 2, theirs run on to the ring road. TRUCK_REACH is how far past the lot edge
// a truck's nose ever gets (sim: truck.x peaks at 2.4^2 * 160 px), and the ring road lies east of that.
// Night and day grade through different curves. On Low there is no grading pass, so the curve is part of every material's
// shader, and changing renderer.toneMapping at the theme switch rebuilt all of them (57 programs, 17 s frozen on an
// integrated card). One custom curve holds both; the sign of the exposure picks (negative: AgX, the night).
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\([^}]*\}/, '') + `
vec3 CustomToneMapping( vec3 color ) { return toneMappingExposure < 0.0 ? AgXToneMapping( - color ) : NeutralToneMapping( color ); }
`;
function setTone(r, tone, exposure) { r.sceneTone = tone; r.toneMappingExposure = tone === THREE.AgXToneMapping ? -exposure : exposure; }

export const LOTS = [{ x: -11.5, z: 0 }, { x: 11.5, z: -7.8 }, { x: 11.5, z: 7.8 }];
const LOT_HALF = { x: (W / 2 + 35) * S, z: (H / 2 + 35) * S }; // the floor plus its base slab
const TRUCK_REACH = (8 + 2.4 * 2.4 * 160) * S + 1.9 - 0.35;
const BLOCK = { x0: LOTS[0].x - LOT_HALF.x - 0.7, x1: LOTS[1].x + LOT_HALF.x + 2.2, z0: LOTS[1].z - LOT_HALF.z - 0.7, z1: LOTS[2].z + LOT_HALF.z + 0.7 };
const PARKS = [-1, 1].map((s) => ({ x0: LOTS[0].x - LOT_HALF.x, x1: LOTS[0].x + LOT_HALF.x, z0: s < 0 ? BLOCK.z0 : LOTS[0].z + LOT_HALF.z + 1.1, z1: s < 0 ? LOTS[0].z - LOT_HALF.z - 1.1 : BLOCK.z1 }));
const SHELL = { w: W * S + 0.16, d: H * S + 0.16, dock: [Z(460), Z(606)], door: [Z(LOBBY_GAP[0]), Z(LOBBY_GAP[1])], truckX: X(W + 8), truckZ: Z(533) };
// CSS px at the top of the panel that belong to the controls drawn over the canvas, plus a label's height. A narrow
// panel stacks them in three rows (see `@container floor` in style.css).
// block view: where the painted horizon sits on screen, as a fraction of the panel height below its top edge (narrow
// panels stack their controls in two rows, so the sky starts lower there)
const BLOCK_HORIZON = 0.18, BLOCK_HORIZON_NARROW = 0.22;
// block view tilt from vertical searched by fit(): 0.733 to 0.908 rad = 48 to 38 degrees above the ground (polish round 3)
const BLOCK_PHI = [0.733, 0.908];
// a pointer-up counts as a click only within this much movement (px) and time (ms) of its pointer-down
const CLICK_SLOP = 5, CLICK_MS = 250;
const TOP_STRIP = 70, TOP_STRIP_NARROW = 110, NARROW_PANEL = 720;
// floor view framing: the rooms' outer extent (floor px), how much of the outer walls may be cut at the panel's sides,
// and the CSS px kept free at the top of the panel for the building chips and view controls
const ROOMS_X0 = 50, ROOMS_X1 = 1750, FIT_TOP = 86, FIT_TOP_NARROW = 128;
// Hero framing: HERO_TOP (x 0.8) is the least share of the panel height kept free above the building for the street;
// HERO_FOLLOW drives heroSlide() (spring rate, dead band and edge in m), which only has work on a fit that crops.
// polish round 3: the yaw is 22 degrees off axis (was 32), the same fixed heading axoanim turns still workers toward
const HERO_THETA = OPEN_HEADING ?? 0.38, HERO_TOP = 0.1, HERO_FOLLOW = { w: 1.1, dead: 0.35, edge: 0.25 };
// Polish round 2 (WS2): the fit is a composed diorama of the WHOLE building at a 32 degree yaw (HERO_THETA), so the
// 1.7:1 slab's screen box comes close to the squarish floor panel. Every outer wall corner (floor and wall top) and
// every room label (measured chip, at the scale the overlay will draw it) sits FIT_MARGIN px inside the panel, under
// the top controls. The canvas fills the window edge to edge.
const FIT_MARGIN = 14; // polish round 3: was 24; round 4: 14 (the whole slab is in frame again, at least 12 px in)
// tilt from vertical: 0.61 rad (55 degrees above the floor) on a squarish panel, down to 0.72 (49 degrees) on a wide one
// polish round 3: 0.66 rad (52 degrees above the floor) on a squarish panel down to 0.74 (48 degrees) on a wide one
const heroPhi = (aspect) => Math.max(0.66, Math.min(0.74, 0.66 + (aspect - 1) * 0.3));
// Polish round 3: a tighter hero fit. At a 22 degree yaw the 1.7:1 slab is much wider than the squarish floor panel, so
// the whole-building fit left half the panel to the park. Now the slab's two short ends may run past the panel's
// sides by up to FIT_CROP m (the outer rooms' far walls; every room label's anchor still sits inside the panel, the
// layout nudges its chip in), less on wider panels, which need it less. FIT_LABEL_K is the share of each room
// label's chip the fit itself keeps inside.
// Polish round 4 (WS2): no crop. The round-3 crop cut Planning Room, Shipping Dock and Engine Room at the panel
// edges; the whole slab (all ten rooms and their walls) is back in frame as one diorama, and the crew make up the
// lost size through CREW_K. scene3d.tune.crop still overrides it for experiments.
const fitCrop = () => 0;
const FIT_LABEL_K = 0;
const CREW_K = 1.5; // floor crew display scale on top of axoanim's FLOOR_SCALE (polish round 3: 1.08 on a cropped fit; round 4: 1.46, the whole-slab fit is about 30 % further off)
const COLLAR = { night: '#96706a', day: '#bb8f78' }; // the pneumatic runs: dull copper pipe laid along the floor (buildPipes)
// close-up camera (closeTilt): the tilt from vertical reached CLOSE_ZOOM x closer than the fit (0.87 rad = 50 degrees
// from vertical, 40 degrees above the floor)
const CLOSE_PHI = 0.87, CLOSE_ZOOM = 2.3, CLOSE_MIN = 0.42;
const ENV_WAIT = 20; // seconds the sky's lighting may wait for its shader (loadEnv); the studio light stands in
const DRAW_LAYER = 31; // the camera layer that picks the meshes of a warm-up draw (drawPart)
const LINK_MAX = 20; // seconds the first frame may wait for its shaders (linkFirst)
// the arrival flight on first load (startArrival): seconds, and the high block-ish pose it starts from (distance x the
// fitted one, tilt from vertical, yaw added)
const ARRIVAL = { dur: 2.2, r: 2.4, phi: 0.42, theta: -0.35 };
const FLOOR_TILT = 0.34; // tilt-shift strength on the floor view outside the slab (the block view uses 1); round 10: the band covers the whole slab
// Quality tiers (visual round 9, ART_BIBLE section 9). High is the full stack; Balanced keeps the look with quarter
// resolution AO, five glow levels, no tilt-shift on the floor, a 1024 shadow map and DPR 1; Low draws without post and
// shadows. Auto starts on Balanced on an integrated GPU (else High), steps up once after AUTO.upAfter s over AUTO.upFps
// and down one tier after AUTO.downAfter s under AUTO.downFps; it never steps up after a step down.
export const TIERS = {
  high: { post: true, shadow: 2048, dpr: 1.5, aoDiv: 2, levels: 5, floorTilt: true, label: 'High' }, // polish round 2: 5 glow levels (the tighter night glow no longer needs the 1/64 halo; two passes less)
  balanced: { blockScale: 1, post: true, shadow: 1024, dpr: 1, aoDiv: 4, levels: 5, floorTilt: false, label: 'Balanced' },
  low: { post: false, shadow: 0, dpr: 1, label: 'Low' },
};
const TIER_ORDER = ['low', 'balanced', 'high'];
const AUTO = { upFps: 55, upAfter: 4, downFps: 40, restFps: 22, downAfter: 3, grace: 1.5 };
// Dynamic resolution (High and Balanced): the post stack renders at one of these shares of the canvas resolution,
// chosen from a smoothed frame time. Polish round 1: it steps down only while the camera moves (85 % after
// DYN.downAfter s over DYN.slowMs, 72 % after DYN.deepAfter s under 24 fps) and always returns to 100 % DYN.settle s
// after the camera comes to rest (a still frame is the one people look at); a busy shift alone never lowers it.
// The grade pass sharpens (post.js CAS), so 85 % still reads crisp while moving.
const RENDER_SCALES = [1, 0.85, 0.72];
// The crew outline per theme: [colour, strength] (polish round 1, ART_BIBLE 6)
const HEAD_PUFFS = 2;
const CARRY_MAX = 24; // carried things of one kind drawn in one instanced mesh
// Crowds (polish round 1): this many standing in one room fold their name chips into one room chip
const CROWD_MIN = 4;
const CROWD_VERB = { archive: 'reading', antenna: 'searching', planning: 'testing', workbench: 'editing', engine: 'running', switchboard: 'connecting', pods: 'at their desks', lobby: 'waiting', dock: 'shipping' };
// Rooms whose crowd verb is a tool at work ("4 running"): only a worker with that tool open counts there
const CROWD_TOOL = new Set(['archive', 'antenna', 'planning', 'workbench', 'engine', 'switchboard', 'dock']);
// A worker whose name pill is gone (polish round 4, WS2): not on the floor, or fading out at the time clock.
function tagGone(w) {
  return !!(w.gone || w.state === 'hidden' || w.state === 'gone' || (w.cur && w.cur.kind === 'exit' && w.alpha < 0.98));
}
// Who a crowded room's chip counts (polish round 4, WS2): only present, visible workers standing still in it, and
// in a tool room only those with a tool open there (w.cur a tool, w.state 'work'). Done or clocking-out workers
// (doneQueued, an exit under way), walkers, and anyone the walls or furniture hide (occ over occHide) do not count,
// so "Engine Room · 4 running" never stands over two finished workers and "Crew Desks · 4 at their desks" never
// over an empty room. room: the room the worker stands in; occ: the hidden share of the head (occludedFrac).
function crowdCountable(w, room, occ, occHide) {
  if (tagGone(w) || w.doneQueued || (w.path && w.path.length) || (w.cur && w.cur.kind === 'exit')) return false;
  if (occ > occHide) return false;
  if (CROWD_TOOL.has(room)) return w.state === 'work' && !!w.cur && w.cur.kind === 'tool';
  return true;
}
// The number on a room's label (polish round 6): who you can count standing in it, whatever they are doing (it used to
// be the open tool calls, so three workers stood under a "2" and Crew Desks never had a number).
// Walkers inside the room count too (round 7 judges: a "2" over three visible people): the rule of census() in sim.js.
function headCountable(w) { return !(w.gone || w.state === 'hidden' || w.state === 'gone'); }
const CREW_OUTLINE = { night: ['#1b1730', 0.6], day: ['#6b5a48', 0.45] };
const DYN = { slowMs: 20, downAfter: 2, deepMs: 1000 / 24, deepAfter: 4, fastMs: 12, upAfter: 5, settle: 1.5 };
// A laptop GPU (Intel UHD / Iris) or a small CPU: Auto starts on Balanced there.
function integratedGPU(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
    if (/intel|uhd|iris/i.test(name)) return true;
  } catch { /* no renderer info: judge by the CPU */ }
  return (navigator.hardwareConcurrency || 4) <= 8;
}
const STATUS_TEXT = { free: 'Free', running: 'Running', waiting: 'Waiting for you', done: 'Done', failed: 'Failed' };
const ROOM_KEYS = Object.keys(ROOMS); // the night lamps flicker with the room of the same index
const smoother = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const AXES = ['x', 'y', 'z'];

// Night is a lit miniature at blue hour (docs/ART_BIBLE.md): a cool indigo sky fill and a pale moon outside, warm
// tungsten lamps inside every room (the room light, see roomLight()), cream plaster walls, one wood, soft per-room
// floor tints. Day is the same scene on a sunny afternoon: a warm sun from the west-south-west with crisp soft
// shadows, a pale blue-grey haze (fog) that is never the ground's cream. `post` is the high quality grade (post.js).
const THEMES = {
  night: {
    fog: '#262046', ground: '#24222f', base: '#2a2236', aisle: '#5c5066', floorGlow: '#3e2e24', edgeLine: '#f3e9d6', edgeA: 0.1, line: '#e2bd6a', floorBase: '#d9cbb8', roomTint: 0.27,
    wall: '#7d7594', wallTop: '#aba2bd', capTint: 0.5, furniture: '#7a7390', furnitureHi: '#918aa6', screen: '#0b0d16', metal: '#9a9cb4', wood: '#9a6e4b',
    hemiSky: '#8e9ad8', hemiGround: '#17142a', hemi: 0.5, env: 0.36, sun: '#a9b3ec', sunI: 1.1,
    lampI: 4.5, hall: 0.95, fill: 0.8, sunIn: 0.6, crew: 0.2, pool: 0.05, poolRest: '#ffc98a', bulb: 3.2, shade: 1.1,
    window: '#ffcf7a', windowI: 1.6, exposure: 1.02, fogNear: 30, fogFar: 82, contact: 0.62,
    tone: THREE.AgXToneMapping,
    // polish round 2: crisp night (Townscaper at night): a small indigo lift, an S-curve about a low pivot, less and
    // tighter glow, a touch more colour, so the shadows go deep indigo-black and the lamp pools stay warm
    // polish round 7: lift 0.1 -> 0.28 with post.js's soft toe, so streets and pavements read as dark slate, not black
    post: { bloom: [0.4, 0.45, 1.0], lift: 0.28, warm: 0.55, ao: 1.0, sat: 1.12, contrast: 1.38, pivot: 0.45, vignette: 0.15 },
    // polish round 2 integration: the block view eases toward a softer blue-hour grade (the crisp floor grade left
    // the postcard under its 35 to 45 night level); blended by the block tilt-shift amount in updateTilt()
    blockPost: { lift: 0.28, contrast: 1.32, exposure: 0.75 }, // polish round 7: 45 mean on the 3D panel in rush hour (target 35 to 45), for the brighter town (round 6: 0.4 / 1.08 / 1)
  },
  day: {
    fog: '#aebfd2', ground: '#c8bfae', base: '#d6ccba', aisle: '#e4dccc', floorGlow: '#000000', edgeLine: '#fffaf0', edgeA: 0.1, line: '#b8902f', floorBase: '#e6dccb', roomTint: 0.22,
    wall: '#e2d3c0', wallTop: '#f4e9d8', capTint: 0.38, furniture: '#cfc4b0', furnitureHi: '#ddd3c1', screen: '#2a2d3a', metal: '#b4b8c8', wood: '#b88d63',
    hemiSky: '#e4ecf8', hemiGround: '#b9ad96', hemi: 0.7, env: 0.34, sun: '#fff1d6', sunI: 2.7,
    lampI: 0.85, hall: 1, fill: 1.3, sunIn: 1, crew: 0.1, pool: 0.02, poolRest: '#fff1cf', bulb: 0.8, shade: 0.35,
    window: '#cfe6ff', windowI: 0.35, exposure: 0.97, fogNear: 36, fogFar: 95, contact: 0.32,
    tone: THREE.NeutralToneMapping,
    post: { bloom: [0.22, 0.4, 1.7], lift: 0.0, warm: 0.3, ao: 1.0, sat: 1.0, contrast: 1.04, vignette: 0.12 },
    blockPost: { lift: 0.0, contrast: 1.12, exposure: 1.05 }, // round 12: a clear morning after the rain over the town
  },
};
// Poly Haven CC0 skies (see public/assets/env/LICENSE.txt), tone mapped to small jpgs, used only as soft fill and
// reflections (the visible sky is skyline.js's painted backdrop). studioEnvironment() stands in until they load, or if they fail.
const ENV_FILES = { night: 'assets/env/night_kloppenheim_02.jpg', day: 'assets/env/day_kloofendal_48d.jpg' };

// Surface texture per themed material: [kind, repeats per meter, bump]. Floors and walls use meter-based UVs.
const TM_TEX = {
  base: ['concrete', 0.45, 0.25], aisle: ['concrete', 0.7, 0.5],
  wall: ['plaster', 0.5, 0.1], wallTop: ['satin', 1.5, 0], furniture: ['satin', 1.2, 0], furnitureHi: ['satin', 1.2, 0],
  metal: ['brushed', 2, 0], wood: ['planks', 0.9, 0.8],
};
// Floors per room: textures.js floorMaps() (real-size photo maps); without it wood rooms use the photo wood and the
// rest soft procedural tile or concrete.
const ROOM_FLOOR = { archive: 'wood', office: 'herringbone', lobby: 'terrazzo', planning: 'wood', pods: 'wood', switchboard: 'tile', dock: 'concrete', workbench: 'concrete', engine: 'tile', antenna: 'tile' };
// One warm sconce per room, on the inside of a wall top, clear of doors and of everything tall against the walls:
// [wall (n/s/e/w), position along that wall 0..1]. Its light (roomLight) sits a little inside the room from it.
const SCONCE = { archive: ['s', 0.8], office: ['s', 0.22], antenna: ['s', 0.22], lobby: ['s', 0.3], pods: ['s', 0.12], switchboard: ['s', 0.5], dock: ['s', 0.55], planning: ['s', 0.25], workbench: ['s', 0.25], engine: ['s', 0.75] };

// Unit box whose UVs are scaled by the face size, so textures keep a fixed size in meters on any box.
const boxUVCache = new Map();
function boxUV(w, h, d) {
  const key = w.toFixed(3) + ',' + h.toFixed(3) + ',' + d.toFixed(3);
  let g = boxUVCache.get(key);
  if (g) return g;
  g = new THREE.BoxGeometry(1, 1, 1);
  const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]); }
  boxUVCache.set(key, g);
  return g;
}

// r187 frustum-culls an InstancedMesh by the bounding sphere of its instances, computed once: call this after its
// matrices are set. Every instance counts, so a mesh whose `count` grows later (sticky notes) stays covered.
function cullable(m) {
  const n = m.count;
  m.count = m.instanceMatrix.count;
  m.computeBoundingSphere();
  m.count = n;
  m.frustumCulled = true;
  return m;
}

// ---------- shared geometry + materials ----------
const G = {
  sphere: new THREE.SphereGeometry(1, 22, 16),
  ball: new THREE.SphereGeometry(1, 12, 9),
  knob: new THREE.SphereGeometry(1, 10, 3, 0, TAU, 0, Math.PI / 2), // the rounded end of a wall rail (top half only)
  rail: new THREE.CylinderGeometry(1, 1, 1, 10, 1, true), // a wall-top rail: open (its ends are knobs)
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cyl6: new THREE.CylinderGeometry(1, 1, 1, 6),
  cone: new THREE.ConeGeometry(1, 1, 14),
  box: new THREE.BoxGeometry(1, 1, 1),
  dome: new THREE.SphereGeometry(1, 18, 10, 0, TAU, 0, Math.PI / 2),
  smile: new THREE.TorusGeometry(1, 0.16, 6, 16, Math.PI),
  torus: new THREE.TorusGeometry(1, 0.08, 8, 28),
  ring: new THREE.RingGeometry(0.82, 1, 40),
  disc: new THREE.CircleGeometry(1, 40),
  plane: new THREE.PlaneGeometry(1, 1),
};
G.ring.rotateX(-Math.PI / 2);
G.disc.rotateX(-Math.PI / 2);

// ---------- room light ----------
// Every room is a little film set: the light of all its lamps, screens and open doors, and the shade along its walls and
// behind its furniture, is baked once into one small picture of the floor (bakelight.js, from the plan in roomlook.js).
// Every material on the open floor (furniture, walls, floors, crew) reads it at its own spot: three texture reads instead
// of the old loop over ten lamps. The two extra reads are the slope of the light, which tells where the lamp stands, so
// round things are lit from their lamp's side. uRLPos: world position + strength of each room (it breathes, and rises
// when the room is busy); uRLRect: world centre x/z + half size x/z of the room.
// still.js: this object (and all below it) moves by itself, so it is never part of the kept picture
const live = (o) => { if (o) o.userData.live = true; return o; };
const REACH = 2; // m round a figure's feet that hold all of it, hat, tools, the explorer's lamp beam (1.9) and the Foreman's size included (still.js leaves out who is off the screen)
const figure = (root) => { root.userData.reach = REACH; return live(root); };
const RL_N = 10;
const RL = {
  uRLPos: { value: Array.from({ length: RL_N }, () => new THREE.Vector4()) },
  uRLRect: { value: Array.from({ length: RL_N }, () => new THREE.Vector4(0, 0, -1, -1)) },
  uRLColor: { value: new THREE.Color(1, 1, 1) }, // master switch of all this light: still.js takes one picture with it black
  uBL: { value: null }, // the baked light: rgb = sqrt(light / BL_MAX), a = how open the floor is
  uBLRect: { value: new THREE.Vector4(0, 0, 1, 1) }, // world x/z of its corner, 1 / size
  uBLK: { value: new THREE.Vector4(1, 1, 1, 0) }, // corridor strength, sky fill indoors, sun indoors, the crew's own light
};
function bakedLight() {
  if (RL.uBL.value) return;
  const b = bakeLight(), t = new THREE.DataTexture(b.data, b.w, b.h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  RL.uBL.value = t;
  RL.uBLRect.value.z = 1 / ((W + 2 * BL_PAD) * S); RL.uBLRect.value.w = 1 / ((H + 2 * BL_PAD) * S);
}
function roomLit(m) {
  if (!m || !m.isMeshStandardMaterial || m.userData.roomLit) return m;
  m.userData.roomLit = true;
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    Object.assign(sh.uniforms, RL);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 vRLW;
      varying float vRLK;
      uniform vec4 uRLPos[ ${RL_N} ];
      uniform vec4 uRLRect[ ${RL_N} ];
      uniform vec4 uBLK;`).replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 rlw = vec4( transformed, 1.0 );
        #ifdef USE_BATCHING
          rlw = batchingMatrix * rlw;
        #endif
        #ifdef USE_INSTANCING
          rlw = instanceMatrix * rlw;
        #endif
        vRLW = ( modelMatrix * rlw ).xyz;
        vRLK = uBLK.x;
        for ( int i = 0; i < ${RL_N}; i ++ ) {
          vec2 q = abs( vRLW.xz - uRLRect[ i ].xy ) - uRLRect[ i ].zw;
          if ( max( q.x, q.y ) < 0.02 ) { vRLK = uRLPos[ i ].w; break; }
        }
      }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRLW;
      varying float vRLK;
      uniform vec4 uRLRect[ ${RL_N} ];
      uniform sampler2D uBL;
      uniform vec4 uBLRect;
      uniform vec3 uRLColor;
      uniform vec4 uBLK;`).replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        vec3 rlN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
        // a hand's width out of the surface, so the two sides of a wall read their own room
        vec2 rlP = ( vRLW.xz + rlN.xz * 0.09 - uBLRect.xy ) * uBLRect.zw;
        vec4 bl = texture2D( uBL, rlP );
        vec3 blE = bl.rgb * bl.rgb * ${BL_MAX.toFixed(1)};
        float blS = dot( bl.rgb, vec3( 0.4, 0.4, 0.2 ) );
        float blX = dot( texture2D( uBL, rlP + vec2( 0.16, 0.0 ) * uBLRect.zw ).rgb, vec3( 0.4, 0.4, 0.2 ) ) - blS;
        float blZ = dot( texture2D( uBL, rlP + vec2( 0.0, 0.16 ) * uBLRect.zw ).rgb, vec3( 0.4, 0.4, 0.2 ) ) - blS;
        vec3 blL = normalize( vec3( blX, 0.05 + blS * 0.06, blZ ) );
        float blD = 0.4 + 0.6 * clamp( dot( rlN, blL ), 0.0, 1.0 );
        float blO = mix( bl.a, 1.0, smoothstep( 0.03, 0.36, vRLW.y - 0.05 ) );
        float blIn = step( 0.0005, blE.r + blE.g + blE.b );
        reflectedLight.directDiffuse *= mix( 1.0, uBLK.z * mix( 1.0, blO, 0.35 ), blIn );
        reflectedLight.directSpecular *= mix( 1.0, uBLK.z, blIn );
        reflectedLight.indirectDiffuse *= mix( 1.0, uBLK.y * blO, blIn );
        reflectedLight.indirectSpecular *= mix( 1.0, blO, blIn );
        #ifdef CREW_LIT
          blE = mix( blE, vec3( dot( blE, vec3( 0.33 ) ) ), 0.35 ) * 0.64 + uBLK.w; blE /= 1.0 + 0.24 * blE; // eases off under a key lamp, so pale skin and the tiara keep their shape
          blO = 1.0;
        #endif
        reflectedLight.directDiffuse += uRLColor * vRLK * blD * blO * blE * BRDF_Lambert( material.diffuseColor );
      }`);
  };
  m.customProgramCacheKey = function () { return prevKey.call(this) + '|roomlight'; };
  m.needsUpdate = true;
  return m;
}
// The crew keep some light of their own, so a worker in a dark corner still is the brightest thing there.
function crewLit(m) {
  if (m && m.isMeshStandardMaterial && !(m.defines && m.defines.CREW_LIT)) { m.defines = { ...m.defines, CREW_LIT: '' }; m.needsUpdate = true; }
  return roomLit(m);
}

const matCache = new Map();
function mat(color, o = {}) {
  const key = color + JSON.stringify(o);
  let m = matCache.get(key);
  if (!m) {
    m = roomLit(new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.78, metalness: o.metal ?? 0, emissive: o.emissive || '#000000', emissiveIntensity: o.ei ?? 1, transparent: !!o.opacity, opacity: o.opacity ?? 1, flatShading: !!o.flat }));
    m.userData.cached = true; // a plain colour material: bakeColours() may fold it into a shared vertex-colour draw
    matCache.set(key, m);
  }
  return m;
}
const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o.opacity ?? 1, depthWrite: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, side: o.double ? THREE.DoubleSide : THREE.FrontSide, forceSinglePass: !!o.add });

// Rounded slab: w x d footprint (meters), h tall, bottom at y=0. The top and bottom edges are bevelled too, so a
// desk top or floor plate catches a soft highlight on its rim instead of ending in a razor edge.
const slabCache = new Map();
function slabGeo(w, h, d, r) {
  const key = [w, h, d, r].map((v) => v.toFixed(3)).join();
  if (slabCache.has(key)) return slabCache.get(key);
  const bs = Math.max(0.002, Math.min(0.02, h * 0.42, w * 0.1, d * 0.1));
  const iw = w - 2 * bs, id = d - 2 * bs;
  r = Math.max(0.004, Math.min(r - bs, iw / 2 - 0.001, id / 2 - 0.001));
  const s = new THREE.Shape();
  const x0 = -iw / 2, z0 = -id / 2;
  s.moveTo(x0 + r, z0);
  s.lineTo(x0 + iw - r, z0); s.quadraticCurveTo(x0 + iw, z0, x0 + iw, z0 + r);
  s.lineTo(x0 + iw, z0 + id - r); s.quadraticCurveTo(x0 + iw, z0 + id, x0 + iw - r, z0 + id);
  s.lineTo(x0 + r, z0 + id); s.quadraticCurveTo(x0, z0 + id, x0, z0 + id - r);
  s.lineTo(x0, z0 + r); s.quadraticCurveTo(x0, z0, x0 + r, z0);
  const depth = Math.max(0.0005, h - 2 * bs);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bs, bevelSize: bs, bevelSegments: 2, curveSegments: 5 });
  g.rotateX(Math.PI / 2);
  g.translate(0, depth + bs, 0);
  slabCache.set(key, g);
  return g;
}

// Bevelled box (RoundedBoxGeometry) at its real size, centred on the origin, with UVs scaled by each face's size so
// textures keep a fixed size in meters (like boxUV). Every box a worker can stand next to uses one (ART_BIBLE 5).
const rboxCache = new Map();
function rboxGeo(w, h, d, r, seg = 1, meterUV = true) {
  const key = [w, h, d, r].map((v) => v.toFixed(3)).join() + ':' + seg + (meterUV ? 'm' : '');
  let g = rboxCache.get(key);
  if (g) return g;
  g = new RoundedBoxGeometry(w, h, d, seg, r);
  rboxCache.set(key, g);
  if (!meterUV) return g;
  const uv = g.attributes.uv, n = uv.count / 6, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < n; k++) { const i = f * n + k; uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]); }
  return g;
}
const bevelOf = (w, h, d) => Math.min(0.03, Math.min(w, h, d) * 0.3);

// Soft rounded-rectangle shadow for contact decals under furniture (white; the material colour darkens).
let contactT = null;
function contactTex() {
  if (contactT) return contactT;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.filter = 'blur(14px)';
  g.fillStyle = '#fff';
  g.beginPath(); g.roundRect(30, 30, 68, 68, 16); g.fill();
  contactT = new THREE.CanvasTexture(c);
  return contactT;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}

// Soft radial falloff for the light pools under the lamps (white; the material color tints it).
let glowT = null;
function glowTex() {
  if (glowT) return glowT;
  glowT = canvasTex(256, 256, (g) => {
    const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.72)'); r.addColorStop(0.55, 'rgba(255,255,255,0.28)'); r.addColorStop(0.8, 'rgba(255,255,255,0.07)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  });
  return glowT;
}

// What the office windows look out on (visual round 12): a painted flat in the town's own shapes. At night a warm horizon
// under an indigo sky, a low moon and rounded roofs with a few lit panes; by day the same town, pale and hazy.
function officeWindow(day) {
  const map = canvasTex(768, 282, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    for (const [o, c] of day ? [[0, '#8fbce0'], [0.7, '#d5e6ee'], [1, '#f2ead9']] : [[0, '#1c1a42'], [0.5, '#4a3a70'], [0.82, '#b56f78'], [1, '#e8a27a']]) sky.addColorStop(o, c);
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    const r = mulberry(11);
    if (!day) { g.fillStyle = 'rgba(255,244,224,.8)'; for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(r() * w, r() * h * 0.42, 0.8 + r() * 1.1, 0, 7); g.fill(); } }
    g.fillStyle = day ? 'rgba(255,255,255,.85)' : '#ffe9c4';
    if (day) for (const [x, y, k] of [[180, 62, 1], [520, 44, 0.8]]) for (const [dx, q] of [[-34, 15], [-8, 24], [22, 19], [44, 12]]) { g.beginPath(); g.ellipse(x + dx * k, y - q * k * 0.3, q * k * 1.5, q * k, 0, 0, 7); g.fill(); }
    else { g.beginPath(); g.arc(590, 66, 25, 0, 7); g.fill(); }
    const rows = day ? [['#b3c9d6', 118], ['#94acc0', 84], ['#76899f', 50]] : [['#7a5680', 118], ['#4d3b68', 84], ['#2a2348', 50]];
    rows.forEach(([c, top], n) => {
      for (let x = -20 - n * 17; x < w; ) {
        const bw = 84 + r() * 70, bh = top + r() * 52, y = h - bh, kind = Math.floor(r() * 3);
        g.fillStyle = c; g.beginPath();
        if (kind === 0) { g.moveTo(x, h); g.lineTo(x, y + 16); g.lineTo(x + bw / 2, y - 6); g.lineTo(x + bw, y + 16); g.lineTo(x + bw, h); } else g.roundRect(x, y, bw, bh + 20, kind === 1 ? 8 : [bw / 2, bw / 2, 0, 0]);
        g.fill();
        for (let wy = y + 30; wy < h - 14; wy += 34) for (let wx = x + 14; wx < x + bw - 22; wx += 27) if (r() < (day ? 0.4 : 0.32)) { g.fillStyle = day ? 'rgba(255,255,255,.28)' : ['#ffcf8a', '#ffb870', '#ffe3b0'][Math.floor(r() * 3)]; g.globalAlpha = day ? 1 : 0.45 + n * 0.25; g.beginPath(); g.roundRect(wx, wy, 13, 18, 4); g.fill(); g.globalAlpha = 1; }
        x += bw + 2 + r() * 7;
      }
    });
  });
  return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', roughness: 0.4 });
}
function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function add(parent, geo, material, x, y, z, s) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (s) Array.isArray(s) ? m.scale.set(s[0], s[1], s[2]) : m.scale.setScalar(s);
  parent.add(m);
  return m;
}

// Fixed colors the floor animates between every frame, parsed once (Color.set on a string is a regex parse).
const LAMP = {
  gold: new THREE.Color('#ffc65c'), cyan: new THREE.Color('#7ad3e8'), off: new THREE.Color('#16242c'),
  green: new THREE.Color('#7fe0b0'), ledOff: new THREE.Color('#10241a'),
  screenGold: new THREE.Color('#e2bd6a'), screenBlue: new THREE.Color('#8fb3ff'),
};
const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

// Calls fn whenever window.devicePixelRatio changes (the window moved to another screen, or the OS scale changed).
// A ResizeObserver on the panel misses that when the CSS size stays the same.
export function watchPixelRatio(fn) {
  if (typeof matchMedia !== 'function') return;
  const watch = () => {
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    if (!mq || !mq.addEventListener) return;
    mq.addEventListener('change', () => { fn(); watch(); }, { once: true });
  };
  watch();
}

// ---------- one building's simulation ----------
// sim.js stays as it is: this only forwards the hooks a renderer cares about to the scene, tagged with the
// building's index. The scene draws effects for the building it is showing and ignores the rest.
class BuildingSim extends FloorSim {
  constructor(view, index, opts) {
    super(opts);
    this.view = view;
    this.index = index;
  }
  reset() { super.reset(); if (this.view) this.view.simReset(this.index); }
  spawn(w) { super.spawn(w); this.view.simSpawn(this.index, w); }
  onWorkerGone(w) { this.view.simGone(this.index, w); }
  burst(x, y, kind, n, h = 30) { if (!this.instant) this.view.simBurst(this.index, x, y, kind, n, h); }
  emitAmbient(dt) { this.view.simAmbient(this, dt); }
}

// ---------- scene ----------
export class Scene3D {
  constructor(canvas, overlay, opts = {}) {
    this.opts = opts;
    this.canvas = canvas;
    this.overlay = overlay;
    this.themeName = 'night';
    this.T = THEMES.night;
    this.active = true;
    // opts.quality: 'auto' | 'high' | 'balanced' | 'low' (old saves: 'high' / 'low' / 'auto'). this.quality is the tier
    // being drawn; this.auto says the tier is Auto's to change.
    const q0 = TIERS[opts.quality] ? opts.quality : 'auto';
    this.auto = q0 === 'auto';
    this.quality = this.auto ? 'high' : q0; // settled below, once the renderer can say which GPU this is
    this.renderScale = 1;
    this.dyn = { i: 0, ema: 0, slow: 0, fast: 0, hold: 0 };
    this.autoState = { ema: 0, up: 0, down: 0, steppedUp: false, steppedDown: false, hold: AUTO.grace };
    // view state the app reads and writes as plain properties
    this.selected = null;
    this.hover = null;
    this.followMode = false;
    this.focus = 0; // the building the app asked for
    this.shown = 0; // the building whose floor is laid out right now (trails focus by the moment the old lid closes)
    this.blockView = false;
    this.hoverBuilding = -1;
    this.info = LOTS.map(() => ({ status: 'free', title: '' }));
    this.lift = LOTS.map((_, i) => (i === 0 ? 1 : 0)); // per building: 0 = closed shell, 1 = opened up
    this.vises = LOTS.map(() => new Map()); // per building: worker id -> { parts, tag, bubble }
    this.sims = LOTS.map((_, i) => new BuildingSim(this, i, opts));
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    // polish round 5: reading every new program's log blocks the page until the driver has linked it (1.5 s of the
    // first shift's opening on ANGLE); ?debug turns the shader checks back on
    this.renderer.debug.checkShaderErrors = /[?&]debug\b/.test(location.search);
    this.renderer.toneMapping = THREE.CustomToneMapping; // both themes' curves in one shader, see setTone()
    if (this.auto) this.quality = integratedGPU(this.renderer) ? 'balanced' : 'high';
    this.renderer.shadowMap.enabled = !!TIERS[this.quality].shadow;
    this.sizeCanvas(); // now, while the graphics process has nothing to do: behind a queue of shaders it took 0.3 s
    // textures.js (WS3): Balanced drops normal maps, Low roughness maps too. It applies to maps made after the call, so
    // the starting tier decides it for this page (a later step keeps the maps it has)
    TX.setTextureDetail?.(this.quality);
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // nothing that moves casts (the crew have blob shadows): the map is drawn only when the sun's frame changes or a
    // lid moves (shadowDirty, see render())
    this.renderer.shadowMap.autoUpdate = false;
    // the post stack draws several times per frame: the perf readout counts the whole frame (reset in render())
    this.renderer.info.autoReset = false;
    this.scene = new THREE.Scene();
    // everything of the open floor hangs off this group, which sits on the shown building's lot. It is only ever
    // translated, so headings inside it (crew facing, head turns) are the simulation's own, whatever the camera does
    this.floor = new THREE.Group();
    this.scene.add(this.floor);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 260);
    this.cam = { target: new THREE.Vector3(0, 0, 0.35), r: 16, theta: 0, phi: 0.9, t: { target: new THREE.Vector3(0, 0, 0.35), r: 16, theta: 0, phi: 0.9 }, fitted: true, flight: null };
    this.tmpV = new THREE.Vector3();
    this.tmpV2 = new THREE.Vector3();
    this.tmpV2D = new THREE.Vector2();
    this.anim = {}; // animated props
    this.floaterEls = new WeakMap();
    this.capsuleMeshes = new Map();
    if (THEMES[opts.theme]) { this.themeName = opts.theme; this.T = THEMES[opts.theme]; }

    if (!opts.sliced) drain(this.build());
  }
  // The same floor, built a few milliseconds at a time: the page answers meanwhile (built in one go it froze for 3 to 6 s).
  static async open(canvas, overlay, opts = {}) {
    const s = new Scene3D(canvas, overlay, { ...opts, sliced: true });
    await inSlices(s.build());
    return s;
  }
  // Everything the first frame needs, then the frame loop. Each yield is a place to pause (slices.js).
  *build() {
    const canvas = this.canvas;
    yield* this.buildLights();
    yield;
    yield* this.buildWorld();
    yield;
    // sprite particles (fx.js): one additive system for glows, sparks and twinkles, one normal for paper, steam
    // and confetti; 1600 at most between them, two draws
    if (FX.Particles) {
      this.sparks = new FX.Particles(900, true);
      this.bits = new FX.Particles(700, false);
      this.floor.add(this.sparks.points, this.bits.points);
      if (this.quality === 'low') this.sparks.keep = this.bits.keep = 0.5;
    }
    this.sun.shadow.mapSize.setScalar(TIERS[this.quality].shadow || 1024);
    this.seatForeman();
    yield;
    this.buildFrontDeskClerk();
    this.buildHarborer();
    yield;
    this.warmCrew();
    yield;
    this.buildArcs();
    this.buildOverlay();
    yield;
    this.setupPost();
    yield;
    this.city.skyline.texture(this.themeName); // painted ahead: applyTheme() then only hands it out
    yield;
    this.applyTheme();
    yield;
    this.placeFloor();
    this.resize();
    this.fit(true);
    shareShaders(this.scene);
    // the arrival flight: the camera waits at its start pose until the third drawn frame (the first ones compile
    // the shaders), then flies; see startArrival
    this.warmK = 1;
    this.arrivalPending = REDUCED_MOTION ? 0 : 1;
    if (this.arrivalPending) this.prepArrival();
    this.bindInput();
    this.shadowDirty = 3;

    this.last = performance.now();
    const loop = (now) => {
      // a window nobody is in, or that nobody has touched for a while, draws 30 frames a second (pace.js)
      this.paced = !watched(now);
      this.away = !document.hasFocus();
      if (skips(this.paced, now, this.last)) { requestAnimationFrame(loop); return; }
      // never negative: after a long task the first frame's timestamp can lie before the moment `last` was taken
      const realDt = (now - this.last) / 1000;
      const rawDt = Math.max(0, Math.min(0.05, realDt));
      this.last = now;
      // all three floors keep running, looked at or not (a hidden tab gets no frames at all; when it comes back,
      // each sim's catch-up stepping replays the missed time quietly)
      for (const sim of this.sims) sim.update(rawDt * sim.speed);
      if (!document.hidden && !(this.active && !this.linked && this.linkFirst())) {
        if (this.arrivalPending) { if (!this.active) this.endArrival(); else if (++this.arrivalPending > 3) this.startArrival(); }
        this.updateCamera(rawDt);
        // the perf check gets the real frame time: a stall (shader compile, a hidden tab coming back) is skipped there
        if (this.active) { this.render(rawDt); this.drawn = (this.drawn || 0) + 1; this.watchPerf(realDt); }
        else this.post?.still?.rest(); // the blueprint is up: the kept picture's memory goes back
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    // a hidden tab is not a slow machine: restart the frame-time windows when it comes back
    // (and the kept picture is taken afresh then: a hidden tab holds none of its memory)
    document.addEventListener('visibilitychange', () => { this.dyn.hold = 1; this.autoState.hold = AUTO.grace; if (document.hidden) this.post?.still?.rest(); });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    watchPixelRatio(() => this.resize()); // a move to a screen with another scale does not change the panel's size
    // After a lost and restored GL context three.js re-uploads geometry and textures, but the environment map
    // lives in a render target whose pixels are gone: rebuild it, and redraw the shadow map.
    canvas.addEventListener('webglcontextrestored', () => {
      const old = this.scene.environment;
      this.pmrem = new THREE.PMREMGenerator(this.renderer); // the old one's targets went with the context
      this.scene.environment = studioEnvironment(this.renderer, undefined, undefined, this.pmrem);
      if (old && old.dispose) old.dispose();
      this.city?.restoreContext?.();
      this.post?.still?.free();
      this.shadowDirty = 3;
    });
  }

  // The simulation behind the floor that is laid out, and its crew visuals.
  get sim() { return this.sims[this.shown]; }
  get vis() { return this.vises[this.shown]; }
  // Where that floor's centre is in the world.
  get ox() { return LOTS[this.shown].x; }
  get oz() { return LOTS[this.shown].z; }
  // What the floor renderer reads, straight from that simulation.
  get workers() { return this.sim.workers; }
  get time() { return this.sim.time; }
  get speed() { return this.sim.speed; }
  get foreman() { return this.sim.foreman; }
  get frontDesk() { return this.sim.frontDesk; }
  get truck() { return this.sim.truck; }
  get stationLight() { return this.sim.stationLight; }
  get occupancy() { return this.sim.occupancy; }
  get capsules() { return this.sim.capsules; }
  get handoffs() { return this.sim.handoffs; }
  get floaters() { return this.sim.floaters; }
  get inboxCount() { return this.sim.inboxCount; }
  get stickies() { return this.sim.stickies; }

  // ---------- setup ----------
  *buildLights() {
    this.hemi = new THREE.HemisphereLight('#ffffff', '#222222', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 1);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -12; sc.right = 12; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 40;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 1.1; // polish round 6: 2.5 spread the filter's noise into a wide stippled band
    // only static things cast (the crew have blob shadows), so the map is redrawn on demand, not every frame
    this.sun.shadow.autoUpdate = false;
    this.shadowDirty = 3;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    // one generator for the studio light and every sky (loadEnv): a second one built the same shaders again (round 8)
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    yield linkStudio(this.renderer, this.pmrem);
    this.studioEnv = studioEnvironment(this.renderer, undefined, undefined, this.pmrem);
    this.scene.environment = this.studioEnv;
    this.envs = {};
    this.scene.fog = new THREE.Fog('#000000', 30, 70);
  }
  // The theme's sky as a prefiltered environment (soft fill + reflections). Loaded once per theme, on first use.
  loadEnv(name) {
    if (this.envs[name]) { this.scene.environment = this.envs[name]; return; }
    if (this.envs[name] === null) return; // loading, or failed: the studio environment stays
    this.envs[name] = null;
    // Round 8: its shader starts linking now, while the picture downloads, and is used once linked (ENV_WAIT s at most):
    // built on the spot it froze the page for 3 to 4 s on a laptop, right as people first reached for a button.
    const r = this.renderer, pm = this.pmrem, prev = r.getRenderTarget(), rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    try { r.setRenderTarget(rt); pm.compileEquirectangularShader(); } catch { /* built at its first use instead */ } finally { r.setRenderTarget(prev); rt.dispose(); }
    // the whole queue, not only its own shader: a draw with a new one waits for everything the driver still has to build
    const linked = () => { try { return (this.linked || this.queueDone || !this.active) && r.info.programs.every((p) => !p.isReady || p.isReady()); } catch { return true; } };
    let lit;
    this.envLit = new Promise((res) => { lit = res; });
    new THREE.TextureLoader().load(ENV_FILES[name], (t) => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      const t0 = performance.now(), use = () => {
        if (this.disposed) { t.dispose(); return; }
        if (!linked() && performance.now() - t0 < ENV_WAIT * 1000) { setTimeout(use, 60); return; }
        this.envs[name] = this.pmrem.fromEquirectangular(t).texture;
        t.dispose();
        if (this.themeName === name) this.scene.environment = this.envs[name];
        lit();
      };
      use();
    }, undefined, () => lit());
  }

  // Themed materials are shared so a theme switch is just a recolor.
  tm(key) {
    this.themed = this.themed || {};
    if (!this.themed[key]) {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
      const t = TM_TEX[key];
      if (t) { const s = surfaceRepeat(t[0], t[1]); Object.assign(m, { map: s.map, roughnessMap: s.roughnessMap }); if (t[2]) Object.assign(m, { bumpMap: s.bumpMap, bumpScale: t[2] }); m.userData.boost = 1.22; }
      // cream plaster: a whisper of real trowel relief (ambientCG normal map, very low strength)
      if (key === 'wall') { m.normalMap = assetMaps('plaster', 0.5).normalMap; m.normalScale = new THREE.Vector2(0.25, 0.25); m.shadowSide = THREE.DoubleSide; }
      roomLit(m);
      this.themed[key] = m;
    }
    return this.themed[key];
  }

  B(w, h, d, material, xpx, ypx, elev = 0, o = {}) {
    // o.r: rounded-plan slab; o.sharp (or anything thinner than 1.2 cm): plain box; otherwise a bevelled box
    const bevel = o.bevel ?? bevelOf(w, h, d);
    const plain = !o.r && (o.sharp || Math.min(w, h, d) < 0.012);
    const m = new THREE.Mesh(o.r ? slabGeo(w, h, d, o.r) : plain ? (material.map ? boxUV(w, h, d) : G.box) : rboxGeo(w, h, d, bevel, o.seg || 1, !!(material.map || material.normalMap)), material);
    if (plain) { m.scale.set(w, h, d); m.position.set(X(xpx), elev + h / 2, Z(ypx)); } else if (o.r) m.position.set(X(xpx), elev, Z(ypx)); else m.position.set(X(xpx), elev + h / 2, Z(ypx));
    if (o.rotY) m.rotation.y = o.rotY;
    m.castShadow = o.cast !== false;
    m.receiveShadow = true;
    (o.parent || this.world).add(m);
    return m;
  }
  C(rad, h, material, xpx, ypx, elev = 0, o = {}) {
    const m = new THREE.Mesh(o.geo || G.cyl, material);
    m.scale.set(rad, h, o.radZ ?? rad);
    m.position.set(X(xpx), elev + h / 2, Z(ypx));
    m.castShadow = o.cast !== false;
    m.receiveShadow = true;
    (o.parent || this.world).add(m);
    return m;
  }

  // Place a copy of interior.glb prop `name` with its footprint centre at floor px (xpx, ypx). o: { rotY, elev (meters,
  // default the room floor), s (scale), parent, cast }. Returns its meshes (one per material, children of the world
  // so mergeStatic() bakes them), or null when the library is missing or has no such prop.
  model(name, xpx, ypx, o = {}) {
    const parts = this.lib && this.lib.get(name);
    if (!parts) return null;
    const out = [];
    for (const p of parts) {
      const m = new THREE.Mesh(p.geometry, this.imats.get(p.mat));
      m.position.set(X(xpx), o.elev ?? FLOOR_Y, Z(ypx));
      m.rotation.y = o.rotY || 0;
      if (o.s) m.scale.setScalar(o.s);
      m.castShadow = o.cast !== false && p.mat !== 'glass';
      m.receiveShadow = true;
      (o.parent || this.world).add(m);
      out.push(m);
    }
    return out;
  }

  *buildWorld() {
    const world = (this.world = new THREE.Group());
    let up; this.worldUp = new Promise((res) => { up = res; }); // stations.js merges its rooms once they all stand
    this.floor.add(world);
    // the ground belongs to the block, the base slab to the floor
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), this.tm('ground'));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.ground = ground;
    // The building envelope (visual round 9): the opened building reads as one factory, a dollhouse cutaway. Its
    // slab is a warm polished floor, clearly lighter than the street, with a low cream perimeter wall round it.
    this.B((W + 70) * S, 0.06, (H + 70) * S, this.tm('base'), W / 2, H / 2, -0.02, { r: 0.45, cast: false });
    yield;
    this.buildPerimeter();
    yield;

    // the corridors' laid tiles, inlaid lines, door sills and runners are setdress.js (visual round 12);
    // the slab only shows as the dark joints between the tiles
    bakedLight();
    yield;
    // entrance mat outside the lobby door
    this.B(0.7, 0.01, 0.64, mat('#8a6a58', { rough: 1, opacity: 0.6 }), 0, 520, 0.04, { r: 0.12, cast: false });

    // rooms (the warm rooms place interior.glb props through model(); see interior.js)
    this.lib = INTERIOR;
    this.imats = INTERIOR ? new InteriorMaterials(this) : null;
    this.roomMats = {};
    this.pools = {};
    this.poolList = null;
    for (const key of Object.keys(ROOMS)) { this.buildRoom(key); yield; }
    this.buildPools();
    for (const part of ['Archive', 'Office', 'Radio', 'Lobby', 'Pods', 'Switchboard', 'Dock', 'Planning', 'Assembly', 'Engine', 'Pipes', 'ContactShadows']) { this['build' + part](); yield; }
    yield* this.buildOutside();
    yield;
    this.decor = DE.decorSteps ? yield* DE.decorSteps(this) : null; // decor.js (WS3): signage and set dressing
    yield;
    this.set = yield* setSteps(this); // setdress.js: tile floors, the hero of each room, lanterns, the corridor alcoves
    yield;
    // every lit material on the open floor takes the baked light
    world.traverse((o) => { if (o.material && !Array.isArray(o.material)) roomLit(o.material); });
    world.updateMatrixWorld(true);
    this.bakeColours(world);
    yield;
    yield* this.mergeStatic(world);
    yield* this.mergeStatic(this.lampGroup);
    up();
  }

  // The rooms' light pools: one instanced draw (was ten). Additive blending adds colour x opacity, so the per-room
  // strength is folded into the instance colour every frame (renderFloor).
  buildPools() {
    const list = Object.values(this.pools);
    const m = new THREE.InstancedMesh(G.disc, new THREE.MeshBasicMaterial({ map: glowTex(), color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), list.length);
    const o = new THREE.Object3D(), c = new THREE.Color('#ffc46e').multiplyScalar(0.3);
    for (const p of list) { o.position.set(p.x, 0.076, p.z); o.scale.set(p.sx, 1, p.sz); o.updateMatrix(); m.setMatrixAt(p.i, o.matrix); m.setColorAt(p.i, c); }
    m.renderOrder = 1;
    cullable(m);
    this.world.add(m);
    this.poolMesh = m;
    this.poolColor = new THREE.Color();
  }

  // A low cutaway wall round the whole slab (0.32 m, under the rooms' 0.42), in the rooms' cream plaster with the
  // same rounded cap: the street door at the lobby and the dock door stay open. Polish round 4: it casts like the room
  // walls (the open floor is never drawn in the block view), so all wall bodies merge into one draw, the caps into the cream trim's.
  buildPerimeter() {
    const x0 = -15, x1 = W + 15, y0 = -15, y1 = H + 15, h = 0.32, t = 0.08;
    const wallM = this.tm('wall'), capM = this.tm('wallTop');
    const seg = (ax, ay, bx, by) => {
      const horiz = ay === by, len = Math.hypot(bx - ax, by - ay) * S;
      if (len < 0.05) return;
      this.B(horiz ? len + t : t, h, horiz ? t : len + t, wallM, (ax + bx) / 2, (ay + by) / 2, 0.04, { bevel: 0.036, seg: 1 }); // polish round 4 (WS2): casts like the room walls, so both merge into one draw (the open floor is never drawn in the block view)
      const cap = new THREE.Mesh(G.cyl, capM);
      cap.scale.set(t * 0.55, len, t * 0.55);
      if (horiz) cap.rotation.z = Math.PI / 2; else cap.rotation.x = Math.PI / 2;
      cap.position.set(X((ax + bx) / 2), 0.04 + h - 0.01, Z((ay + by) / 2));
      cap.receiveShadow = true;
      this.world.add(cap);
      for (const [ex, ey] of [[ax, ay], [bx, by]]) add(this.world, G.knob, capM, X(ex), 0.04 + h - 0.01, Z(ey), t * 0.55).receiveShadow = true;
    };
    seg(x0, y0, x1, y0); // north
    seg(x0, y1, x1, y1); // south
    seg(x0, y0, x0, LOBBY_GAP[0]); seg(x0, LOBBY_GAP[1], x0, y1); // west, the street door into the lobby
    seg(x1, y0, x1, 456); seg(x1, 610, x1, y1); // east, the dock door
  }

  // Soft contact shadows under every piece of furniture (PROPS, the same footprints the sim walks around), one
  // instanced draw. They ground things on low quality, where there is no AO pass; on high they only deepen it a touch.
  buildContactShadows() {
    const list = PROPS.filter((p) => p.view !== '2d');
    const m = new THREE.InstancedMesh(G.plane, new THREE.MeshBasicMaterial({ map: contactTex(), color: '#120d24', transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), list.length);
    const o = new THREE.Object3D();
    o.rotation.x = -Math.PI / 2;
    list.forEach((p, i) => {
      const w = (p.x1 - p.x0) * S, d = (p.y1 - p.y0) * S;
      // the texture's rounded rect fills about half the quad, so the soft edge spreads a few cm past the footprint
      o.position.set(X((p.x0 + p.x1) / 2), 0.074, Z((p.y0 + p.y1) / 2));
      o.scale.set(w * 1.6 + 0.12, d * 1.6 + 0.12, 1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.renderOrder = 1;
    cullable(m);
    this.world.add(m);
    this.contact = m;
  }

  // Polish round 5 (WS3, draw diet): plain one-colour props (mat(): no map, no glow, opaque) that nothing keeps a
  // handle to are moved onto one shared vertex-colour material per finish (roughness, metalness, shading), their
  // colour written into the vertices, so mergeStatic() bakes dozens of single-colour props into a few draws. Anything
  // the scene keeps a reference to (this.anim, lists of screens, lamps...) may be animated and is left alone.
  bakeColours(parent) {
    const refs = new Set(), seen = new Set();
    const scan = (v, d) => {
      if (!v || typeof v !== 'object' || seen.has(v) || d > 3) return;
      seen.add(v);
      if (v.isObject3D) { refs.add(v); return; }
      if (v.isMaterial || v.isBufferGeometry || v.isTexture || ArrayBuffer.isView(v)) return;
      if (Array.isArray(v)) { for (const x of v) scan(x, d + 1); return; }
      if (v instanceof Map || v instanceof Set) { for (const x of v.values()) scan(x, d + 1); return; }
      const pr = Object.getPrototypeOf(v);
      if (pr === Object.prototype || pr === null || d === 0) for (const k of Object.keys(v)) { if (k === 'world' || k === 'floor' || k === 'scene') continue; scan(v[k], d + 1); }
    };
    scan(this, 0);
    const shared = this.bakeMats || (this.bakeMats = new Map());
    const col = new THREE.Color();
    for (const m of parent.children) {
      const M = m.material;
      if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh || m.children.length || m.userData.dyn || (refs.has(m) && !m.userData.bake) || !M || Array.isArray(M)) continue;
      if (!M.userData.cached || !M.isMeshStandardMaterial || M.transparent || M.map || M.vertexColors || M.emissive.getHex() !== 0) continue;
      const a = m.geometry.attributes;
      if (!a.position || !a.normal || !a.uv) continue;
      // finishes in three steps (satin, eggshell, matte): a few hundredths of roughness do not read at this scale
      const rough = M.roughness < 0.5 ? 0.42 : M.roughness < 0.7 ? 0.6 : 0.78, metal = M.metalness < 0.25 ? 0 : 0.5;
      const key = rough + '|' + metal + '|' + (M.flatShading ? 'f' : 's');
      let S = shared.get(key);
      if (!S) { S = roomLit(new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: rough, metalness: metal, flatShading: M.flatShading })); S.name = 'baked-colour'; shared.set(key, S); }
      const g = m.geometry.clone(), n = g.attributes.position.count, c = new Float32Array(n * 3);
      col.copy(M.color);
      for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      m.geometry = g;
      m.material = S;
    }
  }

  // Bake static meshes that share a material into one mesh each: the same picture in far fewer draw calls.
  // Anything that moves later is tagged userData.dyn (or lives in its own group) and is left alone.
  *mergeStatic(parent) {
    const groups = new Map();
    for (const m of parent.children) {
      if (!m.isMesh || m.isInstancedMesh || m.children.length || m.userData.dyn || Array.isArray(m.material)) continue;
      const a = m.geometry.attributes;
      if (!a.position || !a.normal || !a.uv) continue;
      const key = m.material.uuid + (m.castShadow ? 'c' : '-') + (m.receiveShadow ? 'r' : '-') + m.renderOrder;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      yield;
      let n = 0;
      const parts = list.map((m) => {
        m.updateMatrixWorld(true);
        const g = flat(m.geometry);
        g.applyMatrix4(m.matrix);
        n += g.attributes.position.count;
        return g;
      });
      // vertex colours (interior.glb props: tint x baked AO) come along when the material uses them
      const withColor = !!list[0].material.vertexColors;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = withColor ? new Float32Array(n * 3) : null;
      let o = 0;
      for (const g of parts) {
        pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
        if (col) { const c = g.attributes.color; if (c && c.itemSize === 3) col.set(c.array, o * 3); else col.fill(1, o * 3, (o + g.attributes.position.count) * 3); }
        o += g.attributes.position.count;
        g.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const first = list[0];
      const mesh = new THREE.Mesh(geo, first.material);
      mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow; mesh.renderOrder = first.renderOrder;
      for (const m of list) parent.remove(m);
      parent.add(mesh);
    }
  }

  buildRoom(key) {
    const r = ROOMS[key];
    const st = STATIONS[key];
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    // floor: photo wood (palette tinted) or soft procedural tile / concrete, colour set per theme in applyTheme()
    const kind = ROOM_FLOOR[key] || 'tile';
    let fm;
    const fx = TX.floorMaps ? TX.floorMaps(kind, r.w * S, r.h * S) : null;
    let floorGeo = null;
    if (fx && fx.map) {
      // round 10: rooms with the same floor kind share one material (so they merge into one draw): its maps have no
      // offset, each room's grout snap is baked into its own UVs, and its tint is looked up in the shader by room
      fm = this.floorKindMat(kind);
      const g0 = slabGeo(r.w * S, 0.03, r.h * S, 0.22), uv = g0.attributes.uv;
      floorGeo = g0.clone();
      const ou = fx.map.offset.x / fx.map.repeat.x, ov = fx.map.offset.y / fx.map.repeat.y, uv2 = floorGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv2.setXY(i, uv.getX(i) + ou, uv.getY(i) + ov);
    } else if (fx) {
      fm = new THREE.MeshStandardMaterial({ roughness: 0.85 });
      for (const k of ['map', 'normalMap', 'roughnessMap', 'bumpMap', 'normalScale', 'bumpScale']) if (fx[k] != null) fm[k] = fx[k];
    } else if (kind === 'wood' || kind === 'herringbone') {
      const a = assetMaps('wood', 0.9);
      fm = new THREE.MeshStandardMaterial({ roughness: 0.85, map: a.map || null, roughnessMap: a.roughnessMap || null });
    } else {
      const k2 = kind === 'concrete' ? 'concrete' : 'tile';
      const fs = surfaceRepeat(k2, k2 === 'tile' ? 0.75 : 0.6);
      fm = new THREE.MeshStandardMaterial({ roughness: 0.9, map: fs.map, bumpMap: fs.bumpMap, bumpScale: k2 === 'tile' ? 0.5 : 0.3, roughnessMap: fs.roughnessMap });
    }
    fm.userData.kind = kind === 'herringbone' ? 'wood' : kind; // floor colour family (applyTheme)
    this.roomMats[key] = roomLit(fm);
    const slab = this.B(r.w * S, 0.03, r.h * S, fm, cx, cy, 0.04, { r: 0.22, cast: false });
    if (floorGeo) slab.geometry = floorGeo;
    // the room's lamp: a small sconce on the inside of a wall top, its light a little into the room (roomLight)
    const [side, k] = SCONCE[key] || ['s', 0.5];
    const horiz = side === 'n' || side === 's';
    const sx = horiz ? r.x + 8 + (r.w - 16) * k : side === 'w' ? r.x + 4 : r.x + r.w - 4;
    const sy = horiz ? (side === 'n' ? r.y + 4 : r.y + r.h - 4) : r.y + 8 + (r.h - 16) * k;
    const inx = horiz ? 0 : side === 'w' ? 1 : -1, iny = horiz ? (side === 'n' ? 1 : -1) : 0; // into the room
    this.buildSconce(X(sx), Z(sy), inx, iny);
    const lx = lerp(X(sx) + inx * 0.6, X(cx), 0.35), lz = lerp(Z(sy) + iny * 0.6, Z(cy), 0.35);
    this.roomLamps = this.roomLamps || [];
    this.roomLamps.push({ key, x: lx, y: 1.05, z: lz, rect: [X(cx), Z(cy), (r.w * S) / 2, (r.h * S) / 2] });
    // the light cookie: a soft warm pool on the floor under the lamp, leaning to the station colour when busy
    // (all ten are one instanced draw, buildPools(); additive, so each pool's strength rides in its instance colour)
    this.pools[key] = { x: lerp(lx, X(cx), 0.2), z: lerp(lz, Z(cy), 0.2), sx: Math.min(r.w * S * 0.5, 2.4), sz: Math.min(r.h * S * 0.55, 1.7), tint: new THREE.Color(st.tint), i: Object.keys(this.pools).length };
    // walls with door gaps: cream plaster with a fully rounded top, capped by a soft rail in the station colour
    const door = doorOf(key);
    const gaps = { n: [], s: [], w: [], e: [] };
    (door.y === r.y ? gaps.n : gaps.s).push([door.x - 36, door.x + 36]);
    if (key === 'lobby') gaps.w.push([LOBBY_GAP[0], LOBBY_GAP[1]]);
    if (key === 'dock') gaps.e.push([462, 604]);
    // Round 10: every room's wall-top rail shares ONE material (capMaterial) and merges into one draw: the station
    // tint rides in the vertex colour, and the shader reads which room a fragment is in from the room-light rects
    // (uRLRect, same order as roomLamps), so each room's rail still glows on its own (uCapGlow, renderFloor).
    const wallM = this.tm('wall'), topM = this.capMaterial();
    const capG = this.capGeos(st.tint);
    // polish round 4 (WS2): Crew Desks' near (south) wall is a low curb (POD_CURB), so the desk row against it and the
    // crew standing at it read from the floor camera; every other wall keeps WALL_H
    let wallH = WALL_H;
    const seg = (x1, y1, x2, y2) => {
      const len = Math.hypot(x2 - x1, y2 - y1) * S;
      if (len < 0.05) return;
      const horiz = y1 === y2;
      const m = this.B(horiz ? len + 0.1 : 0.1, wallH, horiz ? 0.1 : len + 0.1, wallM, (x1 + x2) / 2, (y1 + y2) / 2, 0.04, { bevel: Math.min(0.045, wallH * 0.3), seg: 1 });
      // floor-local box of this wall (polish round 2: a name tag hides while a wall hides its worker, tagHidden)
      (this.wallBoxes || (this.wallBoxes = [])).push(new THREE.Box3(new THREE.Vector3(X(Math.min(x1, x2)) - 0.05, 0, Z(Math.min(y1, y2)) - 0.05), new THREE.Vector3(X(Math.max(x1, x2)) + 0.05, 0.04 + wallH + 0.04, Z(Math.max(y1, y2)) + 0.05))); // polish round 2: one bevel step (the rail covers the top edge), a third of the triangles
      m.userData.wall = key;
      const cap = new THREE.Mesh(capG.cyl, topM);
      cap.scale.set(0.058, len, 0.058);
      if (horiz) cap.rotation.z = Math.PI / 2; else cap.rotation.x = Math.PI / 2;
      cap.position.set(X((x1 + x2) / 2), 0.04 + wallH - 0.012, Z((y1 + y2) / 2));
      cap.receiveShadow = true;
      this.world.add(cap);
      // rounded ends, so a rail that stops at a doorway finishes softly instead of in a sawn-off edge
      for (const [ex, ey] of [[x1, y1], [x2, y2]]) add(this.world, capG.knob, topM, X(ex), 0.04 + wallH - 0.012, Z(ey), 0.058).receiveShadow = true;
    };
    const run = (fixed, from, to, list, horiz) => {
      const gs = list.slice().sort((a, b) => a[0] - b[0]);
      let cur = from;
      for (const [g0, g1] of gs) { if (g0 > cur) horiz ? seg(cur, fixed, g0, fixed) : seg(fixed, cur, fixed, g0); cur = Math.max(cur, g1); }
      if (cur < to) horiz ? seg(cur, fixed, to, fixed) : seg(fixed, cur, fixed, to);
    };
    run(r.y + 4, r.x + 4, r.x + r.w - 4, gaps.n, true);
    if (key === 'pods') wallH = POD_CURB;
    run(r.y + r.h - 4, r.x + 4, r.x + r.w - 4, gaps.s, true);
    wallH = WALL_H;
    run(r.x + 4, r.y + 4, r.y + r.h - 4, gaps.w, false);
    run(r.x + r.w - 4, r.y + 4, r.y + r.h - 4, gaps.e, false);
  }

  // One floor material per floor kind (see buildRoom): white, the room's colour comes from uFloorTint[room], the
  // room found from the room-light rects like the wall caps. Maps from textures.js at zero offset.
  floorKindMat(kind) {
    const mats = this.floorKinds || (this.floorKinds = {});
    if (mats[kind]) return mats[kind];
    const fx0 = TX.floorMaps(kind, 0, 0);
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    for (const k of ['map', 'normalMap', 'roughnessMap', 'bumpMap', 'normalScale', 'bumpScale']) if (fx0[k] != null) m[k] = fx0[k];
    const U = this.floorU || (this.floorU = { uFloorTint: { value: Array.from({ length: RL_N }, () => new THREE.Color(1, 1, 1)) } });
    roomLit(m);
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) {
      prev.call(this, sh, r);
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform vec3 uFloorTint[ ${RL_N} ];`).replace('#include <color_fragment>', `#include <color_fragment>
        for ( int i = 0; i < ${RL_N}; i ++ ) {
          vec2 q = abs( vRLW.xz - uRLRect[ i ].xy ) - uRLRect[ i ].zw;
          if ( max( q.x, q.y ) < 0.05 ) { diffuseColor.rgb *= uFloorTint[ i ]; break; }
        }`);
    };
    m.customProgramCacheKey = function () { return prevKey.call(this) + '|floorkind'; };
    m.userData.floorKind = true;
    mats[kind] = m;
    return m;
  }
  // The shared wall-cap material (see buildRoom): diffuse = mix(theme wall top, vertex tint, capTint), emissive =
  // vertex tint x the glow of the room the fragment is in. roomLit, so it takes the room light like before.
  capMaterial() {
    if (this.capMat) return this.capMat;
    const m = roomLit(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, vertexColors: true }));
    const U = { uCapGlow: { value: new Array(RL_N).fill(0.12) }, uCapCol: { value: Array.from({ length: RL_N }, () => new THREE.Color('#e8e2f0')) } };
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) {
      prev.call(this, sh, r);
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform float uCapGlow[ ${RL_N} ]; uniform vec3 uCapCol[ ${RL_N} ];`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float capG = 0.0;
        for ( int i = 0; i < ${RL_N}; i ++ ) {
          vec2 q = abs( vRLW.xz - uRLRect[ i ].xy ) - uRLRect[ i ].zw;
          if ( max( q.x, q.y ) < 0.08 ) { capG = uCapGlow[ i ]; diffuseColor.rgb = uCapCol[ i ]; break; }
        }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * capG;`);
    };
    m.customProgramCacheKey = function () { return prevKey.call(this) + '|wallcap'; };
    m.userData.capU = U;
    this.capMat = m;
    return m;
  }
  // the rail and knob geometries with a room's tint as vertex colour (cached per tint)
  capGeos(tint) {
    const cache = this.capGeoCache || (this.capGeoCache = new Map());
    let g = cache.get(tint);
    if (g) return g;
    const c = new THREE.Color(tint);
    const paint = (src) => { const q = src.clone(), n = q.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } q.setAttribute('color', new THREE.BufferAttribute(a, 3)); return q; };
    g = { cyl: paint(G.rail), knob: paint(G.knob) };
    cache.set(tint, g);
    return g;
  }
  // A wall sconce at believable scale: a slim bracket on the wall top, a cream shade and a glowing bulb under it.
  // Shared materials, so all ten merge into three draw calls.
  buildSconce(x, z, inx, iny) {
    if (!this.lampGroup) { this.lampGroup = new THREE.Group(); this.world.add(this.lampGroup); }
    if (!this.bulbMat) {
      this.bulbMat = new THREE.MeshStandardMaterial({ color: '#fff3d6', emissive: '#ffd08a', emissiveIntensity: 3 });
      // the shade is not room lit: the room lamp sits a hand's width from it and would blow it out into a hot dot
      this.shadeMat = new THREE.MeshStandardMaterial({ color: '#cdb796', roughness: 0.75, emissive: '#ffcf85', emissiveIntensity: 1, side: THREE.DoubleSide });
      this.shadeMat.userData.roomLit = true; // tells roomLit() to leave it alone
    }
    // polish round 6: a sconce on a south wall is only ever seen from above and behind, a loose pale ball on the wall
    // top's shadow: the light stays (roomLight and the pool), the lamp body is not drawn
    if (iny < 0) return;
    // the bulb sits up inside a deep cup (its rim below the bulb), so from above only the shade's matte back shows and
    // the light reads as a glow on the wall and floor, never as a hot dot
    const y = 0.04 + WALL_H + 0.1, ox = inx * 0.07, oz = iny * 0.07;
    const arm = add(this.lampGroup, G.box, this.tm('metal'), x + ox * 0.5, 0.04 + WALL_H + 0.03, z + oz * 0.5, [Math.abs(inx) * 0.08 + 0.018, 0.018, Math.abs(iny) * 0.08 + 0.018]);
    const stem = add(this.lampGroup, G.cyl, this.tm('metal'), x + ox, y - 0.02, z + oz, [0.008, 0.07, 0.008]);
    const shade = add(this.lampGroup, G.dome, this.shadeMat, x + ox, y, z + oz, [0.062, 0.07, 0.062]); // G.dome opens downward
    const bulb = add(this.lampGroup, G.ball, this.bulbMat, x + ox, y + 0.022, z + oz, 0.017);
    for (const m of [arm, stem, shade, bulb]) m.castShadow = false;
  }

  // ---------- warm rooms (interior.glb props, see interior.js; every prop stands inside its PROPS footprint) ----------
  // Archive: three tall bookcases on the back wall with a rail and a rolling ladder, a low case and a reading corner
  // (armchair + floor lamp) by the south wall, the reading rug in the middle.
  buildArchive() {
    if (!this.lib) return this.buildArchiveBasic();
    const r = ROOMS.archive;
    [['a', 137.5], ['b', 270], ['c', 402.5]].forEach(([k, x]) => this.model('archive_bookcase_' + k, x, 84.5));
    this.model('archive_rail', 270, 106.5, { elev: FLOOR_Y + 1.2 }); // polish round 4 (WS2): casts like the other props, so it merges into their draw
    this.anim.ladder = this.model('archive_ladder', 458, 117.5, { cast: false }); // hooked on the rail (its meshes; nothing moves it yet). No shadow: its thin rungs tore the shelf's straight shadow edge into a ragged lace (polish round 7)
    this.model('archive_lowcase', 435, 290, { rotY: Math.PI });
    this.model('archive_armchair', 96, 292, { rotY: 2.55, s: 0.9 });
    this.model('archive_floorlamp', 142, 304);
    // the lamp's drum shade glows with archive work (renderFloor animates its material)
    const shade = new THREE.Mesh(new THREE.LatheGeometry([[0.07, 0], [0.085, 0], [0.065, 0.12], [0.05, 0.12]].map(([a, b]) => new THREE.Vector2(a, b)), 28), new THREE.MeshStandardMaterial({ color: '#f3e3c2', emissive: '#ffd27a', emissiveIntensity: 0.6, roughness: 0.8, side: THREE.DoubleSide }));
    shade.position.set(X(142), FLOOR_Y + 0.9, Z(304));
    shade.userData.dyn = true;
    this.world.add(shade);
    this.anim.archiveLamp = shade;
  }

  // Office: the kidney executive desk with a leather inlay, two monitors and a low console, a desk lamp, the
  // Foreman's tufted pouf, ticket printer and shipping chute, the in-tray, a monstera and a fiddle-leaf fig, a coffee
  // machine and two bookshelf credenzas under the windows.
  buildOffice() {
    if (!this.lib) return this.buildOfficeBasic();
    const r = ROOMS.office;
    this.buildOfficeWindows(r);
    const top = FLOOR_Y + 0.5; // desk top
    this.model('office_desk', 900, 192.5);
    this.officeScreens = [];
    for (let i = 0; i < 3; i++) {
      const side = i - 1, mx = FOREMAN_POS.x + side * 92;
      // polish round 4 (WS2, draw diet): the shared Crew Desks screen material; buildPods merges these three into the
      // desk screens' one draw (were three draws), renderFloor paints them through officeScreenDs
      const sm = this.deskScreenMat();
      let scr;
      if (side) {
        this.model('office_monitor', mx, 186, { elev: top, rotY: side * -0.55 });
        scr = this.B(0.5, 0.25, 0.03, sm, mx, 186, top + 0.22 - 0.125, { rotY: side * -0.55, cast: false });
      } else {
        this.model('office_console', mx, 196, { elev: top });
        scr = this.B(0.46, 0.11, 0.03, sm, mx, 196, top + 0.03, { cast: false });
        scr.rotation.x = -0.9;
      }
      this.officeScreens.push(scr);
    }
    this.model('office_lamp', 846, 178, { elev: top, rotY: 0.5 });
    this.fmPhone = this.buildPhone(946, 207, top, -0.35);
    this.model('office_pouf', FOREMAN_POS.x, FOREMAN_POS.y + FOREMAN_DY);
    this.model('office_printer', 668, 128);
    this.model('office_chute', 1132, 128);
    this.model('office_inbox', INBOX.x, INBOX.y);
    this.inboxStack = new THREE.InstancedMesh(G.box, mat('#e6c27a'), 12);
    this.inboxStack.count = 0;
    this.inboxStack.frustumCulled = false; // its matrices are rewritten as the pile grows: never culled by a stale sphere
    this.world.add(this.inboxStack);
    // intake receiver above the desk
    this.B(0.3, 0.12, 0.3, this.tm('metal'), 900, 62, 0.85, { r: 0.06, cast: false }); // polish round 4: merges with the other metal trim
    this.model('office_monstera', 668, 270);
    this.model('office_fig', 1140, 272);
    this.model('office_coffee', 1150, 60);
    // the coffee machine's red light rides in the merged screens' draw (polish round 4, WS2)
    this.officeLed = this.B(0.04, 0.014, 0.01, this.deskScreenMat(), 1150, 71.6, FLOOR_Y + 0.33, { cast: false, sharp: true });
    this.model('office_credenza', 735, 56);
    this.model('office_credenza', 1050, 56);
  }
  buildOfficeWindows(r) {
    // windows on the back wall: the city at night
    const win = officeWindow(false), day = officeWindow(true);
    win.userData.scenes = [win.map, day.map];
    day.dispose();
    this.windowMat = win;
    for (const wx of [700, 900, 1100]) {
      const m = this.B(1.5, 0.55, 0.02, win, wx, r.y + 10, 0.55, { cast: false });
      m.material = win;
      this.B(1.56, 0.04, 0.06, this.tm('wallTop'), wx, r.y + 10, 0.53, { cast: false });
      this.B(1.56, 0.04, 0.06, this.tm('wallTop'), wx, r.y + 10, 1.1, { cast: false });
    }
  }

  // Lobby: a ticket kiosk with a little screen and slot, a time clock with a card rack, a cushioned bench, a coat
  // rack and an umbrella stand, a snake plant, and the street door frame.
  buildLobby() {
    if (!this.lib) return this.buildLobbyBasic();
    const r = ROOMS.lobby;
    const dx = LOBBY_DISPENSER.x, dy = Math.min(LOBBY_DISPENSER.y - 58, r.y + 60);
    this.dispenserY = dy;
    this.model('lobby_kiosk', dx, dy);
    this.lobbyTicket = this.B(0.12, 0.08, 0.006, mat('#f6f2ea'), dx, dy + 10, FLOOR_Y + 0.37, { cast: false });
    this.lobbyTicket.rotation.x = 0.25;
    this.lobbyTicket.userData.dyn = true;
    const cx = 166; // between the kiosk and the north door
    this.model('lobby_timeclock', cx, 445);
    const face = add(this.world, G.cyl, mat('#f4f1ea', { emissive: '#f4f1ea', ei: 0.25 }), X(cx), FLOOR_Y + 0.76, Z(445) + 0.04, [0.068, 0.01, 0.068]);
    face.rotation.x = Math.PI / 2;
    this.anim.clockHand = add(this.world, G.box, mat('#1d1b26'), X(cx), FLOOR_Y + 0.76, Z(445) + 0.047, [0.008, 0.1, 0.004]);
    this.anim.clockHand.userData.dyn = true;
    this.model('lobby_bench', 155, r.y + r.h - 17); // south wall, clear of the clock-in place at the Secretary's counter
    // the north-west corner (nobody walks round the north of the kiosk any more): coat rack and umbrella stand; the snake
    // plant fills the south-east corner
    this.model('lobby_coatrack', 72, 448);
    this.model('lobby_umbrella', 96, 448);
    this.model('lobby_snake', 330, 594);
    this.buildFrontDesk();
    const frame = mat('#8a6a50', { rough: 0.7 }); // walnut street-door frame (was gold, polish round 1)
    this.B(0.1, 1.25, 0.1, frame, r.x + 4, LOBBY_GAP[0] - 4, 0.04);
    this.B(0.1, 1.25, 0.1, frame, r.x + 4, LOBBY_GAP[1] + 4, 0.04);
    this.B(0.1, 0.1, (LOBBY_GAP[1] - LOBBY_GAP[0]) * S + 0.18, frame, r.x + 4, (LOBBY_GAP[0] + LOBBY_GAP[1]) / 2, 1.25);
  }

  // The Secretary's front desk (the 'front desk' row in sim.js PROPS): a reception counter in the warm furniture tones. Its
  // front (toward the room) has a dark kick plate, three raised panels, a rose band and a cream pinstripe, and
  // a raised transaction ledge with a cream nameplate under its lip, a service bell and a little succulent. Her side is
  // a lower work surface: a small monitor with a soft screen glow, the desk phone, a pen cup, an in-tray of order slips
  // and a reading lamp. Everything stays inside the PROPS footprint and reuses the floor's materials (no new draws);
  // she stands behind it (buildFrontDeskClerk). The counter runs across her facing (FRONT_DESK.face).
  buildFrontDesk() {
    const p = PROPS.find((q) => q.name === 'front desk');
    if (!p) return;
    const cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2, w = (p.x1 - p.x0) * S, d = (p.y1 - p.y0) * S;
    const top = FLOOR_Y + 0.3, s = top + 0.014; // s: the work surface
    const fx = Math.sign(FRONT_DESK.face[0] - FRONT_DESK.x), fy = Math.sign(FRONT_DESK.face[1] - FRONT_DESK.y);
    const side = fx !== 0; // she faces along x: the counter is long in y
    const len = side ? p.y1 - p.y0 : p.x1 - p.x0, L = len * S;
    // floor px of a point u along the counter (from its middle) and v in from the front edge
    const at = (u, v) => (side ? [fx < 0 ? p.x0 + v : p.x1 - v, cy + fx * u] : [cx + fy * u, fy > 0 ? p.y1 - v : p.y0 + v]);
    const rot = side ? Math.PI / 2 : 0;
    // a box au long (along the counter), h tall, av deep (front to back), its centre at (u, v)
    const box = (au, h, av, m, u, v, elev, o = {}) => this.B(au, h, av, m, ...at(u, v), elev, { ...o, rotY: rot + (o.turn || 0) });
    const wood = this.tm('wood'), furn = this.tm('furniture'), metal = this.tm('metal');
    const dark = mat('#3a3550', { rough: 0.55 }), rose = mat('#d98fa6', { rough: 0.7 }), cream = mat('#f1e7d6', { rough: 0.8 });
    const glow = mat('#cfd6ee', { emissive: '#8fb3ff', ei: 0.25 }), flat = { sharp: true, cast: false };
    // carcass on a recessed kick plate, the wood top over it
    box(L - 0.08, 0.042, 0.15, dark, 0, 11.5, FLOOR_Y, { r: 0.03 });
    box(L - 0.04, 0.25, 0.18, furn, 0, 11, FLOOR_Y + 0.04, { r: 0.03 });
    this.B(w, 0.026, d, wood, cx, cy, top - 0.012, { r: 0.06 });
    // the front: three raised panels, the rose band, a cream pinstripe
    const pw = (L - 0.1 - 0.03) / 3;
    for (const k of [-1, 0, 1]) box(pw, 0.09, 0.005, furn, k * (pw / S + 1.5), 1.75, FLOOR_Y + 0.055);
    box(L - 0.1, 0.035, 0.006, rose, 0, 1.7, FLOOR_Y + 0.16, flat);
    box(L - 0.12, 0.01, 0.006, cream, 0, 1.7, FLOOR_Y + 0.215, flat);
    // the transaction ledge: a riser along the front and a rounded wood cap overhanging it toward the door
    box(L - 0.06, 0.04, 0.05, furn, 0, 4.5, s);
    box(L - 0.02, 0.016, 0.075, wood, 0, 3.75, s + 0.04, { r: 0.02 });
    const ledge = s + 0.056;
    // her nameplate on the riser, facing the door: a cream plate with two lines of lettering
    box(0.12, 0.024, 0.004, mat('#f6f2ea'), 0, 1.8, s + 0.008, flat);
    box(0.07, 0.003, 0.002, dark, 0, 1.55, s + 0.022, { sharp: true });
    box(0.045, 0.003, 0.002, dark, 0, 1.55, s + 0.014, { sharp: true });
    // on the ledge: a service bell (silver dome on a dark base) and the succulent
    this.C(0.016, 0.005, dark, ...at(-len / 2 + 8, 3.75), ledge);
    this.C(0.013, 0.012, metal, ...at(-len / 2 + 8, 3.75), ledge + 0.005 - 0.006, { geo: G.dome });
    this.C(0.0035, 0.007, metal, ...at(-len / 2 + 8, 3.75), ledge + 0.015, { geo: G.ball });
    this.C(0.02, 0.03, mat('#c98f6a', { rough: 0.9 }), ...at(len / 2 - 6, 3.75), ledge);
    this.C(0.024, 0.028, mat('#7fae84', { rough: 0.9 }), ...at(len / 2 - 6, 3.75), ledge + 0.03, { geo: G.sphere });
    // her side, north to south: the monitor (its screen toward her), the phone, a pen cup, the in-tray, the lamp
    box(0.04, 0.005, 0.03, dark, len / 2 - 11, 13, s, { r: 0.008 });
    box(0.008, 0.03, 0.006, dark, len / 2 - 11, 13.5, s, { sharp: true });
    box(0.1, 0.065, 0.01, dark, len / 2 - 11, 13, s + 0.026);
    box(0.088, 0.053, 0.002, glow, len / 2 - 11, 13.6, s + 0.032, flat);
    this.deskPhone = this.buildPhone(...at(0, 14), s - 0.002, Math.atan2(-fx, -fy) - Math.PI + 0.35);
    this.C(0.011, 0.028, rose, ...at(-6.5, 19), s, { cast: false });
    this.C(0.0022, 0.036, dark, ...at(-6.9, 18.6), s + 0.004);
    this.C(0.0022, 0.032, dark, ...at(-6, 19.4), s + 0.004);
    box(0.06, 0.005, 0.075, cream, -13, 13.5, s, flat);
    for (const e of [-3.6, 3.6]) box(0.06, 0.013, 0.004, cream, -13, 13.5 + e, s, flat);
    box(0.052, 0.006, 0.066, mat('#f6f2ea'), -13, 13.5, s + 0.005, { cast: false, turn: 0.12 });
    box(0.05, 0.004, 0.062, mat('#f3c9a8'), -13, 13.5, s + 0.011, { cast: false, turn: -0.08 });
    this.C(0.016, 0.006, dark, ...at(-len / 2 + 4, 17), s);
    this.C(0.0035, 0.075, metal, ...at(-len / 2 + 4, 17), s + 0.006);
    this.C(0.024, 0.028, cream, ...at(-len / 2 + 4, 17), s + 0.07, { geo: G.cone, cast: false });
  }
  // A desk phone: a rounded base and a handset in its cradle. The cradle handset is hidden while its owner holds the
  // phone (the handset in the mitten is setCarry 'phone'), so it is not merged into the static meshes.
  buildPhone(xpx, ypx, elev, rotY = 0) {
    const base = this.B(0.1, 0.035, 0.08, mat('#3a3550', { rough: 0.55 }), xpx, ypx, elev, { rotY, r: 0.02 });
    base.userData.bake = true; // never moves: it joins the shared colour draw (bakeColours, polish round 5)
    this.B(0.06, 0.004, 0.04, mat('#cfd6ee', { emissive: '#8fb3ff', ei: 0.25 }), xpx, ypx + 1.5, elev + 0.035, { rotY, sharp: true, cast: false });
    const handset = this.B(0.12, 0.024, 0.03, mat('#f1e7d6', { rough: 0.6 }), xpx, ypx - 2.2, elev + 0.036, { rotY });
    handset.userData.dyn = true;
    return { base, handset };
  }
  // The Secretary herself: always at the front desk, like the Foreman in his office. Her look is FRONT_DESK_LOOK (her
  // dress always; colour and hat from the Staff tab, see setStaff). Like his, her name waits for her new figure.
  buildFrontDeskClerk() {
    const L = FRONT_DESK_LOOK, look = `${L.morph}|${L.hat}`;
    if (this.linking('secretary', look)) return;
    if (this.deskParts && this.deskParts.root.userData.look === look) { this.nameClerk(); return; }
    const parts = buildAxo(L.morph, L.hat, { vest: L.vest, dress: L.dress, accent: (MORPHS[L.morph] || MORPHS.sky).ui });
    parts.root.traverse((o) => { if (o.material && !Array.isArray(o.material)) crewLit(o.material); });
    dressCrew(parts, THREE);
    parts.root.position.set(X(FRONT_DESK.x), 0.05, Z(FRONT_DESK.y));
    parts.root.rotation.y = Math.atan2(FRONT_DESK.face[0] - FRONT_DESK.x, FRONT_DESK.face[1] - FRONT_DESK.y);
    parts.ring.visible = false;
    parts.root.userData.look = look;
    figure(parts.root);
    this.linkLook('secretary', parts.root, this.deskParts, () => {
      if (this.deskParts) this.floor.remove(this.deskParts.root);
      this.floor.add(parts.root);
      this.deskParts = parts;
      this.deskAnim = createAnim('frontdesk', parts);
      this.nameClerk(); // the name of now, like the Foreman's
    });
    // the task cards in the air (two clock-in places, so two at most); drawn only during a hop
    if (this.cardFlyers) return; // a new look keeps them
    this.cardFlyers = [buildCard(), buildCard()];
    for (const m of this.cardFlyers) { roomLit(m.material); this.floor.add(m); }
  }
  nameClerk() {
    const L = this.deskAs = { ...FRONT_DESK_LOOK }; // who stands there: the Lobby's label and her bubble go by it too
    this.retag(this.deskTag, L.name, L.morph);
  }

  // The harborer: always aboard the harbor's ship, so he sails, turns and bobs with it. No worker, and nobody counts him.
  // Built with the scene, so his shaders are linked before the first frame, and again when the Staff tab changes his look.
  buildHarborer() {
    const { morph, hat } = STAFF.harborer, look = `${morph}|${hat}`, ship = this.city.harbor && this.city.harbor.ship, old = this.harborer;
    if (this.linking('harborer', look)) return;
    if (!ship) return;
    if (old && old.root.userData.look === look && old.root.parent === ship) { this.nameHarborer(); return; }
    const P = buildAxo(morph, hat, { pirate: true, detail: 'floor' });
    dressCrew(P, THREE);
    P.root.traverse((o) => { if (o.material && !Array.isArray(o.material)) crewLit(o.material); o.castShadow = false; }); // the sun's shadows are kept, so his would stay behind
    P.root.position.set(HARBORER.x, HARBORER.y, HARBORER.z);
    P.root.scale.multiplyScalar(HARBORER.size);
    if (P.hat.position.y) P.hat.scale.multiplyScalar(HARBORER.hat); // not the ones that wrap the head (tiara, flower, bucket, visor)
    P.ring.visible = false;
    P.root.userData.look = look; P.anim = createAnim('harborer', P); P.time = 0;
    figure(P.root); // drawn live over the kept picture, which never holds him
    animateHarborer(P, P.anim, 0, 0);
    this.linkLook('harborer', P.root, old, () => {
      if (old) { // its body is his alone (coat and hook); face, shadow and hat trims are shared with the crew
        P.root.rotation.y = old.root.rotation.y;
        old.root.removeFromParent();
        old.skin.geometry.dispose(); old.matte.geometry.dispose(); old.skeleton.dispose(); old.ring.material.dispose();
      }
      this.harborer = P;
      ship.add(P.root);
      this.nameHarborer();
    });
  }
  nameHarborer() {
    const { name, morph } = STAFF.harborer, [who, role] = harborerTag(name), em = this.harborerTag && this.harborerTag.querySelector('em');
    if (em) em.textContent = role;
    this.retag(this.harborerTag, who, morph);
  }
  // Is this look being linked for them already? Another one that was on its way is called off.
  linking(who, look) {
    const next = this.newLooks && this.newLooks[who];
    if (next && next.userData.look === look) return true;
    if (next) this.newLooks[who] = null;
    return false;
  }
  // A new look (Staff tab) may bring a shader nobody has used yet: the paper of a party hat, the light of an antenna. Drawn at
  // once it would be linked inside that frame, which stood still for it. So `old` stays until the new figure's are ready
  // (LINK_MAX s at most), then show() swaps them; of several changes the last one counts. Before the first frame is being
  // linked there is nothing to wait for: linkFirst() takes the figure with the rest.
  linkLook(who, root, old, show) {
    const looks = this.newLooks || (this.newLooks = {}), r = this.renderer;
    looks[who] = null;
    if (!old || !r || !r.compileAsync || (!this.linked && !this.linkT0)) { show(); return; }
    looks[who] = root;
    const go = () => { if (looks[who] === root && !this.disposed) { looks[who] = null; show(); } };
    Promise.race([this.compileFor(root).catch(() => {}), new Promise((res) => setTimeout(res, LINK_MAX * 1000))]).then(go);
  }
  moveHarborer(dt) {
    const P = this.harborer, h = this.city.harbor;
    if (!P || !h || !h.group.visible) return;
    const way = harborerYaw(h.plan.leg) - P.root.rotation.y, turn = REDUCED_MOTION ? 9 : dt * 2.2;
    P.root.rotation.y += Math.max(-turn, Math.min(turn, way));
    if (!REDUCED_MOTION) animateHarborer(P, P.anim, P.time += dt, dt);
  }

  // Crew Desks: six matching desks, each with a monitor (its code screen sits in the model's bezel), keyboard, mug,
  // a little plant or lamp and an office chair tucked in, all inside the desk footprint; a water cooler by the wall.
  buildPods() {
    if (!this.lib) return this.buildPodsBasic();
    this.deskScreens = [];
    const pr = ROOMS.pods, screens = [];
    DESKS.forEach((d, i) => {
      const sp = deskSpot(i), dir = Math.sign(sp.face[1] - sp.y) || -1, depth = 24;
      let top = sp.y + dir * (CLEAR + depth / 2);
      top = Math.max(pr.y + 8 + depth / 2, Math.min(pr.y + pr.h - 8 - depth / 2, top));
      const rotY = dir < 0 ? 0 : Math.PI, k = dir < 0 ? 1 : -1; // k: +z of the model in floor px
      this.model('pods_desk', d.x, top, { rotY });
      const desk = FLOOR_Y + 0.38;
      this.model('pods_mug_' + 'abc'[i % 3], d.x + 27 * k, top - 3 * k, { elev: desk, rotY: rotY + i });
      this.model(i % 2 ? 'pods_lamp' : 'pods_plant', d.x - 27 * k, top - 6 * k, { elev: desk, rotY: rotY + (i % 2 ? 0.6 : i) });
      const scr = this.B(0.36, 0.22, 0.02, this.deskScreenMat(), d.x, top + dir * 7, desk + 0.19 - 0.11, { rotY, cast: false });
      scr.userData.faceZ = -dir; // polish round 2: only the face toward the worker glows (the back is a dark bezel)
      screens.push(scr);
    });
    // polish round 4 (WS2, draw diet): the Office's three screens and its coffee machine light share this one draw
    const extra = (this.officeScreens || []).filter((m) => m.material === this.dsMat).concat(this.officeLed ? [this.officeLed] : []);
    this.mergeDeskScreens(screens.concat(extra));
    this.officeScreenDs = this.deskScreens.splice(screens.length, this.officeScreens.filter((m) => m.material === this.dsMat).length);
    const led = this.deskScreens.splice(screens.length);
    if (led[0]) { led[0].color.set('#ff7a7a'); led[0].k = 1; this.officeScreenDs.ledD = led[0]; }
    this.paintDeskScreens();
    this.model('pods_cooler', pr.x + pr.w - 18, pr.y + pr.h / 2 - 34);
  }

  // Test Lab (it was the Planning Room until 2026-12-23): a whiteboard on a wheeled A-frame and framed cork boards on
  // posts either side of the door, where results are pinned up. The lab bench is in decor.js, in the clutter batch.
  buildPlanning() {
    if (!this.lib) return this.buildPlanningBasic();
    const r = ROOMS.planning;
    const door = doorOf('planning'), back = door.y === r.y;
    const runs = back ? [[r.x + 22, door.x - 42], [door.x + 42, r.x + r.w - 22]].filter(([a, b]) => b - a > 60) : [[r.x + 40, r.x + r.w - 40]];
    const pins = [];
    for (const [x0, x1] of runs) {
      const cx = (x0 + x1) / 2, len = (x1 - x0) * S;
      if (Math.abs(len - 1.56) < 0.02) this.model('planning_corkboard', cx, r.y + 11.5);
      else { this.B(len, 0.85, 0.06, mat('#c9a06c', { rough: 1 }), cx, r.y + 12, 0.35); this.B(len + 0.1, 0.95, 0.04, this.tm('wood'), cx, r.y + 9, 0.3); }
      const n = Math.max(1, Math.floor((x1 - x0 - 20) / 28));
      for (let row = 0; row < 2; row++) for (let i = 0; i < n; i++) pins.push([cx + (i - (n - 1) / 2) * 28, row]);
    }
    pins.sort((a, b) => (a[1] - b[1]) || (Math.sin(a[0] * 12.9898) - Math.sin(b[0] * 12.9898)));
    const stickies = pins.map(([x, row], i) => [x, 0.55 + row * 0.3 + (i % 3) * 0.06, ['#ffd27a', '#ff9fb8', '#9fe0b8', '#a8c8ff'][i % 4]]);
    this.stickyMax = stickies.length;
    this.stickyMesh = new THREE.InstancedMesh(G.box, new THREE.MeshStandardMaterial({ roughness: 0.9 }), stickies.length);
    const o = new THREE.Object3D();
    stickies.forEach(([x, y, c], i) => { o.position.set(X(x), y, Z(r.y + 17)); o.rotation.set(0, 0, Math.sin(i * 7.3) * 0.12); o.scale.set(0.2, 0.18, 0.01); o.updateMatrix(); this.stickyMesh.setMatrixAt(i, o.matrix); this.stickyMesh.setColorAt(i, new THREE.Color(c)); });
    cullable(this.stickyMesh).count = 3;
    this.world.add(this.stickyMesh);
    this.model('planning_whiteboard', r.x + r.w - 52, r.y + 168, { rotY: -0.5 });
  }

  // Built-in furniture, used when interior.glb is unavailable.
  buildArchiveBasic() {
    const r = ROOMS.archive;
    const rnd = mulberry(42);
    const books = [];
    const shelfM = this.tm('furnitureHi');
    // tall shelves on the back wall + two freestanding stacks
    // the two low stacks sit in the front corners, clear of the door and of every standing spot
    const shelves = [[r.x + 95, r.y + 40, 1.3], [r.x + 220, r.y + 40, 1.3], [r.x + 345, r.y + 40, 1.3], [r.x + 55, r.y + 240, 0.8, 0.9], [r.x + r.w - 55, r.y + 240, 0.8, 0.9]];
    for (const [sx, sy, sh, sw = 1.1] of shelves) {
      this.B(sw, sh, 0.3, shelfM, sx, sy, 0.05);
      const rows = Math.round(sh / 0.32);
      for (let row = 0; row < rows; row++) {
        const y0 = 0.08 + row * (sh / rows);
        this.B(sw - 0.04, 0.02, 0.28, this.tm('furniture'), sx, sy, y0 - 0.02, { cast: false });
        let bx = -sw / 2 + 0.05;
        while (bx < sw / 2 - 0.09) {
          const bw = 0.03 + rnd() * 0.04, bh = 0.13 + rnd() * 0.08;
          books.push({ x: X(sx) + bx + bw / 2, y: y0 + bh / 2, z: Z(sy) + 0.02, w: bw, h: bh, c: ['#7d9fe8', '#ef9d7a', '#6cc99d', '#d8b25c', '#b18ae8', '#ee7fa5', '#e9e1cf'][(rnd() * 7) | 0], tilt: rnd() < 0.08 ? 0.25 : 0 });
          bx += bw + 0.006;
        }
      }
    }
    const bm = new THREE.InstancedMesh(G.box, new THREE.MeshStandardMaterial({ roughness: 0.7 }), books.length);
    const o = new THREE.Object3D();
    const c = new THREE.Color();
    books.forEach((b, i) => { o.position.set(b.x, b.y, b.z); o.rotation.set(0, 0, b.tilt); o.scale.set(b.w, b.h, 0.2); o.updateMatrix(); bm.setMatrixAt(i, o.matrix); bm.setColorAt(i, c.set(b.c)); });
    cullable(bm);
    bm.castShadow = true; bm.receiveShadow = true;
    this.world.add(bm);
    // a reading rug in the middle (flat, so the way in from the door stays open) and a lamp on the east stack
    this.B(2.2, 0.008, 0.9, this.rugMat('#5d6fa8'), r.x + r.w / 2, r.y + 190, 0.07, { r: 0.3, cast: false });
    this.C(0.012, 0.2, mat('#c7cbe0', { metal: 0.6 }), r.x + r.w - 55, r.y + 240, 0.85);
    this.anim.archiveLamp = this.C(0.06, 0.05, new THREE.MeshStandardMaterial({ color: '#ffe3a0', emissive: '#ffd27a', emissiveIntensity: 0.6 }), r.x + r.w - 55, r.y + 240, 1.03, { geo: G.cone });
    // rolling ladder
    const lad = new THREE.Group();
    for (const dx of [-0.12, 0.12]) { const s = add(lad, G.box, mat('#a07850'), dx, 0.65, 0, [0.03, 1.3, 0.03]); s.castShadow = true; }
    for (let i = 0; i < 6; i++) add(lad, G.box, mat('#a07850'), 0, 0.15 + i * 0.2, 0, [0.24, 0.02, 0.03]);
    lad.position.set(X(r.x + 408), 0.05, Z(r.y + 68));
    lad.rotation.x = -0.18;
    this.world.add(lad);
    this.anim.ladder = lad;
  }

  // Built-in furniture, used when interior.glb is unavailable.
  buildOfficeBasic() {
    const r = ROOMS.office;
    // windows on the back wall: the city at night
    const win = new THREE.MeshStandardMaterial({ color: '#1b2238', emissive: '#ffcf7a', emissiveIntensity: 1, emissiveMap: canvasTex(512, 128, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      const rnd = mulberry(7);
      for (let i = 0; i < 26; i++) { const bx = i * 20, bh = 40 + rnd() * 80; g.fillStyle = '#111'; g.fillRect(bx, h - bh, 18, bh); for (let y = h - bh + 6; y < h - 6; y += 10) for (let x = bx + 3; x < bx + 15; x += 6) if (rnd() < 0.45) { g.fillStyle = `rgba(255,${200 + rnd() * 50},${120 + rnd() * 60},${0.5 + rnd() * 0.5})`; g.fillRect(x, y, 3, 4); } }
    }) });
    this.windowMat = win;
    for (const wx of [700, 900, 1100]) {
      const m = this.B(1.5, 0.55, 0.02, win, wx, r.y + 10, 0.55, { cast: false });
      m.material = win;
      this.B(1.56, 0.04, 0.06, this.tm('wallTop'), wx, r.y + 10, 0.53, { cast: false });
      this.B(1.56, 0.04, 0.06, this.tm('wallTop'), wx, r.y + 10, 1.1, { cast: false });
    }
    // rug, desk, monitors, chair
    this.B(3.4, 0.008, 1.7, this.rugMat('#7a4f5c'), 900, 190, 0.07, { r: 0.4, cast: false });
    this.B(2.5, 0.06, 0.62, this.tm('wood'), 900, 192, 0.5, { r: 0.12 });
    this.fmPhone = this.buildPhone(946, 207, 0.56, -0.35);
    this.B(2.4, 0.46, 0.08, this.tm('furniture'), 900, 220, 0.05);
    this.officeScreens = [];
    // two screens splayed out to the sides and a low console in the middle, so the foreman's face is never hidden
    for (let i = 0; i < 3; i++) {
      const side = i - 1;
      const mx = FOREMAN_POS.x + side * 92;
      const sm = new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#8fb3ff', emissiveIntensity: 0.4, emissiveMap: this.screenTex(i) });
      const scr = side ? this.B(0.5, 0.25, 0.03, sm, mx, 186, 0.6, { rotY: side * -0.55 }) : this.B(0.46, 0.11, 0.03, sm, mx, 196, 0.575);
      if (!side) scr.rotation.x = -0.9;
      if (side) this.C(0.02, 0.06, this.tm('metal'), mx, 188, 0.56);
      this.officeScreens.push(scr);
    }
    // a round pouf: he sits on top of it, and his tail hangs free behind (no backrest to poke through)
    this.C(0.3, FOREMAN_Y - 0.11, mat('#3a3f5c', { rough: 0.9 }), FOREMAN_POS.x, FOREMAN_POS.y + FOREMAN_DY, 0.1);
    this.C(0.2, 0.06, this.tm('metal'), FOREMAN_POS.x, FOREMAN_POS.y + FOREMAN_DY, 0.05);
    // ticket printer (left), inbox tray, shipping chute (right)
    this.B(0.5, 0.5, 0.42, this.tm('furnitureHi'), 668, 128, 0.05, { r: 0.08 });
    this.B(0.3, 0.04, 0.05, mat('#e2bd6a', { emissive: '#e2bd6a', ei: 0.5 }), 668, 150, 0.4);
    this.B(0.5, 0.16, 0.24, this.tm('furnitureHi'), INBOX.x, INBOX.y, 0.05, { r: 0.06 });
    this.inboxStack = new THREE.InstancedMesh(G.box, mat('#e6c27a'), 12);
    this.inboxStack.count = 0;
    this.inboxStack.frustumCulled = false; // its matrices are rewritten as the pile grows: never culled by a stale sphere
    this.world.add(this.inboxStack);
    this.B(0.5, 0.5, 0.42, this.tm('furnitureHi'), 1132, 128, 0.05, { r: 0.08 });
    this.B(0.3, 0.04, 0.05, mat('#7fe0b0', { emissive: '#7fe0b0', ei: 0.5 }), 1132, 150, 0.4);
    // intake receiver above the desk
    this.B(0.3, 0.12, 0.3, this.tm('metal'), 900, 62, 0.85, { r: 0.06 });
    // plants
    this.plant(668, 270, 1.1);
    this.plant(1140, 272, 0.9);
    // coffee machine
    this.B(0.28, 0.42, 0.25, mat('#2f3345', { rough: 0.4 }), 1150, 60, 0.05, { r: 0.05 });
    this.B(0.1, 0.06, 0.05, mat('#ff7a7a', { emissive: '#ff7a7a', ei: 1 }), 1150, 74, 0.35);
  }

  // A woven rug (ambientCG fabric: soft weave in the normal and roughness maps, the colour from the palette).
  rugMat(color) {
    const a = assetMaps('fabric', 3);
    return roomLit(new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(1.15), roughness: 1, map: a.map || null, normalMap: a.normalMap || null, normalScale: new THREE.Vector2(0.6, 0.6), roughnessMap: a.roughnessMap || null }));
  }
  // Polish round 4 (WS2, draw diet): the Archive and Office rugs share ONE woven material, each rug's colour in its
  // vertex colours, so mergeStatic() bakes both into one draw (was one draw each).
  rug(color, w, d, xpx, ypx, r) {
    const m = this.rugShared || (this.rugShared = Object.assign(this.rugMat('#ffffff'), { vertexColors: true }));
    m.color.setRGB(1, 1, 1);
    const mesh = this.B(w, 0.008, d, m, xpx, ypx, 0.07, { r, cast: false });
    const g = mesh.geometry = mesh.geometry.clone(), n = g.attributes.position.count, c = new THREE.Color(color).multiplyScalar(1.15);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return mesh;
  }

  screenTex(seed) {
    const t = canvasTex(128, 80, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      const rnd = mulberry(seed * 13 + 5);
      for (let y = 8; y < h - 6; y += 9) { g.fillStyle = `rgba(255,255,255,${0.5 + rnd() * 0.5})`; g.fillRect(8, y, 20 + rnd() * 90, 4); }
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; // the screens scroll (offset) when busy and on the screensaver
    return t;
  }
  // Crew Desks screens (round 10): one shared material, all six merged into ONE draw. Each screen's glow colour x
  // strength rides in its vertex colours (rewritten per frame in renderFloor, 6 x a few dozen vertices); the code
  // texture is shared, each screen's UVs shifted so the lines differ.
  deskScreenMat() {
    if (this.dsMat) return this.dsMat;
    const m = roomLit(new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#ffffff', emissiveIntensity: 1, emissiveMap: this.screenTex(777), vertexColors: true }));
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = function (sh, r) {
      prev.call(this, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance *= vColor.rgb;`);
    };
    m.customProgramCacheKey = function () { return prevKey.call(this) + '|deskscreen'; };
    this.dsMat = m;
    return m;
  }
  mergeDeskScreens(list) {
    const parts = list.map((s, i) => {
      s.updateMatrix();
      const g = flat(s.geometry);
      g.applyMatrix4(s.matrix);
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) + i * 0.37, uv.getY(k) + i * 0.29);
      g.userData.faceZ = s.userData.faceZ || 0;
      s.parent.remove(s);
      return g;
    });
    let n = 0;
    for (const g of parts) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
    let o = 0;
    this.deskScreens = parts.map((g) => {
      const c = g.attributes.position.count;
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
      const fz = g.userData.faceZ, nz = g.attributes.normal, lit = new Uint8Array(c);
      for (let k = 0; k < c; k++) lit[k] = !fz || nz.getZ(k) * fz > 0.5 ? 1 : 0;
      const d = { a: o, n: c, lit, color: new THREE.Color('#8fb3ff'), k: 0.15 };
      o += c; g.dispose();
      return d;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.dsMat);
    mesh.userData.dyn = true; mesh.castShadow = false; mesh.receiveShadow = true;
    this.world.add(mesh);
    this.deskScreenMesh = mesh;
    this.paintDeskScreens();
  }
  paintDeskScreens() {
    const m = this.deskScreenMesh;
    if (!m) return;
    const a = m.geometry.attributes.color;
    const o = this.officeScreenDs, list = o ? this.deskScreens.concat(o, o.ledD ? [o.ledD] : []) : this.deskScreens;
    for (const d of list) {
      const r = d.color.r * d.k, g = d.color.g * d.k, b = d.color.b * d.k;
      for (let i = d.a; i < d.a + d.n; i++) { const l = d.lit ? d.lit[i - d.a] : 1; a.array[i * 3] = r * l; a.array[i * 3 + 1] = g * l; a.array[i * 3 + 2] = b * l; }
    }
    a.needsUpdate = true;
  }

  plant(xpx, ypx, s = 1) {
    this.C(0.11 * s, 0.2 * s, mat('#b9774f'), xpx, ypx, 0.05);
    const leaf = mat('#5c9a6e', { rough: 0.7 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const l = add(this.world, G.sphere, leaf, X(xpx) + Math.cos(a) * 0.08 * s, 0.05 + 0.3 * s, Z(ypx) + Math.sin(a) * 0.08 * s, [0.09 * s, 0.035 * s, 0.05 * s]);
      l.rotation.y = -a; l.rotation.z = 0.5;
      l.castShadow = true;
    }
    add(this.world, G.sphere, leaf, X(xpx), 0.05 + 0.36 * s, Z(ypx), 0.07 * s).castShadow = true;
  }

  buildRadio() {
    if (ST.buildRadio) return ST.buildRadio(this); // stations.js (WS2) owns this room's look; the body below is the fallback
    const r = ROOMS.antenna;
    const cx = r.x + r.w / 2, cy = r.y + 105;
    // pedestal + dish that turns faster as web work happens
    this.C(0.32, 0.12, this.tm('furnitureHi'), cx, cy, 0.05);
    this.C(0.06, 0.5, this.tm('metal'), cx, cy, 0.17);
    const dish = new THREE.Group();
    dish.position.set(X(cx), 0.72, Z(cy));
    const bowl = add(dish, new THREE.SphereGeometry(0.42, 26, 12, 0, TAU, 0, 1.0), mat('#d8dcf0', { metal: 0.3, rough: 0.35 }), 0, 0, 0);
    bowl.material = new THREE.MeshStandardMaterial({ color: '#d8dcf0', metalness: 0.3, roughness: 0.35, side: THREE.DoubleSide });
    bowl.rotation.x = Math.PI / 2 + 0.6;
    bowl.position.z = 0.15;
    const arm = add(dish, G.cyl, mat('#9aa2c4', { metal: 0.5 }), 0, 0.1, -0.05, [0.012, 0.42, 0.012]);
    arm.rotation.x = 0.95;
    this.anim.dishTip = add(dish, G.ball, mat('#b59cff', { emissive: '#b59cff', ei: 2 }), 0, 0.27, -0.2, 0.04);
    this.world.add(dish);
    this.anim.dish = dish;
    // mast with a blinking light
    this.C(0.025, 1.9, this.tm('metal'), r.x + r.w - 40, r.y + 30, 0.05);
    this.anim.mastLight = this.C(0.05, 0.05, new THREE.MeshStandardMaterial({ color: '#ff5a5a', emissive: '#ff3030', emissiveIntensity: 2 }), r.x + r.w - 40, r.y + 30, 1.95, { geo: G.ball });
    // radio consoles with screens
    this.radioScreens = [];
    for (const [x, y, rot] of [[r.x + 46, r.y + r.h - 4, 0], [r.x + r.w - 46, r.y + r.h - 4, 0], [r.x + 75, r.y + 68, 0], [r.x + r.w - 75, r.y + 68, 0]]) {
      this.B(0.62, 0.42, 0.32, this.tm('furnitureHi'), x, y - 25, 0.05, { r: 0.06, rotY: rot });
      const sm = new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#b59cff', emissiveIntensity: 0.4, emissiveMap: this.waveTex() });
      const s = this.B(0.46, 0.22, 0.02, sm, x, y - 42, 0.5);
      s.rotation.x = -0.35;
      this.radioScreens.push(sm);
    }
    // radio waves (rings that pulse out of the dish when busy)
    this.waves = [];
    for (let i = 0; i < 3; i++) {
      const w = new THREE.Mesh(G.ring, basic('#b59cff', { opacity: 0, add: true, double: true }));
      w.position.set(X(cx), 0.95, Z(cy));
      this.world.add(w);
      this.waves.push(w);
    }
  }

  waveTex() {
    return canvasTex(128, 64, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath();
      for (let x = 0; x < w; x++) g.lineTo(x, h / 2 + Math.sin(x * 0.18) * 14 * Math.sin(x * 0.03));
      g.stroke();
    });
  }

  // Built-in furniture, used when interior.glb is unavailable.
  buildLobbyBasic() {
    const r = ROOMS.lobby;
    // ticket dispenser where the Foreman's hiring tickets arrive (new hires clock in at the Secretary's counter): a slim
    // pedestal against the north side
    const dx = LOBBY_DISPENSER.x, dy = Math.min(LOBBY_DISPENSER.y - 58, r.y + 60);
    this.dispenserY = dy;
    this.B(0.44, 0.62, 0.2, this.tm('furnitureHi'), dx, dy, 0.05, { r: 0.08 });
    this.B(0.3, 0.05, 0.04, mat('#e2bd6a', { emissive: '#e2bd6a', ei: 0.6 }), dx, dy + 11, 0.5);
    this.lobbyTicket = this.B(0.12, 0.08, 0.01, mat('#f6f2ea'), dx, dy + 12, 0.38, { cast: false });
    this.lobbyTicket.userData.dyn = true;
    // time clock on a post, between the kiosk and the north door
    const cx = 166; // between the kiosk and the north door
    this.B(0.26, 0.36, 0.14, this.tm('furniture'), cx, 445, 0.5, { r: 0.04 });
    this.C(0.025, 0.46, this.tm('metal'), cx, 445, 0.05);
    const face = this.C(0.085, 0.02, mat('#f4f1ea', { emissive: '#f4f1ea', ei: 0.25 }), cx, 452, 0.72);
    face.rotation.x = Math.PI / 2;
    this.anim.clockHand = add(this.world, G.box, mat('#1d1b26'), X(cx), 0.8, Z(452) + 0.07, [0.008, 0.06, 0.004]);
    this.anim.clockHand.userData.dyn = true;
    // bench against the south wall + plants + door frame
    this.B(1.1, 0.06, 0.2, this.tm('wood'), 155, r.y + r.h - 17, 0.26, { r: 0.06 });
    for (const ox of [-0.45, 0.45]) this.B(0.06, 0.22, 0.18, this.tm('furniture'), 155 + ox * 100, r.y + r.h - 17, 0.05);
    this.plant(330, 594, 0.9);
    this.plant(72, 448, 0.8); // inside the 'coat rack' rows
    this.buildFrontDesk();
    const frame = mat('#8a6a50', { rough: 0.7 }); // walnut street-door frame (was gold, polish round 1)
    this.B(0.1, 1.25, 0.1, frame, r.x + 4, LOBBY_GAP[0] - 4, 0.04);
    this.B(0.1, 1.25, 0.1, frame, r.x + 4, LOBBY_GAP[1] + 4, 0.04);
    this.B(0.1, 0.1, (LOBBY_GAP[1] - LOBBY_GAP[0]) * S + 0.18, frame, r.x + 4, (LOBBY_GAP[0] + LOBBY_GAP[1]) / 2, 1.25);
  }

  // Built-in furniture, used when interior.glb is unavailable.
  buildPodsBasic() {
    this.deskScreens = [];
    const pr = ROOMS.pods;
    DESKS.forEach((d, i) => {
      // the desk sits just beyond where its worker stands (deskSpot), on the side they face, and never in a wall
      const sp = deskSpot(i), dir = Math.sign(sp.face[1] - sp.y) || -1, depth = 24;
      let top = sp.y + dir * (CLEAR + depth / 2);
      top = Math.max(pr.y + 8 + depth / 2, Math.min(pr.y + pr.h - 8 - depth / 2, top));
      this.B(0.74, 0.04, depth * S, this.tm('furnitureHi'), d.x, top, 0.4, { r: 0.06 });
      for (const ox of [-0.32, 0.32]) this.B(0.04, 0.36, depth * S - 0.04, this.tm('furniture'), d.x + ox * 100, top, 0.04);
      const sm = new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#8fb3ff', emissiveIntensity: 0.15, emissiveMap: this.screenTex(d.x) });
      const sy = top + dir * 7;
      const s = this.B(0.36, 0.22, 0.02, sm, d.x, sy, 0.48, { rotY: dir < 0 ? 0 : Math.PI });
      this.C(0.015, 0.06, this.tm('metal'), d.x, sy, 0.44);
      this.deskScreens.push({ mat: sm, mesh: s });
    });
    // a little water cooler by the east wall, out of every desk's footprint
    this.C(0.1, 0.3, mat('#d9dce8'), pr.x + pr.w - 18, pr.y + pr.h / 2 - 34, 0.05);
    this.C(0.09, 0.22, mat('#7fc4ff', { opacity: 0.6, rough: 0.1 }), pr.x + pr.w - 18, pr.y + pr.h / 2 - 34, 0.35);
  }

  buildSwitchboard() {
    if (ST.buildSwitchboard) return ST.buildSwitchboard(this); // stations.js (WS2) owns this room's look; the body below is the fallback
    const r = ROOMS.switchboard;
    // patch panels either side of the doorway
    const door = doorOf('switchboard'), back = door.y === r.y;
    const runs = back ? [[r.x + 14, door.x - 70], [door.x + 70, r.x + r.w - 14]].filter(([a, b]) => b - a > 40) : [[r.x + 25, r.x + r.w - 25]];
    const lamps = [];
    this.cables = [];
    const cols = ['#ff8fb8', '#ffc65c', '#7ad3e8', '#a3e2c6'];
    runs.forEach(([x0, x1], ri) => {
      const cx = (x0 + x1) / 2, len = (x1 - x0) * S;
      this.B(len, 0.78, 0.16, this.tm('furnitureHi'), cx, r.y + 22, 0.05, { r: 0.04 });
      this.B(len, 0.2, 0.34, this.tm('furniture'), cx, r.y + 38, 0.32, { r: 0.04 });
      const n = Math.max(2, Math.floor((x1 - x0 - 24) / 18));
      const lx = (i) => cx + (i - (n - 1) / 2) * 18;
      for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) lamps.push([lx(i), 0.42 + j * 0.1]);
      // patch cables that sway
      for (let c = 0; c < 2; c++) {
        const a = c, b = n - 1 - ((c + ri) % 2);
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(X(lx(a)), 0.5 + c * 0.1, Z(r.y + 33)), new THREE.Vector3(X(lx((a + b) / 2)), 0.25, Z(r.y + 45)), new THREE.Vector3(X(lx(b)), 0.62 - c * 0.1, Z(r.y + 33)));
        const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.012, 6), mat(cols[(ri * 2 + c) % 4]));
        m.castShadow = true;
        this.world.add(m);
        m.userData.dyn = true;
        this.cables.push(m);
      }
    });
    this.switchLamps = new THREE.InstancedMesh(G.ball, new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.9 }), lamps.length);
    const o = new THREE.Object3D();
    lamps.forEach(([x, y], i) => { o.position.set(X(x), y, Z(r.y + 31)); o.scale.setScalar(0.022); o.updateMatrix(); this.switchLamps.setMatrixAt(i, o.matrix); this.switchLamps.setColorAt(i, new THREE.Color('#1a2a33')); });
    cullable(this.switchLamps);
    this.world.add(this.switchLamps);
    this.switchLampCount = lamps.length;
    // operator stools tucked under the panels, clear of the doorway and the standing spots
    for (const x of [r.x + 30, r.x + r.w - 30]) { this.C(0.1, 0.03, mat('#3a3f5c'), x, r.y + 64, 0.3); this.C(0.018, 0.26, this.tm('metal'), x, r.y + 64, 0.04); }
  }

  buildDock() {
    if (ST.buildDock) return ST.buildDock(this); // stations.js (WS2) owns this room's look; the body below is the fallback
    const r = ROOMS.dock;
    // chute from the ship tube + a conveyor out to the truck
    this.B(0.34, 0.5, 0.36, this.tm('furnitureHi'), 1614, 470, 0.05, { r: 0.06 });
    this.B(1.5, 0.12, 0.36, mat('#3d4258'), 1690, 540, 0.3);
    for (let i = 0; i < 7; i++) this.C(0.025, 0.36, this.tm('metal'), 1630 + i * 22, 540, 0.33, { cast: false }).rotation.x = Math.PI / 2;
    for (const x of [1630, 1750]) this.B(0.06, 0.3, 0.3, this.tm('furniture'), x, 540, 0.04);
    // pallets of crates
    const crate = mat('#c49a68');
    for (const [x, y, n] of [[1520, 580, 3], [1580, 590, 2]]) for (let i = 0; i < n; i++) this.B(0.26, 0.22, 0.26, crate, x + (i % 2) * 6, y, 0.05 + i * 0.22, { r: 0.02 });
    // roll-up door frame on the east wall
    const frame = mat('#e6c27a', { metal: 0.4, rough: 0.5 });
    this.B(0.12, 1.1, 0.12, frame, r.x + r.w - 4, 460, 0.04);
    this.B(0.12, 1.1, 0.12, frame, r.x + r.w - 4, 606, 0.04);
    this.B(0.12, 0.16, 1.58, frame, r.x + r.w - 4, 533, 1.05);
    for (let i = 0; i < 4; i++) this.B(0.04, 0.05, 1.4, mat('#a08a5a'), r.x + r.w - 4, 533, 1.02 - i * 0.06, { cast: false });
    // the truck
    const tr = new THREE.Group();
    const white = mat('#ece7db', { rough: 0.5 });
    const gold = mat('#d9b25f', { rough: 0.45, metal: 0.2 });
    add(tr, G.box, white, 0.7, 0.48, 0, [1.4, 0.06, 0.78]);
    const bed = add(tr, G.box, white, 0.7, 0.3, 0, [1.4, 0.32, 0.8]);
    const side = new THREE.Mesh(G.plane, new THREE.MeshStandardMaterial({ map: canvasTex(512, 128, (g, w, h) => { g.fillStyle = '#ece7db'; g.fillRect(0, 0, w, h); g.fillStyle = '#b8902f'; g.font = '700 54px Inter, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('LOTLWORKS', w / 2, h / 2); }) }));
    side.scale.set(1.3, 0.3, 1);
    side.position.set(0.7, 0.3, 0.405);
    tr.add(side);
    const cab = add(tr, G.box, gold, 1.62, 0.42, 0, [0.44, 0.62, 0.8]);
    add(tr, G.box, mat('#0b0d16', { rough: 0.15 }), 1.82, 0.56, 0, [0.06, 0.24, 0.66]);
    for (const [x, z] of [[0.25, 0.4], [1.0, 0.4], [1.6, 0.4], [0.25, -0.4], [1.0, -0.4], [1.6, -0.4]]) {
      const wh = add(tr, G.cyl, mat('#22242e', { rough: 0.6 }), x, 0.12, z, [0.13, 0.07, 0.13]);
      wh.rotation.x = Math.PI / 2;
    }
    for (const z of [0.28, -0.28]) add(tr, G.ball, mat('#fff3c4', { emissive: '#fff3c4', ei: 2 }), 1.85, 0.3, z, 0.05);
    this.truckCrates = [];
    for (let i = 0; i < 3; i++) { const c = add(tr, G.box, crate, 0.3 + i * 0.4, 0.62, 0, 0.26); c.visible = false; this.truckCrates.push(c); }
    // the truck moves, so it gets a soft blob instead of a mapped shadow
    const tsh = new THREE.Mesh(G.disc, new THREE.MeshBasicMaterial({ map: glowTex(), color: '#000000', transparent: true, opacity: 0.6, depthWrite: false }));
    tsh.scale.set(1.35, 1, 0.7); tsh.position.set(0.95, 0.012, 0.05); tsh.renderOrder = 1;
    tr.add(tsh);
    tr.position.set(X(r.x + r.w + 8), 0, Z(533));
    this.world.add(tr);
    this.truckG = tr;
  }

  // Built-in furniture, used when interior.glb is unavailable.
  buildPlanningBasic() {
    const r = ROOMS.planning;
    // cork boards on the back wall, one either side of the doorway
    const door = doorOf('planning'), back = door.y === r.y;
    const runs = back ? [[r.x + 22, door.x - 42], [door.x + 42, r.x + r.w - 22]].filter(([a, b]) => b - a > 60) : [[r.x + 40, r.x + r.w - 40]];
    const pins = [];
    for (const [x0, x1] of runs) {
      const cx = (x0 + x1) / 2, len = (x1 - x0) * S;
      this.B(len, 0.85, 0.06, mat('#c9a06c', { rough: 1 }), cx, r.y + 12, 0.35);
      this.B(len + 0.1, 0.95, 0.04, this.tm('wood'), cx, r.y + 9, 0.3);
      const n = Math.max(1, Math.floor((x1 - x0 - 20) / 28));
      for (let row = 0; row < 2; row++) for (let i = 0; i < n; i++) pins.push([cx + (i - (n - 1) / 2) * 28, row]);
    }
    // fill order alternates between the boards so notes spread out as plans are written
    pins.sort((a, b) => (a[1] - b[1]) || (Math.sin(a[0] * 12.9898) - Math.sin(b[0] * 12.9898)));
    const stickies = pins.map(([x, row], i) => [x, 0.45 + row * 0.32 + (i % 3) * 0.06, ['#ffd27a', '#ff9fb8', '#9fe0b8', '#a8c8ff'][i % 4]]);
    this.stickyMax = stickies.length;
    this.stickyMesh = new THREE.InstancedMesh(G.box, new THREE.MeshStandardMaterial({ roughness: 0.9 }), stickies.length);
    const o = new THREE.Object3D();
    stickies.forEach(([x, y, c], i) => { o.position.set(X(x), y, Z(r.y + 17)); o.rotation.set(0, 0, Math.sin(i * 7.3) * 0.12); o.scale.set(0.2, 0.18, 0.01); o.updateMatrix(); this.stickyMesh.setMatrixAt(i, o.matrix); this.stickyMesh.setColorAt(i, new THREE.Color(c)); });
    cullable(this.stickyMesh).count = 3;
    this.world.add(this.stickyMesh);
    // whiteboard on wheels
    this.B(0.8, 0.6, 0.04, mat('#f7f6f2', { rough: 0.3 }), r.x + r.w - 52, r.y + 168, 0.45, { rotY: -0.5 });
    this.B(0.05, 0.45, 0.05, this.tm('metal'), r.x + r.w - 52, r.y + 168, 0.04);
  }

  buildAssembly() {
    if (ST.buildAssembly) return ST.buildAssembly(this); // stations.js (WS2) owns this room's look; the body below is the fallback
    const r = ROOMS.workbench;
    // conveyor belt across the room
    const beltY = r.y + 80;
    const door = doorOf('workbench'), back = door.y === r.y;
    this.beltRuns = back ? [[r.x + 35, door.x - 42], [door.x + 42, r.x + r.w - 35]].filter(([a, b]) => b - a > 80) : [[r.x + 35, r.x + r.w - 35]];
    for (const [x0, x1] of this.beltRuns) {
      const cx = (x0 + x1) / 2, len = (x1 - x0) * S;
      this.B(len, 0.08, 0.5, mat('#2b2f40', { rough: 0.6 }), cx, beltY, 0.34, { r: 0.1 });
      this.B(len + 0.1, 0.05, 0.56, this.tm('metal'), cx, beltY, 0.3, { r: 0.12 });
      for (const lx of [x0 + 10, cx, x1 - 10]) this.B(0.06, 0.3, 0.5, this.tm('furniture'), lx, beltY, 0.04);
    }
    this.beltBoxes = [];
    const boxM = [mat('#ff9f86'), mat('#ffc58a'), mat('#e9a7c9')];
    for (let i = 0; i < 6; i++) { const b = this.B(0.24, 0.2, 0.24, boxM[i % 3], r.x, beltY, 0.42, { r: 0.03, cast: false }); b.userData.dyn = true; this.beltBoxes.push(b); }
    // robotic arms
    this.robotArms = [];
    for (const ax of [r.x + 170, r.x + 400]) {
      const base = new THREE.Group();
      base.position.set(X(ax), 0.05, Z(beltY - 45));
      add(base, G.cyl, mat('#ff9f86', { rough: 0.4 }), 0, 0.06, 0, [0.16, 0.12, 0.16]);
      const turn = new THREE.Group();
      turn.position.y = 0.12;
      base.add(turn);
      const upper = new THREE.Group();
      turn.add(upper);
      add(upper, G.box, mat('#f2c14e', { rough: 0.4 }), 0, 0.25, 0, [0.07, 0.5, 0.07]);
      const elbow = new THREE.Group();
      elbow.position.y = 0.5;
      upper.add(elbow);
      add(elbow, G.ball, mat('#3a3f5c'), 0, 0, 0, 0.06);
      add(elbow, G.box, mat('#f2c14e', { rough: 0.4 }), 0, 0, 0.18, [0.06, 0.06, 0.36]);
      const tip = add(elbow, G.ball, mat('#ffd27a', { emissive: '#ff9a3c', ei: 0.3 }), 0, -0.02, 0.37, 0.045);
      this.world.add(base);
      this.robotArms.push({ turn, upper, elbow, tip, phase: ax * 0.01 });
    }
    // workbenches near the worker slots
    this.B(0.6, 0.3, 0.2, this.tm('wood'), r.x + r.w / 2, r.y + r.h - 16, 0.05, { r: 0.04 });
    for (const [x, y] of [[r.x + 130, r.y + 188], [r.x + r.w - 130, r.y + 188]]) {
      this.B(1.2, 0.05, 0.36, this.tm('wood'), x, y, 0.4, { r: 0.05 });
      for (const dx of [-0.5, 0.5]) this.B(0.05, 0.36, 0.32, this.tm('furniture'), x + dx * 100, y, 0.04);
      this.C(0.05, 0.08, mat('#c7cbe0', { metal: 0.6 }), x - 30, y, 0.45);
      this.B(0.16, 0.06, 0.1, mat('#e46a6a'), x + 35, y, 0.45);
    }
  }

  buildEngine() {
    if (ST.buildEngine) return ST.buildEngine(this); // stations.js (WS2) owns this room's look; the body below is the fallback
    const r = ROOMS.engine;
    // the big engine block with pistons
    this.B(1.5, 0.55, 0.7, mat('#4a5d55', { rough: 0.5, metal: 0.3 }), r.x + 97, r.y + 60, 0.05, { r: 0.08 });
    this.pistons = [];
    for (let i = 0; i < 4; i++) {
      this.C(0.09, 0.16, mat('#7d86a8', { metal: 0.6, rough: 0.35 }), r.x + 46 + i * 36, r.y + 60, 0.6);
      const p = this.C(0.06, 0.24, mat('#c7cbe0', { metal: 0.8, rough: 0.25 }), r.x + 46 + i * 36, r.y + 60, 0.62);
      p.userData.dyn = true;
      this.pistons.push(p);
    }
    this.flywheel = this.C(0.32, 0.08, mat('#2f3345', { metal: 0.5, rough: 0.4 }), r.x + 180, r.y + 60, 0.2);
    this.flywheel.rotation.z = Math.PI / 2;
    this.flywheel.position.y = 0.38;
    add(this.flywheel, G.box, mat('#e2bd6a'), 0, 0, 0.6, [0.4, 1.02, 0.1]);
    // pipes along the wall
    for (const [y, c] of [[0.85, '#7fe0b0'], [1.0, '#ffb38a']]) { const p = this.C(0.04, 4.2, mat(c, { rough: 0.4 }), r.x + r.w / 2, r.y + 10, y); p.rotation.z = Math.PI / 2; p.position.y = y; }
    // server racks with blinking LEDs
    const leds = [];
    for (let i = 0; i < 3; i++) {
      const rx = r.x + 274 + i * 46;
      this.B(0.4, 1.05, 0.4, mat('#232634', { rough: 0.5 }), rx + 40, r.y + 40, 0.05);
      for (let j = 0; j < 8; j++) for (let k = 0; k < 3; k++) leds.push([rx + 30 + k * 9, 0.2 + j * 0.1, r.y + 60]);
    }
    this.leds = new THREE.InstancedMesh(G.ball, new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1 }), leds.length);
    const o = new THREE.Object3D();
    leds.forEach(([x, y, z], i) => { o.position.set(X(x), y, Z(z) + 0.01); o.scale.setScalar(0.016); o.updateMatrix(); this.leds.setMatrixAt(i, o.matrix); this.leds.setColorAt(i, new THREE.Color('#123322')); });
    cullable(this.leds);
    this.world.add(this.leds);
    this.ledCount = leds.length;
    // terminals near the slots
    this.engineScreens = [];
    for (const x of [r.x + 5, r.x + 376]) {
      this.B(0.5, 0.42, 0.28, this.tm('furnitureHi'), x + 30, 838, 0.05, { r: 0.05 });
      const sm = new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#7fe0b0', emissiveIntensity: 0.4, emissiveMap: this.termTex(x) });
      const s = this.B(0.4, 0.24, 0.02, sm, x + 30, 826, 0.48);
      s.rotation.x = -0.3;
      this.engineScreens.push(sm);
    }
    // gauges
    for (let i = 0; i < 3; i++) {
      const g = this.C(0.07, 0.02, mat('#f4f1ea', { emissive: '#f4f1ea', ei: 0.2 }), r.x + 50 + i * 50, r.y + 98, 0.36);
      g.rotation.x = Math.PI / 2;
    }
  }

  termTex(seed) {
    return canvasTex(128, 80, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.font = '10px monospace';
      const rnd = mulberry(seed);
      for (let y = 12; y < h; y += 11) g.fillText('$ ' + Array.from({ length: 4 + rnd() * 10 }, () => 'abcdefgnpx01/_-'[(rnd() * 15) | 0]).join(''), 4, y);
    });
  }

  // Polish round 5 (WS3): the pneumatic runs are a low opaque rail set into the floor, never glass in the air. The
  // overhead glass tubes (1.25 m up, 22 % opacity) crossed the corridor between the Lobby and the Archive and read as a
  // ghost tube and rod in every Lobby close-up. Each run keeps its sim route (PIPE_* in sim.js, the capsule's timing)
  // drawn at floor level; the capsule rides on top of the rail as a lit bead (renderCapsules). The rail and its studs
  // use the collar and metal theme materials, so they merge into existing draws (mergeStatic): one draw fewer.
  // The order intake keeps its short drop: the capsule falls onto the hopper with no tube round it.
  buildPipes() {
    const rail = this.tm('collar'), stud = this.tm('metal');
    const RY = FLOOR_Y - 0.012; // the rail's centre line: about half of it shows on the room floors, a bit more in the aisles
    const mk = (pts2) => {
      const pts = pts2.map(([x, y]) => new THREE.Vector3(X(x), RY, Z(y)));
      const path = new THREE.CurvePath();
      for (let i = 1; i < pts.length; i++) if (pts[i].distanceTo(pts[i - 1]) > 0.001) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 8 * (pts.length - 1), 0.03, 6, false), rail);
      tube.scale.y = 0.7;
      tube.position.y = RY * 0.3; // scale.y squashes about y = 0: keep the centre line at RY
      tube.receiveShadow = true;
      this.world.add(tube);
      // a flat brass-toned stud at every bend and at both ends, where the run enters a machine
      for (const p of pts) { const j = add(this.world, G.ball, stud, p.x, RY + 0.004, p.z, 0.052); j.scale.y = 0.016; j.castShadow = false; j.receiveShadow = true; }
      return { path, rail: true };
    };
    this.pipes = new Map([
      [PIPE_TICKETS, mk(PIPE_TICKETS.map((p, i) => (i === PIPE_TICKETS.length - 1 ? [p[0], this.dispenserY] : p)))],
      [PIPE_SHIP, mk(PIPE_SHIP)],
      [PIPE_INTAKE, (() => {
        const a = new THREE.Vector3(X(900), PIPE_Y + 0.32, Z(62)), b = new THREE.Vector3(X(900), 0.97, Z(62));
        const path = new THREE.CurvePath();
        path.add(new THREE.LineCurve3(a, b));
        return { path };
      })()],
    ]);
  }

  *buildOutside() {
    // New York around the block: skyline, streets, truck roads, parks, cabs and the river (see city.js)
    const lots = LOTS.map((l) => ({ x0: l.x - LOT_HALF.x, x1: l.x + LOT_HALF.x, z0: l.z - LOT_HALF.z, z1: l.z + LOT_HALF.z, roadZ: l.z + Z(533) }));
    this.city = new City(this.scene, { lots, truckReach: TRUCK_REACH, streets: [{ x: (LOTS[0].x + LOTS[1].x) / 2 }], parks: PARKS }, { sliced: true });
    yield* this.city.build();
    this.city.setTier?.(this.quality);
    // the ground runs out to the painted skyline
    this.ground.geometry.dispose();
    this.ground.geometry = new THREE.CircleGeometry(this.city.skyline.radius + 1, 64);
    // a closed shell on every lot; the shown building's lifts off
    this.shells = [];
    for (const l of LOTS) { yield; this.shells.push(new Shell(this.scene, l.x, l.z, SHELL)); }
  }

  // Lay the open floor (and the light that shadows it) on the shown building's lot.
  placeFloor() {
    const l = LOTS[this.shown];
    this.floor.position.set(l.x, 0, l.z);
    this.shadowFrame = null; // setShadowFrame() puts the sun back on this lot
    this.setShadowFrame(this.blockView);
    // the room lights move with the floor (the shader works in world space)
    this.roomLamps.forEach((r, i) => {
      const [kx, ky, , , , kh] = LOOK[r.key].lamps[0]; // the key lamp: still.js casts the room's shadows from it
      RL.uRLPos.value[i].set(l.x + X(kx), Math.max(r.y, kh), l.z + Z(ky), this.T.lampI);
      RL.uRLRect.value[i].set(l.x + r.rect[0], l.z + r.rect[1], r.rect[2], r.rect[3]);
    });
    RL.uBLRect.value.x = l.x + X(-BL_PAD); RL.uBLRect.value.y = l.z + Z(-BL_PAD);
  }

  // Move the open floor to building i: park the old crew's visuals, bring out (or build) the new crew's, and drop
  // every effect in flight. Crew positions and headings keep coming straight from that building's simulation.
  showFloor(i) {
    for (const v of this.vis.values()) { this.floor.remove(v.parts.root); v.tag.style.display = 'none'; this.paintBubble(v.bubble, null); v.bShown = false; }
    this.shown = i;
    this.clearEffects();
    for (const w of this.sim.workers.values()) if (!w.gone) this.floor.add(figure(this.ensureVis(i, w).parts.root));
    for (const h of this.sim.handoffs) h.seen3d = true; // arcs already under way are not replayed
    this.seatForeman();
    this.placeFloor();
  }
  clearEffects() {
    for (const m of this.capsuleMeshes.values()) this.floor.remove(m);
    this.capsuleMeshes.clear();
    this.dropFloaterEls();
    this.floaterEls = new WeakMap(); // a floater still alive when this floor is shown again gets a new element
    if (this.sparks) { this.sparks.clear(); this.bits.clear(); }
    if (this.arcFx) this.arcFx.clear();
    this.shower = 0; this.inboxBounce = -1;
  }

  // The Foreman of the open floor (each factory has its own) takes his desk, under his own name. A model once built is
  // kept, one per look, so going from factory to factory only swaps them. While a new one is being linked the one before
  // him stays, under the name before: figure and name change together.
  seatForeman() {
    const F = foremanOf(this.shown), look = `${F.morph}|${F.hat}`, all = this.foremen || (this.foremen = new Map()), had = all.get(look);
    if (had && this.newLooks && this.newLooks.foreman === had.parts.root) return; // asked for again while he is being linked
    if (this.newLooks) this.newLooks.foreman = null; // changed again before the last look was up
    if (look === this.foremanLook) { this.nameForeman(); return; }
    const man = had || this.buildForeman(F);
    all.set(look, man);
    this.linkLook('foreman', man.parts.root, man.linked ? null : this.foremanParts, () => {
      if (this.foremanParts) this.floor.remove(this.foremanParts.root);
      man.linked = true;
      this.foremanLook = look;
      this.floor.add(man.parts.root);
      this.foremanParts = man.parts;
      this.foremanAnim = man.anim;
      this.nameForeman(); // the name of now: he may have been renamed meanwhile
    });
  }
  nameForeman() {
    const { name } = foremanOf(this.shown), tag = this.foremanTag && this.foremanTag.querySelector('span');
    if (tag && tag.textContent !== name) { tag.textContent = name; this.foremanTag.mk = (this.foremanTag.mk | 0) + 1; }
  }
  // His suit, headset and mug always; colour and hat from the Staff tab (sim.js foremanOf).
  buildForeman(F) {
    const parts = buildAxo(F.morph, F.hat, { headset: true, vest: '#2b3150', accent: '#e2bd6a', tie: '#b8323f' });
    parts.root.traverse((o) => { if (o.material && !Array.isArray(o.material)) crewLit(o.material); });
    dressCrew(parts, THREE, 0.3);
    parts.root.scale.setScalar(1.55);
    parts.root.position.set(X(FOREMAN_POS.x), FOREMAN_Y, Z(FOREMAN_POS.y + FOREMAN_DY));
    // his mug (round 10 idle life: axoanim sips from it), in the right mitten; one draw, cream glaze with a gold band
    // would be a second gold, so it is a soft dusk blue with a cream rim
    const hand = parts.arms && parts.arms[1] && parts.arms[1].hand;
    if (hand) {
      const mg = new THREE.CylinderGeometry(0.034, 0.03, 0.062, 14, 1, false);
      const hg = new THREE.TorusGeometry(0.017, 0.006, 6, 12, Math.PI);
      hg.rotateZ(-Math.PI / 2); hg.translate(0.034, 0, 0);
      const pos = [...mg.attributes.position.array, ...hg.attributes.position.array];
      const nor = [...mg.attributes.normal.array, ...hg.attributes.normal.array];
      const idx = [...mg.index.array, ...hg.index.array.map((v) => v + mg.attributes.position.count)];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setIndex(idx);
      mg.dispose(); hg.dispose();
      const mug = new THREE.Mesh(g, mat('#7f93c9', { rough: 0.35 }));
      mug.position.set(0.0, 0.02, 0.035);
      mug.castShadow = false;
      hand.add(mug);
      parts.mug = mug;
    }
    figure(parts.root);
    return { parts, anim: createAnim('foreman', parts) };
  }

  // Hand-off arcs (sim.handoffs), drawn by fx.js: a comet ribbon readable from the fitted camera, a parcel riding its
  // head (a rounded envelope for a report, a fluttering paper plane for a sub-hire ticket) with a sparkle stream,
  // and on arrival a soft ring, sparkles, a squash-bounce on the inbox pile and the Foreman's receive beat.
  // A fixed pool, so nothing is allocated while a shift runs.
  buildArcs() {
    if (!FX.Arcs || !this.sparks) return;
    this.arcFx = new FX.Arcs(this.floor, this.sparks, (a) => this.arcLanded(a));
    this.camLocal = new THREE.Vector3();
  }
  renderArcs(dt) {
    if (!this.arcFx) return;
    for (const h of this.handoffs || []) {
      if (h.seen3d) continue;
      h.seen3d = true;
      if (h.kind === 'card') continue; // The Secretary's task card hops over the counter itself (flyCards), no arc
      const fx0 = X(h.from.x), fz0 = Z(h.from.y), tx = X(h.to.x), tz = Z(h.to.y);
      // a report leaves from the sender's hands, a step toward the inbox so it never passes through their head, and
      // lands on top of the inbox pile; a sub-hire ticket hops from above one head to above the other
      const hire = h.kind === 'hire' || h.kind === 'call'; // a phone call hops head to head like a hiring ticket
      let fx = fx0, fz = fz0;
      const d0 = Math.max(0.05, Math.hypot(tx - fx0, tz - fz0));
      if (!hire) { const step = Math.min(0.22, d0 * 0.4); fx += ((tx - fx0) / d0) * step; fz += ((tz - fz0) / d0) * step; }
      const dist = Math.max(0.05, Math.hypot(tx - fx, tz - fz));
      const y0 = hire ? 0.9 : 0.42;
      const y1 = hire ? 0.9 : this.inboxTop();
      // tall enough to read from the fitted camera, even on the short hop from the inbox queue
      const peak = Math.max(y0, y1) + (hire ? 0.7 + dist * 0.14 : Math.max(1.25, dist * 0.5));
      this.arcFx.launch({ fx, fz, tx, tz, y0, y1, peak, life: hire ? 2.1 : Math.max(2.4, (h.dur || 0.9) * 2.6), color: h.color || '#c9c3b5', warm: hire ? '#fff3dc' : '#ffc98a', kind: hire ? 'hire' : 'report' });
    }
    this.camLocal.copy(this.camera.position).sub(this.floor.position);
    this.arcFx.update(dt, this.camLocal, this.time);
  }
  // the top of the Foreman's inbox pile (the parcel lands on it)
  inboxTop() { const n = Math.min(this.inboxCount, 12); return 0.24 + Math.floor(Math.max(0, n - 1) / 2) * 0.05 + 0.04; }
  arcLanded(a) {
    if (!this.sparks) return;
    const y = a.y1;
    if (a.kind === 'hire') {
      FX.ring(this.sparks, a.tx, y, a.tz, a.color, 0.55, 0.6);
      FX.sparkles(this.sparks, a.tx, y, a.tz, 7, a.color, 0.22, 0.5);
      return;
    }
    FX.ring(this.sparks, a.tx, y, a.tz, '#ffd9a8', 0.7, 0.65);
    FX.sparkles(this.sparks, a.tx, y + 0.04, a.tz, 8, a.color, 0.24, 0.7);
    this.inboxBounce = 0; // the pile squashes and bounces (renderFloor)
    this.fmReport = true; // the Foreman's receive beat (renderForeman)
  }

  // ---------- overlay ----------
  buildOverlay() {
    const ov = this.overlay;
    ov.innerHTML = '';
    this.labelEls = {};
    this.labelList = null;
    for (const key of Object.keys(ROOMS)) {
      const st = STATIONS[key];
      const el = document.createElement('div');
      el.className = 'f3-label';
      el.style.setProperty('--c', st.tint);
      el.innerHTML = `<i></i><b>${st.label}</b><span>${st.sub}</span><em class="f3-badge hidden"></em>` + (key === 'lobby' ? '<u class="f3-with"><i></i><b></b></u>' : '');
      ov.appendChild(el);
      this.labelEls[key] = { el, badge: el.querySelector('em'), last: -1, open: false, with: el.querySelector('.f3-with') };
    }
    this.foremanTag = this.mkTag(foremanOf(this.shown).name, '#e2bd6a', true);
    this.foremanBubble = this.mkBubble();
    this.deskTag = this.mkTag(FRONT_DESK_LOOK.name, (MORPHS[FRONT_DESK_LOOK.morph] || MORPHS.sky).ui, false);
    this.deskBubble = this.mkBubble();
    // one chip per closed building: status dot, name, what it is doing, and how many are on its floor
    this.shellEls = LOTS.map((_, i) => {
      const el = document.createElement('div');
      el.className = 'f3-label shell';
      el.style.display = 'none';
      el.innerHTML = `<i></i><b></b><span></span><em class="f3-badge hidden"></em><button type="button" class="nm-pen">${ICON('pencil')}</button><div class="sg hidden"></div>`;
      const pen = el.querySelector('.nm-pen');
      pen.title = `Rename ${factoryName(i)}`;
      pen.onclick = (e) => this.opts.onRename && this.opts.onRename(i, () => el.getBoundingClientRect(), e.detail ? null : () => pen);
      // the sign is a way in, like the building under it (its pencil is its own button)
      el.onclick = (e) => {
        if (e.target.closest('.nm-pen')) return;
        const go = e.target.closest('.sg-re') ? this.opts.onReply : this.opts.onBuilding; // Continue: straight to the reply box
        if (go) go(i);
      };
      ov.appendChild(el);
      return { el, dot: el.querySelector('i'), head: el.querySelector('b'), sub: el.querySelector('span'), badge: el.querySelector('em'), more: el.querySelector('.sg'), key: '', on: false, open: false };
    });
    const [hn, role] = harborerTag(STAFF.harborer.name);
    this.harborerTag = this.mkTag(hn, (MORPHS[STAFF.harborer.morph] || MORPHS.sky).ui, false);
    this.harborerTag.classList.add('aboard'); this.harborerTag.style.display = 'none';
    this.harborerTag.appendChild(document.createElement('em')).textContent = role;
    this.harborerTag.title = 'Open the harbor'; this.harborerTag.onclick = openHarbor;
    // and one over the ship on the river: the harbor's state in words, and the way into it
    const hb = document.createElement('div');
    hb.className = 'f3-label shell'; hb.style.display = 'none'; hb.innerHTML = '<i></i><b></b>';
    hb.onclick = openHarbor;
    ov.appendChild(hb);
    this.harborEl = { el: hb, text: hb.querySelector('b'), key: '', on: false, open: false };
    this.mergeEls = new Map(); // merged bubbles (3+ in one room saying the same thing), key -> element
    this.leads = []; // pool of hairline leaders from a nudged chip back to its anchor
    this.meas = null; // hidden twin that measures chips (made on the first frame, after this rebuild)
    // live feed lines arrive as "Name · what happened": set the name in bold (styling only, overlay.css)
    const tk = !this.tickObs && document.getElementById('ticker');
    if (tk && typeof MutationObserver === 'function') {
      this.tickObs = new MutationObserver((muts) => {
        for (const m of muts) for (const n of m.addedNodes) {
          const tx = n.nodeType === 1 && n.classList.contains('tick') && n.lastChild;
          if (!tx || tx.nodeType !== 3) continue;
          const at = tx.data.indexOf(' · ');
          if (at <= 0 || at > 24) continue;
          const b = document.createElement('b');
          b.textContent = tx.data.slice(0, at);
          tx.data = tx.data.slice(at);
          n.insertBefore(b, tx);
        }
      });
      this.tickObs.observe(tk, { childList: true });
    }
    // the hover card's activity line (app.js writes it in an inline mono font; overlay.css makes it Inter): set only
    // file and tool names in mono (round 8; guarded, so a different tooltip markup is left alone)
    const tt = !this.ttObs && ov.parentElement && ov.parentElement.querySelector('#tooltip');
    if (tt && typeof MutationObserver === 'function') {
      this.ttObs = new MutationObserver(() => {
        const line = tt.querySelector('div[style*="mono"]');
        if (!line || line.children.length || !line.textContent) return;
        const html = escapeHtml(line.textContent).replace(/(\$ [^]*$|[\w./\\-]+\.[A-Za-z0-9]{1,6}\b|\b(?:Read|Grep|Glob|Bash|Edit|Write|WebFetch|WebSearch|TodoWrite|NotebookEdit)\b)/g, '<code>$1</code>');
        if (html !== line.innerHTML) line.innerHTML = html;
      });
      this.ttObs.observe(tt, { childList: true });
    }
  }
  // The Staff tab renamed or restyled one of the staff (app.js applyStaff; changed = { foreman, secretary, harborer }):
  // swap their models in place; the name on the tag changes with the figure.
  setStaff(changed = { foreman: true, secretary: true, harborer: true }) {
    if (changed.foreman && this.foremanParts) this.seatForeman();
    if (changed.secretary && this.deskParts) this.buildFrontDeskClerk();
    if (changed.harborer && this.harborer) this.buildHarborer();
  }
  retag(el, name, morph) {
    if (!el) return; // the figures are built before the tags
    el.querySelector('span').textContent = name;
    el.style.setProperty('--c', (MORPHS[morph] || MORPHS.sky).ui);
    el.mk = (el.mk | 0) + 1; // measure it again
  }
  mkTag(name, color, gold) {
    const el = document.createElement('div');
    el.className = 'f3-tag' + (gold ? ' gold' : '');
    el.style.setProperty('--c', color);
    el.innerHTML = gold ? `${ICON('crown')}<span>${escapeHtml(name)}</span>` : `<i></i><span>${escapeHtml(name)}</span>`;
    this.overlay.appendChild(el);
    return el;
  }
  mkBubble() {
    const el = document.createElement('div');
    el.className = 'f3-bubble hidden';
    this.overlay.appendChild(el);
    return { el, key: '' };
  }

  // ---------- sim hooks (called by each BuildingSim, i = building) ----------
  simReset(i) {
    for (const v of this.vises[i].values()) this.removeVis(v);
    this.vises[i].clear();
    if (i === this.shown) this.clearEffects();
  }
  removeVis(v) {
    this.floor.remove(v.parts.root);
    v.tag.remove();
    v.bubble.el.remove();
  }
  simGone(i, w) {
    const v = this.vises[i].get(w.id);
    if (v) { this.removeVis(v); this.vises[i].delete(w.id); }
  }
  // A worker's meshes are built when their building is (or becomes) the one shown, and kept until they leave.
  ensureVis(i, ent) {
    let v = this.vises[i].get(ent.id);
    if (v) return v;
    const parts = buildAxo(ent.morph, ent.hat, { accent: ent.color }); // vest in the morph's color, same as the portraits
    parts.root.traverse((o) => { if (o.material && !Array.isArray(o.material)) crewLit(o.material); });
    dressCrew(parts, THREE);
    parts.root.visible = false;
    const tag = this.mkTag(ent.name, ent.color, false);
    tag.style.display = 'none';
    if (ent.hire) { tag.classList.add('hire'); tag.insertAdjacentHTML('beforeend', ICON('star')); }
    v = { parts, tag, bubble: this.mkBubble() };
    this.vises[i].set(ent.id, v);
    return v;
  }
  simSpawn(i, w) {
    const ent = this.sims[i].workers.get(w.id);
    if (!ent || i !== this.shown || this.vises[i].has(w.id)) return;
    this.floor.add(figure(this.ensureVis(i, ent).parts.root));
  }

  // Bursts the sim asks for: paper confetti with a soft ring (sub-hire arrivals, reports, shipments), an error's
  // red-peach puff and storm cloud, or a grey puff for a failed shipment. Looks only (fx.js draws from its own random).
  simBurst(i, x, y, kind, n, h) {
    // only while the 3D floor is drawn: particles only age in renderFloor, so ones spawned behind the blueprint
    // would pile up frozen and all appear at once on the way back
    if (!this.active || i !== this.shown || !this.floor.visible || !this.sparks) return;
    const px = X(x), pz = Z(y), py = h * S;
    if (kind === 'smoke') {
      if (n <= 10) { FX.errorCloud(this.bits, px, 0.98, pz); return; }
      for (let k = 0; k < Math.min(n, 14); k++) {
        const j = this.bits.spawn(FX.FRAME.puff, px + (FX.rnd() - 0.5) * 0.4, py, pz + (FX.rnd() - 0.5) * 0.4, (FX.rnd() - 0.5) * 0.3, 0.35 + FX.rnd() * 0.3, (FX.rnd() - 0.5) * 0.3, 0.38, 1.4, '#a7a3b8', 0.45);
        this.bits.curve[j] = FX.CURVE.puff; this.bits.spin[j] = (FX.rnd() - 0.5);
      }
      return;
    }
    if (!n) return;
    FX.popConfetti(this.bits, this.sparks, px, Math.max(0.3, py), pz, Math.min(n, 16));
  }

  // Station effects while someone works, for the floor that is shown: Archive pages that drift and flutter, Engine
  // steam puffs, Assembly spark streaks with a hot glow, Switchboard electric twinkles, Radio signal rings off the
  // dish.
  simAmbient(sim, dt) {
    const fx3d = this.active && sim === this.sim && this.floor.visible && this.sparks;
    const R = FX.rnd, F = FX.FRAME, C = FX.CURVE, A = this.sparks, B = this.bits;
    for (const w of sim.workers.values()) {
      if (w.state !== 'work' || !w.cur || w.path.length || w.gone) continue;
      const st = w.cur.station;
      Math.random(); // keep the draw the sim has always made, so a seeded floor plays out the same
      if (!fx3d) continue;
      const fx = Math.sin(w.face), fz = Math.cos(w.face);
      const hx = X(w.x) + fx * 0.22, hz = Z(w.y) + fz * 0.22;
      const q = R();
      if (st === 'workbench') {
        if (q < dt * 20) { const i = A.spawn(F.streak, hx, 0.46, hz, (R() - 0.5) * 1.8, 0.9 + R() * 1.3, (R() - 0.5) * 1.8, 0.2 + R() * 0.07, 0.38 + R() * 0.15, R() < 0.5 ? '#ffd27a' : '#ffad66'); A.align[i] = 1; A.grav[i] = 7; A.floorY[i] = 0.07; }
        if (q < dt * 5) { const i = A.spawn(F.glow, hx, 0.46, hz, 0, 0, 0, 0.32, 0.24, '#ffcf8a', 0.75); A.curve[i] = C.pop; }
      } else if (st === 'archive') {
        // pages and puffs near a head (polish round 1): at most HEAD_PUFFS live a room, above and behind the head
        // (north, away from the open side), never over a face
        if (q < dt * 1.6 && this.headPuff(w, 2.2)) { const i = B.spawn(F.page, X(w.x) - fx * 0.06 + (R() - 0.5) * 0.16, 0.8, Z(w.y) - 0.12, (R() - 0.5) * 0.1, 0.22 + R() * 0.1, -0.04, 0.18, 2.2, '#f6f0e2'); B.curve[i] = C.hold; B.spin[i] = (R() - 0.5) * 3; B.wob[i] = 0.3; B.wobF[i] = 5 + R() * 3; B.grav[i] = 0.2; B.floorY[i] = 0.075; }
      } else if (st === 'engine') {
        if (q < dt * 2.5 && this.headPuff(w, 1.3)) { const i = B.spawn(F.puff, X(w.x) - fx * 0.06, 0.84, Z(w.y) - 0.12, (R() - 0.5) * 0.1, 0.3, -0.05, 0.24, 1.3, '#e3e9f0', 0.42); B.curve[i] = C.puff; B.spin[i] = (R() - 0.5) * 0.8; }
      } else if (st === 'switchboard') {
        if (q < dt * 7) { const i = A.spawn(R() < 0.5 ? F.sparkle : F.dot, hx + (R() - 0.5) * 0.35, 0.42 + R() * 0.3, hz + (R() - 0.5) * 0.1, (R() - 0.5) * 0.2, 0.15, 0, 0.13 + R() * 0.06, 0.3 + R() * 0.2, R() < 0.8 ? '#8fe3f5' : '#d6f6ff', 0.95); A.curve[i] = C.twinkle; }
      } else if (st === 'antenna') {
        if (q < dt * 1.4 && this.anim.dish) {
          const v = this.anim.dish.getWorldPosition(this.tmpV2);
          const i = FX.ring(A, v.x - this.ox, v.y + 0.25, v.z - this.oz, '#b9a3ff', 1.35, 1.3, 0.6);
          A.vy[i] = 0.25;
        }
        if (q < dt * 3) { const i = A.spawn(F.dot, X(w.x), 0.7, Z(w.y), 0, 0.35, 0, 0.11, 0.9, '#c4b0ff', 0.8); A.curve[i] = C.twinkle; }
      }
    }
    // steam from the engine's boiler when busy: soft puffs that swell as they rise
    if (fx3d && sim.stationLight.engine > 0.1 && R() < dt * 6 * sim.stationLight.engine) {
      const r = ROOMS.engine;
      const i = B.spawn(F.puff, X(r.x + 46 + ((R() * 4) | 0) * 36), 0.9, Z(r.y + 60), (R() - 0.5) * 0.12, 0.42, 0.05, 0.34, 1.9, '#d9dfe8', 0.4);
      B.curve[i] = C.puff; B.spin[i] = (R() - 0.5) * 0.6; B.drag[i] = 0.4;
    }
  }

  // A slot for one more page or puff over the heads of w's room (at most HEAD_PUFFS live a room); true = spawn it.
  headPuff(w, life) {
    const room = roomOf(w.x, w.y), now = this.time, m = this.puffs || (this.puffs = new Map());
    let a = m.get(room);
    if (!a) m.set(room, (a = []));
    let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] > now) a[n++] = a[i];
    a.length = n;
    if (n >= HEAD_PUFFS) return false;
    a.push(now + life);
    return true;
  }

  // ---------- theme / quality ----------
  setTheme(name) { this.themeName = name; this.T = THEMES[name]; this.applyTheme(); }
  applyTheme() {
    const T = this.T, night = this.themeName === 'night';
    this.scene.background = new THREE.Color(T.fog); // city.setTheme() below swaps in its sky gradient
    this.scene.fog.color.set(T.fog);
    this.scene.fog.near = T.fogNear; this.scene.fog.far = T.fogFar;
    this.hemi.color.set(T.hemiSky); this.hemi.groundColor.set(T.hemiGround); this.hemi.intensity = T.hemi;
    this.sun.color.set(T.sun); this.sun.intensity = T.sunI;
    setTone(this.renderer, T.tone, T.exposure);
    // AgX keeps dusk purples and lamp ambers apart at night; by day it greys the cream, so day uses Neutral
    const set = (k, c, o = {}) => { const m = this.tm(k); m.color.set(c); if (o.rough != null) m.roughness = o.rough; if (o.metal != null) m.metalness = o.metal; if (o.emissive) { m.emissive.set(o.emissive); m.emissiveIntensity = o.ei ?? 1; } };
    set('ground', T.ground); set('base', T.base, { rough: 0.6, emissive: T.floorGlow }); set('aisle', T.aisle, { rough: 0.7, emissive: T.floorGlow });
    set('line', T.line, { emissive: T.line, ei: night ? 0.35 : 0.05 });
    set('wall', T.wall, { rough: 0.9 }); set('wallTop', T.wallTop); set('furniture', T.furniture, { rough: 0.8 }); set('furnitureHi', T.furnitureHi, { rough: 0.78 });
    set('metal', T.metal, { metal: 0.5, rough: 0.45 }); set('collar', night ? COLLAR.night : COLLAR.day, { metal: 0.3, rough: 0.5 }); set('wood', T.wood, { rough: 0.72 });
    // floors: a warm neutral with the room's identity colour at 20 to 30 percent; photo wood keeps a wood hue
    if (!this.capGlowIdx && this.roomLamps) { this.capGlowIdx = {}; this.roomLamps.forEach((l, i) => { this.capGlowIdx[l.key] = i; }); }
    for (const [k, m] of Object.entries(this.roomMats)) {
      const c = m.userData.floorKind && this.capGlowIdx ? this.floorU.uFloorTint.value[this.capGlowIdx[k]] : m.color;
      c.set(LOOK[k].floor[night ? 0 : 1]).multiplyScalar(m.userData.kind === 'wood' ? 1.15 : 1.12);
    }
    for (const m of Object.values(this.themed)) if (m.userData.boost) m.color.multiplyScalar(m.userData.boost);
    // wall-top rails: the theme's wall top mixed toward each room's station colour (as hex, like the old per-room materials)
    if (this.capMat && this.capGlowIdx) { const U = this.capMat.userData.capU; for (const [k, i] of Object.entries(this.capGlowIdx)) U.uCapCol.value[i].set(LOOK[k].cap[night ? 0 : 1]); }
    this.scene.environmentIntensity = T.env;
    // the crew's soft outline (axo3d AXO_LOOK, floor detail only): dusk ink at night, warm umber by day
    if (AXO_LOOK) { const oc = new THREE.Color(night ? CREW_OUTLINE.night[0] : CREW_OUTLINE.day[0]); AXO_LOOK.outline.value.set(oc.r, oc.g, oc.b, night ? CREW_OUTLINE.night[1] : CREW_OUTLINE.day[1]); }
    this.loadEnv(this.themeName);
    RL.uBLK.value.set(T.lampI * T.hall, T.fill, T.sunIn, T.crew);
    this.bulbMat.emissiveIntensity = T.bulb;
    this.shadeMat.emissiveIntensity = T.shade * 0.18; // a soft glowing back from above, not a second bulb
    this.poolRest = new THREE.Color(T.poolRest);
    this.tierLook();
    this.shadowDirty = 3;
    if (this.windowMat && this.windowMat.userData.scenes) { const m = this.windowMat; m.map = m.emissiveMap = m.userData.scenes[night ? 0 : 1]; m.color.set(night ? '#4a4a60' : '#b9b9b9'); m.emissive.set('#ffffff'); m.emissiveIntensity = night ? 0.95 : 0.35; }
    else if (this.windowMat) { this.windowMat.emissive.set(T.window); this.windowMat.emissiveIntensity = night ? T.windowI : 0; this.windowMat.color.set(night ? '#1b2238' : '#a9c6de'); } // polish round 6: daylight, not a night town, behind the glass by day
    if (this.city) this.city.setTheme(this.themeName);
    if (this.shells) for (const sh of this.shells) sh.setTheme(night);
    if (this.imats) this.imats.sync(T);
    this.decor?.applyTheme?.(this.themeName, this.T);
    this.set?.applyTheme(this.themeName);
  }
  // What of the theme depends on the quality: all a change of tier has to set.
  tierLook() {
    this.contact.material.opacity = this.T.contact * (this.post ? 0.6 : 1);
    if (this.post) this.post.setLook(this.T.post);
  }
  // q: 'auto' | 'high' | 'balanced' | 'low'. Auto picks its starting tier again (and may step once more).
  setQuality(q) {
    if (q === 'auto') {
      this.auto = true;
      this.autoState = { ema: 0, up: 0, down: 0, steppedUp: false, steppedDown: false, hold: AUTO.grace };
      q = integratedGPU(this.renderer) ? 'balanced' : 'high';
    } else this.auto = false;
    this.changeTier(TIERS[q] ? q : 'high');
  }
  // Low <-> the others changes every material's shader (shadows, and the target they draw for). Built on the spot that was
  // one frozen frame of up to 20 s on a busy laptop, just when Auto wanted to help (round 8). So the new set links in
  // parallel while the old tier keeps drawing, and the switch comes when it is ready (LINK_MAX s at most).
  changeTier(t, then) {
    const n = (this.tierN = (this.tierN || 0) + 1), r = this.renderer, cfg = TIERS[t];
    let post = null; // the post stack of the tier that comes, linked with the rest
    const gone = () => this.tierN !== n || this.disposed;
    const go = () => { if (gone()) { if (post) post.dispose(); return; } this.tierN++; this.setTier(t, post); if (then) then(); };
    if (!r.compileAsync || !!cfg.shadow === r.shadowMap.enabled) { go(); return; }
    if (!this.linked) { go(); this.linkT0 = 0; return; } // still loading: the first frame waits for the new set instead
    if (cfg.post && !this.post) { post = this.makePost(); if (post) { post.setTier(cfg); this.setupStill(post); } }
    const ready = inSlices(this.linkTier({ shadow: !!cfg.shadow, post, gone }), 8).catch(() => {}); // a failure: built in the first frame instead
    Promise.race([ready, new Promise((res) => setTimeout(res, LINK_MAX * 1000))]).then(go);
  }
  // Everything tier `next` draws with, a few meshes at a time. In one go that alone held the page for a second, and three.js
  // only waits for the program a material used last: the old tier, still drawing, hid the new ones, so they were not linked.
  *linkTier(next) {
    const list = [], sky = this.skyTwin();
    this.firstSeen().traverseVisible((o) => { if (o.material) list.push(o); });
    if (sky) list.push(sky);
    yield* this.compileParts(list, next);
    if (next.post && !next.gone()) yield next.post.compileAsync();
    yield this.programsIdle();
    for (const p of [...this.renderer.info.programs]) { if (next.gone()) return; if (!p.isReady || p.isReady()) { p.getUniforms(); p.getAttributes(); } yield; }
  }
  // three.js makes the sky's material itself, inside the first frame that draws it for a new target, and that frame waited
  // 0.5 to 1.5 s for its link. This mesh is never drawn; it has the same shader (WebGLBackground), so that one is there.
  skyTwin() {
    const bg = this.scene.background;
    if (!bg || !bg.isTexture) return null;
    if (!this.skyMesh) {
      const lib = THREE.ShaderLib.background, geo = new THREE.PlaneGeometry(2, 2).deleteAttribute('normal');
      const m = new THREE.ShaderMaterial({ name: 'BackgroundMaterial', uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, depthTest: false, depthWrite: false, fog: false });
      Object.defineProperty(m, 'map', { get() { return this.uniforms.t2D.value; } });
      this.skyMesh = new THREE.Mesh(geo, m);
    }
    const m = this.skyMesh.material;
    m.uniforms.t2D.value = bg; m.toneMapped = THREE.ColorManagement.getTransfer(bg.colorSpace) !== THREE.SRGBTransfer;
    return this.skyMesh;
  }
  // What the next frames show, as a root for compileAsync: everything visible, and the particle pools hidden while empty.
  firstSeen() {
    const vis = new THREE.Object3D();
    vis.traverse = vis.traverseVisible = (f) => {
      this.scene.traverseVisible((o) => { if (!o.isLight) f(o); });
      this.scene.traverse((o) => { if (o.userData.linkEarly && !o.visible) f(o); }); // hidden now, drawn within the first seconds
    };
    return vis;
  }
  // Draw tier t (post: its stack, when changeTier() made it ahead). Shadows only recompile the materials when they switch on or off (Low <-> the others).
  setTier(t, post = null) {
    const cfg = TIERS[t];
    this.quality = t;
    this.city?.setTier?.(t);
    if (this.sparks) this.sparks.keep = this.bits.keep = t === 'low' ? 0.5 : 1; // low quality: half the particles
    const shadows = !!cfg.shadow;
    if (shadows !== this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.enabled = shadows;
      const again = (o) => { if (o.material) o.material.needsUpdate = true; };
      this.scene.traverse(again);
      // also those not on the floor; they are linked anew before they come back
      if (this.foremen) for (const man of this.foremen.values()) { man.parts.root.traverse(again); man.linked = man.parts === this.foremanParts; }
    }
    if (shadows && this.sun.shadow.mapSize.x !== cfg.shadow) {
      this.sun.shadow.mapSize.setScalar(cfg.shadow);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    this.shadowDirty = 3;
    this.dyn = { i: cfg.post ? this.dyn.i : 0, ema: 0, slow: 0, fast: 0, hold: 1 };
    this.renderScale = cfg.post ? RENDER_SCALES[this.dyn.i] : 1;
    this.setupPost(post);
    this.tierLook(); // not applyTheme(): that paints the whole town's ground again (0.25 s) for the same colours
    this.resize();
  }
  // High and Balanced get the post stack (AO, bloom, grade, tilt-shift); Low renders straight to the canvas.
  makePost() { try { return new Post(this.renderer, this.scene, this.camera); } catch (e) { console.warn('post stack unavailable', e); return null; } }
  setupPost(made) {
    const cfg = TIERS[this.quality];
    if (cfg.post && !this.post) this.post = made || this.makePost();
    else if (!cfg.post && this.post) { this.post.dispose(); this.post = null; }
    if (this.post) { this.post.setTier(cfg); this.post.setScale(this.renderScale); this.setupStill(); }
  }
  // The kept picture (still.js) belongs to the post stack; ?still=0 or factory.scene3d.stillOff turns it off.
  setupStill(post = this.post) {
    if (!post || post.still || this.stillFailed || !this.roomLamps || /[?&]still=0(&|$)/.test(location.search)) return;
    try {
      const st = new Still(this.renderer, this.scene, this.camera, { sun: this.sun, floor: this.floor, lamps: { pos: RL.uRLPos.value, rect: RL.uRLRect.value, color: RL.uRLColor.value, level: () => this.T.lampI },
        focus: () => this.cam.r, over: [this.capMaterial()],
        town: () => (this.blockView || !this.city ? null : [...(this.city.trees || []), ...(this.city.bldSets || []), this.city.poles, this.city.nearBlocks, this.city.nearRoofs, ...this.shells.flatMap((sh, i) => (i === this.shown ? [] : [sh.body, sh.metal, sh.roof]))].filter((m) => m && m.isMesh && !m.userData.noCast)) });
      post.still = st;
      post.setSize(...post.css);
      // these change inside their shaders only: the wall caps glow with their room's work, the lamp shades swing
      this.capMaterial().userData.over = true;
      this.floor.traverse((o) => { const m = o.material; if (m && m.customProgramCacheKey && /\|sway/.test(m.customProgramCacheKey())) m.userData.live = true; });
    } catch (e) { console.warn('kept picture unavailable', e); }
  }
  // Once a frame, before drawing. Whatever goes wrong in there, the normal path goes on without it.
  updateStill(rawDt) {
    const st = this.post && this.post.still;
    if (!st) return;
    try {
      st.on = !this.stillOff;
      const fog = this.scene.fog, env = this.scene.environment;
      const rest = this.lift.every((v) => v === 0 || v === 1) && !this.cam.flight && !this.arrival && !this.dragging && !this.camMovingUser;
      if (this.sun.shadow.needsUpdate) st.mark(); // something that casts has changed
      // lamps that blink or brighten with their room's work: known to be alive, not found out by taking three pictures again
      // for each. Looked at once more when the models have taken the stand-ins' place (stations.js)
      if (this.glowArms !== this.robotArms || this.glowMast !== this.anim.mastLight) {
        this.glowArms = this.robotArms; this.glowMast = this.anim.mastLight;
        for (const o of [this.anim.archiveLamp, this.anim.dishTip, this.anim.mastLight, ...this.robotArms.map((a) => a.tip)]) if (o && o.material) o.material.userData.live = true;
      }
      const list = this.stillCrew || (this.stillCrew = []);
      list.length = 0;
      if (this.floor.visible) {
        const put = (P) => { if (P && P.root.visible && P.root.parent === this.floor) { const p = P.root.position; list.push({ x: this.ox + p.x, z: this.oz + p.z, r: 0.15 * this.charScale, h: 0.62 * this.charScale }); } };
        for (const w of this.workers.values()) { const v = !w.gone && w.state !== 'hidden' && this.vis.get(w.id); if (v) put(v.parts); }
        put(this.foremanParts); put(this.deskParts);
      }
      st.setCrew(list);
      // what eases into place inside shaders only, where the watch cannot see it: the haze over the streets, a billboard folding away
      st.ease = `${this.city.uniforms.uFogK.value.toFixed(2)}|${(this.city.liftK || 0).toFixed(2)}|${this.shells.map((sh) => sh.lowK).join()}|${(this.warmK ?? 1).toFixed(2)}`;
      st.update(rawDt, rest, `${this.themeName}|${this.quality}|${this.renderScale}`, `${this.blockView}|${this.shown}|${this.focus}`, `${env && env.uuid}|${fog.near.toFixed(1)}|${fog.far.toFixed(1)}|${this.hoverBuilding}`, this.paced);
      if (!this.stillChecked && st.phase === 'up') { this.stillChecked = true; if (st.broken) throw new Error('a shader did not link'); }
    } catch (e) { this.dropStill(e); }
  }
  dropStill(e) {
    console.warn('kept picture off, the normal path draws', e);
    this.stillFailed = true;
    const st = this.post && this.post.still;
    if (st) { this.post.still = null; try { st.dispose(); } catch { /* the context may be gone */ } }
  }
  // Every drawn frame: dynamic resolution (High and Balanced), then Auto's tier steps. Frame times over 0.25 s are
  // stalls (a screenshot, a hidden tab, a shader compile), not a slow machine, and restart both windows.
  watchPerf(dt) {
    const d = this.dyn, a = this.autoState;
    if (dt > 0.25 || dt <= 0) { d.slow = d.fast = 0; a.up = a.down = 0; return; }
    if (this.post) {
      d.ema = d.ema ? d.ema + (dt * 1000 - d.ema) * 0.08 : dt * 1000;
      const moving = this.camMovingUser ?? this.camMoving;
      // where a still camera rests: 100 %, except that Balanced draws the block view (the whole town, softened by the
      // tilt-shift anyway) at RENDER_SCALES[blockScale]
      const rest = this.blockView && !(this.post.still && this.post.still.on) ? TIERS[this.quality].blockScale || 0 : 0;
      d.rest = moving ? 0 : (d.rest || 0) + dt;
      // polish round 1: a still camera is the frame people read, so it always draws at 100 % (back within
      // DYN.settle s of the camera coming to rest); only a moving camera trades sharpness for pace: 85 % after
      // DYN.downAfter s over DYN.slowMs, 72 % only after DYN.deepAfter s under 24 fps (DYN.deepMs)
      // (with the kept picture at once: it is taken at the size the camera rests at)
      if (!moving && d.rest >= (this.post.still && this.post.still.on ? 0.15 : DYN.settle) && d.i !== rest) {
        d.i = rest; d.slow = d.deep = d.fast = 0; d.hold = 0.75; d.ema = 0; d.byMove = false;
        this.renderScale = RENDER_SCALES[rest];
        this.post.setScale(this.renderScale);
      } else if (d.hold > 0) d.hold -= dt;
      else {
        d.slow = d.ema > DYN.slowMs && moving ? d.slow + dt : 0;
        d.deep = d.ema > DYN.deepMs && moving ? (d.deep || 0) + dt : 0;
        d.fast = d.ema < DYN.fastMs ? d.fast + dt : 0;
        let i = d.i;
        if (moving && i === 0 && d.slow >= DYN.downAfter) { i = 1; d.byMove = true; }
        else if (moving && i === 1 && d.deep >= DYN.deepAfter) { i = 2; d.byMove = true; }
        else if (d.fast >= DYN.upAfter && i > rest) i--;
        if (i !== d.i) {
          d.i = i; d.slow = d.fast = 0; d.hold = 0.75; d.ema = 0;
          this.renderScale = RENDER_SCALES[i];
          this.post.setScale(this.renderScale);
        }
      }
    }
    // Auto: frames that take samples for the kept picture (still.js) do extra work, and a window in the background is slow on purpose:
    // neither counts. A finished picture is so cheap that it never argues for a step up, but if even that is slow, down
    const st = this.post && this.post.still, kept = !!st && st.done;
    if (!this.auto || this.away || (st && !kept && (st.n > 0 || st.showing))) return;
    a.ema = a.ema ? a.ema + (dt - a.ema) * 0.08 : dt;
    if (a.hold > 0) { a.hold -= dt; return; }
    const fps = 1 / a.ema, k = TIER_ORDER.indexOf(this.quality);
    a.up = fps > AUTO.upFps && !kept ? a.up + dt : 0;
    a.down = fps < (this.paced ? AUTO.restFps : AUTO.downFps) ? a.down + dt : 0; // (a page left alone aims at 30)
    // never oscillate: one step up per session at most, and none after a step down
    if (a.up >= AUTO.upAfter && !a.steppedUp && !a.steppedDown && k < TIER_ORDER.length - 1) {
      a.steppedUp = true; this.autoStep(TIER_ORDER[k + 1]);
    } else if (a.down >= AUTO.downAfter && k > 0) {
      a.steppedDown = true; this.autoStep(TIER_ORDER[k - 1]);
    }
  }
  autoStep(t) {
    const a = this.autoState;
    a.up = a.down = 0; a.ema = 0; a.hold = LINK_MAX + 5; // no second step while the new tier's shaders are being built
    this.changeTier(t, () => { a.ema = 0; a.hold = AUTO.grace; this.opts.onQuality && this.opts.onQuality(t); });
  }
  // the shown floor has a shift with crew on it (dynamic resolution may trade sharpness for pace then)
  floorBusy() {
    const sim = this.sims[this.shown];
    return !!sim && sim.shift && sim.shift.state === 'running' && sim.workers.size > 0;
  }
  // For the perf readout: "Balanced · 85 %"
  qualityLabel() { return `${TIERS[this.quality].label} · ${Math.round(this.renderScale * 100)} %`; }
  setActive(on) {
    this.active = on;
    this.canvas.style.display = on ? '' : 'none';
    this.overlay.style.display = on ? '' : 'none';
    if (!on) return;
    // lids only move while this view is drawn: a focus change made in the blueprint is already in place here
    if (this.shown !== this.focus) this.showFloor(this.focus);
    else if (this.sparks) { this.sparks.clear(); this.bits.clear(); } // nothing stale from before the switch
    for (let i = 0; i < this.lift.length; i++) this.lift[i] = i === this.focus && !this.blockView ? 1 : 0;
    this.resize();
  }

  // ---------- camera ----------
  // The canvas at the panel's size, touched only when that changed (setting it flushes the whole graphics queue).
  sizeCanvas() {
    const el = this.canvas.parentElement;
    this.cw = el.clientWidth; this.ch = el.clientHeight;
    if (!this.cw || !this.ch) return 0;
    // High renders through the post stack with 4x MSAA at device resolution (capped at 1.5x); Balanced and Low at
    // most 1x. Dynamic resolution scales only the post stack's passes (post.setScale), never the canvas or overlay.
    const dpr = Math.min(TIERS[this.quality].dpr, this.quality === 'high' ? Math.max(1, window.devicePixelRatio || 1) : window.devicePixelRatio || 1);
    const key = `${this.cw}|${this.ch}|${dpr}`;
    if (key !== this.sizeKey) {
      this.sizeKey = key;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(this.cw, this.ch, false);
    }
    return dpr;
  }
  resize() {
    const dpr = this.sizeCanvas();
    if (!dpr) return;
    if (this.post) this.post.setSize(this.cw, this.ch, dpr);
    this.canvas.style.width = this.cw + 'px';
    this.canvas.style.height = this.ch + 'px';
    this.camera.aspect = this.cw / this.ch;
    this.camera.updateProjectionMatrix();
    this.slideFree(0);
    // sprite sizes are in meters: pixels per meter at distance 1 for this projection
    const pxm = (this.ch * dpr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    for (const p of [this.sparks, this.bits]) if (p) { p.material.uniforms.scale.value = pxm; p.material.uniforms.aspect.value = this.cw / this.ch; }
    // at rest a refit snaps; mid-flight it only moves the destination, so the glide carries on to the new framing
    if (this.cam.fitted) this.fit(this.cam.flight ? 'retarget' : true);
  }
  // The px the open panels take from each side of the window (layout.js). The middle of what is left becomes the middle
  // of the picture: the projection slides there (setViewOffset), so orbit, zoom, follow, picking and every label keep
  // working as they are. A fitted camera also refits to the free size.
  setFree(f, snap) {
    const o = this.free || { l: 0, t: 0, r: 0, b: 0 };
    if (f.l === o.l && f.t === o.t && f.r === o.r && f.b === o.b && !snap) return;
    this.free = f;
    if (snap || !this.off) this.off = { x: (f.l - f.r) / 2, y: (f.t - f.b) / 2 };
    this.slideFree(0);
    if (this.cam.fitted && this.cw && !this.arrival) this.fit(this.cam.flight ? 'retarget' : snap);
  }
  // One step of the slide (about 0.6 s, eased at both ends), and the projection that goes with it.
  slideFree(dt) {
    const f = this.free, o = this.off;
    if (!f || !this.cw) return;
    const gx = (f.l - f.r) / 2, gy = (f.t - f.b) / 2;
    if (REDUCED_MOTION) { o.x = gx; o.y = gy; }
    if (dt) { this.spring(o, 'x', 'vx', gx, 8, dt); this.spring(o, 'y', 'vy', gy, 8, dt); }
    if (Math.abs(o.x - gx) < 0.3 && Math.abs(o.y - gy) < 0.3) { o.x = gx; o.y = gy; o.vx = o.vy = 0; }
    const key = `${this.cw}|${this.ch}|${o.x}|${o.y}`;
    if (key === this.offKey) return;
    this.offKey = key;
    this.camera.setViewOffset(this.cw, this.ch, -o.x, -o.y, this.cw, this.ch);
    if (this.city) this.city.cullPose = null; // the block's cull only watches the pose and the lens
  }
  // Camera pose that frames a set of points inside screen margins m (NDC: l, r, b, t; s = share of any spare height
  // left below the points, default 0.34), looking north from tilt phi.
  frame(pts, m, target, phi) {
    const aspect = (this.cw || 1) / (this.ch || 1);
    const cam = this.fitCam || (this.fitCam = new THREE.PerspectiveCamera());
    cam.fov = this.camera.fov; cam.aspect = aspect; cam.near = 0.1; cam.far = 300; cam.updateProjectionMatrix();
    const v = this.tmpV;
    const half = Math.tan((cam.fov * Math.PI) / 360);
    let r = 30;
    const place = () => { cam.position.set(target.x, target.y + r * Math.cos(phi), target.z + r * Math.sin(phi)); cam.lookAt(target); cam.updateMatrixWorld(true); };
    // fixed-point iteration; low (flat) tilts converge slowly, so it runs until the frame stops moving
    // (steps of a half: at a whole window's width full steps overshot and the block ended half off the picture)
    for (let it = 0; it < 120; it++) {
      place();
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const p of pts) { v.set(p[0], p[1], p[2]).project(cam); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
      const k = Math.max((x1 - x0) / (m.r - m.l), (y1 - y0) / (m.t - m.b));
      const slack = Math.max(0, (m.t - m.b) - (y1 - y0) / k);
      const offX = (x0 + x1) / 2 - (m.l + m.r) / 2;
      const offY = (y0 + y1) / 2 - (m.b + (y1 - y0) / 2 + slack * (m.s ?? 0.34));
      target.x += offX * half * aspect * r * 0.5;
      // the ground step that moves the frame by offY shrinks with the tilt (sin^2 at the screen centre); damped
      target.z -= (offY * half * r * 0.5) / Math.max(0.25, Math.cos(phi)) * Math.min(1, 0.55 + Math.cos(phi) * 0.6);
      r *= 1 + (k - 1) * 0.5;
      if (it >= 13 && Math.abs(offX) < 2e-4 && Math.abs(offY) < 2e-4 && Math.abs(k - 1) < 2e-4) break;
    }
    place(); // fitCam now shows the returned pose (callers may project with it)
    return { target, r, theta: 0, phi };
  }
  // The points the floor fit must keep inside the panel (polish round 2): [x, y, z, left, right, up, down] in world
  // metres plus the screen px each one reaches beyond its point (a room label's chip). The perimeter wall's four outer
  // corners at the floor and at its cap, the room walls' corners, and every room label at its overlay anchor.
  fitPoints(l, crop = 0) {
    const pts = [], e = 0.06;
    // crop (m): how far the perimeter's outer corners may run past the panel edge (pulled in toward the rooms)
    for (const x of [-15, W + 15]) for (const y of [-15, H + 15]) for (const h of [0, 0.4]) pts.push([l.x + X(x) + (x < 0 ? -e + crop : e - crop), h, l.z + Z(y) + (y < 0 ? -e + crop * 0.4 : e - crop * 0.4), 0, 0, 0, 0]);
    // polish round 4 (WS2): with no crop, the base slab's own edge (35 px round the floor) stays in frame too
    if (!crop) for (const x of [-35, W + 35]) for (const y of [-35, H + 35]) pts.push([l.x + X(x), 0.04, l.z + Z(y), 0, 0, 0, 0]);
    const rc = Math.max(0, crop - 0.65);
    for (const x of [ROOMS_X0, ROOMS_X1]) for (const y of [30, 1010]) pts.push([l.x + X(x) + (x < W / 2 ? rc : -rc), WALL_H, l.z + Z(y), 0, 0, 0, 0]);
    const up = Math.max(1, Math.min(1.5, this.ch / 760)), sc = 0.9 * up * ((this.tune && this.tune.labelK) ?? FIT_LABEL_K); // about the overlay's tagScale at the fit
    for (const key of Object.keys(ROOMS)) {
      const r = ROOMS[key], L = this.labelEls && this.labelEls[key];
      let [w, h] = L && this.meas ? this.elSize(L.el) : [0, 0];
      if (!(w > 0)) { w = 30 + STATIONS[key].label.length * 7.4; h = 26; }
      const lx = labelX(key, r);
      pts.push([l.x + X(lx), WALL_H + 0.16, l.z + Z(r.y + 4), (w * sc) / 2, (w * sc) / 2, h * sc + 2, 0]);
    }
    return pts;
  }
  // A pose at yaw theta and tilt phi whose screen box of pts (with their px reach) is centred in box (overlay px) and
  // as large as fits it. Bisects the distance; at each distance the target slides sideways and in depth until the box
  // is centred (each slide moves the frame monotonically). Leaves fitCam at the returned pose.
  frameDiorama(pts, box, target, phi, theta) {
    const cam = this.fitCam || (this.fitCam = new THREE.PerspectiveCamera());
    const cw = this.cw || 1, ch = this.ch || 1;
    cam.fov = this.camera.fov; cam.aspect = cw / ch; cam.near = 0.1; cam.far = 300; cam.updateProjectionMatrix();
    const v = this.tmpV, sp = Math.sin(phi), cp = Math.cos(phi), st = Math.sin(theta), ct = Math.cos(theta);
    const ext = { x0: 0, x1: 0, y0: 0, y1: 0 };
    const cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2;
    const place = (r, u, w) => {
      const tx = target.x + u * ct + w * st, tz = target.z - u * st + w * ct;
      cam.position.set(tx + r * sp * st, r * cp, tz + r * sp * ct); cam.lookAt(tx, 0, tz); cam.updateMatrixWorld(true);
      ext.x0 = 1e9; ext.x1 = -1e9; ext.y0 = 1e9; ext.y1 = -1e9;
      for (const p of pts) {
        v.set(p[0], p[1], p[2]).project(cam);
        const px = (v.x + 1) / 2 * cw, py = (1 - v.y) / 2 * ch;
        ext.x0 = Math.min(ext.x0, px - p[3]); ext.x1 = Math.max(ext.x1, px + p[4]); ext.y0 = Math.min(ext.y0, py - p[5]); ext.y1 = Math.max(ext.y1, py + p[6]);
      }
      return [tx, tz];
    };
    const seat = (r) => {
      let u = 0, w = 0;
      for (let k = 0; k < 4; k++) {
        let lo = -25, hi = 25;
        for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; place(r, m, w); if ((ext.x0 + ext.x1) / 2 > cx) lo = m; else hi = m; }
        u = (lo + hi) / 2; lo = -25; hi = 25;
        for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; place(r, u, m); if ((ext.y0 + ext.y1) / 2 < cy) hi = m; else lo = m; }
        w = (lo + hi) / 2;
      }
      return [u, w];
    };
    let rlo = 3, rhi = 160;
    for (let i = 0; i < 24; i++) {
      const r = (rlo + rhi) / 2, [u, w] = seat(r);
      place(r, u, w);
      if (ext.x1 - ext.x0 > box.r - box.l || ext.y1 - ext.y0 > box.b - box.t) rlo = r; else rhi = r;
    }
    const [u, w] = seat(rhi), [tx, tz] = place(rhi, u, w);
    return { target: new THREE.Vector3(tx, 0, tz), r: rhi, theta, phi };
  }
  // Frame the focused factory as large as the panel allows, leaving a band on top for the river and skyline.
  // In block view: frame all three buildings.
  fit(snap) {
    const aspect = (this.cw || 1) / (this.ch || 1);
    const free = this.free || { l: 0, t: 0, r: 0, b: 0 };
    let pose;
    if (this.blockView) {
      const kx = Math.max(0.6, 1 - (free.l + free.r) / this.cw), up = (free.b - free.t) / 2 / this.ch;
      const B = BLOCK, top = this.shells[0].height;
      const pts = [[B.x0, 0, B.z0], [B.x1, 0, B.z0], [B.x0, 0, B.z1], [B.x1, 0, B.z1], [B.x0, top, B.z0], [B.x1, top, B.z0]];
      // polish round 3: the bottom edge shows the lamp-lit lane south of the block in full (its far kerb), never a
      // row of roofs cut in half
      const lz = this.city && this.city.laneZ;
      if (lz > B.z1) pts.push([B.x0 + 4, 0, lz + 0.95], [B.x1 - 4, 0, lz + 0.95]);
      // A tilt-shift photo of a model town: the block fills the width at the bottom and the top of the panel shows
      // the horizon (the painted backdrop's, see skyline.js) with sky above it. Search the tilt that puts the
      // horizon BLOCK_HORIZON below the top edge, the block keeping its full width.
      const sky = this.city.skyline, v = this.tmpV2;
      let best = null;
      // polish round 3: 38 to 48 degrees above the ground (BLOCK_PHI), so the shells show their facades and the roofs
      // read as toy dioramas, never near top-down
      for (let phi = BLOCK_PHI[0]; phi <= BLOCK_PHI[1] + 1e-4; phi += 0.01) {
        const p = this.frame(pts, { l: -0.95 * kx, r: 0.95 * kx, b: -1.07 - 2 * Math.min(up, 0.065), t: 0.44 - 2 * up }, new THREE.Vector3((B.x0 + B.x1) / 2, 0, (B.z0 + B.z1) / 2), phi);
        const hy = v.set(p.target.x, sky.horizon, -sky.radius).project(this.fitCam).y;
        const err = Math.abs(hy - (1 - 2 * (up + (this.cw <= NARROW_PANEL ? BLOCK_HORIZON_NARROW : BLOCK_HORIZON))));
        if (!best || err < best.err) best = { pose: p, err };
      }
      pose = best.pose;
      this.blockR = pose.r;
    } else {
      // Diorama framing (polish round 2; round 8 filled the height and cropped the outer rooms): the WHOLE building,
      // every outer wall corner and room label FIT_MARGIN px inside the panel and under the top controls, at a 32
      // degree yaw and 49 to 55 degrees above the floor. The panel size is read live (resize refits).
      const T = this.tune || {};
      const phi = T.phi ?? heroPhi(aspect), theta = T.theta ?? HERO_THETA;
      const l = LOTS[this.focus];
      const narrow = this.cw <= NARROW_PANEL;
      // the free part of the window, laid over the middle of the canvas (setFree slides it to where it is). Beside a
      // wide page the building keeps FIT_KEEP of the window and runs on behind the page instead of shrinking to a toy.
      const fw = Math.max(this.cw * FIT_KEEP, this.cw - free.l - free.r), fh = this.ch - free.t - free.b;
      const x0 = (this.cw - fw) / 2, y0 = (this.ch - fh) / 2;
      const topPx = T.top ?? (this.free ? FIT_LABELS : Math.max(narrow ? FIT_TOP_NARROW : FIT_TOP, this.ch * HERO_TOP * 0.8));
      const mg = T.margin ?? FIT_MARGIN;
      // polish round 5 (WS3): the bottom FIT_FOOT px belong to the floor HUD (the live feed card, the quiet-floor chip),
      // so the slab centres in the panel's usable area, not low and over the street
      const box = { l: x0 + mg, r: x0 + fw - mg, t: y0 + topPx, b: y0 + fh - mg - (T.foot ?? (this.free ? 0 : narrow ? FIT_FOOT * 0.5 : FIT_FOOT)) };
      pose = this.frameDiorama(this.fitPoints(l, T.crop ?? fitCrop(aspect)), box, new THREE.Vector3(l.x + X(W / 2), 0, l.z), phi, theta);
      this.fitR = pose.r;
      this.fitPhi = pose.phi;
      this.userTilt = false;
      this.heroRange(pose);
      // polish round 2: the fit shows the whole building, so nothing slides there (heroSlide only ever had work on a
      // fit that cropped the outer rooms)
      this.hero.lo = this.hero.hi = this.hero.d = this.hero.v = this.hero.goal = 0;
    }
    this.flyTo(pose, snap || REDUCED_MOTION);
    this.cam.fitted = true;
    this.followMode = false;
  }
  // The span the fitted hero camera may slide along its right axis (visual round 8): from the fitted pose (fitCam is
  // still there), where the panel's side edges meet the floor's middle row, against the rooms' outer walls. A window
  // wider than the floor gets no slide.
  heroRange(pose) {
    const h = this.hero || (this.hero = { d: 0, v: 0, goal: 0, lo: 0, hi: 0, base: new THREE.Vector3(), win: 0 });
    h.base.copy(pose.target); h.theta = pose.theta;
    const ray = this.ray || (this.ray = new THREE.Raycaster());
    const ct = Math.cos(pose.theta), st = Math.sin(pose.theta), l = LOTS[this.focus], zc = l.z + Z(530);
    const along = (x, z) => (x - pose.target.x) * ct - (z - pose.target.z) * st;
    const plane = this.groundPlane || (this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
    const edge = (nx) => { ray.setFromCamera(this.tmpV2D.set(nx, 0), this.fitCam); const p = ray.ray.intersectPlane(plane, this.tmpV); return p ? along(p.x, p.z) : 0; };
    const sl = edge(-1), sr = edge(1), m = HERO_FOLLOW.edge;
    const eW = along(l.x + X(ROOMS_X0), zc), eE = along(l.x + X(ROOMS_X1), zc);
    h.lo = Math.min(0, eW - m - sl); h.hi = Math.max(0, eE + m - sr); h.win = sr - sl;
  }
  // Fitted floor camera on a squarish panel: glide along the floor toward the crew (the middle of where they stand, or
  // their mean when they are spread wider than the panel), slowly and with a dead band so it never twitches.
  heroSlide(dt) {
    const h = this.hero, c = this.cam;
    let lo = Infinity, hi = -Infinity, sum = 0, n = 0;
    const ct = Math.cos(h.theta), st = Math.sin(h.theta), l = LOTS[this.focus];
    for (const w of this.sims[this.focus].workers.values()) {
      if (w.gone || w.state === 'hidden') continue;
      const s = (l.x + X(w.x) - h.base.x) * ct - (l.z + Z(w.y) - h.base.z) * st;
      lo = Math.min(lo, s); hi = Math.max(hi, s); sum += s; n++;
    }
    let want = 0;
    if (n) want = hi - lo < h.win * 0.8 ? (lo + hi) / 2 : sum / n;
    want = Math.max(h.lo, Math.min(h.hi, want));
    if (Math.abs(want - h.goal) > HERO_FOLLOW.dead || (!n && h.goal !== 0)) h.goal = want;
    const o = this.springTmp2 || (this.springTmp2 = { x: 0, v: 0 });
    o.x = h.d; o.v = h.v; this.spring(o, 'x', 'v', h.goal, HERO_FOLLOW.w, dt); h.d = o.x; h.v = o.v;
    c.t.target.set(h.base.x + h.d * ct, 0, h.base.z - h.d * st);
  }
  // Glide the camera to a pose (visual round 7): a breath of anticipation (it eases back a hair first), then a
  // critically damped glide that settles without overshoot. Long flights (between buildings, into or out of the block)
  // rise and look further down in the middle, then come down into the building; looking down never shows the sky
  // cylinder's rim. snap: be there now.
  flyTo(pose, snap) {
    const c = this.cam;
    Object.assign(c.t, { r: pose.r, theta: pose.theta, phi: pose.phi });
    c.t.target.copy(pose.target);
    c.vr = c.vth = c.vph = 0; (c.vt || (c.vt = new THREE.Vector3())).set(0, 0, 0);
    if (snap === 'retarget' && c.flight) return; // updateCamera lerps toward c.t live
    if (snap) { c.r = pose.r; c.theta = pose.theta; c.phi = pose.phi; c.target.copy(pose.target); c.flight = null; return; }
    c.theta = pose.theta + Math.atan2(Math.sin(c.theta - pose.theta), Math.cos(c.theta - pose.theta)); // turn the short way round
    const dist = c.target.distanceTo(pose.target);
    const far = dist * 0.02 + Math.abs(Math.log(c.r / pose.r)) * 0.3;
    const fl = c.fl || (c.fl = { target: new THREE.Vector3() });
    fl.target.copy(c.target);
    Object.assign(fl, { u: 0, last: 0, dur: Math.max(0.8, Math.min(1.7, 0.85 + far)), r: c.r, theta: c.theta, phi: c.phi, lift: dist > 5 ? Math.min(0.3, dist * 0.012) : 0 });
    // a long flight (between buildings, into or out of the block) sees the whole town on the way (updateView)
    fl.wide = dist > 5 || Math.abs(Math.log(c.r / pose.r)) > 0.5;
    c.flight = fl;
  }

  // ---------- buildings ----------
  // Draw building i in full and fly into it. Leaves block view.
  setFocus(i, { snap } = {}) {
    i = Math.max(0, Math.min(LOTS.length - 1, i | 0));
    const moved = i !== this.focus || this.blockView;
    if (i !== this.focus) {
      this.focus = i;
      if (!this.sims[i].workers.has(this.selected) && this.selected !== 'foreman') this.selected = null;
      this.hover = null; this.hoverRoom = null;
    }
    this.blockView = false;
    this.zoomAsked = false;
    if (snap) { this.lift.fill(0); if (this.shown !== i) this.showFloor(i); this.lift[i] = 1; }
    if (moved || snap) this.fit(snap);
  }
  // Zoom out to the whole block: every building closed, with its lights, crew count and status.
  showBlock({ snap } = {}) {
    if (this.blockView && !snap) { this.fit(); return; }
    this.blockView = true;
    this.zoomAsked = false;
    this.hover = null; this.hoverRoom = null;
    if (snap) this.lift.fill(0);
    this.fit(snap);
  }
  // The buildings' names changed (names.js): the billboards and the chips over the closed buildings.
  setNames() {
    this.shells.forEach((s) => s.updateName());
    this.shellEls.forEach((E, i) => {
      const el = E.el;
      E.key = ''; // its spoken name is written again
      el.querySelector('.nm-pen').title = `Rename ${factoryName(i)}`;
      el.mk = (el.mk | 0) + 1; // measure it again
    });
  }
  setBuildingInfo(i, { status, title } = {}) {
    const info = this.info[i];
    if (!info) return;
    if (status !== undefined) info.status = STATUS_COLORS[status] ? status : 'free';
    if (title !== undefined) info.title = String(title || '');
    this.shells[i].setStatus(info.status);
  }
  // The user chose a building in the scene. The app decides what that means; without an app hook, just go there.
  askBuilding(i) {
    this.hoverBuilding = -1;
    if (this.opts.onBuilding) this.opts.onBuilding(i); else this.setFocus(i);
  }
  // Which closed building is under a screen point (-1: none).
  buildingAt(sx, sy) {
    const ray = this.ray || (this.ray = new THREE.Raycaster());
    const ndc = this.tmpNdc || (this.tmpNdc = new THREE.Vector2());
    ray.setFromCamera(ndc.set((sx / this.cw) * 2 - 1, -(sy / this.ch) * 2 + 1), this.camera);
    const box = this.tmpBox || (this.tmpBox = new THREE.Box3());
    let best = -1, bd = Infinity;
    LOTS.forEach((l, i) => {
      if (this.lift[i] > 0.5) return;
      box.min.set(l.x - SHELL.w / 2, 0, l.z - SHELL.d / 2); box.max.set(l.x + SHELL.w / 2, this.shells[i].height - 0.4, l.z + SHELL.d / 2);
      const hit = ray.ray.intersectBox(box, this.tmpV);
      if (hit) { const d = hit.distanceTo(ray.ray.origin); if (d < bd) { bd = d; best = i; } }
    });
    return best;
  }
  // The harbor's ship under a screen point, with some room round it (block view only).
  shipAt(sx, sy) {
    const h = this.blockView && this.city.harbor;
    if (!h || this.buildingAt(sx, sy) >= 0) return false; // it also set the ray
    const S = h.plan.ship, c = Math.abs(Math.cos(S.a)) * SHIP.half + 0.6, d = Math.abs(Math.sin(S.a)) * SHIP.half + 0.6;
    this.tmpBox.min.set(S.x - c, 0, S.z - d); this.tmpBox.max.set(S.x + c, 1.6 * SHIP.scale, S.z + d);
    return !!this.ray.ray.intersectBox(this.tmpBox, this.tmpV);
  }
  // Lids, lights and trucks of the three shells, and the hand-over of the open floor when the focus has changed.
  updateShells(rawDt) {
    // the old building closes first; then the floor moves and the new one opens
    if (this.shown !== this.focus && this.lift[this.shown] <= 0) this.showFloor(this.focus);
    const t = performance.now() / 1000;
    LOTS.forEach((_, i) => {
      const want = i === this.shown && i === this.focus && !this.blockView ? 1 : 0;
      const cur = this.lift[i]; // an open lid stays at exactly 1: stepping it down and up again made it flicker
      if (want !== cur) this.lift[i] = want > cur ? Math.min(1, cur + rawDt / 0.7) : Math.max(0, cur - rawDt / 0.4);
      const sim = this.sims[i], sh = this.shells[i];
      let crew = 0;
      for (const w of sim.workers.values()) if (!w.gone && w.state !== 'hidden') crew++; // on the floor: the same count as the building chips and the blueprint
      sh.setActivity(crew, this.info[i].status === 'running' || sim.shift.state === 'running');
      sh.setHover(i === this.hoverBuilding);
      const open = this.lift[i];
      sh.update(t, open < 1 ? smoother(open) : 1, sim.truck.x * S, !(i === this.shown && open > 0.01));
    });
    // polish round 2: the open floor (interiors, crew, decor) goes the moment its lid starts closing, so no frame of
    // a fly-out to the block draws both worlds; it comes back with the lid lifting
    const on = this.lift[this.shown] > 0.01 && this.shown === this.focus && !this.blockView;
    if (on !== this.floor.visible) { this.floor.visible = on; this.shadowDirty = 3; }
    this.setShadowFrame(this.blockView);
    // shells cast in block view: while a lid moves, their shadows follow
    if (this.blockView) for (let i = 0; i < this.lift.length; i++) if (this.lift[i] > 0 && this.lift[i] < 1) { this.shadowDirty = Math.max(this.shadowDirty, 1); break; }
  }
  // The sun (moon at night) comes from the west-south-west at about 47 degrees, so shadows fall east, toward the
  // right of the north-looking cameras where they can be seen. Its shadow map covers the open floor, or
  // in block view the whole block with the closed shells, park trees and infill blocks casting (same 2048 map, so
  // softer texels; nothing that moves casts, so the map is only redrawn when something changes).
  setShadowFrame(block) {
    // the city's trees and buildings load a moment after the block is built: re-apply once they are in
    const casters = this.city ? (this.city.trees || []).length + (this.city.bldSets || []).length + (this.city.blocks ? 1 : 0) + (this.city.nearRoofs ? 1 : 0) : 0;
    if (this.shadowFrame === (block ? 'block' : this.shown) && casters === this.shadowCasters) return;
    this.shadowCasters = casters;
    this.shadowFrame = block ? 'block' : this.shown;
    const sc = this.sun.shadow.camera;
    let cx, cz, k;
    if (block) { cx = (BLOCK.x0 + BLOCK.x1) / 2; cz = (BLOCK.z0 + BLOCK.z1) / 2; k = 2.6; sc.left = -31; sc.right = 31; sc.top = 25; sc.bottom = -25; sc.far = 100; }
    else { cx = LOTS[this.shown].x; cz = LOTS[this.shown].z; k = 1; sc.left = -12; sc.right = 12; sc.top = 9; sc.bottom = -9; sc.far = 40; }
    sc.updateProjectionMatrix();
    this.sun.position.set(cx - 9.5 * k, 12.8 * k, cz + 6 * k); // west-south-west, about 47 degrees up
    this.sun.target.position.set(cx, 0, cz);
    this.sun.target.updateMatrixWorld();
    this.sun.shadow.normalBias = block ? 0.05 : 0.02;
    // solid parts only: decals, light pools and glass (transparent) never cast
    const cast = (o) => { if (o && o.isMesh && !o.userData.noCast) o.castShadow = block && !(o.material && o.material.transparent); };
    for (const sh of this.shells || []) { if (sh.group) sh.group.traverse(cast); if (sh.truck) sh.truck.castShadow = false; if (sh.pool) sh.pool.castShadow = false; if (sh.beacon) sh.beacon.castShadow = false; }
    if (this.city) { for (const m of this.city.trees || []) cast(m); for (const m of this.city.bldSets || []) cast(m); cast(this.city.blocks);
      // the near town's houses, roofs and parked cars too: in the floor frame they stood across the edge of the shadow box,
      // which cut their shadows into hard dark shards on the street (seen in a close-up of a west room by day)
      cast(this.city.nearBlocks); cast(this.city.nearRoofs); cast(this.city.parked); }
    this.shadowDirty = 3;
  }

  zoomBy(f, sx, sy) {
    const c = this.cam;
    const fitR = this.fitR || 20;
    // the floor's closest shot keeps a few crew in frame (CLOSE_MIN of the fitted distance); the block any distance
    const nr = Math.max(this.blockView ? 2.2 : Math.max(2.2, fitR * CLOSE_MIN), Math.min(this.blockView ? (this.blockR || 60) * 1.3 : Math.max(40, fitR * 1.6), c.t.r / f));
    if (sx !== undefined) {
      const p = this.floorAt(sx, sy);
      if (p) c.t.target.lerp(p, Math.max(-0.5, Math.min(0.5, 1 - nr / c.t.r)));
    }
    c.t.r = nr;
    c.fitted = false;
    if (!this.blockView) this.closeTilt();
    // zooming far out of a building leads to the block; zooming far into the block asks for the building there
    if (!this.blockView && f < 1 && nr > fitR * 1.45) {
      this.showBlock();
      this.opts.onBlock && this.opts.onBlock();
    } else if (this.blockView && f > 1 && !this.zoomAsked && nr < (this.blockR || 50) * 0.32) {
      // only a building with a shift in it is worth flying into: zooming in over a free one just looks at the
      // street (going into a free building is a click, which the app answers with its idle card)
      let best = 0, bd = Infinity;
      LOTS.forEach((l, i) => { const d = Math.hypot(l.x - c.t.target.x, l.z - c.t.target.z); if (d < bd) { bd = d; best = i; } });
      if (this.info[best] && this.info[best].status !== 'free') {
        this.zoomAsked = true; // once per visit to the block, in case the app says no
        this.askBuilding(best);
      }
    }
  }
  // Dolly and tilt (visual round 10): wheeling in on the floor eases the camera from the fitted tilt down toward
  // CLOSE_PHI (about 40 degrees above the floor) by CLOSE_ZOOM x closer, so the crew's faces and eyes show up close,
  // like a model-town game camera; wheeling back out returns to the fitted tilt. A manual orbit or tilt (drag, Q/E
  // keys) hands the tilt to the user until the next fit (F). The camera only; heads never track it and picking is
  // the same projection.
  closeTilt() {
    if (this.userTilt || this.fitPhi == null || !this.fitR) return;
    const c = this.cam, k = Math.max(0, Math.min(1, Math.log(this.fitR / c.t.r) / Math.log(CLOSE_ZOOM)));
    c.t.phi = lerp(this.fitPhi, Math.max(this.fitPhi, CLOSE_PHI), smoother(k));
  }
  rotateBy(a) { this.cam.t.theta += a; this.cam.fitted = false; }
  tiltBy(a) { this.cam.t.phi = Math.max(0.25, Math.min(1.35, this.cam.t.phi + a)); this.cam.fitted = false; this.userTilt = true; }
  // Follow a worker: a readable medium shot of them and their room (never closer than about 0.45 of the fitted
  // distance), eased rather than locked (updateCamera).
  focusOn(id) {
    const w = this.sims[this.focus].workers.get(id);
    this.selected = id;
    if (w && !w.gone && !this.blockView) {
      const fitR = this.fitR || 30;
      this.followMode = true;
      this.cam.t.r = Math.max(fitR * 0.45, Math.min(this.cam.t.r, fitR * 0.55));
      this.closeTilt();
      this.cam.flight = null;
      this.cam.fitted = false;
    }
  }
  // The ground point under a screen point, or null. The vector is scratch, reused by the next call: copy it to keep it.
  floorAt(sx, sy) {
    const ndc = this.tmpNdc || (this.tmpNdc = new THREE.Vector2());
    ndc.set((sx / this.cw) * 2 - 1, -(sy / this.ch) * 2 + 1);
    const ray = this.ray || (this.ray = new THREE.Raycaster());
    ray.setFromCamera(ndc, this.camera);
    const p = this.tmpFloorP || (this.tmpFloorP = new THREE.Vector3());
    return ray.ray.intersectPlane(GROUND, p) ? p : null;
  }
  roomAt(sx, sy) {
    const p = this.floorAt(sx, sy);
    if (!p) return null;
    if (!this.floor.visible) return null;
    const px = (p.x - this.ox) / S + W / 2, py = (p.z - this.oz) / S + H / 2;
    for (const [k, r] of Object.entries(ROOMS)) if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return k;
    return null;
  }
  // Arrival (visual round 10): once per page load, on the 3D floor, the camera glides 2.2 s (wall clock, so a slow
  // frame never stretches it) from a high three-quarter pose over the block down into the fitted hero pose while the
  // room lamps warm up (warmK). Any pointer, wheel or key input lands it at once; prefers-reduced-motion skips it.
  // Under automation the flight lands by ARRIVAL.dur after the page's load event at the latest (a slow first frame
  // shortens it, and under 0.9 s left it is skipped); see startArrival.
  prepArrival() {
    const c = this.cam;
    this.arrival = { t0: 0, dur: ARRIVAL.dur, r: c.t.r * ARRIVAL.r, phi: ARRIVAL.phi, theta: c.t.theta + ARRIVAL.theta, target: c.t.target.clone().add(new THREE.Vector3(0, 0, 2.5)) };
    this.warmK = 0.25;
    const skip = () => this.endArrival();
    this.arrivalSkip = skip;
    for (const ev of ['pointerdown', 'wheel', 'keydown']) window.addEventListener(ev, skip, { capture: true, passive: true });
    this.updateArrival();
  }
  // Polish round 3: compile every material in the scene (the floor, the city in its block set, the closed shells, the
  // crew) while the arrival flies, through KHR_parallel_shader_compile where there is one, so the first switch to
  // the block or another building never stalls on a shader compile. Once a page; a failure is only a slower switch.
  prewarm() {
    if (this.prewarmed) return;
    if (!this.renderer.compileAsync) { this.settled = true; return; }
    this.prewarmed = true;
    const all = [];
    this.scene.traverse((o) => { if (o.material) all.push(o); });
    // a few meshes at a time (the whole scene in one go held the page for 0.35 s); a failure: the first switch compiles instead
    // (the sky's light first, if it is still on its way: it waits for an empty queue)
    Promise.race([this.envLit, new Promise((res) => setTimeout(res, 3000))]).then(() => inSlices(this.compileParts(all), 8)).catch(() => {}).then(() => { this.settled = true; });
    this.settlePrograms();
  }
  // next: the tier that comes instead of the one that draws ({ shadow, post, gone() }, see linkTier)
  *compileParts(list, next) {
    const root = new THREE.Object3D(), r = this.renderer;
    let part;
    root.traverse = root.traverseVisible = (f) => part.forEach(f);
    for (let i = 0; i < list.length; i += 4) {
      if (next && next.gone()) return;
      part = list.slice(i, i + 4);
      const prev = r.getRenderTarget(), was = r.shadowMap.enabled, post = next ? next.post : this.post;
      const n = r.info.programs.length;
      try { if (next) r.shadowMap.enabled = next.shadow; r.setRenderTarget((post && post.sceneRT) || null); r.compile(root, this.camera, this.scene); } finally { r.shadowMap.enabled = was; r.setRenderTarget(prev); }
      // new shaders go to the driver a handful at a time: with all of them in its queue every frame waited behind them
      // (3 s without a picture, just as the veil lifted)
      if (r.info.programs.length > n) yield this.programsIdle(next ? 6 : 0); else yield;
    }
  }
  // (most: how many may still be in it; a change of quality has somebody waiting for it, one at a time took 13 s)
  programsIdle(most = 0) {
    const t0 = performance.now();
    return new Promise((res) => { const look = () => { if (this.idlePrograms(most) || performance.now() - t0 > LINK_MAX * 1000) res(); else setTimeout(look, 30); }; setTimeout(look, 30); });
  }
  // Nothing left in the driver's queue: whoever draws now does not wait for somebody else's shader.
  idlePrograms(most = 0) { try { return (this.renderer.info.programs || []).filter((p) => p.isReady && !p.isReady()).length <= most; } catch { return true; } }
  // A mesh's first draw sends its buffers to the graphics card, reads its program's uniforms and, on Direct3D, builds the
  // real shader. All of the floor's in one first frame froze the page for 0.7 to 1.4 s, so each mesh is drawn once ahead
  // of that, a few at a time, into one pixel of the target the floor draws into, with its shadow (into a small map of its
  // own: in the real one every part made that map, and with it the kept picture, be drawn again: about 30 times at opening).
  *drawOnce(list) {
    for (let i = 0; i < list.length; i += 3) { this.drawPart(list.slice(i, i + 3)); yield; }
    this.shadowDirty = Math.max(this.shadowDirty, 1);
  }
  drawPart(list) {
    const r = this.renderer, rt = (this.post && this.post.sceneRT) || null, prev = r.getRenderTarget();
    const cam = this.warmCam || (this.warmCam = this.camera.clone()), shown = [], culled = [];
    cam.copy(this.camera, false);
    cam.layers.set(DRAW_LAYER);
    // the lights are on that layer too, or every material would be built again for a scene without them
    if (!this.lightsOn) { this.lightsOn = true; this.scene.traverse((o) => { if (o.isLight) o.layers.enable(DRAW_LAYER); }); }
    const auto = r.autoClear, reset = r.info.autoReset, was = rt && [rt.scissor.clone(), rt.scissorTest];
    const sh = this.sun.shadow, map = sh.map, size = sh.mapSize.x, due = sh.needsUpdate, due2 = r.shadowMap.needsUpdate;
    try {
      for (const o of list) {
        o.layers.enable(DRAW_LAYER);
        if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); }
        for (let p = o; p; p = p.parent) if (!p.visible) { p.visible = true; shown.push(p); }
      }
      r.autoClear = false;
      if (r.shadowMap.enabled) { sh.map = this.warmMap || null; sh.mapSize.setScalar(16); sh.needsUpdate = r.shadowMap.needsUpdate = true; }
      if (rt) { rt.scissor.set(0, 0, 1, 1); rt.scissorTest = true; } else { r.setScissor(0, 0, 1, 1); r.setScissorTest(true); }
      r.setRenderTarget(rt);
      r.render(this.scene, cam);
    } finally {
      for (const o of list) o.layers.disable(DRAW_LAYER);
      for (const o of culled) o.frustumCulled = true;
      for (const o of shown) o.visible = false;
      if (rt) { rt.scissor.copy(was[0]); rt.scissorTest = was[1]; } else r.setScissorTest(false);
      r.autoClear = auto; r.info.autoReset = reset;
      r.setRenderTarget(prev);
      if (r.shadowMap.enabled) { this.warmMap = sh.map; sh.map = map; sh.mapSize.setScalar(size); sh.needsUpdate = due; r.shadowMap.needsUpdate = due2; }
    }
  }
  // Meshes that are not on screen now: closed floors, rings, everything that only shows on a click.
  hiddenMeshes() {
    const seen = new Set(), out = [];
    this.scene.traverseVisible((o) => seen.add(o));
    this.scene.traverse((o) => { if (!seen.has(o) && o.material && o.geometry && (!o.isInstancedMesh || o.count)) out.push(o); });
    return out;
  }
  // Polish round 6: three reads a program's uniforms at its first draw, and that read waits for the link. Read them
  // ahead of time, one linked program every 60 ms, so a hire's first frame finds them done (one read cost 430 ms there).
  settlePrograms() {
    const seen = new Set(), until = performance.now() + 60000;
    const tick = () => {
      if (performance.now() > until || this.disposed) return;
      const p = document.hidden ? null : (this.renderer.info.programs || []).find((q) => !seen.has(q.id) && (!q.isReady || q.isReady()));
      if (p) { seen.add(p.id); try { p.getUniforms(); p.getAttributes(); } catch { /* its first draw reports it */ } }
      setTimeout(tick, p ? 60 : 400);
    };
    tick();
  }
  // Compile root's materials for the target the floor really draws into: the post stack's scene target when there is
  // one. A program made for the canvas is a different variant (tone mapping, colour space), so compiling for that one
  // made every shader twice, the second time inside the first frame (polish round 5).
  compileFor(root) {
    const r = this.renderer, prev = r.getRenderTarget();
    try {
      r.setRenderTarget((this.post && this.post.sceneRT) || null);
      return r.compileAsync(root, this.camera, this.scene);
    } catch (e) { return Promise.reject(e); } finally { r.setRenderTarget(prev); }
  }
  // Polish round 5: the first frame waits until what it shows is linked (in parallel, behind the veil), instead of
  // linking one shader after another inside that frame, which froze the whole page. True while it is still waiting;
  // LINK_MAX seconds at most.
  linkFirst() {
    if (!this.linkT0) {
      this.linkT0 = performance.now();
      if (!this.renderer.compileAsync) { this.linked = true; return false; }
      this.updateCamera(0); this.updateShells(0); this.updateView();
      const t0 = this.linkT0, done = () => { if (this.linkT0 !== t0) return; this.linked = true; this.linkInfo = { ms: Math.round(performance.now() - this.linkT0), programs: this.renderer.info.programs.length }; };
      const first = async () => {
        // the sky's own light is in the first picture when its file is here: it used to change the town's colours later
        this.queueDone = true;
        await Promise.race([this.envLit, new Promise((res) => setTimeout(res, 1000))]);
        const list = []; this.firstSeen().traverseVisible((o) => { if (o.material && o.geometry) list.push(o); }); return inSlices(this.drawOnce(list), 8);
      };
      Promise.all([this.compileFor(this.firstSeen()), this.post ? this.post.compileAsync() : null]).then(first).then(done, done);
    }
    if (performance.now() - this.linkT0 > LINK_MAX * 1000) this.linked = true;
    return !this.linked;
  }
  startArrival() {
    this.prewarm();
    this.arrivalPending = 0;
    const a = this.arrival, c = this.cam, now = performance.now();
    if (!a) return;
    if (this.blockView || !c.fitted || c.flight) { this.endArrival(); return; }
    // People always get the whole flight from the first frame. Under automation (navigator.webdriver: screenshot
    // tours) it must land by ARRIVAL.dur after the load event, so a shot taken a fixed time after load is the fitted
    // pose; ?arrival=1 forces the whole flight there too (to capture it).
    let loadT = 0;
    try {
      const forced = /[?&]arrival=1(&|$)/.test(location.search);
      const nav = navigator.webdriver && !forced ? performance.getEntriesByType('navigation')[0] : null;
      loadT = nav && nav.loadEventEnd > 0 ? nav.loadEventEnd : 0;
    } catch { /* old browser */ }
    const left = (loadT ? loadT + ARRIVAL.dur * 1000 : now + ARRIVAL.dur * 1000) - now;
    this.arrivalInfo = { load: Math.round(loadT), start: Math.round(now), left: Math.round(left) }; // for the perf readout / console
    if (left < 900) { this.endArrival(); return; }
    a.t0 = now; a.dur = Math.min(ARRIVAL.dur, left / 1000);
  }
  endArrival() {
    const a = this.arrival;
    if (this.arrivalSkip) { for (const ev of ['pointerdown', 'wheel', 'keydown']) window.removeEventListener(ev, this.arrivalSkip, { capture: true }); this.arrivalSkip = null; }
    this.arrivalPending = 0;
    if (!this.prewarmed) setTimeout(() => this.prewarm(), 0);
    if (!a) return;
    this.arrival = null;
    this.warmK = 1;
    const c = this.cam;
    c.r = c.t.r; c.theta = c.t.theta; c.phi = c.t.phi; c.target.copy(c.t.target);
    c.vr = c.vth = c.vph = 0; if (c.vt) c.vt.set(0, 0, 0);
  }
  updateArrival() {
    const a = this.arrival, c = this.cam;
    if (c.flight || this.blockView) { this.endArrival(); return; }
    const u = a.t0 ? Math.min(1, (performance.now() - a.t0) / (a.dur * 1000)) : 0;
    if (u >= 1) { this.endArrival(); return; }
    // ease in and out, with most of the descent early so the last half second is a gentle settle
    const e = 1 - Math.pow(1 - smoother(u), 1.6);
    c.target.lerpVectors(a.target, c.t.target, e);
    c.r = Math.exp(lerp(Math.log(a.r), Math.log(c.t.r), e));
    c.theta = lerp(a.theta, c.t.theta, e);
    c.phi = lerp(a.phi, c.t.phi, e);
    this.warmK = 0.25 + 0.75 * smoother(Math.min(1, u * 1.15));
  }
  updateCamera(rawDt) {
    const c = this.cam;
    this.slideFree(rawDt);
    if (this.arrival) this.updateArrival();
    const follow = this.selected && !this.blockView && this.sims[this.focus].workers.get(this.selected);
    const following = follow && !follow.gone && this.followMode && follow.state !== 'hidden';
    this.heroGlide = !following && c.fitted && !c.flight && !this.blockView && this.hero && this.hero.hi - this.hero.lo > 0.01;
    if (this.heroGlide) this.heroSlide(rawDt);
    if (following) {
      // the worker plus a third of the way to their room's centre, so the room stays in the shot
      const rk = roomOf(follow.x, follow.y), R = ROOMS[rk];
      const fx = R ? lerp(follow.x, R.x + R.w / 2, 0.35) : follow.x, fy = R ? lerp(follow.y, R.y + R.h / 2, 0.35) : follow.y;
      c.t.target.set(LOTS[this.focus].x + X(fx), 0, LOTS[this.focus].z + Z(fy));
    }
    const fl = c.flight;
    if (this.arrival) { /* updateArrival placed the camera */ } else if (fl) {
      // round 10: wall-clock progress (a stall of up to 0.25 s counts), so a slow machine never drags a flight out
      // to many seconds; the frame loop caps rawDt at 0.05 s for the sims, which made 1.7 s flights crawl at 10 fps
      const now = performance.now(), wd = fl.last ? Math.min(0.25, (now - fl.last) / 1000) : rawDt;
      fl.last = now;
      fl.u = Math.min(1, fl.u + wd / fl.dur);
      // critically damped from rest to rest, with a small anticipation dip at the start
      const a = 7, cd = (x) => 1 - (1 + a * x) * Math.exp(-a * x);
      const ant = fl.u < 0.16 ? Math.sin((fl.u / 0.16) * Math.PI) * 0.018 : 0;
      const u = fl.u >= 1 ? 1 : cd(fl.u) / cd(1) - ant;
      const arc = Math.sin(Math.PI * Math.min(1, fl.u)) * fl.lift;
      c.target.lerpVectors(fl.target, c.t.target, u);
      c.r = Math.exp(lerp(Math.log(fl.r), Math.log(c.t.r), u)) * (1 + arc);
      c.theta = lerp(fl.theta, c.t.theta, u);
      c.phi = Math.max(0.25, lerp(fl.phi, c.t.phi, u) - arc * 0.9);
      if (fl.u >= 1) c.flight = null;
    } else {
      // critically damped springs: a manual zoom or orbit settles about 0.25 s after the input stops; a followed
      // worker is eased in more slowly, so the shot glides instead of locking onto every step
      const w0 = 20, dt = rawDt;
      this.spring(c, 'r', 'vr', c.t.r, w0, dt);
      this.spring(c, 'theta', 'vth', c.t.theta, w0, dt);
      this.spring(c, 'phi', 'vph', c.t.phi, w0, dt);
      const vt = c.vt || (c.vt = new THREE.Vector3()), wt = following ? 4.5 : w0;
      for (const k of AXES) { const st = this.springTmp || (this.springTmp = { x: 0, v: 0 }); st.x = c.target[k]; st.v = vt[k]; this.spring(st, 'x', 'v', c.t.target[k], wt, dt); c.target[k] = st.x; vt[k] = st.v; }
    }
    // moving: a flight, a drag, or a spring still settling (dynamic resolution reads this)
    const vt0 = c.vt;
    this.camMoving = !!c.flight || !!this.dragging || Math.abs(c.vr || 0) > 0.05 || Math.abs(c.vth || 0) > 0.01 || Math.abs(c.vph || 0) > 0.01 || (!!vt0 && vt0.lengthSq() > 0.0025) || !!this.arrival;
    // the same, less the hero glide that trails the crew on its own: dynamic resolution only counts moves people make
    this.camMovingUser = !!c.flight || !!this.dragging || Math.abs(c.vr || 0) > 0.05 || Math.abs(c.vth || 0) > 0.01 || Math.abs(c.vph || 0) > 0.01 || (!!vt0 && vt0.lengthSq() > 0.0025 && !this.heroGlide) || !!this.arrival;
    const sp = Math.sin(c.phi), cp = Math.cos(c.phi);
    this.camera.position.set(c.target.x + c.r * sp * Math.sin(c.theta), c.target.y + c.r * cp, c.target.z + c.r * sp * Math.cos(c.theta));
    this.camera.lookAt(c.target);
    // characters get a little bigger when the camera is far away so they stay readable
    // the crew is the same size at every zoom (polish round 3: CREW_K, 1.08, with the smaller floor hats; display only,
    // FOOT and every spot in sim.js are unchanged)
    this.charScale = (this.tune && this.tune.crewK) ?? CREW_K;
  }
  // One step of a critically damped spring (exact solution, stable for any dt): o[k] toward target, velocity in o[kv].
  spring(o, k, kv, target, w, dt) {
    const x0 = o[k] - target, v0 = o[kv] || 0, e = Math.exp(-w * dt), b = v0 + w * x0;
    o[k] = target + (x0 + b * dt) * e;
    o[kv] = (v0 - w * b * dt) * e;
  }
  pick(sx, sy) {
    let best = null, bd = 34;
    const v = this.tmpV, ox = this.ox, oz = this.oz;
    if (this.shown !== this.focus || this.lift[this.shown] < 0.5) return null; // no floor to pick from
    for (const w of this.workers.values()) {
      if (w.gone || w.state === 'hidden') continue;
      v.set(ox + X(w.x), 0.3 * this.charScale, oz + Z(w.y)).project(this.camera);
      const d = Math.hypot((v.x + 1) / 2 * this.cw - sx, (1 - v.y) / 2 * this.ch - sy);
      if (d < bd) { bd = d; best = w.id; }
    }
    if (!best) {
      v.set(ox + X(FOREMAN_POS.x), 0.85, oz + Z(FOREMAN_POS.y - 10)).project(this.camera);
      if (Math.hypot((v.x + 1) / 2 * this.cw - sx, (1 - v.y) / 2 * this.ch - sy) < 48) best = 'foreman';
    }
    return best;
  }
  bindInput() {
    const cv = this.canvas;
    const pointers = new Map();
    let drag = null;
    let pinch = null;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); this.zoomBy(Math.exp(-e.deltaY * 0.0014), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) }; drag = null; return; }
      drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now(), travel: 0, moved: false, orbit: e.button === 2 || e.button === 1 || e.shiftKey || e.altKey };
    });
    cv.addEventListener('pointermove', (e) => {
      const r = cv.getBoundingClientRect();
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.zoomBy(d / pinch.d);
        pinch.d = d;
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        drag.travel = Math.max(drag.travel, Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0));
        if (Math.abs(dx) + Math.abs(dy) > 3) { drag.moved = true; this.dragging = true; }
        if (!drag.moved) return;
        const c = this.cam;
        if (drag.orbit) {
          c.t.theta -= dx * 0.006;
          c.t.phi = Math.max(0.25, Math.min(1.35, c.t.phi - dy * 0.005));
          this.userTilt = true;
        } else {
          const scale = (c.r * 2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.ch;
          const right = this.tmpV.set(Math.cos(c.theta), 0, -Math.sin(c.theta));
          const fwd = this.tmpV2.set(-Math.sin(c.theta), 0, -Math.cos(c.theta));
          c.t.target.addScaledVector(right, -dx * scale).addScaledVector(fwd, dy * scale / Math.max(0.35, Math.cos(c.phi)));
          c.target.copy(c.t.target);
          if (c.vt) c.vt.set(0, 0, 0);
          c.flight = null;
          this.followMode = false;
        }
        c.fitted = false;
        drag.x = e.clientX; drag.y = e.clientY;
      } else {
        const h = this.pick(e.clientX - r.left, e.clientY - r.top);
        this.hover = h;
        this.hoverRoom = this.roomAt(e.clientX - r.left, e.clientY - r.top);
        this.hoverBuilding = h ? -1 : this.buildingAt(e.clientX - r.left, e.clientY - r.top);
        this.hoverShip = this.shipAt(e.clientX - r.left, e.clientY - r.top);
        cv.style.cursor = h || this.hoverShip || this.hoverBuilding >= 0 ? 'pointer' : 'grab';
        this.opts.onHover && this.opts.onHover(h, e.clientX - r.left, e.clientY - r.top);
      }
    });
    const up = (e) => {
      const r = cv.getBoundingClientRect();
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      // a click is a short, still press: after a drag (more than CLICK_SLOP px from where it went down, at any point)
      // or a long press, letting go never picks a worker or a building
      const still = drag && !drag.moved && Math.max(drag.travel, Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0)) <= CLICK_SLOP && performance.now() - drag.t0 <= CLICK_MS;
      if (still && e.type === 'pointerup' && e.button === 0) {
        const id = this.pick(e.clientX - r.left, e.clientY - r.top);
        const b = id ? -1 : this.buildingAt(e.clientX - r.left, e.clientY - r.top);
        if (b >= 0) this.askBuilding(b); // a closed building: the app decides whether to go in
        else if (!id && this.shipAt(e.clientX - r.left, e.clientY - r.top)) openHarbor();
        else this.opts.onPick && this.opts.onPick(id);
      }
      drag = null;
      this.dragging = false;
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { this.hover = null; this.hoverRoom = null; this.hoverBuilding = -1; this.hoverShip = false; this.opts.onHover && this.opts.onHover(null); });
    cv.addEventListener('dblclick', () => this.fit());
  }

  // ---------- per-frame ----------
  render(rawDt) {
    this.updateShells(rawDt);
    this.updateView();
    this.city.truckOut = this.sims[0].truck.x > 0;
    this.city.update(rawDt);
    const hb = this.city.harbor;
    this.moveHarborer(rawDt);
    if (hb && hb.shadow) { hb.shadow = false; this.shadowDirty = Math.max(this.shadowDirty, 1); }
    if (this.floor.visible) this.renderFloor(rawDt);
    // the haze starts further off as the camera pulls back, so the block view stays clear
    const back = Math.max(0, this.cam.r - 20);
    // polish round 2: on the floor the haze never reaches the building (it starts past the camera's look point plus
    // the slab's half diagonal)
    this.scene.fog.near = Math.max(this.T.fogNear + back * 0.9, this.blockView ? 0 : this.cam.r + 11); this.scene.fog.far = this.T.fogFar + back * 1.4;
    // polish round 2: no shadow redraw while flying out to the block (that pass alone was about 130k triangles a frame
    // over the closing lid); the block's shadows are drawn once the camera lands
    if (this.shadowDirty > 0 && !(this.blockView && this.cam.flight)) { this.shadowDirty--; this.sun.shadow.needsUpdate = true; this.renderer.shadowMap.needsUpdate = true; }
    this.updateTilt(rawDt);
    this.renderer.info.reset();
    if (this.post) this.post.ao = !(this.blockView && !this.cam.flight); // the block reads from its baked shading; AO only adds passes there
    // everything is put where it belongs once, here: three.js would walk the whole scene again before each of the frame's
    // renders (up to six while the kept picture is taken). The open floor's 600 nodes rest while the town is shown
    for (const o of this.scene.children) if (o !== this.floor || o.visible) o.updateMatrixWorld();
    this.scene.matrixWorldAutoUpdate = false;
    try {
      if (this.floor.visible) this.crewInstances();
      this.updateStill(rawDt);
      if (this.post) { try { this.post.render(); } catch (e) { if (!this.post.still) throw e; this.dropStill(e); } } else this.renderer.render(this.scene, this.camera);
    } finally { this.scene.matrixWorldAutoUpdate = true; }
    this.renderOverlay();
  }

  // View culling (visual round 9). The city is told which view it is drawn for: 'floor' with the shown building (it
  // may drop what that camera never sees) or 'block' (the block view, and any camera flight, in or out, so nothing
  // pops while the camera travels); city.js decides what that means (setView is optional, hence the guard). Closed
  // shells whose box (walls, roof, mast and truck run) is outside the camera frustum are hidden whole.
  updateView() {
    const key = this.blockView || this.arrival || (this.cam.flight && this.cam.flight.wide) ? 'block' : 'floor';
    if (key !== this.viewKey || this.shown !== this.viewShown || this.focus !== this.viewFocus) {
      this.viewKey = key; this.viewShown = this.shown; this.viewFocus = this.focus;
      if (key === 'block') this.city.setView?.('block'); else this.city.setView?.('floor', this.shown);
      if (this.city.setView) this.shadowDirty = Math.max(this.shadowDirty, 1); // its casters may have come or gone
    }
    const cam = this.camera;
    cam.updateMatrixWorld();
    const fr = this.frustum || (this.frustum = new THREE.Frustum()), m = this.tmpM || (this.tmpM = new THREE.Matrix4());
    fr.setFromProjectionMatrix(m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const box = this.tmpBox2 || (this.tmpBox2 = new THREE.Box3());
    LOTS.forEach((l, i) => {
      const sh = this.shells[i];
      sh.setBoardDown(key === 'floor' && i !== this.shown && l.z > LOTS[this.shown].z);
      box.min.set(l.x - SHELL.w / 2 - 1, -0.1, l.z - SHELL.d / 2 - 1);
      // polish round 2: in the floor view only the walls and mast count (a neighbour whose truck run alone grazes a
      // corner of the frame cost 29k triangles for a few street pixels); the block view and flights keep the truck run
      box.max.set(l.x + SHELL.w / 2 + (key === 'floor' ? 0.2 : TRUCK_REACH + 1), sh.height + 1.5, l.z + SHELL.d / 2 + 1);
      let vis = fr.intersectsBox(box);
      if (vis && key === 'floor' && i !== this.shown) {
        // the closed shell's own bounds (walls, roof, mast, windows; not its ground pool and drop shadow, which spread
        // past the walls; taken once while its lid is down), tested exactly
        if (!sh.ownBox && this.lift[i] <= 0 && sh.lid) { sh.group.updateMatrixWorld(true); sh.ownBox = new THREE.Box3(); for (const m of [sh.body, sh.metal, sh.windows, sh.roof]) if (m) sh.ownBox.expandByObject(m); sh.ownBox.expandByScalar(0.05); }
        if (sh.ownBox) vis = this.boxOnScreen(sh.ownBox);
      }
      if (vis !== sh.group.visible) { sh.group.visible = vis; if (this.blockView) this.shadowDirty = Math.max(this.shadowDirty, 1); }
    });
  }

  // Exact screen test for the floor view (polish round 2): the frustum test on a box is conservative, and with the
  // diorama yaw a neighbour's box corner grazed the frustum while nothing of it was on screen (29k triangles). Projects
  // the eight corners and tests their convex hull against the screen square (separating axes). A box partly behind the camera counts as on screen.
  boxOnScreen(box) {
    const v = this.tmpV, P = this.hullPts || (this.hullPts = Array.from({ length: 8 }, () => [0, 0]));
    let i = 0;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      v.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
      if (v.z > -this.camera.near) return true;
      v.applyMatrix4(this.camera.projectionMatrix);
      P[i][0] = v.x; P[i][1] = v.y; i++;
    }
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    if (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1) return false;
    // convex hull (monotone chain), then each hull edge as a separating axis against the square [-1, 1]^2
    const pts = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let k = pts.length - 1; k >= 0; k--) { const p = pts[k]; while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    const hull = lo.slice(0, -1).concat(hi.slice(0, -1));
    for (let k = 0; k < hull.length; k++) {
      const a = hull[k], b = hull[(k + 1) % hull.length], nx = b[1] - a[1], ny = a[0] - b[0];
      // counter-clockwise hull: the outward normal is (dy, -dx); the square is off this edge if all its corners are outside
      const d = nx * a[0] + ny * a[1];
      if (nx * (nx > 0 ? -1 : 1) + ny * (ny > 0 ? -1 : 1) > d) return false;
    }
    return true;
  }
  // Tilt-shift (High: block and floor views; Balanced: block view only; see post.js). Block view: it rises with the flight into the block and fades out
  // fast when leaving it; the focus band is the screen extent of the three factories. Floor view (visual round 7): a
  // gentler FLOOR_TILT whose sharp band is the open slab, so the park, river and street go soft and the floor reads
  // as a miniature. Both bands are recomputed every frame, so they follow orbit and zoom.
  updateTilt(rawDt) {
    const fl = this.cam.flight;
    const cur = this.tiltAmt || 0;
    this.tiltAmt = this.blockView && this.post ? Math.min(fl ? smoother(fl.u) : 1, cur + rawDt / 0.6) : Math.max(0, cur - rawDt / 0.35);
    const fcur = this.floorTilt || 0;
    // round 10: it fades out as the camera dollies in (a close-up is all slab, and faces must stay sharp)
    // polish round 2: off as soon as the camera is wheeled in past the fit (it smeared conveyors and shelves)
    // polish round 4 (WS2): read against the dolly's goal too, so a wheel-in drops the tilt-shift at once instead of
    // after the flight (on a slow frame rate the blur used to hang over the lower third of a close-up)
    const near = this.fitR ? Math.max(0, Math.min(1, (Math.min(this.cam.r, this.cam.t.r) / this.fitR - 0.9) / 0.08)) : 1;
    this.zoomNear = this.blockView ? 1 : near;
    const fwant = !this.blockView && this.post && TIERS[this.quality].floorTilt && !this.floorTiltOff && this.shown === this.focus && this.lift[this.shown] > 0.6 ? FLOOR_TILT * near : 0;
    this.floorTilt = fwant > fcur ? Math.min(fwant, fcur + (rawDt / 0.8) * FLOOR_TILT) : Math.max(fwant, fcur - rawDt / 0.35);
    // the block view's own exposure (a share of the theme's); without post tiltAmt eases to 0, so it lets go by itself
    const TH = THEMES[this.themeName];
    if (TH) setTone(this.renderer, TH.tone, TH.exposure * (1 + (((TH.blockPost && TH.blockPost.exposure) || 1) - 1) * this.tiltAmt));
    if (!this.post) return;
    const block = this.tiltAmt >= this.floorTilt;
    const amt = block ? this.tiltAmt : this.floorTilt;
    this.post.tilt = amt;
    const T = THEMES[this.themeName], bp = T && T.blockPost, gu = this.post.grade && this.post.grade.uniforms;
    // polish round 4 (WS2): the edge darkening eases off as the floor camera closes in (a close-up's corners stay
    // readable); the fitted floor and the block keep the theme's vignette
    if (gu && gu.uVignette && T && T.post && T.post.vignette != null && !this.blockView && !this.tiltAmt) {
      const vg = T.post.vignette * (0.35 + 0.65 * this.zoomNear);
      if (Math.abs(gu.uVignette.value - vg) > 1e-4) gu.uVignette.value = vg;
    }
    if (bp && gu) {
      const k = this.tiltAmt || 0;
      gu.uLiftAmt.value = T.post.lift + (bp.lift - T.post.lift) * k;
      gu.uContrast.value = T.post.contrast + (bp.contrast - T.post.contrast) * k;
    }
    if (amt <= 0) return;
    const v = this.tmpV2;
    let y0 = 9, y1 = -9;
    if (block) {
      LOTS.forEach((l, i) => {
        const hgt = this.shells[i].height;
        for (let k = 0; k < 8; k++) {
          v.set(l.x + (k & 1 ? 1 : -1) * SHELL.w / 2, k & 4 ? hgt : 0, l.z + (k & 2 ? 1 : -1) * SHELL.d / 2).project(this.camera);
          if (v.z < 1) { y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
        }
      });
    } else {
      // the slab's back wall tops and front edge where they are on screen (round 8: the yawed hero shot runs the
      // outer rooms off the sides, and an off-screen corner would widen the band into the street above)
      // Round 10: each edge is clipped to the panel's sides (where it crosses x = +-1 the crossing counts), so a yawed
      // shot whose front edge runs off the right side low still keeps every room in the sharp band.
      const l = LOTS[this.shown], N = 24;
      for (let k = 0; k < 2; k++) {
        let px = 0, py = 0, pin = false; // pin: the previous point is in front of the camera
        for (let i = 0; i <= N; i++) {
          v.set(l.x + X(-20 + (i / N) * (W + 40)), k ? 0 : WALL_H + 0.25, l.z + (k ? Z(H + 20) : Z(-20))).project(this.camera);
          if (v.z >= 1) { pin = false; continue; }
          if (Math.abs(v.x) <= 1) { y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
          // the part of the segment from the last point that lies between the panel's sides (it may span both)
          if (pin && px !== v.x) {
            for (const ex of [-1, 1]) {
              const f = (ex - px) / (v.x - px);
              if (f > 0 && f < 1) { const yy = py + f * (v.y - py); y0 = Math.min(y0, yy); y1 = Math.max(y1, yy); }
            }
          }
          px = v.x; py = v.y; pin = true;
        }
      }
    }
    if (y0 > y1) return;
    // NDC -> uv; a little room around the roofs (or the slab), a gentle ramp to full blur
    if (block) this.post.setBand(Math.max(0, (y0 + 1) / 2 - 0.03), Math.min(1, (y1 + 1) / 2 + 0.02), 0.28);
    else this.post.setBand(Math.max(0, (y0 + 1) / 2 - 0.035), Math.min(1, (y1 + 1) / 2 + 0.03), 0.22);
  }

  // The open floor of the shown building: machines, lights, truck, crew and effects.
  renderFloor(rawDt) {
    const t = this.time;
    const L = this.stationLight;
    if (this.sparks) {
      // shift complete: two seconds of confetti over the Foreman's office
      if (this.shower > 0) {
        this.shower -= rawDt;
        const r = ROOMS.office;
        FX.confettiShower(this.bits, X(r.x + 40), X(r.x + r.w - 40), Z(r.y + 30), Z(r.y + r.h - 40), 1.7, this.quality === 'high' ? 60 : 30, rawDt);
      }
      // dust motes in the lamp light on a quiet floor (round 10): looks only, fx.js's own random
      this.dustMotes(rawDt);
      this.sparks.update(rawDt * this.speed);
      this.bits.update(rawDt * this.speed);
    }

    // light pools + wall trims
    for (const [k, pool] of this.poolList || (this.poolList = Object.entries(this.pools))) {
      const v = L[k] || 0;
      const a = (this.warmK ?? 1) * (this.T.pool * (0.94 + Math.sin(t * 1.7 + pool.x * 3) * 0.06) + v * 0.12);
      this.poolMesh.setColorAt(pool.i, this.poolColor.copy(this.poolRest).lerp(pool.tint, Math.min(0.85, v)).multiplyScalar(a));
      if (this.capGlowIdx && this.capGlowIdx[k] != null) this.capMat.userData.capU.uCapGlow.value[this.capGlowIdx[k]] = 0.03 + v * 0.16; // a busy room's wall caps glow, softly (1.2 read as a neon frame)
    }
    this.poolMesh.instanceColor.needsUpdate = true;
    // archive
    this.anim.archiveLamp.material.emissiveIntensity = 0.4 + L.archive * 2.5;
    // radio: dish spins faster with web work, waves pulse out
    this.anim.dish.rotation.y += rawDt * this.speed * (0.25 + L.antenna * 2.8);
    this.anim.dishTip.material.emissiveIntensity = 1 + Math.sin(t * 8) * L.antenna * 2;
    this.anim.mastLight.material.emissiveIntensity = Math.sin(t * 3) > 0.6 ? 3 : 0.3;
    this.waves.forEach((w, i) => {
      const ph = (t * 0.7 + i / 3) % 1;
      w.scale.setScalar(0.4 + ph * 2.2);
      w.material.opacity = (1 - ph) * L.antenna * 0.55;
      w.visible = w.material.opacity > 0.004; // no draw while the dish is quiet
    });
    for (const m of this.radioScreens) { m.emissiveIntensity = 0.25 + L.antenna * 1.6; if (m.emissiveMap) m.emissiveMap.offset.x = (t * (0.1 + L.antenna)) % 1; }
    // office screens follow the foreman
    const f = this.foreman;
    const fActive = f.state !== 'idle';
    const fQuiet = !fActive && this.sim.shift.state !== 'running';
    // polish round 4 (WS2): merged with the desk screens (officeScreenDs: colour x strength), painted with them below
    if (this.officeScreenDs) this.officeScreenDs.forEach((d, i) => {
      if (fQuiet) { d.color.setHSL((0.6 + Math.sin(t * 0.04 * TAU + i * 1.9) * 0.1 + 1) % 1, 0.5, 0.64); d.k = 0.32 + Math.sin(t * 0.5 + i * 2.1) * 0.08; }
      else { d.k = fActive ? 0.8 + Math.sin(t * 9 + i) * 0.25 : 0.3; d.color.copy(fActive && i === 1 ? LAMP.screenGold : LAMP.screenBlue); }
    });
    else this.officeScreens.forEach((s, i) => {
      if (fQuiet) {
        // the Foreman's monitors idle on a slow screensaver: drifting pastel, soft breathing, lines creeping by
        s.material.emissive.setHSL((0.6 + Math.sin(t * 0.04 * TAU + i * 1.9) * 0.1 + 1) % 1, 0.5, 0.64);
        s.material.emissiveIntensity = 0.32 + Math.sin(t * 0.5 + i * 2.1) * 0.08;
        s.material.emissiveMap.offset.y = (t * 0.03 + i * 0.3) % 1;
        return;
      }
      s.material.emissiveIntensity = fActive ? 0.8 + Math.sin(t * 9 + i) * 0.25 : 0.3; s.material.emissive.copy(fActive && i === 1 ? LAMP.screenGold : LAMP.screenBlue); s.material.emissiveMap.offset.y = fActive ? (t * 0.5) % 1 : 0;
    });
    // inbox pile: a report joins it when its parcel lands (reports still in the air are not on it yet), and the pile
    // squashes and bounces for a moment
    const pile = Math.max(0, Math.min(this.inboxCount - (this.arcFx ? this.arcFx.pending('report') : 0), 12));
    const bouncing = this.inboxBounce >= 0;
    if (this.inboxStack.count !== pile || bouncing) {
      const o = this.pileObj || (this.pileObj = new THREE.Object3D());
      let sq = 0;
      if (bouncing) { this.inboxBounce += rawDt; const b = this.inboxBounce; sq = Math.exp(-b * 9) * Math.sin(b * 26) * 0.32; if (b > 0.6) { this.inboxBounce = -1; sq = 0; } }
      for (let i = 0; i < pile; i++) {
        const top = i >= pile - 2 ? 1 : 0.4;
        const row = Math.floor(i / 2) * 0.05 * (1 - sq * 0.6);
        o.position.set(X(INBOX.x) + ((i % 2) - 0.5) * 0.16, 0.24 + row, Z(INBOX.y) + (i % 3) * 0.02);
        o.rotation.y = Math.sin(i * 3.1) * 0.2;
        o.scale.set(0.2 * (1 + sq * top * 0.5), 0.045 * (1 - sq * top), 0.14 * (1 + sq * top * 0.5));
        o.updateMatrix(); this.inboxStack.setMatrixAt(i, o.matrix);
      }
      this.inboxStack.count = pile;
      this.inboxStack.instanceMatrix.needsUpdate = true;
    }
    // switchboard lamps
    // (each lamp's color is only rewritten, and the color buffer only re-sent, when it switches on or off)
    const sb = L.switchboard;
    const lampOn = this.lampOn || (this.lampOn = new Int8Array(this.switchLampCount).fill(-1));
    let lampsChanged = false;
    for (let i = 0; i < this.switchLampCount; i++) {
      const lit = Math.sin(t * (1 + sb * 9) + i * 1.37 + (i % 4) * 2.2) > 0.55 - sb * 0.8 ? 1 : 0;
      if (lampOn[i] === lit) continue;
      lampOn[i] = lit; lampsChanged = true;
      this.switchLamps.setColorAt(i, lit ? (i % 5 === 0 ? LAMP.gold : LAMP.cyan) : LAMP.off);
    }
    if (lampsChanged) this.switchLamps.instanceColor.needsUpdate = true;
    this.cables.forEach((cb, i) => { cb.rotation.x = Math.sin(t * 1.3 + i) * 0.02 * (0.3 + sb); });
    // engine
    const eb = L.engine;
    const sp = 2 + eb * 16;
    this.pistons.forEach((p, i) => { p.position.y = 0.74 + Math.max(0, Math.sin(t * sp + i * 1.57)) * 0.12; });
    this.flywheel.rotation.x += rawDt * this.speed * sp * 0.5;
    const ledOn = this.ledOn || (this.ledOn = new Int8Array(this.ledCount).fill(-1));
    let ledsChanged = false;
    for (let i = 0; i < this.ledCount; i++) {
      const on = Math.sin(t * (3 + eb * 12) + i * 3.1 + (i % 7) * 1.7) > 0.4 - eb * 0.7 ? 1 : 0;
      if (ledOn[i] === on) continue;
      ledOn[i] = on; ledsChanged = true;
      this.leds.setColorAt(i, on ? (i % 3 === 0 ? LAMP.gold : LAMP.green) : LAMP.ledOff);
    }
    if (ledsChanged) this.leds.instanceColor.needsUpdate = true;
    for (const m of this.engineScreens) { m.emissiveIntensity = 0.3 + eb * 1.5; m.emissiveMap.offset.y = (t * (0.05 + eb * 0.6)) % 1; }
    // assembly line
    const wb = L.workbench;
    const r = ROOMS.workbench;
    this.beltT = (this.beltT || 0) + rawDt * this.speed * (0.15 + wb * 1.1);
    const runs = this.beltRuns, per = Math.ceil(this.beltBoxes.length / runs.length);
    this.beltBoxes.forEach((b, i) => { const [x0, x1] = runs[i % runs.length]; const u = (this.beltT * runs.length + Math.floor(i / runs.length) / per) % 1; b.position.x = X(x0 + 14 + u * (x1 - x0 - 28)); b.visible = u > 0.03 && u < 0.97; });
    this.robotArms.forEach((a) => {
      const s = t * (0.8 + wb * 3.5) + a.phase;
      a.turn.rotation.y = Math.sin(s) * 0.9;
      a.upper.rotation.x = 0.35 + Math.sin(s * 1.3) * 0.25;
      a.elbow.rotation.x = 0.9 + Math.sin(s * 1.7) * 0.35;
      a.tip.material.emissiveIntensity = wb > 0.1 ? 0.5 + Math.abs(Math.sin(s * 9)) * 2.5 : 0.2;
      if (wb > 0.2 && this.sparks && FX.rnd() < rawDt * 26 * wb) {
        a.tip.getWorldPosition(this.tmpV);
        const R = FX.rnd, i = this.sparks.spawn(FX.FRAME.streak, this.tmpV.x - this.ox, this.tmpV.y, this.tmpV.z - this.oz, (R() - 0.5) * 1.5, R() * 1.2, (R() - 0.5) * 1.5, 0.17, 0.4, '#ffd27a');
        this.sparks.align[i] = 1; this.sparks.grav[i] = 7; this.sparks.floorY[i] = 0.07;
      }
    });
    // Test Lab: every finished test or tryout is pinned up, green or red (three plans are always there)
    this.stickyMesh.count = Math.min(this.stickyMax, 3 + this.stickies);
    const mkKey = this.shown + ':' + (this.sim.markN || 0) + ':' + this.stickies;
    if (mkKey !== this.markKey) {
      this.markKey = mkKey;
      this.sim.marks.forEach((ok, i) => { if (3 + i < this.stickyMax) this.stickyMesh.setColorAt(3 + i, new THREE.Color(ok ? MARK_COLOR.pass : MARK_COLOR.fail)); });
      if (this.stickyMesh.instanceColor) this.stickyMesh.instanceColor.needsUpdate = true;
    }
    // lobby clock
    this.anim.clockHand.rotation.z = -t * 0.8;
    // pod screens light up in the occupant's color
    const occ = this.occ || (this.occ = new Map()), quiet = this.sim.shift.state !== 'running';
    occ.clear();
    for (const w of this.workers.values()) if (!w.gone && w.state !== 'hidden' && w.hasDesk !== false && w.desk < DESKS.length) occ.set(w.desk, w);
    // merged screens (deskScreenMesh: colour x strength per screen in vertex colours) or the basic build's own materials
    this.deskScreens.forEach((d, i) => {
      const w = occ.get(i), c = d.mat ? d.mat.emissive : d.color;
      let k;
      if (w) { c.set(w.color); k = w.state === 'think' ? 1.2 + Math.sin(t * 6) * 0.3 : 0.55; }
      else if (quiet) {
        // screensaver on an empty floor (round 10): a slow pastel drift and breathing, each desk on its own phase
        const ph = t * 0.05 + i * 0.17;
        c.setHSL((0.58 + Math.sin(ph * TAU) * 0.12 + 1) % 1, 0.55, 0.62);
        k = 0.16 + Math.sin(t * 0.6 + i * 1.3) * 0.05;
      } else { c.copy(LAMP.screenBlue); k = 0.08; }
      if (d.mat) d.mat.emissiveIntensity = k; else d.k = k;
    });
    if (this.dsMat) this.dsMat.emissiveMap.offset.y = quiet ? (t * 0.02) % 1 : 0;
    this.paintDeskScreens();
    // truck
    const tr = this.truck;
    this.truckG.position.x = X(ROOMS.dock.x + ROOMS.dock.w + 8 + tr.x);
    this.truckG.visible = tr.x < 1400;
    this.truckCrates.forEach((cm, i) => { cm.visible = i < Math.min(3, this.sim.loaded); });
    this.renderShipping();
    // lamps flicker a touch at night
    // room lights breathe a touch at night and brighten with their station's work
    const P = RL.uRLPos.value, night = this.themeName === 'night';
    const wk = this.warmK ?? 1;
    this.roomLamps.forEach((l, i) => { P[i].w = wk * this.T.lampI * ((night ? 0.96 + Math.sin(t * 1.3 + i * 7) * 0.025 : 1) + (L[l.key] || 0) * 0.35); });
    this.decor?.update?.(rawDt, t);
    this.set?.update(rawDt, t);
    this.renderCapsules();
    this.renderArcs(rawDt * this.speed);
    this.renderWorkers();
    this.renderForeman();
    this.renderFrontDesk();
    // measured here while nobody is on the floor, not in the first hire's first frame (42 ms; polish round 7)
    if (!this.propBoxes && this.prewarmed && this.ovFrame > 30 && !this.workers.size) this.occBoxes();
  }

  renderCapsules() {
    const alive = new Set();
    for (const cap of this.capsules) {
      alive.add(cap);
      let m = this.capsuleMeshes.get(cap);
      if (!m) {
        const g = new THREE.Group();
        const col = cap.color;
        const glow = mat(col, { emissive: col, ei: 1.4, rough: 0.3 });
        if (cap.kind === 'crate') add(g, G.box, mat('#c49a68'), 0, 0, 0, 0.16);
        else if (cap.kind === 'letter') { add(g, G.box, mat('#fffaf0', { emissive: '#ffe7a8', ei: 0.4 }), 0, 0, 0, [0.16, 0.1, 0.02]); add(g, G.box, glow, 0, 0, 0.012, [0.05, 0.05, 0.01]); }
        else add(g, G.sphere, glow, 0, 0, 0, [0.07, 0.05, 0.05]);
        shareShaders(g);
        this.floor.add(g);
        this.capsuleMeshes.set(cap, g);
        m = g;
      }
      const p = this.pipes.get(cap.pts);
      if (p) {
        p.path.getPointAt(Math.min(1, ease(Math.min(1, cap.t))), m.position);
        if (p.rail) m.position.y += 0.07; // rides on top of the floor rail (polish round 5)
        m.rotation.y += 0.1;
      }
    }
    for (const [cap, m] of this.capsuleMeshes) if (!alive.has(cap)) { this.floor.remove(m); this.capsuleMeshes.delete(cap); }
  }

  // Crew motion lives in axoanim.js (walk, idle life, station gestures, story beats); here each worker is placed on
  // the floor and the selection ring is tinted. Heads never track the camera: nothing below reads it.
  renderWorkers() {
    const t = this.time, dt = this.animT == null ? 0 : Math.max(0, Math.min(0.1, t - this.animT));
    this.animT = t;
    const k = this.charScale;
    let alive = 0, nb = 0;
    for (const w of this.workers.values()) {
      const v = this.vis.get(w.id);
      if (!v) continue;
      const P = v.parts;
      if (w.gone) { P.root.visible = false; continue; }
      if (w.state !== 'hidden') alive++;
      this.storyBeats(w, v);
      P.root.visible = w.state !== 'hidden';
      if (!P.root.visible) continue;
      if (!v.anim) v.anim = createAnim(w.id, P);
      P.root.position.set(X(w.x), 0.05, Z(w.y));
      P.root.rotation.y = w.face;
      // The Secretary's task card rides their hand for a moment after she hands it over (sim.frontDesk.cards)
      const card = this.cardOf(w.id);
      v.anim.cardAt = card ? card.at : null;
      setCarry(P, cardCarry(w.carry, v.anim.cardAt, t));
      animateWorker(P, v.anim, w, t, dt, k, this.sim.time);
      // a display-only turn on the spot (axoanim's reading turn in the Archive); the sim heading is untouched
      if (v.anim.turn) P.root.rotation.y = w.face + v.anim.turn;
      if (P.hat.userData.blink) P.hat.userData.blink.material.emissiveIntensity = Math.sin(t * 6) > 0 ? 2.5 : 0.4;
      if (P.beam) P.beam.visible = w.state === 'work' && !w.path.length;
      const selected = w.id === this.selected, sel = selected || w.id === this.hover;
      // round 10: the crew's contact shadows draw as one instanced mesh (blobInstance), not one draw each
      if (P.blob) nb = this.blobInstance(P, nb);
      P.ring.visible = sel;
      if (sel) {
        // gold only when selected; the worker's own colour on hover; a slow soft pulse
        const rc = selected ? '#e2bd6a' : w.color;
        if (P.ringC !== rc) { P.ringC = rc; P.ring.material.color.set(rc); } // parse the color string only when it changes
        P.ring.material.opacity = 0.75 + Math.sin(t * 3) * 0.15;
      }
    }
    // the Foreman's and the Secretary's contact shadows ride in the same instanced draw (they share the crew blob's geometry and material)
    for (const P of [this.foremanParts, this.deskParts]) if (P && P.blob && P.root.parent === this.floor) nb = this.blobInstance(P, nb);
    if (this.blobs) { this.blobs.count = nb; this.blobs.visible = nb > 0; if (nb) this.blobs.instanceMatrix.needsUpdate = true; }
    // the whole crew has clocked out: the shift is done, a gentle confetti shower over the Foreman's office
    if (this.aliveSim === this.sim && this.lastAlive > 0 && alive === 0 && this.sim.order.length && this.sim.shift.state !== 'failed') {
      this.shower = 2.4;
      // the Foreman's cheer hop (axoanim cheerT) with a puff of paper over his desk
      if (this.foremanAnim) this.foremanAnim.cheerT = 0;
      if (this.sparks && FX.cheerBurst) FX.cheerBurst(this.bits, this.sparks, X(FOREMAN_POS.x), 1.35, Z(FOREMAN_POS.y + FOREMAN_DY));
    }
    this.aliveSim = this.sim; this.lastAlive = alive;
  }
  // Once everything has moved and stands where it belongs (render): carried things (books, laptops, parcels...) draw as
  // one instanced mesh per kind (polish round 1), faces too.
  crewInstances() {
    const CI = this.carryI || (this.carryI = new Map()), floorInv = (this.floorInv || (this.floorInv = new THREE.Matrix4())).copy(this.floor.matrixWorld).invert();
    for (const I of CI.values()) I.n = 0;
    for (const w of this.workers.values()) {
      const v = this.vis.get(w.id), P = v && v.parts;
      if (P && P.root.visible && P.carry.children.length) this.carryInstance(P, floorInv);
    }
    for (const I of CI.values()) { I.count = I.n; I.visible = I.n > 0; if (I.n) { I.instanceMatrix.needsUpdate = true; I.computeBoundingSphere(); } }
    this.faceInstances(floorInv);
    this.warmDraw();
  }
  // Polish round 5 (WS3, draw diet): every worker's eyes and face ink share one material each (axo3d.js) and one of a
  // few cached geometries (the face swaps geometry for blinks and moods), so they draw as one instanced mesh per
  // (geometry, material) instead of two draws a worker: about 16 draws fewer in rush hour. The worker's own mesh is
  // moved to layer FACE_LAYER (the camera never renders it), so its visible flag still means what axo3d/axoanim set.
  faceInstances(floorInv) {
    const FI = this.faceI || (this.faceI = new Map());
    for (const I of FI.values()) I.n = 0;
    const vis = (m) => { for (let o = m; o && o !== this.floor; o = o.parent) if (!o.visible) return false; return true; };
    // the Foreman and the Secretary too: beside the instanced crew, a plain mesh on the same material makes three.js look
    // its shader up again, twice a frame
    const all = this.faced || (this.faced = []);
    all.length = 0;
    all.push(this.foremanParts, this.deskParts);
    for (const w of this.workers.values()) { const v = !w.gone && w.state !== 'hidden' && this.vis.get(w.id); if (v) all.push(v.parts); }
    for (const P of all) {
      if (!P || !P.root.visible || P.root.parent !== this.floor) continue;
      for (let k = 0; k < 2; k++) {
        const m = k ? P.ink : P.face;
        if (!m || !m.isMesh || m.isSkinnedMesh || Array.isArray(m.material)) continue;
        if (!m.userData.faceInst) { m.userData.faceInst = true; m.layers.set(FACE_LAYER); }
        if (!vis(m)) continue;
        const I = this.faceInst(m);
        if (I.n >= FACE_MAX) { m.layers.enableAll(); continue; }
        I.setMatrixAt(I.n++, (this.faceM || (this.faceM = new THREE.Matrix4())).multiplyMatrices(floorInv, m.matrixWorld));
      }
    }
    for (const I of FI.values()) { I.count = I.n; I.visible = I.n > 0; if (I.n) I.instanceMatrix.needsUpdate = true; }
  }
  faceInst(m) {
    const FI = this.faceI || (this.faceI = new Map()), key = m.geometry.id + ':' + m.material.id;
    let I = FI.get(key);
    if (!I) {
      I = new THREE.InstancedMesh(m.geometry, m.material, FACE_MAX);
      live(I); I.castShadow = false; I.receiveShadow = false; I.frustumCulled = false; I.renderOrder = m.renderOrder; I.count = 0; I.n = 0; I.visible = false;
      this.floor.add(I); I.updateMatrixWorld(); // the frame's walk is over (render)
      FI.set(key, I);
    }
    return I;
  }
  // A worker's carried thing into its kind's instanced mesh (the carry meshes share one geometry per kind and one
  // material, axo3d.js setCarry); the worker's own carry mesh is hidden. Up to CARRY_MAX of a kind, then it draws itself.
  carryInstance(P, floorInv) {
    const m = P.carry.children[0];
    const I = this.carryInst(m);
    if (I.n >= CARRY_MAX) { m.visible = true; return; }
    m.visible = false;
    I.setMatrixAt(I.n++, this.carryM.multiplyMatrices(floorInv, m.matrixWorld));
  }
  carryInst(m) {
    const CI = this.carryI || (this.carryI = new Map());
    let I = CI.get(m.geometry);
    if (!I) {
      I = new THREE.InstancedMesh(m.geometry, roomLit(m.material), CARRY_MAX);
      I.castShadow = false; I.receiveShadow = false; I.count = 0; I.n = 0; I.visible = false;
      this.floor.add(I); I.updateMatrixWorld();
      CI.set(m.geometry, I);
      this.carryM = this.carryM || new THREE.Matrix4();
    }
    return I;
  }
  // Polish round 7: what the first hires draw through (instanced eyes, face ink and carried things, an explorer's lamp
  // beam) is made at build time, so the arrival's background compile (prewarm) links it with everything else. Made at
  // the first worker instead, it linked inside that worker's first frames: two stalls of 800 to 900 ms, 3 and 5 s
  // into the first shift. Then each is drawn once at size zero when its program is ready (warmDraw): Direct3D builds
  // the real shader only at a first draw.
  warmCrew() {
    const P = buildAxo('sky', 'explorer', {});
    P.root.traverse((o) => { if (o.material && !Array.isArray(o.material)) roomLit(o.material); });
    this.warmList = [];
    for (const m of [P.face, P.ink]) if (m && m.isMesh) this.warmList.push(this.faceInst(m));
    setCarry(P, 'card');
    if (P.carry.children[0]) this.warmList.push(this.carryInst(P.carry.children[0]));
    this.warmList.push(this.cardFlyers[0]);
    if (P.beam) { const b = new THREE.Mesh(P.beam.geometry, P.beam.material); b.visible = false; this.floor.add(b); this.warmList.push(b); }
  }
  // One waiting mesh a frame, size zero; nothing shows. Undone at the next call. Skipped for what the crew already draws.
  warmDraw() {
    const u = this.warmNow;
    if (u) {
      this.warmNow = null;
      if (u.isInstancedMesh) { if (!u.n) { u.count = 0; u.visible = false; } } else { u.visible = false; u.scale.setScalar(1); }
    }
    const L = this.warmList;
    if (!L || !L.length || !this.prewarmed) return;
    const m = L[0], ps = this.renderer.properties.get(m.material).programs;
    if (m.visible) { L.shift(); return; }
    if (!ps || !ps.size) return;
    for (const p of ps.values()) if (p.isReady && !p.isReady()) return;
    L.shift();
    if (m.isInstancedMesh) { m.setMatrixAt(0, (this.warmM || (this.warmM = new THREE.Matrix4())).makeScale(0, 0, 0)); m.instanceMatrix.needsUpdate = true; m.count = 1; } else { m.scale.setScalar(0); m.updateMatrixWorld(); }
    m.visible = true;
    this.warmNow = m;
  }
  // One worker's contact shadow into the shared instanced mesh (built from the first worker's blob, which shares its
  // geometry and material with every crew blob in axo3d.js). The worker's own blob mesh is hidden; its pose (the
  // squash axoanim gives it) is copied through root x blob.
  blobInstance(P, i) {
    if (!this.blobs) {
      if (P.blob.material.userData.shared === false) return i;
      const m = new THREE.InstancedMesh(P.blob.geometry, P.blob.material, 40);
      m.frustumCulled = false; m.renderOrder = P.blob.renderOrder; m.castShadow = false; m.receiveShadow = false;
      m.count = 0;
      this.floor.add(m);
      this.blobs = m;
      this.blobM = new THREE.Matrix4();
    }
    if (i >= 40) return i;
    P.blob.visible = false;
    P.root.updateMatrix(); P.blob.updateMatrix();
    this.blobs.setMatrixAt(i, this.blobM.multiplyMatrices(P.root.matrix, P.blob.matrix));
    return i + 1;
  }
  // One cheap effect per story moment, each fired once per worker: stepping in at the street door, finishing (a
  // star and a check over the head), clocking out (a warm glow where the door swings). Errors come through
  // simBurst. Flags start from the worker's state when their visuals are first seen, so a floor switch replays nothing.
  storyBeats(w, v) {
    if (!this.sparks) return;
    const cur = w.cur;
    if (v.fxInit !== true) { v.fxInit = true; v.popped = (w.appear || 0) > 0.05 || w.state !== 'hidden'; v.finished = !!w.doneQueued && !(cur && cur.kind === 'deliver' && !cur.dropped); v.out = !!(cur && cur.kind === 'exit' && w.alpha < 1); }
    if (!v.popped && w.state !== 'hidden') {
      v.popped = true;
      if (!w.parent) {
        FX.popConfetti(this.bits, this.sparks, X(LOBBY_GATE.x - 46), 0.42, Z(LOBBY_GATE.y), 8, FX.DOOR_RING ? FX.DOOR_RING.color : undefined, FX.DOOR_RING ? FX.DOOR_RING.alpha : undefined);
        if (FX.doorSpill) FX.doorSpill(this.sparks, X(LOBBY_GATE.x - 40), 0.3, Z(LOBBY_GATE.y));
      }
    }
    if (!v.finished && cur && cur.kind === 'deliver' && cur.dropped) {
      v.finished = true;
      if (w.status === 'completed') FX.finishFlourish(this.bits, this.sparks, X(w.x), 0.98, Z(w.y), '#8ee6a8');
      else FX.errorCloud(this.bits, X(w.x), 0.98, Z(w.y));
    }
    if (!v.out && cur && cur.kind === 'exit' && w.alpha < 0.98) {
      v.out = true;
      FX.doorGlow(this.sparks, X(LOBBY_GATE.x - 50), 0.32, Z(LOBBY_GATE.y));
    }
  }

  renderForeman() {
    const f = this.foreman, P = this.foremanParts, t = this.time;
    const A = this.foremanAnim;
    const dt = A.lastT == null ? 0 : Math.max(0, Math.min(0.1, t - A.lastT));
    A.lastT = t;
    // a report landing in the inbox makes him happy for a moment (per building: a floor switch is not a report)
    // with the arcs on, he reacts when the parcel lands on the pile, not when it leaves the sender's hands
    const sim = this.sim, n = this.inboxCount;
    let report = !this.arcFx && A.sim === sim && n > A.inbox;
    if (this.fmReport) { this.fmReport = false; report = true; }
    A.sim = sim; A.inbox = n;
    P.root.scale.setScalar(1.55);
    const phone = callEnv(this.frontDesk.call, t);
    animateForeman(P, A, f, t, dt, report, phone);
    setCarry(P, phone > 0.3 ? 'phone' : null);
    if (this.fmPhone) this.fmPhone.handset.visible = phone <= 0.3;
    const sel = this.selected === 'foreman' || this.hover === 'foreman';
    P.ring.visible = sel;
    if (sel) P.ring.material.opacity = 0.75 + Math.sin(t * 3) * 0.15;
  }

  // The Secretary at the front desk (axoanim animateFrontDesk): idle life, typing while she works as a front-desk subagent,
  // and the phone call about each new order (the handset leaves its cradle for her mitten).
  renderFrontDesk() {
    const P = this.deskParts, A = this.deskAnim;
    if (!P) return;
    const t = this.time, dt = A.lastT == null ? 0 : Math.max(0, Math.min(0.1, t - A.lastT));
    A.lastT = t;
    const d = this.frontDesk, phone = callEnv(d.call, t);
    // the task card she is handing out now (sim.frontDesk.cards), see deskCard()
    const card = deskCard(d.cards, t);
    let yaw = 0;
    if (card) {
      // turn toward the worker (where they stand now), relative to the way her desk faces
      const w = this.workers.get(card.id), wx = w ? w.x : card.x, wy = w ? w.y : card.y;
      yaw = Math.atan2(wx - FRONT_DESK.x, wy - FRONT_DESK.y) - Math.atan2(FRONT_DESK.face[0] - FRONT_DESK.x, FRONT_DESK.face[1] - FRONT_DESK.y);
      // the hand-off itself: a few soft sparkles at the worker's hands
      if (t >= card.at && A.cardDone !== card) {
        A.cardDone = card;
        if (this.active && this.sparks && FX.sparkles) FX.sparkles(this.sparks, X(wx), 0.5, Z(wy), 5, '#f3c9d6', 0.16, 0.45);
      }
    }
    animateFrontDesk(P, A, d, t, dt, phone, card, yaw);
    P.root.scale.setScalar(this.charScale || 1);
    setCarry(P, phone > 0.3 ? 'phone' : card && t < card.at - CARD_FLY ? 'card' : null);
    this.flyCards(d.cards, t);
    if (this.deskPhone) this.deskPhone.handset.visible = phone <= 0.3;
  }
  // The task cards hopping over the counter (axoanim cardFlight), from her side to wherever the worker stands now, turned
  // to the camera so the card reads as a card from every angle.
  flyCards(cards, t) {
    let n = 0;
    for (const c of cards) {
      if (n >= this.cardFlyers.length) break;
      const f = cardFlight(c, t);
      if (!f) continue;
      const w = this.workers.get(c.id), wx = w ? w.x : c.x, wy = w ? w.y : c.y;
      const dx = wx - FRONT_DESK.x, dy = wy - FRONT_DESK.y, far = Math.hypot(dx, dy) || 1;
      const at = 22 + (Math.max(22, far - 22) - 22) * f.k; // px from her centre: from her hand to the worker's
      const m = this.cardFlyers[n++];
      m.visible = true;
      m.position.set(X(FRONT_DESK.x + (dx / far) * at), f.h, Z(FRONT_DESK.y + (dy / far) * at));
      m.quaternion.copy(this.camera.quaternion);
      m.rotateZ(f.tilt);
      m.scale.setScalar(f.s);
    }
    for (; n < this.cardFlyers.length; n++) this.cardFlyers[n].visible = false;
  }
  // The task card being handed to worker id, or null (a handful at most, so a plain scan).
  cardOf(id) {
    for (const c of this.frontDesk.cards) if (c.id === id) return c;
    return null;
  }

  // A few dust motes drifting under the room lamps while no shift runs (fx.js dustMote; Low tier: none). They are
  // counted here and never pass FX.MOTE_MAX; spawn points are the room lamps and pendant pools.
  dustMotes(dt) {
    if (!FX.dustMote || this.quality === 'low' || this.sim.shift.state === 'running' || this.blockView || REDUCED_MOTION) return;
    // one every 0.6 s, each lives at most 9 s: never more than 15 at once (FX.MOTE_MAX 16)
    const now = this.time;
    if (now < (this.moteNext || 0) && now > (this.moteNext || 0) - 1) return;
    this.moteNext = now + (9 / FX.MOTE_MAX) * 1.07;
    const lamps = this.roomLamps;
    if (!lamps || !lamps.length) return;
    const r = FX.rnd, l = lamps[(r() * lamps.length) | 0], R = ROOMS[l.key];
    if (!R) return;
    const cx = X(R.x + R.w / 2), cz = Z(R.y + R.h / 2);
    FX.dustMote(this.sparks, cx + (r() - 0.5) * R.w * S * 0.6, 0.25 + r() * 0.45, cz + (r() - 0.5) * R.h * S * 0.5);
  }
  // Project a point of the open floor (floor-local meters) to overlay pixels. Null when off-screen/behind.
  proj(x, y, z) { return this.projWorld(x + this.ox, y, z + this.oz); }
  projWorld(x, y, z) {
    const v = this.tmpV.set(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return [(v.x + 1) / 2 * this.cw, (1 - v.y) / 2 * this.ch];
  }

  // ---------- overlay layout ----------
  // Every chip on the floor (room labels, shell chips, name tags, speech bubbles) is an item with a wanted screen
  // rect. layoutOverlay() places them greedily by priority (selected worker, Foreman, fresh bubbles, name tags, stale
  // bubbles, shell chips, room labels): an item that would land on a placed one nudges up to 18 px (with a hairline
  // leader back to its anchor), then falls back (a bubble collapses to a dot), else it fades out. No two visible
  // chips ever overlap. Sizes are measured once per content change on a hidden twin, so the loop never reads layout;
  // chips move by transform only (origin 0 0) and styles are written only when they change.
  sizeOf(cls, html) {
    const k = cls + '\u0001' + html;
    let s = this.sizeCache.get(k);
    if (s) return s;
    if (this.sizeCache.size > 400) this.sizeCache.clear();
    const m = this.meas;
    m.className = cls;
    m.innerHTML = html;
    s = [m.offsetWidth, m.offsetHeight];
    // a chip measured while the overlay is hidden reads 0: do not keep that
    if (s[0] > 0) this.sizeCache.set(k, s);
    return s;
  }
  elSize(el) {
    const mk = (el.mk | 0) + ':' + this.sizeEpoch;
    if (el.msz && el.msk === mk) return el.msz;
    const s = this.sizeOf(el.className.replace(/\b(hidden|pip-\w+)\b/g, ''), el.innerHTML);
    if (s[0] > 0) { el.msz = s; el.msk = mk; }
    return s;
  }
  ovItem(el, x, y, w, h, s, pri, offs, extra) {
    const it = this.ovItems[this.ovN] || (this.ovItems[this.ovN] = {});
    this.ovN++;
    it.el = el; it.x = x; it.y = y; it.w = w * s; it.h = h * s; it.s = s; it.pri = pri; it.offs = offs;
    it.force = false; it.instant = false; it.quick = false; it.nub = false; it.dot = null; it.lead = null; it.foot = null; it.B = null; it.b = null; it.color = ''; it.emph = false; it.alpha = 1; it.own = null; it.spots = false; it.must = false;
    if (extra) Object.assign(it, extra);
    return it;
  }
  layoutOverlay() {
    const items = this.ovItems.slice(0, this.ovN);
    items.sort((a, b) => b.pri - a.pri);
    const placed = this.ovPlaced; placed.length = 0;
    // the HUD drawn over the canvas (building chips, view tools, live feed, perf readout) is placed first: chips
    // give way to it (or hide) instead of sliding under it
    for (const r of this.hudRects()) placed.push(r);
    // polish round 7: every drawn head comes next, before any chip, so no pill, label or bubble of any priority ever
    // sits on one. Each head carries its owner's id (r.own): that worker's own name pill may touch its own hat
    if (this.overlayOn) for (const r of this.ovBodies || []) placed.push(r);
    const solid = placed.length;
    const cw = this.cw, ch = this.ch, gone = this.ovGone || (this.ovGone = []);
    gone.length = 0;
    let own = null;
    const hit = (x0, y0, x1, y1, pad, n = placed.length) => {
      for (let i = 0; i < n; i++) { const p = placed[i], q = p.own ? 0 : pad; if (x0 < p[2] + q && x1 > p[0] - q && y0 < p[3] + q && y1 > p[1] - q && !(own && p.own && (own === p.own || (own.has && own.has(p.own))))) return true; }
      return false;
    };
    let nl = 0;
    const now = performance.now() / 1000;
    for (const it of items) {
      const el = it.el;
      own = it.own;
      // a chip already on screen keeps its place on a hair less room: no flicker at the edges
      const pad = el.lshown ? 1 : 4;
      const offs = it.offs;
      let oi = -1;
      if (it.force) {
        // polish round 3: a forced chip (the selected worker's bubble) still steps aside for anything placed before it
        // (room labels) when one of its nudges is free; with none free it takes one that is at least clear of every head
        // and the HUD (polish round 7), and waits like any chip when there is none
        for (const n of [placed.length, solid]) {
          for (let i = 0; i < offs.length && oi < 0; i++) { const x0 = it.x + offs[i][0], y0 = it.y + offs[i][1]; if (!hit(x0, y0, x0 + it.w, y0 + it.h, 2, n)) oi = i; }
        }
        if (oi < 0 && it.must) oi = 0; // the selected worker's name always shows (round 7 judges)
      } else {
        // keep last frame's nudge while it still fits and the home spot is still taken: chips do not hop about
        const prev = el.loff;
        // a chip that would run off the panel is hidden, never clipped
        const fits = (i) => {
          if (i < 0 || i >= offs.length) return false;
          const x0 = it.x + offs[i][0], y0 = it.y + offs[i][1];
          if (!(x0 >= 2 && y0 >= 2 && x0 + it.w <= cw - 2 && y0 + it.h <= ch - 2 && !hit(x0, y0, x0 + it.w, y0 + it.h, pad))) return false;
          // polish round 5 (WS3): a bubble lifted off its head draws a hairline down to it; if another chip sits on that
          // line the bubble reads as pointing at nothing (a 'Loading tools' over the Radio Room label): not this nudge
          if (it.B && it.lead && offs[i][1] < 0) { const lx = Math.max(x0 + 6, Math.min(x0 + it.w - 6, it.lead[0])); if (it.lead[1] - (y0 + it.h) > 2 && hit(lx - 1, y0 + it.h, lx + 1, it.lead[1], 0)) return false; }
          return true;
        };
        if (it.spots) {
          // a room label (polish round 7): any of its room's own places (labelSpots), away from where people are about to
          // walk (ovSoft); it stays put while it can and goes home once that has been clear for HOME_BACK s
          // how often people walked it off each place lately (halves every SPOT_COOL s): it learns the busy ones, so it
          // settles in a quiet place instead of hopping between two busy ones
          const hot = el.hot || (el.hot = []), heat = (i) => (hot[i] ? hot[i][0] * 0.5 ** ((now - hot[i][1]) / SPOT_COOL) : 0);
          if (el.lmode === 'full' && prev >= 0 && !this.camMoving && !fits(prev)) hot[prev] = [heat(prev) + 1, now];
          const soft = (i) => { const x0 = it.x + offs[i][0], y0 = it.y + offs[i][1]; let n = 0; for (const p of this.ovSoft) if (x0 < p[2] && x0 + it.w > p[0] && y0 < p[3] && y0 + it.h > p[1]) n++; return n + heat(i); };
          if (!fits(0) || soft(0) > 0.5) el.homeT = now;
          oi = pickSpot(offs.length, fits, soft, el.lmode === 'full' ? prev : -1, now - (el.homeT ?? -1e9));
          if (oi >= 0 && el.lmode === 'full' && oi !== prev && !REDUCED_MOTION) el.enterT = now - ENTER_S * 0.4; // a hop: a short pop, never an empty frame
        } else if (el.loffs === offs && prev > 0 && fits(prev) && !fits(0)) oi = prev;
        else for (let i = 0; i < offs.length; i++) if (fits(i)) { oi = i; break; }
      }
      // hysteresis: a chip that has to give way goes at once (no overlap, ever), but one that was not shown in full
      // comes back only after its place has stayed free for SHOW_DELAY (half that for name tags and room labels). The place is not
      // held meanwhile: a held place would show as a hole with nothing in it
      let pending = false;
      if (oi >= 0 && !it.force && !it.instant && el.lmode !== 'full') {
        if (el.fitT == null) el.fitT = now;
        if (now - el.fitT < (it.quick ? SHOW_DELAY / 2 : SHOW_DELAY)) pending = true;
      } else if (oi < 0) el.fitT = null;
      let mode = oi >= 0 && !pending ? 'full' : 'none';
      let dOff = 0;
      if (mode === 'none' && it.dot) {
        const d = it.dot;
        for (const o of [0, -6, -12]) if (!hit(d[0], d[1] + o, d[0] + d[2], d[1] + o + d[3], 1)) { mode = 'dot'; dOff = o; break; }
      }
      const dx = oi >= 0 ? offs[oi][0] : 0, dy = oi >= 0 ? offs[oi][1] : 0;
      if (mode === 'full') { placed.push([it.x + dx, it.y + dy, it.x + dx + it.w, it.y + dy + it.h]); const r = el.lrect || (el.lrect = [0, 0, 0, 0]); r[0] = it.x + dx; r[1] = it.y + dy; r[2] = r[0] + it.w; r[3] = r[1] + it.h; if (el.snapped) { el.snapped = false; el.style.transition = ''; } }
      else if (mode === 'none' && el.lmode === 'full' && el.lrect) gone.push(el);
      if (mode === 'dot') placed.push([it.dot[0], it.dot[1] + dOff, it.dot[0] + it.dot[2], it.dot[1] + dOff + it.dot[3]]);
      const was = el.lmode;
      el.lmode = mode;
      el.lshown = mode !== 'none';
      el.loff = oi; el.loffs = offs;
      // write: bubbles pick their form now that the layout decided it
      if (it.B) this.paintBubble(it.B, it.b, it.color, it.emph, mode === 'dot');
      if (mode === 'full') {
        // entrance: 160 ms from 0.9 scale and transparent, about the chip's centre; a fresh speech bubble also rises
        // a few px into place. Leaving is the opacity fade (overlay.css transition; setOp keeps it visible meanwhile)
        if (was !== 'full' && !REDUCED_MOTION) el.enterT = now;
        let k = 1, rise = 0;
        if (el.enterT != null) { const e = (now - el.enterT) / ENTER_S; if (e < 1) k = 1 - (1 - e) * (1 - e); else el.enterT = null; }
        if (el.riseT != null) { const e = (now - el.riseT) / ENTER_S; if (e < 1) rise = (1 - e) * (1 - e) * BUBBLE_RISE; else el.riseT = null; }
        if (k < 1 || rise) {
          const sc = 0.9 + 0.1 * k;
          setTf(el, +(it.x + dx + (it.w * (1 - sc)) / 2).toFixed(1), +(it.y + dy + (it.h * (1 - sc)) / 2 + rise).toFixed(1), it.s * sc);
          setOp(el, it.alpha * k);
        } else {
          setTf(el, it.x + dx, it.y + dy, it.s);
          setOp(el, it.alpha);
        }
        // a bubble slid sideways keeps its nub over the head
        if (it.lead && (it.B || it.nub)) {
          const nx = Math.max(-(it.w / 2 - 12), Math.min(it.w / 2 - 12, it.lead[0] - (it.x + dx + it.w / 2))) / it.s;
          const v = Math.abs(nx) < 0.5 ? '' : nx.toFixed(1) + 'px';
          if (el.lnx !== v) { el.lnx = v; el.style.setProperty('--nx', v || '0px'); }
        }
        if (dy && it.lead) {
          // a hairline from the chip edge nearest the anchor to the anchor itself
          const top = dy < 0 ? it.y + dy + it.h : it.foot ?? it.lead[1]; // a pill under the feet hangs from them, not across the body
          const bot = dy < 0 ? it.lead[1] : it.y + dy;
          if (bot - top > 1) {
            const L = this.leads[nl] || (this.leads[nl] = this.mkLead());
            nl++;
            setLead(L, it.lead[0], top, bot - top, it.alpha);
          }
        }
      } else if (mode === 'dot') {
        setTf(el, it.dot[0], it.dot[1] + dOff, 1);
        setOp(el, it.alpha);
      } else {
        // polish round 7: a chip on its way out keeps to its place over the head while it fades; frozen where it last
        // stood, it hung in the air a body's width away after a camera jump at a low frame rate
        if (was === 'full' || (el.lop === '0' && el.style.visibility !== 'hidden')) { setTf(el, it.x, it.y, it.s); const r = el.lrect; if (r) { r[0] = it.x; r[1] = it.y; r[2] = it.x + it.w; r[3] = it.y + it.h; } }
        setOp(el, 0);
      }
    }
    own = null;
    for (let i = nl; i < this.leads.length; i++) if (this.leads[i].style.opacity !== '0') this.leads[i].style.opacity = '0';
    // a chip that gave way to one now on its place goes at once: a fading ghost under a new label reads as a smudge
    for (const el of gone) FADING.add(el);
    for (const el of FADING) {
      const r = el.lrect;
      if (el.lop !== '0' || el.style.visibility === 'hidden' || !el.isConnected) { FADING.delete(el); continue; }
      // while the camera moves nothing fades in place: the floor slides away under it (polish round 7)
      if (!this.camMoving && (!r || !hit(r[0], r[1], r[2], r[3], 0))) continue;
      el.snapped = true; el.style.transition = 'none'; el.style.visibility = 'hidden';
      FADING.delete(el);
    }
  }
  // Screen rects (overlay px) of the HUD over the floor, re-read at most every 0.4 s (reading layout is not free).
  hudRects() {
    const now = OV_NOW;
    if (this.hudT != null && now - this.hudT < 0.4 && this.hudCache) return this.hudCache;
    this.hudT = now;
    const out = this.hudCache || (this.hudCache = []);
    out.length = 0;
    const root = this.overlay && this.overlay.parentElement;
    if (!root) return out;
    const o = this.overlay.getBoundingClientRect();
    for (const el of document.querySelectorAll('[data-hud]')) {
      if (el.classList.contains('hidden') || el.inert) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (getComputedStyle(el).visibility === 'hidden') continue;
      out.push([r.left - o.left - 4, r.top - o.top - 4, r.right - o.left + 4, r.bottom - o.top + 4]);
    }
    return out;
  }
  mkLead() {
    const el = document.createElement('div');
    el.className = 'ov-lead';
    el.style.opacity = '0';
    this.overlay.appendChild(el);
    return el;
  }

  // Chips over the closed buildings: status, what the shift is, and the crew count from that building's sim.
  renderShellLabels(scale) {
    LOTS.forEach((l, i) => {
      const E = this.shellEls[i], info = this.info[i];
      // a busy building's sign is taller (faces, a word): it points at the front half of the roof, clear of the billboard
      const p = this.lift[i] < 0.5 && this.projWorld(l.x, this.shells[i].height + 0.25, l.z + (E.moreHtml ? H * S * 0.3 : 0));
      // nothing under the building chips and live tabs at the top of the panel: they say the same thing
      if (!p || p[1] < (this.cw <= NARROW_PANEL ? TOP_STRIP_NARROW : TOP_STRIP)) { if (E.on) { E.on = false; E.el.style.display = 'none'; } return; }
      if (!E.on) { E.on = true; E.el.style.display = ''; }
      const crew = this.shells[i].crew;
      const picked = this.picked === i && info.status === 'free'; // the free building the next order goes to (app.js S.target)
      const key = info.status + '|' + info.title + '|' + crew + '|' + picked;
      if (key !== E.key) {
        E.key = key;
        E.el.dataset.st = info.status;
        E.el.classList.toggle('picked', picked);
        E.el.style.setProperty('--c', STATUS_COLORS[info.status]);
        // the building's name stands on its own billboard: the sign says what is going on in there, never the name again
        const free = info.status === 'free', head = picked ? 'Ready for an order' : free ? 'Free' : info.title || STATUS_TEXT[info.status];
        E.head.textContent = clipText(head, 64);
        E.sub.textContent = free && !picked ? 'Click to start a shift here' : '';
        E.el.setAttribute('aria-label', `${factoryName(i)}: ${head}`);
        if (crew && E.crew > 0 && crew !== E.crew) pulseBadge(E.badge);
        E.crew = crew;
        E.badge.textContent = String(crew);
        E.badge.title = `${crew} on the floor`;
        E.badge.classList.toggle('hidden', !crew);
        E.el.classList.toggle('busy', info.status !== 'free' || !!crew);
        E.el.mk = (E.el.mk | 0) + 1;
      }
      const open = i === this.hoverBuilding;
      if (open !== E.open) { E.open = open; E.el.classList.toggle('open', open); E.el.mk = (E.el.mk | 0) + 1; }
      const [w, h] = this.elSize(E.el);
      this.ovItem(E.el, Math.round(p[0] - (w * scale) / 2), Math.round(p[1] - (h + 9) * scale), w, h, scale, open ? 6e6 : 2e6, OFF_SHELL, { lead: [p[0], p[1]] });
    });
  }
  // The ship's label. It rides over the wheelhouse; while the ship is out of the picture it waits over its berth.
  renderHarborLabel(scale) {
    const E = this.harborEl, h = this.blockView && !this.cam.flight && this.city.harbor, k = SHIP.scale;
    let p = null;
    if (h) for (const [x, z] of [[h.plan.ship.x - 1.2 * k * Math.cos(h.plan.ship.a), h.plan.ship.z], [BERTH.x - 1.2 * k, BERTH.z]]) if (!(p && p[0] > 50 && p[0] < this.cw - 50)) p = this.projWorld(x, (h.locks.visible ? 2 : 1.5) * k, z);
    if (!p || p[1] < TOP_STRIP_NARROW) { if (E.on) { E.on = false; E.el.style.display = 'none'; } return; }
    if (!E.on) { E.on = true; E.el.style.display = ''; }
    const now = readHarbor(), key = harborWords(now);
    if (key !== E.key) {
      E.key = E.text.textContent = key;
      E.el.title = 'Open the harbor'; E.el.setAttribute('aria-label', `Harbor: ${key}`);
      E.el.dataset.st = { trouble: 'failed', checking: 'running', cargo: 'waiting' }[now.state] || 'free'; // the building labels' dots
      E.el.mk = (E.el.mk | 0) + 1;
    }
    if (!!this.hoverShip !== E.open) { E.open = !!this.hoverShip; E.el.classList.toggle('open', E.open); E.el.mk = (E.el.mk | 0) + 1; }
    const [w, H2] = this.elSize(E.el);
    this.ovItem(E.el, Math.round(p[0] - (w * scale) / 2), Math.round(p[1] - (H2 + 9) * scale), w, H2, scale, 1e6, OFF_HARBOR, { lead: [p[0], p[1]] });
  }
  // Does a closed building's sign stand in this part of the screen?
  signIn(x0, y0, x1, y1) {
    return LOTS.some((l, i) => {
      const b = this.shells[i].g.board, p = this.lift[i] <= 0.5 && b && this.projWorld(l.x + b.x - b.w / 2, b.y + b.h / 2, l.z + b.z);
      const q = p && this.projWorld(l.x + b.x + b.w / 2, b.y - b.h / 2, l.z + b.z);
      return !!q && x0 < q[0] && x1 > p[0] && y0 < q[1] && y1 > p[1];
    });
  }
  // The harborer's tag, under the ship; not while a building or its sign stands in front of him.
  renderHarborerTag(scale) {
    const el = this.harborerTag, P = this.harborer, S = P && this.blockView && !this.cam.flight && this.city.harbor.plan;
    const c = S && this.headCentre(P), on = !!c && c[0] > 0 && c[0] < this.cw && c[1] > TOP_STRIP_NARROW && this.buildingAt(c[0], c[1]) < 0;
    const e = on && P.root.matrixWorld.elements, p = e && this.projWorld(e[12], 0, S.moored ? -15.75 : e[14] + 1), [w, h] = p ? this.elSize(el) : [0, 0];
    const x = p && Math.round(p[0] - (w * scale) / 2), y = p && Math.round(p[1]), show = !!p && !this.signIn(x, c[1] - 8, x + w * scale, y + h * scale);
    if (show === !!el.style.display) el.style.display = show ? '' : 'none';
    if (show) this.ovItem(el, x, y, w, h, scale, 9e5, OFF_ABOARD);
  }
  // The bottom row of a sign (faces and one word on the shift): app.js writes it, this file only measures and places it.
  setSign(i, html) {
    const E = this.shellEls && this.shellEls[i];
    if (!E || E.moreHtml === html) return null;
    E.moreHtml = html; E.more.innerHTML = html; E.more.classList.toggle('faces', html.includes('<canvas'));
    E.more.classList.toggle('hidden', !html); E.el.classList.toggle('big', !!html);
    E.el.mk = (E.el.mk | 0) + 1;
    return E.more;
  }
  // Take the open floor's labels, tags and bubbles off the screen while it is not drawn.
  hideFloorOverlay() {
    for (const L of Object.values(this.labelEls)) L.el.style.display = 'none';
    this.foremanTag.style.display = 'none';
    this.paintBubble(this.foremanBubble, null);
    this.deskTag.style.display = 'none';
    this.paintBubble(this.deskBubble, null);
    for (const v of this.vis.values()) { v.tag.style.display = 'none'; this.paintBubble(v.bubble, null); v.bShown = false; }
    for (const el of this.mergeEls.values()) el.remove();
    this.mergeEls.clear();
    if (this.crowdEls) { for (const el of this.crowdEls.values()) el.remove(); this.crowdEls.clear(); }
    // the folded name-tag chips ("Juno, Kit +1") too: one was left floating over the park in the block view
    if (this.foldEls) { for (const el of this.foldEls.keys()) el.remove(); this.foldEls.clear(); }
    this.dropFloaterEls();
  }
  // Rooms with CROWD_MIN or more workers standing in them: room -> { ws: [workers], feet: [x, y, ...] } (feet filled
  // by renderOverlay with the screen points of those whose chips fold into the room chip).
  crowdRooms() {
    const m = this.crowdMap || (this.crowdMap = new Map()), pool = this.crowdPool || (this.crowdPool = []);
    for (const c of m.values()) { c.ws.length = 0; c.feet.length = 0; pool.push(c); }
    m.clear();
    for (const w of this.workers.values()) {
      const r = roomOf(w.x, w.y);
      if (!CROWD_VERB[r]) continue;
      const v = this.vis.get(w.id);
      if (!v || !v.parts.root.visible || !crowdCountable(w, r, v.occ || 0, OCC_HIDE)) continue;
      let c = m.get(r);
      // polish round 4 (WS2): a pooled entry is emptied when it is taken. Entries dropped below CROWD_MIN went back to
      // the pool still holding their workers, so the next frame's crowd counted them again ("4 running" over 2)
      if (!c) { m.set(r, (c = pool.pop() || { ws: [], feet: [] })); c.ws.length = 0; c.feet.length = 0; }
      c.ws.push(w);
    }
    for (const [r, c] of m) if (c.ws.length < CROWD_MIN) { pool.push(c); m.delete(r); }
    return m;
  }
  // One chip a crowded room, under the crowd: up to three tiny portraits, the room's name and "6 reading".
  crowdChips(crowds, sc) {
    const els = this.crowdEls || (this.crowdEls = new Map());
    for (const [r, c] of crowds) {
      if (!c.feet.length) continue;
      let el = els.get(r);
      if (!el) { el = document.createElement('div'); el.className = 'f3-tag crowd'; el.style.opacity = '0'; el.style.visibility = 'hidden'; el.lop = '0'; this.overlay.appendChild(el); els.set(r, el); el.ckey = ''; }
      el.goneT = null;
      const ws = c.ws, ids = ws.map((w) => w.id).sort().join(',');
      if (el.ckey !== ids) {
        el.ckey = ids;
        const lead = ws.slice().sort((a, b) => (a.id < b.id ? -1 : 1)).slice(0, 3);
        el.innerHTML = `<span class="cr-av">${lead.map(() => '<canvas width="32" height="32"></canvas>').join('')}</span><b>${escapeHtml(STATIONS[r] ? STATIONS[r].label : r)}</b><span class="cr-n">· ${ws.length} ${CROWD_VERB[r]}</span>`;
        el.title = ws.map((w) => w.name).sort().join(', ');
        el.mk = (el.mk | 0) + 1;
        const cv = el.querySelectorAll('canvas');
        lead.forEach((w, i) => { try { paintPortrait(cv[i], { morph: w.morph, hat: w.hat || 'hardhat', status: 'working', size: 16, bare: false }); } catch (e) { /* the dot stays */ } });
      }
      let x = 0, y = -Infinity;
      for (let i = 0; i < c.feet.length; i += 2) { x += c.feet[i]; y = Math.max(y, c.feet[i + 1]); }
      x /= c.feet.length / 2;
      const [w, h] = this.elSize(el);
      this.ovItem(el, Math.round(x - (w * sc) / 2), Math.round(y + 8), w, h, sc, 3.2e6 + ws.length, OFF_DOWN, { lead: [x, y + 8], quick: true });
    }
    for (const [r, el] of els) {
      if (crowds.has(r) && crowds.get(r).feet.length) continue;
      if (el.goneT == null) el.goneT = OV_NOW;
      if (OV_NOW - el.goneT > 0.6) { el.remove(); els.delete(r); } else { setOp(el, 0); el.lmode = 'none'; el.lshown = false; }
    }
  }
  // Floating "+1" style labels on screen are tracked here, so pruning them needs no DOM query each frame.
  dropFloaterEls() {
    if (this.shipEl) { this.shipEl.remove(); this.shipEl = null; }
    if (!this.floatEls) return;
    for (const el of this.floatEls) el.remove();
    this.floatEls.clear();
    this.floaterEls = new WeakMap(); // a floater still alive gets a fresh element when it is drawn again
  }

  renderOverlay() {
    if (!this.meas) {
      this.meas = document.createElement('div');
      this.meas.setAttribute('aria-hidden', 'true');
      this.meas.style.cssText = 'visibility:hidden;transform:none;left:-2000px;top:0;';
      this.overlay.appendChild(this.meas);
      this.meas.dataset.meas = '1';
      this.sizeCache = new Map();
      this.ovItems = []; this.ovPlaced = [];
      this.sizeEpoch = 0;
      // the UI font arrives after the first frames: measure everything again once it has
      if (document.fonts && !this.fontHook) { this.fontHook = true; document.fonts.addEventListener('loadingdone', () => { if (this.sizeCache) this.sizeCache.clear(); this.sizeEpoch++; }); }
    }
    this.ovN = 0;
    this.ovFrame = (this.ovFrame | 0) + 1;
    OV_NOW = performance.now() / 1000;
    const dist = this.cam.r;
    const up = Math.max(1, Math.min(1.5, this.ch / 760));
    const chip = Math.max(0.85, Math.min(1.15, 30 / dist)) * up;
    this.renderShellLabels(chip); this.renderHarborLabel(chip); this.renderHarborerTag(chip);
    // the floor's own labels wait until its lid is most of the way off (and go first when it closes)
    // polish round 3: and all of them (crew chips too) go the moment the camera heads out to the block
    if (!this.floor.visible || this.lift[this.shown] < 0.6 || this.blockView) {
      this.overlayOn = false;
      if (!this.overlayOff) { this.overlayOff = true; this.hideFloorOverlay(); }
      this.layoutOverlay();
      return;
    }
    this.overlayOff = false; this.overlayOn = true;
    const t = this.time;
    const tagScale = Math.max(0.86, Math.min(1.1, 11 / dist)) * up;
    const bs = tagScale; // bubbles (11 px) read a size under the room labels (12 px) at every zoom
    // station labels: a pill centred on top of the back wall; the sub-line shows when the room is busy or hovered.
    // Polish round 2: they outrank worker bubbles (5e6 + age), so a bubble moves or waits and a room never loses its name
    this.lobbyIt = null;
    const heads = this.roomHeads || (this.roomHeads = {});
    for (const k in heads) heads[k] = 0;
    for (const w of this.workers.values()) if (headCountable(w)) { const k = roomOf(w.x, w.y); if (k) heads[k] = (heads[k] || 0) + 1; }
    for (const [key, L] of this.labelList || (this.labelList = Object.entries(this.labelEls))) {
      const r = ROOMS[key];
      const p = this.proj(X(labelX(key, r)), WALL_H + 0.16, Z(r.y + 4));
      if (!p) { L.el.style.display = 'none'; continue; }
      if (L.el.style.display) L.el.style.display = '';
      const n = key === 'office' ? 0 : heads[key] || 0;
      if (n !== L.last) {
        if (n && L.last > 0) pulseBadge(L.badge); // the count changed while the room was busy: one soft pulse
        L.last = n; L.badge.textContent = String(n); L.badge.title = `${n} here`; L.badge.classList.toggle('hidden', !n); L.el.classList.toggle('busy', !!n); L.el.mk = (L.el.mk | 0) + 1;
      }
      const open = this.hoverRoom === key;
      if (open !== L.open) { L.open = open; L.el.classList.toggle('open', open); L.el.mk = (L.el.mk | 0) + 1; }
      const [w, h] = this.elSize(L.el);
      // polish round 3: room labels outrank every chip on the floor (the Foreman's plate, the selected worker's chip and
      // bubble included), so a room never loses its name; pills move up and away or wait
      // the tighter fit crops the outer rooms' far walls: a label whose anchor is on the panel slides in from the edge
      // (its chip grows with the count badge) instead of being dropped for running off it
      const lx = p[0] >= 0 && p[0] <= this.cw ? Math.max(6, Math.min(this.cw - w * tagScale - 6, p[0] - (w * tagScale) / 2)) : p[0] - (w * tagScale) / 2;
      const lit = this.ovItem(L.el, Math.round(lx), Math.round(p[1] - h * tagScale), w, h, tagScale, (open ? 1.06e7 : 1e7) + n, OFF_LABEL, { instant: true, spots: true });
      lit.offs = this.labelSpots(key, r, L, lit);
      if (key === 'lobby') { this.lobbyIt = lit; this.lobbyP = p; }
    }
    // the Foreman: his bubble always shows; his name plate fades while someone stands at the inbox in front of the
    // desk or just past it, so it never covers their head or reads as their name (round 7 judges: "Foreman" over Rook)
    const fk = 1.55;
    const fp = this.proj(X(FOREMAN_POS.x), 0.3, Z(FOREMAN_POS.y + 76));
    let crowd = false;
    for (const w of this.workers.values()) if (!w.gone && w.state !== 'hidden' && (Math.hypot(w.x - INBOX.x, w.y - INBOX.y) < 60 || (Math.abs(w.x - FOREMAN_POS.x) < 110 && w.y > FOREMAN_POS.y + 50 && w.y < FOREMAN_POS.y + 210))) { crowd = true; break; }
    const fSel = this.selected === 'foreman' || this.hover === 'foreman';
    if (this.foremanTag.classList.contains('sel') !== fSel) this.foremanTag.classList.toggle('sel', fSel);
    if (fp && !(crowd && !fSel)) {
      if (this.foremanTag.style.display) this.foremanTag.style.display = '';
      const [w, h] = this.elSize(this.foremanTag);
      this.ovItem(this.foremanTag, Math.round(fp[0] - (w * tagScale) / 2), Math.round(fp[1]), w, h, tagScale, fSel ? 9e6 : 7e6, OFF_DOWN, { lead: [fp[0], fp[1]] });
    } else setOp(this.foremanTag, 0);
    const fh = this.proj(X(FOREMAN_POS.x), FOREMAN_Y + 0.75 * fk, Z(FOREMAN_POS.y + FOREMAN_DY));
    if (fh && this.foreman.bubble) this.bubbleItem(this.foremanBubble, this.foreman.bubble, fh, '#e2bd6a', true, 8e6, bs, false);
    else this.paintBubble(this.foremanBubble, null);
    // The Secretary at the front desk: her name tag rides on her drawn head like the crew's pills (merge with polish
    // round 4: in front of the counter it sat on the Planning Room label in the closer floor fits and was hidden), her
    // bubble over the tag (it counts toward BUBBLE_MAX like the Foreman's). Without a drawn head it falls back to the
    // old spot in front of the counter.
    const dk = this.charScale || 1, desk = this.frontDesk, { name: dName, morph: dMorph } = this.deskAs, dCol = (MORPHS[dMorph] || MORPHS.sky).ui;
    const dTopP = this.deskParts && this.deskParts.root.visible ? this.headTop(this.deskParts) : null;
    const dp = dTopP && dTopP[1] >= 0 ? dTopP : this.proj(X(FRONT_DESK.x), 0, Z(FRONT_DESK.y + 52));
    let dh = this.proj(X(FRONT_DESK.x), 0.78 * dk, Z(FRONT_DESK.y));
    if (dp) {
      if (this.deskTag.style.display) this.deskTag.style.display = '';
      const [w, h] = this.elSize(this.deskTag);
      if (dp === dTopP) {
        const tx = Math.round(dp[0] - (w * tagScale) / 2), ty = Math.round(dp[1] - h * tagScale + TAG_SINK);
        // polish round 5 (WS3): near the fit her tag and the Lobby label sit within a pill's height of each other; they
        // become one pill, "Lobby · Secretary", on the label's place (deskMerge); zoomed in they split again
        const LI = this.lobbyIt, LL = this.labelEls.lobby;
        const closeIn = !!this.fitR && this.cam.t.r < this.fitR * DESK_SPLIT_R;
        const merge = !!(LI && LL && LL.with) && deskMerge([LI.x, LI.y, LI.x + LI.w, LI.y + LI.h], [tx, ty, tx + w * tagScale, ty + h * tagScale], closeIn, !!this.deskMerged);
        if (merge !== !!this.deskMerged || (merge && LL.with.dataset.name !== dName)) {
          this.deskMerged = merge;
          if (merge) { LL.with.dataset.name = dName; LL.with.querySelector('b').textContent = dName; LL.with.style.setProperty('--c', dCol); }
          LL.el.classList.toggle('with', merge); LL.el.mk = (LL.el.mk | 0) + 1;
        }
        if (merge) {
          const [lw, lh] = this.elSize(LL.el), lp = this.lobbyP;
          LI.w = lw * LI.s; LI.h = lh * LI.s;
          LI.x = Math.round(lp[0] >= 0 && lp[0] <= this.cw ? Math.max(6, Math.min(this.cw - LI.w - 6, lp[0] - LI.w / 2)) : lp[0] - LI.w / 2);
          LI.pri = TAG_PRI + 60; // she is always there: the shared pill goes down before the crew's pills
          LI.offs = this.labelSpots('lobby', ROOMS.lobby, LL, LI);
          setOp(this.deskTag, 0); this.deskTag.lmode = 'none'; this.deskTag.lshown = false;
        } else this.ovItem(this.deskTag, tx, ty, w, h, tagScale, TAG_PRI + 50, OFF_TAG, { quick: true, own: 'secretary' }); // over a standing pill: she is always there
        dh = [dp[0], dp[1] - h * tagScale + TAG_SINK];
      } else this.ovItem(this.deskTag, Math.round(dp[0] - (w * tagScale) / 2), Math.round(dp[1]), w, h, tagScale, 3.5e6, OFF_DOWN, { lead: [dp[0], dp[1]] });
    } else setOp(this.deskTag, 0);
    if (this.deskMerged && !(dp && dp === dTopP)) { this.deskMerged = false; const LL = this.labelEls.lobby; if (LL) { LL.el.classList.remove('with'); LL.el.mk = (LL.el.mk | 0) + 1; } }
    const dBub = dh && desk.bubble;
    if (dBub) { if (!desk.bubble.since) desk.bubble.since = t; this.bubbleItem(this.deskBubble, desk.bubble, dh, dCol, false, 7.5e6, bs, false); }
    else this.paintBubble(this.deskBubble, null);
    // workers: a name tag each (a walker's tag gives way to the room labels it passes, so labels do not blink); one
    // bubble each (their latest line). Three or more in one room saying the same
    // thing share one bubble with their initials and a count.
    const k = this.charScale;
    const cands = [];
    // a crowd (polish round 1): CROWD_MIN or more standing in one room share one room chip ("Archive · 6 reading"
    // with up to three tiny portraits) instead of a name chip each; the selected or hovered worker keeps their own
    const crowds = this.crowdRooms();
    const tagQ = this.tagQ || (this.tagQ = []);
    tagQ.length = 0;
    (this.ovBodies || (this.ovBodies = [])).length = 0;
    const soft = this.ovSoft || (this.ovSoft = []);
    soft.length = 0;
    // the Secretary's and the Foreman's heads are taken places like the crew's (polish round 7: the Foreman's too)
    this.takeHead(this.deskParts, 'secretary');
    this.takeHead(this.foremanParts, 'foreman');
    for (const w of this.workers.values()) {
      const v = this.vis.get(w.id);
      if (!v) continue;
      // polish round 2: the anchors follow the drawn size (axoanim's FLOOR_SCALE rides on the root's scale), and a
      // worker whose model is not drawn or whose whole body a wall hides gets no tag (no name over an empty desk,
      // none showing through a wall)
      const rs = Math.max(0.6, v.parts.root.scale.y || 1);
      // polish round 3: honest pills. The share of the head the walls hide (occludedFrac, re-tested every third frame,
      // each worker on its own phase); over OCC_HIDE the worker gets no chip and no bubble
      const live = !w.gone && w.state !== 'hidden' && v.parts.root.visible;
      if (live && (v.occT == null || (this.ovFrame + v.occPh) % 3 === 0 || this.cam.flight)) { v.occ = this.occludedFrac(w, rs); v.occT = 1; }
      if (v.occPh == null) v.occPh = hashStr(w.id) % 3;
      // polish round 4 (WS2): nor does a worker fading out at the time clock (a pill over a ghost)
      const show = live && !tagGone(w) && !(v.occ > OCC_HIDE);
      const feet = show && this.proj(X(w.x), 0, Z(w.y));
      // its head is a taken place as long as it is drawn, also while it fades out at the time clock without a pill
      const box = live && !(v.occ > OCC_HIDE) && !(w.cur && w.cur.kind === 'exit' && w.alpha < 0.3) ? this.takeHead(v.parts, w.id) : null;
      // polish round 4 (WS2): the name pill rides on the drawn head (the animated model's head-top, this frame), not
      // on the sim point under the feet, so it never drifts off its body
      const top = show && this.headTop(v.parts);
      // a worker whose head is above the panel's top edge (a close zoom) gets no chip: it would float under a body cut off
      if (!feet || !top || top[1] < 0) { v.tag.style.display = 'none'; this.paintBubble(v.bubble, null); v.bShown = false; continue; }
      // the camera looks down on the hat, so its drawn top stands above the projected crown: the pill sits on that, not on
      // the hat (round 7 judges: names covered hats and foreheads in a close-up)
      if (box) top[1] -= HAT_RISE * (box[3] - box[1]) / (HEAD_BOX[1] + HEAD_BOX[2]);
      let head = top;
      if (box && w.walk) this.softWalk(w, box, feet);
      const sel = w.id === this.selected || w.id === this.hover;
      if (v.tag.style.display) v.tag.style.display = '';
      if (v.tag.classList.contains('sel') !== sel) v.tag.classList.toggle('sel', sel);
      const alpha = w.cur && w.cur.kind === 'exit' ? w.alpha : 1;
      const room = roomOf(w.x, w.y), crowd = !sel && !w.path.length && crowds.has(room) && crowds.get(room).ws.includes(w);
      const b0 = w.bubble;
      if (crowd) {
        setOp(v.tag, 0); v.tag.lmode = 'none'; v.tag.lshown = false;
        crowds.get(room).feet.push(feet[0], feet[1]);
        if (b0) { if (!b0.since) b0.since = t; cands.push({ w, v, b: b0, sel, head, alpha, room }); } else { this.paintBubble(v.bubble, null); v.bShown = false; }
        continue;
      }
      const [tw, th] = this.elSize(v.tag);
      const ty = Math.round(top[1] - th * tagScale + TAG_SINK);
      tagQ.push({ w, v, sel, alpha, feet, top, x: Math.round(top[0] - (tw * tagScale) / 2), y: ty, tw, th });
      head = [top[0], ty - 1]; // the speech bubble sits over the name pill
      const b = w.bubble;
      if (!b) { this.paintBubble(v.bubble, null); v.bShown = false; continue; }
      if (!b.since) b.since = t;
      cands.push({ w, v, b, sel, head, alpha, room });
    }
    this.placeTags(tagQ, tagScale);
    this.crowdChips(crowds, tagScale);
    // Speech bubbles (visual round 8): small and few. Words said by several workers show once: a crowd in one room
    // (within 260 px of the speaker) shares one bubble with a count ("Reading brief.md ×6"), and the same words
    // elsewhere only put a pip in those workers' name tags. At most BUBBLE_MAX bubbles at once, the Foreman's
    // included: the selected worker first, then errors, then the newest lines; the rest are pips.
    const units = [];
    const groups = new Map();
    for (const c of cands) {
      if (c.b.kind !== 'say' || !c.b.text) { units.push({ c, sel: c.sel, err: c.b.kind === 'err', since: c.b.since + (c.v.bShown ? BUBBLE_KEEP : 0) }); continue; }
      let g = groups.get(c.b.text);
      if (!g) groups.set(c.b.text, (g = []));
      g.push(c);
    }
    for (const [text, g] of groups) {
      // the speaker: the selected worker, else whoever's bubble (or room's shared bubble) is already up, else the newest
      const up = (c) => c.b.since + (c.v.bShown ? BUBBLE_KEEP : 0) + ((this.mergeEls.get(c.room + '|' + text) || {}).lshown ? BUBBLE_KEEP : 0);
      g.sort((a, b) => (b.sel - a.sel) || (up(b) - up(a)));
      const lead = g[0];
      const crowd = g.length < 2 || lead.room === 'aisle' ? [lead] : g.filter((c) => c.room === lead.room && Math.abs(c.head[0] - lead.head[0]) < 260);
      for (const c of g) if (!crowd.includes(c)) { c.muted = true; this.paintBubble(c.v.bubble, null); c.v.bShown = false; }
      if (crowd.length < 2) { units.push({ c: lead, sel: lead.sel, err: false, since: lead.b.since + (lead.v.bShown ? BUBBLE_KEEP : 0) }); continue; }
      let since = 0;
      for (const c of crowd) { c.merged = true; since = Math.max(since, c.b.since); this.paintBubble(c.v.bubble, null); c.v.bShown = false; }
      const gk = lead.room + '|' + text, prev = this.mergeEls.get(gk);
      units.push({ text, crowd, sel: crowd.some((c) => c.sel), err: false, since: since + (prev && prev.lshown ? BUBBLE_KEEP : 0), gk });
    }
    units.sort((x, y) => (y.sel - x.sel) || (y.err - x.err) || (y.since - x.since));
    let room = BUBBLE_MAX - (fh && this.foreman.bubble ? 1 : 0) - (dBub ? 1 : 0);
    const seen = new Set(), crowdUsed = this.crowdUsed || (this.crowdUsed = new Set());
    crowdUsed.clear();
    for (const u of units) {
      // a crowded room speaks through one bubble at a time (the selected worker's always shows)
      const ur = u.crowd ? u.crowd[0].room : u.c.room;
      const quiet = !u.sel && crowds.has(ur) && crowdUsed.has(ur);
      if (crowds.has(ur)) crowdUsed.add(ur);
      const show = room > 0 && !quiet;
      if (show) room--;
      if (!u.crowd) {
        const c = u.c;
        if (!show) { c.muted = true; this.paintBubble(c.v.bubble, null); c.v.bShown = false; continue; }
        const pri = c.sel ? 9.6e6 : 5e6 + c.b.since + (c.b.kind === 'err' ? 4 : 0);
        this.bubbleItem(c.v.bubble, c.b, c.head, c.w.color, c.sel, pri, bs, false, c.alpha, c.sel);
        c.v.bShown = true;
        continue;
      }
      if (!show) continue;
      const g = u.crowd;
      let x = 0, y = Infinity;
      for (const c of g) { x += c.head[0]; y = Math.min(y, c.head[1]); }
      x /= g.length;
      let el = this.mergeEls.get(u.gk);
      // born invisible: a new chip sits at the overlay's corner until the layout places it
      if (!el) { el = document.createElement('div'); el.style.opacity = '0'; el.style.visibility = 'hidden'; el.lop = '0'; this.overlay.appendChild(el); this.mergeEls.set(u.gk, el); el.mkey = ''; }
      el.goneT = null;
      seen.add(u.gk);
      const mkey = g.map((c) => c.w.id).sort().join(',');
      if (el.mkey !== mkey) {
        el.mkey = mkey;
        el.className = 'f3-bubble say merged';
        el.style.setProperty('--c', g[0].w.color);
        el.innerHTML = `${ICON(bubbleIcon(g[0].b))}<span class="tx">${escapeHtml(clipText(u.text, 30))}</span><span class="tk">×${g.length}</span>`;
        el.title = g.map((c) => c.w.name).sort().join(', ') + ': ' + u.text;
        el.mk = (el.mk | 0) + 1;
      }
      const [w, h] = this.elSize(el);
      this.ovItem(el, Math.round(x - (w * bs) / 2), Math.round(y - BUBBLE_GAP - h * bs), w, h, bs, (u.sel ? 9.6e6 : 5e6) + u.since, OFF_MERGED, { lead: [x, y - 4], nub: true });
    }
    // a merged bubble that is not wanted fades like any chip and is dropped a moment later
    for (const [gk, el] of this.mergeEls) {
      if (seen.has(gk)) continue;
      if (el.goneT == null) el.goneT = OV_NOW;
      if (OV_NOW - el.goneT > 0.6) { el.remove(); this.mergeEls.delete(gk); } else { setOp(el, 0); el.lmode = 'none'; el.lshown = false; }
    }
    this.renderFloaters(tagScale);
    this.renderShipLabel(tagScale);
    this.layoutOverlay();
    for (const c of cands) if (!c.merged && !c.muted) c.v.bShown = !!c.v.bubble.el.lshown && !c.v.bubble.quiet;
    // a worker whose line has no room (or is folded into a merged bubble) shows a pip inside their name tag: a ring
    // for a line, a soft pulse while thinking, peach-red for an error. Never a dot floating on its own
    for (const w of this.workers.values()) {
      const v = this.vis.get(w.id);
      if (!v) continue;
      const b = !w.gone && w.state !== 'hidden' && w.bubble;
      const pip = b && !v.bShown ? (b.kind === 'err' ? 'pip-err' : b.kind === 'think' ? 'pip-think' : 'pip-say') : '';
      if (v.pip !== pip) { if (v.pip) v.tag.classList.remove(v.pip); if (pip) v.tag.classList.add(pip); v.pip = pip; }
    }
  }

  // Sim floaters ('ticket!', 'report in', 'sub-hire!', '!', a tick) as small opaque chips (polish round 2): an icon
  // and a short word, popping in (overlay.css) and fading by FLOAT_LIFE s, placed by the layout like every chip (so
  // never over a label, tag or bubble; with no room it is skipped). The anchor is pulled inside the room it belongs
  // to, at head height, so it never sits on a wall.
  renderFloaters(sc) {
    const floatEls = this.floatEls || (this.floatEls = new Set());
    if (!this.floaters.length && !floatEls.size) return;
    const mark = (this.floatMark = (this.floatMark || 0) + 1);
    for (const f of this.floaters) {
      if (f.t >= FLOAT_LIFE) continue;
      let el = this.floaterEls.get(f);
      if (!el) {
        const [ic, word] = floatLook(f.text);
        el = document.createElement('div');
        el.className = 'f3-float' + (word ? '' : ' puff');
        el.style.setProperty('--c', f.color);
        el.innerHTML = `<span class="fl-in">${ICON(ic)}${word ? `<span>${escapeHtml(word)}</span>` : ''}</span>`;
        el.style.opacity = '0'; el.lop = '0';
        this.overlay.appendChild(el);
        this.floaterEls.set(f, el);
        floatEls.add(el);
      }
      el.mark = mark;
      let fx = f.x, fy = f.y;
      const R = ROOMS[roomOf(f.x, f.y)];
      if (R) { fx = Math.max(R.x + 40, Math.min(R.x + R.w - 40, fx)); fy = Math.max(R.y + 40, Math.min(R.y + R.h - 30, fy)); }
      const p = this.proj(X(fx), 0.7 + Math.min(f.t, 0.5) * 0.2, Z(fy));
      if (!p) { setOp(el, 0); continue; }
      const [w, h] = this.elSize(el);
      const a = f.t < FLOAT_LIFE - 0.15 ? 1 : Math.max(0, (FLOAT_LIFE - f.t) / 0.15);
      this.ovItem(el, Math.round(p[0] - (w * sc) / 2), Math.round(p[1] - h * sc), w, h, sc, 0.6e6, OFF_FLOAT, { alpha: a, instant: true });
    }
    for (const el of floatEls) if (el.mark !== mark) { el.remove(); floatEls.delete(el); }
  }

  // What is leaving through the Shipping Dock (sim.parcels): the parcels on the rollers, and the lamp over the door.
  renderShipping() {
    const list = parcelsSeen(this.sim.parcels), out = shipping(this.sim.parcels);
    this.dockParcels.forEach((m, i) => {
      const p = list[i];
      m.visible = !!p;
      if (!p) return;
      const at = parcelAt(p);
      m.position.set(X(at.x), at.h, Z(at.y)); m.scale.setScalar(Math.max(0.01, at.size));
    });
    const k = out ? 2.6 + (REDUCED_MOTION ? 0 : Math.sin(out.t * 7) * 0.7) : 0;
    if (this.dockLamp.material.emissiveIntensity !== k) this.dockLamp.material.emissiveIntensity = k;
  }
  // The label by the dock door: what has just left, in words, for as long as the lamp is lit.
  renderShipLabel(sc) {
    const out = shipping(this.sim.parcels), was = this.shipEl;
    if (was && was.words !== (out && out.words)) { was.remove(); this.shipEl = null; }
    if (!out) return;
    let el = this.shipEl;
    if (!el) {
      el = this.shipEl = document.createElement('div');
      el.className = 'f3-float'; el.words = out.words;
      el.style.setProperty('--c', STATIONS.dock.tint);
      el.innerHTML = `<span class="fl-in">${ICON('package')}<span>${escapeHtml(out.words)}</span></span>`;
      el.style.opacity = '0'; el.lop = '0';
      this.overlay.appendChild(el);
    }
    const p = this.proj(X(1850), 1.6, Z(533)); // over the truck: the room's plate and the worker's name keep their places
    if (!p) { setOp(el, 0); return; }
    const [w, h] = this.elSize(el);
    this.ovItem(el, Math.round(p[0] - (w * sc) / 2), Math.round(p[1] - h * sc), w, h, sc, 0.8e6, OFF_FLOAT, { alpha: 1, instant: true });
  }

  // How much of a worker's head the room walls and the furniture hide from the camera (polish round 3; round 4, WS2:
  // the furniture's boxes too, and the drawn head, not the sim point): five points over the head (centre, both sides
  // along the camera's right axis, crown, chin) raycast against occBoxes(); 0 to 1.
  occludedFrac(w, rs) {
    const boxes = this.occBoxes();
    if (!boxes.length) return 0;
    const ray = this.occRay || (this.occRay = new THREE.Ray()), o = this.tmpOccO || (this.tmpOccO = new THREE.Vector3()), q = this.tmpOccQ || (this.tmpOccQ = new THREE.Vector3()), hit = this.tmpOccH || (this.tmpOccH = new THREE.Vector3());
    const rt = this.tmpOccR || (this.tmpOccR = new THREE.Vector3());
    o.copy(this.camera.position); o.x -= this.ox; o.z -= this.oz;
    rt.setFromMatrixColumn(this.camera.matrixWorld, 0); rt.y = 0; rt.normalize();
    const v = this.vis.get(w.id), P = v && v.parts;
    let x, z, hc, hr, up, dn;
    if (P && P.head && P.root.visible) {
      // the head group's world matrix from the last drawn frame: its origin is the head's centre, column 1 its up axis
      const e = P.head.matrixWorld.elements, sy = Math.hypot(e[4], e[5], e[6]);
      x = e[12] - this.ox; z = e[14] - this.oz; hc = e[13]; hr = 0.15 * sy; up = 0.14 * sy; dn = 0.11 * sy;
    } else {
      const k = this.charScale;
      x = X(w.x); z = Z(w.y); hc = 0.45 * rs * k; hr = 0.12 * rs * k; up = hr; dn = hr;
    }
    let blocked = 0;
    for (let i = 0; i < 5; i++) {
      const lat = i === 1 ? -hr : i === 2 ? hr : 0, y = i === 3 ? hc + up : i === 4 ? hc - dn : hc;
      q.set(x + rt.x * lat, y, z + rt.z * lat).sub(o);
      const len = q.length();
      ray.set(o, q.multiplyScalar(1 / len));
      for (const b of boxes) { if (b.containsPoint(o)) continue; if (ray.intersectBox(b, hit) && hit.distanceTo(o) < len - 0.06) { blocked++; break; } }
    }
    return blocked / 5;
  }
  // Everything that can stand between the floor camera and a head (polish round 4, WS2): the room walls (wallBoxes)
  // and one box per furniture footprint in sim.js PROPS (3D rows: desks with their monitors, shelves, machines,
  // the Lobby's furniture as it is defined there), as tall as the drawn geometry inside that footprint. Measured
  // once, after the first frame (stations.glb is in by then), by one pass over the floor's static vertices.
  occBoxes() {
    const walls = this.wallBoxes || [];
    if (this.occAll && this.occAll.n === walls.length) return this.occAll.list;
    if (!this.propBoxes) {
      if (!this.ovFrame) return walls; // not drawn yet: the furniture's matrices may not be final
      this.propBoxes = this.measurePropBoxes();
    }
    const list = walls.concat(this.propBoxes);
    this.occAll = { n: walls.length, list };
    return list;
  }
  measurePropBoxes() {
    const rows = PROPS.filter((p) => p.view !== '2d'), top = new Float32Array(rows.length), CELL = 40, grid = new Map();
    const IN = 3; // px inset: the drawn piece sits inside its footprint
    rows.forEach((p, i) => {
      for (let gx = Math.floor((p.x0 + IN) / CELL); gx <= Math.floor((p.x1 - IN) / CELL); gx++) for (let gy = Math.floor((p.y0 + IN) / CELL); gy <= Math.floor((p.y1 - IN) / CELL); gy++) {
        const key = gx * 1000 + gy;
        let l = grid.get(key);
        if (!l) grid.set(key, (l = []));
        l.push(i);
      }
    });
    const skip = new Set();
    for (const v of this.vis.values()) skip.add(v.parts.root);
    if (this.foremanParts) skip.add(this.foremanParts.root);
    const m = new THREE.Matrix4(), e = m.elements, ox = this.ox || 0, oz = this.oz || 0;
    const walk = (o) => {
      if (skip.has(o) || o.visible === false) return;
      if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.geometry && o.geometry.attributes.position && !(o.material && o.material.transparent)) {
        o.updateWorldMatrix(true, false);
        m.copy(o.matrixWorld);
        const pa = o.geometry.attributes.position, n = pa.count;
        for (let j = 0; j < n; j++) {
          const lx = pa.getX(j), ly = pa.getY(j), lz = pa.getZ(j);
          const wy = e[1] * lx + e[5] * ly + e[9] * lz + e[13];
          if (wy < 0.15 || wy > 1.6) continue; // floors and hanging signs never hide a head
          const px = (e[0] * lx + e[4] * ly + e[8] * lz + e[12] - ox) / S + W / 2, py = (e[2] * lx + e[6] * ly + e[10] * lz + e[14] - oz) / S + H / 2;
          const l = grid.get(Math.floor(px / CELL) * 1000 + Math.floor(py / CELL));
          if (!l) continue;
          for (const i of l) { const p = rows[i]; if (px > p.x0 + IN && px < p.x1 - IN && py > p.y0 + IN && py < p.y1 - IN && wy > top[i]) top[i] = wy; }
        }
      }
      for (const c of o.children) walk(c);
    };
    walk(this.floor);
    const out = [];
    rows.forEach((p, i) => { if (top[i] >= 0.3) out.push(new THREE.Box3(new THREE.Vector3(X(p.x0 + IN), 0, Z(p.y0 + IN)), new THREE.Vector3(X(p.x1 - IN), top[i], Z(p.y1 - IN)))); });
    return out;
  }
  // The screen point (overlay px) on top of a worker's drawn head this frame, hat included (polish round 4, WS2):
  // the head group's origin moved HEAD_TOP along its own up axis (it follows bob, squash, nods and the display scale).
  headTop(P) {
    if (!P || !P.head) return null;
    const e = P.head.matrixWorld.elements;
    return this.projWorld(e[12] + e[4] * HEAD_TOP, e[13] + e[5] * HEAD_TOP, e[14] + e[6] * HEAD_TOP);
  }
  headCentre(P) {
    if (!P || !P.head) return null;
    const e = P.head.matrixWorld.elements;
    return this.projWorld(e[12], e[13], e[14]);
  }
  // A drawn head as a taken place for the overlay (polish round 7): hat brim to chin and cheek to cheek, in overlay px,
  // tagged with whose it is. Pooled, so a frame makes no garbage.
  takeHead(P, own) {
    if (!P || !P.root.visible) return null;
    const top = this.headTop(P), c = top && this.headCentre(P);
    if (!c || top[1] < 0) return null;
    const pool = this.headPool || (this.headPool = []), n = this.ovBodies.length, r = pool[n] || (pool[n] = [0, 0, 0, 0]);
    const h = Math.max(6, c[1] - top[1]);
    r[0] = c[0] - h * HEAD_BOX[0]; r[1] = c[1] - h * HEAD_BOX[1]; r[2] = c[0] + h * HEAD_BOX[0]; r[3] = c[1] + h * HEAD_BOX[2]; r.own = own;
    this.ovBodies.push(r);
    return r;
  }
  // Where a walker's head will be over the next moments (its planned walk is exact, sim.js advanceWalk): places a room
  // label avoids when it picks a spot, so it does not settle in someone's way and hop again.
  softWalk(w, box, feet) {
    const wk = w.walk;
    if (!wk.xs || !(wk.n > 0)) return;
    const j = Math.max(0, (this.time - wk.t0) / WALK_TICK);
    for (const a of SOFT_AHEAD) {
      const i = Math.round(j + a / WALK_TICK);
      if (i > wk.n) break;
      const p = this.proj(X(wk.xs[i]), 0, Z(wk.ys[i]));
      if (p) { const dx = p[0] - feet[0], dy = p[1] - feet[1]; this.ovSoft.push([box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy]); }
    }
  }
  // The places a room's label may take (polish round 7), as offsets from its home in the middle of the back wall: along
  // the back wall, like a plate on the front wall, and for the outer rooms off the building's edge, where nobody walks.
  // The order never changes, so a label keeps its index from frame to frame.
  labelSpots(key, r, L, it) {
    const o = L.spots || (L.spots = []);
    let n = 0;
    const put = (x, y, z, ax, ay) => {
      const p = this.proj(X(x), y, Z(z)), e = o[n] || (o[n] = [0, 0]);
      n++;
      // ax, ay: the share of the chip left of and above the point
      e[0] = p ? Math.round(p[0] - it.w * ax) - it.x : 1e5; e[1] = p ? Math.round(p[1] - it.h * ay) - it.y : 1e5;
    };
    const e0 = o[n] || (o[n] = [0, 0]);
    n++; e0[0] = e0[1] = 0;
    const top = WALL_H + 0.16, face = key === 'pods' ? POD_CURB : WALL_H * 0.55, back = r.y + 4, front = r.y + r.h - 4;
    const north = r.y < 100, south = r.y + r.h > H - 100, west = r.x < 100, east = r.x + r.w > W - 100;
    const home = labelX(key, r);
    for (const k of [0.36, 0.64]) put(r.x + r.w * k, top, back, 0.5, 1);
    if (north) for (const k of [0.5, 0.3, 0.7]) put(r.x + r.w * k, top, back, 0.5, 2);
    if (south) for (const k of [0.5, 0.3, 0.7]) put(r.x + r.w * k, 0, front + 34, 0.5, 0);
    for (const k of [0.22, 0.78]) put(r.x + r.w * k, top, back, 0.5, 1);
    for (const k of [0.5, 0.3, 0.7]) put(r.x + r.w * k, face, front, 0.5, 0.5);
    if (west) put(r.x - 24, top, r.y + r.h * 0.4, 1, 0.5);
    if (east) put(r.x + r.w + 24, top, r.y + r.h * 0.6, 0, 0.5);
    put(home, top, back, 0.5, 2);
    for (const k of [0.25, 0.5, 0.75]) put(r.x + r.w * k, 0, r.y + r.h * 0.72, 0.5, 0.5);
    // Crew Desks is the busiest room and names take its places first (round 8): it may also stand in the corridor in front
    if (key === 'pods') for (const k of [0.5, 0.2, 0.8, 0.35, 0.65]) put(r.x + r.w * k, 0, front + 26, 0.5, 0);
    return o;
  }
  // Acceptance numbers for the name pills (polish round 4, WS2): every pill on screen with its centre's offset from its
  // worker's head-top and head centre (px), the head's hidden share, and whether a drawn body stands under it.
  pillProbe() {
    const out = [];
    for (const w of this.workers.values()) {
      const v = this.vis.get(w.id);
      if (!v || v.tag.lmode !== 'full' || v.tag.lop === '0' || v.tag.style.display === 'none' || !v.tag.lrect) continue;
      const r = v.tag.lrect, cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, P = v.parts;
      const top = this.headTop(P), e = P.head.matrixWorld.elements, hc = this.projWorld(e[12], e[13], e[14]);
      const occ = this.occludedFrac(w, Math.max(0.6, P.root.scale.y || 1));
      out.push({ name: w.name, state: w.state, cx: Math.round(cx), cy: Math.round(cy), dTop: top ? +Math.hypot(cx - top[0], cy - top[1]).toFixed(1) : null, dHead: hc ? +Math.hypot(cx - hc[0], cy - hc[1]).toFixed(1) : null, occ, body: P.root.visible && !tagGone(w) && occ <= OCC_HIDE });
    }
    const crowds = [...(this.crowdEls || new Map()).entries()].filter(([, el]) => el.lmode === 'full' && el.lop !== '0').map(([r, el]) => ({ room: r, text: el.textContent.replace(/\s+/g, ' ').trim() }));
    const folds = [...(this.foldEls || new Map()).entries()].filter(([el]) => el.lmode === 'full' && el.lop !== '0').map(([el, ids]) => ({ text: el.textContent.replace(/\s+/g, ' ').trim(), ids: [...ids] }));
    // polish round 5 (WS3): every chip shown in full this frame (labels, pills, bubbles, crowd and fold chips) and the
    // pairs of them that overlap by more than 1 px each way
    const chips = [];
    for (const el of this.overlay.children) {
      if (el.lmode !== 'full' || el.lop === '0' || el.style.display === 'none' || !el.lrect || el.dataset.meas) continue;
      chips.push({ t: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 40), r: el.lrect.map(Math.round) });
    }
    const overlaps = [];
    for (let i = 0; i < chips.length; i++) for (let j = i + 1; j < chips.length; j++) {
      const a = chips[i].r, b = chips[j].r;
      if (Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1) overlaps.push([chips[i].t, chips[j].t]);
    }
    return { n: out.length, maxTop: out.reduce((a, o) => Math.max(a, o.dTop || 0), 0), orphans: out.filter((o) => !o.body).length, pills: out, crowds, folds, chips: chips.length, overlaps, deskMerged: !!this.deskMerged };
  }
  // Numbers for acceptance checks (polish round 3): every drawn worker on the open floor with its standing height in
  // screen px (feet to the top of the skinned model, hat excluded), how squarely it faces the camera on the ground
  // plane (1 = straight at it), and the share of its head a wall hides.
  crewProbe() {
    const out = [], c = this.camera.position, box = this.tmpProbeB || (this.tmpProbeB = new THREE.Box3()), v = new THREE.Vector3();
    this.floor.updateMatrixWorld(true);
    for (const w of this.workers.values()) {
      const vis = this.vis.get(w.id);
      if (!vis || w.gone || w.state === 'hidden' || !vis.parts.root.visible) continue;
      const P = vis.parts;
      box.makeEmpty();
      P.root.traverse((o) => { if (o.isSkinnedMesh && o.visible) { o.computeBoundingBox(); const b = o.boundingBox.clone().applyMatrix4(o.matrixWorld); box.union(b); } });
      if (box.isEmpty()) box.setFromObject(P.root);
      const wp = P.root.getWorldPosition(new THREE.Vector3());
      const a = v.set(wp.x, box.min.y, wp.z).project(this.camera).y, b = v.set(wp.x, box.max.y, wp.z).project(this.camera).y;
      const px = Math.abs(b - a) / 2 * this.ch;
      const yaw = P.root.rotation.y + (P.head ? P.head.rotation.y : 0);
      const dx = c.x - wp.x, dz = c.z - wp.z, dl = Math.hypot(dx, dz) || 1;
      const sp = v.set(wp.x, 0, wp.z).project(this.camera);
      out.push({ id: w.id, name: w.name, px: +px.toFixed(1), facingDot: +((Math.sin(yaw) * dx + Math.cos(yaw) * dz) / dl).toFixed(2), occludedFrac: this.occludedFrac(w, Math.max(0.6, P.root.scale.y || 1)), tag: vis.tag.lmode === 'full', walking: !!w.path.length, x: Math.round((sp.x + 1) / 2 * this.cw), y: Math.round((1 - sp.y) / 2 * this.ch) });
    }
    const hs = out.map((o) => o.px).sort((p, q) => p - q);
    return { n: out.length, median: hs.length ? hs[hs.length >> 1] : 0, facing: out.filter((o) => o.facingDot > 0.35).length, crew: out };
  }
  // Share of the canvas the focused floor's base slab covers (polish round 3 fit check), clipped to the panel.
  slabProbe() {
    const l = LOTS[this.focus], v = this.tmpV;
    let poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => { v.set(l.x + sx * LOT_HALF.x, 0, l.z + sz * LOT_HALF.z).project(this.camera); return [(v.x + 1) / 2 * this.cw, (1 - v.y) / 2 * this.ch]; });
    const clip = (P, inside, cut) => { const o = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], ia = inside(a), ib = inside(b); if (ia) o.push(a); if (ia !== ib) o.push(cut(a, b)); } return o; };
    const lerpAt = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const W0 = this.cw, H0 = this.ch;
    poly = clip(poly, (p) => p[0] >= 0, (a, b) => lerpAt(a, b, (0 - a[0]) / (b[0] - a[0])));
    poly = clip(poly, (p) => p[0] <= W0, (a, b) => lerpAt(a, b, (W0 - a[0]) / (b[0] - a[0])));
    poly = clip(poly, (p) => p[1] >= 0, (a, b) => lerpAt(a, b, (0 - a[1]) / (b[1] - a[1])));
    poly = clip(poly, (p) => p[1] <= H0, (a, b) => lerpAt(a, b, (H0 - a[1]) / (b[1] - a[1])));
    let A = 0;
    for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; A += a[0] * b[1] - b[0] * a[1]; }
    const c = this.cam;
    return { frac: +(Math.abs(A) / 2 / (W0 * H0)).toFixed(3), cw: W0, ch: H0, theta: +c.theta.toFixed(3), phi: +c.phi.toFixed(3), elevDeg: +(90 - c.phi * 180 / Math.PI).toFixed(1), r: +c.r.toFixed(2) };
  }
  // Polish round 4 (WS2) fit check: the px from each panel edge to the nearest of the base slab's four corners and
  // every room wall's top corners (negative: cut by that edge); inFrame when all four are at least 12 px.
  fitProbe() {
    const l = LOTS[this.focus], v = this.tmpV, m = { l: 1e9, r: 1e9, t: 1e9, b: 1e9 };
    const at = (x, y, z) => { v.set(x, y, z).project(this.camera); const px = (v.x + 1) / 2 * this.cw, py = (1 - v.y) / 2 * this.ch; m.l = Math.min(m.l, px); m.r = Math.min(m.r, this.cw - px); m.t = Math.min(m.t, py); m.b = Math.min(m.b, this.ch - py); };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) at(l.x + sx * LOT_HALF.x, 0, l.z + sz * LOT_HALF.z);
    for (const r of Object.values(ROOMS)) for (const x of [r.x, r.x + r.w]) for (const y of [r.y, r.y + r.h]) at(l.x + X(x), WALL_H + 0.04, l.z + Z(y));
    for (const k of Object.keys(m)) m[k] = Math.round(m[k]);
    return { ...m, inFrame: Math.min(m.l, m.r, m.t, m.b) >= 12, cw: this.cw, ch: this.ch };
  }
  // A wall between the camera and the whole worker (its head top and its middle): the tag hides (polish round 2).
  tagHidden(w, rs) {
    const boxes = this.wallBoxes;
    if (!boxes || !boxes.length) return false;
    const ray = this.occRay || (this.occRay = new THREE.Ray()), o = this.tmpOccO || (this.tmpOccO = new THREE.Vector3()), q = this.tmpOccQ || (this.tmpOccQ = new THREE.Vector3()), hit = this.tmpOccH || (this.tmpOccH = new THREE.Vector3());
    o.copy(this.camera.position); o.x -= this.ox; o.z -= this.oz;
    const x = X(w.x), z = Z(w.y);
    for (const y of [0.6 * rs, 0.3 * rs]) {
      q.set(x, y, z).sub(o);
      const len = q.length();
      ray.set(o, q.multiplyScalar(1 / len));
      let blocked = false;
      for (const b of boxes) { if (b.containsPoint(o)) continue; if (ray.intersectBox(b, hit) && hit.distanceTo(o) < len - 0.08) { blocked = true; break; } }
      if (!blocked) return false;
    }
    return true;
  }

  // Where a name pill may go: on its head first (OFF_TAG), then slid along it or a little higher on a hairline when a
  // neighbour's head or name is in the way (round 7 judges: 5 of 12 workers had no name). The centre never leaves the
  // width of the pill's own head by more than half a pill, so it still reads as that worker's.
  // under: px from home down to just below the feet; three places are there (someone in front of a tight group), before
  // the ones higher up, which read as somebody else's name in the next room (round 8 judges).
  tagSpots(el, w, under = 0) {
    if (el.tagW !== w) {
      el.tagW = w;
      const q = Math.round(w * 0.28), f = Math.round(w * 0.42);
      el.tagO = [...OFF_TAG, [-q, 0], [q, 0], [0, -12], [-q, -9], [q, -9], [0, -19], [0, 0], [-q, 0], [q, 0], [-f, -16], [f, -16], [0, -27]];
    }
    const o = el.tagO, u = Math.max(0, Math.round(under));
    for (let i = o.length - 6; i < o.length - 3; i++) o[i][1] = u; // in place: the layout knows a chip's places by the array
    return o;
  }

  // Name tags (polish round 2): each worker's chip wants the spot under their feet. Where FOLD_MIN or more of those
  // spots pile up on screen (a queue, a group walking the corridor), the chips fold into one group chip like a
  // crowd's (portraits, "Echo, Rook +2"); two that touch are left to the layout, which nudges one down. The selected
  // or hovered worker always keeps their own chip.
  placeTags(q, sc) {
    const n = q.length, par = this.tagPar || (this.tagPar = []);
    for (let i = 0; i < n; i++) par[i] = i;
    const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    for (let i = 0; i < n; i++) {
      const a = q[i];
      if (a.sel) continue;
      for (let j = i + 1; j < n; j++) {
        const b = q[j];
        if (b.sel) continue;
        if (a.x < b.x + b.tw * sc + 2 && a.x + a.tw * sc > b.x - 2 && a.y < b.y + b.th * sc + 2 && a.y + a.th * sc > b.y - 2) par[find(i)] = find(j);
      }
    }
    const groups = this.tagGroups || (this.tagGroups = new Map());
    groups.clear();
    for (let i = 0; i < n; i++) { if (q[i].sel) continue; const r = find(i); let g = groups.get(r); if (!g) groups.set(r, (g = [])); g.push(q[i]); }
    const els = this.foldEls || (this.foldEls = new Map()), used = this.foldUsed || (this.foldUsed = new Set());
    used.clear();
    for (const t of q) t.folded = false;
    for (const g of groups.values()) {
      if (g.length < FOLD_MIN) continue;
      // keep the chip of the group that shares the most members with this one (no new chip for every step)
      let el = null, best = 0;
      for (const [e, ids] of els) { if (used.has(e)) continue; let k = 0; for (const t of g) if (ids.has(t.w.id)) k++; if (k > best) { best = k; el = e; } }
      if (!el) { el = document.createElement('div'); el.className = 'f3-tag crowd fold'; el.style.opacity = '0'; el.style.visibility = 'hidden'; el.lop = '0'; this.overlay.appendChild(el); el.ckey = ''; els.set(el, new Set()); }
      used.add(el); el.goneT = null;
      // a group chip with no room for FOLD_TRY s hands the names back to its people for FOLD_REST s: never a tight group
      // with neither (round 8 judges)
      if (el.restT != null && OV_NOW - el.restT < FOLD_REST) { setOp(el, 0); el.lmode = 'none'; el.lshown = false; continue; }
      if (el.lmode === 'full' || el.restT != null) { el.wantT = null; el.restT = null; }
      if (el.wantT == null) el.wantT = OV_NOW;
      if (el.lmode !== 'full' && OV_NOW - el.wantT > FOLD_TRY) { el.restT = OV_NOW; el.wantT = null; continue; }
      for (const t of g) { t.folded = true; setOp(t.v.tag, 0); t.v.tag.lmode = 'none'; t.v.tag.lshown = false; }
      const ids = els.get(el); ids.clear(); for (const t of g) ids.add(t.w.id);
      const sorted = g.map((t) => t.w).sort((a, b) => (a.name < b.name ? -1 : 1));
      const key = sorted.map((w) => w.id).join(',');
      if (el.ckey !== key) {
        el.ckey = key;
        const lead = sorted.slice(0, 3);
        el.innerHTML = `<span class="cr-av">${lead.map(() => '<canvas width="32" height="32"></canvas>').join('')}</span><b>${escapeHtml(sorted.slice(0, 2).map((w) => w.name).join(', '))}</b><span class="cr-n">+${sorted.length - 2}</span>`;
        el.title = sorted.map((w) => w.name).join(', ');
        el.mk = (el.mk | 0) + 1;
        const cv = el.querySelectorAll('canvas');
        lead.forEach((w, i) => { try { paintPortrait(cv[i], { morph: w.morph, hat: w.hat || 'hardhat', status: 'working', size: 16, bare: false }); } catch (e) { /* the dot stays */ } });
      }
      // polish round 4 (WS2): over the group's heads, like the name pills it stands for
      let x = 0, y = Infinity, al = 0, low = 0;
      for (const t of g) { x += t.top[0]; y = Math.min(y, t.top[1]); al = Math.max(al, t.alpha); low = Math.max(low, t.feet[1]); }
      x /= g.length;
      const [w, h] = this.elSize(el);
      this.ovItem(el, Math.round(x - (w * sc) / 2), Math.round(y - h * sc + TAG_SINK), w, h, sc, TAG_PRI - 100 + g.length, this.tagSpots(el, w * sc, low + TAG_UNDER - (y - h * sc + TAG_SINK)), { alpha: al, quick: true, own: ids, lead: [x, y], foot: low });
    }
    for (const [el] of els) {
      if (used.has(el)) continue;
      if (el.goneT == null) el.goneT = OV_NOW;
      if (OV_NOW - el.goneT > 0.6) { el.remove(); els.delete(el); } else { setOp(el, 0); el.lmode = 'none'; el.lshown = false; }
    }
    for (const t of q) {
      if (t.folded) continue;
      // polish round 4 (WS2): a pill nudges at most TAG_NUDGE px off its head (OFF_TAG), else it waits: never a pill
      // a hairline away from its body
      // A pill on a worker standing still outranks the room labels (TAG_PRI): a label sits on the back wall top, right
      // where the heads of the crew along that wall come up, and it has room to step aside (OFF_LABEL); the pill has
      // nowhere else to go. Walkers' pills come next, over the labels too (round 7: a label has a dozen places, a walker one).
      this.ovItem(t.v.tag, t.x, t.y, t.tw, t.th, sc, t.sel ? TAG_PRI + 1e5 : (t.w.state === 'walk' || (t.w.path && t.w.path.length) ? WALK_PRI : TAG_PRI) + (t.v.bShown ? 1 : 0), this.tagSpots(t.v.tag, t.tw * sc, t.feet[1] + TAG_UNDER - t.y), { alpha: t.alpha, quick: true, own: t.w.id, lead: [t.top[0], t.top[1]], foot: t.feet[1], force: t.sel, must: t.sel });
    }
  }


  // One speech bubble as a layout item: full form above the head, a dot as the fallback. dotOnly = rationed out.
  bubbleItem(B, b, head, color, emph, pri, s, dotOnly, alpha = 1, force = false) {
    const el = B.el;
    if (el.style.display) el.style.display = '';
    const [cls, html] = bubbleHTML(b, emph);
    const [w, h] = this.sizeOf(cls, html);
    // polish round 2: above and to the right of the head, its tail (the nub, kept over the head by --nx) at the left,
    // so a bubble never sits on its own worker's face or hat
    const x = Math.round(head[0] - BUBBLE_SIDE * s), y = Math.round(head[1] - BUBBLE_GAP - h * s);
    // no collapsed dot floating over the head any more (it read as a lollipop): a bubble with no room is not shown
    // and the worker's name tag carries a pip instead (renderOverlay)
    const it = this.ovItem(el, x, y, w, h, s, pri, dotOnly ? DOT_ONLY : OFF_UP, { B, b, color, emph, dot: null, lead: [head[0], head[1] - 4], alpha, force });
    return it;
  }

  // Paint a bubble's content: full (say / think / err) or quiet (a dot in the worker's colour). Position is set by
  // the layout. b null hides it.
  paintBubble(B, b, color, emphasize, quiet) {
    const el = B.el;
    if (!b) { if (B.key !== '') { B.key = ''; el.className = 'f3-bubble hidden'; el.lshown = false; } return; }
    B.quiet = !!quiet;
    const key = quiet ? 'dot|' + b.kind + '|' + color : b.kind + '|' + (b.text || '') + '|' + emphasize + '|' + color;
    if (B.key !== key) {
      B.key = key;
      el.style.setProperty('--c', color);
      if (quiet) { el.className = 'f3-bubble dot' + (b.kind === 'err' ? ' err' : b.kind === 'think' ? ' think' : ''); el.innerHTML = ''; }
      else { const [cls, html] = bubbleHTML(b, emphasize); el.className = cls; el.innerHTML = html; if (el.lmode === 'full' && !REDUCED_MOTION) el.riseT = OV_NOW; }
    }
  }
}

// Polish round 5 (WS3): does the Secretary's name tag fold into the Lobby label? a and b are the two pills' wanted
// screen rects [x0, y0, x1, y1]; they merge when the gap between them is at most DESK_MERGE_PX (28) and the camera is
// not zoomed in; once merged they stay merged up to DESK_MERGE_PX + 14 (no flicker at the edge).
function deskMerge(a, b, closeIn, was) {
  if (closeIn || !a || !b) return false;
  const gx = Math.max(0, a[0] - b[2], b[0] - a[2]), gy = Math.max(0, a[1] - b[3], b[1] - a[3]);
  return Math.max(gx, gy) <= DESK_MERGE_PX + (was ? 14 : 0);
}
// Polish round 7: which of its n places a room label takes. cur: the one it is on (-1: none). It stays there while
// that fits, except that it goes home (0) once home has been clear for HOME_BACK s. Otherwise the first place that fits
// wins, where each walker about to pass (soft) counts as SPOT_BUSY places further down the list; -1: nowhere.
function pickSpot(n, fits, soft, cur, homeFor) {
  if (cur > 0 && homeFor >= HOME_BACK) return 0;
  if (cur >= 0 && cur < n && fits(cur)) return cur;
  let best = -1, cost = Infinity;
  for (let i = 0; i < n && i < cost; i++) {
    if (!fits(i)) continue;
    const c = i + soft(i) * SPOT_BUSY;
    if (c < cost) { cost = c; best = i; }
  }
  return best;
}
const HOME_BACK = 6, SPOT_BUSY = 6, SPOT_COOL = 15;
const HAT_RISE = 0.35; // how far a hat's drawn top stands above headTop(), x the height from the head's centre to there
const HEAD_BOX = [0.85, 0.72, 0.62]; // takeHead(): half width, above and below the head's centre, x the height from there to the hat's top
const WALK_TICK = 0.01, SOFT_AHEAD = [0.25, 0.5, 0.75, 1, 1.3, 1.6, 2, 2.5, 3, 3.5, 4]; // sim.js TICK; the moments (s) softWalk() looks ahead
const FIT_KEEP = 0.66, FIT_LABELS = 8; // fit() beside open panels: least share of the window's width, px over the top labels
const FIT_FOOT = 56; // px kept free at the bottom of the floor fit for the HUD (fit())
const DESK_MERGE_PX = 28, DESK_SPLIT_R = 0.75; // merge distance (px) and the zoom (x the fitted distance) that splits them

// layout nudges [dx, dy] in px, tried in order (the first one is home)
const OFF_UP = [[0, 0], [-14, 0], [14, 0], [0, -8], [-28, 0], [28, 0], [-14, -8], [14, -8], [0, -16], [-24, -16], [24, -16], [0, -26], [-30, -26], [30, -26]];
const OFF_DOWN = [[0, 0], [0, 6], [-12, 4], [12, 4], [0, 12], [0, 18]];
// polish round 4 (WS2): a name pill on its worker's head-top. TAG_SINK px of the pill overlap the hat's crown (0 since round 8: names lay on hats; it reads
// as sitting on the head), and its nudges stay within TAG_NUDGE px (6) of that spot
const FOLD_MIN = 4, FOLD_TRY = 0.6, FOLD_REST = 6; // placeTags(): how many piled-up names fold into one chip, and how long it may look for room
const TAG_UNDER = 5; // px between the feet and a pill hung under them
const TAG_SINK = 0, TAG_NUDGE = 6, TAG_PRI = 1.1e7, WALK_PRI = 1.05e7;
const FACE_LAYER = 30, FACE_MAX = 40; // faceInstances(): the layer the per-worker eye and ink meshes move to, instances per draw
const HEAD_TOP = 0.24; // head-group units from the head's centre to the top of a hat (the crown is 0.15, a hard hat adds the rest)
const OFF_TAG = [[0, 0], [0, -TAG_NUDGE], [-TAG_NUDGE, 0], [TAG_NUDGE, 0], [-TAG_NUDGE, -4], [TAG_NUDGE, -4]];
const OFF_LABEL = [[0, 0]]; // a room label's other places come from labelSpots()
// a merged bubble sits over a crowd, often right on the room's label: it may climb a little higher
const OFF_MERGED = [...OFF_UP, [0, -24], [-30, -24], [30, -24], [0, -32], [0, -40], [-40, -40], [40, -40], [0, -48]];
const OFF_SHELL = [[0, 0], [0, -8], [0, -16], [-30, 0], [30, 0]];
const OFF_ABOARD = [[0, 0], [0, 8], [30, 0], [-30, 0], [60, 0], [0, 20]];
const OFF_HARBOR = [...OFF_SHELL, [-60, 0], [-60, -16], [0, 44], [-60, 44]]; // it gives way to the buildings' signs
const OFF_FLOAT = [[0, 0], [0, -10], [-16, -6], [16, -6]];
const FLOAT_LIFE = 0.9; // s a floater chip shows (polish round 2; the sim keeps them 1.6 s)
const BUBBLE_SIDE = 18; // px of a bubble left of its head point: the rest runs right, the tail sits near the left end
const SHOW_DELAY = 0.7; // s a chip's place must stay free before it comes back
const OCC_HIDE = 0.6; // a worker whose head is more than this share hidden by walls gets no chip (polish round 3)
const hashStr = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
const ENTER_S = 0.16; // chip entrance (scale from 0.9 plus fade)
const BUBBLE_RISE = 3; // px a new speech bubble rises into place
const HIDE_AFTER = 0.22; // s after a chip fades to 0 before it is made visibility: hidden (the fade runs meanwhile)
let OV_NOW = 0; // overlay clock (s), set once per frame by renderOverlay
const FADING = new Set(); // chips fading out (opacity 0, still visible): cut at once if a chip lands on them
const REDUCED_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const DOT_ONLY = []; // rationed bubbles: a dot or nothing
const BUBBLE_KEEP = 3; // s of seniority a bubble on screen gets over newer lines, so the three shown do not swap every second
const BUBBLE_MAX = 3; // full speech bubbles on screen at once (the Foreman's counts)
const BUBBLE_GAP = 9; // px between the head and the bubble's body (the soft nub sits in it)

function setTf(el, x, y, s) {
  const tf = s === 1 ? `translate(${x}px,${y}px)` : `translate(${x}px,${y}px) scale(${s.toFixed(3)})`;
  if (el.ltf !== tf) { el.ltf = tf; el.style.transform = tf; }
}
function setOp(el, o) {
  const v = o >= 0.999 ? '' : o <= 0 ? '0' : o.toFixed(2);
  if (el.lop !== v) {
    el.lop = v; el.style.opacity = v;
    if (v === '0') { el.hideT = OV_NOW; FADING.add(el); } else if (el.style.visibility) el.style.visibility = '';
  } else if (v === '0' && el.style.visibility !== 'hidden' && OV_NOW - (el.hideT || 0) > HIDE_AFTER) el.style.visibility = 'hidden';
}
function setLead(el, x, y, len, a) {
  const tf = `translate(${Math.round(x)}px,${Math.round(y)}px) scaleY(${len.toFixed(1)})`;
  if (el.ltf !== tf) { el.ltf = tf; el.style.transform = tf; }
  const o = a >= 0.999 ? '1' : a.toFixed(2);
  if (el.style.opacity !== o) el.style.opacity = o;
}
function pulseBadge(el) {
  if (el.animate && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.32)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
function lowerFirst(s) { return /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s; }

// What a line is about, for the small icon in its bubble (sprite names from assets/icons/icons.svg).
function bubbleIcon(b) {
  if (b.kind === 'err') return 'warning';
  const s = b.text || '';
  if (/^(Reading|Listing)\b/.test(s)) return 'file';
  if (/^Searching web|^Fetching/.test(s)) return 'globe';
  if (/^(Searching|Finding)\b/.test(s)) return 'search';
  if (/^(Editing|Writing)\b/.test(s)) return 'pencil';
  if (/^\$ /.test(s)) return 'terminal';
  if (/^Updating plan/.test(s)) return 'list';
  if (/^Using skill/.test(s)) return 'sparkle';
  if (/^(Hiring|Calling in|Rehired|New order|Follow-up)/.test(s)) return 'user-plus';
  if (/report|Shipping/i.test(s)) return 'package';
  if (/^Clocking out/.test(s)) return 'hand-waving';
  return 'chat';
}
// [className, innerHTML] of a full bubble: one line, about 26 characters (the selected worker and the Foreman get
// more), an icon in the worker's colour; thinking is three dots in a smaller pill; errors get a soft red ring.
function bubbleHTML(b, emph) {
  if (b.kind === 'think') return ['f3-bubble think', `<span class="dots"><i></i><i></i><i></i></span>${b.text ? `<span class="tk">${escapeHtml(b.text)}</span>` : ''}`];
  const text = (b.text || '').replace(/\s*[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]️?/gu, '').trim();
  return ['f3-bubble ' + (b.kind === 'err' ? 'err' : 'say'), `${ICON(bubbleIcon(b))}<span class="tx">${escapeHtml(clipText(text, emph ? 46 : 26))}</span>`];
}
const ICON = (name) => `<svg class="ic" aria-hidden="true"><use href="assets/icons/icons.svg#i-${name}"/></svg>`;
// A sim floater's chip: [icon, word] (no word: an icon puff)
function floatLook(text) {
  const t = String(text || '');
  if (/ticket/i.test(t)) return ['clipboard', 'Ticket'];
  if (/report/i.test(t)) return ['package', 'Report in'];
  if (/sub-?hire/i.test(t)) return ['user-plus', 'Sub-hire'];
  if (t === '!' || /fail|error|interrupt/i.test(t)) return ['warning', ''];
  if (/✓|done|ok/i.test(t)) return ['check', ''];
  return ['sparkle', clipText(t.replace(/!+$/, ''), 14)];
}
function roomOf(x, y) {
  for (const key in ROOMS) { const r = ROOMS[key]; if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return key; }
  return 'aisle';
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

export function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
