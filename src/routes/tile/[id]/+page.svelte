<script lang="ts">
	import { page } from '$app/state';
	import Avatar from '#lib/components/Avatar.svelte';
	import ReminderSheet from '#lib/components/ReminderSheet.svelte';
	import { formatDate, formatTime } from '#lib/date.ts';
	import { useNow } from '#lib/now.svelte.ts';
	import { personColor } from '#lib/people.ts';
	import { describeReminder, dueLabel } from '#lib/reminder.ts';
	import { store } from '#lib/store.svelte.ts';
	import { gradient, textOn } from '#lib/theme.ts';
	import { labelOf } from '#lib/tree.ts';
	import type { Person, TapRecord } from '#lib/types.ts';

	const now = useNow();
	const PAGE = 50;

	const button = $derived(store.byId.get(page.params.id!));
	const share = $derived(button && store.shareFor(button.id));
	const due = $derived(button && store.dueFor(button, now.current));
	const records = $derived((store.recordsByButton.get(page.params.id!) ?? []).toSorted((a, b) => b.timestamp - a.timestamp));

	/** Current members, plus anyone else who shows up in the history. */
	const counts = $derived.by(() => {
		if (!share) return [];
		const rows = new Map<string, { person: Person; count: number }>();
		for (const person of share.people) {
			if (person.active) rows.set(person.id, { person: store.isMe(person.id) ? { ...person, name: 'You' } : person, count: 0 });
		}
		for (const r of records) {
			const person = store.personFor(share, r);
			const row = rows.get(person.id) ?? { person, count: 0 };
			row.count++;
			rows.set(person.id, row);
		}
		return [...rows.values()].sort((a, b) => b.count - a.count);
	});
	const most = $derived(Math.max(1, ...counts.map((c) => c.count)));

	let shown = $state(PAGE);
	let reminding = $state(false);
	/** Just logged here, so the button turns into an undo. */
	let logged = $state<string | null>(null);

	function log() {
		logged = store.tap(button!.id);
		navigator.vibrate?.(15);
	}

	function undo() {
		store.deleteRecords([logged!]);
		logged = null;
	}

	function remove(r: TapRecord) {
		if (!confirm(`Delete this record from ${formatDate(r.timestamp)}?`)) return;
		store.deleteRecords([r.id]);
		if (r.id === logged) logged = null;
	}
</script>

{#if button}
	<header class="d-flex align-items-center gap-2 mb-3">
		<button class="btn btn-link text-dark p-0 me-1 fs-3" aria-label="Back" onclick={() => history.back()}>
			<i class="bi bi-chevron-left"></i>
		</button>
		<div class="flex-grow-1 min-w-0">
			{#if button.parentId}<div class="small text-secondary text-truncate">{labelOf(store.byId, button.parentId)}</div>{/if}
			<h1 class="page-title text-truncate">{button.name}</h1>
		</div>
		<button class="btn-circle flex-shrink-0" aria-label="Reminder" onclick={() => (reminding = true)}>
			<i class="bi {button.reminder ? 'bi-bell-fill' : 'bi-bell'}"></i>
		</button>
	</header>

	<div class="rounded-5 p-4 mb-4" style:background={gradient(button.color)} style:color={textOn(button.color)}>
		<div class="fs-3 fw-bold lh-sm">{due ? dueLabel(due) : 'No reminder set'}</div>
		{#if button.reminder}<div>{describeReminder(button.reminder)}</div>{/if}
		{#if logged}
			<button class="btn btn-light btn-lg w-100 rounded-pill mt-3" onclick={undo}><i class="bi bi-arrow-counterclockwise"></i> Logged. Undo</button>
		{:else}
			<button class="btn btn-light btn-lg w-100 rounded-pill fw-bold mt-3" onclick={log}>I did this</button>
		{/if}
	</div>

	{#if share}
		<h2 class="h6 fw-semibold">Who's done it</h2>
		<div class="surface p-3 mb-4 d-grid gap-2">
			{#each counts as { person, count } (person.id)}
				<div class="d-flex align-items-center gap-2">
					<span class="text-truncate" style="width: 5.5rem">{person.name}</span>
					<span class="flex-grow-1">
						<span class="d-block rounded-pill" style:height="12px" style:width="{(100 * count) / most}%" style:background={personColor(share, person.id)}></span>
					</span>
					<strong>{count}</strong>
				</div>
			{/each}
		</div>
	{/if}

	<h2 class="h6 fw-semibold">History</h2>
	<div class="surface px-3 py-1">
		{#each records.slice(0, shown) as r (r.id)}
			<div class="d-flex align-items-center gap-3 py-2">
				{#if share}
					{@const person = store.personFor(share, r)}
					<Avatar {share} {person} size={28} />
					<span class="flex-grow-1 min-w-0 text-truncate">{person.name}</span>
				{/if}
				<span class="text-secondary" class:flex-grow-1={!share}>{formatDate(r.timestamp)}, {formatTime(r.timestamp)}</span>
				<button class="btn btn-sm btn-link text-secondary" class:invisible={!store.canDeleteRecord(r)} aria-label="Delete record" onclick={() => remove(r)}>
					<i class="bi bi-x-lg"></i>
				</button>
			</div>
		{:else}
			<p class="text-secondary text-center my-3">Not done yet.</p>
		{/each}
		{#if records.length > shown}
			<button class="btn btn-link w-100" onclick={() => (shown += PAGE)}>Show more</button>
		{/if}
	</div>

	<ReminderSheet button={reminding ? button : null} onclose={() => (reminding = false)} />
{:else}
	<p class="text-secondary text-center py-5">This button isn't here any more. <a href="/">Back to home</a></p>
{/if}
