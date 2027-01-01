# Lotlworks art bible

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
| sky | `#100d20` top to `#191630`, `#2a2448` near the horizon, peach glow `rgba(255,176,128,0.24)` on it | painted (polish round 7): clear blue `#74a9da` high up paling to `#d7e4ee` at the horizon, small fair-weather clouds, misty hills with villages | painted backdrop (`skyline.js`), never flat black void at the edges |
| haze (fog) | `#262046` | `#aebfd2` blue-grey | the colour the town and the backdrop dissolve into; by day it must never match the ground cream |
| ground (streets, lot) | `#22202c` (polish round 1; was `#24222f`) | `#c8bfae` | slightly warmer than the sky |
| factory slab / aisle | `#2f2b3c` / `#3b3548` | `#d8cfbf` / `#cbc1ae` | |
| interior floors | per-room tint at 20 to 30 % over a warm neutral `#d9cbb8` (night shows warm because of the lamps) | same | rooms keep their identity colour (Archive blue, Radio violet, Engine mint, Planning peach, Assembly rose) but desaturated, never candy |
| walls | `#b8b0c8` body, `#e8e2f0` cap | `#efe8dc` body, `#fbf7ef` cap | walls are cream plaster lit warm from inside |
| wood | `#9a6e4b` | `#b88d63` | one wood for the whole building |
| furniture body | `#7a7390` | `#cfc4b0` | |
| foliage | `#3f6a5a` (teal-leaning green) | `#6f9a6a` | never `#2e8b2e`-style saturated grass |
| grass | `#34503f` | `#8fb27a` | dusty, low saturation |
| water | `#1a2744`, specular streaks from lamps | `#4f7fa8` | |
| lamplight | `#ffc98a` | `#fff1d6` | |
| sky fill | `#93a0dc` | `#e4ecf8` | hemisphere light; night lifted a touch in round 4 so street level separates from the asphalt |
| UI gold | `#e2bd6a` | `#b8902f` | interactive only |
| status | running gold, waiting green `#8ee6a8`, done blue `#8fb3ff`, failed red `#ff8a80` | | shared with `STATUS_COLORS` |

Saturation ceiling: no surface (excluding status lights, screens and axolotl skins) above HSL saturation 55 %.

## 4. Light and grade

- **Tone mapping:** `THREE.AgXToneMapping` or `NeutralToneMapping` (pick by pixels; ACES crushes the purples and
  oversaturates the warm lamps). Output colour space sRGB.
- **Environment:** a real HDRI from Poly Haven (CC0) for reflections and soft fill, prefiltered with PMREM, low
  intensity (0.2 to 0.5). Night: Kloppenheim 02 (night sky); day: Kloofendal 48d partly cloudy (a sunny puresky).
  1k `.hdr` max, or a tone-mapped 1k jpg equirect if size matters. The visible sky is the painted backdrop (section
  4a), never the env map itself.
- **Key light:** one shadow-casting directional "moon/sun" from the west-south-west at about 47 degrees elevation
  (shadows fall east, to the right of the north-looking cameras, where they read), soft shadows (PCF, radius 2.5).
  The shadow map covers the focused building (tight frustum = sharp, cheap shadows), or in block view the whole
  block with the closed shells, park trees and infill blocks casting (same map, softer). Nothing that moves casts, so
  the map is redrawn only when something changes. Day is a sunny afternoon: sun `#fff1d6` at 2.7, hemisphere 0.7,
  exposure tuned so the block view's mean luminance lands near 140 to 165.
- **Room lamps:** each room has its own warm pool. Fake it cheaply: emissive shade + additive light-cookie decal on
  the floor + at most 4 real point/spot lights total, chosen by the camera. Never a big flat grey disc.
- **Ambient occlusion is required.** Either a post AO pass (GTAO/SAO/N8AO) on high quality, or baked contact-shadow
  decals under every prop and every axolotl (soft radial blob, multiply). Objects must look like they sit *on* the
  floor.
- **Post stack (high quality only):** render -> AO -> soft bloom (threshold high, only emissives, lamps and screens
  bloom; the glow recipe and its targets are in section 4c) -> colour grade (lift shadows toward `#1f1a3a`, warm the highlights, slight vignette 0.15) -> output.
  Night numbers since polish round 2: lift 0.12, contrast 1.2 about a pivot of 0.42, saturation 1.12, bloom strength
  0.4 / radius 0.45 / threshold 1.0, hemisphere 0.5 (ground `#17142a`, sky `#8e9ad8`), room lamps 4.3, slab `#463d52`,
  walkway `#5c5066`; AgX stays. The floor camera is a composed diorama of the whole building at 32 degrees of yaw and
  49 to 55 degrees above the floor, every room label kept 24 px inside the panel.
  Block view adds a gentle tilt-shift (section 4a). Bloom threshold 0.9 at night: lamps, headlights and lit windows
  glow, the far city does not haze over. Any NaN or overflowed pixel is dropped before the bloom. Low quality: no
  post, no tilt-shift, same palette.
- **Fog:** distance fog in the sky colour so the city fades into the dusk; the edge of the world must never be a
  hard line against black.

## 4a. Exterior and the block view (visual round 4)

The block view is **a tilt-shift photo of a model town at blue hour**.

- **Composition:** the three factories fill the panel's width in the lower part of the frame; the top 15 to 20 % (25 %
  on narrow panels, where the controls take two rows) shows the horizon. From the bottom up: the block, the river,
  the far city dissolving into haze, the painted horizon, then real sky. `fit()` searches the camera tilt that puts
  the painted horizon there (`BLOCK_HORIZON`), so the factories keep their size at every aspect.
- **Sky backdrop (`skyline.js`):** a tall open cylinder (radius 62, 96 m high, so no camera sees its top edge). Below
  the painted horizon (1.6 m) it is pure haze, the same colour and the same point in the shader as the city's haze,
  so the 3D ground and town melt into it with no seam. Above: three layers of soft rounded silhouettes (about 1 to 6
  m tall at 60 m, two stepped towers and a spire as landmarks), each dissolving into the haze toward its foot, a few
  lit windows in three warm tints and one cool. Night sky: indigo gradient, a warm peach glow on the horizon, a band
  of clouds (shapes from the CC0 sky photo) lit warm from below, sparse soft stars, one moon low in the north-west.
  Day sky (polish round 7): painted like a model-railway backdrop; its lowest colour is exactly the one the town's ground
  dissolves into (city.js `FOOT.day`), so no line shows between them. The photo read as a storm front over grey slabs.
- **Shell identities (WS1, `shell.js`):** building 1 red-brown brick with cream stone trim, arched windows, a
  sawtooth roof with glowing clerestory glass and a round brick chimney; building 2 pale cream-ochre stucco with
  steel multi-pane windows, a raised monitor roof and a timber water tower; building 3 sage siding with porthole
  vents, three corrugated barrel vaults, a rooftop greenhouse and a solar strip. All share a rounded cream parapet,
  a FACTORY n board, a painted roof numeral, a dock with a striped awning and lanterns, and a status lamp on a mast.
  Brick and corrugation are drawn in the shader and fade out with screen size, so they never shimmer.
