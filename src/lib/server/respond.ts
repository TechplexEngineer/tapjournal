/** 204 on success, otherwise a JSON error the app can show. */
export const done = (ok: boolean, error = "That isn't available any more.") =>
	ok ? new Response(null, { status: 204 }) : fail(404, error);

export const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function readBody(request: Request): Promise<Record<string, unknown>> {
	const body = await request.json().catch(() => null);
	return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
}

export const NAME_ERROR = "Enter a name (not an email address) so others know who you are.";
