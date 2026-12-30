# EmberTowns

A 3D medieval low-poly city builder vertical slice in the spirit of *Foundation*, built with Three.js, TypeScript and Vite. Everything is modelled procedurally in code — there are no external models, textures or audio files. The game opens with a start menu over the live, paused town and includes a graphics options dialog with hardware presets from an AMD Radeon 680M (3 GB VRAM) to RTX (8 GB VRAM).

## Run

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # typecheck + production build into dist/
npm run preview    # serve dist/ at http://127.0.0.1:4173
npm test           # simulation unit tests (vitest)
npm run playtest   # full browser playtest (needs Edge + a prior npm run build)
```

## Controls

| Input | Action |
| --- | --- |
| Start menu | ▶ Start Building starts the game · ⚙ Options & Graphics opens the settings dialog · 📜 Handbook opens the handbook (the town stays paused behind the menu) |
| Left-click card / tool click | Pick a building tool, place it on a valid tile |
| Road tool: click or drag | Paint packed dirt roads tile by tile (each tile auto-shapes into dead-end, straight, corner, T-junction or 4-way cross); click up to an existing building to connect it |
| Left-drag / Right-drag | Pan / rotate & tilt camera |
| Wheel, + / −, W A S D, Q E | Zoom, pan and rotate camera |
| R | Rotate building footprint before placing |
| X | Demolish mode (40% refund, town hall protected) |
| Space | Pause / resume · 1× 2× 4× speed buttons in top bar |
| Esc / right-click | Cancel tool or close inspector |
| H | Open the in-game handbook |
| G | Open Options & Graphics in-game (same as the ⚙ button in the top bar); Esc closes it |
| Click a building | Inspector: live status, storage, yard choices, recipe mode |

Touch: tap to select or place, drag to pan the map, and tap the active card again to cancel a tool. On narrow screens the inspector becomes a bottom sheet, the requests panel starts collapsed, and the resource ledger and dock tabs scroll horizontally.

## Start menu & graphics options

The game boots to a **start menu** over the live starter town: the simulation is frozen (time stays at 0) and the camera drifts slowly beside the card until you click **▶ Start Building**, which hides the menu, restores the default camera framing and starts the town at 1×. **⚙ Options & Graphics** opens the settings dialog from the start menu; in-game the top-bar gear button or `G` opens the same dialog and `Esc` (or the backdrop / ✕ button) closes it. **📜 Handbook** opens the help modal above the start menu.

Settings are applied immediately to the live renderer and saved to `localStorage` under `embertowns.settings.v1`.

| Preset | VRAM target | Resolution / pixel ratio | Shadows | Ambient | FPS cap | Frame Gen |
| --- | --- | --- | --- | --- | --- | --- |
| Mobile · AMD Radeon 680M | 3 GB VRAM | 70% / ≤1.0× | Low 1024px PCF | Low (no clouds/birds) | 30 FPS | Off |
| Laptop · GeForce GTX 1650 | 4 GB VRAM | 85% / ≤1.5× | Medium 2048px PCF | Medium (clouds) | 60 FPS | Off |
| Desktop · GeForce RTX 3060 (default) | 6 GB VRAM | 100% / ≤2.0× | High 2048px PCF | High (clouds + birds) | 60 FPS | Off |
| Desktop · GeForce RTX 4070 / 4080 | 8 GB VRAM | 100% / ≤2.0× | Ultra 4096px PCF | High (clouds + birds) | 120 FPS | 2× |

Individual controls: resolution scale (50–100%), shadow quality (off / low 1024 / medium 2048 / high 2048 / ultra 4096, PCF filtered), ambient detail (low / medium / high), tone mapping (ACES Filmic / Reinhard / Linear), exposure (0.80–1.30×), frame-rate cap (30 / 60 / 120 / uncapped), Frame Generation (off / 2×), **Show FPS counter**, **Fullscreen**, **Detect my GPU** (reads `WEBGL_debug_renderer_info` and applies the closest preset, falling back to RTX 3060 for software/unknown renderers) and **Reset defaults**. Changing any quality control marks the preset as **Custom**; the FPS badge is a display preference and does not change the preset.

**Frame Generation 2×** is software frame blending, not hardware DLSS/FSR frame generation: the 3D scene renders every other presented frame and each in-between frame is a 50/50 blend of the last two 3D renders, drawn on a 2D overlay canvas (`#fg-overlay`) while the HUD stays sharp. It halves the 3D render rate and adds blended frames on top; the FPS badge shows displayed FPS, 3D render rate and `FG 2×`. Copying finished WebGL frames is why the renderer uses `preserveDrawingBuffer: true`.