- **Street furniture (WS2, `city.js`):** raised rounded sidewalks, soft-edged lane marks, one stubby lantern design,
  street trees in round planters, benches, bus shelters, bollards and hydrants, all merged into one or two draws. It
  never sits on a truck road or a cab lane, never uses the UI gold, and lamps pool warm light with varied size so they
  do not grid up.
- **Far city (WS2):** procedural blocks with 1.4 m streets and a few plazas; storeys climb away from the water (2 to 3
  on the near bank, towers only from the fourth row back); windows lit in pairs at about 15 % in three warm tints and
  one cool, fading to their average when tiny (no speckle). The haze takes the back rows; behind them the painted
  backdrop carries on the silhouette.
- **Tilt-shift (`post.js`, high quality only):** the vendored three.js tilt-shift shaders at half resolution (two
  9-tap passes), their blur spread re-aimed from a focus line to a focus band. The band is the screen extent of the
  three factories (recomputed every frame, so it follows orbit and zoom); blur ramps in over 28 % of the height above
  and below it. Gentle: the factories stay sharp, the sky and far city and the foreground street go soft. It fades in
  with the camera flight into the block and out in 0.35 s when leaving.

## 4b. Blueprint (visual round 6)

The Blueprint view is **an architectural drawing pinned to a drafting table at blue hour**. The page draws the table,
the tape and the sheet's shadow (`style.css` `.sheet2d`); the canvas is the sheet itself. All drawing lives in
`public/blueprint-art.js` (pure canvas functions); `scene2d.js` only decides what goes where and when.

- **Sheets:** night is a cyanotype sheet (`#1d2855` to `#16203f`) printed in cream ink (`232,226,240`, lines at 30
  to 92 %); day is cream vellum (`#f7f2e7` to `#f1e9d8`) in indigo ink (`47,58,107`). Both carry a canvas-made
  paper grain (speckle plus short curled fibres, a 256 px tile per theme, no asset file, drawn at one device pixel
  per grain pixel) and a soft vignette. Never beige mush: the day sheet stays cream with indigo ink.
- **Gold** (`#e2bd6a` / `#b8902f`) only on the Foreman (crown, nameplate, his monitor line) and on the selected
  worker's ring and name pill. The open building in the site plan is outlined in the UI accent (lavender, night
  `#b4a8f4`, day `#6e62b8`; polish round 4), so the site plan shows at most the Foreman's office glyph in gold. Room labels, notes, arrows, hand-off arcs
  and the entry mark are ink.
- **Linework:** walls are poché, a solid paper ring with 45 degree hatch between two ink lines, rounded joints;
  room partitions 14 cm, the outer wall 18 cm. Doors are gaps with jambs, a leaf and a dashed quarter-circle swing
  into the room (double leaves at the street door, a dashed roller door at the dock). Windows are three thin lines
  across the outer wall. The pneumatic tubes are overhead, so they are drawn as hidden lines (long dash, short
  dash). Dimension strings with slash ticks run along the north and west sides, in metres with tabular digits.
  Hairlines never drop below one device pixel (`hw(px, w)`).
- **Rooms:** each has an identity wash at 10 to 18 % (Archive blue, Radio violet, Engine mint, Planning peach,
  Assembly rose; the rest soft neutrals) and an ink floor pattern matching its 3D floor (planks, herringbone,
  terrazzo chips, 30 cm tile, concrete stipple with dashed control joints). Label plates (Inter 600 name, sentence
  case subtitle, area like "12.3 m²") sit just outside the room's wall so workers never cover them.
- **Furniture:** plan symbols at real size inside each `PROPS` footprint (sim.js): bookcases with a tick per spine
  and a rolling ladder on its rail, desks with monitors and stools as hidden lines, the round table with six chairs,
  whiteboard, boiler drum with gauges and pipe runs, server racks, patch panels with drooping cords, conveyors with
  rollers and drums, crates with crossed diagonals, the roller door and the truck outline, the Foreman's desk on an
  oval rug, plants as hand-drawn rosettes. Flat things (rugs, mats, safety lines) may go anywhere.
- **Title block** bottom right, bordered like a real sheet: "Lotlworks" in Fraunces (the only serif), the
  building and sheet ("Building 1 of 3, Floor plan", A-01), a scale bar, a compass rose, the date (no clock time).
  No station key: the room plates carry that.
- **Crew tokens:** a top-down axolotl (head about 37 units wide, three rounded gill stalks a side, pear body, four
  legs, tail fin), morph fill, ink outline, a soft blurred drop shadow, the hat seen from above at three quarters
  size so the eyes show, a small status pip (green at work, blue thinking, peach on a break, red on an error, grey
  otherwise; never gold). At the default fit the head is at least 16 CSS px. The Foreman is 1.42x with the gold
  crown. Tokens in one room are nudged apart for display only (never in the sim) so they overlap by at most a
  quarter of their width; name pills are placed so none overlap, with a hairline leader when one had to move;
  walkers leave a fading dashed trail of footprints about 1.5 m long. Speech is in hand-drawn ink balloons.
- **Site plan (block view):** the block as the 3D block lays it out: building 1 west between two parks, 2 and 3
  east, the cross street, the ring road with zebra crossings, the river and its bridge, truck lanes with loading
  yards, street trees as scalloped canopies. Each roof shows its identity (sawtooth and chimney; monitor roof and
  water tower; barrel vaults, greenhouse and solar strip), a label plate with a numbered circle, status, title and
  crew count, and one glyph per busy room. The open building gets a soft gold ring; hover is ink.
- **Sharpness:** the static drawing is re-rendered for the current zoom and device pixel ratio about 120 ms after
  the camera stops (the cached whole-sheet bitmap is only shown while it moves), and drawn 1:1 on whole device
  pixels. The view keeps DPR 2 unless it runs under 30 fps for 3 s without stalls.

## 4c. Juice and motion (visual round 7)

The floor should feel alive and rewarding without ever getting loud: small, soft, warm moments that read at a glance.
Everything here is decoration on top of the sim (it never changes a walk, a spot or a timing) and every piece is
switched off by `prefers-reduced-motion`.

- **Particles are sprites.** Sparks, dust, steam and confetti are camera-facing soft sprites (round, blurred edge,
  additive or alpha, one instanced draw per kind), never little boxes or spheres. Few and short-lived: a burst is
  under 30 sprites and gone in about a second.
- **Arcs are comet ribbons.** A hand-off (report, sub-hire) flies as a parcel with a tapering ribbon tail that fades
  along its length (a soft gradient, no hard end), in the sender's colour pushed toward cream; it lands with a small
  squash and a puff, never a flash.
