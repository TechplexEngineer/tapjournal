/** Notifications are turned on per device, using the browser's push service. */

export type PushState = 'on' | 'off' | 'blocked' | 'needs-install' | 'unavailable';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function send(method: string, body: unknown) {
	const res = await fetch('/api/push', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

async function subscription() {
	const registration = await navigator.serviceWorker.getRegistration();
	return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function pushState(): Promise<PushState> {
	if (!supported()) {
		// iPhones and iPads only offer push to apps on the home screen.
		return /iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent))
			? 'needs-install'
			: 'unavailable';
	}
	if (Notification.permission === 'denied') return 'blocked';
	return Notification.permission === 'granted' && (await subscription()) ? 'on' : 'off';
}

export async function enablePush(): Promise<PushState> {
	if ((await Notification.requestPermission()) !== 'granted') return pushState();
	const { key } = (await (await fetch('/api/push')).json()) as { key: string | null };
	if (!key) return 'unavailable';
	const registration = await navigator.serviceWorker.ready;
	const sub =
		(await registration.pushManager.getSubscription()) ??
		(await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
	await send('PUT', sub);
	return 'on';
}

export async function disablePush(): Promise<void> {
	if (!supported()) return;
	const sub = await subscription();
	if (!sub) return;
	await send('DELETE', { endpoint: sub.endpoint });
	await sub.unsubscribe();
}
