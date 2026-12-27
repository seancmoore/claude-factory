// Hero furniture for the warm rooms (Office, Archive, Lobby, Crew Desks, Planning), visual round 3.
//
// The props live in assets/models/interior.glb: one named node per prop, modelled at real size in meters (1 floor px
// = 1 cm), origin on the floor at the centre of its PROPS footprint (sim.js), front toward +z (south, the camera).
// Every vertex carries COLOR_0 = palette tint x baked ambient occlusion. Materials are named by role, and this file
// maps each name onto one shared scene material, so all props of a role merge into one draw call (mergeStatic):
//
//   furniture, furnitureHi, metal   the scene's themed colours (Scene3D.tm), kept in step with the theme by sync()
//   accent / gloss                  plain matte / satin paint, colour from the vertex tint
//   screen                          small device screens (printer, kiosk), a soft cool glow
//   wood                            fine grain wood (textures.js 'woodFine', never the floor planks), theme wood colour
//   fabric                          woven fabric maps, colour from the vertex tint
//   glass                           the water cooler bottle
//
// Polish round 3 (WS4): the six untextured roles (the first three lines) share ONE material, roleMaterial(): each
// vertex carries its role index in uv.x (these roles sample no texture) and the shader looks up the role's colour,
// roughness, metalness, emissive and an unlit switch in small uniform arrays. So every prop of those roles merges into
// one draw (four less on the floor). The themed roles used to sample the near-flat satin / brushed maps; their mean
// is folded into the role colour and roughness (ROLE_MAP_MEAN), so the picture does not change.
//
// loadInterior() lazy-imports GLTFLoader (like city.js), loads the file once and returns a library:
// Map(name -> [{ geometry, mat }]) with plain float attributes (EXT_meshopt_compression decoded by the vendored
// meshopt_decoder, KHR_mesh_quantization undone, node transforms baked,
// UVs back in meters),
// so scene3d.js can place copies and mergeStatic() can bake them. If the file fails to load it resolves to null and
// scene3d.js keeps its built-in furniture.

import * as THREE from './vendor/three.module.js';
import * as TX from './textures.js';

const MODEL_URL = new URL('./assets/models/interior.glb', import.meta.url).href;
const UV_SPAN = 8; // texture coordinates are meters, stored as uv / UV_SPAN + 0.5 so they quantize to 16 bits
let libPromise = null;

export function loadInterior() {
  if (!libPromise) {
    libPromise = Promise.all([import('./vendor/addons/loaders/GLTFLoader.js'), import('./vendor/addons/libs/meshopt_decoder.module.js')])
      .then(([{ GLTFLoader }, { MeshoptDecoder }]) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(MODEL_URL))
      .then((gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const lib = new Map();
        for (const root of gltf.scene.children) {
          const parts = [];
          root.traverse((o) => { if (o.isMesh) { const mat = o.material.name || 'furniture'; parts.push({ geometry: plain(o.geometry, o.matrixWorld, mat), mat }); } });
          lib.set(root.name, parts);
          for (const p of parts) p.geometry.userData.prop = root.name;
        }
        return lib;
      })
      .catch((e) => { console.warn('interior.glb unavailable, using the built-in furniture', e); return null; });
  }
  return libPromise;
}

// Float copy of a (possibly quantized) geometry with its node transform baked in; COLOR_0 trimmed to rgb.
function plain(src, matrix, mat) {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const size = name === 'color' ? 3 : a.itemSize, arr = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let j = 0; j < size; j++) arr[i * size + j] = a.getComponent(i, j);
    if (name === 'uv') for (let i = 0; i < arr.length; i++) arr[i] = (arr[i] - 0.5) * UV_SPAN; // stored as meters / 8 + 0.5
    g.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  // plain paints carry no UVs in the file; mergeStatic() wants every mesh to have them
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (src.index) g.setIndex(Array.from(src.index.array));
  g.applyMatrix4(matrix);
  if (!g.attributes.color || mat === 'screen') {
    const c = new Float32Array(g.attributes.position.count * 3).fill(1); // the screen colour is the role's alone
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  // role material: the role index rides in uv.x (see roleMaterial)
  const ri = INTERIOR_ROLES.indexOf(mat);
  if (ri >= 0) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, ri, 0); }
  g.computeBoundingSphere();
  return g;
}