- **Story moments** are one beat each, in this order of loudness: hire (spawn pop at the door), report delivered
  (parcel arc into the inbox), shift complete (Foreman cheer, soft glow, toast). Errors are a gentle droop and a
  peach tint, never red flashing.
- **Beacons and smoke.** A closed building's status lamp glows softly (bloom does the halo; the lamp itself stays a
  small sphere); chimney smoke is a few large soft sprites that rise, widen and fade into the haze.
- **Lid lift.** Opening a building lifts its roof and fades it with an ease-in-out over about 0.8 s; the interior
  lights warm up as it opens. Closing reverses it.
- **Bloom targets.** The glow (post.js) keys on the scene times 1.6 against a 0.9 luminance threshold with a 0.2 knee,
  because the emissives peak near 1.0 linear: anything meant to glow (lantern glass, lit windows, clerestories,
  headlights, screens, beacons) should reach at least 0.8 linear luminance at night; lit plaster, floors, the sky
  and the far city must stay under about 0.5, or they haze over. The glow is six levels (half resolution down to
  1/64) summed, the wide levels tinted toward lamp amber `#ffc98a` for halation; screens keep their colour in the
  tight levels. Day: threshold 1.7, so only true highlights glow. Tone mapping stays AgX at night (judged on pixels
  in round 7: Neutral at night is about 25 % darker and pushes the room tints toward candy) and Neutral by day.
- **Event glow.** `post.pulse(hex, strength, seconds)`: a screen-blended wash strongest at the frame edges plus a
  short bloom boost, rising in 0.2 s and decaying. Shift complete is lavender-cream `#e6dcf6` at 0.24 for 2.2 s, a
  failure peach `#f3c0a0` at 0.14. Never white, never gold. The Blueprint and low quality get the same wash in CSS.
