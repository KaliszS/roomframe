/** A plain string, or a map of language code to string, e.g. `{ "en": "Kitchen", "pl": "Kuchnia" }`. */
export type Text = string | Record<string, string>;

export type Vec2 = [number, number];
/** `[x, y]` on the plan, optionally followed by the height above the floor. */
export type Point = [number, number] | [number, number, number];

export type MaterialType =
	| 'solid'
	| 'paint'
	| 'wood'
	| 'fabric'
	| 'metal'
	| 'glass'
	| 'emissive'
	| 'image'
	| 'art'
	| 'tile'
	| 'stone';

export interface MaterialDef {
	type?: MaterialType;
	/** Base colour as `#rrggbb`. For wood this is the light tone. */
	color?: string;
	/** Second colour: dark tone of wood grain, grout of tiles, veins of stone. */
	color2?: string;
	roughness?: number;
	metalness?: number;
	opacity?: number;
	/** Wood only: plank width and length in metres. Use it for floors. */
	/** Borrow another material's look by id, e.g. a sticker in the worktop's pattern. Empty string: none. */
	copy?: string;
	plank?: Vec2;
	/** Plank floors only: four-sided V-groove (bevelled) edges. */
	bevel?: boolean;
	/** Tiles only: tile width and height in metres. */
	tile?: Vec2;
	/** Clear lacquer layer, 0–1 (stone worktops, glossy fronts). */
	clearcoat?: number;
	/** Roughness of the lacquer layer, 0–1 (low = glossy, high = satin). */
	clearcoatRoughness?: number;
	/**
	 * Fabric: `knit` draws a woven pattern (rugs). Tiles: `hex` lays upright hexagons, `leaf`
	 * upright leaves, `chevron` a 45° zigzag where `tile` is [column width, vertical pitch].
	 */
	pattern?: 'plain' | 'knit' | 'squares' | 'hex' | 'chevron' | 'leaf';
	/** Mosaic tiles only: colour of marble veins. Empty string: none. */
	vein?: string;
	/** Tiles only: colours mixed at random between pieces (mosaics). Empty list: use `color`. */
	colors?: string[];
	/** Image texture URL (relative, absolute with CORS, or a data URI). */
	src?: string;
	/** Images only: real size `[width, height]` in metres of the picture, which then repeats. */
	size?: Vec2;
	/** Emissive colour and strength (lamps, LED strips). */
	emissive?: string;
	intensity?: number;
	/** Hide every part that uses this material (e.g. "no handles"). */
	hidden?: boolean;
	/** Human-readable name, shown nowhere but handy in files. */
	label?: Text;
}

/** A material id from `materials` or the built-ins, a `#rrggbb` colour, or an inline definition. */
export type MaterialRef = string | MaterialDef;

export type OpeningType = 'window' | 'balcony-door' | 'door' | 'passage';

export interface Opening {
	/** Index of the wall: wall `i` runs from `outline[i]` to `outline[i + 1]`. */
	wall: number;
	/** Distance along the wall where the opening starts and ends, in metres. */
	from: number;
	to: number;
	type: OpeningType;
	/** Height of the window sill (windows only). */
	sill?: number;
	/** Height of the top of the opening. */
	top?: number;
	/** Draw a radiator under a window (default `true`). */
	radiator?: boolean;
}

export interface Partition {
	x0: number;
	x1: number;
	y0: number;
	y1: number;
	height?: number;
	/** Doors and plain passages, measured along the longer side from its lower coordinate. */
	doors?: PartitionDoor[];
}
export interface PartitionDoor {
	from: number;
	to: number;
	top?: number;
	type?: 'door' | 'passage';
	material?: MaterialRef;
}

/** A covered area on the inner face of a wall, e.g. tiles behind a kitchen. */
export interface Finish {
	wall: number;
	/** Distance along the wall in metres; defaults to the whole wall. */
	from?: number;
	to?: number;
	bottom: number;
	top: number;
	material: MaterialRef;
}

export interface Room {
	height: number;
	wallThickness?: number;
	/** Inner outline of the room in metres, counter-clockwise, as seen from above. */
	outline: Vec2[];
	openings?: Opening[];
	partitions?: Partition[];
	finishes?: Finish[];
	balcony?: { wall: number; depth?: number };
	labels?: { text: Text; x: number; y: number }[];
	/** Override the dimension label of a wall, keyed by wall index. */
	wallLabels?: Record<string, Text>;
	materials?: {
		floor?: MaterialRef;
		walls?: MaterialRef;
		ceiling?: MaterialRef;
		frames?: MaterialRef;
		trim?: MaterialRef;
	};
}

export type BaseModuleType =
	'door' | 'drawers' | 'oven' | 'sink' | 'dishwasher' | 'blind' | 'gap' | 'tall' | 'fridge';

/** Free-standing fridge; the unit around it adapts, so no gaps are left. Sizes in metres. */
export interface FridgeSpec {
	w: number;
	h: number;
	d: number;
	/** `quad`: four doors; `french`: two doors above two drawers. */
	style?: 'quad' | 'french';
	finish?: 'matte' | 'glass';
}

