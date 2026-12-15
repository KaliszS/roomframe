import { self } from '$app/service-worker';
import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';

// Cache the app shell, bundles, examples and icons per deployment so the viewer works offline.
const CACHE = `roomframe-${version}`;
const scope = new URL(self.registration.scope);
const toUrl = (path: string) => new URL(path.replace(/^\//, ''), scope).href;
const ASSETS = [...immutable, ...assets, ...prerendered].map((f) => toUrl(f.path));

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll([...new Set([scope.href, ...ASSETS])]))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

self.addEventListener('fetch', (event) => {
	if (event.request.method !== 'GET') return;
	const url = new URL(event.request.url);
	if (url.origin !== scope.origin) return;

	event.respondWith(
		(async () => {
			const cache = await caches.open(CACHE);
			if (ASSETS.includes(url.href)) {
				const hit = await cache.match(url.href);
				if (hit) return hit;
			}
			try {
				const res = await fetch(event.request);
				if (res.ok && res.type === 'basic') cache.put(event.request, res.clone());
				return res;
			} catch (err) {
				const hit =
					(await cache.match(event.request)) ??
					(event.request.mode === 'navigate' ? await cache.match(scope.href) : undefined);
				if (hit) return hit;
				throw err;
			}
		})()
	);
});
