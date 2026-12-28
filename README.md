# Roomframe

A 3D interior viewer driven by a single JSON file. Describe a room, its kitchen, the furniture and the materials once, then walk through it, switch finishes and share it as a link. It runs in the browser on desktop and mobile, installs as an app and works offline.

**Live demo:** https://kaliszs.github.io/roomframe/

## Features

- **Room from a plan.** Any polygonal outline, wall thickness, height, windows, balcony doors, doors, passages and partition walls. Dimensions are drawn automatically.
- **Kitchens from modules.** Runs of base units (doors, drawers, oven with hob, sink, dishwasher, tall units, blind corners) with worktop, splashback and wall units. Islands are runs without a splashback.
- **Furniture catalog.** Sofas, armchairs, tables, chairs, beds, wardrobes, cabinets, rugs, plants, lamps, paintings and small props. All of them are parametric and take materials per part.
- **Rearranging.** Drag furniture on the plan or in the room, by mouse or touch. Clearances to walls and neighbours are shown live, overlaps are flagged, and the new layout is part of the downloaded file.
- **Your own models.** Reference `.glb` files from the design, or add them in the app and position them.
- **Material library.** Paint, wood (with procedural grain and planks), fabric, metal, glass, emissive, images.
- **Options panel.** The design decides which choices to offer (for example "Worktop: oak / concrete / black") and whether a colour picker is available.
- **Cameras.** Orbit, top view and walk-in views defined in the design. Double-click the floor to stand anywhere. Walls facing the camera fade out.
- **English and Polish UI**, light and dark themes.
- **Installable PWA** with offline support.

## Quick start

```sh
npm install
npm run dev
```

Open the printed URL and load one of the examples, or drop your own design file onto the page.

| Command           | What it does                              |
| ----------------- | ----------------------------------------- |
| `npm run dev`     | Development server                        |
| `npm run build`   | Static build in `build/`                  |
| `npm run preview` | Serve the production build locally        |
| `npm run check`   | Type-check the app and the service worker |
| `npm run format`  | Format the code with Prettier             |

## Design files

A design is one JSON file. Units are metres, the plan uses `x` to the right and `y` up, as on a drawing. A minimal room:

```json
{
	"$schema": "https://kaliszs.github.io/roomframe/schema/v1.json",
	"version": 1,
	"name": "Small room",
	"room": {
		"height": 2.6,
		"outline": [
			[0, 0],
			[4, 0],
			[4, 3],
			[0, 3]
		],
		"openings": [{ "wall": 0, "from": 1.2, "to": 2.6, "type": "window", "sill": 0.85, "top": 2.2 }]
	},
	"materials": {
		"sofa": { "type": "fabric", "color": "#8a96a3" }
	},
	"objects": [
		{ "type": "sofa", "x": 2, "y": 2.5, "rot": 180, "w": 2, "materials": { "body": "sofa" } }
	],
	"options": [
		{
			"id": "sofa",
			"label": { "en": "Sofa", "pl": "Sofa" },
			"material": "sofa",
			"custom": true,
			"choices": [
				{ "label": "Blue grey", "set": { "color": "#8a96a3" } },
				{ "label": "Cream", "set": { "color": "#e8e0d3" } }
			]
		}
	]
}
```

The full format is described by the [JSON Schema](static/schema/v1.json); editors such as VS Code use it for autocompletion when the file has the `$schema` line. The [examples](static/examples) show every feature.

### Sections

| Key         | Contents                                                                                                                                |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `room`      | `height`, `outline`, `wallThickness`, `openings`, `partitions`, `balcony`, `labels`, `wallLabels`, `materials`                          |
| `materials` | Library of named materials. Objects, the kitchen, the room and options refer to them by id                                              |
| `kitchen`   | Sizes, `materials` (fronts, upperFronts, tallFronts, worktop, splashback, handles, tap, hoodCover…) and `runs` of base and wall modules |
| `objects`   | Catalog items or models with position `x`, `y`, `z`, direction `rot` (degrees), size and `materials`                                    |
| `views`     | Walk-in cameras: `name`, `eye` and `look` as `[x, y, height]`                                                                           |
| `options`   | Choices shown in the panel; each choice merges `set` into one or more library materials                                                 |

Text such as names and labels can be a string or a map of languages, e.g. `{ "en": "Kitchen", "pl": "Kuchnia" }`.

A material reference can be a library id, one of the built-ins (`white`, `black`, `steel`, `brass`, `glass`, `led`…), a `#rrggbb` colour, or an inline definition.

### Fridges, hoods and shelves

Kitchen modules can carry an `id`, and an option choice can change them through `modules`, so a different fridge or hood is one click away. Give every choice the same keys.

