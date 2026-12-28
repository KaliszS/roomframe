import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { DesignObject, MaterialRef } from '../schema/types';
import type { MaterialLibrary } from './materials';
import { softSofa } from './sofa';
import { add, box, cyl, offsetUV, rbox, scaleUV, swapUV, V } from './util';

export interface CatalogContext {
	lib: MaterialLibrary;
	/** Ceiling height. */
	H: number;
	rnd: (a?: number, b?: number) => number;
	/** Lights that switch on in the walk-in views. */
	interiorLights: THREE.Light[];
	warn: (msg: string) => void;
	/** Called when something loaded asynchronously (models). */
	loaded?: () => void;
}

type Builder = (o: DesignObject, g: THREE.Group, c: CatalogContext) => void;

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const slot = (o: DesignObject, c: CatalogContext, name: string, fallback: MaterialRef) =>
	c.lib.get(o.materials?.[name] as MaterialRef | undefined, fallback);

function leaves(
	g: THREE.Object3D,
	c: CatalogContext,
	mat: THREE.Material,
	cx: number,
	cy: number,
	cz: number,
	rx: number,
	ry: number,
	count: number,
	sc: number
) {
	// One merged mesh (not instancing), so the photo-mode path tracer sees every leaf.
	const leaf = new THREE.SphereGeometry(1, 6, 4);
	const parts: THREE.BufferGeometry[] = [];
	const m4 = new THREE.Matrix4(),
		q = new THREE.Quaternion(),
		e = new THREE.Euler(),
		s = V(sc * 0.32, sc * 0.1, sc),
		p = V(0, 0, 0);
	for (let i = 0; i < count; i++) {
		const a = c.rnd(0, Math.PI * 2),
			rr = Math.sqrt(c.rnd());
		p.set(cx + Math.cos(a) * rr * rx, cy + c.rnd(-ry, ry), cz + Math.sin(a) * rr * rx);
		q.setFromEuler(e.set(c.rnd(0, 3), c.rnd(0, 3), c.rnd(0, 3)));
		m4.compose(p, q, s);
		parts.push(leaf.clone().applyMatrix4(m4));
	}
	const im = new THREE.Mesh(mergeGeometries(parts), mat);
	leaf.dispose();
	for (const x of parts) x.dispose();
	im.castShadow = true;
	g.add(im);
}

function interiorLight(g: THREE.Object3D, c: CatalogContext, y: number, on: number) {
	const l = new THREE.PointLight('#ffdcae', 0, 7, 2);
	l.position.y = y;
	l.userData.on = on;
	g.add(l);
	c.interiorLights.push(l);
}

/** Soft-edged slab top on two pedestals, each made of two pebble-shaped halves. */
function organicTable(
	g: THREE.Group,
	w: number,
	d: number,
	h: number,
	top: THREE.Material,
	legs: THREE.Material
) {
	const T = 0.08,
		bt = 0.03,
		bs = 0.03;
	const outline = new THREE.Shape();
	const n = 96,
		a = w / 2 - bs,
		b = d / 2 - bs,
		e = 2 / 5;
	for (let i = 0; i <= n; i++) {
		const t = (i / n) * Math.PI * 2,
			c = Math.cos(t),
			sn = Math.sin(t);
		const x = a * Math.sign(c) * Math.abs(c) ** e;
		const z = b * Math.sign(sn) * Math.abs(sn) ** e * (1 - 0.05 * (x / a));
		if (i === 0) outline.moveTo(x, z);
		else outline.lineTo(x, z);
	}
	const tg = new THREE.ExtrudeGeometry(outline, {
		depth: T - 2 * bt,
		bevelEnabled: true,
		bevelThickness: bt,
		bevelSize: bs,
		bevelSegments: 8,
		curveSegments: 4
	});
	tg.rotateX(-Math.PI / 2);
	add(g, tg, top, 0, h - T + bt, 0);
	const H = h - T + 0.005,
		pw = d * 0.27;
	const petal = new THREE.Shape();
	petal.moveTo(-pw * 0.8, 0);
	petal.lineTo(pw * 0.8, 0);
	petal.quadraticCurveTo(pw, 0, pw, 0.08);
	petal.bezierCurveTo(pw, H * 0.5, pw * 0.75, H * 0.8, pw * 0.68, H);
	petal.lineTo(-pw * 0.68, H);
	petal.bezierCurveTo(-pw * 0.75, H * 0.8, -pw, H * 0.5, -pw, 0.08);
	petal.quadraticCurveTo(-pw, 0, -pw * 0.8, 0);
	const th = 0.145,
		pb = 0.05;
	const pg = new THREE.ExtrudeGeometry(petal, {
		depth: th - 2 * pb,
		bevelEnabled: true,
		bevelThickness: pb,
		bevelSize: 0.015,
		bevelSegments: 8,
		curveSegments: 16
	});
	pg.translate(0, 0, -(th - 2 * pb) / 2);
	pg.rotateY(Math.PI / 2);
	// Pedestals are 30 cm thick with 102 cm between them, scaled to the table length.
	const px = Math.min(0.66, w / 2 - 0.25);
	for (const side of [-1, 1])
		for (const half of [-1, 1]) add(g, pg.clone(), legs, side * px + half * 0.0755, 0, 0);
}

