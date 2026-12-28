import type { Design } from './types';

export class DesignError extends Error {
	constructor(public issues: string[]) {
		super(issues.join('\n'));
		this.name = 'DesignError';
	}
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const isVec2 = (v: unknown): v is [number, number] =>
	Array.isArray(v) && v.length >= 2 && isNum(v[0]) && isNum(v[1]);
const isText = (v: unknown) =>
	typeof v === 'string' || (isObj(v) && Object.values(v).every((x) => typeof x === 'string'));

/**
 * Checks a parsed design and returns a deep copy with defaults filled in.
 * Throws a {@link DesignError} listing every problem found, with JSON paths.
 */
export function validateDesign(input: unknown): Design {
	const issues: string[] = [];
	const need = (ok: boolean, path: string, msg: string) => {
		if (!ok) issues.push(`${path}: ${msg}`);
		return ok;
	};

	if (!need(isObj(input), '$', 'expected an object')) throw new DesignError(issues);
	const d = structuredClone(input) as Record<string, unknown>;

	if (d.version !== undefined) need(d.version === 1, 'version', 'only version 1 is supported');
	d.version = 1;
	if (d.name === undefined) d.name = 'Untitled';
	need(isText(d.name), 'name', 'expected a string or a { "en": "…" } map');

	const room = d.room as Record<string, unknown> | undefined;
	if (need(isObj(room), 'room', 'missing room')) {
		const r = room as Record<string, unknown>;
		need(isNum(r.height) && r.height > 0, 'room.height', 'expected a positive number (metres)');
		if (r.wallThickness !== undefined)
			need(isNum(r.wallThickness), 'room.wallThickness', 'expected a number');
		const outline = r.outline;
		if (
			need(
				Array.isArray(outline) && outline.length >= 3,
				'room.outline',
				'expected at least 3 points'
			)
		) {
			(outline as unknown[]).forEach((p, i) =>
				need(isVec2(p), `room.outline[${i}]`, 'expected [x, y]')
			);
		}
		const walls = Array.isArray(outline) ? outline.length : 0;
		const openings = (r.openings ??= []) as unknown[];
		if (need(Array.isArray(openings), 'room.openings', 'expected an array'))
			openings.forEach((o, i) => {
				const p = `room.openings[${i}]`;
				if (!need(isObj(o), p, 'expected an object')) return;
				const op = o as Record<string, unknown>;
				need(
					Number.isInteger(op.wall) && (op.wall as number) >= 0 && (op.wall as number) < walls,
					`${p}.wall`,
					`expected a wall index 0–${walls - 1}`
				);
				need(
					isNum(op.from) && isNum(op.to) && (op.to as number) > (op.from as number),
					`${p}.from/to`,
					'expected numbers with to > from'
				);
				need(
					['window', 'balcony-door', 'door', 'passage'].includes(op.type as string),
					`${p}.type`,
					'expected window, balcony-door, door or passage'
				);
			});
		const parts = (r.partitions ??= []) as unknown[];
		if (need(Array.isArray(parts), 'room.partitions', 'expected an array'))
			parts.forEach((o, i) =>
				need(
					isObj(o) &&
						['x0', 'x1', 'y0', 'y1'].every((k) => isNum((o as Record<string, unknown>)[k])),
					`room.partitions[${i}]`,
					'expected { x0, x1, y0, y1 }'
				)
			);
		r.labels ??= [];
		r.wallLabels ??= {};
	}

	const mats = (d.materials ??= {}) as unknown;
	if (need(isObj(mats), 'materials', 'expected an object of id → material'))
		for (const [k, v] of Object.entries(mats as Record<string, unknown>)) {
			if (!need(isObj(v), `materials.${k}`, 'expected an object')) continue;
			const c = (v as Record<string, unknown>).color;
			if (c !== undefined)
				need(
					typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c),
					`materials.${k}.color`,
					'expected #rrggbb'
				);
		}

