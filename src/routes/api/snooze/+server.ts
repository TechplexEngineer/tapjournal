import { snooze } from '#lib/server/reminders.ts';
import { done, readBody } from '#lib/server/respond.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const { buttonId } = await readBody(request);
	return done(typeof buttonId === 'string' && (await snooze(locals.userId!, buttonId)));
};
