import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { FridgeSpec, UpperModule } from '../schema/types';
import type { MaterialLibrary } from './materials';
import { add, box, cyl } from './util';

/*
 * Appliances are built in a local frame: x to the right of someone facing the wall, y up,
 * z out of the wall.
 */

/** Free-standing multi-door fridge in black: `quad` (four doors) or `french` (two doors, two drawers). */
export function buildFridge(g: THREE.Object3D, f: FridgeSpec, lib: MaterialLibrary) {
	const glass = f.finish === 'glass',
		D = 0.055,
		F = 0.03,
		back = 0.03,
		zb = back + f.d - D;
	const door = lib.get(
			glass
				? {
						type: 'solid',
						color: '#070808',
						roughness: 0.08,
						clearcoat: 1,
						clearcoatRoughness: 0.03
					}
				: {
						type: 'solid',
						color: '#1d1e1f',
						roughness: 0.5,
						clearcoat: 0.25,
						clearcoatRoughness: 0.45
					}
		),
		body = lib.get({ type: 'solid', color: '#232425', roughness: 0.6 }),
		dark = lib.get({ type: 'solid', color: '#0c0d0d', roughness: 0.7 });
	box(
		g,
		f.w - 0.006,
		f.h - F - 0.004,
		f.d - D - 0.004,
		body,
		0,
		F + (f.h - F) / 2,
		(back + zb) / 2
	);
	box(g, f.w - 0.08, F, f.d - 0.1, dark, 0, F / 2, (back + zb) / 2 - 0.02);
	const leaf = (x0: number, x1: number, y0: number, y1: number) =>
		add(
			g,
			new RoundedBoxGeometry(x1 - x0, y1 - y0, D, 3, glass ? 0.003 : 0.006),
			door,
			(x0 + x1) / 2,
			(y0 + y1) / 2,
			zb + D / 2
		);
	const h = f.w / 2,
		c = 0.0035;
	/** Recessed grip along the top edge of the lower doors or drawers. */
	const grip = (y0: number, y1: number) =>
		box(g, f.w - 0.008, y1 - y0, 0.02, dark, 0, (y0 + y1) / 2, zb + 0.012);
	if (f.style === 'french') {
		const k = f.h / 1.85;
		leaf(-h, h, F, 0.45 * k);
		grip(0.45 * k, 0.49 * k);
		leaf(-h, h, 0.49 * k, 0.8 * k);
		grip(0.8 * k, 0.86 * k);
		leaf(-h, -c, 0.86 * k, f.h);
		leaf(c, h, 0.86 * k, f.h);
	} else {
		const s = F + (f.h - F) * 0.455;
		for (const [a, b] of [
			[-h, -c],
			[c, h]
		]) {
			leaf(a, b, F, s - 0.02);
			leaf(a, b, s + 0.004, f.h);
		}
		grip(s - 0.022, s + 0.004);
		// Control panel on the left door.
		const panel = lib.get({ type: 'solid', color: '#050606', roughness: 0.12, clearcoat: 1 });
		box(g, 0.052, 0.16, 0.002, panel, -0.062, f.h * 0.835, zb + D + 0.0005, false);
		const lit = lib.get({ type: 'emissive', color: '#cfd8dc', intensity: 0.7 });
		for (const [x, y, w] of [
			[-0.062, 0.028, 0.02],
			[-0.07, 0.056, 0.006],
			[-0.052, 0.056, 0.006],
			[-0.07, -0.02, 0.006],
			[-0.052, -0.02, 0.006],
			[-0.052, -0.05, 0.006]
		])
			box(g, w, 0.005, 0.0006, lit, x, f.h * 0.835 + y, zb + D + 0.0018, false);
	}
}

/** Wall-mounted designer hood: an upright `cylinder` or a rounded `ellipse` box. Origin at its base. */
export function buildHood(g: THREE.Object3D, m: UpperModule, lib: MaterialLibrary) {
	const cylinder = m.style !== 'ellipse',
		w = m.hoodW ?? (cylinder ? 0.35 : 0.5),
		h = m.hoodH ?? (cylinder ? 0.8 : 0.55),
		d = m.hoodD ?? (cylinder ? 0.42 : 0.29);
	const black = lib.get({
			type: 'solid',
			color: '#1b1c1d',
			roughness: 0.42,
			clearcoat: 0.3,
			clearcoatRoughness: 0.4
		}),
		mesh = lib.get({ type: 'metal', color: '#4b4d4f', roughness: 0.5 }),
		lit = lib.get('led'),
		key = lib.get({ type: 'solid', color: '#6d7073', roughness: 0.4 });
	if (cylinder) {
		const r = w / 2,
			z = d - r;
		cyl(g, r, r, h, black, 0, h / 2, z, 72);
		box(g, w * 0.5, h - 0.04, z, black, 0, h / 2, z / 2);
		box(g, w * 0.5, 0.004, w * 0.42, mesh, 0, -0.001, z, false);
		for (const [x, y] of [
			[0, 1],
			[1, 0],
			[0, -1],
			[-1, 0]
		])
			cyl(g, 0.02, 0.02, 0.004, lit, x * r * 0.8, -0.002, z + y * r * 0.8, 24, false);
		for (let i = 0; i < 6; i++)
			cyl(g, 0.005, 0.005, 0.004, key, 0, 0.1 + i * 0.022, d, 14, false).rotation.x = Math.PI / 2;
		return;
	}
	// Flat front that curves back to the wall at both ends.
	const s = new THREE.Shape(),
		b = 0.004,
		x = w / 2 - b,
		R = Math.min(d * 0.8, w * 0.32);
	s.moveTo(-x, 0);
	s.lineTo(-x, d - b - R);
	s.bezierCurveTo(-x, d - b - R * 0.4, -x + R * 0.4, d - b, -x + R, d - b);
	s.lineTo(x - R, d - b);
	s.bezierCurveTo(x - R * 0.4, d - b, x, d - b - R * 0.4, x, d - b - R);
	s.lineTo(x, 0);
	s.closePath();
	const geo = new THREE.ExtrudeGeometry(s, {
		depth: h - 2 * b,
		bevelEnabled: true,
		bevelThickness: b,
		bevelSize: b,
		bevelSegments: 3,
		curveSegments: 32
	});
	// Shape y becomes depth, extrusion becomes height.
	geo.rotateX(Math.PI / 2).translate(0, h - b, 0);
	add(g, geo, black, 0, 0, 0);
	box(g, w * 0.62, 0.004, d * 0.5, mesh, 0, -0.001, d * 0.45, false);
	box(g, w * 0.42, 0.006, 0.008, lit, 0, 0.001, d - 0.02, false);
	for (let i = -2; i <= 2; i++) box(g, 0.01, 0.01, 0.002, key, i * 0.02, 0.06, d + 0.0005, false);
}