- **Chrome motion** (HTML, on top of section 7's rules):
  - Numbers count up over about 300 ms (eased, tabular figures, text only, no reflow); going down snaps.
  - Crew cards slide in from 14 px right with a fade, 40 ms apart when several arrive together. When a worker
    finishes, the tick draws itself on (a stroked path), the card's tool strip fills in green and glows once, and
    the card keeps its place for 1.5 s before it folds into the done list.
  - Feed cards (hires, reports, the answer, saves) enter like sheets: fade, 8 px rise, scale from 0.98, 220 ms. A
    hire joining a group card pops its portrait into the stack.
  - Shift complete: a calm toast with the Foreman's portrait rises from the composer ("Shift done in 1:01 ·
    11 reports · 49 tool calls"), springs in, auto-hides after 5 s, dismissable. Lavender tint, or peach for a
    failure. No gold (the gold rule still holds: only Start shift is a gold button).
  - Building chips: a running dot breathes on one shared 2.4 s clock (re-rendering a chip does not restart it); a
    status change sends one soft ring out of the dot in the status colour.
  - Segmented controls: one pill slides between segments on a soft spring (260 ms), never a jump.
  - Sheets spring in (220 ms, about 4 % overshoot, `--spring`) and fade out in 150 ms.
- **Sound** matches the visuals and stays off by default: the spawn pop, the parcel whoosh with a landing tick, and
  a gentle major 6th arpeggio (C E G A over a low C) for shift complete.

## 4d. The town outside (visual round 11)

This section wins over 4a wherever they differ on what the town is made of.

- **Miniature, not blocks.** Everything outside is a high-end model railway: real massing first (pitched roofs with
  overhanging eaves, dormers, bays, porches, chimneys, stepped gables, shop fronts), then one baked surface on it.
  A plain box with windows drawn on is never acceptable, at any distance.
- **One surface material.** Walls, roofs, paving, lawns and shells sample the same 16-layer texture array
  (`assets/town/color.webp`, `data.webp`). A new surface is a new layer, never a new material or a one-off texture.
  Layers only carry variation: the material divides by each layer's mean, so a tint is the colour seen from afar.
- **Scale.** Bricks, tiles and slabs are laid in metres and stay small. If a single stone reads from the block camera,
  it is too big. On the ground the texture stays at about half strength, so the street never competes with the rooms.
- **Colour.** Twelve house schemes (wall, roof, accent). Two neighbours never share one. Roofs are the loudest colour
  outside, walls and paving are cream, stone and slate. At night colours lose a third of their saturation.
- **Green.** Crowns are leaf cards on a soft volume with normals of the volume, so light wraps round a tree instead of
  sparkling on it. Six species; autumn colour and blossom are accents, about one tree in eight.
- **Ground.** Every surface is a raised pad with a kerb. Heights are fixed steps (road, paving, lawn, path) at least
  1.4 cm apart; the block camera cannot separate less.
- **Painted light.** What is painted over the ground is only light: contact shade, long shadows outside the sun's
  shadow frame, mown stripes, and lamp pools at night. No colour of its own.
- **Night.** Street lamps wash the lower walls and shop fronts spill on the pavement; windows vary in warmth and some
  stay dark. The floor view's paving steps back behind the lit rooms.
- **No shimmer.** Relief fades before its detail is smaller than a pixel; everything else is mipmapped.

### The opening shot (visual round 12)

The block view is composed like the first frame of an animated film, in three planes, and every plane has its own light.

- **Far.** The last ember line of the day, rose to indigo, the moon left of centre and the big wheel right of it. The far
  bank is one soft blue plane; only its lamps, its windows and the wheel are warm.
- **Middle.** The three factories are the brightest and warmest things in the picture: billboards, a lit hall behind the
  roof glass, light falling out of the windows. Nothing outside may be brighter than they are.
- **Near.** Streets are ribbons of lamp light between dark blocks, so the plan of the town reads at night. The park market
  is the small story. The garden at the bottom edge is only a frame: big crowns, a lake, a few strings of bulbs, because
  the tilt-shift blurs it. Never put detail there that has to be read. At night it still needs one bright shape, or the
  strip turns to mud: the lake holds the sky and has a ring of lanterns.
- **Day is after the rain.** Pale dry asphalt, clear blue, crisp shadows. No lamp glows by day.
- **Bulbs are warm white**, one in five peach or pale blue. Never the interface gold.

## 5. Shape language

- Proportions are chunky and toy-like: thick walls (cap visibly rounded), fat desk tops, short stubby lamp posts.
- Hero props per station (one recognisable silhouette per room, readable at default zoom):
  Archive = tall bookshelves with coloured spines and a rolling ladder; Radio Room = satellite dish; Engine Room = boiler
  with pipes and gauges; Switchboard = patch-cord wall; Planning = round table and whiteboard; Assembly = conveyor;
  Shipping = roller door and truck; Foreman = big desk, rug, plants; Crew Desks = a row of tidy desks with monitors.
- Furniture never changes footprint or position without updating `PROPS` in `public/sim.js` and its tests.
- Warm rooms (round 3, `assets/models/interior.glb`): chunky toy furniture, one hero per room readable at the default
  camera. Office: kidney executive desk with a leather inlay (matte, never brass), two rounded monitors and a low
  console, desk lamp, tufted pouf, rounded ticket printer and chute, in-tray, monstera and fiddle-leaf fig, coffee
  machine, two bookshelf credenzas under the windows. Archive: three tall bookcases with chunky frames and varied book
  blocks, a rail with a rolling ladder, a low case, a reading armchair and floor lamp, the reading rug. Crew Desks: six
  matching desks, each with monitor, keyboard, mug, a small plant or lamp and a chair tucked in, plus a water cooler.
  Planning: a smooth round table (72 segments, fine grain, a few things on it), five chairs, a whiteboard on a wheeled
  A-frame, framed cork boards on posts. Lobby: ticket kiosk with a little screen and slot, time clock with a card rack,
  cushioned bench, coat rack, umbrella stand, snake plant.
- Wood scale: furniture uses fine straight grain (`woodFine`); only floors show planks or herringbone.
- Lamps: small pendant or wall sconce scale. No oversized curved desk-lamp arms over whole rooms. A wall sconce's bulb
  sits inside its shade, which opens downward, so the top camera sees a matte shade and never a hot white dot.
- City: low, rounded, simplified buildings with lit windows in a few warm and cool tints; trees are rounded
  stylised canopies (2 to 3 overlapping blobs, flat-shaded or soft gradient), not dark spheres.

## 6. Characters

- **Target:** a vinyl collectible (Pop Mart / Tokidoki line-up, Animal Crossing villager finish) of a leucistic
  axolotl. Original characters only.
- **Head:** wide and flat-topped, about 1.35:1 width to height, a slightly flattened face, a wide gentle smile. Never
  a ball. **Eyes** set wide toward the sides: glossy dark bead, subtle dark-brown iris ring, two catch-lights (upper
  left large, lower right small) so they read at 20 px. Face lines (smile, brows, closed-eye arcs) are matte ink with
  round caps, never glossy.
- **Expressions:** neutral, happy (closed ^ ^ arcs and a wide smile), focus (narrowed eyes, small mouth), sad (inner
  brow ends raised, frown; never angry slits), surprised (round mouth). A blink is the happy arc.
- **Gills:** three thick rounded stalks a side, fanned up and back so they read as a crown from above, each with a
  plump feathery fringe of rounded filaments; body colour at the base to the gill colour at the tips, faint emissive
  glow. No spiky combs.
- **Body:** soft pear, belly lighter than the back; short stubby arms with mitten hands resting forward; four short
  legs with rounded mitten feet and four nub toes (no rakes); a laterally flat tail with a pale fin ridge that shows
  behind the body.
- **Skin:** clean clay with a faint warm subsurface tint and the fresnel rim. Speckles only on spotted morphs (wild,
  copper, melanoid), fine and on the back only. Every other morph is clean pastel; copper and wild are lifted toward
  pastel too (no muddy browns).
- **Uniform:** crew wear soft overalls in the role colour (bib, straps, darker hem, a stitched pocket patch, two cream
  buttons). No badges.
- **Hats:** about 10 % smaller than the head would suggest, matte (roughness 0.6 or more), each with a contrasting
  band or brim edge so it reads from above, tilted back about 12 degrees so the eyes stay visible from the floor
  camera. Hats that wrap the head (visor, flower crown, bucket) are built to fit it. On the floor (polish round 4)
  brimmed hats are drawn at 0.62 of that size, tilted back a further 0.24 rad, and their cloth is toned down (saturation
  and value x 0.9) so the face, not the hat, is the biggest shape; hats listed as keep (the Foreman's crown, the
  Lobby host's tiara) keep their size rules and colours. Hats are a table (one row per hat): a new hat is a new row.
- **Pirate (`opts.pirate`):** a crew build with a fixed outfit: a red coat open at the front with cream facings, a striped
  shirt, a teal sash, and a hook in place of the left hand. The hook is satin steel, never gold (rule 5), thicker and
  brighter on the floor so it reads from above. The skull on the hat is round with big eyes: charming, not scary.
- **Walking:** the body follows the path, but the chest and head turn toward the open side (chest up to 0.3 rad, head
  up to 0.9 rad, chin up a little); walking straight away, the head glances back now and then. Nothing reads the camera.
- **Foreman:** clearly the boss: about 1.3x the body volume, waistcoat with satin lapels over a white shirt, flat
  shaped tie, gold buttons, clipboard, headset, and a crown with five soft rounded points, pearl tips, gem studs and a
  velvet cap filling the inside (never an empty ring from above), worn at a slight angle. Gold is his alone (rule 5).
- Every axolotl gets a soft contact shadow and a faint rim light so it pops off any floor colour.
- Scale: at the default camera an axolotl is at least 22 px tall at 1600 x 1000.
- Cost: about 10.3k triangles and 12 draws a worker at most (the model uses 7 to 9 draws: one skinned mesh for body,
  limbs and tail), the Foreman 1.5x. Judge every change in `lab.html` at night and in day light, and in its close-up
  strip from the floor camera's angle.

## 7. UI chrome (HTML overlay)

The world is the page. The 3D floor fills the window edge to edge; the chrome is a few soft, solid objects that float in
front of it and fold away. Made by the same studio as the diorama: soft, airy, rounded, editorial; one sparing gold.
The shell, its tokens and all sizes live in `public/world.css` (loaded last); the colours it shares with the sheets are in
`public/style.css` (`:root` / `[data-theme]`).

**One thing open per side.** Top: places on the left (the three buildings and Town), numbers and Menu on the right. Left:
words (the conversation, or the answer as a wide reading page). Right: people (a rail of faces, then the crew list or
one worker). Bottom: the order. A side holds one open panel; opening a second closes the first. Everything folds with
Esc, `.` hides it all. The camera moves over, so what is looked at sits in the free part of the window.

**Type.** All-sans: Inter (`--sans`, vendored variable woff2) for every word of UI. Serif only for the
"Lotlworks" wordmark (Fraunces, `--serif`, soft axis on, about 22 px weight 560). Numbers that change (stats, timers,
counters) use tabular figures (`font-variant-numeric: tabular-nums`), in Inter, never monospace; mono is for code,
file names and tool names only. Scale
(`--fs-*`, rem): 0.75 (meta), 0.8125 (chips, labels), 0.9 (body), 1, 1.25 (panel titles), 1.65 (heroes); the reading page
sets its first heading at 1.95 and its body at 1.03 with 1.66 leading. The root size follows the window (16 px at 1600
wide, 19.5 px at 2560), so everything is sized in rem. Labels are sentence case, never all caps, never letter-spaced.

**Spacing and shape.** Spacing scale 4 / 8 / 12 / 16 / 24 (`--sp-1..5`). Radii: panels and sheets 22 to 28 px
(`--radius-lg` 24), cards 16 (`--radius-md`), fields and small buttons 12 (`--radius-sm`), everything that is a
button, chip or tray is a full pill (`--radius-pill`). A button's label stays on one line: when room is short
the row of buttons wraps and the words are never cut off (a card you can press may hold a longer line that wraps).
No hard 1 px borders: hairline rings are inset box-shadows
(`--ring` 6 % white at night, `--ring-hi` 11 %), dividers are `--hair`.

**Surface recipe.** A panel is a solid, softly lit object, never glass: no `backdrop-filter` and no see-through fills
anywhere (they cost a full-screen pass per panel and turned text to mud over a bright floor). `--surface` is a short
vertical gradient from `--s1` to `--s0` (warm aubergine at night, cream by day), `--rim` one inset hairline with a lit
top edge, `--sh1` / `--sh2` a contact shadow plus one deep soft one. Text wells inside a panel are `--well-hi`, hovers
`--hover`, chips `--chip`; the chosen one of a group is `--accent-bg` with accent text. Under the top and bottom rows and
round an open panel the picture is darkened a little by a painted `#shade`, so white text on the world stays readable.

**No new colours.** A colour in the chrome is a token that is already there, mixed with `color-mix` when it must be fainter.
Greys are `--text`, `--soft`, `--faint` and the surfaces (plum at night, warm brown by day), never a plain grey; only the
Blueprint's drawing table has its own blue-grey set. A shadow is `--sh1`, `--sh2` or `rgb(var(--cast) / x)`, and under a gold
or lavender button that button's own colour (`--gold-glow`, `--lav`). Never `rgba(0, 0, 0, x)`: older rules in `style.css`,
`panels.css` and `overlay.css` still have it, do not copy them.

**Icons.** Sprite only: `public/assets/icons/icons.svg` (Phosphor, regular weight, rounded caps), used as
`<svg class="ic"><use href="assets/icons/icons.svg#i-name"/></svg>`, 16 to 17 px in buttons, colour from the text.
No emoji and no unicode glyph icons (arrows, crosses, play symbols, moons) anywhere in the chrome. User data (a
factory's own emoji icon) may still show emoji; that is content, not chrome.

**The gold rule (polish round 3, the gold diet).** Gold (`--gold`) is the one accent and it means "this is the thing
to press" or "this is the boss". On screen it is only the logo crown, the one primary button (Start shift on an idle
composer; Save factory in the Hiring hall, where nothing gold shows dimmed behind the sheet), the answer tick on the
replay bar, and the Foreman himself (his portrait, crown and floor model). At most 2 gold elements in any frame besides
the logo (measured: components of hue 35 to 50, saturation over 45 %, area over 40 px, outside the logo and the 3D
canvas; portraits are characters, not chrome). While a shift runs Start shift becomes a neutral ghost "New shift"
beside Stop (a lavender "Send" while the Foreman takes follow-ups). Everything that used to borrow the gold uses the
lavender accent (`--accent`, night `#b4a8f4`, day `#6e62b8`): the active building chip, Block, the hall tabs and list
rows, focus rings (only on `:focus-visible`), switches, checkboxes, the selected crew card, the inbox badge, the
problems and limits pills. A running status (status pill dot, building chip dot, crew pips, live tabs) is the warm
peach lamp (`--live`, `#f3b48a`). Room-label dots use the room's own tint, and rooms tinted gold in sim.js (the
Foreman's Office, the Shipping Dock) read as warm peach cream in the chrome. Everything else is neutral or soft
indigo-lavender (`--lav`), with peach (`--peach`) for warmth (the 5-hour limit bar, the horizon glow).

**Counts tell the truth (polish round 4).** Every "on the floor" number on screen (header, building chip, block
label, Blueprint site plan, perf readout) is the same count at the same moment: bodies that walked in and have not
left. Status words ("10 working") belong to the Crew panel only, and the Foreman panel's tokens are the header's.

**Switches and cards (polish round 4).** By day a switch is a white knob on a recessed warm well; on, the well is the
accent and the knob stays white (a dark knob on a white track read as a blob). The Hiring hall's hero card sits on the
panel's own surface with at most a faint pastel halo of the worker behind the figure, never a wash of the worker's
colour across the card; no block inside a sheet is left empty over about 120 px.

**Motion.** `--ease-out` = cubic-bezier(.2,.8,.2,1). `--dur` 180 ms for hovers and state changes, `--dur-slow`
220 ms for entrances. Buttons and pills lift 1 px on hover with a slightly larger shadow and settle back on press.
Sheets and dialogs enter with a fade, an 8 px rise and a scale from 0.98 (220 ms); popovers drop 4 px in; the
replay bar rises in. Status dots breathe (2.4 s) rather than ping; the header status pill's beacon breathes a soft
halo out of the dot (2.4 s running, 3.2 s otherwise, 4.8 s idle). `prefers-reduced-motion: reduce` turns every
animation and transition down to 1 ms and removes hover lifts.
Motion is smooth or it is left out. Move and fade with `transform` and `opacity`; animating a size makes the browser lay
the page out on every frame, so it is the exception. Parts that overlap and enter or leave together fade as one group, with
the opacity on the parent they share, never one by one: half faded, they show through each other. Cards that do not
overlap may still follow each other 30 to 40 ms apart, and one newcomer may pop into a stack by itself.

- Labels and chips in the 3D overlay: rounded pills in the panel's own colour (near opaque, never blurred glass), 11 to
  12 px, never overlapping each other more than one row. Over the town each factory has a sign: name, status, what it is
  doing, a small tail pointing at its roof. The one the next order goes to wears the accent outline.
- No em dashes in any copy. Clock times 12-hour.

**Logo (visual round 10).** `public/logo.svg`: a rounded dusk-indigo squircle (`#3b3274` to `#262050`, a breath of
mauve at the foot), a front-on axolotl head (pale pink, two dark bead eyes), three round gill stalks a side (`#ee8fae`,
6.6 units of 64 thick, round caps) and the Foreman's small gold crown. Five shapes, no thin strokes, no smile line:
it must read as an axolotl at 16 px in a browser tab. `lotlworks.ico` is rendered from it at 16 to 256 px (PNG
entries). In the header it shows at 32 px with radius 10; the wordmark beside it stays the only serif.

**Empty states (visual round 10).** Nothing in the chrome may look unfinished while nothing is happening:
- Idle: the page opens over the town. The order box is the invitation: a short greeting that agrees with the light (Day
  shift "Morning." or "Afternoon.", Night shift "Evening." or "Late one tonight."), one well to type in, the sample
  orders, Watch a demo. The Foreman stands on its corner, waving. The town only makes room for part of the box.
- No conversation and no crew: their panels are not there at all, rather than there and empty.
- Shift log: an icon tile, a title and one line; with no shifts at all, a lavender "Watch a demo shift" button.
- Errors in the terminal are soft peach cards with a warning icon in the UI font, never a raw red monospace block.
- Without WebGL the 3D button says why in its tooltip and the live feed says the floor is drawn as a Blueprint.
- Hiring hall factory tiles are 44 px squircles in the factory's tint (its first saved worker's pastel, or one picked
  from its id) holding its first three crew portraits, or its icon at 26 px when it has no saved crew. The built-in
  General factory (no saved crew, stock icon) shows the Foreman and two built-in crew looks instead, in its list tile
  and in its Icon field (the tile at 78 %) until another icon is picked. Icons shown
  large (the tile, the Icon field at 24 px, its menu at 20 px) use Phosphor's fill weight (`i-<name>-fill`), never
  the regular hairline.

**The order box** is one object in four shapes, and springs from one to the next: `compose` (idle, wide, with its
settings as chips), `status` (a shift runs: the Foreman, one live line, the crew strip, Message and Stop), `reply` (a
message to a shift), `slim` (over the town while other shifts run). A replay bar takes its place during a replay.

**Folder display.** A folder never shows a user's path on screen: the home folder reads as `~` in the Folder field, its list
and the factory placeholder; the real path is restored before it is stored or sent. The shift-complete note appears only
when the shift is done and its floor is empty, and leaves after 6 s.

**First paint (polish round 1).** Nothing is ever blank or an empty box, not even for a frame:
- The floor panel shows its veil until the 3D canvas has drawn (polish round 3: a title moment, not a loading state):
  a blue-hour sky falling to a soft peach horizon glow (lavender-pink and cream by day, a few painted stars at night),
  the Fraunces wordmark at 44 px in the text cream and the shift chip (moon or sun) under it; no blur, no spinner, no
  "loading" copy. After the first frame the title lifts 10 px and the sky cross-fades into the arrival flight over
  700 ms. The page paints in the saved theme from the first frame (an inline head script reads `factory.theme`).
- Portraits paint the moment they are asked for. The first-load looks (the waving Foreman, his M and S cards, the
  three sleepers) ship as exact stills of the live render (`assets/ui/por-*.webp`), so the swap to the live render is
  invisible; any other look shows its own tinted disc with that look's own 2D figure (polish round 3: the Blueprint's
  axolotl drawing in its real colours, hat and face, never a pale disc; the soft silhouette is only the fallback if the
  sketch fails) until its 3D render lands, at most one 3D render a frame. On-screen portraits render first; the Hiring hall's crew renders in
  the background as soon as the crew is known, so the hall opens fully painted even during rush hour.
