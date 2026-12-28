<script lang="ts">
	import '@fontsource-variable/hanken-grotesk';
	import { onMount } from 'svelte';
	import { dev } from '$app/env';
	import { initLang } from '#lib/i18n.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(() => {
		initLang();
		if (!dev && 'serviceWorker' in navigator) {
			// Relative URL keeps the worker scoped to the app's base path (e.g. /roomframe/).
			navigator.serviceWorker.register('service-worker.js', { type: 'module' }).catch(() => {
				/* not available here (e.g. sandboxed preview); the app works without it */
			});
		}
	});
</script>

{@render children()}

<style>
	:global {
		:root {
			color-scheme: light dark;
			--bg: light-dark(#ffffff, #1a1a19);
			--ink: light-dark(#141414, #ededea);
			--mut: light-dark(#5b5b57, #a8a8a2);
			--plane: light-dark(#dcdcd7, #2b2b29);
			--line: light-dark(#d2d2cd, #3a3a37);
			--accent: #ffe600;
			--font: 'Hanken Grotesk Variable', system-ui, sans-serif;
		}
		:root[data-theme='light'] {
			color-scheme: light;
		}
		:root[data-theme='dark'] {
			color-scheme: dark;
		}
		* {
			box-sizing: border-box;
			min-width: 0;
		}
		body {
			margin: 0;
			background: var(--bg);
			color: var(--ink);
			font: 16px/1.55 var(--font);
			overflow-x: clip;
		}
		button,
		input,
		select,
		textarea {
			font: inherit;
			color: inherit;
		}
		button:focus-visible,
		input:focus-visible,
		select:focus-visible,
		textarea:focus-visible,
		label:focus-within {
			outline: 3px solid var(--accent);
			outline-offset: 2px;
		}
		.rf-labels {
			position: absolute;
			inset: 0;
			pointer-events: none;
			/* Keep the labels' own stacking below the buttons on top of the view. */
			isolation: isolate;
			z-index: 0;
		}
		.rf-dim {
			font: 700 12px/1 var(--font);
			background: var(--bg);
			color: var(--ink);
			padding: 4px 6px;
			border-radius: 3px;
			box-shadow: 0 0 0 1px var(--line);
			white-space: nowrap;
		}
		.rf-tag {
			font: 500 13px/1 var(--font);
			background: rgba(20, 20, 20, 0.74);
			color: #fff;
			padding: 4px 7px;
			border-radius: 3px;
			white-space: nowrap;
		}
		@media (prefers-reduced-motion: reduce) {
			*,
			*::before,
			*::after {
				animation: none !important;
				transition: none !important;
			}
		}
	}
</style>
