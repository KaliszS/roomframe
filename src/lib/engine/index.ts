import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { Design, DesignObject, MaterialDef, Text } from '../schema/types';
import { tr } from '../schema/validate';
import { CATALOG, type CatalogContext } from './catalog';
import { type EditState, FurnitureEditor } from './edit';
import { buildKitchen } from './kitchen';
import { MaterialLibrary } from './materials';
import { box, disposeTree, offsetUV, pbox, rng, scaleUV, V, w3 } from './util';

export interface ViewInfo {
	id: string;
	name: Text;
	interior: boolean;
}

export interface RoomStats {
	area: number;
	height: number;
	volume: number;
	perimeter: number;
	wallArea: number;
}

interface CameraView {
	name: Text;
	interior: boolean;
	pos: THREE.Vector3;
	target: THREE.Vector3;
	fov: number;
	userData?: { target: THREE.Vector3; offset: THREE.Vector3 };
}

interface Wall {
	mats: THREE.MeshStandardMaterial[];
	mid: THREE.Vector3;
	normal: THREE.Vector3;
	fade: number;
}

export interface EngineOptions {
	onWarning?: (msg: string) => void;
	onViewChange?: (id: string) => void;
	/** Selection and state of the furniture editor. */
	onEdit?: (state: EditState) => void;
}

const reducedMotion = () =>
	typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Renders a {@link Design} into a container element and handles camera, cut-away walls and labels.
 * Create it in the browser only (it touches the DOM and WebGL).
 */
