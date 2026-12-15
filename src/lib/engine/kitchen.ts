import * as THREE from 'three';
import type { Kitchen } from '../schema/types';
import type { MaterialLibrary } from './materials';
import { canvas, cyl, pbox, w3 } from './util';

/** Builds kitchen runs: base units, worktop, splashback, wall units and appliances. */
export function buildKitchen(k: Kitchen, lib: MaterialLibrary, parent: THREE.Object3D) {
	const KD = k.depth ?? 0.6,
		KH = k.height ?? 0.9,
		PL = k.plinth ?? 0.1,
		TH = k.tallHeight ?? 2.25;
	const UB = k.upperBottom ?? 1.45,
		UT = k.upperTop ?? 2.25,
		UD = k.upperDepth ?? 0.35;
	const WT = 0.038,
		G = 0.004,
		CH = KH - WT;
	const m = k.materials ?? {};
	const KF = lib.get(m.fronts, '#e2c8a2');
	const KC = m.carcass ? lib.get(m.carcass) : lib.derive(m.fronts ?? '#e2c8a2', 0.82);
	const KP = m.plinth ? lib.get(m.plinth) : lib.derive(m.fronts ?? '#e2c8a2', 0.72);
	const KT = lib.get(m.worktop, '#d6d3cd');
	const BS = lib.get(m.splashback, '#eeeae3');
	const HN = lib.get(m.handles, 'steel');
	const FA = lib.get(m.tap, 'steel');
	const steel = lib.get('steel'),
		oven = lib.get('oven'),
		glassB = lib.get('black-glass'),
		led = lib.get('led');
	const basin = lib.get({ type: 'metal', color: '#8e9194', roughness: 0.4, metalness: 0.7 });

	const [hc, hx] = canvas(256, 220);
	hx.fillStyle = '#101010';
	hx.fillRect(0, 0, 256, 220);
	for (const [cx, cy, r, hot] of [
		[70, 62, 44, 1],
		[190, 58, 34, 0],
		[66, 160, 34, 0],
		[186, 156, 46, 0]
	]) {
		hx.strokeStyle = hot ? '#a8241c' : '#3c3c3c';
		hx.lineWidth = hot ? 5 : 3;
		hx.beginPath();
		hx.arc(cx, cy, r, 0, 7);
		hx.stroke();
	}
	const hobTex = new THREE.CanvasTexture(hc);
	hobTex.colorSpace = THREE.SRGBColorSpace;
	const hob = new THREE.MeshStandardMaterial({ map: hobTex, roughness: 0.08 });

	const kit = new THREE.Group();
	kit.name = 'kitchen';
	parent.add(kit);

	for (const run of k.runs) {
		const [sx, sy] = run.start,
			[ax, ay] = run.along,
			[ix, iy] = run.into;
		const alongX = Math.abs(ax) > 0.5;
		/** Box in run space: s along the wall, t away from it, h height. */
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
			const xa = sx + ax * s0 + ix * t0,
				ya = sy + ay * s0 + iy * t0,
				xb = sx + ax * s1 + ix * t1,
				yb = sy + ay * s1 + iy * t1;
			return pbox(
				kit,
				Math.min(xa, xb),
				Math.max(xa, xb),
				Math.min(ya, yb),
				Math.max(ya, yb),
				h0,
				h1,
				mat,
				cast
			);
		};
		const pt = (s: number, t: number, h: number) =>
			w3(sx + ax * s + ix * t, sy + ay * s + iy * t, h);
		/** Orients a cylinder so its axis points away from the wall. */
		const intoAxis = (c: THREE.Mesh) => {
			if (alongX) c.rotation.x = Math.PI / 2;
			else c.rotation.z = Math.PI / 2;
			return c;
		};
		const front = (
			s0: number,
			s1: number,
			h0: number,
			h1: number,
			hp: '' | 't' | 'b' | 'm',
			t = KD
		) => {
			rb(s0 + G, s1 - G, t, t + 0.02, h0 + G, h1 - G, KF);
			if (!hp) return;
			const hy = hp === 't' ? h1 - 0.05 : hp === 'b' ? h0 + 0.05 : (h0 + h1) / 2,
				sm = (s0 + s1) / 2;
			rb(sm - 0.07, sm + 0.07, t + 0.02, t + 0.045, hy - 0.006, hy + 0.006, HN);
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
			if (type !== 'tall') {
				bs0 = Math.min(bs0, s0);
				bs1 = Math.max(bs1, s1);
			}
			if (type === 'gap') continue;
			if (type === 'tall') {
				rb(s0, s1, 0, KD, PL, TH, KC);
				rb(s0, s1, 0, KD - 0.05, 0, PL, KP);
				const fr = mod.fronts ?? [0.8, 0.85, TH - PL - 1.65];
				let h = PL;
				fr.forEach((fh, i) => {
					front(s0, s1, h, Math.min(TH, h + fh), i === 0 ? 't' : i === fr.length - 1 ? 'b' : 'm');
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
					front(s0, s1, h, h + fh, 'm');
					h += fh;
				}
			} else if (type === 'oven') {
				rb(s0 + 0.01, s1 - 0.01, KD, KD + 0.025, PL, CH, oven);
				rb(s0 + 0.05, s1 - 0.05, KD + 0.025, KD + 0.03, PL + 0.04, PL + 0.56, glassB);
				rb(s0 + 0.06, s1 - 0.06, KD + 0.05, KD + 0.065, PL + 0.58, PL + 0.595, steel);
				for (const kx of [s0 + 0.09, s0 + 0.17, s1 - 0.17, s1 - 0.09])
					intoAxis(cyl(kit, 0.015, 0.015, 0.02, steel, 0, 0, 0, 16)).position.copy(
						pt(kx, KD + 0.035, CH - 0.08)
					);
			} else if (type === 'dishwasher') {
				front(s0, s1, PL, CH, 't');
			} else if (type !== 'blind') {
				const nd = mod.doors ?? (w > 0.65 ? 2 : 1);
				for (let i = 0; i < nd; i++) front(s0 + (i * w) / nd, s0 + ((i + 1) * w) / nd, PL, CH, 't');
			}
			if (type === 'sink' || mod.sink) {
				rb(sm - 0.23, sm + 0.23, 0.1, 0.48, KH, KH + 0.003, steel);
				rb(sm - 0.19, sm + 0.19, 0.14, 0.44, KH, KH + 0.0035, basin, false);
				cyl(kit, 0.018, 0.022, 0.26, FA, 0, 0, 0, 16).position.copy(pt(sm, 0.06, KH + 0.13));
				intoAxis(cyl(kit, 0.012, 0.012, 0.17, FA, 0, 0, 0, 12)).position.copy(
					pt(sm, 0.145, KH + 0.25)
				);
				cyl(kit, 0.012, 0.012, 0.05, FA, 0, 0, 0, 12).position.copy(pt(sm, 0.225, KH + 0.225));
			}
			if (mod.hob) rb(s0 + 0.01, s1 - 0.01, 0.05, 0.56, KH, KH + 0.006, hob);
		}
		if (ws1 > ws0) rb(ws0, ws1, 0, KD + 0.02, CH, KH, KT);
		if (bs1 > bs0 && run.splashback !== false) rb(bs0, bs1, 0, 0.01, KH, UB, BS, false);
		if (run.upper) {
			let s2 = run.upper.offset ?? 0;
			const u0 = s2;
			for (const mod of run.upper.modules ?? []) {
				const s0 = s2,
					s1 = s2 + mod.w;
				s2 = s1;
				if (mod.type === 'gap') continue;
				const hood = mod.type === 'hood';
				rb(s0, s1, 0, UD, UB, UT, KC);
				front(s0, s1, hood ? UB + 0.08 : UB, UT, 'b', UD);
				if (hood) rb(s0 + 0.01, s1 - 0.01, UD - 0.03, UD, UB, UB + 0.08, steel);
			}
			if (k.led !== false && s2 > u0) {
				rb(u0 + 0.04, s2 - 0.04, UD - 0.05, UD - 0.03, UB - 0.006, UB, led, false);
				const l = new THREE.PointLight('#ffdcae', 0.35, 1.6, 2);
				l.position.copy(pt((u0 + s2) / 2, 0.2, UB - 0.07));
				kit.add(l);
			}
		}
	}
	return kit;
}
