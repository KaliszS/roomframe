import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import type { Design, DesignObject, MaterialRef, Text } from '../schema/types';
import { V } from './util';

type P2 = [number, number];
/** Floor area taken by something, as plan corners, with the heights it spans. */
interface Block {
	pts: P2[];
	lo: number;
	hi: number;
	index?: number;
}

export interface EditState {
	/** Index in `design.objects`, or -1 when nothing is selected. */
	index: number;
	type: string;
	name: Text;
	rot: number;
	w?: number;
	d?: number;
	resizable: boolean;
	/** The selection overlaps a wall, the kitchen or other furniture. */
	collides: boolean;
	canUndo: boolean;
	/** The selection is being dragged right now. */
	dragging: boolean;
}

/** What the editor needs from the engine. */
export interface EditHost {
	el: HTMLElement;
	canvas: HTMLCanvasElement;
	camera: THREE.PerspectiveCamera;
	design(): Design;
	node(i: number): THREE.Group | undefined;
	place(i: number): void;
	rebuild(i: number): void;
	rebuildAll(): void;
	/** Appends an object and returns its index. */
	push(o: DesignObject): number;
	drop(i: number): void;
	changed(dragging: boolean): void;
	setDragging(on: boolean): void;
	notify(s: EditState): void;
}

export const OBJECT_NAMES: Record<string, Text> = {
	sofa: { en: 'Sofa', pl: 'Sofa' },
	armchair: { en: 'Armchair', pl: 'Fotel' },
	coffeeTable: { en: 'Coffee table', pl: 'Stolik kawowy' },
	sideTable: { en: 'Side table', pl: 'Stolik pomocniczy' },
	table: { en: 'Table', pl: 'Stół' },
	chair: { en: 'Chair', pl: 'Krzesło' },
	stool: { en: 'Bar stool', pl: 'Hoker' },
	island: { en: 'Kitchen island', pl: 'Wyspa' },
	rug: { en: 'Rug', pl: 'Dywan' },
	plant: { en: 'Plant', pl: 'Roślina' },
	floorLamp: { en: 'Floor lamp', pl: 'Lampa stojąca' },
	lowCabinet: { en: 'Low cabinet', pl: 'Komoda' },
	displayCabinet: { en: 'Display cabinet', pl: 'Witryna' },
	wardrobe: { en: 'Wardrobe', pl: 'Szafa' },
	bed: { en: 'Bed', pl: 'Łóżko' },
	painting: { en: 'Picture', pl: 'Obraz' },
	pendant: { en: 'Pendant lamp', pl: 'Lampa wisząca' },
	trackLight: { en: 'Track light', pl: 'Szyna z reflektorami' },
	vase: { en: 'Vase', pl: 'Wazon' },
	bowl: { en: 'Bowl', pl: 'Misa' },
	herbPot: { en: 'Herb pot', pl: 'Doniczka' },
	utensils: { en: 'Utensils', pl: 'Przybory' },
	cuttingBoard: { en: 'Cutting board', pl: 'Deska' },
	bottles: { en: 'Bottles', pl: 'Butelki' },
	box: { en: 'Box', pl: 'Bryła' },
	model: { en: '3D model', pl: 'Model 3D' }
};

/** Furniture offered in the "add" menu, with starting sizes. */
export const ADDABLE: Partial<DesignObject>[] = [
	{ type: 'island', w: 1.8, d: 0.9, h: 0.9 },
	{ type: 'stool' },
	{ type: 'table', w: 1.6, d: 0.9 },
	{ type: 'chair' },
	{ type: 'sofa', w: 2.2, d: 0.95 },
	{ type: 'armchair' },
	{ type: 'coffeeTable', w: 1.1, d: 0.6 },
	{ type: 'sideTable' },
	{ type: 'rug', w: 1.6, d: 2.3 },
	{ type: 'lowCabinet', w: 1.6, d: 0.42, h: 0.5 },
	{ type: 'displayCabinet', w: 1.1, d: 0.45, h: 2.1 },
	{ type: 'wardrobe', w: 1.2, d: 0.6, h: 2.3 },
	{ type: 'bed', w: 1.6, d: 2.1 },
	{ type: 'plant', h: 1.5 },
	{ type: 'floorLamp' }
];

