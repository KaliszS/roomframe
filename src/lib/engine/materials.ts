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
	seed: number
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
						if (e < 1) ((sh *= 0.9), (hh = 0.3));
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
	return { color: c, normal: joints ? normalCanvas(height, W, HH, 1.2) : null };
}

/** One ceramic tile with grout on its edges; the texture repeats once per tile. */
function tileCanvas(color: string, grout: string, aspect: number) {
	const W = 256,
		H = Math.max(32, Math.round(256 / aspect));
	const [c, x] = canvas(W, H);
	const img = x.createImageData(W, H);
	const d = img.data,
		height = new Float32Array(W * H);
	const base = rgb(color),
		g = rgb(grout);
	const { vn } = valueNoise(3);
	const gw = 3;
	for (let y = 0; y < H; y++)
		for (let i = 0; i < W; i++) {
			const e = Math.min(i, W - 1 - i, y, H - 1 - y);
			const idx = y * W + i,
				o = idx * 4;
			const n = (vn(i * 0.05, y * 0.05) - 0.5) * 0.03;
			let col = base.map((v) => v * (1 + n));
			let h = 1;
			if (e < gw) ((col = g), (h = 0));
			else if (e < gw + 3) h = 0.6 + (e - gw) * 0.13;
			height[idx] = h;
			for (let q = 0; q < 3; q++) d[o + q] = col[q];
			d[o + 3] = 255;
		}
	x.putImageData(img, 0, 0);
	return { color: c, normal: normalCanvas(height, W, H, 3) };
}

/** Marble: warped noise with thin, branching veins. */
function stoneCanvas(color: string, vein: string) {
	const S = 768;
	const [c, x] = canvas(S, S);
	const img = x.createImageData(S, S);
	const d = img.data,
		base = rgb(color),
		v2 = rgb(vein);
	const { vn } = valueNoise(21);
	const fbm = (u: number, v: number) =>
		vn(u, v) * 0.5 +
		vn(u * 2.1, v * 2.1) * 0.25 +
		vn(u * 4.3, v * 4.3) * 0.15 +
		vn(u * 8.7, v * 8.7) * 0.1;
	for (let y = 0; y < S; y++)
		for (let i = 0; i < S; i++) {
			const u = i / 96,
				v = y / 96,
				f = fbm(u, v);
			const a = Math.abs(Math.sin((u * 0.55 + v * 0.35 + f * 3.2) * 2.4));
			const b = Math.abs(Math.sin((u * 0.2 - v * 0.6 + fbm(u + 7, v + 3) * 4) * 3.1));
			const main = Math.pow(1 - Math.min(1, a / 0.09), 2) * 0.9;
			const thin = Math.pow(1 - Math.min(1, b / 0.04), 2) * 0.55;
			const cloud = (fbm(u * 0.4 + 11, v * 0.4) - 0.5) * 0.06;
			const t = Math.min(1, main + thin);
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

	/** A solid material whose colour is `ref`'s colour times `k`, updated when `ref` changes. */
	derive(ref: MaterialRef | undefined, k: number): Mat {
		const m = new THREE.MeshPhysicalMaterial({ roughness: 0.8 });
		const id = typeof ref === 'string' && !ref.startsWith('#') ? ref : '';
		const base =
			typeof ref === 'string' ? (ref.startsWith('#') ? ref : this.def(ref)?.color) : ref?.color;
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
			if (d.from === id) d.mat.color.set(shade(next.color ?? '#cccccc', d.k));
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

	apply(m: Mat, d: MaterialDef) {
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
					const t = this.pair(`plank:${color}:${c2}`, () =>
						woodCanvas(800, 1120, 80, 560, rgb(color), rgb(c2), true, 11)
					);
					m.map = t.map;
					m.normalMap = t.normal;
					m.normalScale.set(0.35, 0.35);
					// Floors use metre UVs: one texture covers 10 planks across and 2 lengths.
					for (const x of [t.map, t.normal]) x?.repeat.set(1 / (pw * 10), 1 / (pl * 2));
					m.roughness = 0.42;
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
				const t = this.pair(`tile:${color}:${grout}:${(tw / th).toFixed(3)}`, () =>
					tileCanvas(color, grout, tw / th)
				);
				m.map = t.map;
				m.normalMap = t.normal;
				m.normalScale.set(0.8, 0.8);
				for (const x of [t.map, t.normal]) x?.repeat.set(1 / tw, 1 / th);
				m.color.set('#ffffff');
				m.roughness = 0.45;
				break;
			}
			case 'stone': {
				const vein = d.color2 ?? shade(color, 0.62);
				const t = this.texture(`stone:${color}:${vein}`, () => stoneCanvas(color, vein))!;
				t.repeat.set(1 / 0.9, 1 / 0.9);
				m.map = t;
				m.color.set('#ffffff');
				m.roughness = 0.22;
				m.clearcoat = 0.5;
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
					const t = this.tex.get('img:' + d.src) ?? this.loader.load(d.src);
					t.colorSpace = THREE.SRGBColorSpace;
					this.tex.set('img:' + d.src, t);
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
		if (d.opacity !== undefined && type !== 'glass') {
			m.opacity = d.opacity;
			m.transparent = d.opacity < 1;
		}
		m.visible = !d.hidden;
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