## Town simulation (`src/sim`)

The simulation is renderer-independent and deterministic per tick:

- **Grid 28×28**, starter town with a town hall, two houses, a well, roads and 600 coins.
- **21 building types**: wheat field, barley field, water well, mill, bakery, storage, sheep farm, cattle farm, pig farm, slaughterhouse, general store, meat market, street vendor, community market, house, school, park, town hall, packed dirt road, stone wall, gatehouse.
- **12 resources**: wheat, barley, flour, bread, cake, meat, eggs, vegetables, pork, sheep, cattle, pigs.
- **Chains**
  - Wheat / barley fields → mill → flour → bakery → bread or cake (auto / bread / cake recipe switch in the inspector).
  - Sheep / cattle / pig farms → slaughterhouse → meat → meat market.
  - General store (base price, any stored goods), street vendor (+20%, eggs / vegetables / bread / cake) and community market (+25%, any goods) sell surplus stock, including eggs and vegetables produced by house yards.
  - Water well: **coverage only** — houses, crop fields, livestock farms and schools within 6 tiles are covered; no water resource is stored or consumed.
- **Dirt roads & connector paths**: buildings that need a road join the adjacent road tile nearest their front (`roadLink`). A building placed beside an existing road connects itself; painting a road up to an existing building connects it too. Every linked building gets a dirt driveway (connector path) with wheel ruts and a stepped earth apron that opens through its soil base to that road tile, and villagers walk door → driveway → road → driveway → door.
- **Road junctions**: every road tile inspects its four direct road neighbours (N/E/S/W) and picks its model automatically — isolated patch, dead-end, straight run, corner, T-junction or a 4-way cross with an open hub disc. Adding a road beside or across an existing road immediately re-shapes the existing tile (straight → T → cross), and the placement preview shows the junction shape before you click.
- **Houses** hold 4 villagers (the first two residents are adults, the next two are children) and take one exclusive yard: chicken coop (produces eggs), vegetable garden (produces vegetables) or pig stall (produces pork). Switching pays the new yard's cost; clearing the yard is free.
- **Villagers**: each house keeps an individual roster (named adults and children). Adults take the nearest free job at a road- and water-connected workplace (schools get a teacher first); children take the nearest free seat at a staffed school. Workers available / jobs are shown in the top bar.
- **School** (2×2, 120 coins, 1 teacher job, 6 seats): every pupil adds +1 coin to each town hall tax collection and households grow 15% faster while the school is open.
- **Park** (3×3, 90 coins, no jobs): a duck pond with **two benches around the pond, 2 seats each (4 seats)**. Households grow 25% faster while the park is open, and villagers and children come to sit on the benches or watch the ducks.
- **Town hall** collects periodic taxes (1.5 coins per resident plus 1 coin per pupil every 12s), adds +30 storage and cannot be demolished. Storage adds +90 capacity to every resource.
- **Goals** (7): Sow a crop field, Raise a Mill and a Bakery, Sell goods to the town, Add a yard to a house, Grow EmberTowns to 3 houses, Send the children to school, Open a park with a pond.

## Renderer (`src/render`)