- The Factory and Folder fields show their last-known values (or Auto) before the state arrives.
- Stat tiles never show a bare dash or a placeholder 0: a demo's cost reads "demo", a number still on its way reads
  "…"; the Foreman's tiles are Hires, Tool calls (his own tools plus one Agent call per hire), Tokens and Cost.
- The header status pill is a small lamp in the status colour with a halo that breathes out of it (lavender idle,
  peach while a shift runs, green waiting, blue done, red failed, slower when calm), with tabular text.

**The conversation.** Folded behind the Talk button while a shift runs; the Foreman's newest line shows as a caption
over the order box instead. Open, it follows its newest entry unless the owner scrolls back, with faded edges so no row is
cut at a fold. An answer opens as a reading page (47 rem) by itself, unless the owner folded it: the Foreman's words are
the largest text in the app. Behind a sheet the floor is dimmed and its labels hide.


## 8. Assets and licences

- Allowed sources: Poly Haven (CC0), ambientCG (CC0), Kenney (CC0), Quaternius (CC0), KayKit (CC0), Google Fonts (OFL),
  three.js examples addons (MIT, vendored at r187). CC-BY only with attribution in `docs/ASSETS.md`.
- Every added file is listed in `docs/ASSETS.md` with source URL, author, licence and what changed.
- Files live under `public/assets/<area>/` (`env/`, `tex/`, `models/`, `fonts/`). Models as optimised GLB (merged,
  quantised, no embedded textures over 512 px), textures as webp or jpg at 512 px (1k only for HDRI and hero floors).