// ---------- one material for many roles (polish round 3, WS4; stations.js uses it too) ----------
// roleMaterial(n) -> a MeshStandardMaterial (vertexColors on) whose fragment shader reads the role index from uv.x
// (geometry of these roles samples no texture) and takes, per role: colour (x vertex colour), roughness, metalness,
// emissive radiance, and unlit (1 = the vertex colour as is, like a MeshBasicMaterial). m.userData.roles holds the
// uniform arrays: col[i] (Color, linear), rm[i] (Vector2 roughness, metalness), em[i] (Color), unlit[i] (0..1).
// Another onBeforeCompile (scene3d.js roomLit) may wrap this one; it runs first either way.
const ROLES_MAX = 6; // every role material has this many: one shader for the interior's and the stations'
export function roleMaterial(n, name = 'roles') {
  n = Math.max(n, ROLES_MAX);
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const u = {
    uRoleCol: { value: Array.from({ length: n }, () => new THREE.Color(1, 1, 1)) },
    uRoleRM: { value: Array.from({ length: n }, () => new THREE.Vector2(0.8, 0)) },
    uRoleEm: { value: Array.from({ length: n }, () => new THREE.Color(0, 0, 0)) },
    uRoleUnlit: { value: new Array(n).fill(0) },
  };
  m.userData.roles = { col: u.uRoleCol.value, rm: u.uRoleRM.value, em: u.uRoleEm.value, unlit: u.uRoleUnlit.value, n };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nflat varying int vRole;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRole = int( uv.x + 0.5 );');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      flat varying int vRole;
      uniform vec3 uRoleCol[ ${n} ]; uniform vec2 uRoleRM[ ${n} ]; uniform vec3 uRoleEm[ ${n} ]; uniform float uRoleUnlit[ ${n} ];`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= uRoleCol[ vRole ];')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = uRoleRM[ vRole ].x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = uRoleRM[ vRole ].y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uRoleEm[ vRole ];')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix( outgoingLight, diffuseColor.rgb, uRoleUnlit[ vRole ] );\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'roles' + n;
  m.name = name;
  return m;
}
// Mean of the procedural maps the themed roles used to sample (textures.js satin / brushed: colour in linear light,
// roughness as stored), folded into the role colour and roughness.
const ROLE_MAP_MEAN = { furniture: [0.839, 0.91], furnitureHi: [0.839, 0.91], metal: [0.807, 0.745] };
const INTERIOR_ROLES = ['furniture', 'furnitureHi', 'metal', 'accent', 'gloss', 'screen'];
const ROLE_PLAIN = { accent: [0.74, 0], gloss: [0.34, 0], screen: [0.25, 0] };

// One shared material per role, built against a Scene3D (scene.tm(key) gives its themed materials).
export class InteriorMaterials {
  constructor(scene) {
    this.scene = scene;
    this.m = {};
  }
  get(name) {
    if (INTERIOR_ROLES.includes(name)) return this.roles();
    if (this.m[name]) return this.m[name];
    let m;
    if (name === 'wood') {
      let a = TX.assetMaps ? TX.assetMaps('woodFine', 2.2) : {};
      if (!a.map) a = TX.assetMaps('wood', 3);
      m = new THREE.MeshStandardMaterial({ vertexColors: true, map: a.map || null, normalMap: a.normalMap || null, roughnessMap: a.roughnessMap || null, roughness: 0.72 });
      if (m.normalMap) m.normalScale = new THREE.Vector2(0.35, 0.35);
      m.userData.themed = 'wood';
    } else if (name === 'fabric') {
      const a = TX.assetMaps('fabric', 7);
      m = new THREE.MeshStandardMaterial({ vertexColors: true, map: a.map || null, normalMap: a.normalMap || null, roughnessMap: a.roughnessMap || null, roughness: 1 });
      if (m.normalMap) m.normalScale = new THREE.Vector2(0.5, 0.5);
    } else if (name === 'glass') {
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, transparent: true, opacity: 0.62, depthWrite: false });
    } else {
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0 });
    }
    m.name = 'interior-' + name;
    this.m[name] = m;
    return m;
  }
  // The role material of furniture / furnitureHi / metal / accent / gloss / screen. The themed roles keep the
  // roughness and metalness their themed material had when the floor was built (as the separate materials did).
  roles() {
    if (this.m.roles) return this.m.roles;
    const m = roleMaterial(INTERIOR_ROLES.length, 'interior-roles'), R = m.userData.roles;
    INTERIOR_ROLES.forEach((k, i) => {
      if (ROLE_MAP_MEAN[k]) { const t = this.scene.tm(k); R.rm[i].set(t.roughness * ROLE_MAP_MEAN[k][1], t.metalness); } else R.rm[i].set(...ROLE_PLAIN[k]);
    });
    R.col[INTERIOR_ROLES.indexOf('screen')].set('#141826');
    this.m.roles = m;
    this.syncRoles(null);
    return m;
  }
  syncRoles(T) {
    const m = this.m.roles;
    if (!m) return;
    const R = m.userData.roles;
    for (const k of Object.keys(ROLE_MAP_MEAN)) R.col[INTERIOR_ROLES.indexOf(k)].copy(this.scene.tm(k).color).multiplyScalar(ROLE_MAP_MEAN[k][0]);
    R.em[INTERIOR_ROLES.indexOf('screen')].set('#6f8fc0').multiplyScalar(T && T.lampI < 1 ? 0.06 : 0.14);
  }
  // Follow the themed materials after Scene3D.applyTheme() has recoloured them.
  sync(T) {
    for (const m of Object.values(this.m)) {
      const k = m.userData.themed;
      if (k) {
        const t = this.scene.tm(k);
        m.color.copy(t.color);
        if (k === 'wood') m.color.multiplyScalar(1.4); // furniture wood reads lighter than the floors it stands on else { m.roughness = t.roughness; m.metalness = t.metalness; }
      }
    }
    this.syncRoles(T);
  }
}
