<script lang="ts">
	/*
	 * "Delete doc?" for the open board, from wherever it was asked (a doc row's ⋯ menu, the doc's own menu, the
	 * overview). Mounted once by the workspace layout, so it works on every page of the board.
	 */
	import { ConfirmDialog } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	let { session }: { session: WorkspaceSession } = $props();

	const board = $derived(session.board?.board ?? null);
	const doc = $derived(board?.deleting ?? null);
</script>

{#if board && doc}
	<ConfirmDialog
		title={`Delete "${doc.title || "Untitled"}"?`}
		body="It goes for everyone, with its page. The files placed in it stay in the board's library, and the doc stays in the workspace history. To keep it out of the way instead, archive it."
		confirmLabel="Delete doc"
		tone="danger"
		onconfirm={() => board.remove(doc.id)}
		oncancel={() => (board.deleting = null)}
	/>
{/if}
