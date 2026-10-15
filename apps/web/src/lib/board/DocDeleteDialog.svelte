<script lang="ts">
	/*
	 * "Delete doc?" and "Delete prototype?" for the open board, from wherever it was asked (a row's ⋯ menu, the doc's
	 * own menu, an overview card, a prototype's page). Mounted once by the workspace layout, so it works on every page
	 * of the board.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { ConfirmDialog } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	let { session }: { session: WorkspaceSession } = $props();

	const board = $derived(session.board?.board ?? null);
	const doc = $derived(board?.deleting ?? null);
	const prototype = $derived(board?.deletingPrototype ?? null);

	/**
	 * A prototype deleted from its own page leaves it for the list: its page is gone, so the list takes its place in the
	 * history and Back does not land on a page that is no longer there.
	 */
	function removePrototype(id: string) {
		if (!board) return;
		const onPage = page.url.pathname.includes(`/prototypes/${encodeURIComponent(id)}`) && !page.url.pathname.endsWith("/prototypes");
		board.removePrototype(id);
		session.sheets?.forgetPrototype(id);
		if (onPage) void goto(`/${page.params.org}/w/${page.params.workspace}/prototypes`, { replaceState: true });
	}
</script>

{#if session.awayPrototypeDelete && !board?.deletingPrototype}
	{@const away = session.awayPrototypeDelete}
	<ConfirmDialog
		title={`Delete "${away.title}"?`}
		body="It goes for everyone, with its rounds and comments. A doc that placed it will show a missing block. The files it was made from are not touched."
		confirmLabel="Delete prototype"
		tone="danger"
		onconfirm={() => {
			// Read before it is cleared: `away` follows the session, and is null once it is.
			const { confirm } = away;
			session.awayPrototypeDelete = null;
			confirm();
		}}
		oncancel={() => (session.awayPrototypeDelete = null)}
	/>
{:else if board && doc}
	<ConfirmDialog
		title={`Delete "${doc.title || "Untitled"}"?`}
		body="It goes for everyone, with its page. The files placed in it stay in the board's library, and the doc stays in the workspace history. To keep it out of the way instead, archive it."
		confirmLabel="Delete doc"
		tone="danger"
		onconfirm={() => board.remove(doc.id)}
		oncancel={() => (board.deleting = null)}
	/>
{:else if board && prototype}
	<ConfirmDialog
		title={`Delete "${prototype.title}"?`}
		body="It goes for everyone, with its rounds and comments. A doc that placed it will show a missing block. The files it was made from are not touched."
		confirmLabel="Delete prototype"
		tone="danger"
		onconfirm={() => removePrototype(prototype.id)}
		oncancel={() => (board.deletingPrototype = null)}
	/>
{/if}
