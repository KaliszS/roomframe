import * as THREE from 'three';
import type { MaterialDef, MaterialRef } from '../schema/types';
import { canvas, rgb, shade } from './util';

/** Materials every design can use by id without defining them. */
export const BUILTIN: Record<string, MaterialDef> = {
	white: { type: 'paint', color: '#fbfbfa', roughness: 0.6 },
	black: { type: 'solid', color: '#161616', roughness: 0.4, metalness: 0.3 },
	steel: { type: 'metal', color: '#c7c9cb', roughness: 0.28 },
	'steel-dark': { type: 'metal', color: '#5d5d5b', roughness: 0.5, metalness: 0.4 },
	brass: { type: 'metal', color: '#b8955a' },
	chrome: { type: 'metal', color: '#e4e6e8', roughness: 0.12 },
	glass: { type: 'glass', color: '#cfe7f3', opacity: 0.22 },
	'black-glass': { type: 'solid', color: '#0b0c0e', roughness: 0.06, metalness: 0.2 },
	oven: { type: 'metal', color: '#2e3033', roughness: 0.35, metalness: 0.6 },
	sill: { type: 'solid', color: '#e2e0da', roughness: 0.4 },
	concrete: { type: 'solid', color: '#bdbbb5', roughness: 0.9 },
	'hall-tile': { type: 'solid', color: '#9b6a45', roughness: 0.35 },
	leaf: { type: 'solid', color: '#56643f', roughness: 0.8 },
	bark: { type: 'solid', color: '#6b5a45' },
	led: { type: 'emissive', color: '#ffffff', emissive: '#ffe2b0', intensity: 1.6 },
	opal: { type: 'emissive', color: '#fff8ec', emissive: '#ffe6bd', intensity: 0.9, roughness: 0.3 },
	walls: { type: 'paint', color: '#f3f2ee' },
	ceiling: { type: 'paint', color: '#fbfbf9' },
	floor: { type: 'wood', color: '#d6b288', color2: '#a8805c', plank: [0.2, 1.4] },
	frames: { type: 'solid', color: '#f4f4f2', roughness: 0.45 }
};

type Mat = THREE.MeshPhysicalMaterial;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Tileable-enough 2D value noise with a fixed seed. */
function valueNoise(seed: number) {
	let s = seed;
	const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
	const N = 128;
	const g = new Float32Array(N * N).map(() => r());
	const vn = (X: number, Y: number) => {
		const xi = Math.floor(X),
			yi = Math.floor(Y),
			fx = smooth(X - xi),
			fy = smooth(Y - yi);
		const a = (xi & 127) + (yi & 127) * N,
			b = ((xi + 1) & 127) + (yi & 127) * N;
		const c = (xi & 127) + ((yi + 1) & 127) * N,
			e = ((xi + 1) & 127) + ((yi + 1) & 127) * N;
		return g[a] + (g[b] - g[a]) * fx + (g[c] - g[a]) * fy + (g[a] - g[b] - g[c] + g[e]) * fx * fy;
	};
	return { vn, r };
}

/** Converts a height field (0..1) into a tangent-space normal map. */
function normalCanvas(h: Float32Array, W: number, H: number, strength: number) {
	const [c, x] = canvas(W, H);
	const img = x.createImageData(W, H);
	const d = img.data;
	for (let y = 0; y < H; y++)
		for (let i = 0; i < W; i++) {
			const l = h[y * W + ((i - 1 + W) % W)],
				rr = h[y * W + ((i + 1) % W)];
			const u = h[((y - 1 + H) % H) * W + i],
				dn = h[((y + 1) % H) * W + i];
			let nx = (l - rr) * strength,
				ny = (dn - u) * strength;
			const nz = 1,
				len = Math.hypot(nx, ny, nz);
			nx /= len;
			ny /= len;
			const o = (y * W + i) * 4;
			d[o] = (nx * 0.5 + 0.5) * 255;
			d[o + 1] = (ny * 0.5 + 0.5) * 255;
			d[o + 2] = (nz / len) * 255;
			d[o + 3] = 255;
		}
	x.putImageData(img, 0, 0);
	return c;
}

