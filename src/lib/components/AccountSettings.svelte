<script lang="ts">
	import { onMount } from 'svelte';
	import { auth, authClient, errorText } from '#lib/auth.svelte.ts';
	import { store } from '#lib/store.svelte.ts';

	interface PasskeyInfo {
		id: string;
		name?: string;
		createdAt: Date;
	}

	let passkeys = $state<PasskeyInfo[]>([]);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let busy = $state(false);

	const supported = typeof PublicKeyCredential !== 'undefined';

	async function loadPasskeys() {
		const { data } = await authClient.$fetch<PasskeyInfo[]>('/passkey/list-user-passkeys', { method: 'GET' });
		if (data) passkeys = data;
	}

	onMount(() => void loadPasskeys().catch(() => {}));

	async function run(action: () => Promise<string | null | void>) {
		busy = true;
		error = notice = null;
		try {
			error = (await action()) ?? null;
		} catch {
			error = errorText({});
		} finally {
			busy = false;
		}
	}

	const addPasskey = () =>
		run(async () => {
			const name = prompt('Name this passkey, e.g. "My phone"', 'My passkey')?.trim();
			if (!name) return;
			const res = await authClient.passkey.addPasskey({ name });
			if (res.error) return errorText(res.error);
			await loadPasskeys();
		});

	const removePasskey = (p: PasskeyInfo) =>
		run(async () => {
			if (!confirm(`Remove the passkey "${p.name || 'Passkey'}"? You won't be able to sign in with it any more.`)) return;
			const res = await authClient.passkey.deletePasskey({ id: p.id });
			if (res.error) return errorText(res.error);
			await loadPasskeys();
		});

	const changeName = () =>
		run(async () => {
			const name = prompt('Name shown to people you share with', auth.publicName)?.trim().slice(0, 30);
			if (!name) return;
			if (name.includes('@')) return 'Use a name rather than an email address.';
			const res = await authClient.updateUser({ name });
			if (res.error) return errorText(res.error);
			await auth.refresh();
			void store.sync();
		});

	const emailPasswordLink = () =>
		run(async () => {
			const email = auth.user!.email;
			const res = await authClient.requestPasswordReset({ email, redirectTo: '/reset-password' });
			if (res.error) return errorText(res.error);
			notice = `Check ${email} for a link to choose a password.`;
		});

	const signOut = () =>
		run(async () => {
			const unsent = store.outbox.length;
			if (unsent && !confirm(`${unsent} change(s) haven't synced and will be lost. Sign out anyway?`)) return;
			return auth.signOut();
		});
</script>

<h2 class="h6 text-secondary text-uppercase small fw-bold">Account</h2>
{#if error}<div class="alert alert-danger rounded-4" role="alert">{error}</div>{/if}
{#if notice}<div class="alert alert-success rounded-4" role="status">{notice}</div>{/if}
<div class="list-group mb-4 rounded-4">
	<div class="list-group-item text-truncate"><i class="bi bi-person-circle me-2"></i> {auth.user?.email}</div>
	<button class="list-group-item list-group-item-action d-flex" disabled={busy} onclick={changeName}>
		<i class="bi bi-person-badge me-2"></i>
		<span class="flex-grow-1">Your name</span>
		<span class="text-secondary text-truncate">{auth.publicName || 'Not set'}</span>
	</button>
	{#each passkeys as p (p.id)}
		<div class="list-group-item d-flex align-items-center gap-2">
			<i class="bi bi-fingerprint"></i>
			<span class="flex-grow-1 text-truncate">
				{p.name || 'Passkey'}
				<span class="d-block small text-secondary">Added {new Date(p.createdAt).toLocaleDateString()}</span>
			</span>
			<button class="btn btn-sm btn-outline-danger rounded-pill" disabled={busy} aria-label="Remove {p.name || 'passkey'}" onclick={() => removePasskey(p)}>Remove</button>
		</div>
	{/each}
	{#if supported}
		<button class="list-group-item list-group-item-action" disabled={busy} onclick={addPasskey}>
			<i class="bi bi-plus-circle me-2"></i> Add a passkey
		</button>
	{/if}
	<button class="list-group-item list-group-item-action" disabled={busy} onclick={emailPasswordLink}>
		<i class="bi bi-key me-2"></i> Set or change password
	</button>
	<button class="list-group-item list-group-item-action" disabled={busy} onclick={signOut}>
		<i class="bi bi-box-arrow-right me-2"></i> Sign out
	</button>
</div>
