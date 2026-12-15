import * as THREE from 'three';
import type { MaterialDef, MaterialRef } from '../schema/types';
import { canvas, rgb, shade } from './util';

/** Materials every design can use by id without defining them. */
export const BUILTIN: Record<string, MaterialDef> = {
	white: { type: 'paint', color: '#fbfbfa', roughness: 0.6 },
	black: { type: 'solid', color: '#161616', roughness: 0.4, metalness: 0.3 },
	steel: { type: 'metal', color: '#c7c9cb', roughness: 0.3 },
	'steel-dark': { type: 'metal', color: '#5d5d5b', roughness: 0.5, metalness: 0.4 },
	brass: { type: 'metal', color: '#b8955a' },
	chrome: { type: 'metal', color: '#e4e6e8', roughness: 0.15 },
	glass: { type: 'glass', color: '#cfe7f3', opacity: 0.22 },
	'black-glass': { type: 'solid', color: '#0d0e10', roughness: 0.08, metalness: 0.3 },
	oven: { type: 'metal', color: '#3d3f42', roughness: 0.35, metalness: 0.6 },
	sill: { type: 'solid', color: '#e2e0da', roughness: 0.4 },
	stone: { type: 'solid', color: '#bdbbb5', roughness: 0.9 },
	tile: { type: 'solid', color: '#9b6a45', roughness: 0.35 },
	leaf: { type: 'solid', color: '#56643f', roughness: 0.8 },
	bark: { type: 'solid', color: '#6b5a45' },
	led: { type: 'emissive', color: '#ffffff', emissive: '#ffe2b0', intensity: 1.6 },
	opal: { type: 'emissive', color: '#fff8ec', emissive: '#ffe6bd', intensity: 0.9, roughness: 0.3 },
	walls: { type: 'paint', color: '#f3f2ee' },
	ceiling: { type: 'paint', color: '#fbfbf9' },
	floor: { type: 'wood', color: '#d6b288', color2: '#a8805c', plank: [0.2, 1.4] },
	frames: { type: 'solid', color: '#f4f4f2', roughness: 0.45 }
};

type Std = THREE.MeshStandardMaterial;