const RESIZABLE = new Set(
	ADDABLE.filter((o) => o.w !== undefined).map((o) => o.type as string)
).add('box');
const SEATS = new Set(['chair', 'stool']);
const TABLES = new Set(['table', 'island']);
const SNAP = 0.06;

const dot = (a: P2, b: P2) => a[0] * b[0] + a[1] * b[1];
const inside = (p: P2, poly: P2[]) => {
	let r = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const [xi, yi] = poly[i],
			[xj, yj] = poly[j];
		if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) r = !r;
	}
	return r;
};
const centre = (pts: P2[]): P2 => [
	pts.reduce((a, p) => a + p[0], 0) / pts.length,
	pts.reduce((a, p) => a + p[1], 0) / pts.length
];
/** Pulls the corners towards the middle by a few millimetres, so touching is not overlapping. */
const shrink = (pts: P2[], e = 0.006): P2[] => {
	const c = centre(pts);
	return pts.map(([x, y]) => {
		const l = Math.hypot(x - c[0], y - c[1]) || 1;
		return [x - ((x - c[0]) / l) * e, y - ((y - c[1]) / l) * e];
	});
};
/** Separating-axis test for convex outlines. */
function overlap(a: P2[], b: P2[]) {
	for (const poly of [a, b])
		for (let i = 0; i < poly.length; i++) {
			const p = poly[i],
				q = poly[(i + 1) % poly.length],
				n: P2 = [q[1] - p[1], p[0] - q[0]];
			const pa = a.map((v) => dot(v, n)),
				pb = b.map((v) => dot(v, n));
			if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false;
		}
	return true;
}
/** Distance from `o` along unit `d` to segment `a`–`b`, or Infinity. */
function hit(o: P2, d: P2, a: P2, b: P2) {
	const ex = b[0] - a[0],
		ey = b[1] - a[1],
		det = ex * d[1] - ey * d[0];
	if (Math.abs(det) < 1e-9) return Infinity;
	const wx = a[0] - o[0],
		wy = a[1] - o[1];
	const t = (ex * wy - ey * wx) / det,
		s = (d[0] * wy - d[1] * wx) / det;
	return t > -1e-4 && s >= 0 && s <= 1 ? Math.max(0, t) : Infinity;
}

/** Selecting, dragging, turning and resizing furniture, with live clearances. */
export class FurnitureEditor {
	readonly overlay = new THREE.Group();
	private on = false;
	private sel = -1;
	private ray = new THREE.Raycaster();
	private boxes = new WeakMap<THREE.Object3D, THREE.Box3>();
	private history: string[] = [];
	private solid: Block[] = [];
	private drag: null | {
		id: number;
		start: P2;
		anchor: THREE.Vector3;
		from: { i: number; x: number; y: number }[];
		moved: boolean;
	} = null;
	private tap: P2 | null = null;
	private ok = new THREE.MeshBasicMaterial({
		color: '#ffd400',
		transparent: true,
		opacity: 0.95,
		depthTest: false
	});
	private bad = new THREE.MeshBasicMaterial({
		color: '#e5341d',
		transparent: true,
		opacity: 0.95,
		depthTest: false
	});
	private gapMat = new THREE.MeshBasicMaterial({
		color: '#111111',
		transparent: true,
		opacity: 0.8,
		depthTest: false
	});

	constructor(private host: EditHost) {
		this.overlay.renderOrder = 10;
		// Capture phase on the container: furniture takes the pointer before the camera controls.
		host.el.addEventListener('pointerdown', this.down, true);
		window.addEventListener('pointermove', this.move);
		window.addEventListener('pointerup', this.up);
		window.addEventListener('pointercancel', this.up);
		window.addEventListener('keydown', this.key);
	}

	dispose() {
		this.host.el.removeEventListener('pointerdown', this.down, true);
		window.removeEventListener('pointermove', this.move);
		window.removeEventListener('pointerup', this.up);
		window.removeEventListener('pointercancel', this.up);
		window.removeEventListener('keydown', this.key);
		this.clearOverlay();
		for (const m of [this.ok, this.bad, this.gapMat]) m.dispose();
	}

	/** Call after a new design is loaded. */
	reset() {
		this.history = [];
		this.sel = -1;
		this.drag = null;
		this.solid = this.fixedBlocks();
		this.refresh();
	}

