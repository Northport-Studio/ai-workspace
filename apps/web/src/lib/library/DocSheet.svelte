<script lang="ts" module>
	import type { IconName } from "@yard/shared/ui";

	/** What the phone's ⋯ sheet on a doc offers (design §2.2, `#sh-doc`). */
	export type DocSheetId = "start" | "share" | "history" | "files" | "export" | "settings" | "trash";

	export const DOC_SHEET: readonly { id: DocSheetId; label: string; icon: IconName; danger?: boolean }[] = [
		{ id: "start", label: "Start work", icon: "play" },
		{ id: "share", label: "Share", icon: "users" },
		{ id: "history", label: "Version history", icon: "history" },
		{ id: "files", label: "Show in Files", icon: "folder" },
		{ id: "export", label: "Export", icon: "download" },
		{ id: "settings", label: "Doc settings", icon: "settings" },
		{ id: "trash", label: "Delete", icon: "trash-2", danger: true },
	];
</script>

<script lang="ts">
	/*
	 * A doc's ⋯ on a phone (plan A35): a sheet from the bottom edge with what the desktop head and its menu hold. The
	 * page decides what each row does; rows it does not offer are left out.
	 */
	import { BottomSheet, Icon } from "@yard/shared/ui";

	interface Props {
		title: string;
		offered: readonly DocSheetId[];
		onselect: (id: DocSheetId) => void;
		onclose: () => void;
		/** Drawn in its parent's box (the design system's phone frame). */
		inline?: boolean;
	}

	let { title, offered, onselect, onclose, inline = false }: Props = $props();
	const rows = $derived(DOC_SHEET.filter((row) => offered.includes(row.id)));
</script>

<BottomSheet id="sh-doc" label={`${title}: more`} {title} {onclose} {inline}>
	<div role="menu" aria-label="Doc">
		{#each rows as row (row.id)}
			{#if row.danger}<div class="p-msep" role="separator"></div>{/if}
			<button type="button" role="menuitem" class={["p-mi", { danger: row.danger }]} data-doc-sheet={row.id} onclick={() => onselect(row.id)}>
				<Icon name={row.icon} class="p-i" />{row.label}
			</button>
		{/each}
	</div>
</BottomSheet>

<style>
	.p-mi {
		width: 100%;
		background: none;
		border: 0;
		text-align: left;
	}
</style>
