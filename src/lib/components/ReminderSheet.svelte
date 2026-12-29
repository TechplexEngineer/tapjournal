<script lang="ts">
	import { untrack } from 'svelte';
	import { dayOf, describeReminder, dueLabel, ordinal, WEEKDAYS } from '../reminder.ts';
	import { store } from '../store.svelte.ts';
	import type { Reminder, TapButton } from '../types.ts';
	import NotificationToggle from './NotificationToggle.svelte';
	import Sheet from './Sheet.svelte';

	let { button, onclose }: { button: TapButton | null; onclose: () => void } = $props();

	type Repeat = 'off' | 'weekly' | 'monthly' | 'custom';
	const REPEATS: { key: Repeat; label: string }[] = [
		{ key: 'off', label: 'Off' },
		{ key: 'weekly', label: 'Weekly' },
		{ key: 'monthly', label: 'Monthly' },
		{ key: 'custom', label: 'Custom' }
	];

	let repeat = $state<Repeat>('monthly');
	let every = $state<number | null>(2);
	let customUnit = $state<Reminder['unit']>('week');
	let mode = $state<Reminder['mode']>('after');
	let weekday = $state(0);
	let date = $state(1);
	let onlyMe = $state(false);
	let nudge = $state(true);

	const share = $derived(button ? store.shareFor(button.id) : undefined);

	$effect(() => {
		if (!button) return;
		untrack(() => {
			const r = button.reminder;
			const today = new Date();
			repeat = !r ? 'monthly' : r.every > 1 || r.unit === 'day' ? 'custom' : r.unit === 'week' ? 'weekly' : 'monthly';
			every = r && r.every > 1 ? r.every : 2;
			customUnit = r?.unit ?? 'week';
			mode = r?.mode ?? 'after';
			weekday = r?.unit === 'week' ? r.day : today.getDay();
			date = r?.unit === 'month' ? r.day : today.getDate();
			onlyMe = !!r?.only && store.isMe(r.only);
			nudge = r?.nudge ?? true;
		});
	});

	const unit = $derived(repeat === 'weekly' ? 'week' : repeat === 'monthly' ? 'month' : customUnit);
	const valid = $derived(repeat !== 'custom' || (Number.isInteger(every) && every! >= 1 && every! <= 365));

	const reminder = $derived.by((): Reminder | null => {
		if (repeat === 'off' || !valid) return null;
		const next: Reminder = {
			every: repeat === 'custom' ? every! : 1,
			unit,
			mode: unit === 'day' ? 'after' : mode,
			day: unit === 'month' ? date : weekday,
			start: Date.now(),
			tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
			only: null,
			nudge
		};
		// Keep the schedule's starting point unless the schedule itself changes.
		const old = button?.reminder;
		const same = old && (['every', 'unit', 'mode', 'day'] as const).every((k) => old[k] === next[k]);
		return same ? { ...next, start: old.start, tz: old.tz } : next;
	});

	const preview = $derived.by(() => {
		if (!button || !reminder) return '';
		const now = Date.now();
		const status = store.dueFor({ ...button, reminder }, now)!;
		const late = status.due <= dayOf(now, reminder.tz);
		return `${describeReminder(reminder)}. ${dueLabel(status)}${late ? '' : ', with a reminder at 6 PM'}.`;
	});

	const interval = $derived(
		repeat === 'custom' ? `${every ?? '…'} ${unit}${every === 1 ? '' : 's'}` : `A ${unit}`
	);

	function save() {
		if (!button || !valid) return;
		store.setReminder(button.id, reminder, onlyMe);
		onclose();
	}
</script>

<Sheet open={!!button} {onclose} title="Reminder" subtitle={button?.name}>
	<div class="fw-semibold mb-2">Repeat</div>
	<div class="segmented mb-3">
		{#each REPEATS as r (r.key)}
			<button type="button" class:active={repeat === r.key} aria-pressed={repeat === r.key} onclick={() => (repeat = r.key)}>{r.label}</button>
		{/each}
	</div>

	{#if repeat !== 'off'}
		{#if repeat === 'custom'}
			<div class="d-flex align-items-center gap-2 mb-3">
				<label for="rem-every">Every</label>
				<input id="rem-every" type="number" inputmode="numeric" min="1" max="365" class="form-control" style="width: 6rem" bind:value={every} />
				<select class="form-select" aria-label="Unit" bind:value={customUnit}>
					<option value="day">days</option>
					<option value="week">weeks</option>
					<option value="month">months</option>
				</select>
			</div>
		{/if}

		{#if unit !== 'day'}
			<div class="fw-semibold mb-2">Next one is due</div>
			<label class="choice mb-2">
				<input type="radio" class="form-check-input" name="rem-mode" value="after" bind:group={mode} />
				<span>
					<span class="fw-semibold">{interval} after it was last done</span>
					<span class="d-block small text-secondary">Doing it early or late moves the date</span>
				</span>
			</label>
			<label class="choice mb-2">
				<input type="radio" class="form-check-input" name="rem-mode" value="fixed" bind:group={mode} />
				<span>
					<span class="fw-semibold">On a fixed day</span>
					<span class="d-block small text-secondary">Doing it early counts for the next one</span>
				</span>
			</label>
			{#if mode === 'fixed'}
				{#if unit === 'week'}
					<select class="form-select form-select-lg" aria-label="Day of the week" bind:value={weekday}>
						{#each WEEKDAYS as name, i (i)}<option value={i}>{name}</option>{/each}
					</select>
				{:else}
					<select class="form-select form-select-lg" aria-label="Day of the month" bind:value={date}>
						{#each { length: 31 }, i}<option value={i + 1}>The {ordinal(i + 1)}</option>{/each}
					</select>
					{#if date > 28}<div class="form-text">Uses the last day in shorter months.</div>{/if}
				{/if}
			{/if}
		{/if}

		{#if share}
			<div class="fw-semibold mt-4 mb-2">Remind</div>
			<div class="segmented">
				<button type="button" class:active={!onlyMe} aria-pressed={!onlyMe} onclick={() => (onlyMe = false)}>Everyone</button>
				<button type="button" class:active={onlyMe} aria-pressed={onlyMe} onclick={() => (onlyMe = true)}>Only me</button>
			</div>
		{/if}

		<label class="d-flex align-items-center gap-2 mt-3">
			<span class="flex-grow-1">
				Keep nudging while overdue
				<span class="d-block small text-secondary">Once a day until it's done</span>
			</span>
			<span class="form-check form-switch fs-4 mb-0"><input class="form-check-input" type="checkbox" role="switch" bind:checked={nudge} /></span>
		</label>
		<NotificationToggle class="mt-2" />
		{#if preview}<div class="text-secondary mt-3"><i class="bi bi-bell me-1"></i> {preview}</div>{/if}
	{/if}

	<button class="btn btn-dark btn-lg w-100 rounded-4 mt-4" disabled={!valid} onclick={save}>Save</button>
</Sheet>
