import { env } from 'cloudflare:workers';
import { pushPublicKey } from '#lib/server/push.ts';
import { done, fail, readBody } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => Response.json({ key: pushPublicKey() });

/** Registers this device. It belongs to whoever signed in on it last. */
export const PUT: RequestHandler = async ({ request, locals }) => {
	const { endpoint, keys } = (await readBody(request)) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
	const valid = [endpoint, keys?.p256dh, keys?.auth].every((v) => typeof v === 'string' && v && v.length <= 1024);
	if (!valid || !URL.canParse(endpoint!) || new URL(endpoint!).protocol !== 'https:') return fail(400, 'Invalid subscription');
	await env.D1_DB.prepare(
		`INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth) VALUES (?1, ?2, ?3, ?4)
		 ON CONFLICT DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`
	)
		.bind(endpoint!, locals.userId!, keys!.p256dh!, keys!.auth!)
		.run();
	return done(true);
};

export const DELETE: RequestHandler = async ({ request, locals }) => {
	const { endpoint } = await readBody(request);
	await env.D1_DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1 AND user_id = ?2')
		.bind(String(endpoint), locals.userId!)
		.run();
	return done(true);
};