/** Wood grain: value noise stretched along the plank, cathedral figure, gentle plank-to-plank variation. */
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
	let s = seed;
	const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
	const N = 128;
	const gr = new Float32Array(N * N).map(() => r());
	const sm = (t: number) => t * t * (3 - 2 * t);
	const vn = (X: number, Y: number) => {
		const xi = Math.floor(X),
			yi = Math.floor(Y),
			fx = sm(X - xi),
			fy = sm(Y - yi);
		const a = (xi & 127) + (yi & 127) * N,
			b = ((xi + 1) & 127) + (yi & 127) * N;
		const c2 = (xi & 127) + ((yi + 1) & 127) * N,
			e = ((xi + 1) & 127) + ((yi + 1) & 127) * N;
		return (
			gr[a] +
			(gr[b] - gr[a]) * fx +
			(gr[c2] - gr[a]) * fy +
			(gr[a] - gr[b] - gr[c2] + gr[e]) * fx * fy
		);
	};
	for (let i = 0; i < W / pw; i++) {
		const off = Math.floor(r() * pl);
		for (let j = 0; j < HH / pl; j++) {
			const k = 0.97 + r() * 0.06,
				ox = r() * 900,
				oy = r() * 900,
				cath = r() < 0.6;
			const cx = pw * (0.3 + r() * 0.4),
				cy = pl * (0.2 + r() * 0.6),
				cs = 0.7 + r() * 0.5,
				y0 = off + j * pl;
			for (let v = 0; v < pl; v++) {
				const py = (y0 + v) % HH;
				for (let u = 0; u < pw; u++) {
					const n1 =
						vn(ox + u * 0.09, oy + v * 0.006) * 0.6 +
						vn(ox + u * 0.25, oy + v * 0.015) * 0.3 +
						vn(ox + u * 0.7, oy + v * 0.04) * 0.1;
					const n2 = vn(ox + u * 1.3 + 50, oy + v * 0.08);
					let t = 0.5 + (n1 - 0.5) * 1.1 + (n2 - 0.5) * 0.18;
					if (cath) {
						const dd = Math.hypot(u - cx, (v - cy) * 0.07 * cs);
						if (dd < 34) t += 0.13 * Math.sin(dd * 0.85 + n1 * 7) * (1 - dd / 34);
					}
					if (n2 > 0.72) t -= (0.12 * (n2 - 0.72)) / 0.28;
					t = Math.min(1, Math.max(0, t));
					let sh = k;
					if (joints) {
						if (u < 1 || v < 1) sh *= 0.72;
						else if (u < 3 || v < 3) sh *= 0.94;
					}
					const o = (py * W + i * pw + u) * 4;
					for (let q = 0; q < 3; q++) d[o + q] = (dk[q] + (lt[q] - dk[q]) * t) * sh;
					d[o + 3] = 255;
				}
			}
		}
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
	private mats = new Map<string, Std>();
	private inline = new Map<string, Std>();
	private derived: { mat: Std; from: string; k: number }[] = [];
	private clones = new Map<string, Std[]>();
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
	get(ref: MaterialRef | undefined, fallback: MaterialRef = 'white'): Std {
		const r = ref ?? fallback;
		if (typeof r === 'string') {
			if (r.startsWith('#')) return this.inlineMat({ type: 'solid', color: r, roughness: 0.75 });
			const known = this.mats.get(r);
			if (known) return known;
			const d = this.def(r);
			if (!d) return this.get(fallback === r ? 'white' : fallback);
			const m = new THREE.MeshStandardMaterial();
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
			m = new THREE.MeshStandardMaterial();
			this.apply(m, d);
			this.inline.set(key, m);
		}
		return m;
	}

	/** A solid material whose colour is `ref`'s colour times `k`, updated when `ref` changes. */
	derive(ref: MaterialRef | undefined, k: number): Std {
		const m = new THREE.MeshStandardMaterial({ roughness: 0.8 });
		const id = typeof ref === 'string' && !ref.startsWith('#') ? ref : '';
		const base =
			typeof ref === 'string' ? (ref.startsWith('#') ? ref : this.def(ref)?.color) : ref?.color;
		m.color.set(shade(base ?? '#cccccc', k));
		if (id) this.derived.push({ mat: m, from: id, k });
		return m;
	}

	/** A transparent copy for walls that fade away when they block the camera. */
	fading(ref: MaterialRef | undefined, fallback: MaterialRef): Std {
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

	private texture(key: string, make: () => HTMLCanvasElement, rx = 1, ry = 1) {
		let t = this.tex.get(key);
		if (!t) {
			t = new THREE.CanvasTexture(make());
			t.wrapS = t.wrapT = THREE.RepeatWrapping;
			t.colorSpace = THREE.SRGBColorSpace;
			t.anisotropy = this.anisotropy;
			t.repeat.set(rx, ry);
			this.tex.set(key, t);
		}
		return t;
	}

	apply(m: Std, d: MaterialDef) {
		const type = d.type ?? 'solid';
		const color = d.color ?? '#cccccc';
		m.map = null;
		m.emissive.set('#000000');
		m.emissiveIntensity = 1;
		m.transparent = false;
		m.opacity = 1;
		m.depthWrite = true;
		m.side = THREE.FrontSide;
		m.metalness = 0;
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
					m.map = this.texture(
						`plank:${color}:${c2}`,
						() => woodCanvas(800, 1120, 80, 560, rgb(color), rgb(c2), true, 11),
						1 / (pw * 10),
						1 / (pl * 2)
					);
					m.map.repeat.set(1 / (pw * 10), 1 / (pl * 2));
				} else
					m.map = this.texture(`panel:${color}:${c2}`, () =>
						woodCanvas(256, 512, 256, 512, rgb(color), rgb(c2), false, 5)
					);
				m.color.set('#ffffff');
				m.roughness = 0.55;
				break;
			}
			case 'fabric':
				m.roughness = 1;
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