	const kitchen = d.kitchen;
	if (kitchen !== undefined && need(isObj(kitchen), 'kitchen', 'expected an object')) {
		const runs = (kitchen as Record<string, unknown>).runs;
		if (need(Array.isArray(runs), 'kitchen.runs', 'expected an array'))
			(runs as unknown[]).forEach((run, i) => {
				const p = `kitchen.runs[${i}]`;
				if (!need(isObj(run), p, 'expected an object')) return;
				const rr = run as Record<string, unknown>;
				for (const k of ['start', 'along', 'into'])
					need(isVec2(rr[k]), `${p}.${k}`, 'expected [x, y]');
				((rr.base ?? []) as unknown[]).forEach((m, j) =>
					need(
						isObj(m) && isNum((m as Record<string, unknown>).w),
						`${p}.base[${j}]`,
						'expected { "w": width }'
					)
				);
			});
	}

	const objects = (d.objects ??= []) as unknown[];
	if (need(Array.isArray(objects), 'objects', 'expected an array'))
		objects.forEach((o, i) => {
			const p = `objects[${i}]`;
			if (!need(isObj(o), p, 'expected an object')) return;
			const ob = o as Record<string, unknown>;
			need(typeof ob.type === 'string', `${p}.type`, 'expected a string');
			need(isNum(ob.x) && isNum(ob.y), `${p}.x/y`, 'expected numbers');
		});

	const views = (d.views ??= []) as unknown[];
	if (need(Array.isArray(views), 'views', 'expected an array'))
		views.forEach((v, i) =>
			need(
				isObj(v) &&
					isVec2((v as Record<string, unknown>).eye) &&
					isVec2((v as Record<string, unknown>).look),
				`views[${i}]`,
				'expected { name, eye: [x, y, h], look: [x, y, h] }'
			)
		);

	const moduleIds = new Set(
		(
			((d.kitchen as { runs?: unknown[] } | undefined)?.runs ?? []) as {
				base?: { id?: string }[];
				upper?: { modules?: { id?: string }[] };
			}[]
		).flatMap((r) => [...(r?.base ?? []), ...(r?.upper?.modules ?? [])].map((x) => x?.id))
	);
	const options = (d.options ??= []) as unknown[];
	if (need(Array.isArray(options), 'options', 'expected an array'))
		options.forEach((o, i) => {
			const p = `options[${i}]`;
			if (!need(isObj(o), p, 'expected an object')) return;
			const op = o as Record<string, unknown>;
			need(typeof op.id === 'string', `${p}.id`, 'expected a string');
			const targets = Array.isArray(op.material) ? op.material : [op.material];
			for (const t of targets)
				need(
					typeof t === 'string' && isObj(mats) && t in (mats as object),
					`${p}.material`,
					`"${String(t)}" is not defined in materials`
				);
			for (const t of op.object === undefined ? [] : [op.object].flat())
				need(
					((d.objects ?? []) as { id?: string }[]).some((x) => x.id === t),
					`${p}.object`,
					`no object has the id "${String(t)}"`
				);
			if (!need(Array.isArray(op.choices), `${p}.choices`, 'expected an array')) return;
			(op.choices as { objects?: object; modules?: object }[]).forEach((c, j) => {
				for (const id of Object.keys(c?.modules ?? {}))
					need(
						moduleIds.has(id),
						`${p}.choices[${j}].modules`,
						`no kitchen module has the id "${id}"`
					);
				for (const id of Object.keys(c?.objects ?? {}))
					need(
						((d.objects ?? []) as { id?: string }[]).some((x) => x.id === id),
						`${p}.choices[${j}].objects`,
						`no object has the id "${id}"`
					);
			});
		});

	if (issues.length) throw new DesignError(issues);
	return d as unknown as Design;
}

/** Picks the string for `lang` from a {@link Text}, falling back to English, then to any value. */
export function tr(t: unknown, lang: string): string {
	if (typeof t === 'string') return t;
	if (isObj(t)) return (t[lang] ?? t.en ?? Object.values(t)[0] ?? '') as string;
	return '';
}
