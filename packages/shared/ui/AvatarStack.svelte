<script lang="ts">
	import Avatar from "./Avatar.svelte";

	interface Person {
		id: string;
		name: string;
	}

	interface Props {
		people: Person[];
		max?: number;
		size?: number;
	}

	let { people, max = 4, size = 22 }: Props = $props();

	const shown = $derived(people.slice(0, max));
	const extra = $derived(Math.max(0, people.length - max));
</script>

<div class="flex items-center">
	{#each shown as person, i (person.id)}
		<span style={i > 0 ? "margin-left:-6px" : ""}><Avatar name={person.name} seed={person.id} {size} ring /></span>
	{/each}
	{#if extra > 0}
		<span class="ml-1 text-small text-fg-muted" title="{extra} more">+{extra}</span>
	{/if}
</div>
