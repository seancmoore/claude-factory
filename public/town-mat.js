// The town's one surface material (round 11). Everything built outside the factories (houses, shops, kerbs, streets, the
// bridge, the quays) samples ONE texture array of 16 baked layers (brick, render, boards, stone, clay tiles, slate,
// asphalt, flags, setts, grass, windows, shop fronts ...), so a whole street of different houses is one shader and a few
// draws. Layers tile at real size, have mipmaps and anisotropy, and never bleed into each other the way an atlas does.
//
// Vertex data (written by town-kit.js Pen): uv in METRES for tiling layers (LAYER_M turns them into tiles), in sheet
// units for the two sprite sheets; aMat = [layer, role, baked occlusion, window id]; color = tint of role 0.
// Instance data: aI0 = wall tint + wall layer, aI1 = roof tint + roof layer, aI2 = accent tint + seed.
// Roles: 0 fixed colour, 1 the wall, 2 the roof, 3 the accent (doors, shutters, awnings), 4 the wall, lighter (quoins, bands).
//
// This file also owns the town's shared uniforms (U) and its aerial haze, which city.js and skyline.js use.
import * as THREE from './vendor/three.module.js';

export const BACKDROP = 40; // how far from the origin the painted backdrop stands (skyline.js)
export const EDGE = [60, 70]; // metres from the block's centre: past the first the ground melts into the horizon colour
export const HAZE_LAT = 0.68; // sideways the haze counts less than straight ahead, so the far bank's ends stay a town

export const U = {
  uHaze: { value: new THREE.Color('#191630') }, uHazeC: { value: new THREE.Vector2() }, uHazeR: { value: new THREE.Vector2(30, 60) }, uHazeB: { value: new THREE.Vector2(30, 60) }, uHazeL: { value: new THREE.Vector2(40, 72) }, uHazeF: { value: new THREE.Vector2(0, -1) }, uHazeMax: { value: 1 },
  // the ground's melt into the horizon. uFootD: how far along the camera's heading the backdrop stands (kept by
  // skyline.js), uFootC: its colour at the horizon, uFootW: over how many metres in front of it the town goes
  uFootD: { value: BACKDROP }, uFootC: { value: new THREE.Color('#332b58') }, uFootW: { value: 13 },
  uGlowI: { value: 1 }, uTime: { value: 0 },
  // how much of the scene fog (measured from the camera) the town takes: 1 on the floor view, eased to 0 in the block view
  uFogK: { value: 1 },
  // night park light on the lawns: pools [x, z, radius m, strength], their colour, a moonlit lift, the night switch
  uParkP: { value: Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, 1, 0)) }, uParkC: { value: new THREE.Color('#ffc98a') }, uParkLift: { value: new THREE.Color('#44567a') }, uParkI: { value: 1 },
  // round 11, the surface material: the two texture arrays, the theme's multiplier on every albedo, how much of the
  // baked relief is drawn (0 on Low: no second texture read), windows at night, street light on the lower walls, the
  // key light's direction (sun or moon) for the soft gloss, and the light and shade painted on the ground
  uTCol: { value: null }, uTDat: { value: null }, uAlb: { value: new THREE.Color(1, 1, 1) }, uRelief: { value: 1 }, uHard: { value: 0 },
  uNight: { value: 1 }, uLitFrac: { value: 0.5 }, uStreetL: { value: new THREE.Color('#ffb870') }, uKeyDir: { value: new THREE.Vector3(-0.56, 0.75, 0.35).normalize() }, uKeyC: { value: new THREE.Color('#a9b3ec') }, uSkyC: { value: new THREE.Color('#8e9ad8') },
  // round 12: three planes at night. uFore: how much of its light the town in front of the block loses (block view only: a
  // dark frame for the lit middle, its own lamps and windows stay), uWet: rain still standing on the streets, uSkyR: what
  // the puddles mirror
  uFore: { value: 0 }, uWet: { value: 0 }, uSkyR: { value: new THREE.Color('#47517f') },
};

