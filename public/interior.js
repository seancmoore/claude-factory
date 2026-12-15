// Hero furniture for the warm rooms (Office, Archive, Lobby, Crew Desks, Planning), visual round 3.
//
// The props live in assets/models/interior.glb: one named node per prop, modelled at real size in meters (1 floor px
// = 1 cm), origin on the floor at the centre of its PROPS footprint (sim.js), front toward +z (south, the camera).
// Every vertex carries COLOR_0 = palette tint x baked ambient occlusion. Materials are named by role, and this file
// maps each name onto one shared scene material, so all props of a role merge into one draw call (mergeStatic):
//
//   furniture, furnitureHi, metal   the scene's themed materials (Scene3D.tm), copied with vertexColors on and kept in
//                                   step with the theme by sync()
//   wood                            fine grain wood (textures.js 'woodFine', never the floor planks), theme wood colour
//   fabric                          woven fabric maps, colour from the vertex tint
//   accent / gloss                  plain matte / satin paint, colour from the vertex tint
//   glass                           the water cooler bottle
//   screen                          small device screens (printer, kiosk), a soft cool glow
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
          root.traverse((o) => { if (o.isMesh) parts.push({ geometry: plain(o.geometry, o.matrixWorld), mat: o.material.name || 'furniture' }); });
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
function plain(src, matrix) {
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
  if (!g.attributes.color) {
    const c = new Float32Array(g.attributes.position.count * 3).fill(1);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  g.computeBoundingSphere();
  return g;
}

// One shared material per role, built against a Scene3D (scene.tm(key) gives its themed materials).
export class InteriorMaterials {
  constructor(scene) {
    this.scene = scene;
    this.m = {};
  }
  get(name) {
    if (this.m[name]) return this.m[name];
    const tm = (k) => this.scene.tm(k);
    let m;
    if (name === 'furniture' || name === 'furnitureHi' || name === 'metal') {
      const t = tm(name);
      m = new THREE.MeshStandardMaterial({ vertexColors: true, map: t.map, roughnessMap: t.roughnessMap, roughness: t.roughness, metalness: t.metalness });
      m.userData.themed = name;
    } else if (name === 'wood') {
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
    } else if (name === 'screen') {
      m = new THREE.MeshStandardMaterial({ color: '#141826', roughness: 0.25, emissive: '#6f8fc0', emissiveIntensity: 0.14 });
    } else {
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: name === 'gloss' ? 0.34 : 0.74, metalness: 0 });
    }
    m.name = 'interior-' + name;
    this.m[name] = m;
    return m;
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
      if (m.name === 'interior-screen') m.emissiveIntensity = T && T.lampI < 1 ? 0.06 : 0.14;
    }
  }
}
