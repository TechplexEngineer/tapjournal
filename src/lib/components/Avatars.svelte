<script lang="ts">
	import type { Share } from '../types.ts';
	import Avatar from './Avatar.svelte';

	let { share }: { share: Share } = $props();

	const MAX = 4;
	const people = $derived(share.people.filter((p) => p.active));
</script>

<span class="avatars">
	{#each people.slice(0, MAX) as person (person.id)}<Avatar {share} {person} size={30} />{/each}
	{#if people.length > MAX}<span class="small ms-1">+{people.length - MAX}</span>{/if}
</span>