export const LAYER = { render: 0, brick: 1, board: 2, stone: 3, clay: 4, slate: 5, seam: 6, deck: 7, asphalt: 8, flags: 9, setts: 10, grass: 11, path: 12, planks: 13, spr: 14, shop: 15 };
export const LAYERS = 16;
// metres one tile covers (sprite sheets: 1, their uv is already in sheet units)
export const LAYER_M = [2.2, 0.7, 0.8, 0.95, 0.72, 0.7, 1.0, 2.2, 3.8, 1.05, 0.75, 2.4, 1.6, 0.9, 1, 1];
// each layer's average brightness (linear), divided out in the shader, so a tint IS the colour a surface shows from afar
export const LAYER_MEAN = [0.77, 0.647, 0.733, 0.628, 0.498, 0.627, 0.7, 0.642, 0.573, 0.584, 0.397, 0.555, 0.71, 0.572, 1, 1];
// cells of the window sheet [column, row] of 4 x 4 (front doors, shutters, clock and vent too) and the shop sheet
export const SPR = { sashA: [0, 0], sashB: [1, 0], sashC: [2, 0], shelf: [3, 0], tallA: [0, 1], tallB: [1, 1], arch: [2, 1], round: [3, 1], door: [0, 2], doorGlass: [1, 2], doorDouble: [2, 2], garage: [3, 2], clock: [0, 3], vent: [1, 3], shutter: [2, 3], lattice: [3, 3] };

// ---------- the baked layers ----------
const SIZE = 256; // a texel is 3 to 15 mm of wall or street; the closest camera's pixel is about 8 mm (512 cost four times the memory)
let townTex = null;
export function townTextures() {
  if (townTex) return townTex;
  const mk = (srgb) => {
    // until the picture arrives every layer is plain light grey (relief: flat), so nothing is ever black or missing
    const d = new Uint8Array(4 * LAYERS);
    for (let i = 0; i < LAYERS; i++) d.set(srgb ? [215, 213, 208, 255] : [128, 128, 40, 255], i * 4);
    const t = new THREE.DataArrayTexture(d, 1, 1, LAYERS);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = srgb ? 4 : 2;
    t.needsUpdate = true;
    return t;
  };
  townTex = { color: mk(true), data: mk(false), ready: null };
  U.uTCol.value = townTex.color; U.uTDat.value = townTex.data;
  townTex.ready = typeof Image === 'undefined' ? Promise.resolve(false) : Promise.all([fill(townTex.color, 'color'), fill(townTex.data, 'data')]).then(() => true, (e) => { console.warn('town: surface textures not loaded, plain colours instead', e && e.message); return false; });
  return townTex;
}
// After a lost graphics context: the CPU copies were let go, so fetch the pictures again (from the browser's cache).
export function restoreTownTextures() {
  if (!townTex) return;
  for (const [t, name, px] of [[townTex.color, 'color', [215, 213, 208, 255]], [townTex.data, 'data', [128, 128, 40, 255]]]) {
    const d = new Uint8Array(4 * LAYERS);
    for (let i = 0; i < LAYERS; i++) d.set(px, i * 4);
    t.onUpdate = null; t.dispose(); t.image = { data: d, width: 1, height: 1, depth: LAYERS }; t.needsUpdate = true;
    fill(t, name).catch(() => {});
  }
}
// One picture per array, its layers stacked top to bottom; read back a few layers at a time so no frame waits on it.
async function fill(tex, name) {
  const img = new Image();
  img.src = new URL(`./assets/town/${name}.webp`, import.meta.url).href;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = SIZE; c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true }), out = new Uint8Array(SIZE * SIZE * 4 * LAYERS);
  for (let i = 0; i < LAYERS; i++) {
    g.drawImage(img, 0, i * SIZE, SIZE, SIZE, 0, 0, SIZE, SIZE);
    out.set(g.getImageData(0, 0, SIZE, SIZE).data, i * SIZE * SIZE * 4);
    if (i % 4 === 3) await new Promise((r) => setTimeout(r));
  }
  tex.dispose(); // its GPU storage has a fixed size: a bigger picture needs a new one
  tex.image = { data: out, width: SIZE, height: SIZE, depth: LAYERS };
  tex.needsUpdate = true;
  tex.onUpdate = () => { tex.image.data = null; tex.onUpdate = null; }; // 16 MB of RAM back once it is on the GPU
}

