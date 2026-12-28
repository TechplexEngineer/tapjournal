import { done } from '#lib/server/respond.ts';
import { removePerson } from '#lib/server/shares.ts';
import type { RequestHandler } from './$types';

export const DELETE: RequestHandler = async ({ params, locals }) =>
	done(await removePerson(locals.userId!, params.id, params.person));