- Budget for the whole 10-round effort: under 30 MB added. Per round: under 8 MB.
- Prop GLBs: one named node per prop, real size in meters (1 floor px = 1 cm), origin on the floor at the centre of its
  `PROPS` footprint, front toward +z (the camera). Materials are named by role (`furniture`, `furnitureHi`, `wood`,
  `metal`, `fabric`, `accent`, `gloss`, `glass`, `screen`); the loader maps each role onto ONE shared scene material
  (themed ones follow day and night), and the palette colour plus baked AO ride in COLOR_0, so a whole room set merges
  into a handful of draw calls. Lathe profiles run bottom to top, so normals face out.
- Vendored three.js addons go in `public/vendor/addons/<folder>/` with their bare `'three'` import rewritten to a
  relative path to `public/vendor/three.module.js` (no import map, no build step).

## 9. Performance contract

- The Intel Iris Xe laptop is the target. At the default camera with rush hour (11+ workers), high quality must hold
  at least the pre-round fps in the screenshot harness (round 1 baseline: about 20 fps on the 01 shot, 30 to 36 fps in
  block view, 380 draw calls, 290k triangles). Do not raise draw calls more than 25 % in a round.
- Every post effect and every heavy asset has a low-quality fallback; the auto quality drop must still work.

### 9a. Tiers, budgets and culling (visual round 9)

Four choices in the Hiring hall Settings (a segmented control, sprite icons, saved as `factory.quality`; old saves
`high` / `low` / `auto` still load):

| tier | post | AO | glow | tilt-shift | shadow map | DPR cap |
|---|---|---|---|---|---|---|
| High | yes | half resolution | 5 levels | block and floor | 2048 | 1.5 |
| Balanced | yes | quarter resolution | 5 levels | block only | 1024 | 1 |
| Low | no | baked contact shadows only | none | none | off | 1 |

- Auto starts on Balanced on an integrated GPU (renderer name contains Intel, UHD or Iris, or 8 or fewer CPU threads),
  else High. It steps up one tier after 4 s over 55 fps, at most once a session and never after a step down, and down
  one tier after 3 s under 40 fps. Stalls over 0.25 s (screenshots, shader compiles, a hidden tab) do not count.
- Dynamic resolution (High and Balanced): the post stack renders the scene, AO, glow and blur at 100, 85 or 72 % of
  the canvas resolution, chosen from a smoothed frame time (over 20 ms for 2 s steps down, under 12 ms for 5 s steps
  up); the grade pass upsamples at full resolution and dithers on real screen pixels. The canvas and the HTML overlay
  never change size. The P readout shows the tier and scale ("Balanced · 85 %").
- The kept picture (`public/still.js`, High and Balanced): a resting camera shows an average of 32 exposures of
  everything that stands still, with the moving things drawn on top. Still geometry costs nothing per frame at rest, but
  it still costs while the camera moves, so the budgets below stand. What moves by itself is its own small mesh.
- At rest shadows are soft and real: moonlight, sky light and every room lamp, for furniture, walls, trees and houses;
  the crew throws a soft lamp shadow besides its contact shadow. Lamp light keeps the colour of the floor it falls on:
  no pool may burn out to white, and no haze is laid over a room.