export interface BaseModule {
	/** Id that options can point at to change this module. */
	id?: string;
	/** Fridge modules only; `w` of the module includes the side panels. */
	fridge?: FridgeSpec;
	w: number;
	type?: BaseModuleType;
	/** Number of doors (door, sink). */
	doors?: number;
	/** Number of drawers (drawers). */
	n?: number;
	/** Drawer front heights from the bottom; the last drawer takes the rest. */
	heights?: number[];
	/** Front heights of a tall unit from the bottom. */
	fronts?: number[];
	/** Put a hob on the worktop above this module. */
	hob?: boolean;
	/** Put a sink in the worktop above this module. */
	sink?: boolean;
	/** Sink width in metres. From 0.5 m it becomes a sink with a draining board. */
	sinkWidth?: number;
	/** Which end of a sink with a draining board holds the bowl (default `end`). */
	bowl?: 'start' | 'end';
	/** Where the sink sits within the module (default `center`). */
	sinkAlign?: 'start' | 'center' | 'end';
}

export interface UpperModule {
	/** Id that options can point at to change this module. */
	id?: string;
	w: number;
	/** `hood`: slim hood under a cabinet; `wallhood`: free-hanging hood; `shelf`: open shelf. */
	type?: 'door' | 'hood' | 'wallhood' | 'shelf' | 'gap';
	/** Wall hoods only: shape and size in metres. */
	style?: 'cylinder' | 'ellipse';
	hoodW?: number;
	hoodH?: number;
	hoodD?: number;
}

export interface KitchenRun {
	/** Point on the wall where the run starts. */
	start: Vec2;
	/** Unit vector along the wall, e.g. `[1, 0]`. */
	along: Vec2;
	/** Unit vector from the wall into the room, e.g. `[0, -1]`. */
	into: Vec2;
	base?: BaseModule[];
	upper?: { offset?: number; modules: UpperModule[] };
	/** Draw a splashback on the wall behind the base units (default `true`). */
	splashback?: boolean;
}

export interface Kitchen {
	height?: number;
	depth?: number;
	plinth?: number;
	tallHeight?: number;
	upperBottom?: number;
	upperTop?: number;
	upperDepth?: number;
	led?: boolean;
	/** `bar`: handle bars; `gola`: recessed channel profiles; `none`: push-to-open. */
	handleStyle?: 'bar' | 'gola' | 'none';
	materials?: {
		fronts?: MaterialRef;
		/** Defaults to a darker shade of the fronts. */
		carcass?: MaterialRef;
		plinth?: MaterialRef;
		worktop?: MaterialRef;
		splashback?: MaterialRef;
		handles?: MaterialRef;
		/** Channel profiles when `handleStyle` is `gola`; defaults to the handles material. */
		gola?: MaterialRef;
		tap?: MaterialRef;
		sink?: MaterialRef;
		/** Fronts of the wall units; defaults to `fronts`. */
		upperFronts?: MaterialRef;
		/** Fronts of tall units (e.g. a built-in fridge); defaults to `fronts`. */
		tallFronts?: MaterialRef;
		/** Open shelves; defaults to `upperFronts`. */
		shelf?: MaterialRef;
		/** Panel in front of a slim hood (usually like the fronts); hide it to show the hood. */
		hoodCover?: MaterialRef;
	};
	runs: KitchenRun[];
}

export interface DesignObject {
	type: string;
	/** Id that options can point at to change this object. */
	id?: string;
	/** Id of an object this one moves and turns with, e.g. chairs with their table. */
	with?: string;
	/** `back`: `x`, `y` mark the middle of the back edge instead of the centre. */
	align?: 'center' | 'back';
	/** Leave the object out of the scene (options can bring it back). */
	hidden?: boolean;
	/** Optional name, shown in the models list. */
	name?: string;
	x: number;
	y: number;
	/** Height of the object's base above the floor. */
	z?: number;
	/** Direction the front faces, in degrees: 0 = +y, 90 = +x, 180 = −y, 270 = −x. */
	rot?: number;
	w?: number;
	d?: number;
	h?: number;
	r?: number;
	style?: string;
	/** Material per part, e.g. `{ "body": "fabric", "legs": "#4b3022" }`. */
	materials?: Record<string, MaterialRef | MaterialRef[]>;
	/** Models only: URL or data URI of a .glb/.gltf file. */
	src?: string;
	/** Models only: uniform scale when w/d/h are not given. */
	scale?: number;
	[key: string]: unknown;
}

export interface View {
	name: Text;
	eye: Point;
	look: Point;
	fov?: number;
}

export interface OptionChoice {
	label: Text;
	/** Properties merged into the target material(s); `{}` when the choice changes only objects. */
	set: MaterialDef;
	/** Properties merged into the target object(s), e.g. another table style and size. */
	props?: Partial<DesignObject>;
	/** Changes to kitchen modules, by module id, e.g. another fridge or hood. */
	modules?: Record<string, Partial<BaseModule> & Partial<UpperModule>>;
	/** Changes to several objects at once, by object id, e.g. a whole furniture layout. */
	objects?: Record<string, Partial<DesignObject>>;
	/** Swatch colour; defaults to `set.color`. */
	swatch?: string;
	/** Manufacturer's colour code, e.g. `K023 SU`. Shown on demand. */
	code?: string;
	/** Manufacturer or product line shown under the choice name. */
	brand?: string;
	/** Short note about the material, e.g. `{ "en": "acrylic", "pl": "akryl" }`. */
	note?: Text;
}

export interface DesignOption {
	id: string;
	label: Text;
	/** Material id(s) from `materials` that the choices change; `[]` for none. */
	material: string | string[];
	/** Object id(s) that the choices change through `props`. */
	object?: string | string[];
	choices: OptionChoice[];
	/** Offer a colour picker in addition to the choices. */
	custom?: boolean;
}

export interface Design {
	$schema?: string;
	version: 1;
	name: Text;
	room: Room;
	materials?: Record<string, MaterialDef>;
	kitchen?: Kitchen;
	objects?: DesignObject[];
	views?: View[];
	options?: DesignOption[];
}
