<script lang="ts">
	import { ResourceChip, ResourceRow, Tag } from "@yard/shared/ui";
	import type { EntityKind, EntityRef } from "@yard/shared/entity";

	type Props = { as: "chip" | "row"; kind: string; label: string; size?: "sm" | "md"; removable?: boolean; state?: "default" | "changed" | "missing" | "loading"; depth?: number; selected?: boolean; current?: boolean; meta?: string; status?: string; expanded?: boolean; trailing?: boolean };
	let { as, kind, label, size, removable, state: chipState, depth, selected, current, meta, status, expanded, trailing }: Props = $props();

	const ref = $derived<EntityRef>({ kind: kind as EntityKind, id: `${kind}-1`, label });
	let open = $state(false);
	let opened = $state(0);
	$effect(() => {
		open = expanded ?? false;
	});
</script>

{#snippet tag()}<Tag>+34</Tag>{/snippet}

{#if as === "chip"}
	<ResourceChip {ref} {size} {removable} state={chipState} onopen={() => opened++} onremove={() => opened--} />
{:else}
	<div class="w-80">
		<ResourceRow {ref} {depth} {selected} {current} meta={meta || undefined} status={status ? { label: status, tone: "info" } : undefined} expanded={open} onopen={() => opened++} ontoggle={() => (open = !open)} trailing={trailing ? tag : undefined} />
	</div>
{/if}
