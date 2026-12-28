<script lang="ts">
	import { onMount } from 'svelte';
	import { asset } from '$app/paths';
	import {
		ADDABLE,
		DesignError,
		Engine,
		OBJECT_NAMES,
		tr,
		validateDesign
	} from '#lib/engine/index.ts';
	import type {
		Design,
		DesignObject,
		DesignOption,
		EditState,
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
	let panel = $state(true);
	let editing = $state(false);
	let edit = $state<EditState | null>(null);
	const TABS = ['options', 'design', 'models'] as const;
	let tab = $state<(typeof TABS)[number]>('options');
	let ready = $state(false);
	let failed = $state(false);
	let example = $state<string | null>('studio');
	let matTick = $state(0);
	let models = $state<{ i: number; o: DesignObject }[]>([]);
	let pasteOpen = $state(false);
	let pasteText = $state('');
	let dragging = $state(false);
	let fileInput = $state() as HTMLInputElement;
	let modelInput = $state() as HTMLInputElement;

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
			if (k === 'z' || k === 'rot') return (cur ?? 0) === v;
			return JSON.stringify(cur) === JSON.stringify(v);
		});
	}
	function selected(o: DesignOption) {
		void matTick;
		const def = engine?.material(targets(o)[0]);
		const obj = o.object ? engine?.object([o.object].flat()[0]) : undefined;
		return o.choices.findIndex(
			(c) =>
				(!targets(o).length || matches(def, c.set)) &&
				(!o.object || matches(obj as MaterialDef | undefined, (c.props ?? {}) as MaterialDef)) &&
				Object.entries(c.modules ?? {}).every(([id, p]) =>
					matches(engine?.module(id) as MaterialDef | undefined, p as MaterialDef)
				) &&
				Object.entries(c.objects ?? {}).every(([id, p]) =>
					matches(engine?.object(id) as MaterialDef | undefined, p as MaterialDef)
				)
		);
	}
	function currentColor(o: DesignOption) {
		void matTick;
		return engine?.material(targets(o)[0])?.color?.slice(0, 7) ?? '#cccccc';
	}
	function choose(o: DesignOption, c: OptionChoice) {
		if (c.objects || c.props) engine?.editor.remember();
		if (c.modules) engine?.setModules(structuredClone($state.snapshot(c.modules)));
		for (const [id, p] of Object.entries(c.objects ?? {}))
			engine?.setObject(id, structuredClone($state.snapshot(p)));
		for (const id of targets(o)) engine?.setMaterial(id, c.set);
		if (c.props && o.object)
			for (const id of [o.object].flat())
				engine?.setObject(id, structuredClone($state.snapshot(c.props)));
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

	function swatch(choice: OptionChoice) {
		void matTick;
		// A choice that copies another material (e.g. a sticker like the worktop) shows that look.
		const src = choice.set.copy ? engine?.material(choice.set.copy) : undefined;
		const c = src ? { ...choice, swatch: undefined, set: { ...src, hidden: false } } : choice;
		const col = c.swatch ?? c.set.color ?? '#cccccc';
		if (c.set.type === 'image' && c.set.src) return `background: center / 160% url("${c.set.src}")`;
		if (c.set.hidden)
			return 'background: repeating-linear-gradient(45deg, transparent 0 5px, var(--line) 5px 7px)';
		const mix = c.set.colors;
		if (mix?.length)
			return `background: linear-gradient(90deg, ${mix.map((m, i) => `${m} ${(i * 100) / mix.length}% ${((i + 1) * 100) / mix.length}%`).join(', ')})`;
		if (c.set.type === 'wood')
			return `background: linear-gradient(135deg, ${col} 0 40%, ${c.set.color2 ?? col} 40% 60%, ${col} 60%)`;
		if (c.set.type === 'stone')
			return `background: linear-gradient(120deg, ${col} 0 38%, ${c.set.color2 ?? col} 42%, ${col} 46% 70%, ${c.set.color2 ?? col} 72%, ${col} 74%)`;
		if (c.set.type === 'metal')
			return `background: linear-gradient(135deg, ${col}, #ffffff 50%, ${col})`;
		return `background: ${col}`;
	}

	/** Collapses or restores the side panel; overview cameras are refitted to the new shape. */
	function togglePanel() {
		panel = !panel;
		if (views.find((v) => v.id === current)?.interior) return;
		// Wait until the canvas has its new size.
		setTimeout(() => engine?.setView(current), 80);
	}

	function toggleEdit() {
		editing = !editing;
		engine?.setEditing(editing);
	}
	/** Runs an editor action, then refreshes everything that depends on the furniture. */
	function doEdit(fn: (e: Engine['editor']) => void) {
		if (engine) fn(engine.editor);
		refreshModels();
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
		const v = lang;
		engine?.setLanguage(v);
	});
	$effect(() => {
		// Read the value first so the effect tracks it even before the engine exists.
		const v = showDims;
		engine?.setDimensions(v);
	});
	$effect(() => {
		const v = cutaway;
		engine?.setCutaway(v);
	});
	$effect(() => {
		const v = quality;
		engine?.setQuality(v);
	});

	onMount(() => {
		try {
			engine = new Engine(stage, {
				onWarning: (m) => (status = m),
				onViewChange: (id) => (current = id),
				onEdit: (s) => {
					edit = s;
					matTick++;
				}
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

<main class="app" class:dragging class:full={!panel}>
	<section class="stage" bind:this={stage} aria-label="3D view">
		{#if ready && !failed}
			<div class="bar top">
				<div class="chips views" role="group" aria-label={t('views')}>
					{#each views as v (v.id)}
						<button
							class:on={current === v.id}
							aria-pressed={current === v.id}
							onclick={() => setView(v.id)}
						>
							{tr(v.name, lang)}
						</button>
					{/each}
				</div>
				<div class="chips" role="group" aria-label={t('display')}>
					<button
						class:on={showDims}
						aria-pressed={showDims}
						title={t('dimensions')}
						onclick={() => (showDims = !showDims)}
					>
						{t('dimsShort')}
					</button>
					<button
						class:on={cutaway}
						aria-pressed={cutaway}
						title={t('cutaway')}
						onclick={() => (cutaway = !cutaway)}
					>
						{t('cutShort')}
					</button>
					<button
						class:on={quality}
						aria-pressed={quality}
						title={t('quality')}
						onclick={() => (quality = !quality)}
					>
						HQ
					</button>
				</div>
			</div>
		{/if}
		{#if ready && !failed}
			<div class="edit">
				{#if editing && !edit?.dragging}
					<div class="ebox" class:bad={edit?.collides} role="group" aria-label={t('furniture')}>
						{#if edit && edit.index >= 0}
							<strong>{tr(edit.name, lang)}</strong>
							<label>
								{t('rotation')}
								<input
									type="number"
									step="15"
									value={edit.rot}
									onchange={(e) => doEdit((d) => d.rotateTo(e.currentTarget.valueAsNumber))}
								/>°
							</label>
							<button onclick={() => doEdit((d) => d.rotateBy(90))}>↻ 90°</button>
							{#if edit.resizable}
								{#each ['w', 'd'] as const as k (k)}
									<label>
										{t(k === 'w' ? 'width' : 'depth')}
										<input
											type="number"
											min="20"
											max="600"
											step="5"
											value={Math.round((edit[k] ?? 0) * 100)}
											onchange={(e) =>
												doEdit((d) => d.resize(k, e.currentTarget.valueAsNumber / 100))}
										/> cm
									</label>
								{/each}
							{/if}
							<button onclick={() => doEdit((d) => d.duplicate())}>{t('duplicate')}</button>
							<button onclick={() => doEdit((d) => d.remove())}>{t('remove')}</button>
							{#if edit.collides}<span class="warn">{t('collides')}</span>{/if}
						{:else}
							<span>{t('editHint')}</span>
							<select
								aria-label={t('addFurniture')}
								onchange={(e) => {
									const o = ADDABLE[+e.currentTarget.value];
									e.currentTarget.value = '';
									if (o) doEdit((d) => d.add(o));
								}}
							>
								<option value="">{t('addFurniture')}</option>
								{#each ADDABLE as a, i (i)}
									<option value={i}>{tr(OBJECT_NAMES[a.type ?? ''], lang)}</option>
								{/each}
							</select>
						{/if}
						<button disabled={!edit?.canUndo} onclick={() => doEdit((d) => d.undo())}>
							{t('undo')}
						</button>
					</div>
				{/if}
				<button class="pill" class:on={editing} aria-pressed={editing} onclick={toggleEdit}>
					{editing ? t('editDone') : t('editStart')}
				</button>
			</div>
		{/if}
		<button class="toggle" aria-expanded={panel} aria-controls="panel" onclick={togglePanel}>
			{panel ? t('panelHide') : t('panelShow')}
		</button>
		{#if failed}
			<p class="overlay">{t('noWebgl')}</p>
		{:else if !ready}
			<p class="overlay">{t('loading')}</p>
		{/if}
		{#if dragging}
			<p class="overlay drop">{t('dropHere')}</p>
		{/if}
	</section>

	<aside id="panel">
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

		<div class="tabs" role="tablist">
			{#each TABS as tb (tb)}
				<button
					role="tab"
					aria-selected={tab === tb}
					class:sel={tab === tb}
					onclick={() => (tab = tb)}
				>
					{t(tb)}
				</button>
			{/each}
		</div>

		<div class="status" role="status">
			{status}
			{#if issues.length}
				<ul>
					{#each issues.slice(0, 8) as i (i)}<li><code>{i}</code></li>{/each}
				</ul>
			{/if}
		</div>

		{#if tab === 'options'}
			{#if design?.options?.length}
				{#each design.options as o (o.id)}
					{@const sel = selected(o)}
					<section class="option">
						<div class="ohead">
							<h2>{tr(o.label, lang)}</h2>
							<p>
								<strong>
									{sel >= 0
										? choiceName(o.choices[sel])
										: t(targets(o).length ? 'custom' : 'customLayout')}
								</strong>
								{#if sel >= 0 && choiceSub(o.choices[sel])}<span>
										{choiceSub(o.choices[sel])}
									</span>{/if}
							</p>
						</div>
						<div class="cards">
							{#each o.choices as c, ci (ci)}
								<button
									class="card"
									aria-pressed={sel === ci}
									title={choiceName(c, true)}
									onclick={() => choose(o, c)}
								>
									<span class="chipcol" style={swatch(c)}></span>
									<span class="cname">{choiceName(c)}</span>
								</button>
							{/each}
							{#if o.custom}
								<label class="card custom" title={t('custom')}>
									<input
										type="color"
										aria-label={t('custom')}
										value={currentColor(o)}
										oninput={(e) => customColor(o, e.currentTarget.value)}
									/>
									<span class="chipcol"></span>
									<span class="cname">{t('custom')}</span>
								</label>
							{/if}
						</div>
					</section>
				{/each}
				{#if hasCodes}
					<label class="check">
						<input type="checkbox" bind:checked={showCodes} />
						{t('showCodes')}
					</label>
				{/if}
			{:else}
				<p class="muted">{t('noOptions')}</p>
			{/if}
		{:else if tab === 'design'}
			<h2>{t('examples')}</h2>
			<div class="seg">
				{#each EXAMPLES as ex (ex.id)}
					<button class:on={example === ex.id} onclick={() => loadExample(ex.id)}>
						{tr(ex.name, lang)}
					</button>
				{/each}
			</div>
			<h2>{t('designFile')}</h2>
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

			<p class="hint">{t('hint')}</p>
			<details>
				<summary>{t('about')}</summary>
				<p class="muted">{t('aboutText')}</p>
				<p><a href={asset('schema/v1.json')} target="_blank" rel="noopener">{t('schema')}</a></p>
			</details>
		{:else}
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
		{/if}
	</aside>
</main>

<style>
	.app {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 400px;
		height: 100dvh;
	}
	/* Collapsed panel: the 3D view takes the whole window. */
	.app.full {
		grid-template-columns: minmax(0, 1fr);
	}
	.app.full aside {
		display: none;
	}
	.edit {
		position: absolute;
		left: 10px;
		right: 10px;
		bottom: calc(10px + env(safe-area-inset-bottom));
		z-index: 3;
		display: grid;
		gap: 8px;
		justify-items: start;
		pointer-events: none;
	}
	.edit > * {
		pointer-events: auto;
	}
	.pill {
		padding: 0 16px;
		border-color: var(--line);
		border-radius: 999px;
		background: var(--bg);
		font-weight: 600;
	}
	.pill.on {
		background: var(--accent);
		border-color: #111;
		color: #111;
	}
	.ebox {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 10px;
		align-items: center;
		max-width: 100%;
		padding: 8px 10px;
		background: var(--bg);
		border: 1px solid var(--line);
		border-radius: 10px;
		font-size: 14px;
	}
	.ebox.bad {
		border-color: #e5341d;
	}
	.ebox .warn {
		color: #c22a16;
		font-weight: 600;
	}
	.ebox label {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.ebox input,
	.ebox select {
		min-height: 38px;
		font: inherit;
		/* 16px keeps iOS from zooming in on focus. */
		font-size: 16px;
		padding: 0 6px;
		border: 1px solid var(--line);
		border-radius: 3px;
		background: var(--bg);
		color: var(--ink);
	}
	.ebox input {
		width: 62px;
	}
	.ebox button {
		min-height: 38px;
		font-size: 14px;
		border-color: var(--line);
	}
	.toggle {
		position: absolute;
		right: 10px;
		bottom: calc(10px + env(safe-area-inset-bottom));
		z-index: 3;
		padding: 0 16px;
		border-color: var(--line);
		border-radius: 999px;
		background: var(--bg);
		font-weight: 600;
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
	.bar {
		position: absolute;
		left: 10px;
		right: 10px;
		z-index: 3;
		display: flex;
		gap: 8px;
		pointer-events: none;
	}
	.bar > * {
		pointer-events: auto;
	}
	.bar.top {
		top: 10px;
		justify-content: space-between;
		align-items: start;
	}
	.chips {
		display: flex;
		background: var(--bg);
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 3px;
		gap: 2px;
		max-width: 100%;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.chips button {
		min-height: 34px;
		padding: 0 12px;
		border: 0;
		border-radius: 999px;
		font-size: 14px;
		white-space: nowrap;
		background: transparent;
		color: var(--ink);
	}
	.chips button.on {
		background: var(--ink);
		color: var(--bg);
		font-weight: 600;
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
		padding: 20px 20px 40px;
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
		font-size: 30px;
		line-height: 1.05;
		font-weight: 600;
		margin: 0 0 4px;
	}
	h2 {
		font-size: 13px;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--mut);
		margin: 18px 0 8px;
	}
	.muted,
	.hint {
		color: var(--mut);
		margin: 0;
	}
	.hint {
		font-size: 14px;
		margin-top: 14px;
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
		color: var(--ink);
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	button.on {
		background: var(--accent);
		border-color: var(--accent);
		color: #111;
		font-weight: 700;
	}
	.tabs {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		margin: 16px -20px 0;
		border-bottom: 1px solid var(--line);
		position: sticky;
		top: -20px;
		background: var(--bg);
		z-index: 2;
	}
	.tabs button {
		border: 0;
		border-bottom: 3px solid transparent;
		border-radius: 0;
		min-height: 46px;
		color: var(--mut);
		font-weight: 600;
	}
	.tabs button.sel {
		color: var(--ink);
		border-bottom-color: var(--accent);
	}
	.grid2,
	.seg {
		display: grid;
		gap: 6px;
	}
	.grid2 {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		margin-top: 6px;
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
		margin-top: 16px;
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
		margin-top: 8px;
	}
	.status:empty {
		display: none;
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
		padding: 4px 0 14px;
		border-bottom: 1px solid var(--line);
	}
	.ohead h2 {
		margin-bottom: 2px;
	}
	.ohead p {
		margin: 0 0 10px;
		font-size: 15px;
		display: flex;
		flex-wrap: wrap;
		gap: 2px 8px;
		align-items: baseline;
	}
	.ohead span {
		font-size: 13px;
		color: var(--mut);
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
		gap: 8px;
	}
	.card {
		display: grid;
		grid-template-rows: auto 1fr;
		gap: 6px;
		padding: 5px 5px 7px;
		border: 1px solid var(--line);
		border-radius: 8px;
		min-height: 0;
		text-align: left;
		position: relative;
		cursor: pointer;
		font-size: 12px;
	}
	.card[aria-pressed='true'] {
		border: 2px solid var(--ink);
		padding: 4px 4px 6px;
	}
	.chipcol {
		display: block;
		aspect-ratio: 4 / 3;
		border-radius: 5px;
		box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12);
	}
	.cname {
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	.custom .chipcol {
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
		margin-top: 12px;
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
		margin: 18px 0 0;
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
		margin-top: 8px;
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
			display: block;
			height: auto;
		}
		/* The 3D view stays on screen while the options scroll underneath. */
		.stage {
			position: sticky;
			top: 0;
			height: 52dvh;
			z-index: 5;
			border-bottom: 1px solid var(--line);
		}
		.app.full .stage {
			height: 100dvh;
			border-bottom: 0;
		}
		.bar.top {
			flex-direction: column;
			align-items: stretch;
		}
		.bar.top .chips:last-child {
			align-self: flex-end;
		}
		aside {
			border-left: 0;
			padding: 14px 14px 40px;
			overflow: visible;
		}
		header h1 {
			font-size: 24px;
		}
		.tabs {
			margin: 12px -14px 0;
			top: 52dvh;
		}
		.cards {
			grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
		}
	}
</style>