// ---------- haze: the whole town dissolves the same way ----------
// How far a ground point has melted into the horizon, 0 to 1. Measured to the backdrop itself along the camera's
// heading, so it is whole at the backdrop's foot at EVERY orbit and pan; and round the town's edge.
export const FOOT_GLSL = `uniform float uFootD; uniform float uFootW; uniform vec3 uFootC;
float townFoot( vec2 p ) {
  float a = 1.0 - smoothstep( 0.3, uFootW, uFootD - dot( p, uHazeF ) );
  vec2 d = p - uHazeC;
  float r = length( vec2( d.x * uHazeF.y - d.y * uHazeF.x, max( dot( d, uHazeF ), 0.0 ) ) );
  return max( a, smoothstep( ${EDGE[0].toFixed(1)}, ${EDGE[1].toFixed(1)}, r ) );
}`;
export const HAZE_PARS = `uniform float uHazeMax; uniform vec3 uHaze; uniform vec2 uHazeC; uniform vec2 uHazeR; uniform vec2 uHazeB; uniform vec2 uHazeL; uniform vec2 uHazeF; uniform float uFogK; uniform float uFore;
${FOOT_GLSL}`;
// The distance is measured from the block centre, but the half toward the camera counts for less (uHazeF is the
// camera's heading on the ground): the town in front of the block is the photo's soft foreground, not more fog.
// Lights carry through it (lit windows, painted lamp pools), softer toward the backdrop's foot.
export const hazeFrag = (range) => `#ifdef USE_FOG
  #ifdef FOG_EXP2
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, ( 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth ) ) * uFogK );
  #else
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, smoothstep( fogNear, fogFar, vFogDepth ) * uFogK );
  #endif
#endif
  {
    vec2 hzD = vHzW.xz - uHazeC;
    float hzA = dot( hzD, uHazeF ), hzL = hzD.x * uHazeF.y - hzD.y * uHazeF.x;
    gl_FragColor.rgb = mix( gl_FragColor.rgb, totalEmissiveRadiance, uFore * smoothstep( 14.0, 27.0, - hzA ) );
    float hzK = smoothstep( uHaze${range}.x, uHaze${range}.y, length( vec2( hzL * ${HAZE_LAT.toFixed(2)}, hzA < 0.0 ? hzA * 0.4 : hzA ) ) );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, uHaze, hzK * uHazeMax );
    float hzT = townFoot( vHzW.xz );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, uFootC, hzT );
    hzK = 1.0 - ( 1.0 - hzK ) * ( 1.0 - hzT );
    gl_FragColor.rgb += totalEmissiveRadiance * hzK * 0.7 * ( 1.0 - smoothstep( 0.82, 1.0, hzK ) );
  }`;
// world position for the haze; the last few metres before the backdrop sink into the mist, so no pale roof stands
// against the hills
export const HAZE_VERT = `vec4 hzw = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  hzw = instanceMatrix * hzw;
  #endif
  hzw = modelMatrix * hzw;
  vHzW = hzw.xyz;
  float hzS = smoothstep( 0.0, 4.5, uFootD - dot( hzw.xz, uHazeF ) );
  if ( hzS < 1.0 && hzw.y > 0.0 ) { hzw.y *= hzS; gl_Position = projectionMatrix * viewMatrix * hzw; }`;

// Where rain still stands on a street: long soft patches from two octaves of smooth noise (0 dry .. 1 standing water).
export const WET_GLSL = `float wetH( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1130 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x * 43.7 ); }
float wetN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( wetH( i ), wetH( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wetH( i + vec2( 0.0, 1.0 ) ), wetH( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
float wetPuddle( vec2 p ) { return smoothstep( 0.5, 0.72, wetN( p * 0.62 + 7.3 ) * 0.62 + wetN( p * 1.9 + 1.7 ) * 0.38 ); }`;

