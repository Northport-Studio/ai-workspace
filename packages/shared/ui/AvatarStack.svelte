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
		class?: string;
	}

	let { people, max = 4, size = 22, class: klass = "" }: Props = $props();

	const shown = $derived(people.slice(0, max));
	const extra = $derived(Math.max(0, people.length - max));
</script>

<!-- Pane's overlapping avatars (.p-avatars): each one ringed in the surface colour; the rest as a count. -->
<div class={["p-avatars", klass]}>
	{#each shown as person (person.id)}
		<Avatar name={person.name} seed={person.id} {size} ring />
	{/each}
	{#if extra > 0}
		<span class="more" title="{extra} more">+{extra}</span>
	{/if}
</div>

<style>
	.more {
		align-self: center;
		margin-left: var(--s1);
		color: var(--text-2);
		font-size: var(--text-sm);
	}
</style>
