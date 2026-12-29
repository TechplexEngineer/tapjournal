import { done, readBody } from '#lib/server/respond.ts';
import { deleteShare, setNotifications } from '#lib/server/shares.ts';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ params, request, locals }) => {
	const body = await readBody(request);
	return done(await setNotifications(locals.userId!, params.id, body.notifyDue === true, body.notifyDone === true));
};

export const DELETE: RequestHandler = async ({ params, locals }) => done(await deleteShare(locals.userId!, params.id));
