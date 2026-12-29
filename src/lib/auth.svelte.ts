import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/client';
import { magicLinkClient } from 'better-auth/client/plugins';
import { disablePush } from './push.ts';
import { store } from './store.svelte.ts';

const USER_KEY = 'tapjournal:user';

export interface AuthUser {
	id: string;
	email: string;
	/** Shown to people they share with. Starts out as their email, or empty. */
	name?: string;
}

export const authClient = createAuthClient({ plugins: [magicLinkClient(), passkeyClient()] });

/**
 * Who is signed in. The user is remembered on the device so the app still opens
 * offline; the server checks the session cookie on every request regardless.
 */
class Auth {
	user = $state<AuthUser | null>(null);
	/** False until we know whether to show the journal or the sign-in screen. */
	ready = $state(false);

	async init() {
		try {
			this.user = JSON.parse(localStorage.getItem(USER_KEY) ?? 'null');
		} catch {
			// Unreadable: treat as signed out until the server answers.
		}
		if (this.user) {
			store.open(this.user.id);
			this.ready = true;
		}
		store.onunauthorized = () => this.#set(null);
		await this.refresh();
		this.ready = true;
	}

	/** Asks the server who is signed in. Keeps the remembered user if it can't be reached. */
	async refresh() {
		// Resolves with an error for HTTP failures but throws when offline.
		const { data, error } = await authClient.getSession().catch((error) => ({ data: null, error }));
		if (!error) this.#set(data ? { id: data.user.id, email: data.user.email, name: data.user.name } : null);
	}

	/** The name others see, or '' if they haven't chosen one yet. */
	get publicName() {
		const name = this.user?.name ?? '';
		return name.includes('@') ? '' : name;
	}

	/** Returns an error message, or null once signed out. */
	async signOut(): Promise<string | null> {
		// Needs the session, so it comes first. Offline, signing out fails below anyway.
		await disablePush().catch(() => {});
		// The local copy may only go once the server has ended the session.
		const { error } = await authClient.signOut();
		if (error) return errorText(error);
		store.wipe();
		this.#set(null);
		return null;
	}

	#set(user: AuthUser | null) {
		if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
		else localStorage.removeItem(USER_KEY);
		if (user) store.open(user.id);
		else store.close();
		this.user = user;
	}
}

export const auth = new Auth();

export function errorText(error: { status?: number; code?: string; message?: string }): string {
	if (error.status === 429) return 'Too many attempts. Wait a minute and try again.';
	if (error.code === 'SESSION_NOT_FRESH') return 'For your security, sign out and back in before doing this.';
	if (!error.status) return "Couldn't reach the server. Check your connection and try again.";
	return error.message || 'Something went wrong. Please try again.';
}
