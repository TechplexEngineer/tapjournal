<script lang="ts">
	import { api } from '../api.ts';
	import { auth } from '../auth.svelte.ts';
	import { store } from '../store.svelte.ts';
	import type { Person, Share, TapButton } from '../types.ts';
	import Avatar from './Avatar.svelte';
	import Sheet from './Sheet.svelte';

	let { button, onclose }: { button: TapButton | null; onclose: () => void } = $props();

	const share = $derived(button ? store.shares.find((s) => s.rootId === button.id) : undefined);
	const people = $derived(share?.people.filter((p) => p.active) ?? []);

	let name = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);
	let invite = $state<string | null>(null);
	let copied = $state(false);

	$effect(() => {
		if (!button) return;
		name = auth.publicName;
		error = invite = null;
		copied = false;
	});

	/** Runs a request, then reloads the group. Returns whether it worked. */
	async function run(...request: Parameters<typeof api>): Promise<boolean> {
		busy = true;
		error = null;
		const res = await api(...request);
		error = res.error;
		if (!res.error) await store.sync();
		busy = false;
		return !res.error;
	}

	async function start(e: SubmitEvent) {
		e.preventDefault();
		if (await run('POST', 'shares', { buttonId: button!.id, name })) void auth.refresh();
	}

	async function createInvite(s: Share) {
		busy = true;
		copied = false;
		const res = await api<{ url: string }>('POST', `shares/${s.id}/invites`);
		busy = false;
		error = res.error;
		if (res.error !== null) return;
		invite = res.data.url;
		// Dismissing the share menu is fine: the link stays on screen to copy.
		if (navigator.share) await navigator.share({ title: `Join ${button!.name} on Tap Journal`, url: invite }).catch(() => {});
	}

	async function copy() {
		await navigator.clipboard.writeText(invite!);
		copied = true;
	}

	const remove = (s: Share, p: Person) =>
		confirm(`Remove ${p.name}? They lose access, but what they logged stays.`) && run('DELETE', `shares/${s.id}/people/${p.id}`);

	async function leave(s: Share) {
		if (!confirm(`Leave ${button!.name}? What you logged stays with the group.`)) return;
		if (await run('DELETE', `shares/${s.id}/people/${auth.user!.id}`)) onclose();
	}

	async function stop(s: Share) {
		if (!confirm(`Stop sharing ${button!.name}? Everyone else loses access. You keep it with all of its history.`)) return;
		if (await run('DELETE', `shares/${s.id}`)) onclose();
	}

	const setPrefs = (s: Share, prefs: Partial<Pick<Share, 'notifyDue' | 'notifyDone'>>) =>
		run('PATCH', `shares/${s.id}`, { notifyDue: s.notifyDue, notifyDone: s.notifyDone, ...prefs });
</script>

{#snippet toggle(label: string, hint: string, on: boolean, change: () => void)}
	<label class="d-flex align-items-center gap-2 py-2">
		<span class="flex-grow-1">{label}<span class="d-block small text-secondary">{hint}</span></span>
		<span class="form-check form-switch fs-4 mb-0">
			<input class="form-check-input" type="checkbox" role="switch" checked={on} disabled={busy} onclick={(e) => (e.preventDefault(), change())} />
		</span>
	</label>
{/snippet}

<Sheet open={!!button} {onclose} title="Share {button?.name}" subtitle={share ? undefined : 'Its buttons and their history'}>
	{#if error}<div class="alert alert-danger rounded-4" role="alert">{error}</div>{/if}

	{#if !share}
		<p class="text-secondary">
			Everyone in the group can tap these buttons, add new ones and see who did what. Your other buttons stay private.
		</p>
		<form onsubmit={start}>
			<label class="form-label fw-semibold" for="share-name">Your name</label>
			<input id="share-name" class="form-control form-control-lg rounded-pill" maxlength="30" autocomplete="given-name" required bind:value={name} />
			<div class="form-text ps-2">How the others will see you.</div>
			<button class="btn btn-dark btn-lg w-100 rounded-pill mt-4" disabled={busy || !name.trim()}>Share this group</button>
		</form>
	{:else}
		{#if share.mine}
			{#if invite}
				<div class="input-group input-group-lg">
					<input class="form-control" readonly aria-label="Invite link" value={invite} onfocus={(e) => e.currentTarget.select()} />
					<button class="btn btn-dark" onclick={copy}>{copied ? 'Copied' : 'Copy'}</button>
				</div>
				<div class="form-text text-center mb-3">
					Works for one person and expires in 7 days.
					<button class="btn btn-link btn-sm p-0 align-baseline" disabled={busy} onclick={() => createInvite(share)}>Make another</button>
				</div>
			{:else}
				<button class="btn btn-dark btn-lg w-100 rounded-pill mb-3" disabled={busy} onclick={() => createInvite(share)}>
					<i class="bi bi-link-45deg"></i> Create an invite link
				</button>
			{/if}
		{/if}

		<h2 class="h6 fw-semibold">People</h2>
		{#each people as p (p.id)}
			<div class="d-flex align-items-center gap-3 py-2">
				<Avatar {share} person={p} size={38} />
				<span class="flex-grow-1 min-w-0">
					<span class="fw-semibold d-block text-truncate">{p.name}{store.isMe(p.id) ? ' (you)' : ''}</span>
					<span class="small text-secondary">{p.owner ? 'Owner' : 'Can log and edit'}</span>
				</span>
				{#if share.mine && !p.owner}
					<button class="btn btn-outline-danger rounded-pill" disabled={busy} aria-label="Remove {p.name}" onclick={() => remove(share, p)}>Remove</button>
				{/if}
			</div>
		{/each}

		<h2 class="h6 fw-semibold mt-3">Notify me when</h2>
		{@render toggle('Something is due', 'At 6 PM on the day', share.notifyDue, () => setPrefs(share, { notifyDue: !share.notifyDue }))}
		{@render toggle('Someone finishes something', 'As soon as they log it', share.notifyDone, () => setPrefs(share, { notifyDone: !share.notifyDone }))}

		<button class="btn btn-link text-danger text-decoration-none w-100 mt-3" disabled={busy} onclick={() => (share.mine ? stop(share) : leave(share))}>
			{share.mine ? 'Stop sharing' : 'Leave group'}
		</button>
	{/if}
</Sheet>