```json
{
	"id": "fridge",
	"label": "Fridge",
	"material": [],
	"choices": [
		{
			"label": "Wide",
			"set": {},
			"modules": {
				"fridge": {
					"w": 0.84,
					"fridge": { "w": 0.8, "h": 1.9, "d": 0.65, "style": "quad", "finish": "matte" }
				},
				"larder": { "w": 0.36 }
			}
		},
		{
			"label": "Narrow",
			"set": {},
			"modules": {
				"fridge": {
					"w": 0.74,
					"fridge": { "w": 0.7, "h": 1.85, "d": 0.6, "style": "french", "finish": "glass" }
				},
				"larder": { "w": 0.46 }
			}
		}
	]
}
```

A base module of type `fridge` gets side panels and cupboards above that close every gap between the fridge and `w`. Upper modules can be `door`, `hood` (slim hood under a cabinet), `wallhood` (`style: "cylinder" | "ellipse"`, `hoodW`, `hoodH`, `hoodD`), `shelf` (open shelf in the `shelf` material) or `gap`.

### Object catalog

| Type                                                 | Size keys                 | Parts (`materials`)                                              |
| ---------------------------------------------------- | ------------------------- | ---------------------------------------------------------------- |
| `sofa`                                               | `w`, `d`                  | `body`, `cushions` (list), `throw`; `style: "leather" \| "soft"` |
| `island`                                             | `w`, `d`, `h`, `overhang` | `fronts`, `worktop`                                              |
| `stool`                                              | `h`                       | `body`, `legs`                                                   |
| `armchair`                                           | `w`, `d`                  | as `sofa`                                                        |
| `table`                                              | `w`, `d`, `h`             | `top`, `legs`; `style: "round"`                                  |
| `coffeeTable`                                        | `w`, `d`, `h`             | `top`, `base`                                                    |
| `sideTable`                                          | `r`, `h`                  | `body`                                                           |
| `chair`                                              | –                         | `body`, `legs`                                                   |
| `bed`                                                | `w`, `d`                  | `frame`, `mattress`, `bedding`, `pillows`                        |
| `wardrobe`                                           | `w`, `d`, `h`             | `body`, `fronts`, `handles`                                      |
| `lowCabinet`                                         | `w`, `d`, `h`             | `body`, `fronts`, `handles`                                      |
| `displayCabinet`                                     | `w`, `d`, `h`             | `body`, `glass`, `handles`                                       |
| `rug`                                                | `w`, `d`                  | `body`                                                           |
| `plant`                                              | `h`                       | `pot`, `leaves`; `style: "trailing"` for a shelf plant           |
| `painting`                                           | `w`, `h`                  | `art`                                                            |
| `pendant`                                            | `drop`                    | `metal`, `shade`; `style: "globes" \| "dome" \| "spiral"`        |
| `floorLamp`                                          | `h`                       | `metal`, `shade`                                                 |
| `trackLight`                                         | `w`, `spots`              | `body`                                                           |
| `vase`, `bowl`, `herbPot`, `bottles`, `cuttingBoard` | –                         | `body` / `pot`                                                   |
| `box`                                                | `w`, `d`, `h`             | `body`                                                           |
| `model`                                              | `w`, `d`, `h` or `scale`  | uses the model's own materials; `src` is a URL or data URI       |

`style: "soft"` sofas take extra keys: `h`, `seatHeight`, `armWidth`, `armHeight`, `channels` (number of puffy seat rolls, `0` for a smooth seat), `chaise: "left" | "right"` (as seen when facing the sofa) with `chaiseW` and `chaiseD`, and `accents: "balls" | "pillows"`. With `align: "back"`, `x` and `y` mark the middle of an object's back edge, so options can swap sofas of different depths against the same wall.

`rot` is the direction the front of an object faces: `0` = towards +y, `90` = +x, `180` = −y, `270` = −x. Wall-mounted items (paintings) use the point on the wall surface as `x`, `y` and their bottom edge as `z`.

### Loading designs

- **Load file** or drag a `.json` onto the page (works with the file picker on phones too).
- **Paste JSON** into the text box.
- Examples open from the URL hash, e.g. `…/roomframe/#open-plan`.
- **Download** or **Copy** saves the current design with any changed options.

## Deploying to GitHub Pages

The workflow in `.github/workflows/deploy.yml` builds and deploys on every push to `main`. In the repository settings, under **Pages**, set the source to **GitHub Actions**. The base path is taken from the repository name.

## Project layout

```
src/lib/engine     rendering engine (framework-independent TypeScript)
src/lib/schema     design types and validation
src/routes         Svelte UI
src/service-worker offline cache
static/examples    example designs
static/schema      JSON Schema of the design format
```

## License

[MIT](LICENSE)