export class Engine {
	readonly renderer: THREE.WebGLRenderer;
	readonly scene = new THREE.Scene();
	readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 200);
	private labelsRenderer = new CSS2DRenderer();
	private controls: OrbitControls;
	private sun = new THREE.DirectionalLight('#fff3e2', 2.3);
	private lineMat = new THREE.LineBasicMaterial({ color: '#4a4a46' });
	private ro: ResizeObserver;

	private design!: Design;
	private lib!: MaterialLibrary;
	private world = new THREE.Group();
	private objectsGroup = new THREE.Group();
	private dims = new THREE.Group();
	private floor?: THREE.Mesh;
	private ceiling?: THREE.Mesh;
	private walls: Wall[] = [];
	private corners: { mat: THREE.MeshStandardMaterial; a: number; b: number }[] = [];
	private labels: { obj: CSS2DObject; text: Text }[] = [];
	private interiorLights: THREE.Light[] = [];
	private objectNodes: THREE.Group[] = [];
	private viewsMap: Record<string, CameraView> = {};
	private mode = 'orbit';
	private tween: null | {
		start: number;
		dur: number;
		p0: THREE.Vector3;
		q0: THREE.Vector3;
		f0: number;
		view: CameraView;
	} = null;
	private inside = false;
	private showDims = true;
	private cutaway = true;
	private lang = 'en';
	private tmp = new THREE.Vector3();
	private ray = new THREE.Raycaster();
	private composer: EffectComposer;
	private ao: GTAOPass;
	private highQuality: boolean;
	/** Render on demand: set when something on screen may have changed. */
	private dirty = true;
	private interacting = false;
	private lastMove = 0;
	private lastPos = new THREE.Vector3();
	private lastQuat = new THREE.Quaternion();
	private hqPending = false;
	private warm: THREE.Material[] = [];
	private studioEnv!: THREE.Texture;
	private roomEnv?: THREE.WebGLRenderTarget;
	private envTimer = 0;
	private hemi = new THREE.HemisphereLight('#ffffff', '#cdbfab', 0.55);
	private ground!: THREE.Mesh;
	private caster?: THREE.Mesh;
	private small: boolean;
	private kitchenNode?: THREE.Group;
	/** Moves, turns, adds and removes furniture. */
	readonly editor: FurnitureEditor;

	constructor(
		private el: HTMLElement,
		private opts: EngineOptions = {}
	) {
		const small = matchMedia('(max-width: 820px)').matches;
		this.small = small;
		this.renderer = new THREE.WebGLRenderer({ antialias: true });
		this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFShadowMap;
		this.renderer.toneMapping = THREE.NeutralToneMapping;
		this.renderer.toneMappingExposure = 1.0;
		RectAreaLightUniformsLib.init();
		const pmrem = new THREE.PMREMGenerator(this.renderer);
		this.studioEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
		this.scene.environment = this.studioEnv;
		this.scene.environmentIntensity = 0.55;
		pmrem.dispose();
		el.appendChild(this.renderer.domElement);
		this.labelsRenderer.domElement.className = 'rf-labels';
		el.appendChild(this.labelsRenderer.domElement);

		this.controls = new OrbitControls(this.camera, this.renderer.domElement);
		this.controls.enableDamping = true;
		this.controls.addEventListener('start', () => (this.interacting = true));
		this.controls.addEventListener('end', () => {
			this.interacting = false;
			this.lastMove = performance.now();
		});
		this.controls.addEventListener('change', () => (this.dirty = true));
		// The scene is static, so shadows are recomputed only when it changes.
		this.renderer.shadowMap.autoUpdate = false;
		this.controls.dampingFactor = 0.08;

		this.scene.add(this.hemi);
		const sz = small ? 1024 : 2048;
		this.sun.castShadow = true;
		this.sun.shadow.mapSize.set(sz, sz);
		this.sun.shadow.bias = -0.0005;
		this.sun.shadow.normalBias = 0.02;
		this.sun.shadow.radius = 3;
		this.scene.add(this.sun, this.sun.target);
		const ground = new THREE.Mesh(
			new THREE.PlaneGeometry(200, 200),
			new THREE.ShadowMaterial({ opacity: 0.13 })
		);
		ground.rotation.x = -Math.PI / 2;
		ground.position.y = -0.004;
		ground.receiveShadow = true;
		this.ground = ground;
		this.scene.add(ground, this.world);

		const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
		this.composer = new EffectComposer(this.renderer, target);
		this.composer.addPass(new RenderPass(this.scene, this.camera));
		this.ao = new GTAOPass(this.scene, this.camera, 1, 1);
		this.ao.updateGtaoMaterial({
			radius: 0.3,
			distanceExponent: 1.5,
			thickness: 1.2,
			scale: 1.1,
			samples: 16
		});
		this.ao.blendIntensity = 0.75;
		// Stronger edge-aware smoothing, so the shading reads as soft shadow rather than grain.
		this.ao.updatePdMaterial({
			radius: 10,
			rings: 3,
			samples: 24,
			lumaPhi: 8,
			depthPhi: 2,
			normalPhi: 3
		});
		this.composer.addPass(this.ao);
		this.composer.addPass(new OutputPass());
		// Affordable everywhere: the full-quality frame is drawn only once the camera stops.
		this.highQuality = true;

		this.editor = new FurnitureEditor({
			el,
			canvas: this.renderer.domElement,
			camera: this.camera,
			design: () => this.design,
			node: (i) => this.objectNodes[i],
			place: (i) => this.placeObject(this.objectNodes[i], this.design.objects![i]),
			rebuild: (i) => this.updateObject(i, {}),
			rebuildAll: () => {
				this.objectNodes.forEach((_, i) => this.removeNode(i));
				this.objectNodes = [];
				this.design.objects?.forEach((o, i) => this.buildObject(o, i));
			},
			push: (o) => this.addObject(o),
			drop: (i) => this.removeObject(i),
			// Shadows follow a dragged object live, except on small devices, where they catch up after.
			changed: (dragging) => {
				this.invalidate(!dragging || !this.small);
				if (!dragging) this.recapture();
			},
			setDragging: (on) => {
				this.interacting = on;
				this.lastMove = performance.now();
			},
			notify: (s) => this.opts.onEdit?.(s)
		});
		this.scene.add(this.editor.overlay);
		this.renderer.domElement.addEventListener('dblclick', this.onDoubleClick);
		this.ro = new ResizeObserver(() => this.resize());

		this.ro.observe(el);
		this.resize();
		this.renderer.setAnimationLoop(() => this.frame());
	}

	// ---------- public API ----------

	/** Builds the scene from a validated design. Keeps the current camera mode when possible. */
	load(design: Design) {
		this.design = structuredClone(design);
		this.clear();
		this.lib = new MaterialLibrary(
			this.design.materials ?? {},
			this.renderer.capabilities.getMaxAnisotropy()
		);
		this.lib.onTexture = () => {
			this.invalidate();
			this.recapture();
		};
		const room = this.design.room;
		const H = room.height,
			T = room.wallThickness ?? 0.14,
			P = room.outline;
		this.buildShell(H, T, P);
		this.kitchenNode = undefined;
		this.rebuildKitchen();
		this.world.add(this.objectsGroup);
		this.design.objects?.forEach((o, i) => this.buildObject(o, i));
		this.buildDims(H, T, P);
		this.setupViews(P);
		const b = this.bounds();
		this.sun.position.set(b.cx - 5.6, 6.5, -b.cy + 10.5);
		this.sun.target.position.set(b.cx, 0, -b.cy);
		const s = Math.max(b.sx, b.sy) * 0.75 + 2;
		Object.assign(this.sun.shadow.camera, {
			left: -s,
			right: s,
			top: s,
			bottom: -s,
			near: 0.5,
			far: 40
		});
		this.sun.shadow.camera.updateProjectionMatrix();
		const mode = this.viewsMap[this.mode] ? this.mode : 'orbit';
		this.setView(mode, true);
		this.editor.reset();
		this.invalidate(true);
		this.captureRoom();
	}

	/** Requests a new frame; `shadows` also recomputes the shadow map. */
	invalidate(shadows = false) {
		this.dirty = true;
		if (shadows) this.renderer.shadowMap.needsUpdate = true;
	}

	/**
	 * Generates textures and compiles shaders for material variants ahead of time,
	 * a few per idle slot, so switching options later does not stall a frame.
	 */
	prewarm(defs: MaterialDef[]) {
		for (const m of this.warm) m.dispose();
		this.warm = [];
		const lib = this.lib,
			queue = [...defs];
		const idle = (fn: () => void) =>
			'requestIdleCallback' in window
				? (window as Window).requestIdleCallback(fn, { timeout: 500 })
				: setTimeout(fn, 30);
		const step = () => {
			if (lib !== this.lib) return;
			const d = queue.shift();
			if (!d) {
				const tmp = new THREE.Scene();
				for (const m of this.warm) tmp.add(new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), m));
				this.renderer.compileAsync(tmp, this.camera, this.scene).catch(() => {});
				return;
			}
			const m = new THREE.MeshPhysicalMaterial();
			lib.apply(m, d);
			this.warm.push(m);
			idle(step);
		};
		idle(step);
	}

	/** The current design, including material changes made through {@link setMaterial}. */
	getDesign(): Design {
		const d = structuredClone(this.design);
		d.materials = structuredClone(this.lib.defs);
		return d;
	}

	views(): ViewInfo[] {
		return Object.entries(this.viewsMap)
			.filter(([id]) => id !== 'free')
			.map(([id, v]) => ({ id, name: v.name, interior: v.interior }));
	}

	get view() {
		return this.mode;
	}

	setView(id: string, instant = false) {
		const v = this.viewsMap[id];
		if (!v) return;
		if (!v.interior && id !== 'free') this.fitToAspect(id);
		this.mode = id;
		this.tween = {
			start: performance.now(),
			dur: instant || reducedMotion() ? 1 : 1000,
			p0: this.camera.position.clone(),
			q0: this.controls.target.clone(),
			f0: this.camera.fov,
			view: v
		};
		if (instant) {
			this.tween.p0.copy(v.pos);
			this.tween.q0.copy(v.target);
		}
		this.controls.enabled = false;
		if (!v.interior) this.setInterior(false);
		else this.applyLabels(false);
		this.opts.onViewChange?.(id);
	}

	setMaterial(id: string, patch: MaterialDef) {
		this.lib.set(id, patch);
		this.invalidate(true);
		this.recapture();
	}

	material(id: string): MaterialDef | undefined {
		return this.lib?.def(id);
	}

	addObject(o: DesignObject) {
		const objects = (this.design.objects ??= []);
		objects.push(structuredClone(o));
		this.buildObject(objects[objects.length - 1], objects.length - 1);
		this.invalidate(true);
		return objects.length - 1;
	}

	/** Refreshes reflections once changes settle. */
	private recapture() {
		clearTimeout(this.envTimer);
		this.envTimer = window.setTimeout(() => this.captureRoom(), 400);
	}

	/** Merges `props` into every object with this id. */
	setObject(id: string, props: Partial<DesignObject>) {
		(this.design.objects ?? []).forEach((o, i) => {
			if (o.id === id) this.updateObject(i, props);
		});
		this.recapture();
	}

	private rebuildKitchen() {
		if (this.kitchenNode) {
			disposeTree(this.kitchenNode, this.lib.owned());
			this.kitchenNode.removeFromParent();
		}
		if (this.design.kitchen)
			this.kitchenNode = buildKitchen(this.design.kitchen, this.lib, this.world);
	}

	/** Finds a kitchen module by its id. */
	module(id: string) {
		return this.design.kitchen?.runs
			.flatMap((r) => [...(r.base ?? []), ...(r.upper?.modules ?? [])])
			.find((x) => x.id === id);
	}

	/** Merges changes into kitchen modules, by id, and rebuilds the kitchen once. */
	setModules(changes: Record<string, object>) {
		for (const [id, patch] of Object.entries(changes)) {
			const mod = this.module(id);
			if (mod) Object.assign(mod, patch);
		}
		this.rebuildKitchen();
		this.editor.refreshFixed();
		this.invalidate(true);
		this.recapture();
	}

	/** Turns furniture editing on or off. */
	setEditing(on: boolean) {
		this.editor.setActive(on);
		this.applyLabels(this.showDims && !this.inside);
		this.dirty = true;
	}

	object(id: string): DesignObject | undefined {
		return this.design.objects?.find((o) => o.id === id);
	}

	updateObject(i: number, patch: Partial<DesignObject>) {
		const o = this.design.objects?.[i];
		if (!o) return;
		const keepModel = o.type === 'model' && patch.src === undefined && this.objectNodes[i];
		Object.assign(o, patch);
		this.invalidate(true);
		if (keepModel) {
			this.placeObject(this.objectNodes[i], o);
			return;
		}
		this.removeNode(i);
		this.buildObject(o, i);
	}

	removeObject(i: number) {
		if (!this.design.objects?.[i]) return;
		this.removeNode(i);
		this.design.objects.splice(i, 1);
		this.objectNodes.splice(i, 1);
		this.invalidate(true);
	}

	setDimensions(on: boolean) {
		this.showDims = on;
		this.applyLabels(on && !this.inside);
	}

	/** Ambient occlusion and multisampling; heavier on the GPU. */
	setQuality(high: boolean) {
		this.highQuality = high;
		this.dirty = true;
	}

	get quality() {
		return this.highQuality;
	}

	setCutaway(on: boolean) {
		this.cutaway = on;
		this.dirty = true;
	}

	setLanguage(lang: string) {
		this.lang = lang;
		this.dirty = true;
		for (const l of this.labels) l.obj.element.textContent = tr(l.text, lang);
	}

	setBackground(color: string) {
		const c = new THREE.Color(color);
		this.scene.background = c;
		const hsl = { h: 0, s: 0, l: 0 };
		c.getHSL(hsl);
		this.lineMat.color.set(hsl.l < 0.2 ? '#c9c9c4' : '#4a4a46');
		this.dirty = true;
	}

	stats(): RoomStats {
		const r = this.design.room,
			P = r.outline,
			n = P.length,
			H = r.height;
		let a = 0,
			per = 0;
		P.forEach((p, i) => {
			const q = P[(i + 1) % n];
			a += p[0] * q[1] - q[0] * p[1];
			per += Math.hypot(q[0] - p[0], q[1] - p[1]);
		});
		const area = Math.abs(a) / 2;
		let open = 0;
		for (const o of r.openings ?? [])
			open += (o.to - o.from) * ((o.top ?? 2.1) - (o.type === 'window' ? (o.sill ?? 0.85) : 0));
		let part = 0;
		for (const p of r.partitions ?? [])
			part += (Math.abs(p.x1 - p.x0) + Math.abs(p.y1 - p.y0)) * (p.height ?? H);
		return { area, height: H, volume: area * H, perimeter: per, wallArea: per * H - open + part };
	}

	dispose() {
		this.editor.dispose();
		this.renderer.setAnimationLoop(null);
		this.ro.disconnect();
		this.renderer.domElement.removeEventListener('dblclick', this.onDoubleClick);
		this.clear();
		this.controls.dispose();
		this.ao.dispose();
		this.composer.dispose();
		this.renderer.dispose();
		this.renderer.domElement.remove();
		this.labelsRenderer.domElement.remove();
	}

	// ---------- scene building ----------

	private clear() {
		for (const l of this.labels) l.obj.element.remove();
		const keep = this.lib ? this.lib.owned() : new Set<THREE.Material | THREE.Texture>();
		disposeTree(this.world, keep);
		this.lib?.dispose();
		this.world.clear();
		this.objectsGroup = new THREE.Group();
		this.dims = new THREE.Group();
		this.walls = [];
		this.corners = [];
		this.labels = [];
		this.interiorLights = [];
		this.objectNodes = [];
	}

	private ctx(): CatalogContext {
		return {
			lib: this.lib,
			H: this.design.room.height,
			rnd: rng(7),
			interiorLights: this.interiorLights,
			warn: (m) => this.opts.onWarning?.(m),
			loaded: () => this.invalidate(true)
		};
	}

	private placeObject(g: THREE.Group, o: DesignObject) {
		g.position.copy(w3(o.x, o.y, o.z ?? 0));
		g.rotation.y = (-(o.rot ?? 0) * Math.PI) / 180;
	}

	private buildObject(o: DesignObject, i: number) {
		const g = new THREE.Group();
		const fn = CATALOG[o.type];
		if (o.hidden) {
			// Nothing to build; an empty group keeps the indices aligned.
		} else if (!fn) this.opts.onWarning?.(`Unknown object type "${o.type}"`);
		else {
			const c = this.ctx();
			c.rnd = rng(7 + i * 31);
			try {
				fn(o, g, c);
			} catch (e) {
				this.opts.onWarning?.(`Could not build "${o.type}": ${(e as Error).message}`);
			}
		}
		if (o.align === 'back') for (const x of g.children) x.position.z -= (o.d ?? 0) / 2;
		// Small ceiling fixtures would throw unrealistic hard shadows across the cabinets.
		if (o.type === 'trackLight')
			g.traverse((m) => {
				m.castShadow = false;
				const mat = (m as THREE.Mesh).material as
					(THREE.Material & { castShadow?: boolean }) | undefined;
				if (mat && !Array.isArray(mat)) mat.castShadow = false;
			});
		this.placeObject(g, o);
		this.objectsGroup.add(g);
		this.objectNodes[i] = g;
		if (this.inside) for (const l of this.interiorLights) l.intensity = l.userData.on;
	}

	private removeNode(i: number) {
		const g = this.objectNodes[i];
		if (!g) return;
		g.traverse((x) => {
			const l = x as THREE.Light;
			if (l.isLight) this.interiorLights = this.interiorLights.filter((y) => y !== l);
		});
		disposeTree(g, this.lib.owned());
		g.removeFromParent();
	}

	private wallGeo(
		L: number,
		H: number,
		T: number,
		ops: { u0: number; u1: number; v0: number; v1: number }[]
	) {
		const s = new THREE.Shape();
		s.moveTo(0, 0);
		for (const d of ops.filter((o) => o.v0 === 0).sort((a, b) => a.u0 - b.u0)) {
			s.lineTo(d.u0, 0);
			s.lineTo(d.u0, d.v1);
			s.lineTo(d.u1, d.v1);
			s.lineTo(d.u1, 0);
		}
		s.lineTo(L, 0);
		s.lineTo(L, H);
		s.lineTo(0, H);
		for (const w of ops.filter((o) => o.v0 > 0)) {
			const h = new THREE.Path();
			h.moveTo(w.u0, w.v0);
			h.lineTo(w.u1, w.v0);
			h.lineTo(w.u1, w.v1);
			h.lineTo(w.u0, w.v1);
			s.holes.push(h);
		}
		return new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false });
	}

	private normal(P: [number, number][], i: number): [number, number] {
		const p = P[i],
			q = P[(i + 1) % P.length],
			L = Math.hypot(q[0] - p[0], q[1] - p[1]);
		return [(q[1] - p[1]) / L, -(q[0] - p[0]) / L];
	}

	private buildShell(H: number, T: number, P: [number, number][]) {
		const lib = this.lib,
			room = this.design.room,
			rm = room.materials ?? {},
			n = P.length;
		const shape = new THREE.Shape(P.map((p) => new THREE.Vector2(p[0], p[1])));
		const fg = new THREE.ShapeGeometry(shape);
		fg.rotateX(-Math.PI / 2);
		this.floor = new THREE.Mesh(fg, lib.get(rm.floor, 'floor'));
		this.floor.receiveShadow = true;
		this.world.add(this.floor);
		const cm = lib.get(rm.ceiling, 'ceiling').clone();
		cm.side = THREE.BackSide;
		cm.emissive.set('#e9e7e1');
		cm.emissiveIntensity = 0.45;
		this.ceiling = new THREE.Mesh(fg.clone(), cm);
		this.ceiling.position.y = H;
		this.ceiling.castShadow = true;
		this.ceiling.visible = false;
		this.world.add(this.ceiling);
		// Invisible ceiling that still blocks sunlight, so light enters only through windows.
		const caster = (this.caster = new THREE.Mesh(
			fg.clone(),
			new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
		));
		caster.position.y = H + 0.002;
		caster.castShadow = true;
		this.world.add(caster);
		const tileM = lib.get('hall-tile'),
			stoneM = lib.get('concrete'),
			railM = lib.get('steel-dark');
		const meshM = lib.get({ type: 'solid', color: '#6b6b68', opacity: 0.35 });

		P.forEach((p, i) => {
			const q = P[(i + 1) % n],
				dx = q[0] - p[0],
				dy = q[1] - p[1],
				L = Math.hypot(dx, dy),
				ux = dx / L,
				uy = dy / L;
			const normal = V(uy, 0, ux);
			const g = new THREE.Group();
			g.matrixAutoUpdate = false;
			g.matrix.makeBasis(V(ux, 0, -uy), V(0, 1, 0), normal).setPosition(p[0], 0, -p[1]);
			this.world.add(g);
			const wallM = lib.fading(rm.walls, 'walls'),
				frameM = lib.fading(rm.frames, 'frames'),
				trimM = lib.fading(rm.trim, 'white');
			const glassM = lib.fading('glass', 'glass'),
				sillM = lib.fading('sill', 'sill');
			const ops = (room.openings ?? [])
				.filter((o) => o.wall === i)
				.map((o) => ({
					u0: o.from,
					u1: o.to,
					v0: o.type === 'window' ? (o.sill ?? 0.85) : 0,
					v1: o.top ?? (o.type === 'window' ? 2.2 : 2.05),
					t: o.type,
					rad: o.radiator !== false
				}));
			const wm = new THREE.Mesh(this.wallGeo(L, H, T, ops), wallM);
			wm.castShadow = wm.receiveShadow = true;
			g.add(wm);
			let segs: [number, number][] = [[0, L]];
			for (const d of ops.filter((o) => o.v0 === 0))
				segs = segs
					.flatMap(([a, b]): [number, number][] => [
						[a, Math.min(b, d.u0)],
						[Math.max(a, d.u1), b]
					])
					.filter(([a, b]) => b - a > 0.01);
			for (const [a, b] of segs) box(g, b - a, 0.08, 0.015, trimM, (a + b) / 2, 0.04, -0.0075);
			for (const o of ops) {
				const W = o.u1 - o.u0,
					Hh = o.v1 - o.v0,
					cx = (o.u0 + o.u1) / 2,
					cy = (o.v0 + o.v1) / 2;
				if (o.t === 'passage' || o.t === 'door') {
					for (const z of [-0.01, T + 0.01]) {
						box(g, 0.07, o.v1, 0.02, trimM, o.u0 - 0.035, o.v1 / 2, z);
						box(g, 0.07, o.v1, 0.02, trimM, o.u1 + 0.035, o.v1 / 2, z);
						box(g, W + 0.14, 0.07, 0.02, trimM, cx, o.v1 + 0.035, z);
					}
					if (o.t === 'door')
						box(g, W - 0.01, o.v1 - 0.01, 0.04, trimM, cx, (o.v1 - 0.01) / 2, T * 0.5);
					else box(g, W + 0.3, 0.01, 1.2, tileM, cx, 0.005, T + 0.6);
					continue;
				}
				const fw = 0.065,
					fd = 0.07,
					z = T * 0.6;
				box(g, W, fw, fd, frameM, cx, o.v0 + fw / 2, z);
				box(g, W, fw, fd, frameM, cx, o.v1 - fw / 2, z);
				box(g, fw, Hh, fd, frameM, o.u0 + fw / 2, cy, z);
				box(g, fw, Hh, fd, frameM, o.u1 - fw / 2, cy, z);
				box(g, fw * 1.3, Hh, fd, frameM, cx, cy, z);
				if (o.t === 'balcony-door') box(g, W, fw * 0.8, fd, frameM, cx, o.v0 + 1, z);
				const gl = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.02, Hh - 0.02), glassM);
				gl.position.set(cx, cy, z);
				gl.castShadow = false;
				g.add(gl);
				if (o.t === 'window') {
					box(g, W + 0.08, 0.03, 0.24, sillM, cx, o.v0 - 0.015, -0.06);
					const rh = Math.min(0.5, o.v0 - 0.3);
					if (o.rad && rh > 0.15) {
						const Wr = Math.min(W * 0.8, 1),
							k = Math.round(Wr / 0.05);
						for (let j = 0; j < k; j++)
							box(
								g,
								0.035,
								rh,
								0.07,
								trimM,
								cx - Wr / 2 + ((j + 0.5) * Wr) / k,
								0.17 + rh / 2,
								-0.075
							);
					}
				}
			}
			const bal = room.balcony;
			if (bal && bal.wall === i) {
				const dp = bal.depth ?? 1.5;
				box(g, L + 0.6, 0.12, dp, stoneM, L / 2, -0.07, T + dp / 2);
				const posts = Math.max(1, Math.round((L + 0.6) / 1.2));
				for (let k = 0; k <= posts; k++)
					box(g, 0.04, 1, 0.04, railM, -0.3 + (k * (L + 0.6)) / posts, 0.5, T + dp - 0.04);
				box(g, L + 0.6, 0.04, 0.05, railM, L / 2, 1, T + dp - 0.04);
				const m = new THREE.Mesh(new THREE.PlaneGeometry(L + 0.6, 0.85), meshM);
				m.position.set(L / 2, 0.5, T + dp - 0.04);
				g.add(m);
			}
			const finishMats: THREE.MeshStandardMaterial[] = [];
			for (const f of room.finishes ?? []) {
				if (f.wall !== i) continue;
				const a = Math.max(0, f.from ?? 0),
					b = Math.min(L, f.to ?? L),
					hh = f.top - f.bottom;
				if (b - a < 0.01 || hh <= 0) continue;
				const fm = lib.fading(f.material, 'white');
				finishMats.push(fm);
				// Metre UVs so tile and stone textures keep their real size.
				// Rows start at the top edge, so tiles line up across walls that share the same top.
				const geo = offsetUV(scaleUV(new THREE.BoxGeometry(b - a, hh, 0.008), b - a, hh), a, -hh);
				const m = new THREE.Mesh(geo, fm);
				m.position.set((a + b) / 2, f.bottom + hh / 2, -0.004);
				m.receiveShadow = true;
				g.add(m);
			}
			this.walls.push({
				mats: [wallM, frameM, trimM, glassM, sillM, ...finishMats],
				mid: w3((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, H / 2),
				normal,
				fade: 0
			});
		});
		for (let i = 0; i < n; i++) {
			const a = (i - 1 + n) % n,
				na = this.normal(P, a),
				nb = this.normal(P, i),
				p = P[i];
			const mat = lib.fading(rm.walls, 'walls');
			const m = new THREE.Mesh(new THREE.BoxGeometry(T, H, T), mat);
			m.position.copy(
				w3(p[0] + ((na[0] + nb[0]) * T) / 2, p[1] + ((na[1] + nb[1]) * T) / 2, H / 2)
			);
			m.castShadow = m.receiveShadow = true;
			this.world.add(m);
			this.corners.push({ mat, a, b: i });
		}
		const wallSolid = lib.get(rm.walls, 'walls'),
			trim = lib.get(rm.trim, 'white');
		for (const pt of room.partitions ?? []) {
			const x0 = Math.min(pt.x0, pt.x1),
				x1 = Math.max(pt.x0, pt.x1),
				y0 = Math.min(pt.y0, pt.y1),
				y1 = Math.max(pt.y0, pt.y1);
			const top = pt.height ?? H,
				alongX = x1 - x0 >= y1 - y0,
				o = alongX ? x0 : y0,
				L = alongX ? x1 - x0 : y1 - y0;
			// Box between two distances along the partition, `e` thicker on both faces.
			const part = (
				a: number,
				b: number,
				h0: number,
				h1: number,
				m: THREE.Material,
				e = 0
			): void => {
				if (b - a < 0.002 || h1 - h0 < 0.002) return;
				if (alongX) pbox(this.world, o + a, o + b, y0 - e, y1 + e, h0, h1, m);
				else pbox(this.world, x0 - e, x1 + e, o + a, o + b, h0, h1, m);
			};
			let s = 0;
			for (const dr of [...(pt.doors ?? [])].sort((p, q) => p.from - q.from)) {
				const a = Math.max(s, dr.from),
					b = Math.min(L, dr.to),
					dt = Math.min(dr.top ?? 2.05, top);
				if (b - a < 0.1) continue;
				part(s, a, 0, top, wallSolid);
				part(s, a, 0, 0.08, trim, 0.015);
				part(a, b, dt, top, wallSolid);
				// Frame around the opening, then the leaf with a handle on both sides.
				part(Math.max(0, a - 0.05), a + 0.02, 0, dt + 0.03, trim, 0.012);
				part(b - 0.02, Math.min(L, b + 0.05), 0, dt + 0.03, trim, 0.012);
				part(a + 0.02, b - 0.02, dt - 0.02, dt + 0.03, trim, 0.012);
				if (dr.type !== 'passage') {
					const t = (alongX ? y1 - y0 : x1 - x0) / 2;
					part(a + 0.023, b - 0.023, 0.005, dt - 0.023, lib.get(dr.material, 'white'), 0.02 - t);
					const hn = lib.get('steel');
					part(b - 0.17, b - 0.06, 1.02, 1.035, hn, 0.065 - t);
				}
				s = b;
			}
			part(s, L, 0, top, wallSolid);
			part(s, L, 0, 0.08, trim, 0.015);
		}
	}

	private buildDims(H: number, T: number, P: [number, number][]) {
		const room = this.design.room,
			n = P.length,
			pts: number[] = [];
		const seg = (a: THREE.Vector3, b: THREE.Vector3) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
		const label = (text: Text, pos: THREE.Vector3, cls: string) => {
			const el = document.createElement('div');
			el.className = cls;
			el.textContent = tr(text, this.lang);
			const o = new CSS2DObject(el);
			o.position.copy(pos);
			this.dims.add(o);
			this.labels.push({ obj: o, text });
		};
		const fmt = (v: number): Text => ({ en: v.toFixed(2), pl: v.toFixed(2).replace('.', ',') });
		const withUnit = (t: Text, pre = ''): Text =>
			typeof t === 'string'
				? `${pre}${t} m`
				: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, `${pre}${v} m`]));
		P.forEach((p, i) => {
			const q = P[(i + 1) % n],
				[nx, ny] = this.normal(P, i),
				o = T + 0.4,
				L = Math.hypot(q[0] - p[0], q[1] - p[1]);
			const a = w3(p[0] + nx * o, p[1] + ny * o, 0.02),
				b = w3(q[0] + nx * o, q[1] + ny * o, 0.02);
			seg(a, b);
			for (const e of [p, q])
				seg(
					w3(e[0] + nx * (T + 0.08), e[1] + ny * (T + 0.08), 0.02),
					w3(e[0] + nx * (o + 0.1), e[1] + ny * (o + 0.1), 0.02)
				);
			label(
				room.wallLabels?.[i] ?? withUnit(fmt(L)),
				a.clone().add(b).multiplyScalar(0.5),
				'rf-dim'
			);
		});
		const na = this.normal(P, n - 1),
			nb = this.normal(P, 0);
		const hx = P[0][0] + (na[0] + nb[0]) * (T + 0.45),
			hy = P[0][1] + (na[1] + nb[1]) * (T + 0.45);
		seg(w3(hx, hy, 0), w3(hx, hy, H));
		seg(w3(hx - 0.08, hy, H), w3(hx + 0.08, hy, H));
		seg(w3(hx - 0.08, hy, 0), w3(hx + 0.08, hy, 0));
		label(withUnit(fmt(H), '↕ '), w3(hx, hy, H / 2), 'rf-dim');
		for (const l of room.labels ?? []) label(l.text, w3(l.x, l.y, 0.02), 'rf-tag');
		const dg = new THREE.BufferGeometry();
		dg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
		this.dims.add(new THREE.LineSegments(dg, this.lineMat));
		this.world.add(this.dims);
		this.applyLabels(this.showDims && !this.inside);
	}

	/**
	 * Photographs the room from its middle into a cube map and uses it as the environment:
	 * surfaces then pick up light bounced off the actual walls, floor and windows, and glossy
	 * fronts and worktops reflect the room. One cheap render per load, nothing per frame.
	 */
	private captureRoom() {
		if (!this.design) return;
		const P = this.design.room.outline;
		// Area centroid of the outline (inside for ordinary L and U shapes).
		let A = 0,
			cx = 0,
			cy = 0;
		for (let i = 0; i < P.length; i++) {
			const [x0, y0] = P[i],
				[x1, y1] = P[(i + 1) % P.length];
			const k = x0 * y1 - x1 * y0;
			A += k;
			cx += (x0 + x1) * k;
			cy += (y0 + y1) * k;
		}
		if (Math.abs(A) < 1e-6) return;
		cx /= 3 * A;
		cy /= 3 * A;
		const H = this.design.room.height;
		const cube = new THREE.WebGLCubeRenderTarget(this.small ? 128 : 256, {
			type: THREE.HalfFloatType
		});
		const cam = new THREE.CubeCamera(0.05, 60, cube);
		cam.position.set(cx, Math.min(1.4, H * 0.55), -cy);
		// Capture the room as it really is: solid walls, a ceiling, no helpers.
		const fades = this.walls.map((w) => w.fade);
		for (const w of this.walls) this.fade(w.mats, 0);
		for (const c of this.corners) this.fade([c.mat], 0);
		const ceil = this.ceiling?.visible ?? false;
		if (this.ceiling) this.ceiling.visible = true;
		const dims = this.dims.visible;
		this.dims.visible = false;
		this.editor.overlay.visible = false;
		this.ground.visible = false;
		this.scene.environment = this.studioEnv;
		this.scene.environmentIntensity = 0.55;
		cam.update(this.renderer, this.scene);
		this.ground.visible = true;
		this.dims.visible = dims;
		this.editor.overlay.visible = true;
		if (this.ceiling) this.ceiling.visible = ceil;
		this.walls.forEach((w, i) => this.fade(w.mats, fades[i]));
		for (const c of this.corners)
			this.fade([c.mat], Math.max(this.walls[c.a].fade, this.walls[c.b].fade));
		const pmrem = new THREE.PMREMGenerator(this.renderer);
		const env = pmrem.fromCubemap(cube.texture);
		pmrem.dispose();
		cube.dispose();
		this.roomEnv?.dispose();
		this.roomEnv = env;
		this.scene.environment = env.texture;
		this.scene.environmentIntensity = 1;
		this.dirty = true;
	}

	private bounds() {
		const P = this.design.room.outline,
			xs = P.map((p) => p[0]),
			ys = P.map((p) => p[1]);
		const x0 = Math.min(...xs),
			x1 = Math.max(...xs),
			y0 = Math.min(...ys),
			y1 = Math.max(...ys);
		return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, sx: x1 - x0, sy: y1 - y0 };
	}

	private setupViews(_P: [number, number][]) {
		const b = this.bounds(),
			D = Math.hypot(b.sx, b.sy);
		this.viewsMap = {
			orbit: {
				name: { en: '3D', pl: '3D' },
				interior: false,
				pos: w3(b.cx - 0.74 * D, b.cy - D, 0.88 * D),
				target: w3(b.cx, b.cy, 0.6),
				fov: 42
			},
			top: {
				name: { en: 'Top', pl: 'Z góry' },
				interior: false,
				pos: w3(b.cx, b.cy - 0.01, 2.05 * Math.max(b.sx, b.sy)),
				target: w3(b.cx, b.cy, 0),
				fov: 42
			}
		};
		for (const v of Object.values(this.viewsMap))
			v.userData = { target: v.target.clone(), offset: v.pos.clone().sub(v.target) };
		(this.design.views ?? []).forEach((v, i) => {
			const eye = w3(v.eye[0], v.eye[1], v.eye[2] ?? 1.55),
				look = w3(v.look[0], v.look[1], v.look[2] ?? 1.2);
			this.viewsMap['v' + i] = {
				name: v.name,
				interior: true,
				pos: eye,
				target: eye.clone().add(look.sub(eye).normalize().multiplyScalar(0.1)),
				fov: v.fov ?? 68
			};
		});
	}

	/** Pulls the overview cameras back on tall (portrait) screens so the whole room fits. */
	private fitToAspect(id: string) {
		const v = this.viewsMap[id],
			base = v.userData;
		if (!base) return;
		const k = Math.max(1, 1.05 / Math.max(0.3, this.camera.aspect));
		v.pos.copy(base.target).add(base.offset.clone().multiplyScalar(k));
	}

	// ---------- camera & frame ----------

	private applyLabels(show: boolean) {
		// Live clearances replace the fixed dimensions while furniture is being moved.
		const on = show && !this.editor.active;
		this.dirty = true;
		this.dims.visible = on;
		for (const l of this.labels) {
			l.obj.visible = on;
			l.obj.element.style.display = on ? '' : 'none';
		}
	}

	private configure(interior: boolean) {
		Object.assign(
			this.controls,
			interior
				? {
						enableZoom: false,
						enablePan: false,
						minDistance: 0.01,
						maxDistance: 1,
						rotateSpeed: -0.35,
						minPolarAngle: 0.12 * Math.PI,
						maxPolarAngle: 0.88 * Math.PI
					}
				: {
						enableZoom: true,
						enablePan: true,
						minDistance: 1.5,
						maxDistance: 60,
						rotateSpeed: 0.8,
						minPolarAngle: 0,
						maxPolarAngle: 0.49 * Math.PI
					}
		);
	}

	private setInterior(on: boolean) {
		this.inside = on;
		if (this.ceiling) this.ceiling.visible = on;
		for (const l of this.interiorLights) l.intensity = on ? l.userData.on : 0;
		this.configure(on);
		this.invalidate(true);
		this.applyLabels(this.showDims && !on);
	}

	private onDoubleClick = (e: MouseEvent) => {
		if (!this.floor || this.editor.active) return;
		const r = this.renderer.domElement.getBoundingClientRect();
		const ndc = new THREE.Vector2(
			((e.clientX - r.left) / r.width) * 2 - 1,
			-((e.clientY - r.top) / r.height) * 2 + 1
		);
		this.ray.setFromCamera(ndc, this.camera);
		const hit = this.ray.intersectObject(this.floor)[0];
		if (!hit) return;
		const dir = this.controls.target.clone().sub(this.camera.position);
		dir.y = 0;
		if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
		dir.normalize();
		const eye = V(hit.point.x, 1.55, hit.point.z);
		this.viewsMap.free = {
			name: '',
			interior: true,
			pos: eye,
			target: eye.clone().add(dir.multiplyScalar(0.1)),
			fov: 70
		};
		this.setView('free');
	};

	private resize() {
		const w = this.el.clientWidth,
			h = this.el.clientHeight;
		if (!w || !h) return;
		this.renderer.setSize(w, h);
		this.composer?.setSize(w, h);
		this.labelsRenderer.setSize(w, h);
		this.camera.aspect = w / h;
		this.camera.updateProjectionMatrix();
		this.dirty = true;
	}

	private fade(mats: THREE.MeshStandardMaterial[], f: number) {
		for (const m of mats) {
			m.opacity = (m.userData.base ?? 1) * (1 - 0.9 * f);
			m.depthWrite = f < 0.5;
		}
	}

	/** Renders one frame. Called by the animation loop; exposed for tests. */
	frame() {
		if (!this.design) return;
		const now = performance.now();
		const tw = this.tween;
		if (tw) {
			const k = Math.min(1, (now - tw.start) / tw.dur);
			const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
			this.camera.position.lerpVectors(tw.p0, tw.view.pos, e);
			this.controls.target.lerpVectors(tw.q0, tw.view.target, e);
			this.camera.fov = tw.f0 + (tw.view.fov - tw.f0) * e;
			this.camera.updateProjectionMatrix();
			this.camera.lookAt(this.controls.target);
			this.lastMove = now;
			if (k >= 1) {
				this.tween = null;
				this.setInterior(tw.view.interior);
				this.controls.enabled = true;
				this.controls.update();
			}
		} else this.controls.update();
		const cut = this.cutaway && !this.viewsMap[this.mode]?.interior;
		let fading = false;
		for (const w of this.walls) {
			const d = this.tmp.copy(this.camera.position).sub(w.mid).dot(w.normal);
			const target = cut && d > 0.2 ? 1 : 0;
			if (Math.abs(target - w.fade) > 0.002) {
				w.fade += (target - w.fade) * 0.15;
				fading = true;
				this.fade(w.mats, w.fade);
			}
		}
		if (fading)
			for (const c of this.corners)
				this.fade([c.mat], Math.max(this.walls[c.a].fade, this.walls[c.b].fade));
		// Count as movement only when the camera really moved: the look-around controls report
		// tiny changes every frame, which used to keep the view in low quality forever.
		const cam = this.camera;
		if (
			cam.position.distanceToSquared(this.lastPos) > 1e-6 ||
			1 - Math.abs(cam.quaternion.dot(this.lastQuat)) > 1e-7
		) {
			this.lastPos.copy(cam.position);
			this.lastQuat.copy(cam.quaternion);
			this.lastMove = now;
			this.dirty = true;
		}
		const moving = !!this.tween || this.interacting || now - this.lastMove < 180 || fading;
		if (!this.dirty && !moving && !this.hqPending) return;
		// While the camera moves, skip ambient occlusion and multisampling to keep it smooth;
		// the full-quality frame follows as soon as it stops.
		const hq = this.highQuality && !moving;
		if (hq) this.composer.render();
		else this.renderer.render(this.scene, this.camera);
		this.labelsRenderer.render(this.scene, this.camera);
		this.hqPending = this.highQuality && !hq;
		this.dirty = false;
	}
}

export { validateDesign, DesignError, tr } from '../schema/validate';
export type * from '../schema/types';
export { ADDABLE, OBJECT_NAMES, type EditState } from './edit';