	/** Call after the kitchen changes. */
	refreshFixed() {
		this.solid = this.fixedBlocks();
		this.refresh();
	}

	get active() {
		return this.on;
	}

	setActive(on: boolean) {
		this.on = on;
		if (!on) this.sel = -1;
		this.refresh();
	}

	select(i: number) {
		this.sel = i;
		this.refresh();
	}

	/** Remembers the current furniture, so the next change can be undone. */
	remember() {
		const s = JSON.stringify(this.objects());
		if (this.history.at(-1) === s) return;
		this.history.push(s);
		if (this.history.length > 60) this.history.shift();
	}

	undo() {
		const s = this.history.pop();
		if (!s) return;
		this.host.design().objects = JSON.parse(s);
		this.host.rebuildAll();
		if (this.sel >= this.objects().length) this.sel = -1;
		this.host.changed(false);
		this.refresh();
	}

	/** Turns the selection, and whatever belongs to it, to `deg` degrees. */
	rotateTo(deg: number) {
		const o = this.objects()[this.sel];
		if (!o || !Number.isFinite(deg)) return;
		this.remember();
		const was = this.block(this.sel);
		const next = ((Math.round(deg) % 360) + 360) % 360,
			by = next - (o.rot ?? 0),
			a = (by * Math.PI) / 180;
		for (const i of this.followers(this.sel)) {
			const f = this.objects()[i],
				dx = f.x - o.x,
				dy = f.y - o.y;
			f.x = +(o.x + dx * Math.cos(a) + dy * Math.sin(a)).toFixed(3);
			f.y = +(o.y - dx * Math.sin(a) + dy * Math.cos(a)).toFixed(3);
			f.rot = ((((f.rot ?? 0) + by) % 360) + 360) % 360;
			this.host.place(i);
		}
		o.rot = next;
		this.host.place(this.sel);
		// Turn around the middle, also for objects placed by their back edge.
		const now = this.block(this.sel);
		if (was && now) {
			const [p, q] = [centre(was.pts), centre(now.pts)];
			o.x += p[0] - q[0];
			o.y += p[1] - q[1];
		}
		this.moveTo([o.x, o.y], [], false);
		this.host.place(this.sel);
		this.host.changed(false);
		this.refresh();
	}

	rotateBy(deg: number) {
		this.rotateTo((this.objects()[this.sel]?.rot ?? 0) + deg);
	}

	resize(key: 'w' | 'd', metres: number) {
		const o = this.objects()[this.sel];
		if (!o || !Number.isFinite(metres)) return;
		this.remember();
		o[key] = Math.min(6, Math.max(0.2, +metres.toFixed(3)));
		this.host.rebuild(this.sel);
		this.host.changed(false);
		this.refresh();
	}

	remove() {
		if (!this.objects()[this.sel]) return;
		this.remember();
		const all = [this.sel, ...this.followers(this.sel)].sort((a, b) => b - a);
		for (const i of all) this.host.drop(i);
		this.sel = -1;
		this.host.changed(false);
		this.refresh();
	}

	duplicate() {
		const o = this.objects()[this.sel];
		if (!o) return;
		this.remember();
		const copy = structuredClone(o);
		delete copy.id;
		this.sel = this.insert(copy);
		this.host.changed(false);
		this.refresh();
	}

	add(kind: Partial<DesignObject>) {
		this.remember();
		const c = centre(this.host.design().room.outline as P2[]);
		const k = this.host.design().kitchen?.materials,
			materials: Record<string, MaterialRef> = {};
		if (kind.type === 'island') {
			if (k?.fronts) materials.fronts = k.fronts;
			if (k?.worktop) materials.worktop = k.worktop;
		}
		this.sel = this.insert({
			...kind,
			...(Object.keys(materials).length ? { materials } : {}),
			type: kind.type!,
			x: c[0],
			y: c[1],
			rot: 0
		});
		this.host.changed(false);
		this.refresh();
	}