- The block view skips AO (the shells carry baked shading and drop shadows; at that distance AO only added passes).
- Culling: the city is told its view (`setView('floor', lot)` / `setView('block')`, also during long camera flights so
  nothing pops); closed shells whose box (walls, mast, truck run) leaves the frustum are hidden; every instanced mesh
  computes its bounding sphere after its matrices are set (three r187 culls instanced meshes by it); the shadow map is
  drawn only when the sun's frame changes, a lid moves or the tier changes; a hidden tab draws nothing (the sims catch
  up when it returns).
- Budgets, headless harness at 1600 x 1000 on the Iris Xe, rush hour, High: 01 shot at least 45 fps, at most 210 draw
  calls and 330k triangles (the readout counts the post passes: 16 on the floor view, 14 on the block); day floor at
  least 35 fps; block view at least 58 fps and at most 75 draws. Headless fps swings a lot when other headless browsers
  share the GPU: compare runs made back to back on a quiet machine.
- The opened building is one factory (a dollhouse cutaway), not rooms parked on asphalt: a warm polished slab (night
  `#4e445a` with a faint warm floor glow `#3e2e24`, day `#d6ccba`, roughness 0.6) that reads clearly lighter than the
  street (at least 15 % mean luminance), painted walkway bands a step lighter with two soft cream edge lines at about
  10 % alpha (never yellow, no road dashes), and a 0.32 m cream plaster perimeter wall with the rooms' rounded cap, open
  at the lobby's street door and the dock door, casting no shadow.

## 10. How we judge

On rendered pixels from `cf-tools/shoot.mjs` at 1600 x 1000, night first, then day. A round is done
when, side by side with the previous round's shots, the frame is plainly more beautiful at a glance, nothing is
harder to read, and tests are green.

## Changes

- 2026-12-14 round 1: first version.
- 2026-12-14 round 2: section 6 rewritten for the collectible re-model (head, eyes, expressions, gills, body, skin,
  overalls, hat rules, Foreman). Hats may be satin gold only on the Foreman's crown (roughness 0.42, below rule 4's
  0.55): matte gold reads brown under the dusk light.
- 2026-12-15 round 3 (WS1): section 5 lists the warm rooms' hero furniture, the fine-grain rule for furniture wood and
  the hidden sconce bulb; section 8 adds the prop GLB conventions (material roles, vertex colours) so props merge.
- 2026-12-15 round 4 (WS3): new section 4a (exterior, block view with a visible horizon, shells, street furniture, far
  city, tilt-shift). Section 3: sky and haze rows (day haze is blue-grey, never the ground cream). Section 4: the key
  light comes from the west-south-west (was south-west) so block-view shadows fall where the camera sees them, and the
  block view has its own wide shadow frame; day env is now a sunny sky.
- 2026-12-15 round 5 (WS1): section 7 is now the full UI spec (tokens, type and spacing scales, glass recipe, icon
  rule, gold rule, motion), because the chrome moved from a blue-grey dashboard to dusk glass with Inter, a Fraunces
  wordmark and a Phosphor icon sprite; the always-visible checkbox and slider stopped being gold to keep the idle
  screen to two gold elements.
- 2026-12-15 round 6 (WS1): new section 4b (Blueprint): the 2D view became an architectural drawing (cyanotype
  night sheet, cream vellum day sheet, poché walls, plan-symbol furniture, title block, top-down axolotl tokens, a
  site plan for the block view); the canvas Station key is gone.
- 2026-12-15 round 7 (WS3): new section 4c (juice and motion: sprite particles, comet-ribbon arcs, story moments,
  beacons and smoke, lid lift, bloom targets, the event glow, chrome motion, sound). The bloom is now a six-level
  dual-filter glow with a soft knee and amber halation; AO got a slight curve so contact shadows read; AgX stays the
  night tone mapping after a pixel comparison with Neutral.
- 2026-12-15 round 8 (WS2): room density rules. Every room is lived-in at the default camera while its hero stays the
  first read: (1) wainscot on every inner wall face and the camera-facing outer south face, the lower 35 % in a darker
  desaturated room tint with faint panel joints and a slim rounded chair rail; (2) at least one wall-hung thing per
  room (framed print, pictogram safety poster with no words or brands, notice board, calendar, shelf with jars, cable
  tray, pipe run, bunting, coat hooks); outer walls get mullioned windows that glow warm from outside at night;
  (3) floors: warm rooms get a bordered rug with soft corners (round or oval under a table, runners in walkways),
  machine rooms get rubber work mats, painted zones, 45 degree hazard bands, pallet bays, walkway dashes and drains,
  so bare floor stays under about a third of a room; (4) clutter hugs walls and corners (plants in three sizes,
  parcels on pallets, crates, archive boxes, a tool cart, a parts rack, a water heater, a tool chest, a ladder, a
  cable reel), always inside its own `PROPS` row, never gold, no surface over 55 % saturation; (5) small pendant
  lamps over hero props only: a matte shade opening downward with a softly lit lip, a cord that fades out above
  (there is no ceiling), and a faint amber pool under it.
- 2026-12-15 round 9 (WS1): new section 9a (quality tiers High / Balanced / Low / Auto, dynamic resolution, view
  culling, budgets) because the floor ran at 17 to 33 fps headless with about 290 draws, and the building envelope rule
  (warm light slab, lighter walkways with cream edge lines, low perimeter wall), because the opened building read as
  rooms parked on asphalt with yellow road dashes.
- 2026-12-15 round 10 (WS3): section 7 gains the logo spec (a five-shape axolotl head mark that reads at 16 px,
  replacing the peeking-over-the-roof drawing that smudged below 32 px) and the empty-state rules (idle card docked
  over the street strip with the waving Foreman, terminal welcome, sleeping crew slots, Shift log, error cards,
  portrait factory tiles), because the idle card sat on the hero building and the side columns were blank.
- 2026-12-15 round 10 (WS1): the floor opens with a 2.2 s arrival flight into the fitted pose while the lamps warm;
  wheeling in dollies down to a 40 degree close-up so faces read; a contrast-adaptive sharpen keeps labels and crew
  crisp at reduced render scale; the quiet floor has idle life (the Foreman's mug and papers, screensavers, dust
  motes, pendant sway) because an idle floor looked frozen.
- 2026-12-15 round 10 (WS2): the far bank is a lit town on its own painted street grid (quay, paved blocks, squares,
  lamp pools), festoons and moored boats with string lights, the ghost tower removed, roofs carry small dioramas
  (walkways, gardens, parapet lights); festoon bulbs never use the UI gold.
