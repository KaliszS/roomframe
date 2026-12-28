import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { DesignObject } from '../schema/types';
import { add, cyl } from './util';

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Loose pillow: thick in the middle, pinched along the edges, with pointed corners. */
function pillow(w: number, h: number, t: number) {
	const N = 22,
		pos: number[] = [],
		idx: number[] = [];
	for (const s of [1, -1]) {
		const base = pos.length / 3;
		for (let j = 0; j <= N; j++)
			for (let i = 0; i <= N; i++) {
				const u = (i / N) * 2 - 1,
					v = (j / N) * 2 - 1;
				pos.push(
					(w / 2) * u * (1 - 0.045 * (1 - v * v)),
					(h / 2) * v * (1 - 0.08 * (1 - u * u)),
					s * (t / 2) * Math.pow((1 - u ** 4) * (1 - v ** 4), 0.55)
				);
			}
		for (let j = 0; j < N; j++)
			for (let i = 0; i < N; i++) {
				const a = base + j * (N + 1) + i,
					b = a + 1,
					c = a + N + 1,
					d = c + 1;
				if (s > 0) idx.push(a, b, d, a, d, c);
				else idx.push(a, d, b, a, c, d);
			}
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	g.setAttribute(
		'uv',
		new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2)
	);
	g.setIndex(idx);
	g.computeVertexNormals();
	return g;
}

/** Armrest with an arched top, running from `z0` to `z1`. */
function arm(w: number, h: number, z0: number, z1: number) {
	const b = 0.018,
		r = w / 2 - b,
		s = new THREE.Shape();
	s.moveTo(-r, b);
	s.lineTo(-r, h - b - r);
	s.absarc(0, h - b - r, r, Math.PI, 0, true);
	s.lineTo(r, b);
	s.closePath();
	const g = new THREE.ExtrudeGeometry(s, {
		depth: z1 - z0 - 2 * b,
		bevelEnabled: true,
		bevelThickness: b,
		bevelSize: b,
		bevelSegments: 5,
		curveSegments: 20
	});
	return g.translate(0, 0, z0 + b);
}

/**
 * Upholstered sofa with arched armrests and loose back pillows. `channels` splits the seat into
 * that many puffy rolls (0 = one smooth seat); `chaise` adds a longer section on one side, as
 * seen by someone facing the sofa.
 */
export function softSofa(
	o: DesignObject,
	g: THREE.Group,
	body: THREE.Material,
	legs: THREE.Material
) {
	const w = num(o.w, 2.5),
		d = num(o.d, 1.1),
		H = num(o.h, 0.9),
		sh = num(o.seatHeight, 0.42),
		aw = num(o.armWidth, 0.22),
		ah = num(o.armHeight, 0.67),
		n = Math.round(num(o.channels, 0)),
		cw = o.chaise ? num(o.chaiseW, 1.25) : 0,
		cd = num(o.chaiseD, 1.72);
	const F = 0.035,
		zf = -d / 2,
		zb = d / 2,
		B = 0.16,
		/** +1 when the chaise is on the left of someone facing the sofa. */
		side = o.chaise === 'right' ? -1 : 1;
	const roll = (x0: number, x1: number, z0: number, z1: number, r: number, h = sh) =>
		add(
			g,
			new RoundedBoxGeometry(
				x1 - x0,
				h - F,
				z1 - z0,
				7,
				Math.min(r, (x1 - x0) / 2.05, (h - F) / 2.05)
			),
			body,
			side * ((x0 + x1) / 2),
			F + (h - F) / 2,
			(z0 + z1) / 2
		);
	// Everything below is laid out with the chaise at +x; `side` mirrors it.
	const xL = -w / 2,
		xR = w / 2,
		split = xR - cw,
		zc = zb - cd;
	const armFront = zf + 0.3;
	if (n > 0) {
		const row = (x0: number, x1: number, z0: number, k: number) => {
			const s = (x1 - x0) / k;
			for (let i = 0; i < k; i++)
				roll(x0 + s * i - 0.004, x0 + s * (i + 1) + 0.004, z0, zb - B * 0.6, 0.105);
		};
		roll(xL, xL + aw + 0.02, zf + 0.015, armFront + 0.05, 0.11, sh - 0.02);
		if (cw) {
			row(xL + aw, split, zf, n);
			const k = Math.max(2, Math.round(((cw - aw) * n) / (split - xL - aw)));
			row(split, xR - aw, zc, k);
			roll(xR - aw - 0.02, xR, zc + 0.015, armFront + 0.05, 0.11, sh - 0.02);
		} else {
			row(xL + aw, xR - aw, zf, n);
			roll(xR - aw - 0.02, xR, zf + 0.015, armFront + 0.05, 0.11, sh - 0.02);
		}
	} else {
		roll(xL, cw ? split + 0.01 : xR, zf, zb - 0.02, 0.15);
		if (cw) roll(split - 0.01, xR, zc, zb - 0.02, 0.15);
	}
	for (const x of [xL + aw / 2 + 0.012, xR - aw / 2 - 0.012])
		add(g, arm(aw, ah - F, armFront - (n ? 0 : 0.02), zb), body, side * x, F, 0);
	const iw = w - 2 * aw;
	add(
		g,
		new RoundedBoxGeometry(iw + 0.02, ah + 0.02 - F, B, 4, 0.035),
		body,
		0,
		F + (ah + 0.02 - F) / 2,
		zb - B / 2
	);
	const pw = iw / 2 + 0.05,
		ph = H - sh + 0.05;
	for (const s of [-1, 1]) {
		const p = add(g, pillow(pw, ph, 0.27), body, s * (iw / 4), sh + ph / 2 - 0.035, zb - B - 0.1);
		p.rotation.set(0.16, 0, s * 0.006);
	}
	if (o.accents === 'balls') {
		const e = cw ? 1 : -1;
		for (const [r, x, z] of [
			[0.125, iw / 2 - 0.15, zb - B - 0.34],
			[0.075, iw / 2 - 0.36, zb - B - 0.44]
		])
			add(g, new THREE.SphereGeometry(r, 36, 24), body, side * e * x, sh + r - 0.012, z);
	} else if (o.accents === 'pillows') {
		const a = add(
			g,
			pillow(0.56, 0.5, 0.2),
			body,
			side * (iw / 2 - 0.13),
			sh + 0.22,
			zb - B - 0.42
		);
		a.rotation.set(0, side * -1.25, 0);
		a.rotateX(0.2);
		const b = add(
			g,
			pillow(0.38, 0.38, 0.15),
			body,
			-side * (iw / 2 - 0.12),
			sh + 0.17,
			zb - B - 0.36
		);
		b.rotation.set(0, side * 0.85, 0);
		b.rotateX(0.25);
	}
	const feet: [number, number][] = [
		[xL + 0.18, zf + 0.12],
		[xL + 0.18, zb - 0.1],
		[xR - 0.18, zb - 0.1],
		[xR - 0.18, (cw ? zc : zf) + 0.12]
	];
	if (cw) feet.push([split + 0.15, zc + 0.12], [split - 0.15, zf + 0.12]);
	for (const [x, z] of feet) cyl(g, 0.024, 0.022, F + 0.02, legs, side * x, (F + 0.02) / 2, z, 16);
}