/** Wood grain: noise stretched along the plank, cathedral figure, gentle plank-to-plank variation. */
function woodCanvas(
	W: number,
	HH: number,
	pw: number,
	pl: number,
	lt: number[],
	dk: number[],
	joints: boolean,
	seed: number,
	bevel = false
) {
	const [c, x] = canvas(W, HH);
	const img = x.createImageData(W, HH);
	const d = img.data;
	const height = new Float32Array(W * HH);
	const { vn, r } = valueNoise(seed);
	for (let i = 0; i < W / pw; i++) {
		const off = Math.floor(r() * pl);
		for (let j = 0; j < HH / pl; j++) {
			const k = 0.97 + r() * 0.06,
				ox = r() * 900,
				oy = r() * 900,
				y0 = off + j * pl;
			// Cathedral figures (arched growth rings) and a few small knots per plank.
			const caths = Array.from({ length: 1 + Math.floor(r() * 2) }, () => ({
				cx: pw * (0.25 + r() * 0.5),
				cy: pl * r(),
				cs: 0.05 + r() * 0.04
			}));
			const knots = Array.from({ length: joints ? Math.floor(r() * 3) : 0 }, () => ({
				kx: 6 + r() * (pw - 12),
				ky: r() * pl,
				kr: 1.5 + r() * 3
			}));
			for (let v = 0; v < pl; v++) {
				const py = (y0 + v) % HH;
				for (let u = 0; u < pw; u++) {
					const n1 =
						vn(ox + u * 0.09, oy + v * 0.006) * 0.6 +
						vn(ox + u * 0.25, oy + v * 0.015) * 0.3 +
						vn(ox + u * 0.7, oy + v * 0.04) * 0.1;
					const n2 = vn(ox + u * 1.3 + 50, oy + v * 0.08);
					// Fine straight grain lines along the plank.
					const lines = Math.pow(Math.abs(Math.sin((u + n1 * 14) * 0.9)), 18);
					let t = 0.55 + (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.14 - lines * 0.12;
					for (const q of caths) {
						const dd = Math.hypot((u - q.cx) * 1.0, (v - q.cy) * q.cs);
						if (dd < 30)
							t -= Math.pow(Math.abs(Math.sin(dd * 0.75 + n1 * 5)), 10) * 0.22 * (1 - dd / 30);
					}
					for (const q of knots) {
						const dd = Math.hypot(u - q.kx, (v - q.ky) * 0.45);
						if (dd < q.kr) t -= 0.45 * (1 - dd / q.kr);
						else if (dd < q.kr * 3)
							t -= Math.pow(Math.abs(Math.sin(dd * 1.6)), 6) * 0.15 * (1 - dd / (q.kr * 3));
					}
					if (n2 > 0.78) t -= (0.1 * (n2 - 0.78)) / 0.22;
					t = Math.min(1, Math.max(0, t));
					let sh = k,
						hh = 1 - (1 - t) * 0.05;
					if (joints) {
						const e = Math.min(u, pw - 1 - u, v, pl - 1 - v);
						if (bevel) {
							// Four-sided V-groove: a dark seam with sloped, slightly shaded edges.
							if (e < 1) ((sh *= 0.62), (hh = 0.05));
							else if (e < 3.5) {
								const q = (e - 1) / 2.5;
								sh *= 0.8 + 0.2 * q;
								hh = 0.15 + 0.85 * q;
							}
						} else if (e < 1) ((sh *= 0.9), (hh = 0.3));
						else if (e < 2) ((sh *= 0.97), (hh = 0.75));
					}
					const idx = py * W + i * pw + u;
					height[idx] = hh;
					const o = idx * 4;
					for (let q = 0; q < 3; q++) d[o + q] = (dk[q] + (lt[q] - dk[q]) * t) * sh;
					d[o + 3] = 255;
				}
			}
		}
	}
	x.putImageData(img, 0, 0);
	return { color: c, normal: joints ? normalCanvas(height, W, HH, bevel ? 1.6 : 1.2) : null };
}

/**
 * A panel of N×N ceramic tiles with thin grout, tiny edge bevels, a slight tone
 * difference per tile and a faint glaze texture. The texture repeats every N tiles.
 */
export const TILE_GRID = 4;
function tileCanvas(color: string, grout: string, aspect: number) {
	const N = TILE_GRID,
		TW = 192,
		TH = Math.max(32, Math.round(TW / aspect));
	const W = TW * N,
		H = TH * N;
	const [c, x] = canvas(W, H);
	const img = x.createImageData(W, H);
	const d = img.data,
		height = new Float32Array(W * H);
	const base = rgb(color),
		g = rgb(grout);
	const { vn, r } = valueNoise(3);
	const tone = Array.from({ length: N * N }, () => 1 + (r() - 0.5) * 0.035);
	const gw = 1.2,
		bev = 3;
	for (let y = 0; y < H; y++)
		for (let i = 0; i < W; i++) {
			const ti = Math.floor(i / TW),
				tj = Math.floor(y / TH),
				u = i - ti * TW,
				v = y - tj * TH;
			const e = Math.min(u, TW - 1 - u, v, TH - 1 - v);
			const idx = y * W + i,
				o = idx * 4;
			const glaze = (vn(i * 0.02, y * 0.02) - 0.5) * 0.025 + (vn(i * 0.35, y * 0.35) - 0.5) * 0.012;
			const k = tone[tj * N + ti] * (1 + glaze);
			let col = base.map((v2) => v2 * k),
				h = 1;
			if (e < gw) ((col = g), (h = 0));
			else if (e < gw + bev) {
				const t = (e - gw) / bev;
				h = 0.35 + 0.65 * t;
				col = col.map((v2) => v2 * (0.96 + 0.04 * t));
			}
			height[idx] = h;
			for (let q = 0; q < 3; q++) d[o + q] = col[q];
			d[o + 3] = 255;
		}
	x.putImageData(img, 0, 0);
	return { color: c, normal: normalCanvas(height, W, H, 2.2) };
}

type Lay = 'grid' | 'hex' | 'chevron' | 'leaf';
/** Columns and rows of pieces in one repeat of a mosaic texture (even, so patterns wrap). */
const MOSAIC: Record<Lay, [number, number]> = {
	grid: [16, 4],
	hex: [12, 12],
	chevron: [8, 12],
	leaf: [48, 8]
};
/** Size in metres covered by one repeat of a mosaic texture. */
function mosaicSize(tw: number, th: number, lay: Lay) {
	const [cols, rows] = MOSAIC[lay];
	return [cols * tw * (lay === 'leaf' ? 0.5 : 1), rows * th * (lay === 'hex' ? 0.75 : 1)];
}

/**
 * Mosaic of small pieces: a straight grid, upright hexagons, a 45° chevron (`tw` is the column
 * width, `th` the vertical pitch) or upright leaves. Each piece takes a random colour from
 * `colors`, with a slight tone shift, 2 mm grout, soft edges and optional marble veins.
 */
function mosaicCanvas(
	colors: string[],
	grout: string,
	tw: number,
	th: number,
	lay: Lay,
	vein?: string
) {
	const [cols, rows] = MOSAIC[lay];
	const [mw, mh] = mosaicSize(tw, th, lay);
	const px = 1536 / Math.max(mw, mh);
	const W = Math.round(mw * px),
		H = Math.round(mh * px);
	const [c, x] = canvas(W, H);
	const img = x.createImageData(W, H);
	const d = img.data,
		height = new Float32Array(W * H);
	const pal = colors.map(rgb),
		g = rgb(grout),
		ve = vein ? rgb(vein) : null;
	const { vn, r } = valueNoise(9);
	const piece = Array.from({ length: cols * rows }, () => ({
		col: pal[Math.floor(r() * pal.length)],
		tone: 1 + (r() - 0.5) * 0.07,
		ox: r() * 90,
		oy: r() * 90
	}));
	const gap = 0.001,
		bev = 0.0015;
	// Vertical scale that turns the given piece into a regular hexagon.
	const ky = tw / 0.866 / th;
	for (let y = 0; y < H; y++)
		for (let i = 0; i < W; i++) {
			const u = ((i + 0.5) / W) * mw,
				v = ((y + 0.5) / H) * mh;
			// Distance to the piece's edge, and its column and row.
			let e = -1,
				ci = 0,
				ri = 0;
			if (lay === 'hex') {
				const sy = th * 0.75,
					r0 = Math.floor(v / sy);
				for (let q = r0; q <= r0 + 1; q++) {
					const off = q & 1 ? 0.5 : 0;
					const k = Math.round(u / tw - off);
					const dx = Math.abs(u - (k + off) * tw),
						dy = Math.abs(v - q * sy) * ky;
					const t = tw / 2 - Math.max(dx, dx / 2 + dy * 0.866);
					if (t > e) ((e = t), (ci = k), (ri = q));
				}
			} else if (lay === 'leaf') {
				// Outlines follow cos², so leaves shifted by half a length fit without gaps.
				const sx = tw / 2,
					c0 = Math.floor(u / sx);
				for (let k = c0; k <= c0 + 1; k++) {
					const vv = v / th - (k & 1 ? 0.5 : 0);
					const q = Math.floor(vv),
						a = Math.PI * (vv - q - 0.5);
					const slope = (sx * Math.PI * Math.sin(2 * a)) / th;
					const t = (sx * Math.cos(a) ** 2 - Math.abs(u - k * sx)) / Math.hypot(1, slope);
					if (t > e) ((e = t), (ci = k), (ri = q));
				}
			} else {
				ci = Math.floor(u / tw);
				const a = u - ci * tw;
				const vv = lay === 'chevron' ? v - (ci & 1 ? tw - a : a) : v;
				ri = Math.floor(vv / th);
				const b = vv - ri * th;
				const eb = Math.min(b, th - b) * (lay === 'chevron' ? Math.SQRT1_2 : 1);
				e = Math.min(a, tw - a, eb);
			}
			const p = piece[(((ri % rows) + rows) % rows) * cols + (((ci % cols) + cols) % cols)];
			const idx = y * W + i,
				o = idx * 4;
			const k = p.tone * (1 + (vn(i * 0.03, y * 0.03) - 0.5) * 0.05);
			const t = Math.min(1, Math.max(0, (e - gap) / bev));
			height[idx] = e < gap ? 0 : 0.3 + 0.7 * t;
			let m = 0;
			if (ve && e >= gap) {
				// Every piece is cut from a different spot of the marble.
				const a = p.ox + u * 28,
					b = p.oy + v * 28;
				const n = vn(a + vn(a * 2, b * 2) * 1.4, b) - 0.5;
				m = Math.max(0, 1 - Math.abs(n) / 0.05) * 0.55 + Math.max(0, 1 - Math.abs(n) / 0.25) * 0.15;
			}
			for (let q = 0; q < 3; q++) {
				const col = ve ? p.col[q] * (1 - m) + ve[q] * m : p.col[q];
				d[o + q] = e < gap ? g[q] : col * k * (0.93 + 0.07 * t);
			}
			d[o + 3] = 255;
		}
	x.putImageData(img, 0, 0);
	return { color: c, normal: normalCanvas(height, W, H, 2) };
}

/**
 * Marble: a soft cloudy base, main veins that wander and branch (drawn along
 * contour lines of warped noise, with a diffuse halo), and fine hairline veins.
 */
function stoneCanvas(color: string, vein: string) {
	const S = 1024;
	const [c, x] = canvas(S, S);
	const img = x.createImageData(S, S);
	const d = img.data,
		base = rgb(color),
		v2 = rgb(vein);
	const A = valueNoise(21),
		B = valueNoise(57);
	const fbm = (n: typeof A, u: number, v: number, o = 5) => {
		let s = 0,
			a = 0.5,
			f = 1;
		for (let k = 0; k < o; k++) ((s += n.vn(u * f, v * f) * a), (a *= 0.5), (f *= 2.03));
		return s / (1 - 0.5 ** o);
	};
	for (let y = 0; y < S; y++)
		for (let i = 0; i < S; i++) {
			const u = i / 128,
				v = y / 128;
			const wx = fbm(A, u * 0.6 + 3.1, v * 0.6),
				wy = fbm(A, u * 0.6, v * 0.6 + 7.7);
			const main = fbm(B, u * 0.35 + wx * 1.6, v * 0.5 + wy * 1.6, 5);
			const hair = fbm(A, u * 1.3 + wx * 2.2 + 11, v * 1.1 + wy * 2.2, 4);
			const width = 0.006 + 0.012 * fbm(B, u * 0.8 + 5, v * 0.8, 2);
			const dm = Math.abs(main - 0.5),
				dh = Math.abs(hair - 0.5);
			const core = Math.max(0, 1 - dm / width) ** 1.5;
			const halo = Math.exp(-dm / (width * 6)) * 0.22;
			const fine =
				Math.max(0, 1 - dh / 0.0035) * 0.55 * (fbm(B, u * 2, v * 2, 2) > 0.45 ? 1 : 0.25);
			const cloud = (fbm(A, u * 0.25 + 20, v * 0.25, 3) - 0.5) * 0.05;
			const t = Math.min(1, core * 0.85 + halo + fine);
			const o = (y * S + i) * 4;
			for (let q = 0; q < 3; q++) d[o + q] = base[q] * (1 + cloud) * (1 - t) + v2[q] * t;
			d[o + 3] = 255;
		}
	x.putImageData(img, 0, 0);
	return c;
}

function knitCanvas(color: string) {
	const [c, x] = canvas(256, 256);
	x.fillStyle = color;
	x.fillRect(0, 0, 256, 256);
	for (let r = 0; r < 16; r++)
		for (let k = 0; k < 16; k++) {
			x.strokeStyle = r % 2 ? 'rgba(90,70,45,.3)' : 'rgba(255,245,225,.35)';
			x.lineWidth = 3;
			x.beginPath();
			x.moveTo(k * 16, r * 16);
			x.lineTo(k * 16 + 8, r * 16 + 8);
			x.lineTo(k * 16 + 16, r * 16);
			x.stroke();
		}
	return c;
}

/** An abstract print of tonal squares, derived from one colour. */
function artCanvas(color: string) {
	const [c, x] = canvas(500, 400);
	x.fillStyle = shade(color, 0.3);
	x.fillRect(0, 0, 500, 400);
	x.fillStyle = '#f1ece3';
	x.fillRect(12, 12, 476, 376);
	const ks = [1.05, 0.8, 0.5, 1.15, 0.68, 0.92, 0.42, 1.0, 0.75];
	const X = [80, 190, 310, 420],
		Y = [70, 165, 250, 330];
	let k = 0;
	for (let i = 0; i < 3; i++)
		for (let j = 0; j < 3; j++) {
			x.fillStyle = shade(color, ks[k++]);
			x.fillRect(X[j], Y[i], X[j + 1] - X[j], Y[i + 1] - Y[i]);
		}
	return c;
}

export class MaterialLibrary {
	defs: Record<string, MaterialDef>;
	private mats = new Map<string, Mat>();
	private inline = new Map<string, Mat>();
	private derived: { mat: Mat; from: string; k: number }[] = [];
	private clones = new Map<string, Mat[]>();
	private tex = new Map<string, THREE.Texture>();
	private loader = new THREE.TextureLoader();
	/** Called when an image texture has finished loading. */
	onTexture?: () => void;

	constructor(
		defs: Record<string, MaterialDef>,
		private anisotropy = 4
	) {
		this.defs = structuredClone(defs);
	}

	/** Every material and texture owned by the library (kept alive across object rebuilds). */
	owned(): Set<THREE.Material | THREE.Texture> {
		const s = new Set<THREE.Material | THREE.Texture>();
		for (const m of this.mats.values()) s.add(m);
		for (const m of this.inline.values()) s.add(m);
		for (const d of this.derived) s.add(d.mat);
		for (const l of this.clones.values()) l.forEach((m) => s.add(m));
		for (const t of this.tex.values()) s.add(t);
		return s;
	}

	def(id: string): MaterialDef | undefined {
		return this.defs[id] ?? BUILTIN[id];
	}

	/** Resolves a reference to a live material. Library ids stay in sync with later {@link set} calls. */
	get(ref: MaterialRef | undefined, fallback: MaterialRef = 'white'): Mat {
		const r = ref ?? fallback;
		if (typeof r === 'string') {
			if (r.startsWith('#')) return this.inlineMat({ type: 'solid', color: r, roughness: 0.75 });
			const known = this.mats.get(r);
			if (known) return known;
			const d = this.def(r);
			if (!d) return this.get(fallback === r ? 'white' : fallback);
			const m = new THREE.MeshPhysicalMaterial();
			this.apply(m, d);
			this.mats.set(r, m);
			return m;
		}
		return this.inlineMat(r);
	}

	private inlineMat(d: MaterialDef) {
		const key = JSON.stringify(d);
		let m = this.inline.get(key);
		if (!m) {
			m = new THREE.MeshPhysicalMaterial();
			this.apply(m, d);
			this.inline.set(key, m);
		}
		return m;
	}

	/** Main colour of a definition, following `copy`. */
	private baseColor(d: MaterialDef | undefined) {
		return (d?.copy && this.def(d.copy)?.color) || d?.color;
	}

	/** A solid material whose colour is `ref`'s colour times `k`, updated when `ref` changes. */
	derive(ref: MaterialRef | undefined, k: number): Mat {
		const m = new THREE.MeshPhysicalMaterial({ roughness: 0.8 });
		const id = typeof ref === 'string' && !ref.startsWith('#') ? ref : '';
		const base =
			typeof ref === 'string'
				? ref.startsWith('#')
					? ref
					: this.baseColor(this.def(ref))
				: ref?.color;
		m.color.set(shade(base ?? '#cccccc', k));
		if (id) this.derived.push({ mat: m, from: id, k });
		return m;
	}

	/** A transparent copy for walls that fade away when they block the camera. */
	fading(ref: MaterialRef | undefined, fallback: MaterialRef): Mat {
		const src = this.get(ref, fallback);
		const m = src.clone();
		m.transparent = true;
		m.userData.base = src.opacity;
		const id = typeof ref === 'string' ? ref : typeof fallback === 'string' ? fallback : '';
		if (id) {
			if (!this.clones.has(id)) this.clones.set(id, []);
			this.clones.get(id)!.push(m);
		}
		return m;
	}

	/** Merges `patch` into material `id` and updates everything that uses it. */
	set(id: string, patch: MaterialDef) {
		const next = { ...(this.def(id) ?? {}), ...patch };
		this.defs[id] = next;
		const m = this.mats.get(id);
		if (m) this.apply(m, next);
		for (const d of this.derived)
			if (d.from === id) d.mat.color.set(shade(this.baseColor(next) ?? '#cccccc', d.k));
		this.refresh(id);
		// Materials that copy this one follow it.
		for (const [k, d] of Object.entries(this.defs))
			if (d.copy === id && k !== id) this.refresh(k, true);
	}

	private refresh(id: string, self = false) {
		const next = this.def(id);
		if (!next) return;
		if (self) {
			const m = this.mats.get(id);
			if (m) this.apply(m, next);
		}
		for (const c of this.clones.get(id) ?? []) {
			this.apply(c, next);
			c.transparent = true;
			c.userData.base = c.opacity;
		}
	}

	private texture(key: string, make: () => HTMLCanvasElement | null, srgb = true) {
		let t = this.tex.get(key);
		if (!t) {
			const cv = make();
			if (!cv) return null;
			t = new THREE.CanvasTexture(cv);
			t.wrapS = t.wrapT = THREE.RepeatWrapping;
			t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
			t.anisotropy = this.anisotropy;
			this.tex.set(key, t);
		}
		return t;
	}

	/** Two textures from one generator, cached together. */
	private pair(
		key: string,
		make: () => { color: HTMLCanvasElement; normal: HTMLCanvasElement | null }
	) {
		if (!this.tex.has(key + ':c')) {
			const r = make();
			this.texture(key + ':c', () => r.color);
			if (r.normal) this.texture(key + ':n', () => r.normal, false);
		}
		return { map: this.tex.get(key + ':c')!, normal: this.tex.get(key + ':n') ?? null };
	}

	apply(m: Mat, d0: MaterialDef) {
		// `copy` borrows another material's look (e.g. a sticker in the worktop's pattern);
		// the surface keeps its own visibility and, for tiles, the grout relief underneath.
		const src = d0.copy ? this.def(d0.copy) : undefined;
		const d: MaterialDef =
			src && !src.copy ? { ...src, hidden: d0.hidden, opacity: d0.opacity ?? src.opacity } : d0;
		const type = d.type ?? 'solid';
		const color = d.color ?? '#cccccc';
		m.map = null;
		m.normalMap = null;
		m.normalScale.set(1, 1);
		m.emissive.set('#000000');
		m.emissiveIntensity = 1;
		m.transparent = false;
		m.opacity = 1;
		m.depthWrite = true;
		m.side = THREE.FrontSide;
		m.metalness = 0;
		m.clearcoat = 0;
		m.clearcoatRoughness = 0.1;
		m.sheen = 0;
		m.color.set(color);
		switch (type) {
			case 'paint':
				m.roughness = 0.95;
				m.side = THREE.DoubleSide;
				break;
			case 'wood': {
				const c2 = d.color2 ?? shade(color, 0.8);
				if (d.plank) {
					const [pw, pl] = d.plank;
					const t = d.bevel
						? this.pair(`plankv:${color}:${c2}`, () =>
								woodCanvas(1280, 1792, 128, 896, rgb(color), rgb(c2), true, 11, true)
							)
						: this.pair(`plank:${color}:${c2}`, () =>
								woodCanvas(800, 1120, 80, 560, rgb(color), rgb(c2), true, 11)
							);
					m.map = t.map;
					m.normalMap = t.normal;
					const ns = d.bevel ? 0.6 : 0.35;
					m.normalScale.set(ns, ns);
					// Floors use metre UVs: one texture covers 10 planks across and 2 lengths.
					for (const x of [t.map, t.normal]) x?.repeat.set(1 / (pw * 10), 1 / (pl * 2));
					m.roughness = d.roughness ?? 0.42;
				} else {
					const t = this.pair(`panel:${color}:${c2}`, () =>
						woodCanvas(256, 512, 256, 512, rgb(color), rgb(c2), false, 5)
					);
					m.map = t.map;
					m.roughness = 0.55;
				}
				m.color.set('#ffffff');
				break;
			}
			case 'tile': {
				const [tw, th] = d.tile ?? [0.2, 0.2];
				const grout = d.color2 ?? shade(color, 1.06);
				const lay: Lay =
					d.pattern === 'hex' || d.pattern === 'chevron' || d.pattern === 'leaf'
						? d.pattern
						: 'grid';
				if (lay !== 'grid' || d.colors?.length) {
					const cols = d.colors?.length ? d.colors : [color];
					const vein = d.vein || undefined;
					const t = this.pair(`mosaic:${cols.join()}:${grout}:${tw}:${th}:${lay}:${vein}`, () =>
						mosaicCanvas(cols, grout, tw, th, lay, vein)
					);
					m.map = t.map;
					m.normalMap = t.normal;
					const [mw, mh] = mosaicSize(tw, th, lay);
					for (const x of [t.map, t.normal]) x?.repeat.set(1 / mw, 1 / mh);
					m.color.set('#ffffff');
					m.roughness = 0.45;
					break;
				}
				const t = this.pair(`tile:${color}:${grout}:${(tw / th).toFixed(3)}`, () =>
					tileCanvas(color, grout, tw / th)
				);
				m.map = t.map;
				m.normalMap = t.normal;
				m.normalScale.set(0.8, 0.8);
				for (const x of [t.map, t.normal])
					x?.repeat.set(1 / (tw * TILE_GRID), 1 / (th * TILE_GRID));
				m.color.set('#ffffff');
				m.roughness = 0.45;
				break;
			}
			case 'stone': {
				const vein = d.color2 ?? shade(color, 0.62);
				const t = this.texture(`stone:${color}:${vein}`, () => stoneCanvas(color, vein))!;
				t.repeat.set(1 / 1.6, 1 / 1.6);
				m.map = t;
				m.color.set('#ffffff');
				m.roughness = 0.3;
				m.clearcoat = 0.3;
				break;
			}
			case 'fabric':
				m.roughness = 1;
				m.sheen = 0.6;
				m.sheenRoughness = 0.8;
				m.sheenColor.set(shade(color, 1.15));
				if (d.pattern === 'knit') {
					m.map = this.texture(`knit:${color}`, () => knitCanvas(color));
					m.color.set('#ffffff');
				}
				break;
			case 'metal':
				m.metalness = 0.85;
				m.roughness = 0.32;
				break;
			case 'glass':
				m.transparent = true;
				m.opacity = d.opacity ?? 0.22;
				m.roughness = 0.05;
				m.metalness = 0.1;
				m.depthWrite = false;
				m.side = THREE.DoubleSide;
				break;
			case 'emissive':
				m.emissive.set(d.emissive ?? color);
				m.emissiveIntensity = d.intensity ?? 1;
				m.roughness = 0.4;
				break;
			case 'image':
				if (d.src) {
					const key = `img:${d.size ?? ''}:${d.src}`;
					let t = this.tex.get(key);
					if (!t) {
						t = this.loader.load(d.src, () => this.onTexture?.());
						t.colorSpace = THREE.SRGBColorSpace;
						t.anisotropy = this.anisotropy;
						if (d.size) {
							t.wrapS = t.wrapT = THREE.RepeatWrapping;
							t.repeat.set(1 / d.size[0], 1 / d.size[1]);
						}
						this.tex.set(key, t);
					}
					m.map = t;
					m.color.set('#ffffff');
				}
				m.roughness = 0.8;
				break;
			case 'art':
				m.map = this.texture(`art:${color}`, () => artCanvas(color));
				m.color.set('#ffffff');
				m.roughness = 0.8;
				break;
			default:
				m.roughness = 0.6;
		}
		if (d.roughness !== undefined) m.roughness = d.roughness;
		if (d.metalness !== undefined) m.metalness = d.metalness;
		if (d.clearcoat !== undefined) m.clearcoat = d.clearcoat;
		if (d.clearcoatRoughness !== undefined) m.clearcoatRoughness = d.clearcoatRoughness;
		if (d.opacity !== undefined && type !== 'glass') {
			m.opacity = d.opacity;
			m.transparent = d.opacity < 1;
		}
		m.visible = !d.hidden;
		if (src && d0.tile) {
			const [tw, th] = d0.tile;
			const g = this.pair(`tile:#808080:#808080:${(tw / th).toFixed(3)}`, () =>
				tileCanvas('#808080', '#808080', tw / th)
			);
			m.normalMap = g.normal;
			m.normalScale.set(0.6, 0.6);
			g.normal?.repeat.set(1 / (tw * TILE_GRID), 1 / (th * TILE_GRID));
		}
		m.needsUpdate = true;
	}

	dispose() {
		for (const x of this.owned()) x.dispose();
		this.mats.clear();
		this.inline.clear();
		this.derived = [];
		this.clones.clear();
		this.tex.clear();
	}
}