- 2026-12-15 polish round 1 (WS3): section 7 gains "First paint": the floor veil (dusk gradient over a blurred still
  of the fitted floor) until the 3D canvas draws, shipped portrait stills for the first-load looks and a tinted
  axolotl silhouette for every other look, background rendering of the Hiring hall's crew, last-known Factory and
  Folder values, real stat numbers ("demo" for a demo's cost, never a bare dash), a breathing status beacon, filled
  factory icons at 20 px and up, and 45 % sleepers in the empty Crew panel. Because the floor was a black void for
  the first seconds, the idle card's Foreman an empty grey box until 4.5 s, and Hiring hall portraits never painted
  during a busy shift.
- 2026-12-15 polish round 1 (WS2): the far bank is built plot by plot from six house kinds (terraces, villas, shops
  with awnings, flats, works, tree clumps), each with its own set-back, wall tint and roof colour, stepping down into
  the haze with no last-row line; a tree-lined diagonal avenue and a tree square; parks get a bandstand and a
  playground; Building 2's roof is light gravel under a terracotta monitor with skylights, Building 3's vaults carry
  cream ribs. Because the far town still read as rows of similar boxes.
- 2026-12-15 polish round 1 (WS1): the floor crew draw in 4 draws with a soft silhouette band (night `#1b1730`, day
  `#6b5a48`) so they read as the lab's characters on the floor; a worker standing at a station turns its face toward
  the open south side (display only); four or more in one room fold into one room chip with three tiny portraits;
  head puffs never cover a face. Because most of the crew showed their backs and read as hats on cups.
- 2026-12-15 polish round 2 (WS1): the crew read as characters: Crew Desks along the south wall facing the camera, 82 %
  of standing spots within 50 degrees of the open side, the open-side turn capped at 50 degrees, floor crew x1.28 (the
  Foreman x1.15 more), larger floor faces and darker ink (floor LOD only). Because most of the crew still showed the
  backs of their hats.
- 2026-12-15 polish round 2 (WS2): section 4 gains the night grade numbers (lift 0.12, contrast 1.2 about 0.42,
  saturation 1.12, bloom 0.4 with threshold 1.0, hemisphere 0.5) and the diorama fit (yaw 32 degrees, 49 to 55 degrees
  above the floor, labels 24 px inside); section 9a High glow is 5 levels; floaters are icon chips, never free text,
  and three or more touching name tags fold into one chip. Because the night floor read grey and milky and the
  overlay text piled up.
- 2026-12-15 polish round 2 (WS3): the block sits in a near residential town (terrace rows, gabled and hipped roofs,
  lane lamps, parked cars), lights glimmer through the haze, Building 1 has a true sawtooth with lit glazing, Building
  2 a gravel deck and monitor with a baked shadow, the night sky soft wisp clouds and the day skyline a pastel town.
  Because the block view still read as boxes on a void.
- 2026-12-15 polish round 2 (WS4): section 7 gains "Layout and folder display" (columns 324 / 1fr / 284, the 84 px Crew
  rail at 1366 px and below, the title-safe terminal head, `~` for the home folder, the shift-complete banner only when
  the floor is empty) and rewrites the idle floor, Main terminal and Crew panel empty states (the invitation moves into
  the terminal, the floor keeps one slim chip, the sleepers doze on a rug), and the General factory shows its crew.
  Because the idle card covered the hero building, the floor panel was squeezed by a mostly empty Crew column and the
  empty states read as loading.
- 2026-12-18 polish round 3 (WS3): the gold diet (section 7: at most 2 gold elements in any frame besides the logo; the
  lavender `--accent` for selection, focus and toggles, the peach `--live` for running), Start shift becomes "New
  shift" while a shift runs, the veil is a dusk title moment instead of a blurred loading still, the Main terminal
  gets the live card and pinned, faded edges, the Live feed shrinks to its rows, the done banner wraps, sheets hide
  the floor labels, early portraits show their own 2D figure. Because judges counted five or six gold elements in one
  frame, read the veil as loading, and saw a dead gap in the terminal, a mostly empty Live feed box, a truncated done
  banner, room labels inside the Hiring hall form and a white disc for a portrait 3 s into rush hour.
- 2026-12-19 polish round 4 (WS1, WS4): floor hats smaller, tilted back and toned down, walkers turn chest and head to
  the open side (section 6); the site plan's open building is outlined in the accent, not gold (section 4b); one
  "on the floor" count everywhere, day switches as white knobs on a well, the hall hero card on the panel surface with
  a Your crew row under the templates (section 7). Because judges still read hats before faces, saw three different
  headcounts on one screen, a dark blob for a day switch, a brown wash on the hero card with an empty block under it,
  and a gold outline in the Blueprint. WS2: the floor fit shows the whole slab again with
  14 px margins, pills sit on the drawn head and never float without a body, crowd chips count only visible standing
  crew. WS3: the far bank has four districts and fades by colour, never translucency; the vignette only darkens (12 %
  cap); the status beacon is a small bead, not a disc; hover is a warm neutral, never gold. The day canvas feather is
  8 px (24 px showed a milky cream rim).
- 2026-12-23 visual round 11: section 4d, the town outside. Boxes with drawn windows, blob trees and flat fills were
  replaced by fifteen kinds of buildings, leafy trees and textured, kerbed ground in one baked surface material.
  Because everything outside the factories still read as blocky next to the rounded crew and furnished rooms.
- 2026-12-23 rooms: the Planning Room is the Test Lab. Its silhouette is an island bench (cream cupboards, a sage top) with a rack of coloured flasks, two
  laptops and a microscope, in place of the round table and chairs; the whiteboard, flip chart and cork boards stay, and the notes on the cork are
  results, green or red. Because no real shift had ever used the Planning Room.
- 2026-12-24 the world is the page: section 7 rewritten. Three glass columns became a full-window floor with floating,
  folding panels, solid surfaces instead of blurred glass, one order box in four shapes, and a type scale in rem.
  Because the floor is the product and had under two thirds of the window, and blur cost a pass per panel.
- 2026-12-24 visual round 12: section 4d gains "The opening shot": billboards, a hall behind the roof glass, an afterglow
  sky, streets as ribbons of light, a park market and a big wheel. Because the night block was one dark navy value without
  a focal point, and the day streets were a grey sheet.
- 2026-12-24 visual round 12: the inside of the factory is a film set. Each room has one colour, one hero object and its own lamps, and its corners are
  allowed to go dark; light falls out through the doors onto the corridor. Corridor tiles and runners stay tone on tone and lower in contrast than any
  crew, tag or label; checked floors keep their two tiles close in value. By day walls and rugs are washed toward cream. Lantern light is amber, props are
  never gold. Because every room had the same even light and the corridors were flat brown.
- 2026-12-24 the kept picture (section 9a): a resting view is an average of many exposures with true soft shadows, clean
  edges and a little lens blur, and each frame draws only what moves. Because most of the town was lit and drawn again
  for every frame although nothing in it moved. A haze under the lamps was tried and dropped: it burned the pools white.
- 2026-12-31 a button's label stays on one line and its row wraps instead (Spacing and shape). Because in a phone-width
  window "Use for next shift" in the Hiring hall broke onto four lines. Its list and form stack again under 1100 px.
- 2026-12-31 motion is smooth or left out, and overlapping parts that enter or leave together fade as one group (Motion).
  Because half-faded parts show through each other, and no rule said so for the page.
