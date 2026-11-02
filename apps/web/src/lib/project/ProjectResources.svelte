<script lang="ts">
	/* Docs and Sheet: what the project has of them, each a reference that opens in its own tab and drags. */
	import { EmptyState, ResourceRow } from "@yard/shared/ui";
	import type { EntityRef } from "@yard/shared/entity";

	interface Props {
		kind: "doc" | "canvas";
		items: { id: string; title: string; href: string | null }[];
	}

	let { kind, items }: Props = $props();
	const refOf = (item: { id: string; title: string }): EntityRef => ({ kind, id: item.id, label: item.title });
</script>

<div class="flex min-w-0 flex-col gap-1 p-5 max-sm:p-4" data-project-resources={kind}>
	{#each items as item (item.id)}
		<ResourceRow ref={refOf(item)} href={item.href ?? undefined} />
	{:else}
		<EmptyState title="Nothing here">Nothing of this kind is attached to the project.</EmptyState>
	{/each}
</div>
