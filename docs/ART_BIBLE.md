# Claude Factory art bible

Written by the art director in visual round 1 (2026-12-14). Every later round follows it. If you need to break a
rule, change this file in the same round and say why in one line under "Changes" at the bottom.

## 1. The one-line pitch

**A lit miniature at blue hour.** The factory is a handmade tabletop diorama seen from above at dusk: soft clay
and painted-wood surfaces, rounded edges everywhere, warm lamplight pooling inside each room, a cool indigo city
outside going quiet. Think Townscaper, Mini Motorways, Monument Valley 2, Animal Crossing interiors, and the
tilt-shift look of a model railway photographed at night. Cute, calm, expensive. Never sci-fi, never gritty,
never photoreal, never "programmer boxes".

## 2. Pillars (in priority order)

1. **Readability first.** At the default camera every worker, station and room name is legible at 1600 x 1000. The
   eye lands on the axolotls, then the rooms, then the city. The city is set dressing and must never compete.
2. **Warm inside, cool outside.** Interiors are lit by warm tungsten (2700 K feel, `#ffc98a`); the exterior is lit by
   cool sky fill (`#8f9ad8`). This temperature split is the single most important lighting idea. It is what makes the
   rooms glow like little lanterns.
3. **Soft and rounded.** No razor edges on anything the camera gets close to. Every box a worker can stand next to has a
   bevel (RoundedBoxGeometry, radius 2 to 6 percent of its smallest side) or a chamfer. Walls have a rounded cap.
4. **Matte, tactile materials.** Roughness 0.55 to 0.9 for almost everything. Gloss only on screens, glass, water,
   metal trim and the axolotls' eyes. No visible procedural noise "streaks"; if a texture reads as noise from the
   default camera, remove it.
5. **One gold.** Gold `#e2bd6a` (day `#b8902f`) means "you can click this" or "this is the Foreman". It is not a
   decoration colour for furniture, lamps, roads or trim. Lamp light is warm amber, not gold UI.

## 3. Palette

Night (default) and day are the same scene with different light. Base colours are chosen in linear-aware sRGB
and must read correctly *after* tone mapping; check pixels, not hex.

| role | night | day | notes |
|---|---|---|---|
| sky / page bg | `#191630` to `#2a2550` gradient | `#c9d3e0` to `#eef1f5` | gradient background or HDRI, never flat black void at the edges |
| ground (streets, lot) | `#24222f` | `#c8bfae` | slightly warmer than the sky |
| factory slab / aisle | `#2f2b3c` / `#3b3548` | `#d8cfbf` / `#cbc1ae` | |
| interior floors | per-room tint at 20 to 30 % over a warm neutral `#d9cbb8` (night shows warm because of the lamps) | same | rooms keep their identity colour (Archive blue, Radio violet, Engine mint, Planning peach, Assembly rose) but desaturated, never candy |
| walls | `#b8b0c8` body, `#e8e2f0` cap | `#efe8dc` body, `#fbf7ef` cap | walls are cream plaster lit warm from inside |
| wood | `#9a6e4b` | `#b88d63` | one wood for the whole building |
| furniture body | `#7a7390` | `#cfc4b0` | |
| foliage | `#3f6a5a` (teal-leaning green) | `#6f9a6a` | never `#2e8b2e`-style saturated grass |
| grass | `#34503f` | `#8fb27a` | dusty, low saturation |
| water | `#1a2744`, specular streaks from lamps | `#4f7fa8` | |
| lamplight | `#ffc98a` | `#fff1d6` | |
| sky fill | `#8f9ad8` | `#f4f7ff` | |
| UI gold | `#e2bd6a` | `#b8902f` | interactive only |
| status | running gold, waiting green `#8ee6a8`, done blue `#8fb3ff`, failed red `#ff8a80` | | shared with `STATUS_COLORS` |

Saturation ceiling: no surface (excluding status lights, screens and axolotl skins) above HSL saturation 55 %.

## 4. Light and grade

- **Tone mapping:** `THREE.AgXToneMapping` or `NeutralToneMapping` (pick by pixels; ACES crushes the purples and
  oversaturates the warm lamps). Output colour space sRGB.
- **Environment:** a real HDRI from Poly Haven (CC0) for reflections and soft fill, prefiltered with PMREM, low
  intensity (0.2 to 0.5). Night: a dusk or night sky HDRI; day: an overcast or soft sunny sky. 1k `.hdr` max, or a
  tone-mapped 1k jpg equirect if size matters. Not drawn as the background unless it reads as a soft gradient.
