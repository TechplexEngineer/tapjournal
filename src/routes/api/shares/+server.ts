import { done, fail, NAME_ERROR, readBody } from '#lib/server/respond.ts';
import { createShare, parseName } from '#lib/server/shares.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await readBody(request);
	const name = parseName(body.name);
	if (!name) return fail(400, NAME_ERROR);
	return done(typeof body.buttonId === 'string' && (await createShare(locals.userId!, body.buttonId, name)));
};
