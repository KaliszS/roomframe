import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildFridge, buildHood } from './appliances';
import type { Kitchen } from '../schema/types';
import type { MaterialLibrary } from './materials';
import { add, canvas, cyl, pbox, offsetUV, scaleUV, swapUV, w3 } from './util';

function hobMaterial() {
	const [c, x] = canvas(256, 230);
	x.fillStyle = '#0c0c0d';
	x.fillRect(0, 0, 256, 230);
	x.strokeStyle = 'rgba(255,255,255,.13)';
	x.lineWidth = 2;
	for (const [cx, cy, r] of [
		[70, 64, 46],
		[190, 60, 34],
		[66, 162, 34],
		[186, 158, 48]
	]) {
		x.beginPath();
		x.arc(cx, cy, r, 0, 7);
		x.stroke();
	}
	x.fillStyle = 'rgba(255,255,255,.18)';
	for (let i = 0; i < 6; i++) x.fillRect(84 + i * 16, 212, 8, 2);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return new THREE.MeshPhysicalMaterial({
		map: t,
		roughness: 0.05,
		clearcoat: 1,
		clearcoatRoughness: 0.03
	});
}

/** Builds kitchen runs: base units, worktop, splashback, wall units, appliances and under-cabinet light. */
export function buildKitchen(k: Kitchen, lib: MaterialLibrary, parent: THREE.Object3D) {
	const KD = k.depth ?? 0.6,
		KH = k.height ?? 0.9,
		PL = k.plinth ?? 0.1,
		TH = k.tallHeight ?? 2.25;
	const UB = k.upperBottom ?? 1.45,
		UT = k.upperTop ?? 2.25,
		UD = k.upperDepth ?? 0.35;
	const WT = 0.038,
		G = 0.0035,
		CH = KH - WT,
		GOLA = 0.035;
	const style = k.handleStyle ?? 'bar';
	const m = k.materials ?? {};
	const frontsRef = m.fronts ?? '#e2c8a2';
	const KF = lib.get(m.fronts, '#e2c8a2');
	// Wall units and tall units may have their own fronts; both default to the base fronts.
	const KFU = m.upperFronts ? lib.get(m.upperFronts) : KF;
	const KFT = m.tallFronts ? lib.get(m.tallFronts) : KF;
	const SH = m.shelf ? lib.get(m.shelf) : KFU;
	const KC = m.carcass ? lib.get(m.carcass) : lib.derive(frontsRef, 0.93);
	const KP = m.plinth ? lib.get(m.plinth) : lib.derive(frontsRef, 0.7);
	const KT = lib.get(m.worktop, '#d6d3cd');
	const BS = lib.get(m.splashback, '#eeeae3');
	const HN = lib.get(m.handles, 'steel');
	const GM = lib.get(m.gola ?? m.handles, '#2b2b2b');
	const FA = lib.get(m.tap, 'steel');
	const SK = lib.get(m.sink, { type: 'metal', color: '#9a9da0', roughness: 0.35 });
	const steel = lib.get('steel'),
		glassB = lib.get('black-glass'),
		led = lib.get('led');
	const hob = hobMaterial();

	const kit = new THREE.Group();
	kit.name = 'kitchen';
	parent.add(kit);

	for (const run of k.runs) {
		const [sx, sy] = run.start,
			[ax, ay] = run.along,
			[ix, iy] = run.into;
		const alongX = Math.abs(ax) > 0.5;
		/** Plan extents of a box in run space: s along the wall, t away from it. */
		const ext = (s0: number, s1: number, t0: number, t1: number) => {
			const xa = sx + ax * s0 + ix * t0,
				ya = sy + ay * s0 + iy * t0,
				xb = sx + ax * s1 + ix * t1,
				yb = sy + ay * s1 + iy * t1;
			return [Math.min(xa, xb), Math.max(xa, xb), Math.min(ya, yb), Math.max(ya, yb)] as const;
		};
		const rb = (
			s0: number,
			s1: number,
			t0: number,
			t1: number,
			h0: number,
			h1: number,
			mat: THREE.Material,
			cast = true
		) => {
			const [x0, x1, y0, y1] = ext(s0, s1, t0, t1);
			return pbox(kit, x0, x1, y0, y1, h0, h1, mat, cast);
		};
		/** Box with slightly rounded edges, so fronts and worktops catch the light. */
		const rr = (
			s0: number,
			s1: number,
			t0: number,
			t1: number,
			h0: number,
			h1: number,
			mat: THREE.Material,
			r = 0.0025,
			metreUV: boolean | 'front' = false
		) => {
			const [x0, x1, y0, y1] = ext(s0, s1, t0, t1);
			const geo = new RoundedBoxGeometry(
				x1 - x0,
				h1 - h0,
				y1 - y0,
				2,
				Math.min(r, (h1 - h0) / 2.2)
			);
			if (metreUV === 'front') {
				// Real-size grain that continues from one front to the next.
				offsetUV(scaleUV(geo, s1 - s0, h1 - h0), s0, h0);
			} else if (metreUV) {
				scaleUV(geo, x1 - x0, y1 - y0);
				// Keep wood grain running along the run.
				if (alongX) swapUV(geo);
			}
			return add(kit, geo, mat, (x0 + x1) / 2, (h0 + h1) / 2, -(y0 + y1) / 2);
		};
		const pt = (s: number, t: number, h: number) =>
			w3(sx + ax * s + ix * t, sy + ay * s + iy * t, h);
		/** Local frame at a point on the wall: x to the right of someone facing it, z into the room. */
		const frame = (s: number, h: number) => {
			const f = new THREE.Group();
			f.position.copy(pt(s, 0, h));
			f.rotation.y = Math.atan2(ix, -iy);
			kit.add(f);
			return f;
		};
		const intoAxis = (c: THREE.Mesh) => {
			if (alongX) c.rotation.x = Math.PI / 2;
			else c.rotation.z = Math.PI / 2;
			return c;
		};
		/** A base or tall front. With gola handles, base fronts leave a recessed channel above them. */
		const front = (
			s0: number,
			s1: number,
			h0: number,
			h1: number,
			hp: '' | 't' | 'b' | 'm',
			opts: { t?: number; base?: boolean; mat?: THREE.Material } = {}
		) => {
			const t = opts.t ?? KD;
			let top = h1;
			if (style === 'gola' && opts.base) {
				top = h1 - GOLA;
				// Dark channel just in front of the carcass, visible in the gap above the front.
				rb(s0, s1, t - 0.01, t + 0.003, top, h1 - 0.001, GM, false);
			}
			rr(s0 + G, s1 - G, t, t + 0.019, h0 + G, top - G, opts.mat ?? KF, 0.0025, 'front');
			if (style !== 'bar' || !hp) return;
			const hy = hp === 't' ? h1 - 0.05 : hp === 'b' ? h0 + 0.05 : (h0 + h1) / 2,
				sm = (s0 + s1) / 2;
			rb(sm - 0.07, sm + 0.07, t + 0.019, t + 0.044, hy - 0.006, hy + 0.006, HN);
		};

		let s = 0;
		let ws0 = Infinity,
			ws1 = -Infinity,
			bs0 = Infinity,
			bs1 = -Infinity;
		for (const mod of run.base ?? []) {
			const s0 = s,
				s1 = s + mod.w,
				w = mod.w,
				sm = (s0 + s1) / 2,
				type = mod.type ?? 'door';
			s = s1;
			if (type !== 'tall' && type !== 'fridge') {
				bs0 = Math.min(bs0, s0);
				bs1 = Math.max(bs1, s1);
			}
			if (type === 'gap') continue;
			if (type === 'fridge') {
				const f = mod.fridge ?? { w: w - 0.044, h: 1.85, d: 0.6 };
				// Side panels take up whatever the fridge leaves free, so there is no gap beside it.
				const side = Math.max(0.012, (w - f.w) / 2 - 0.003),
					top = Math.min(TH, f.h + 0.006);
				for (const [a, b] of [
					[s0, s0 + side],
					[s1 - side, s1]
				])
					rr(a, b, 0, KD + 0.019, 0, TH, KFT, 0.0025, 'front');
				buildFridge(frame(sm, 0), f, lib);
				if (TH - top > 0.05) {
					const a = s0 + side,
						b = s1 - side;
					rb(a, b, 0, KD, top, TH, KC);
					front(a, sm, top, TH, 'b', { mat: KFT });
					front(sm, b, top, TH, 'b', { mat: KFT });
				}
				continue;
			}
			if (type === 'tall') {
				rb(s0, s1, 0, KD, PL, TH, KC);
				rb(s0, s1, 0, KD - 0.05, 0, PL, KP);
				const fr = mod.fronts ?? [0.8, 0.85, TH - PL - 1.65];
				let h = PL;
				fr.forEach((fh, i) => {
					front(s0, s1, h, Math.min(TH, h + fh), i === 0 ? 't' : i === fr.length - 1 ? 'b' : 'm', {
						mat: KFT
					});
					h += fh;
				});
				continue;
			}
			ws0 = Math.min(ws0, s0);
			ws1 = Math.max(ws1, s1);
			rb(s0, s1, 0, KD, PL, CH, KC);
			rb(s0, s1, 0, KD - 0.05, 0, PL, KP);
			if (type === 'drawers') {
				const n = mod.n ?? 3,
					hs = mod.heights ?? (n === 3 ? [0.3, 0.24] : []);
				let h = PL;
				for (let i = 0; i < n; i++) {
					const fh = i < n - 1 ? (hs[i] ?? (CH - PL) / n) : CH - h;
					front(s0, s1, h, h + fh, 'm', { base: true });
					h += fh;
				}
			} else if (type === 'oven') {
				const top = style === 'gola' ? CH - GOLA : CH;
				if (style === 'gola') rb(s0, s1, KD - 0.01, KD + 0.003, top, CH - 0.001, GM, false);
				rr(s0 + 0.008, s1 - 0.008, KD, KD + 0.024, PL + 0.004, top - 0.004, glassB, 0.003);
				rb(
					s0 + 0.03,
					s1 - 0.03,
					KD + 0.024,
					KD + 0.026,
					top - 0.09,
					top - 0.02,
					lib.get({ type: 'solid', color: '#1d1f22', roughness: 0.2 })
				);
				rb(s0 + 0.06, s1 - 0.06, KD + 0.04, KD + 0.054, top - 0.13, top - 0.115, steel);
				for (const kx of [s0 + 0.08, s1 - 0.08])
					intoAxis(cyl(kit, 0.006, 0.006, 0.02, steel, 0, 0, 0, 10)).position.copy(
						pt(kx, KD + 0.033, top - 0.122)
					);
			} else if (type === 'dishwasher') {
				front(s0, s1, PL, CH, 't', { base: true });
			} else if (type !== 'blind') {
				const nd = mod.doors ?? (w > 0.65 ? 2 : 1);
				for (let i = 0; i < nd; i++)
					front(s0 + (i * w) / nd, s0 + ((i + 1) * w) / nd, PL, CH, 't', { base: true });
			}
			if (type === 'sink' || mod.sink) {
				const sw = Math.min(mod.sinkWidth ?? 0.44, w - 0.02);
				const dark = lib.get({ type: 'metal', color: '#55585b', roughness: 0.45 });
				const align = mod.sinkAlign ?? 'center';
				const sc =
					align === 'end' ? s1 - 0.03 - sw / 2 : align === 'start' ? s0 + 0.03 + sw / 2 : sm;
				let tapS = sc;
				if (sw >= 0.5) {
					// Inset sink with a bowl at one end and a ribbed draining board.
					const a0 = sc - sw / 2,
						a1 = sc + sw / 2,
						bw = Math.min(0.42, sw * 0.52);
					const atEnd = (mod.bowl ?? 'end') === 'end';
					const b0 = atEnd ? a1 - 0.03 - bw : a0 + 0.03,
						b1 = b0 + bw;
					rb(a0, a1, 0.07, 0.52, KH, KH + 0.004, SK, false);
					rb(b0, b1, 0.11, 0.48, KH, KH + 0.0048, dark, false);
					const d0 = atEnd ? a0 + 0.04 : b1 + 0.04,
						d1 = atEnd ? b0 - 0.04 : a1 - 0.04;
					for (let x = d0; x + 0.012 < d1; x += 0.035)
						rb(x, x + 0.012, 0.14, 0.45, KH + 0.004, KH + 0.0046, dark, false);
					tapS = (b0 + b1) / 2;
				} else {
					// Undermount bowl: a darker recess set into the worktop.
					rb(sc - sw / 2, sc + sw / 2, 0.11, 0.49, KH, KH + 0.0015, SK, false);
					rb(sc - sw / 2 + 0.02, sc + sw / 2 - 0.02, 0.13, 0.47, KH, KH + 0.0022, dark, false);
				}
				cyl(kit, 0.024, 0.026, 0.05, FA, 0, 0, 0, 24).position.copy(pt(tapS, 0.045, KH + 0.025));
				const curve = new THREE.CatmullRomCurve3([
					pt(tapS, 0.045, KH + 0.04),
					pt(tapS, 0.045, KH + 0.3),
					pt(tapS, 0.11, KH + 0.37),
					pt(tapS, 0.2, KH + 0.33),
					pt(tapS, 0.22, KH + 0.26)
				]);
				add(kit, new THREE.TubeGeometry(curve, 40, 0.011, 12), FA, 0, 0, 0);
			}
			if (mod.hob) rr(s0 + 0.01, s1 - 0.01, 0.05, 0.56, KH - 0.002, KH + 0.005, hob, 0.002);
		}
		if (ws1 > ws0) rr(ws0, ws1, 0, KD + 0.02, CH, KH, KT, 0.004, true);
		if (bs1 > bs0 && run.splashback !== false) {
			const [x0, x1, y0, y1] = ext(bs0, bs1, 0, 0.01);
			const len = bs1 - bs0,
				hh = UB - KH;
			add(
				kit,
				scaleUV(new THREE.BoxGeometry(x1 - x0, hh, y1 - y0), len, hh),
				BS,
				(x0 + x1) / 2,
				KH + hh / 2,
				-(y0 + y1) / 2,
				false
			);
		}
		if (run.upper) {
			let s2 = run.upper.offset ?? 0;
			const u0 = s2,
				drop = style === 'bar' ? 0 : 0.02;
			/** Open shelves next to each other are drawn as one board. */
			const shelves: [number, number][] = [];
			const lit: [number, number][] = [];
			for (const mod of run.upper.modules ?? []) {
				const s0 = s2,
					s1 = s2 + mod.w;
				s2 = s1;
				if (mod.type === 'gap') continue;
				if (mod.type === 'wallhood') {
					buildHood(frame((s0 + s1) / 2, UB + 0.05), mod, lib);
					continue;
				}
				if (mod.type === 'shelf') {
					const last = shelves.at(-1);
					if (last && Math.abs(last[1] - s0) < 1e-6) last[1] = s1;
					else shelves.push([s0, s1]);
					continue;
				}
				lit.push([s0, s1]);
				const hood = mod.type === 'hood',
					HB = UB + 0.08;
				// The unit above a hood is shorter; the slim hood sits in the space below it.
				rb(s0, s1, 0, UD, hood ? HB : UB, UT, KC);
				front(s0, s1, hood ? HB : UB - drop, UT, 'b', { t: UD, mat: KFU });
				if (hood && m.hoodCover) {
					// Panel in the front colour hiding the hood; a material with `hidden` reveals it.
					rr(
						s0 + G,
						s1 - G,
						UD,
						UD + 0.019,
						UB - drop + G,
						HB - G,
						lib.get(m.hoodCover),
						0.0025,
						'front'
					);
				}
				if (hood) {
					rb(
						s0 + 0.004,
						s1 - 0.004,
						0.02,
						UD - 0.004,
						UB + 0.002,
						HB - 0.002,
						lib.get({ type: 'metal', color: '#b9bcbf', roughness: 0.4 })
					);
					rb(
						s0 + 0.03,
						s1 - 0.03,
						UD - 0.004,
						UD - 0.002,
						UB + 0.015,
						HB - 0.015,
						lib.get({ type: 'solid', color: '#2a2b2d', roughness: 0.5 }),
						false
					);
				}
			}
			for (const [a, b] of shelves) {
				const board = rr(a, b, 0, 0.24, UB, UB + 0.04, SH, 0.003, true);
				board.receiveShadow = true;
			}
			if (k.led !== false && s2 > u0) {
				const LD = shelves.length ? 0.16 : UD - 0.05;
				if (!shelves.length)
					rb(u0 + 0.04, s2 - 0.04, UD - 0.06, UD - 0.04, UB - 0.005, UB, led, false);
				else
					for (const [a, b] of [...shelves, ...lit])
						rb(a + 0.04, b - 0.04, LD - 0.01, LD + 0.01, UB - 0.004, UB, led, false);
				const len = s2 - u0 - 0.1;
				// Warm strip that washes down the splashback, as real under-cabinet LEDs do.
				const light = new THREE.RectAreaLight('#ffe9cf', 16, len, 0.06);
				const p = pt((u0 + s2) / 2, LD, UB - 0.008);
				light.position.copy(p);
				light.lookAt(pt((u0 + s2) / 2, 0.1, UB - 0.9));
				kit.add(light);
			}
		}
	}
	return kit;
}
