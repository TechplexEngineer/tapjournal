import { done } from '#lib/server/respond.ts';
import { createInvite } from '#lib/server/shares.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals, url }) => {
	const token = await createInvite(locals.userId!, params.id);
	return token ? Response.json({ url: `${url.origin}/join/${token}` }) : done(false);
};
