<script lang="ts">
	import { onMount } from 'svelte';
	import { asset } from '$app/paths';
	import { DesignError, Engine, tr, validateDesign } from '#lib/engine/index.ts';
	import type {
		Design,
		DesignObject,
		DesignOption,
		MaterialDef,
		OptionChoice,
		RoomStats,
		ViewInfo
	} from '#lib/engine/index.ts';
	import { i18n, LANGS, setLang, t } from '#lib/i18n.svelte.ts';

	const EXAMPLES = [
		{
			id: 'studio',
			file: asset('examples/studio.json'),
			name: { en: 'Studio flat', pl: 'Kawalerka' }
		},
		{
			id: 'open-plan',
			file: asset('examples/open-plan.json'),
			name: { en: 'Open-plan L', pl: 'Otwarta strefa L' }
		}
	];

	let stage: HTMLElement;
	let engine: Engine | null = null;
	let design = $state<Design | null>(null);
	let views = $state<ViewInfo[]>([]);
	let current = $state('orbit');
	let stats = $state<RoomStats | null>(null);
	let status = $state('');
	let issues = $state<string[]>([]);
	let showDims = $state(true);
	let cutaway = $state(true);
	let quality = $state(true);
	let showCodes = $state(false);
	let ready = $state(false);
	let failed = $state(false);
	let example = $state<string | null>('studio');
	let matTick = $state(0);
	let models = $state<{ i: number; o: DesignObject }[]>([]);
	let pasteOpen = $state(false);
	let pasteText = $state('');
	let dragging = $state(false);
	let fileInput: HTMLInputElement;
	let modelInput: HTMLInputElement;

	const lang = $derived(i18n.lang);
	const nf = (v: number, d = 1) =>
		v.toLocaleString(lang === 'pl' ? 'pl-PL' : 'en-GB', {
			minimumFractionDigits: d,
			maximumFractionDigits: d
		});

	function refreshModels() {
		const d = engine?.getDesign();
		models = (d?.objects ?? []).map((o, i) => ({ i, o })).filter((m) => m.o.type === 'model');
	}

	function show(d: Design, msg = '') {
		if (!engine) return;
		engine.load(d);
		engine.setLanguage(lang);
		design = engine.getDesign();
		views = engine.views();
		current = engine.view;
		stats = engine.stats();
		matTick++;
		refreshModels();
		// Prepare every option variant in the background so switching is instant.
		engine.prewarm(
			(d.options ?? []).flatMap((o) =>
				(Array.isArray(o.material) ? o.material : [o.material]).flatMap((id) =>
					o.choices.map((c) => ({ ...(engine?.material(id) ?? {}), ...c.set }))
				)
			)
		);
		status = msg;
		issues = [];
	}

	function load(raw: unknown, msg = '') {
		try {
			show(validateDesign(raw), msg);
			return true;
		} catch (e) {
			status = t('invalidDesign');
			issues = e instanceof DesignError ? e.issues : [(e as Error).message];
			return false;
		}
	}

	async function loadExample(id: string) {
		const ex = EXAMPLES.find((x) => x.id === id) ?? EXAMPLES[0];
		try {
			const res = await fetch(ex.file);
			if (load(await res.json())) {
				example = ex.id;
				history.replaceState(null, '', '#' + ex.id);
			}
		} catch {
			status = t('invalidJson');
		}
	}

	function readDesignFile(file: File) {
		file.text().then((txt) => {
			let raw: unknown;
			try {
				raw = JSON.parse(txt);
			} catch {
				status = t('invalidJson');
				issues = [];
				return;
			}
			if (load(raw, t('loaded', { name: file.name }))) {
				example = null;
				history.replaceState(null, '', location.pathname + location.search);
			}
		});
	}

	function readModelFile(file: File) {
		const r = new FileReader();
		r.onload = () => {
			if (!engine || !design) return;
			const P = design.room.outline;
			const cx = P.reduce((a, p) => a + p[0], 0) / P.length,
				cy = P.reduce((a, p) => a + p[1], 0) / P.length;
			engine.addObject({
				type: 'model',
				name: file.name,
				src: String(r.result),
				x: +cx.toFixed(2),
				y: +cy.toFixed(2),
				rot: 0
			});
			refreshModels();
			status = t('modelAdded');
		};
		r.readAsDataURL(file);
	}

	function handleFiles(files: FileList | null | undefined) {
		const f = files?.[0];
		if (!f) return;
		if (/\.(glb|gltf)$/i.test(f.name)) readModelFile(f);
		else readDesignFile(f);
	}

	function json() {
		return JSON.stringify(engine?.getDesign() ?? {}, null, 2);
	}

	function download() {
		try {
			const a = document.createElement('a');
			a.href = URL.createObjectURL(new Blob([json()], { type: 'application/json' }));
			const name =
				tr(design?.name ?? 'design', 'en')
					.toLowerCase()
					.replace(/[^a-z0-9]+/g, '-')
					.replace(/^-|-$/g, '') || 'design';
			a.download = name + '.json';
			document.body.append(a);
			a.click();
			a.remove();
			setTimeout(() => URL.revokeObjectURL(a.href), 1000);
		} catch {
			status = t('downloadBlocked');
		}
	}

	async function copy() {
		try {
			await navigator.clipboard.writeText(json());
			status = t('copied');
		} catch {
			status = t('copyFailed');
		}
	}

	function applyPaste() {
		let raw: unknown;
		try {
			raw = JSON.parse(pasteText);
		} catch {
			status = t('invalidJson');
			issues = [];
			return;
		}
		if (load(raw, t('loaded', { name: 'JSON' }))) {
			pasteOpen = false;
			pasteText = '';
			example = null;
		}
	}

	// ----- options -----
	const targets = (o: DesignOption) => (Array.isArray(o.material) ? o.material : [o.material]);
	function matches(def: MaterialDef | undefined, set: MaterialDef) {
		if (!def) return false;
		return Object.entries(set).every(([k, v]) => {
			const cur = (def as Record<string, unknown>)[k];
			if (k === 'hidden') return !!cur === !!v;
			return JSON.stringify(cur) === JSON.stringify(v);
		});
	}
	function selected(o: DesignOption) {
		void matTick;
		const def = engine?.material(targets(o)[0]);
		return o.choices.findIndex((c) => matches(def, c.set));
	}
	function currentColor(o: DesignOption) {
		void matTick;
		return engine?.material(targets(o)[0])?.color?.slice(0, 7) ?? '#cccccc';
	}
	function choose(o: DesignOption, c: OptionChoice) {
		for (const id of targets(o)) engine?.setMaterial(id, c.set);
		matTick++;
	}
	function customColor(o: DesignOption, color: string) {
		for (const id of targets(o)) {
			const def = engine?.material(id);
			const type = !def?.type || def.type === 'wood' || def.type === 'art' ? 'solid' : def.type;
			engine?.setMaterial(id, { type, color, hidden: false });
		}
		matTick++;
	}
	const choiceName = (c: OptionChoice, withCode = showCodes) =>
		tr(c.label, lang) + (withCode && c.code ? ` · ${c.code}` : '');
	const choiceSub = (c: OptionChoice) => [c.brand, tr(c.note, lang)].filter(Boolean).join(' · ');
	const hasCodes = $derived(!!design?.options?.some((o) => o.choices.some((c) => c.code)));

	function swatch(c: OptionChoice) {
		const col = c.swatch ?? c.set.color ?? '#cccccc';
		if (c.set.hidden)
			return 'background: repeating-linear-gradient(45deg, transparent 0 5px, var(--line) 5px 7px)';
		if (c.set.type === 'wood')
			return `background: linear-gradient(135deg, ${col} 0 40%, ${c.set.color2 ?? col} 40% 60%, ${col} 60%)`;
		if (c.set.type === 'stone')
			return `background: linear-gradient(120deg, ${col} 0 38%, ${c.set.color2 ?? col} 42%, ${col} 46% 70%, ${c.set.color2 ?? col} 72%, ${col} 74%)`;
		if (c.set.type === 'metal')
			return `background: linear-gradient(135deg, ${col}, #ffffff 50%, ${col})`;
		return `background: ${col}`;
	}

	function setView(id: string) {
		engine?.setView(id);
		current = id;
	}

	function updateModel(i: number, key: 'x' | 'y' | 'rot', value: number) {
		if (!Number.isFinite(value)) return;
		engine?.updateObject(i, { [key]: value });
		refreshModels();
	}
	function removeModel(i: number) {
		engine?.removeObject(i);
		refreshModels();
	}

	function syncBackground() {
		if (engine && stage) engine.setBackground(getComputedStyle(stage).backgroundColor);
	}

	$effect(() => {
		engine?.setLanguage(lang);
	});
	$effect(() => {
		engine?.setDimensions(showDims);
	});
	$effect(() => {
		engine?.setCutaway(cutaway);
	});
	$effect(() => {
		engine?.setQuality(quality);
	});

	onMount(() => {
		try {
			engine = new Engine(stage, {
				onWarning: (m) => (status = m),
				onViewChange: (id) => (current = id)
			});
		} catch {
			failed = true;
			return;
		}
		quality = engine.quality;
		syncBackground();
		const mo = new MutationObserver(syncBackground);
		mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		const mq = matchMedia('(prefers-color-scheme: dark)');
		mq.addEventListener('change', syncBackground);
		const hash = location.hash.slice(1);
		loadExample(EXAMPLES.some((e) => e.id === hash) ? hash : 'studio').then(() => (ready = true));
		return () => {
			mo.disconnect();
			mq.removeEventListener('change', syncBackground);
			engine?.dispose();
			engine = null;
		};
	});
