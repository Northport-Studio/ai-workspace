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
			<div class="rounded-(--r-2) border border-line bg-(--panel) p-3 text-(length:--text-sm)/(--lh) text-(--text-2)">Message Opus, or @ another agent</div>
		</DropZone>
	{/if}
	{#if dropped.length}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Dropped: {dropped.map((item) => item.label).join(", ")}</span>{/if}
</div>
