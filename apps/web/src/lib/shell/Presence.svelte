<script lang="ts">
	import { AvatarStack } from "@yard/shared/ui";

	/** Who else is here (plan F45, Pane's `.p-presence`): the people in the project, the ones on this page first. */
	interface Props {
		people: readonly { id: string; name: string; here?: boolean }[];
		max?: number;
	}

	let { people, max = 4 }: Props = $props();

	const sorted = $derived([...people].sort((a, b) => Number(!!b.here) - Number(!!a.here)));
	const names = $derived(sorted.map((p) => (p.here ? `${p.name} (on this page)` : p.name)).join(", "));
</script>

{#if sorted.length}
	<span class="p-presence" role="group" aria-label="Also here: {names}" title={names} data-shell="presence">
		<AvatarStack people={sorted.map((p) => ({ id: p.id, name: p.name }))} {max} size={22} />
	</span>
{/if}