</script>

<svelte:window
	ondragover={(e) => {
		e.preventDefault();
		dragging = true;
	}}
	ondragleave={(e) => {
		if (!e.relatedTarget) dragging = false;
	}}
	ondrop={(e) => {
		e.preventDefault();
		dragging = false;
		handleFiles(e.dataTransfer?.files);
	}}
/>

<svelte:head>
	<title>Roomframe</title>
</svelte:head>

<main class="app" class:dragging>
	<section class="stage" bind:this={stage} aria-label="3D view">
		{#if failed}
			<p class="overlay">{t('noWebgl')}</p>
		{:else if !ready}
			<p class="overlay">{t('loading')}</p>
		{/if}
		{#if dragging}
			<p class="overlay drop">{t('dropHere')}</p>
		{/if}
	</section>

	<aside>
		<header>
			<div>
				<h1>Roomframe</h1>
				<p class="muted">{design ? tr(design.name, lang) : t('tagline')}</p>
			</div>
			<div class="seg lang" role="group" aria-label={t('language')}>
				{#each LANGS as l (l)}
					<button class:on={lang === l} aria-pressed={lang === l} onclick={() => setLang(l)}>
						{l.toUpperCase()}
					</button>
				{/each}
			</div>
		</header>

		<h2>{t('views')}</h2>
		<div class="grid3">
			{#each views as v (v.id)}
				<button class:on={current === v.id} onclick={() => setView(v.id)}>
					{tr(v.name, lang)}
				</button>
			{/each}
		</div>
		<p class="hint">{t('hint')}</p>

		<h2>{t('design')}</h2>
		<div class="seg">
			{#each EXAMPLES as ex (ex.id)}
				<button class:on={example === ex.id} onclick={() => loadExample(ex.id)}>
					{tr(ex.name, lang)}
				</button>
			{/each}
		</div>
		<div class="grid2">
			<button onclick={() => fileInput.click()}>{t('load')}</button>
			<button onclick={() => (pasteOpen = !pasteOpen)} aria-expanded={pasteOpen}>
				{t('paste')}
			</button>
			<button onclick={download}>{t('save')}</button>
			<button onclick={copy}>{t('copy')}</button>
		</div>
		<input
			bind:this={fileInput}
			class="vh"
			type="file"
			accept=".json,application/json"
			onchange={(e) => {
				handleFiles(e.currentTarget.files);
				e.currentTarget.value = '';
			}}
		/>
		{#if pasteOpen}
			<div class="paste">
				<label for="paste">{t('pasteHelp')}</label>
				<textarea id="paste" bind:value={pasteText} rows="6" spellcheck="false"></textarea>
				<div class="grid2">
					<button onclick={() => (pasteOpen = false)}>{t('cancel')}</button>
					<button class="on" onclick={applyPaste}>{t('apply')}</button>
				</div>
			</div>
		{/if}
		<div class="status" role="status">
			{status}
			{#if issues.length}
				<ul>
					{#each issues.slice(0, 8) as i (i)}<li><code>{i}</code></li>{/each}
				</ul>
			{/if}
		</div>

		{#if design?.options?.length}
			<h2>{t('options')}</h2>
			{#if hasCodes}
				<label class="check">
					<input type="checkbox" bind:checked={showCodes} />
					{t('showCodes')}
				</label>
			{/if}
			{#each design.options as o (o.id)}
				{@const sel = selected(o)}
				<div class="option">
					<p class="olabel">
						{tr(o.label, lang)}
						<strong>{sel >= 0 ? choiceName(o.choices[sel]) : t('custom')}</strong>
					</p>
					{#if sel >= 0 && choiceSub(o.choices[sel])}
						<p class="osub">{choiceSub(o.choices[sel])}</p>
					{/if}
					<div class="swatches">
						{#each o.choices as c, ci (ci)}
							<button
								class="sw"
								aria-pressed={sel === ci}
								aria-label={choiceName(c, true)}
								title={choiceName(c, true)}
								onclick={() => choose(o, c)}
							>
								<span style={swatch(c)}></span>
							</button>
						{/each}
						{#if o.custom}
							<label class="sw custom" title={t('custom')}>
								<input
									type="color"
									aria-label={t('custom')}
									value={currentColor(o)}
									oninput={(e) => customColor(o, e.currentTarget.value)}
								/>
								<span></span>
							</label>
						{/if}
					</div>
				</div>
			{/each}
		{/if}

		<h2>{t('models')}</h2>
		<button class="wide" onclick={() => modelInput.click()}>{t('addModel')}</button>
		<input
			bind:this={modelInput}
			class="vh"
			type="file"
			accept=".glb,.gltf,model/gltf-binary"
			onchange={(e) => {
				handleFiles(e.currentTarget.files);
				e.currentTarget.value = '';
			}}
		/>
		{#each models as m (m.i)}
			<div class="model">
				<p>{m.o.name ?? 'model'}</p>
				<label>
					x <input
						type="number"
						step="0.05"
						value={m.o.x}
						onchange={(e) => updateModel(m.i, 'x', e.currentTarget.valueAsNumber)}
					/>
				</label>
				<label>
					y <input
						type="number"
						step="0.05"
						value={m.o.y}
						onchange={(e) => updateModel(m.i, 'y', e.currentTarget.valueAsNumber)}
					/>
				</label>
				<label>
					{t('rotation')}
					<input
						type="number"
						step="15"
						value={m.o.rot ?? 0}
						onchange={(e) => updateModel(m.i, 'rot', e.currentTarget.valueAsNumber)}
					/>
				</label>
				<button onclick={() => removeModel(m.i)}>{t('remove')}</button>
			</div>
		{/each}

		{#if stats}
			<dl class="stats">
				<div>
					<dt>{t('area')}</dt>
					<dd>{nf(stats.area)} m²</dd>
				</div>
				<div>
					<dt>{t('height')}</dt>
					<dd>{nf(stats.height, 2)} m</dd>
				</div>
				<div>
					<dt>{t('volume')}</dt>
					<dd>{nf(stats.volume)} m³</dd>
				</div>
				<div>
					<dt>{t('perimeter')}</dt>
					<dd>{nf(stats.perimeter)} m</dd>
				</div>
				<div>
					<dt>{t('walls')}</dt>
					<dd>≈ {nf(stats.wallArea, 0)} m²</dd>
				</div>
			</dl>
		{/if}

		<h2>{t('display')}</h2>
		<label class="check"><input type="checkbox" bind:checked={showDims} /> {t('dimensions')}</label>
		<label class="check"><input type="checkbox" bind:checked={cutaway} /> {t('cutaway')}</label>
		<label class="check"><input type="checkbox" bind:checked={quality} /> {t('quality')}</label>

		<details>
			<summary>{t('about')}</summary>
			<p class="muted">{t('aboutText')}</p>
			<p><a href={asset('schema/v1.json')} target="_blank" rel="noopener">{t('schema')}</a></p>
		</details>
	</aside>
</main>

<style>
	.app {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 360px;
		height: 100dvh;
	}
	.stage {
		position: relative;
		background: var(--plane);
		overflow: hidden;
		touch-action: none;
	}
	.stage :global(canvas) {
		display: block;
		position: absolute;
		inset: 0;
	}
	.overlay {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		margin: 0;
		padding: 24px;
		text-align: center;
		color: var(--mut);
		z-index: 2;
	}
	.drop {
		background: color-mix(in srgb, var(--accent) 35%, transparent);
		color: #111;
		font-weight: 700;
		font-size: 20px;
	}
	aside {
		padding: 22px 22px 40px;
		overflow-y: auto;
		border-left: 1px solid var(--line);
	}
	header {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		align-items: start;
	}
	h1 {
		font-size: 34px;
		line-height: 1.05;
		font-weight: 600;
		margin: 0 0 4px;
	}
	h2 {
		font-size: 15px;
		font-weight: 500;
		color: var(--mut);
		margin: 22px 0 8px;
	}
	.muted,
	.hint {
		color: var(--mut);
		margin: 0;
	}
	.hint {
		font-size: 14px;
		margin-top: 8px;
	}
	button {
		min-height: 44px;
		padding: 0 10px;
		border: 1px solid var(--ink);
		background: transparent;
		border-radius: 3px;
		cursor: pointer;
		font-size: 15px;
		line-height: 1.15;
	}
	button.on {
		background: var(--accent);
		border-color: var(--accent);
		color: #111;
		font-weight: 700;
	}
	.grid2,
	.grid3,
	.seg {
		display: grid;
		gap: 6px;
	}
	.grid2 {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		margin-top: 6px;
	}
	.grid3 {
		grid-template-columns: repeat(3, minmax(0, 1fr));
	}
	.seg {
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
	}
	.lang {
		flex: none;
		width: 104px;
	}
	.wide {
		width: 100%;
	}
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.paste {
		margin-top: 10px;
		display: grid;
		gap: 6px;
		font-size: 14px;
	}
	textarea {
		width: 100%;
		font:
			13px/1.4 ui-monospace,
			monospace;
		padding: 8px;
		border: 1px solid var(--line);
		background: var(--bg);
		border-radius: 3px;
		font-size: 16px;
	}
	.status {
		font-size: 14px;
		color: var(--mut);
		min-height: 1.4em;
		margin-top: 8px;
	}
	.status ul {
		margin: 4px 0 0;
		padding-left: 18px;
	}
	code {
		overflow-wrap: anywhere;
		font-size: 13px;
	}
	.option {
		margin-bottom: 12px;
	}
	.olabel {
		margin: 0 0 6px;
		font-size: 15px;
	}
	.osub {
		margin: -4px 0 8px;
		font-size: 13px;
		color: var(--mut);
	}
	.swatches {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.sw {
		width: 44px;
		height: 44px;
		padding: 0;
		border-radius: 50%;
		border: 1px solid var(--line);
		display: grid;
		place-items: center;
		position: relative;
		cursor: pointer;
	}
	.sw[aria-pressed='true'] {
		border: 3px solid var(--ink);
		background: transparent;
	}
	.sw span {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.15);
	}
	.custom span {
		background: conic-gradient(#e74c3c, #f1c40f, #2ecc71, #1abc9c, #3498db, #9b59b6, #e74c3c);
	}
	.custom input {
		position: absolute;
		inset: 0;
		opacity: 0;
		width: 100%;
		height: 100%;
		cursor: pointer;
	}
	.model {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
		gap: 6px;
		align-items: end;
		margin-top: 10px;
		font-size: 13px;
	}
	.model p {
		grid-column: 1 / -1;
		margin: 0;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.model input {
		width: 100%;
		min-height: 40px;
		font-size: 16px;
		padding: 0 6px;
		border: 1px solid var(--line);
		background: var(--bg);
		border-radius: 3px;
	}
	.model label {
		display: grid;
		gap: 2px;
		color: var(--mut);
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1px;
		background: var(--line);
		border: 1px solid var(--line);
		margin: 22px 0 0;
	}
	.stats div {
		background: var(--bg);
		padding: 10px 12px;
	}
	.stats div:last-child:nth-child(odd) {
		grid-column: 1 / -1;
	}
	dt {
		font-size: 13px;
		color: var(--mut);
	}
	dd {
		margin: 0;
		font-size: 21px;
		font-weight: 700;
		line-height: 1.2;
	}
	.check {
		display: flex;
		gap: 10px;
		align-items: center;
		min-height: 40px;
		font-size: 15px;
		cursor: pointer;
	}
	.check input {
		width: 20px;
		height: 20px;
		accent-color: var(--ink);
		flex: none;
	}
	details {
		margin-top: 18px;
		font-size: 14px;
	}
	summary {
		cursor: pointer;
		min-height: 32px;
	}
	a {
		color: var(--ink);
	}
	@media (max-width: 820px) {
		.app {
			grid-template-columns: 1fr;
			grid-template-rows: 62dvh auto;
			height: auto;
		}
		aside {
			border-left: 0;
			border-top: 1px solid var(--line);
		}
	}
</style>
