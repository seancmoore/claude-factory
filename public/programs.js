// Fewer shaders, same picture. A graphics driver (Direct3D on every Windows laptop) builds each different shader again on
// every visit, 0.7 s of processor time for a lit one, and three.js makes a new one for every combination of features a
// material has. Most of those combinations only say "no map" or "no vertex colours", which a white map and white colours
// say as well. So materials that differ in nothing else are given the same features here, once, before the first link.

import * as THREE from './vendor/three.module.js';

let whiteMap = null;
export function white() {
  if (!whiteMap) { whiteMap = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); whiteMap.colorSpace = THREE.SRGBColorSpace; whiteMap.needsUpdate = true; }
  return whiteMap;
}

// Vertex colours that change nothing, on a geometry that has none.
export function whiten(g) {
  if (g.attributes.color || !g.attributes.position) return;
  g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(g.attributes.position.count * 4).fill(255), 4, true));
  g.userData.white = true;
}
// The same geometry without the colours it has, for a material that leaves them out on purpose.
function plainTwin(g) {
  const t = new THREE.BufferGeometry();
  for (const k of Object.keys(g.attributes)) if (k !== 'color') t.setAttribute(k, g.attributes[k]);
  t.setIndex(g.index); t.groups = g.groups; t.drawRange = g.drawRange; t.boundingBox = g.boundingBox; t.boundingSphere = g.boundingSphere;
  whiten(t);
  return t;
}
// Three-part vertex colours with an alpha of 1.
function withAlpha(g) {
  const c = g.attributes.color;
  if (!c || c.itemSize !== 3) return;
  const a = new Float32Array(c.count * 4);
  for (let i = 0; i < c.count; i++) { a[i * 4] = c.getX(i); a[i * 4 + 1] = c.getY(i); a[i * 4 + 2] = c.getZ(i); a[i * 4 + 3] = 1; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 4));
}

// The room-lit materials without a shader hook of their own (scene3d.js roomLit) under root. Skipped: the crew's, anything
// with relief. Called once for the whole floor; whatever is made later (a letter in the pipes) goes through it before it
// is added, or its first frame waits for a shader of its own. A material that has been here is not built again.
export function shareShaders(root) {
  const use = new Map();
  root.traverse((o) => {
    const m = o.material;
    if (!m || Array.isArray(m) || !o.geometry || !m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) return;
    if (m.customProgramCacheKey() !== m.onBeforeCompile + '|roomlight' || (m.defines && 'CREW_LIT' in m.defines) || m.flatShading || m.normalMap || m.bumpMap || m.aoMap || m.alphaMap || m.metalnessMap || (m.userData.boost && !m.map)) return;
    if (!use.has(m)) use.set(m, []);
    use.get(m).push(o);
  });
  let n = 0;
  for (const [m, list] of use) {
    const been = m.userData.shared; // 'plain': it left its meshes' colours out
    if (!been) m.userData.shared = m.vertexColors ? 'colours' : 'plain';
    for (const o of list) {
      if (m.userData.shared === 'plain' && o.geometry.attributes.color && !o.geometry.userData.white) o.geometry = plainTwin(o.geometry);
      whiten(o.geometry); if (m.transparent) withAlpha(o.geometry);
    }
    if (been) continue;
    // 1, not true: solid things ignore the colours' alpha, and three.js makes another shader for true with four-part colours
    m.vertexColors = m.transparent ? true : 1;
    m.defaultAttributeValues = { color: [1, 1, 1] }; // a mesh that gets this material later
    if (m.emissiveMap) { if (!m.roughnessMap) m.map = m.map || white(); }
    else if (m.map || m.roughnessMap) { m.map = m.map || white(); m.roughnessMap = m.roughnessMap || white(); }
    m.needsUpdate = true;
    n++;
  }
  return n;
}
