// flat(geo) -> a plain copy without an index, to be moved into place and merged. The builders make a few thousand of
// them. Not geo.clone(): three.js builds the shape with its default sizes first (a whole rounded box), throws that away
// and then copies every array twice.
import { BufferGeometry, BufferAttribute } from './vendor/three.module.js';

export function flat(geo) {
  const idx = geo.index && geo.index.array, out = new BufferGeometry();
  for (const name in geo.attributes) {
    const a = geo.attributes[name], src = a.array, k = a.itemSize;
    if (a.isInterleavedBufferAttribute) return idx ? geo.toNonIndexed() : geo.clone();
    let to;
    if (!idx) to = src.slice();
    else {
      const n = idx.length;
      to = new src.constructor(n * k);
      if (k === 3) for (let i = 0, o = 0; i < n; i++) { const s = idx[i] * 3; to[o++] = src[s]; to[o++] = src[s + 1]; to[o++] = src[s + 2]; }
      else for (let i = 0, o = 0; i < n; i++) for (let s = idx[i] * k, e = s + k; s < e;) to[o++] = src[s++];
    }
    out.setAttribute(name, new BufferAttribute(to, k, a.normalized));
  }
  return out;
}
