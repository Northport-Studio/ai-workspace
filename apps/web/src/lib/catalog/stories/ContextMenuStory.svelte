<script lang="ts">
	import { ContextMenu, type ContextMenuItem } from "@yard/shared/ui";

	let { headings = true, danger = true, disabled = false }: { headings?: boolean; danger?: boolean; disabled?: boolean } = $props();

	let picked = $state(""); // ui-state: the last chosen action, shown under the target

	const items = $derived<ContextMenuItem[]>([
		...(headings ? ([{ id: "h-file", label: "spec.md", heading: true }] satisfies ContextMenuItem[]) : []),
		{ id: "open", label: "Open", icon: "file-text", shortcut: "↵" },
		{ id: "rename", label: "Rename", icon: "pencil", shortcut: "F2", disabled },
		{ id: "copy-path", label: "Copy path", icon: "copy", meta: "relative" },
		{ id: "pin", label: "Pinned", checked: true },
		{ id: "sep", separator: true },
		...(danger ? ([{ id: "delete", label: "Delete…", icon: "trash-2", danger: true }] satisfies ContextMenuItem[]) : []),
	]);
</script>

<!-- Right click, Shift+F10 or the Menu key on the focused row opens a Pane .p-menu.p-ctx at the pointer (or under the row). -->
<div class="flex flex-col gap-2 p-6">
	<ContextMenu {items} label="File actions" onselect={(id) => (picked = id)}>
		<button type="button" class="p-mi w-[280px] border border-dashed border-line px-3 py-3 text-left">spec.md: right click, or focus and press Shift+F10</button>
	</ContextMenu>
	<p class="p-mi-meta">{picked ? `Chose: ${picked}` : "Nothing chosen yet"}</p>
</div>