/** One horizontal outline of a {@link loft}: half-axes, height and squareness (2 = ellipse). */
type Ring = { a: number; b: number; y: number; e?: number };

/** Smooth band between two outlines, with metre UVs (grain runs up the surface). */
function loft(lo: Ring, hi: Ring, n = 128) {
	const at = (r: Ring, i: number) => {
		const t = (i / n) * Math.PI * 2,
			k = 2 / (r.e ?? 2),
			c = Math.cos(t),
			s = Math.sin(t);
		return V(r.a * Math.sign(c) * Math.abs(c) ** k, r.y, r.b * Math.sign(s) * Math.abs(s) ** k);
	};
	const pos: number[] = [],
		nor: number[] = [],
		uv: number[] = [],
		idx: number[] = [];
	let u = 0;
	for (let i = 0; i <= n; i++) {
		const p = at(lo, i),
			q = at(hi, i),
			up = q.clone().sub(p);
		if (i) u += p.distanceTo(at(lo, i - 1));
		for (const [r, o, v] of [
			[lo, p, 0],
			[hi, q, up.length()]
		] as [Ring, THREE.Vector3, number][]) {
			const nn = up
				.clone()
				.cross(at(r, i + 0.5).sub(at(r, i - 0.5)))
				.normalize();
			pos.push(o.x, o.y, o.z);
			nor.push(nn.x, nn.y, nn.z);
			uv.push(u, v);
		}
		if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
	g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
	g.setIndex(idx);
	return g;
}

/** Oval table top laid in veneer wedges, with the grain radiating from the centre. */
function sunburst(a: number, b: number, wedges = 8) {
	const pos: number[] = [],
		nor: number[] = [],
		uv: number[] = [];
	const step = (Math.PI * 2) / wedges,
		sub = 24;
	const at = (t: number) => {
		const r = 1 / Math.hypot(Math.cos(t) / a, Math.sin(t) / b);
		return [r * Math.cos(t), r * Math.sin(t)];
	};
	for (let k = 0; k < wedges; k++) {
		const mid = (k + 0.5) * step,
			c = Math.cos(mid),
			s = Math.sin(mid),
			// Neighbouring wedges mirror each other, like book-matched veneer.
			m = k % 2 ? -1 : 1;
		for (let j = 0; j < sub; j++) {
			const p = at((k + j / sub) * step),
				q = at((k + (j + 1) / sub) * step);
			for (const [x, z] of [[0, 0], q, p]) {
				pos.push(x, 0, z);
				nor.push(0, 1, 0);
				uv.push(m * (z * c - x * s) + 0.37 * (k >> 1), x * c + z * s);
			}
		}
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
	g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
	return g;
}

/** Oval top with a chamfered underside on one tapered oval pedestal. */
function ovalTable(
	g: THREE.Group,
	w: number,
	d: number,
	h: number,
	top: THREE.Material,
	legs: THREE.Material
) {
	const a = w / 2,
		b = d / 2,
		edge = 0.022,
		T = 0.052,
		cut = 0.07;
	add(g, sunburst(a, b), top, 0, h, 0);
	add(g, loft({ a, b, y: h - edge }, { a, b, y: h }), top, 0, 0, 0);
	add(g, loft({ a: a - cut, b: b - cut, y: h - T }, { a, b, y: h - edge }), top, 0, 0, 0);
	const under = sunburst(a - cut, b - cut);
	under.rotateX(Math.PI);
	add(g, under, top, 0, h - T, 0);
	const fa = w * 0.273,
		fb = d * 0.306;
	add(
		g,
		loft({ a: fa, b: fb, y: 0, e: 2.3 }, { a: fa * 0.74, b: fb * 0.74, y: h - T, e: 2.3 }),
		legs,
		0,
		0,
		0
	);
}

/** Front of every object faces local −Z; its back is at +Z. Units are metres. */
export const CATALOG: Record<string, Builder> = {
	sofa(o, g, c) {
		const w = num(o.w, 2.2),
			d = num(o.d, 0.95),
			m = slot(o, c, 'body', { type: 'fabric', color: '#e8e0d3' });
		if (o.style === 'soft') {
			softSofa(o, g, m, slot(o, c, 'legs', '#1f1c1a'));
			return;
		}
		if (o.style === 'leather') {
			rbox(g, w, 0.9, 0.28, 0.06, m, 0, 0.45, d / 2 - 0.14);
			rbox(g, w - 0.5, 0.45, d - 0.3, 0.06, m, 0, 0.225, -0.15);
			for (const s of [-1, 1]) rbox(g, 0.25, 0.62, d - 0.02, 0.06, m, s * (w / 2 - 0.125), 0.31, 0);
			return;
		}
		rbox(g, w, 0.8, 0.3, 0.12, m, 0, 0.45, d / 2 - 0.15);
		rbox(g, w - 0.45, 0.28, d - 0.3, 0.1, m, 0, 0.2, -0.15);
		const seats = w > 1.4 ? 2 : 1;
		for (let i = 0; i < seats; i++) {
			const sw = (w - 0.55) / seats;
			rbox(g, sw - 0.01, 0.16, d - 0.33, 0.07, m, -((w - 0.55) / 2) + sw * (i + 0.5), 0.42, -0.165);
		}
		for (const s of [-1, 1]) rbox(g, 0.28, 0.6, d - 0.03, 0.13, m, s * (w / 2 - 0.14), 0.33, 0.015);
		const cushions = (o.materials?.cushions ?? []) as MaterialRef[];
		cushions.forEach((ref, i) => {
			const x = cushions.length === 1 ? 0 : -w / 2 + 0.5 + (i * (w - 1)) / (cushions.length - 1);
			const p = rbox(
				g,
				0.42,
				0.4,
				0.12,
				0.05,
				c.lib.get(ref, { type: 'fabric', color: '#d9cbb5' }),
				x,
				0.66,
				d / 2 - 0.36
			);
			p.rotation.set(0.28, i % 2 ? 0.12 : -0.1, 0);
		});
		if (o.materials?.throw)
			rbox(
				g,
				0.26,
				0.03,
				0.55,
				0.012,
				slot(o, c, 'throw', '#b39b80'),
				w / 2 - 0.14,
				0.645,
				-0.12
			).rotation.z = 0.05;
	},
	armchair(o, g, c) {
		CATALOG.sofa({ ...o, w: num(o.w, 0.9) }, g, c);
	},
	sideTable(o, g, c) {
		const r = num(o.r, 0.25),
			h = num(o.h, 0.55),
			m = slot(o, c, 'body', '#4b3022');
		cyl(g, r, r, 0.035, m, 0, h - 0.018, 0, 48);
		cyl(g, r * 0.46, r * 0.62, h - 0.035, m, 0, (h - 0.035) / 2, 0, 32);
	},
	coffeeTable(o, g, c) {
		const w = num(o.w, 1.1),
			d = num(o.d, 0.6),
			h = num(o.h, 0.4),
			m = slot(o, c, 'top', '#4b3022');
		rbox(g, w, 0.04, d, 0.02, m, 0, h - 0.02, 0);
		rbox(
			g,
			w - 0.2,
			h - 0.04,
			d - 0.2,
			0.05,
			slot(o, c, 'base', (o.materials?.top as MaterialRef | undefined) ?? '#4b3022'),
			0,
			(h - 0.04) / 2,
			0
		);
	},
	table(o, g, c) {
		const w = num(o.w, 1.6),
			d = num(o.d, 0.85),
			h = num(o.h, 0.75);
		const top = slot(o, c, 'top', '#4b3022'),
			legs = slot(o, c, 'legs', (o.materials?.top as MaterialRef) ?? '#4b3022');
		if (o.style === 'organic') {
			organicTable(g, w, d, h, top, legs);
			return;
		}
		if (o.style === 'oval') {
			ovalTable(g, w, d, h, top, legs);
			return;
		}
		if (o.style === 'round') {
			cyl(g, w / 2, w / 2, 0.04, top, 0, h - 0.02, 0, 64);
			cyl(g, 0.08, 0.2, h - 0.04, legs, 0, (h - 0.04) / 2, 0, 32);
			return;
		}
		rbox(g, w, 0.045, d, 0.02, top, 0, h - 0.022, 0);
		for (const sx of [-1, 1])
			for (const sz of [-1, 1])
				cyl(
					g,
					0.045,
					0.05,
					h - 0.045,
					legs,
					sx * (w / 2 - 0.1),
					(h - 0.045) / 2,
					sz * (d / 2 - 0.1)
				);
	},
	/** Free-standing kitchen block: cabinets on the front, a worktop overhang for stools behind. */
	island(o, g, c) {
		const w = num(o.w, 1.8),
			d = num(o.d, 0.9),
			h = num(o.h, 0.9),
			over = Math.min(num(o.overhang, 0.28), d - 0.3),
			F = 0.019,
			PL = 0.1,
			WT = 0.04,
			top = h - WT;
		const fronts = slot(o, c, 'fronts', '#d9d2c7'),
			worktop = slot(o, c, 'worktop', '#d6d3cd'),
			ref = (o.materials?.fronts as MaterialRef | undefined) ?? '#d9d2c7';
		// Panels with real-size grain, continuing from one to the next.
		const panel = (
			pw: number,
			ph: number,
			pd: number,
			m: THREE.Material,
			x: number,
			y: number,
			z: number,
			su: number,
			sv: number
		) => {
			const geo = new RoundedBoxGeometry(pw, ph, pd, 2, 0.0025);
			offsetUV(scaleUV(geo, su, sv), x + z, y - ph / 2);
			return add(g, geo, m, x, y, z);
		};
		const cw = w - 0.04,
			zf = -d / 2 + 0.02,
			zb = d / 2 - over,
			cd = zb - zf,
			zm = (zf + zb) / 2,
			H = top - PL;
		box(g, cw - 0.06, H, cd - F * 2, c.lib.derive(ref, 0.93), 0, PL + H / 2, zm);
		box(g, cw - 0.1, PL, cd - 0.1, c.lib.derive(ref, 0.7), 0, PL / 2, zm);
		for (const s of [-1, 1]) panel(F, H, cd, fronts, s * (cw / 2 - F / 2), PL + H / 2, zm, cd, H);
		panel(cw - 2 * F - 0.004, H, F, fronts, 0, PL + H / 2, zb - F / 2, cw, H);
		const n = Math.max(1, Math.round(cw / 0.6)),
			mw = (cw - 2 * F) / n;
		for (let i = 0; i < n; i++) {
			const x = -cw / 2 + F + mw * (i + 0.5),
				rows = i === 0 || (n > 2 && i === n - 1) ? 3 : 1;
			for (let r = 0; r < rows; r++) {
				const fh = H / rows;
				panel(mw - 0.003, fh - 0.003, F, fronts, x, PL + fh * (r + 0.5), zf + F / 2, mw, fh);
			}
		}
		const tg = new RoundedBoxGeometry(w, WT, d, 2, 0.004);
		add(g, swapUV(scaleUV(tg, w, d)), worktop, 0, h - WT / 2, 0);
	},
	stool(o, g, c) {
		const h = num(o.h, 0.65),
			m = slot(o, c, 'body', { type: 'fabric', color: '#e4d9c9' }),
			l = slot(o, c, 'legs', '#4b3022');
		rbox(g, 0.4, 0.08, 0.38, 0.038, m, 0, h - 0.04, 0);
		rbox(g, 0.4, 0.2, 0.06, 0.028, m, 0, h + 0.14, 0.17).rotation.x = -0.12;
		for (const sx of [-1, 1])
			for (const sz of [-1, 1]) {
				const k = cyl(g, 0.014, 0.012, h - 0.07, l, sx * 0.165, (h - 0.07) / 2, sz * 0.155, 10);
				k.rotation.set(sz * 0.05, 0, -sx * 0.05);
			}
		for (const s of [-1, 1]) {
			cyl(g, 0.009, 0.009, 0.33, l, 0, 0.24, s * 0.163, 8).rotation.z = Math.PI / 2;
			cyl(g, 0.009, 0.009, 0.31, l, s * 0.173, 0.24, 0, 8).rotation.x = Math.PI / 2;
		}
	},
	chair(o, g, c) {
		const m = slot(o, c, 'body', { type: 'fabric', color: '#e4d9c9' }),
			l = slot(o, c, 'legs', '#4b3022');
		rbox(g, 0.48, 0.1, 0.46, 0.045, m, 0, 0.47, 0);
		rbox(g, 0.5, 0.42, 0.1, 0.045, m, 0, 0.75, 0.22).rotation.x = -0.12;
		for (const sx of [-1, 1])
			for (const sz of [-1, 1]) {
				const k = cyl(g, 0.014, 0.012, 0.44, l, sx * 0.19, 0.21, sz * 0.18, 10);
				k.rotation.set(sz * 0.05, 0, -sx * 0.05);
			}
	},
	rug(o, g, c) {
		const w = num(o.w, 1.6),
			d = num(o.d, 2.3);
		const geo = scaleUV(new THREE.BoxGeometry(w, 0.012, d), w / 0.3, d / 0.3);
		add(
			g,
			geo,
			slot(o, c, 'body', { type: 'fabric', pattern: 'knit', color: '#c6b092' }),
			0,
			0.006,
			0,
			false
		);
	},
	vase(o, g, c) {
		const k = num(o.h, 0.27) / 0.27;
		const pts = [
			[0, 0],
			[0.06, 0],
			[0.09, 0.05],
			[0.1, 0.12],
			[0.08, 0.2],
			[0.05, 0.25],
			[0.055, 0.27]
		].map(([x, y]) => new THREE.Vector2(x * k, y * k));
		add(g, new THREE.LatheGeometry(pts, 32), slot(o, c, 'body', '#ebe4d8'), 0, 0, 0);
		if (o.sprigs !== false) leaves(g, c, c.lib.get('leaf'), 0, 0.42, 0, 0.13, 0.1, 60, 0.035);
	},
	bowl(o, g, c) {
		const r = num(o.r, 0.12);
		const m = slot(o, c, 'body', '#5a3a28').clone();
		m.side = THREE.DoubleSide;
		add(
			g,
			new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
			m,
			0,
			r,
			0
		);
	},
	plant(o, g, c) {
		const h = num(o.h, 1.7),
			leaf = slot(o, c, 'leaves', 'leaf');
		if (o.style === 'trailing') {
			// Small shelf plant: a pot with vines hanging over the front edge, `h` long.
			cyl(g, 0.075, 0.06, 0.13, slot(o, c, 'pot', '#a69a8a'), 0, 0.065, 0, 28);
			leaves(g, c, leaf, 0, 0.17, 0, 0.11, 0.06, 90, 0.035);
			for (const [x, k] of [
				[-0.09, 0.75],
				[-0.02, 1],
				[0.06, 0.6]
			])
				for (let y = 0.12; y > 0.12 - h * k; y -= 0.07)
					leaves(g, c, leaf, x * (1 + (0.12 - y) * 0.6), y, -0.135, 0.032, 0.045, 11, 0.032);
			return;
		}
		cyl(g, 0.22, 0.17, 0.42, slot(o, c, 'pot', '#a69a8a'), 0, 0.21, 0, 32);
		cyl(g, 0.018, 0.028, h - 0.45, c.lib.get('bark'), 0, 0.42 + (h - 0.45) / 2, 0, 8).rotation.z =
			0.05;
		leaves(g, c, leaf, 0.02, h - 0.2, 0, 0.32, 0.18, 260, 0.045);
		leaves(g, c, leaf, -0.12, h - 0.45, 0.08, 0.22, 0.12, 140, 0.045);
		leaves(g, c, leaf, 0.15, h - 0.5, -0.05, 0.2, 0.1, 110, 0.045);
	},
	painting(o, g, c) {
		const w = num(o.w, 1),
			h = num(o.h, 0.75);
		box(g, w, h, 0.03, slot(o, c, 'art', { type: 'art', color: '#9a7b5f' }), 0, h / 2, -0.015);
	},
	pendant(o, g, c) {
		const H = c.H,
			metal = slot(o, c, 'metal', o.style === 'spiral' ? 'black' : 'brass'),
			shadeM = slot(o, c, 'shade', 'opal');
		if (o.style === 'spiral') {
			class Spiral extends THREE.Curve<THREE.Vector3> {
				constructor() {
					super();
				}
				getPoint(t: number, out = new THREE.Vector3()) {
					const a = t * Math.PI * 3.2,
						r = 0.36 - 0.07 * t;
					return out.set(
						Math.cos(a) * r,
						1.8 + 0.2 * t + 0.035 * Math.sin(a * 1.3),
						Math.sin(a) * r
					);
				}
			}
			const sp = new Spiral();
			add(g, new THREE.TubeGeometry(sp, 220, 0.016, 8), metal, 0, 0, 0);
			add(g, new THREE.TubeGeometry(sp, 220, 0.009, 6), c.lib.get('led'), 0, -0.014, 0, false);
			cyl(g, 0.11, 0.11, 0.03, metal, 0, H - 0.015, 0, 32);
			const wp: number[] = [];
			for (const t of [0.08, 0.42, 0.76]) {
				const e = sp.getPoint(t);
				wp.push(e.x * 0.25, H - 0.03, e.z * 0.25, e.x, e.y, e.z);
			}
			const wg = new THREE.BufferGeometry();
			wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
			g.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#8a8a88' })));
			interiorLight(g, c, 1.85, 2.5);
			return;
		}
		const y = H - num(o.drop, 0.62);
		cyl(g, 0.05, 0.05, 0.02, metal, 0, H - 0.01, 0);
		cyl(g, 0.006, 0.006, H - y - 0.02, metal, 0, (H + y) / 2, 0, 8);
		if (o.style === 'dome') {
			const dome = add(
				g,
				new THREE.SphereGeometry(0.22, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
				metal,
				0,
				y - 0.18,
				0
			);
			(dome.material as THREE.Material).side = THREE.DoubleSide;
			add(g, new THREE.SphereGeometry(0.06, 16, 8), shadeM, 0, y - 0.2, 0, false);
		} else {
			add(g, new THREE.SphereGeometry(0.025, 16, 8), metal, 0, y, 0);
			for (const [a, dy] of [
				[0, 0.04],
				[1.7, -0.05],
				[3.3, 0.02],
				[4.8, -0.08]
			]) {
				const gx = Math.cos(a) * 0.2,
					gz = Math.sin(a) * 0.2;
				const arm = add(
					g,
					new THREE.CylinderGeometry(0.005, 0.005, 0.2, 6),
					metal,
					gx / 2,
					y + dy / 2,
					gz / 2
				);
				arm.quaternion.setFromUnitVectors(V(0, 1, 0), V(gx, dy, gz).normalize());
				add(g, new THREE.SphereGeometry(0.085, 24, 16), shadeM, gx, y + dy, gz, false);
			}
		}
		interiorLight(g, c, y - 0.1, 1.6);
	},
	floorLamp(o, g, c) {
		const h = num(o.h, 1.6),
			metal = slot(o, c, 'metal', 'black');
		cyl(g, 0.15, 0.16, 0.025, metal, 0, 0.012, 0, 32);
		cyl(g, 0.012, 0.012, h - 0.25, metal, 0, (h - 0.25) / 2, 0, 8);
		const sh = cyl(
			g,
			0.12,
			0.2,
			0.26,
			slot(o, c, 'shade', { type: 'fabric', color: '#efe8dc' }),
			0,
			h - 0.13,
			0,
			32
		);
		(sh.material as THREE.Material).side = THREE.DoubleSide;
		interiorLight(g, c, h - 0.2, 0.8);
	},
	displayCabinet(o, g, c) {
		const w = num(o.w, 1.1),
			d = num(o.d, 0.45),
			h = num(o.h, 2.1),
			z0 = -d / 2;
		const m = slot(o, c, 'body', '#4b3022'),
			hnd = slot(o, c, 'handles', 'brass');
		for (const s of [-1, 1]) box(g, 0.04, h, d, m, s * (w / 2 - 0.02), h / 2, 0);
		box(g, w + 0.04, 0.04, d + 0.02, m, 0, h - 0.02, -0.01);
		box(g, w, 0.06, d, m, 0, 0.03, 0);
		box(g, w - 0.08, h - 0.1, 0.03, m, 0, h / 2, d / 2 - 0.015);
		for (const s of [-1, 1]) {
			box(g, w / 2 - 0.044, 0.8, 0.02, m, s * (w / 4 - 0.002), 0.46, z0 + 0.01);
			add(g, new THREE.SphereGeometry(0.012, 12, 8), hnd, s * 0.05, 0.78, z0 - 0.01);
		}
		box(g, w - 0.08, 0.04, d - 0.03, m, 0, 0.88, -0.015);
		for (const x of [-w / 2 + 0.06, 0, w / 2 - 0.06])
			box(g, 0.04, h - 0.94, 0.025, m, x, (h + 0.9) / 2 - 0.02, z0 + 0.012);
		box(g, w - 0.08, 0.04, 0.025, m, 0, 0.92, z0 + 0.012);
		box(g, w - 0.08, 0.04, 0.025, m, 0, h - 0.06, z0 + 0.012);
		add(
			g,
			new THREE.PlaneGeometry(w - 0.12, h - 1.02),
			slot(o, c, 'glass', 'glass'),
			0,
			(h + 0.94) / 2 - 0.04,
			z0 + 0.011,
			false
		);
		const sh = [0.9 + (h - 0.94) * 0.36, 0.9 + (h - 0.94) * 0.7];
		for (const y of sh) box(g, w - 0.08, 0.02, d - 0.05, m, 0, y, 0);
		box(g, w - 0.12, 0.005, d - 0.12, c.lib.get('led'), 0, h - 0.065, 0, false);
		const vw = c.lib.get({ type: 'solid', color: '#f1ede6' });
		const vp = [
			[0, 0],
			[0.05, 0],
			[0.075, 0.06],
			[0.07, 0.14],
			[0.035, 0.2],
			[0.04, 0.24]
		].map(([x, y]) => new THREE.Vector2(x, y));
		for (const [y, xs] of [
			[0.9, [-w * 0.27, w * 0.23]],
			[sh[0] + 0.02, [-w * 0.32]],
			[sh[1] + 0.02, [-w * 0.18, w * 0.3]]
		] as [number, number[]][])
			for (const x of xs) add(g, new THREE.LatheGeometry(vp, 24), vw, x, y, 0);
		const l = new THREE.PointLight('#ffdcae', 0.25, 1.5, 2);
		l.position.set(0, h - 0.2, 0);
		g.add(l);
	},
	wardrobe(o, g, c) {
		const w = num(o.w, 1.2),
			d = num(o.d, 0.6),
			h = num(o.h, 2.3);
		const body = slot(o, c, 'body', '#f1efea'),
			fr = slot(o, c, 'fronts', (o.materials?.body as MaterialRef) ?? '#f1efea'),
			hnd = slot(o, c, 'handles', 'steel');
		box(g, w, h - 0.08, d - 0.02, body, 0, (h + 0.08) / 2, 0.01);
		box(
			g,
			w - 0.04,
			0.08,
			d - 0.07,
			c.lib.derive((o.materials?.body as MaterialRef | undefined) ?? '#f1efea', 0.75),
			0,
			0.04,
			0.03
		);
		const n = Math.max(1, Math.round(w / 0.5));
		for (let i = 0; i < n; i++) {
			const x = -w / 2 + (w / n) * (i + 0.5);
			box(g, w / n - 0.006, h - 0.086, 0.02, fr, x, (h + 0.08) / 2, -d / 2 + 0.01);
			box(g, 0.012, 0.3, 0.02, hnd, x + (i % 2 ? -1 : 1) * (w / n / 2 - 0.05), 1.1, -d / 2 - 0.012);
		}
	},
	lowCabinet(o, g, c) {
		const w = num(o.w, 1.6),
			d = num(o.d, 0.42),
			h = num(o.h, 0.5);
		const body = slot(o, c, 'body', '#4b3022'),
			fr = slot(o, c, 'fronts', (o.materials?.body as MaterialRef) ?? '#4b3022'),
			hnd = slot(o, c, 'handles', 'brass');
		box(g, w, h - 0.1, d - 0.02, body, 0, 0.1 + (h - 0.1) / 2, 0.01);
		for (const s of [-1, 1])
			for (const sz of [-1, 1])
				cyl(g, 0.015, 0.012, 0.1, hnd, s * (w / 2 - 0.06), 0.05, sz * (d / 2 - 0.06), 10);
		const n = Math.max(2, Math.round(w / 0.45));
		for (let i = 0; i < n; i++) {
			const x = -w / 2 + (w / n) * (i + 0.5);
			box(g, w / n - 0.006, h - 0.12, 0.02, fr, x, 0.1 + (h - 0.1) / 2, -d / 2 + 0.01);
			box(g, 0.1, 0.01, 0.015, hnd, x, h - 0.06, -d / 2 - 0.007);
		}
	},
	bed(o, g, c) {
		const w = num(o.w, 1.6),
			d = num(o.d, 2.1),
			frame = slot(o, c, 'frame', { type: 'fabric', color: '#b9ab99' });
		rbox(g, w + 0.06, 0.3, d, 0.03, frame, 0, 0.2, 0);
		rbox(g, w + 0.06, 1.0, 0.1, 0.04, frame, 0, 0.55, d / 2 - 0.05);
		rbox(g, w - 0.04, 0.22, d - 0.16, 0.06, slot(o, c, 'mattress', '#f4f2ee'), 0, 0.46, -0.05);
		rbox(
			g,
			w + 0.02,
			0.06,
			d * 0.62,
			0.03,
			slot(o, c, 'bedding', { type: 'fabric', color: '#d8cfc2' }),
			0,
			0.58,
			-d / 2 + d * 0.31 - 0.05
		);
		const pm = slot(o, c, 'pillows', { type: 'fabric', color: '#f6f4ef' });
		const np = w > 1.2 ? 2 : 1;
		for (let i = 0; i < np; i++)
			rbox(
				g,
				w / np - 0.1,
				0.14,
				0.38,
				0.06,
				pm,
				-w / 2 + (w / np) * (i + 0.5),
				0.63,
				d / 2 - 0.35
			).rotation.x = 0.2;
		for (const s of [-1, 1])
			for (const sz of [-1, 1])
				cyl(
					g,
					0.02,
					0.02,
					0.06,
					c.lib.get('black'),
					s * (w / 2 - 0.05),
					0.03,
					sz * (d / 2 - 0.08),
					10
				);
	},
	trackLight(o, g, c) {
		const w = num(o.w, 1.2),
			k = num(o.spots, 4),
			m = slot(o, c, 'body', 'white');
		box(g, w, 0.03, 0.045, m, 0, c.H - 0.015, 0);
		const lens = c.lib.get('opal');
		for (let j = 0; j < k; j++) {
			const x = -w / 2 + 0.15 + (j * (w - 0.3)) / Math.max(1, k - 1);
			const tilt = num(o.tilt, 0.25);
			const head = new THREE.Group();
			head.position.set(x, c.H - 0.03, 0);
			head.rotation.x = -tilt;
			g.add(head);
			cyl(head, 0.032, 0.032, 0.12, m, 0, -0.06, 0, 20);
			cyl(head, 0.026, 0.026, 0.004, lens, 0, -0.121, 0, 20, false);
			const spot = new THREE.SpotLight('#ffe3bf', 0, 6, 0.55, 0.65, 2);
			spot.position.set(0, -0.12, 0);
			spot.target.position.set(0, -2, 0);
			spot.userData.on = 7;
			head.add(spot, spot.target);
			c.interiorLights.push(spot);
		}
	},
	utensils(o, g, c) {
		cyl(g, 0.055, 0.05, 0.14, slot(o, c, 'pot', '#d9d2c6'), 0, 0.07, 0, 20);
		const wood = c.lib.get({ type: 'wood', color: '#c99a6a' });
		for (const [x, z, r] of [
			[-0.015, 0.01, 0.12],
			[0.02, -0.01, -0.1],
			[0, 0.02, 0.05]
		]) {
			const u = cyl(g, 0.006, 0.006, 0.3, wood, x, 0.2, z, 8);
			u.rotation.z = r;
			add(
				g,
				new THREE.SphereGeometry(0.022, 12, 8),
				wood,
				x - Math.sin(r) * 0.15,
				0.35,
				z
			).scale.set(1, 0.4, 0.7);
		}
	},
	cuttingBoard(o, g, c) {
		box(g, 0.35, 0.38, 0.025, slot(o, c, 'body', '#8a6544'), 0, 0.19, 0).rotation.x = 0.1;
	},
	herbPot(o, g, c) {
		cyl(g, 0.06, 0.05, 0.12, slot(o, c, 'pot', '#e9e3d8'), 0, 0.06, 0, 20);
		leaves(g, c, c.lib.get('leaf'), 0, 0.18, 0, 0.08, 0.06, 50, 0.03);
	},
	bottles(o, g, c) {
		(['#2f3a1e', '#3a2a14'] as const).forEach((col, i) => {
			const m = c.lib.get({ type: 'solid', color: col, roughness: 0.2 });
			cyl(g, 0.035, 0.035, 0.24, m, i * 0.1, 0.12, 0, 16);
			cyl(g, 0.012, 0.014, 0.08, m, i * 0.1, 0.28, 0, 12);
		});
	},
	box(o, g, c) {
		const w = num(o.w, 0.5),
			h = num(o.h, 0.5),
			d = num(o.d, 0.5);
		box(g, w, h, d, slot(o, c, 'body', '#cccccc'), 0, h / 2, 0);
	},
	model(o, g, c) {
		const src = o.src;
		if (typeof src !== 'string' || !src) {
			c.warn(`Model "${o.name ?? ''}" has no src`);
			return;
		}
		new GLTFLoader().load(
			src,
			(gltf) => {
				const root = gltf.scene;
				root.traverse((x) => {
					const m = x as THREE.Mesh;
					if (m.isMesh) m.castShadow = m.receiveShadow = true;
				});
				const bb = new THREE.Box3().setFromObject(root),
					size = bb.getSize(V(0, 0, 0));
				const fits = [o.w && o.w / size.x, o.h && o.h / size.y, o.d && o.d / size.z].filter(
					(v): v is number => typeof v === 'number' && v > 0
				);
				const s = fits.length ? Math.min(...fits) : num(o.scale, 1);
				root.scale.setScalar(s);
				const c2 = bb.getCenter(V(0, 0, 0));
				root.position.set(-c2.x * s, -bb.min.y * s, -c2.z * s);
				g.add(root);
				c.loaded?.();
			},
			undefined,
			() => c.warn(`Could not load model "${o.name ?? src.slice(0, 40)}"`)
		);
	}
};

export const CATALOG_TYPES = Object.keys(CATALOG);
