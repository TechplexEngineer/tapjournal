import { buildPushPayload } from '@block65/webcrypto-web-push';
import { env } from 'cloudflare:workers';

/** Sent to `src/service-worker`, which shows it. */
export interface PushMessage {
	title: string;
	body: string;
	/** A newer notification with the same tag replaces the old one. */
	tag: string;
	/** The button it is about, by the id the recipient knows it under. */
	buttonId: string;
	/** Offer "I did this" and "Tomorrow". */
	actions: boolean;
	/** Number for the app icon; left as it is when absent. */
	badge?: number;
}

const keys = () => {
	const [publicKey, privateKey] = (env.VAPID_KEYS ?? '').split('.');
	return { subject: `mailto:${env.EMAIL_FROM}`, publicKey, privateKey };
};

/** Null when notifications aren't configured. */
export const pushPublicKey = () => (keys().privateKey ? keys().publicKey : null);

/** Sends to every device the user has turned notifications on for. */
export async function pushToUser(userId: string, message: PushMessage): Promise<void> {
	if (!pushPublicKey()) return;
	const { results } = await env.D1_DB.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?1')
		.bind(userId)
		.all<{ endpoint: string; p256dh: string; auth: string }>();
	await Promise.all(
		results.map(async ({ endpoint, p256dh, auth }) => {
			try {
				const payload = await buildPushPayload(
					{ data: { ...message }, options: { ttl: 24 * 60 * 60, urgency: 'normal' } },
					{ endpoint, expirationTime: null, keys: { p256dh, auth } },
					keys()
				);
				const res = await fetch(endpoint, { ...payload, signal: AbortSignal.timeout(10_000) });
				// The browser dropped the subscription (uninstalled, permission removed, …).
				if (res.status === 404 || res.status === 410) {
					await env.D1_DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).run();
				} else if (!res.ok) {
					console.error('Push failed', res.status, await res.text());
				}
				await res.body?.cancel().catch(() => {});
			} catch (err) {
				console.error('Push failed', err);
			}
		})
	);
}
