import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** Plan coordinates (x right, y up on the drawing) map to three.js as (x, height, −y). */
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const w3 = (x: number, y: number, h = 0) => V(x, h, -y);

export function rgb(hex: string): [number, number, number] {
	let h = String(hex).replace('#', '');
	if (h.length === 3) h = [...h].map((c) => c + c).join('');
	return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) || 0) as [number, number, number];
}

export function shade(hex: string, k: number): string {
	return (
		'#' +
		rgb(hex)
			.map((v) =>
				Math.max(0, Math.min(255, Math.round(v * k)))
					.toString(16)
					.padStart(2, '0')
			)
			.join('')
	);
}

/** Small deterministic PRNG (Park–Miller), so rebuilt scenes look the same. */
export function rng(seed: number) {
	let s = seed % 2147483647 || 1;
	return (a = 0, b = 1) => a + ((s = (s * 16807) % 2147483647) / 2147483647) * (b - a);
}

export type Parent = THREE.Object3D;

export function add(
	par: Parent,
	geo: THREE.BufferGeometry,
	mat: THREE.Material,
	x: number,
	y: number,
	z: number,
	cast = true
) {
	const m = new THREE.Mesh(geo, mat);
	m.position.set(x, y, z);
	m.castShadow = cast;
	m.receiveShadow = true;
	par.add(m);
	return m;
}

export const box = (
	par: Parent,
	w: number,
	h: number,
	d: number,
	mat: THREE.Material,
	x: number,
	y: number,
	z: number,
	cast = true
) => add(par, new THREE.BoxGeometry(w, h, d), mat, x, y, z, cast);

/** Axis-aligned box given by plan extents and a height range. */
export const pbox = (
	par: Parent,
	x0: number,
	x1: number,
	y0: number,
	y1: number,
	h0: number,
	h1: number,
	mat: THREE.Material,
	cast = true
) =>
	add(
		par,
		new THREE.BoxGeometry(x1 - x0, h1 - h0, y1 - y0),
		mat,
		(x0 + x1) / 2,
		(h0 + h1) / 2,
		-(y0 + y1) / 2,
		cast
	);

export const rbox = (
	par: Parent,
	w: number,
	h: number,
	d: number,
	r: number,
	mat: THREE.Material,
	x: number,
	y: number,
	z: number
) =>
	add(
		par,
		new RoundedBoxGeometry(w, h, d, 4, Math.max(0.001, Math.min(r, w / 2, h / 2, d / 2) - 0.001)),
		mat,
		x,
		y,
		z
	);

export const cyl = (
	par: Parent,
	rt: number,
	rb: number,
	h: number,
	mat: THREE.Material,
	x: number,
	y: number,
	z: number,
	seg = 24,
	cast = true
) => add(par, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, cast);

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	return [c, c.getContext('2d')!];
}

/** Multiplies the UVs of a geometry, so a shared texture tiles by size. */
export function scaleUV(geo: THREE.BufferGeometry, su: number, sv: number) {
	const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
	for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
	uv.needsUpdate = true;
	return geo;
}

/** Swaps U and V, turning a texture by 90°. */
export function swapUV(geo: THREE.BufferGeometry) {
	const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
	for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
	uv.needsUpdate = true;
	return geo;
}

/** Shifts the UVs of a geometry. */
export function offsetUV(geo: THREE.BufferGeometry, du: number, dv: number) {
	const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
	for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + du, uv.getY(i) + dv);
	uv.needsUpdate = true;
	return geo;
}

export function disposeTree(o: THREE.Object3D, keep: Set<THREE.Material | THREE.Texture>) {
	o.traverse((c) => {
		const mesh = c as THREE.Mesh;
		mesh.geometry?.dispose();
		const m = mesh.material;
		if (!m) return;
		for (const x of Array.isArray(m) ? m : [m]) if (!keep.has(x)) x.dispose();
	});
}
