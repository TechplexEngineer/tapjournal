import { errorText } from './auth.svelte.ts';

/** Calls one of the app's own endpoints. Resolves with either `data` or a message to show as `error`. */
export async function api<T = undefined>(
	method: string,
	path: string,
	body?: unknown
): Promise<{ data: T; error: null } | { data: null; error: string }> {
	try {
		const res = await fetch(`/api/${path}`, {
			method,
			...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
		});
		const data: unknown = res.status === 204 ? undefined : await res.json().catch(() => undefined);
		if (res.ok) return { data: data as T, error: null };
		return { data: null, error: errorText({ status: res.status, message: (data as { error?: string })?.error }) };
	} catch {
		return { data: null, error: errorText({}) };
	}
}
