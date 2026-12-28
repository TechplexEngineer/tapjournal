import { loadJournal } from '#lib/server/db.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	return Response.json(await loadJournal(locals.userId!), { headers: { 'cache-control': 'no-store' } });
};
