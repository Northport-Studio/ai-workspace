<script lang="ts">
	import { PickerBar } from "@yard/shared/ui";
	let { placeholder = "Search by name", count = 2 }: { placeholder?: string; count?: number } = $props();
	let query = $state("");
	let onlySelected = $state(false);
</script>

<PickerBar {query} {placeholder} {onlySelected} {count} oninput={(value) => (query = value)} ontoggle={() => (onlySelected = !onlySelected)} />
