<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { api } from '#lib/api.ts';
	import { auth } from '#lib/auth.svelte.ts';
	import { describeReminder } from '#lib/reminder.ts';
	import type { InvitePreview } from '#lib/server/shares.ts';
	import { store } from '#lib/store.svelte.ts';
	import { shades } from '#lib/theme.ts';

	const path = `invites/${page.params.token}`;

	let invite = $state<InvitePreview | null>(null);
	let name = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	onMount(async () => {
		const res = await api<InvitePreview>('GET', path);
		error = res.error;
		invite = res.data;
		name = invite?.name ?? '';
	});

	async function join(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		const res = await api('POST', path, { name });
		error = res.error;
		if (!res.error) {
			void auth.refresh();
			await store.sync();
			await goto('/', { replaceState: true });
		}
		busy = false;
	}
</script>

<div class="auth-card">
	{#if invite}
		<h1 class="page-title text-center">{invite.from} invited you to {invite.group}</h1>
		<p class="text-secondary text-center mt-2 mb-4">Log things together and see who did what. Your other buttons stay private.</p>
		{#if invite.buttons.length}
			<div class="surface px-3 py-1 mb-4">
				{#each invite.buttons as b (b.id)}
					<div class="d-flex align-items-center gap-3 py-2">
						<span class="color-dot" style:background={shades(b.color).base}></span>
						<span class="min-w-0">
							<span class="d-block text-truncate">{b.name}</span>
							{#if b.reminder}<span class="small text-secondary">{describeReminder(b.reminder)}</span>{/if}
						</span>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
	{#if error}<div class="alert alert-danger rounded-4" role="alert">{error}</div>{/if}
	{#if invite?.joined}
		<div class="alert alert-success rounded-4">You're already in this group.</div>
		<a class="btn btn-dark btn-lg w-100 rounded-pill" href="/">Open Tap Journal</a>
	{:else if invite}
		<form onsubmit={join}>
			<label class="form-label fw-semibold" for="join-name">Your name</label>
			<input id="join-name" class="form-control form-control-lg rounded-pill" maxlength="30" autocomplete="given-name" required bind:value={name} />
			<div class="form-text ps-2">How the others will see you.</div>
			<button class="btn btn-dark btn-lg w-100 rounded-pill mt-4" disabled={busy || !name.trim()}>Join {invite.group}</button>
		</form>
	{/if}
	{#if (error && !invite) || (invite && !invite.joined)}
		<a class="btn btn-link w-100 mt-2 text-secondary text-decoration-none" href="/">{invite ? 'Not now' : 'Back to Tap Journal'}</a>
	{/if}
</div>