- Procedural low-poly models for every building type, with unique silhouette, materials and per-instance animation driven by simulation state (pause stops the clock and the sim, ambient particles keep drifting).
- Auto-shaping packed dirt road tiles that blend into continuous streets: full-tile dirt base with edge patches, straight runs with an unbroken worn strip and two wheel ruts, and junction tiles with an open round hub disc plus a worn arm and ruts toward each connected neighbour (T-junctions, corners, 4-way crosses, turning circles at dead-ends). Earth berms, pebbles, straw and grass tufts sit only on sides facing open ground. Every road-linked building gets a dirt driveway: earth shoulders, packed dirt, a worn centre, two wheel ruts, loose soil and a pebble, plus a stepped earth apron that breaks the building's soil base edge where the road opens into it.
- Ground-soil building bases: every plinth building (house, town hall, school, storage, bakery, slaughterhouse, general store, meat market) and the park kerb sit on a packed-earth base — dark soil rim, soil body, loose dirt and soil patches, pebbles and grass tufts — instead of beige stone; the school yard and park entrance path are packed dirt too.
- Villagers: individually rigged adults and children (varied tunics, hats, aprons and skin tones) who walk the connector paths and roads with a swinging gait, go inside workplaces and the school, sit on the park benches facing the pond, stand and play at the pond shore, then walk home. Idle villagers stroll the road network.
- Animated props: windmill rotor, chimney smoke and oven glow, baker arm, flags, bell and clock hand on the town hall, school bell, pennant, hanging sign, glowing windows and pupils circling the yard, park ducks paddling, pond ripples, lily pads, reeds, benches, bunting, lamp glow and swaying trees, well bucket and wind vane, growing/swaying crop rows and scarecrows, grazing and bobbing animals, water troughs, butcher's cleaver, market awnings and bunting, vendor arms, shopper and merchant walkers, storage hoist, gatehouse portcullis, wall torches, house chimneys, clucking chickens, garden sprouts, rooting pigs, and carts/carts-with-produce travelling on the road network.
- Picking, placement ghost (valid/invalid tint), rotate preview, well coverage overlay, selection ring, ambient trees, rocks, clouds and birds.

## Structure

```
index.html              overlay skeleton (start menu, options dialog, top bar, ledger, objectives, dock, inspector, help)
src/settings.ts         graphics presets, validation/clamping, localStorage persistence, GPU detection (pure module)
src/styles.css          wood / parchment / gold themed responsive HUD, start menu and options dialog
src/main.ts             game loop, start-menu freeze, settings apply, frame-generation overlay, input, debug API window.__ember
src/ui/hud.ts           HUD rendering: ledger, tabs, cards, inspector, objectives, toasts
src/ui/menu.ts          start menu, options dialog and preset cards
src/sim/types.ts        shared data types
src/sim/config.ts       building, resource, add-on, goal and balance definitions
src/sim/engine.ts       TownEngine: placement, production, markets, residents, goals
src/render/world.ts     Three.js scene, ground, picking, ghost and overlays
src/render/camera.ts    orbit camera with desktop and portrait presets
src/render/models/      procedural building models and their animation probes (townlife.ts: school + park)
src/render/roadShape.ts  road neighbour mask + shape classifier (isolated/end/straight/corner/t/cross)
src/render/connectors.ts dirt driveways (connector paths) from road-linked buildings to their road tile
src/render/villagers.ts  villager rigs, road routing, daily routine and park bench seating
src/render/traffic.ts   road traffic, ambient scenery and particle effects
tests/engine.test.ts    vitest suite for the simulation
tests/roadShape.test.ts vitest suite for road junction shape recognition
tests/settings.test.ts  vitest suite for graphics presets, clamping, persistence and GPU detection
tools/playtest.mjs      Playwright (Edge) end-to-end playtest + screenshots
artifacts/              screenshots and playtest-report.json from the last run
```

## Verification

