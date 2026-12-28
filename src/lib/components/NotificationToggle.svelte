<script lang="ts">
	import { onMount } from 'svelte';
	import { disablePush, enablePush, pushState, type PushState } from '../push.ts';

	let { class: className = '' }: { class?: string } = $props();

	let status = $state<PushState>('off');
	let busy = $state(false);
	let error = $state('');

	onMount(() => void pushState().then((s) => (status = s)));

	const HINTS: Record<PushState, string> = {
		on: 'Reminders and updates come to this device',
		off: 'Get reminders on this device',
		blocked: "Blocked. Allow them in your browser's site settings",
		'needs-install': 'Add Tap Journal to your Home Screen first, then open it from there',
		unavailable: "This browser can't receive them"
	};

	async function toggle() {
		busy = true;
		error = '';
		try {
			if (status === 'on') {
				await disablePush();
				status = await pushState();
			} else {
				status = await enablePush();
			}
		} catch {
			error = "Couldn't change notifications. Check your connection and try again.";
		} finally {
			busy = false;
		}
	}
</script>

<label class="{className} d-flex align-items-center gap-2">
	<span class="flex-grow-1">
		Notifications
		<span class="d-block small text-secondary">{HINTS[status]}</span>
		{#if error}<span class="d-block small text-danger">{error}</span>{/if}
	</span>
	{#if status === 'on' || status === 'off'}
		<span class="form-check form-switch fs-4 mb-0">
			<input class="form-check-input" type="checkbox" role="switch" checked={status === 'on'} disabled={busy} onclick={(e) => (e.preventDefault(), toggle())} />
		</span>
	{/if}
</label>
