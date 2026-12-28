import { waitUntil } from 'cloudflare:workers';
import { parseOp } from '#lib/ops.ts';
import { applyOpToDb } from '#lib/server/db.ts';
import { newSharedRecord, notifyDone } from '#lib/server/reminders.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const op = parseOp(await request.json().catch(() => null));
	if (!op) return Response.json({ error: 'Invalid op' }, { status: 400 });
	const logged = await newSharedRecord(locals.userId!, op);
	await applyOpToDb(locals.userId!, op);
	if (logged) waitUntil(notifyDone(locals.userId!, logged));
	return new Response(null, { status: 204 });
};