	/** Adds an object at the free spot closest to where it asks to be. */
	private insert(o: DesignObject) {
		const i = this.host.push(o),
			obj = this.objects()[i],
			c: P2 = [o.x, o.y];
		const tries: P2[] = [];
		for (let a = -16; a <= 16; a++)
			for (let b = -16; b <= 16; b++) tries.push([c[0] + a * 0.25, c[1] + b * 0.25]);
		tries.sort(
			(p, q) => Math.hypot(p[0] - c[0], p[1] - c[1]) - Math.hypot(q[0] - c[0], q[1] - c[1])
		);
		for (const p of [...tries, c]) {
			[obj.x, obj.y] = [+p[0].toFixed(3), +p[1].toFixed(3)];
			this.host.place(i);
			if (!this.collides([i])) break;
		}
		return i;
	}

	// ---------- geometry ----------

	private objects() {
		return (this.host.design().objects ??= []);
	}

	/** Objects that move along: those tied with `with`, and things standing on top. */
	private followers(i: number): number[] {
		const all = this.objects(),
			o = all[i];
		if (!o) return [];
		const own = this.block(i);
		return all.flatMap((f, j) => {
			if (j === i || f.hidden) return [];
			if (f.with && f.with === o.id) return [j];
			const on =
				!f.with &&
				(f.z ?? 0) > 0.2 &&
				own &&
				Math.abs((f.z ?? 0) - own.hi) < 0.04 &&
				inside([f.x, f.y], own.pts);
			return on ? [j] : [];
		});
	}

	private block(i: number): Block | null {
		const g = this.host.node(i);
		if (!g || !g.children.length) return null;
		let b = this.boxes.get(g);
		if (!b) {
			b = new THREE.Box3();
			g.updateMatrixWorld(true);
			const inv = g.matrixWorld.clone().invert(),
				t = new THREE.Box3();
			g.traverse((x) => {
				const m = x as THREE.Mesh;
				if (!m.isMesh) return;
				if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
				b!.union(t.copy(m.geometry.boundingBox!).applyMatrix4(inv.clone().multiply(m.matrixWorld)));
			});
			// Models still loading have no geometry yet.
			if (b.isEmpty()) return null;
			this.boxes.set(g, b);
		}
		const c = Math.cos(g.rotation.y),
			s = Math.sin(g.rotation.y);
		const pts = (
			[
				[b.min.x, b.min.z],
				[b.max.x, b.min.z],
				[b.max.x, b.max.z],
				[b.min.x, b.max.z]
			] as P2[]
		).map(([x, z]): P2 => [g.position.x + c * x + s * z, -(g.position.z - s * x + c * z)]);
		return { pts, lo: g.position.y + b.min.y, hi: g.position.y + b.max.y, index: i };
	}

	/** Kitchen units and partitions (door openings stay free). */
	private fixedBlocks(): Block[] {
		const out: Block[] = [],
			d = this.host.design(),
			k = d.kitchen;
		const rect = (x0: number, x1: number, y0: number, y1: number): P2[] => [
			[x0, y0],
			[x1, y0],
			[x1, y1],
			[x0, y1]
		];
		for (const r of k?.runs ?? []) {
			let s = 0;
			for (const m of r.base ?? []) {
				const a = s,
					b = (s += m.w),
					D = (k!.depth ?? 0.6) + 0.02;
				if (m.type === 'gap') continue;
				const at = (u: number, t: number): P2 => [
					r.start[0] + r.along[0] * u + r.into[0] * t,
					r.start[1] + r.along[1] * u + r.into[1] * t
				];
				out.push({
					pts: [at(a, 0), at(b, 0), at(b, D), at(a, D)],
					lo: 0,
					hi:
						m.type === 'tall' || m.type === 'fridge' ? (k!.tallHeight ?? 2.25) : (k!.height ?? 0.9)
				});
			}
		}
		for (const p of d.room.partitions ?? []) {
			const x0 = Math.min(p.x0, p.x1),
				x1 = Math.max(p.x0, p.x1),
				y0 = Math.min(p.y0, p.y1),
				y1 = Math.max(p.y0, p.y1),
				alongX = x1 - x0 >= y1 - y0,
				o = alongX ? x0 : y0,
				L = alongX ? x1 - x0 : y1 - y0;
			let s = 0;
			for (const q of [...(p.doors ?? [])]
				.sort((a, b) => a.from - b.from)
				.concat({ from: L, to: L })) {
				if (q.from - s > 0.01)
					out.push({
						pts: alongX ? rect(o + s, o + q.from, y0, y1) : rect(x0, x1, o + s, o + q.from),
						lo: 0,
						hi: p.height ?? d.room.height
					});
				s = q.to;
			}
		}
		return out;
	}