- `npm run build`: TypeScript typecheck and Vite production build pass.
- `npm test`: 38 tests pass — 23 simulation tests (including road links, painting a road up to an existing building, villager rosters, school pupils/tax bonus, park growth bonus and villager removal on demolition), 6 road-shape tests (direction bits, every tile shape, straight → T, cross recognition, a second parallel road closing a T into a cross, and the starter hamlet roads) and 9 graphics-settings tests (four ordered hardware presets from AMD Radeon 680M 3 GB VRAM to RTX 8 GB VRAM, default RTX 3060 with Frame Gen off, shadow-map sizes, clamping/sanitizing stored values, preset-vs-Custom matching, localStorage round-trip and corrupt-storage fallback, GPU string detection and label/summary formatting).
- `npm run playtest`: last run **188 passed, 0 failed** (0 console errors, 0 page errors, 4 GPU readback-stall warnings under SwiftShader), covering the start-menu and graphics-options flow (start menu on boot with HUD hidden and the simulation frozen at time 0; default RTX 3060 preset; options dialog listing all four presets from AMD Radeon 680M / 3 GB VRAM to RTX / 8 GB VRAM and all controls; 680M preset verified against the live renderer — pixel ratio 0.7, 1024px low shadows, low ambient, 30 FPS cap, Frame Gen off; RTX 8 GB preset — 4096px shadows, 120 FPS cap, Frame Gen 2× verified by generated-frame count, non-black sampled overlay pixels, a click-through overlay and 3D render rate at or below displayed FPS; Custom detection after a manual tweak with other values untouched (exposure stays 1.07); resolution slider scaling the renderer to 0.8; frame-rate cap set to Uncapped; Detect my GPU falling back to RTX 3060 under SwiftShader; localStorage persistence; Handbook opening above the start menu with Escape closing it first; Start Building revealing the HUD and restoring the default camera; in-game gear button, live FPS badge, Reset defaults and G hotkey), plus boot, economy, every building chain, yard add-ons, well coverage, town hall protection, demolition, road drag-painting, automatic road shaping and junctions (freshly dragged roads become dead-ends and a straight run; 18 expected end / straight / corner / T / 4-way-cross tiles; all 45 road tiles matching their live neighbour mask — 1 cross, 5 T-junctions, 2 corners), road-tool ghost preview assertions (hovering a free cell beside existing roads previewed the expected dead-end and corner, and a temporary arm cluster previewed isolated → T-junction → corner → open 4-way cross before each paint; the ghost shape is compared with an independent neighbour-mask calculation from the snapshot, and the temporary test roads are demolished afterwards), painting a road up to an existing house to create its connector, help modal, an all-21-types showcase town with the school and park, animation probes for all 20 animated building types (roads are animated only through traffic walkers and carts), an ~80s villager-life sampling pass (walking the roads/connectors, at work, at school, 4 of 4 park bench seats taken, villagers playing by the pond), and a 390×844 touch viewport run (including a mobile start menu and single-column options sheet). Results and 26 screenshots (including `desktop-00-start-menu.png`, `desktop-00-options.png`, `desktop-00-options-680m.png`, `desktop-00-framegen.png`, `mobile-00-start-menu.png`, `mobile-00-options.png` and the junction close-up `desktop-15-junction.png`) are written to `artifacts/`.

Limits of that verification: the browser run uses headless Edge with the software SwiftShader renderer, so real-GPU frame rate was not measured; the 4 warnings are SwiftShader readback stalls, not app errors. Villager paths follow the road network between the home connector and the destination connector; if a workplace and a home sit on road tiles that are not connected to each other, the villager walks straight door to door instead. On phones the ledger row and dock tabs scroll sideways, the on-screen tool hint still names right-click (truncated), and tapping the active card again cancels the tool. Only one park layout (2 benches × 2 seats around the pond) exists, so park seats never exceed 4; extra visitors stand along the pond shore. Road junctions are recognised from the four direct road neighbours only (diagonal contact does not join two roads) and are chosen automatically — there are no separate buildable intersection cards. Ghost preview assertions cover isolated, dead-end, corner, T-junction and 4-way cross shapes (the showcase layout has no free cell that would preview a straight road, which shares the straight tile builder). The soil bases and dirt driveways were verified visually in screenshots, not by pixel assertions. The options dialog covers graphics/video only — the game has no audio, so there are no sound settings to configure. Presets and controls were verified through live renderer probes and screenshots under headless SwiftShader; real-GPU frame rates and how each preset looks on actual AMD Radeon 680M / RTX hardware were not measured, and the browser's GPU detector reports SwiftShader here, so the 680M and RTX 8 GB presets were exercised by selecting them directly (GPU detection was verified with unit tests for real renderer strings and a live fallback to RTX 3060). Frame Generation 2× is software frame blending (half-rate 3D renders plus a 50/50 blend of the last two 3D frames on a 2D overlay), not hardware DLSS/FSR frame generation, and was verified by frame counters, overlay pixel sampling and screenshots rather than judged motion smoothness. Settings persistence was verified by reading back localStorage after changes and by a targeted second-load probe that seeded `embertowns.settings.v1` with the RTX 8 GB preset and confirmed the menu chip, active preset card and 4096px renderer after reload (not by reloading inside the main playtest). Frame Generation 2× was also exercised in a targeted gameplay probe with the RTX 8 GB preset loaded: the overlay stayed visible, the FPS badge read `5 FPS · 3 3D · FG 2×`, and painting a road with the real dock and canvas click succeeded while frame generation was on. The Uncapped cap option was verified as a setting and only on SwiftShader; real frame pacing under the 30 / 60 / 120 caps was not measured on a real GPU. The Medium and High shadow presets both use 2048px PCF maps and differ in resolution scale, pixel-ratio cap, ambient detail and exposure instead. The Fullscreen toggle could not be exercised in headless Edge.