- **Key light:** one shadow-casting directional "moon/sun" from the south-west at about 50 degrees elevation, soft
  shadows (PCFSoft or VSM, shadow radius 3 to 6), shadow map covering only the focused building (tight frustum =
  sharp, cheap shadows).
- **Room lamps:** each room has its own warm pool. Fake it cheaply: emissive shade + additive light-cookie decal on
  the floor + at most 4 real point/spot lights total, chosen by the camera. Never a big flat grey disc.
- **Ambient occlusion is required.** Either a post AO pass (GTAO/SAO/N8AO) on high quality, or baked contact-shadow
  decals under every prop and every axolotl (soft radial blob, multiply). Objects must look like they sit *on* the
  floor.
- **Post stack (high quality only):** render -> AO -> soft bloom (threshold high, only emissives, lamps and screens
  bloom) -> colour grade (lift shadows toward `#1f1a3a`, warm the highlights, slight vignette 0.15) -> output.
  Block view adds a gentle tilt-shift blur at the top and bottom thirds. Low quality: no post, same palette.
- **Fog:** distance fog in the sky colour so the city fades into the dusk; the edge of the world must never be a
  hard line against black.

## 5. Shape language

- Proportions are chunky and toy-like: thick walls (cap visibly rounded), fat desk tops, short stubby lamp posts.
- Hero props per station (one recognisable silhouette per room, readable at default zoom):
  Archive = tall bookshelves with coloured spines and a rolling ladder; Radio Room = satellite dish; Engine Room = boiler
  with pipes and gauges; Switchboard = patch-cord wall; Planning = round table and whiteboard; Assembly = conveyor;
  Shipping = roller door and truck; Foreman = big desk, rug, plants; Crew Desks = a row of tidy desks with monitors.
- Furniture never changes footprint or position without updating `PROPS` in `public/sim.js` and its tests.
- Lamps: small pendant or wall sconce scale. No oversized curved desk-lamp arms over whole rooms.
- City: low, rounded, simplified buildings with lit windows in a few warm and cool tints; trees are rounded
  stylised canopies (2 to 3 overlapping blobs, flat-shaded or soft gradient), not dark spheres.

## 6. Characters

- Axolotls are the stars: soft subsurface-looking skin (MeshPhysical sheen + slight transmission look via emissive
  rim), big glossy eyes, blush, gills with a gradient. Each worker has a distinct silhouette via hat.
- Every axolotl gets a soft contact shadow and a faint rim light so it pops off any floor colour.
- Scale: at the default camera an axolotl is at least 22 px tall at 1600 x 1000.

## 7. UI chrome (HTML overlay)

- All-sans (Inter / Segoe UI Variable). Serif only for the "Claude Factory" wordmark.
- Labels and chips: rounded 999 px pills, translucent dark glass (`rgba(20,18,38,0.72)` + backdrop blur 8 px) at night,
  warm white glass in day. Small (11 to 12 px), never overlapping each other more than one row.
- No em dashes in any copy. Clock times 12-hour.

## 8. Assets and licences

- Allowed sources: Poly Haven (CC0), ambientCG (CC0), Kenney (CC0), Quaternius (CC0), KayKit (CC0), Google Fonts (OFL),
  three.js examples addons (MIT, vendored at r187). CC-BY only with attribution in `docs/ASSETS.md`.
- Every added file is listed in `docs/ASSETS.md` with source URL, author, licence and what changed.
- Files live under `public/assets/<area>/` (`env/`, `tex/`, `models/`, `fonts/`). Models as optimised GLB (merged,
  quantised, no embedded textures over 512 px), textures as webp or jpg at 512 px (1k only for HDRI and hero floors).
- Budget for the whole 10-round effort: under 30 MB added. Per round: under 8 MB.
- Vendored three.js addons go in `public/vendor/addons/<folder>/` with their bare `'three'` import rewritten to a
  relative path to `public/vendor/three.module.js` (no import map, no build step).

## 9. Performance contract

- The Intel Iris Xe laptop is the target. At the default camera with rush hour (11+ workers), high quality must hold
  at least the pre-round fps in the screenshot harness (round 1 baseline: about 20 fps on the 01 shot, 30 to 36 fps in
  block view, 380 draw calls, 290k triangles). Do not raise draw calls more than 25 % in a round.
- Every post effect and every heavy asset has a low-quality fallback; the auto quality drop must still work.

## 10. How we judge

On rendered pixels from `cf-tools/shoot.mjs` at 1600 x 1000, night first, then day. A round is done
when, side by side with the previous round's shots, the frame is plainly more beautiful at a glance, nothing is
harder to read, and tests are green.

## Changes

- 2026-12-14 round 1: first version.
