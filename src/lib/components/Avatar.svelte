<script lang="ts">
	import { personColor } from '../people.ts';
	import type { Person, Share } from '../types.ts';

	let { share, person, size = 26 }: { share: Share; person: Person; size?: number } = $props();

	/** The initial everyone else sees too, even where the name is shown as "You". */
	const initial = $derived([...(share.people.find((p) => p.id === person.id) ?? person).name][0]?.toUpperCase());
</script>

<span
	class="avatar"
	style:width="{size}px"
	style:height="{size}px"
	style:font-size="{size * 0.46}px"
	style:background={personColor(share, person.id)}
	role="img"
	aria-label={person.name}
	title={person.name}>{initial}</span
>