	/** Everything the objects in `own` could bump into. */
	private obstacles(own: number[]): Block[] {
		return [
			...this.solid,
			...this.objects().flatMap((o, i) => {
				if (own.includes(i) || o.hidden) return [];
				const b = this.block(i);
				return b ? [b] : [];
			})
		];
	}

	private meets(a: Block, b: Block) {
		// Rugs and other flat things never block; neither do lamps hanging above furniture.
		if (a.hi - a.lo < 0.05 || b.hi - b.lo < 0.05) return false;
		if (Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) < 0.03) return false;
		const ta = a.index === undefined ? '' : this.objects()[a.index].type,
			tb = b.index === undefined ? '' : this.objects()[b.index].type;
		// Chairs tuck under tables.
		return !((SEATS.has(ta) && TABLES.has(tb)) || (SEATS.has(tb) && TABLES.has(ta)));
	}

	private collides(own: number[]) {
		const P = this.host.design().room.outline as P2[],
			obs = this.obstacles(own);
		return own.some((i) => {
			const b = this.block(i);
			if (!b || b.hi - b.lo < 0.05) return false;
			const q = shrink(b.pts);
			if (q.some((p) => !inside(p, P)) || P.some((p) => inside(p, q))) return true;
			return obs.some((x) => this.meets(b, x) && overlap(q, x.pts));
		});
	}

	/** Moves the selection to `p`, keeping it inside the room and snapping it to walls. */
	private moveTo(p: P2, from: { i: number; x: number; y: number }[], snap = true) {
		const o = this.objects()[this.sel],
			P = this.host.design().room.outline as P2[];
		if (!o) return;
		// The object's middle has to stay in the room; its reference point may sit on a wall.
		const b0 = this.block(this.sel),
			m0 = b0 ? centre(b0.pts) : ([o.x, o.y] as P2),
			off: P2 = [m0[0] - o.x, m0[1] - o.y];
		if (!inside([p[0] + off[0], p[1] + off[1]], P)) return;
		[o.x, o.y] = p;
		this.host.place(this.sel);
		for (let pass = 0; pass < 2; pass++)
			for (let i = 0; i < P.length; i++) {
				const b = this.block(this.sel);
				if (!b) break;
				const a = P[i],
					c = P[(i + 1) % P.length],
					L = Math.hypot(c[0] - a[0], c[1] - a[1]),
					u: P2 = [(c[0] - a[0]) / L, (c[1] - a[1]) / L];
				// Inward normal, whichever way the outline runs.
				let n: P2 = [-u[1], u[0]];
				if (!inside([(a[0] + c[0]) / 2 + n[0] * 0.01, (a[1] + c[1]) / 2 + n[1] * 0.01], P))
					n = [-n[0], -n[1]];
				const rel = b.pts.map((q): P2 => [q[0] - a[0], q[1] - a[1]]),
					along = rel.map((q) => dot(q, u));
				if (Math.max(...along) < 0.02 || Math.min(...along) > L - 0.02) continue;
				if (dot([o.x + off[0] - a[0], o.y + off[1] - a[1]], n) < -0.01) continue;
				const gap = Math.min(...rel.map((q) => dot(q, n)));
				if (gap < 0 || (snap && gap < SNAP)) {
					o.x -= n[0] * gap;
					o.y -= n[1] * gap;
					this.host.place(this.sel);
				}
			}
		o.x = +o.x.toFixed(3);
		o.y = +o.y.toFixed(3);
		this.host.place(this.sel);
		const lead = from.find((f) => f.i === this.sel);
		if (!lead) return;
		for (const f of from) {
			if (f.i === this.sel) continue;
			const q = this.objects()[f.i];
			q.x = +(f.x + o.x - lead.x).toFixed(3);
			q.y = +(f.y + o.y - lead.y).toFixed(3);
			this.host.place(f.i);
		}
	}

	// ---------- overlay ----------

	private clearOverlay() {
		this.overlay.traverse((x) => {
			(x as THREE.Mesh).geometry?.dispose();
			if (x instanceof CSS2DObject) x.element.remove();
		});
		this.overlay.clear();
	}

	private strip(a: P2, b: P2, w: number, mat: THREE.Material) {
		const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
		const m = new THREE.Mesh(new THREE.PlaneGeometry(L, w).rotateX(-Math.PI / 2), mat);
		m.position.set((a[0] + b[0]) / 2, 0.016, -(a[1] + b[1]) / 2);
		m.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
		m.renderOrder = 10;
		this.overlay.add(m);
	}

	/** Redraws the outline and clearances of the selection and reports its state. */
	refresh() {
		this.clearOverlay();
		const o = this.objects()[this.sel],
			b = this.on && o && !o.hidden ? this.block(this.sel) : null;
		let collides = false;
		if (b) {
			const own = [this.sel, ...this.followers(this.sel)];
			collides = this.collides(own);
			b.pts.forEach((p, i) =>
				this.strip(p, b.pts[(i + 1) % 4], 0.03, collides ? this.bad : this.ok)
			);
			// Distances mean nothing while things overlap.
			if (!collides) this.gaps(b, own);
		}
		this.host.notify({
			index: b ? this.sel : -1,
			type: o?.type ?? '',
			name: o?.name ?? OBJECT_NAMES[o?.type ?? ''] ?? o?.type ?? '',
			rot: o?.rot ?? 0,
			w: o?.w,
			d: o?.d,
			resizable: !!o && RESIZABLE.has(o.type) && o.w !== undefined && o.d !== undefined,
			collides,
			canUndo: this.history.length > 0,
			dragging: !!this.drag?.moved
		});
	}

	/** Shortest free distance from each side to the next wall, unit or piece of furniture. */
	private gaps(b: Block, own: number[]) {
		const P = this.host.design().room.outline as P2[],
			segs: [P2, P2][] = P.map((p, i) => [p, P[(i + 1) % P.length]]);
		for (const x of this.obstacles(own)) {
			if (x.hi - x.lo < 0.05 || Math.min(b.hi, x.hi) - Math.max(b.lo, x.lo) < 0.03) continue;
			x.pts.forEach((p, i) => segs.push([p, x.pts[(i + 1) % x.pts.length]]));
		}
		const c = centre(b.pts);
		b.pts.forEach((p, i) => {
			const q = b.pts[(i + 1) % 4],
				L = Math.hypot(q[0] - p[0], q[1] - p[1]);
			if (L < 0.01) return;
			let n: P2 = [(q[1] - p[1]) / L, (p[0] - q[0]) / L];
			if (dot([(p[0] + q[0]) / 2 - c[0], (p[1] + q[1]) / 2 - c[1]], n) < 0) n = [-n[0], -n[1]];
			let best = Infinity,
				at: P2 = p;
			// From the middle outwards, so equal distances are shown at the middle.
			for (const k of [0.5, 0.35, 0.65, 0.2, 0.8, 0.08, 0.92, 0.01, 0.99]) {
				const s: P2 = [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
				for (const [u, v] of segs) {
					const t = hit(s, n, u, v);
					if (t < best - 0.004) ((best = t), (at = s));
				}
			}
			if (!Number.isFinite(best) || best < 0.01) return;
			const end: P2 = [at[0] + n[0] * best, at[1] + n[1] * best];
			this.strip(at, end, 0.014, this.gapMat);
			const el = document.createElement('div');
			el.className = 'rf-dim';
			el.textContent = `${Math.round(best * 100)} cm`;
			const label = new CSS2DObject(el);
			label.position.copy(V((at[0] + end[0]) / 2, 0.02, -(at[1] + end[1]) / 2));
			this.overlay.add(label);
		});
	}

	// ---------- pointer and keyboard ----------

	private ndc(x: number, y: number) {
		const r = this.host.canvas.getBoundingClientRect();
		return new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
	}

	private pick(x: number, y: number) {
		this.ray.setFromCamera(this.ndc(x, y), this.host.camera);
		const nodes = this.objects().flatMap((_, i) => this.host.node(i) ?? []);
		const h = this.ray.intersectObjects(nodes, true)[0];
		let n: THREE.Object3D | null = h?.object ?? null;
		while (n && !nodes.includes(n as THREE.Group)) n = n.parent;
		return n ? this.objects().findIndex((_, i) => this.host.node(i) === n) : -1;
	}

	private down = (e: PointerEvent) => {
		if (!this.on || e.target !== this.host.canvas) return;
		if (this.drag) return e.stopPropagation();
		if (e.button !== 0) return;
		let i = this.pick(e.clientX, e.clientY);
		if (i < 0) {
			this.tap = [e.clientX, e.clientY];
			return;
		}
		e.stopPropagation();
		// Grabbing a vase or lamp that belongs to a table takes the table.
		const o = this.objects()[i];
		if (o.with && !SEATS.has(o.type)) {
			const lead = this.objects().findIndex((x) => x.id === o.with && !x.hidden);
			if (lead >= 0) i = lead;
		}
		this.sel = i;
		const s = this.objects()[i],
			// The floor point under the object follows the pointer, so near-level views stay stable.
			anchor = V(s.x, 0, -s.y).project(this.host.camera);
		this.drag = {
			id: e.pointerId,
			start: [e.clientX, e.clientY],
			anchor,
			from: [i, ...this.followers(i)].map((j) => ({
				i: j,
				x: this.objects()[j].x,
				y: this.objects()[j].y
			})),
			moved: false
		};
		this.host.setDragging(true);
		this.refresh();
		this.host.changed(true);
	};

	private move = (e: PointerEvent) => {
		const g = this.drag;
		if (!g || e.pointerId !== g.id) return;
		const dx = e.clientX - g.start[0],
			dy = e.clientY - g.start[1];
		if (!g.moved) {
			if (Math.hypot(dx, dy) < 4) return;
			this.remember();
			g.moved = true;
		}
		if (g.anchor.z > 1) return;
		const r = this.host.canvas.getBoundingClientRect();
		this.ray.setFromCamera(
			new THREE.Vector2(g.anchor.x + (dx / r.width) * 2, g.anchor.y - (dy / r.height) * 2),
			this.host.camera
		);
		const p = this.ray.ray.intersectPlane(new THREE.Plane(V(0, 1, 0), 0), V(0, 0, 0));
		if (!p) return;
		this.moveTo([p.x, -p.z], g.from);
		this.refresh();
		this.host.changed(true);
	};

	private up = (e: PointerEvent) => {
		if (this.tap) {
			// A tap on empty space clears the selection; a drag there turned the camera.
			if (Math.hypot(e.clientX - this.tap[0], e.clientY - this.tap[1]) < 5) this.select(-1);
			this.tap = null;
			this.host.changed(false);
		}
		if (!this.drag || e.pointerId !== this.drag.id) return;
		this.drag = null;
		this.host.setDragging(false);
		this.host.changed(false);
		this.refresh();
	};

	private key = (e: KeyboardEvent) => {
		const t = e.target as HTMLElement | null;
		if (!this.on || t?.closest?.('input, textarea, select')) return;
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
			e.preventDefault();
			return this.undo();
		}
		const o = this.objects()[this.sel];
		if (!o) return;
		if (e.key === 'Escape') return this.select(-1);
		if (e.key === 'Delete' || e.key === 'Backspace') return this.remove();
		const step = (
			{ ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<
				string,
				P2
			>
		)[e.key];
		if (!step) return;
		e.preventDefault();
		this.remember();
		// Arrows follow the screen: "up" moves away from the camera, along the nearest wall axis.
		const f = this.host.camera.getWorldDirection(V(0, 0, 0)),
			up: P2 = Math.abs(f.x) > Math.abs(f.z) ? [Math.sign(f.x), 0] : [0, -Math.sign(f.z) || 1],
			right: P2 = [up[1], -up[0]],
			k = e.shiftKey ? 0.1 : 0.01;
		const from = [this.sel, ...this.followers(this.sel)].map((i) => ({
			i,
			x: this.objects()[i].x,
			y: this.objects()[i].y
		}));
		this.moveTo(
			[
				o.x + (up[0] * step[1] + right[0] * step[0]) * k,
				o.y + (up[1] * step[1] + right[1] * step[0]) * k
			],
			from,
			false
		);
		this.host.changed(false);
		this.refresh();
	};
}