// ---------- the surface material ----------
// inst: instanced buildings (their tints and layers come per instance). ground: flat ground (world-space tiling, the
// painted light and shade of the ground canvases through uGndMap, wet asphalt at night).
export function townMaterial({ inst = false, ground = null, range = 'R', side = THREE.FrontSide } = {}) {
  townTextures();
  const mat = new THREE.MeshLambertMaterial({ side });
  mat.defines = { TOWN: 1 };
  const gu = ground || {};
  mat.customProgramCacheKey = () => `town${+inst}${ground ? 'g' : ''}${range}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, gu);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 aMat; attribute vec3 aTone;
attribute vec2 aUv;
${inst ? 'attribute vec4 aI0; attribute vec4 aI1; attribute vec4 aI2;' : ''}
varying vec3 vHzW; varying vec2 vTUv; varying vec3 vTint; varying float vAo; varying float vWin; flat varying float vLay;
uniform float uFootD; uniform vec2 uHazeF;
const float TS[ ${LAYERS} ] = float[ ${LAYERS} ]( ${LAYER_M.map((m) => (1 / m).toFixed(4)).join(', ')} );`)
      .replace('#include <project_vertex>', `#include <project_vertex>
{
  ${HAZE_VERT}
  float lay = aMat.x, role = aMat.y;
  vTint = aTone; vAo = aMat.z; vWin = aMat.w;
  ${inst ? `if ( role > 0.5 && role < 1.5 ) { vTint = aI0.rgb * aTone; if ( lay < 0.5 ) lay = aI0.w; }
  else if ( role > 1.5 && role < 2.5 ) { vTint = aI1.rgb * aTone; if ( lay < 0.5 ) lay = aI1.w; }
  else if ( role > 2.5 && role < 3.5 ) vTint = aI2.rgb * aTone;
  else if ( role > 3.5 ) vTint = mix( aI0.rgb, vec3( 0.96, 0.92, 0.85 ), 0.62 ) * aTone;
  if ( vWin > 0.0 ) vWin = 0.02 + 0.98 * fract( vWin + aI2.w * 7.31 );` : ''}
  vLay = lay;
  int li = int( lay + 0.5 );
  vTUv = aUv * TS[ li ];
  ${inst ? 'if ( li < 14 ) vTUv += vec2( aI2.w * 5.37, floor( aI2.w * 8.0 ) * 0.125 );' : ''}
}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
precision highp sampler2DArray;
varying vec3 vHzW; varying vec2 vTUv; varying vec3 vTint; varying float vAo; varying float vWin; flat varying float vLay;
uniform sampler2DArray uTCol; uniform sampler2DArray uTDat; uniform vec3 uAlb; uniform float uRelief; uniform float uNight; uniform float uLitFrac; uniform vec3 uStreetL; uniform vec3 uKeyDir; uniform vec3 uKeyC; uniform vec3 uSkyC; uniform float uTime; uniform float uWet; uniform vec3 uSkyR; uniform float uGlowI;
${ground ? 'uniform sampler2D uGndMap; uniform sampler2D uGndGlow; uniform vec4 uGndBox; uniform float uGndGlowI;' : ''}
${HAZE_PARS}
const float TM[ ${LAYERS} ] = float[ ${LAYERS} ]( ${LAYER_MEAN.map((m) => (1 / m).toFixed(4)).join(', ')} );
float twH( float x ) { return fract( sin( x * 127.1 ) * 43758.5453 ); }
${ground ? `${WET_GLSL}` : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  vec4 tC = texture( uTCol, vec3( vTUv, vLay ) );
  vec4 tD = vec4( 0.5, 0.5, 0.15, 1.0 );
  if ( uRelief > 0.0 || vWin > 0.0 ) tD = texture( uTDat, vec3( vTUv, vLay ) );
  if ( vLay < 13.5 ) tC.rgb = mix( vec3( 1.0 ), tC.rgb * TM[ int( vLay + 0.5 ) ], ${ground ? '0.5' : '0.78'} );
  diffuseColor.rgb *= tC.rgb * mix( vTint, vec3( dot( vTint, vec3( 0.3, 0.55, 0.15 ) ) ), 0.42 * uNight ) * uAlb * vAo; // colours go quieter in the dark
  float tGlass = vWin > 0.0 ? tD.b : 0.0, tGloss = vWin > 0.0 ? 0.1 : tD.b;
  vec3 tLit = vec3( 0.0 );
  if ( vWin > 0.0 ) {
    // a window: by day the painted room behind the pane; at night most panes are dark glass holding a little sky, the
    // rest somebody's evening: warm lamps in four tints, brighter where the painted curtains and shelves catch the light
    float wA = twH( vWin * 3.1 ), wB = twH( vWin * 7.7 + 1.3 ), wC = twH( vWin * 5.3 + 2.1 );
    float on = step( wA, uLitFrac ) * uNight;
    if ( fract( wA * 53.7 ) < 0.04 ) on *= smoothstep( -0.04, 0.04, sin( uTime * ( 0.035 + 0.075 * wB ) + wC * 40.0 ) );
    vec3 wT = wB < 0.4 ? vec3( 1.0, 0.66, 0.34 ) : wB < 0.7 ? vec3( 1.0, 0.76, 0.46 ) : wB < 0.9 ? vec3( 1.0, 0.54, 0.25 ) : vec3( 0.72, 0.8, 1.0 );
    float lum = dot( tC.rgb, vec3( 0.3, 0.59, 0.11 ) );
    tLit = wT * ( 0.16 + 1.25 * tC.rgb * ( 0.45 + 0.75 * lum ) ) * ( 0.55 + 0.85 * wC ) * on * tGlass;
    vec3 dk = mix( vec3( 0.055, 0.065, 0.12 ), uSkyC * 0.2, 0.35 + 0.4 * wC ) * ( 0.6 + 0.8 * lum );
    diffuseColor.rgb = mix( diffuseColor.rgb, dk, tGlass * uNight * ( 1.0 - 0.5 * on ) );
    diffuseColor.rgb *= 1.0 + 0.28 * on * ( 1.0 - tGlass );
  }
  ${ground ? `vec2 gUv = ( vHzW.xz - uGndBox.xy ) * uGndBox.zw;
  // one channel each, to keep 25 MB of video memory free: 0.5 is untouched ground, darker is shade (it leans blue), lighter is
  // sun; the lamp pools hold only their strength, their amber is the constant (#ffc484, linear)
  float gR = texture2D( uGndMap, gUv ).r;
  vec3 gM = gR * mix( vec3( 1.0 ), vec3( 1.0, 1.03, 1.22 ), clamp( ( 0.5 - gR ) * 4.6, 0.0, 1.0 ) );
  float gIn = step( 0.0, gUv.x ) * step( gUv.x, 1.0 ) * step( 0.0, gUv.y ) * step( gUv.y, 1.0 );
  diffuseColor.rgb *= mix( vec3( 1.0 ), gM * 2.0, gIn );
  if ( abs( vLay - 8.0 ) < 0.5 ) diffuseColor.rgb *= mix( vec3( 1.26, 1.2, 1.08 ), vec3( 1.0 ), uNight ); // by day the asphalt is pale and dry, not a grey sheet
  vec3 gGlow = vec3( 1.0, 0.552, 0.231 ) * pow( texture2D( uGndGlow, gUv ).r, 2.2 ) * uGndGlowI * gIn;
  // after the rain: asphalt and setts go dark and take a sheen; where water stands (long soft puddles) they mirror the sky
  float wPud = 0.0; vec3 wMir = vec3( 0.0 );
  if ( uWet > 0.0 && ( abs( vLay - 8.0 ) < 0.5 || abs( vLay - 10.0 ) < 0.5 || abs( vLay - 9.0 ) < 0.5 ) ) {
    float wK = abs( vLay - 8.0 ) < 0.5 ? 1.0 : 0.45;
    wPud = wetPuddle( vHzW.xz ) * uWet * wK;
    diffuseColor.rgb *= 1.0 - 0.32 * uWet - 0.3 * wPud;
    // every lamp mirrored: its image stands on the wet ground between the lamp and the viewer, drawn out long and shaken
    // by the grain of the asphalt, so the pools are read again a few steps further from the camera, cores only
    vec2 wS = vec2( wetN( vHzW.xz * vec2( 3.1, 9.0 ) ) - 0.5, 0.0 ) * 0.3; float wR = 0.0;
    for ( int k = 0; k < 4; k++ ) { float s = 0.55 + float( k ) * 0.62; wR += pow( texture2D( uGndGlow, gUv + ( uHazeF * s + wS * s ) * uGndBox.zw ).r, 5.0 ) * ( 1.0 - 0.2 * float( k ) ); }
    wMir = vec3( 1.0, 0.6, 0.29 ) * wR * uGndGlowI * gIn * wK * uWet * ( 0.4 + 1.1 * wPud );
  }` : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if ( uRelief > 0.0 ) {
    float rk = ${ground ? '0.55 * ' : ''}uRelief * ( 1.0 - smoothstep( 0.02, 0.09, max( length( dFdx( vTUv ) ), length( dFdy( vTUv ) ) ) ) ); // far away the relief is under a pixel
    vec3 dpx = dFdx( vViewPosition ), dpy = dFdy( vViewPosition ); // -view position
    vec2 dux = dFdx( vTUv ), duy = dFdy( vTUv );
    vec3 p1 = cross( dpy, normal ), p0 = cross( normal, dpx );
    vec3 tT = p1 * dux.x + p0 * duy.x, tB = p1 * dux.y + p0 * duy.y;
    float det = max( dot( tT, tT ), dot( tB, tB ) );
    float sc = det > 0.0 ? inversesqrt( det ) : 0.0;
    vec2 nm = ( tD.xy * 2.0 - 1.0 ) * vec2( 1.0, -1.0 ) * rk;
    normal = normalize( normal - ( tT * nm.x + tB * nm.y ) * sc );
  }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += tLit * uGlowI;
  {
    vec3 wNv = inverseTransformDirection( normal, viewMatrix );
    vec3 vD = normalize( cameraPosition - vHzW );
    // a soft sheen from the sun or the moon (glazed tiles, slates, wet stone), and the sky in dark glass
    float nh = max( dot( wNv, normalize( uKeyDir + vD ) ), 0.0 );
    totalEmissiveRadiance += uKeyC * ( pow( nh, 22.0 ) * tGloss * 0.34 + pow( nh, 60.0 ) * tGlass * 0.6 ) * vAo;
    ${ground ? `totalEmissiveRadiance += gGlow * ( diffuseColor.rgb * 5.0 + ( 0.02 + 0.13 * tGloss + 0.2 * wPud ) );
    if ( uWet > 0.0 ) totalEmissiveRadiance += uSkyR * ( 0.03 * uWet + 0.2 * wPud ) * ( 0.75 + 0.5 * tGloss ) + wMir;` : `// street lamps wash the lower walls at night, warmest at the pavement
    totalEmissiveRadiance += diffuseColor.rgb * uStreetL * uNight * exp( - max( vHzW.y, 0.0 ) * 1.7 ) * ( 1.0 - 0.7 * abs( wNv.y ) ) * 0.85;`}
  }`)
      .replace('#include <fog_fragment>', hazeFrag(range));
  };
  return mat;
}

