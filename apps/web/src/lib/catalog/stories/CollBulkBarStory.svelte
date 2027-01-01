<script lang="ts">
	import { BulkBar, type BulkAction } from "@yard/shared/ui";

	let { count = 3, placement = "inline", danger = true, busy = false }: { count?: number; placement?: "inline" | "float"; danger?: boolean; busy?: boolean } = $props();

	const actions = $derived<BulkAction[]>([
		{ id: "archive", label: "Archive", icon: "archive", disabled: busy },
		{ id: "label", label: "Label", icon: "tag", disabled: busy },
		...(danger ? [{ id: "delete", label: "Delete", icon: "trash-2", danger: true, disabled: busy } satisfies BulkAction] : []),
	]);
</script>

<!-- The float bar sits at the bottom centre of its positioned parent. -->
<div class="relative w-full" style:min-height={placement === "float" ? "120px" : undefined}>
	<BulkBar {count} {placement} {actions} text={count === 1 ? "1 issue selected" : `${count} issues selected`} onaction={() => {}} onclear={() => {}} />
</div>
