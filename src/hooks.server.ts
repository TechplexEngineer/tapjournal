import type { Handle } from '@sveltejs/kit/hooks';
import { createAuth } from '#lib/server/auth.ts';

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname, origin } = event.url;
	if (!pathname.startsWith('/api/')) return resolve(event);

	const auth = createAuth(origin);
	if (pathname.startsWith('/api/auth/')) return auth.handler(event.request);

	// Everything else under /api/ is the journal and needs a session.
	const session = await auth.api.getSession({ headers: event.request.headers });
	if (!session) return Response.json({ error: 'Not signed in' }, { status: 401 });
	event.locals.userId = session.user.id;
	return resolve(event);
};
