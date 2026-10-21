<script lang="ts">
	import { PickerChips, type PickerChip } from "@yard/shared/ui";
	let { count = 3, empty = "Nothing selected yet. Tick items in a list, or click blocks on a canvas." }: { count?: number; empty?: string } = $props();
	const ALL: PickerChip[] = [
		{ id: "a", title: "Open questions", kind: "Note", pinned: true },
		{ id: "b", title: "BulkActionBar.tsx", kind: "Code" },
		{ id: "c", title: "northport/atlas", kind: "Repository" },
		{ id: "d", title: "Support thread #4471", kind: "Link" },
	];
	let removed = $state<string[]>([]);
	const chips = $derived(ALL.slice(0, count).filter((chip) => !removed.includes(chip.id)));
</script>

<PickerChips {chips} {empty} onremove={(id) => (removed = [...removed, id])} />
