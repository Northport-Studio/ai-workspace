<script lang="ts">
	/* What can be done to the rows picked in the sidebar's trees: give them to the chat, delete them, or let them go. */
	import { Button } from "@yard/shared/ui";

	interface Props {
		count: number;
		/** Why Delete is off (read-only, a reference clone); null when it is on. */
		deleteBlocked: string | null;
		onchat: () => void;
		ondelete: () => void;
		onclear: () => void;
	}

	let { count, deleteBlocked, onchat, ondelete, onclear }: Props = $props();
</script>

<div class="mx-[6px] mt-[6px] flex flex-wrap items-center gap-[4px] rounded-[8px] border border-line-3 bg-surface-3 px-[8px] py-[5px]" role="toolbar" aria-label="Picked files" data-files-selection={count}>
	<span class="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-3">{count} picked</span>
	<Button variant="ghost" size="xs" title="Attach them to the next chat message" onclick={onchat}>Add to chat</Button>
	<Button variant="ghost" size="xs" disabled={deleteBlocked !== null} title={deleteBlocked ?? "Delete them (Delete key)"} onclick={ondelete}>Delete</Button>
	<Button variant="ghost" size="xs" title="Pick nothing (Escape)" onclick={onclear}>Clear</Button>
</div>
