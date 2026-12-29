import { done, fail, NAME_ERROR, readBody } from '#lib/server/respond.ts';
import { acceptInvite, parseName, previewInvite } from '#lib/server/shares.ts';
import type { RequestHandler } from './$types';

const EXPIRED = 'This invite has expired or was already used. Ask for a new link.';

export const GET: RequestHandler = async ({ params, locals }) => {
	const invite = await previewInvite(locals.userId!, params.token);
	return invite ? Response.json(invite, { headers: { 'cache-control': 'no-store' } }) : fail(404, EXPIRED);
};

export const POST: RequestHandler = async ({ params, request, locals }) => {
	const name = parseName((await readBody(request)).name);
	if (!name) return fail(400, NAME_ERROR);
	return done(await acceptInvite(locals.userId!, params.token, name), EXPIRED);
};
