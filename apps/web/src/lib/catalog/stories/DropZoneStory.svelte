<script lang="ts">
	import { DropZone, ResourceChip, type DragItem } from "@yard/shared/ui";

	let { label = "Drop to attach to this chat", refusal = "", over = false, standalone = false, disabled = false }: { label?: string; refusal?: string; over?: boolean; standalone?: boolean; disabled?: boolean } = $props();

	let dropped = $state<DragItem[]>([]);
</script>

<div class="flex w-full max-w-md flex-col gap-3">
	<ResourceChip class="self-start" ref={{ kind: "file", id: "openapi.yaml", label: "openapi.yaml" }} />
	{#if standalone}
		<DropZone {label} refusal={refusal || null} {over} {disabled} hint="Drop files, docs or projects here" ondropitems={(items) => (dropped = [...dropped, ...items])} />
	{:else}
		<DropZone {label} refusal={refusal || null} {over} {disabled} ondropitems={(items) => (dropped = [...dropped, ...items])}>
			<div class="rounded-control border border-line bg-surface p-3 text-small text-fg-muted">Message Opus, or @ another agent</div>
		</DropZone>
	{/if}
	{#if dropped.length}<span class="text-small text-fg-muted">Dropped: {dropped.map((item) => item.label).join(", ")}</span>{/if}
</div>
