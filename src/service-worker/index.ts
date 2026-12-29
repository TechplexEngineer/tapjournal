import { self } from '$app/service-worker';
import { version } from '$app/env';
import { assets, immutable } from '$app/manifest';

const CACHE = `cache-${version}`;
// Manifest paths are relative to the app's base path, i.e. the worker's scope.
const toPathname = (path: string) => new URL(path, self.registration.scope).pathname;
const SHELL = toPathname('');
const ASSETS = [...immutable, ...assets].map((a) => toPathname(a.path)).concat(SHELL);

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll(ASSETS))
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
	const { request } = event;
	const url = new URL(request.url);
	// API calls go straight to the network; the app handles offline itself.
	if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

	event.respondWith(
		(async () => {
			const cache = await caches.open(CACHE);
			if (ASSETS.includes(url.pathname)) {
				const cached = await cache.match(url.pathname);
				if (cached) return cached;
			}
			try {
				return await fetch(request);
			} catch (err) {
				// Offline: every page is the same SPA shell.
				const fallback = (await cache.match(request)) ?? (request.mode === 'navigate' ? await cache.match(SHELL) : undefined);
				if (fallback) return fallback;
				throw err;
			}
		})()
	);
});

// --- notifications (sent by src/lib/server/push.ts) ---

interface PushMessage {
	title: string;
	body: string;
	tag: string;
	buttonId: string;
	actions: boolean;
	badge?: number;
}

self.addEventListener('push', (event) => {
	const message = event.data?.json() as PushMessage | undefined;
	if (!message) return;
	const options: NotificationOptions & { actions?: { action: string; title: string }[]; renotify?: boolean } = {
		body: message.body,
		tag: message.tag,
		renotify: true,
		icon: '/icon-192.png',
		data: message,
		actions: message.actions
			? [
					{ action: 'done', title: 'I did this' },
					{ action: 'snooze', title: 'Tomorrow' }
				]
			: []
	};
	event.waitUntil(
		Promise.all([
			self.registration.showNotification(message.title, options),
			message.badge !== undefined && navigator.setAppBadge?.(message.badge).catch(() => {})
		])
	);
});

const post = (path: string, body: unknown) =>
	fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(
		(res) => res.ok,
		() => false
	);

async function handleClick(action: string, { buttonId }: PushMessage) {
	const windows = await self.clients.matchAll({ type: 'window' });
	if (action === 'done') {
		// Same id scheme as src/lib/share-id.ts: a record goes in the journal its button is in.
		const share = buttonId.includes('~') ? buttonId.split('~')[0] + '~' : '';
		const record = { id: share + crypto.randomUUID(), buttonId, timestamp: Date.now() };
		if (await post('/api/ops', { type: 'upsertRecords', records: [record] })) {
			for (const w of windows) w.postMessage('sync');
			return;
		}
	} else if (action === 'snooze' && (await post('/api/snooze', { buttonId }))) {
		return;
	}
	// A plain tap, or the action didn't go through: open the button's page.
	const url = `/tile/${buttonId}`;
	const open = windows[0];
	if (!open) return void (await self.clients.openWindow(url));
	await open.focus();
	await open.navigate(url).catch(() => self.clients.openWindow(url));
}

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	event.waitUntil(handleClick(event.action, event.notification.data));
});