// ---------- leaves ----------
// Crowns are clumps of leaf cut-outs (town-green.js) lit as one soft volume: normals point out of the crown, light
// wraps round it and shines a little through its edge. The cut-out keeps its coverage in the mipmaps.
let leafTex = null;
export function leafTexture() {
  if (leafTex) return leafTex;
  const px = new Uint8Array([120, 120, 120, 255]);
  if (typeof Image === 'undefined') { leafTex = new THREE.DataTexture(px, 1, 1); leafTex.needsUpdate = true; return leafTex; }
  leafTex = new THREE.Texture();
  leafTex.colorSpace = THREE.SRGBColorSpace;
  leafTex.anisotropy = 4;
  leafTex.flipY = false;
  leafTex.premultiplyAlpha = false;
  const im = new Image();
  im.onload = () => { leafTex.image = im; leafTex.needsUpdate = true; };
  im.src = new URL('./assets/town/leaves.webp', import.meta.url).href;
  return leafTex;
}
export function leafMaterial({ range = 'R' } = {}) {
  const mat = new THREE.MeshLambertMaterial({ map: leafTexture(), alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true, shadowSide: THREE.DoubleSide });
  mat.alphaToCoverage = true;
  mat.customProgramCacheKey = () => `leaf${range}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHzW; uniform float uFootD; uniform vec2 uHazeF; varying vec3 vLN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
{ ${HAZE_VERT} vec3 ln = normal;
  #ifdef USE_INSTANCING
  ln = mat3( instanceMatrix ) * ln;
  #endif
  vLN = ln; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vHzW; varying vec3 vLN; uniform float uHard; uniform vec3 uAlb; uniform vec3 uKeyDir; uniform vec3 uKeyC; uniform float uNight; uniform vec3 uStreetL;
${HAZE_PARS}`)
      .replace('#include <map_fragment>', `vec4 lfT = texture2D( map, vMapUv );
  vec2 lfD = vMapUv * 512.0; float lfL = max( 0.0, 0.5 * log2( max( dot( dFdx( lfD ), dFdx( lfD ) ), dot( dFdy( lfD ), dFdy( lfD ) ) ) ) );
  diffuseColor.a = lfT.a * ( 1.0 + lfL * 0.28 );
  float lfF = step( 0.5, vMapUv.x ) * step( 0.5, vMapUv.y ) * smoothstep( 0.86, 0.95, lfT.b );`)
      .replace('#include <color_fragment>', `vec3 lfC = mix( vec3( 0.36 ), lfT.rgb, 0.62 ) * 1.75 * vColor.rgb;
  diffuseColor.rgb = mix( lfC, vec3( 0.95, 0.8, 0.82 ), lfF ) * uAlb;`)
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  { vec3 wn = normalize( vLN ); float nl = dot( wn, uKeyDir );
    float wrap = max( 0.0, ( nl + 0.55 ) / 1.55 ) - max( 0.0, nl );
    vec3 vD = normalize( cameraPosition - vHzW );
    float thru = pow( max( 0.0, dot( vD, -normalize( uKeyDir - wn * 0.4 ) ) ), 2.0 );
    totalEmissiveRadiance += diffuseColor.rgb * uKeyC * ( wrap * 0.3 + thru * 0.35 * vec3( 1.1, 1.05, 0.5 ) );
    totalEmissiveRadiance += diffuseColor.rgb * uStreetL * uNight * exp( - max( vHzW.y, 0.0 ) * 1.7 ) * 0.26; }`)
      .replace('#include <fog_fragment>', `${hazeFrag(range)}
  if ( uHard > 0.5 ) { if ( gl_FragColor.a < 0.5 ) discard; gl_FragColor.a = 1.0; }`); // straight onto the page's canvas (Low) a part-covered edge would let the page shine through
  };
  return mat;
}

// ---------- the two times of day ----------
const DAY_KEY = new THREE.Vector3(-9.5, 12.8, 6).normalize();
export function townTheme(mode) {
  const n = mode !== 'day';
  U.uNight.value = n ? 1 : 0;
  U.uAlb.value.setRGB(...(n ? [0.5, 0.54, 0.64] : [0.98, 0.97, 0.95])); // round 12: blue-teal in the dark, not violet
  U.uWet.value = n ? 1 : 0;
  U.uKeyDir.value.copy(DAY_KEY);
  U.uKeyC.value.set(n ? '#a9b3ec' : '#fff1d6').multiplyScalar(n ? 0.36 : 0.86);
  U.uSkyC.value.set(n ? '#6078b4' : '#bcd6ee');
}
