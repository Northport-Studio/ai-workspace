<script lang="ts">
	/*
	 * "Delete doc?" and "Delete prototype?" for the open library, from wherever it was asked (a row's ⋯ menu, the doc's
	 * own menu, an overview card, a prototype's page), and "Delete canvas?" from a canvas row or card. Mounted once by
	 * the workspace layout, so it works on every page of the library.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { ConfirmDialog } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	let { session }: { session: WorkspaceSession } = $props();

	const library = $derived(session.library?.library ?? null);
	const doc = $derived(library?.deleting ?? null);
	const prototype = $derived(library?.deletingPrototype ?? null);
	let removing = $state(false);

	async function removeCanvas(id: string, title: string) {
		removing = true;
		try {
			await session.sheets?.remove(id);
			session.toast(`Deleted "${title}"`);
			session.canvasDelete = null;
		} catch (err) {
			session.toast(err instanceof Error ? err.message : "The canvas could not be deleted", "error");
		} finally {
			removing = false;
		}
	}

	/**
	 * A prototype deleted from its own page leaves it for the list: its page is gone, so the list takes its place in the
	 * history and Back does not land on a page that is no longer there.
	 */
	function removePrototype(id: string) {
		if (!library) return;
		const onPage = page.url.pathname.includes(`/prototypes/${encodeURIComponent(id)}`) && !page.url.pathname.endsWith("/prototypes");
		library.removePrototype(id);
		session.sheets?.forgetPrototype(id);
		if (onPage) void goto(`/${page.params.org}/w/${page.params.workspace}/prototypes`, { replaceState: true });
	}
</script>

{#if session.canvasDelete}
	{@const canvas = session.canvasDelete}
	<ConfirmDialog
		title={`Delete "${canvas.title}"?`}
		body="It is deleted for everyone, with every block on it."
		confirmLabel="Delete canvas"
		tone="danger"
		busy={removing}
		onconfirm={() => void removeCanvas(canvas.id, canvas.title)}
		oncancel={() => (session.canvasDelete = null)}
	/>
{:else if session.awayPrototypeDelete && !library?.deletingPrototype}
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
{:else if library && doc}
	<ConfirmDialog
		title={`Delete "${doc.title || "Untitled"}"?`}
		body="It goes for everyone, with its page. The files placed in it stay in the library's library, and the doc stays in the workspace history. To keep it out of the way instead, archive it."
		confirmLabel="Delete doc"
		tone="danger"
		onconfirm={() => library.remove(doc.id)}
		oncancel={() => (library.deleting = null)}
	/>
{:else if library && prototype}
	<ConfirmDialog
		title={`Delete "${prototype.title}"?`}
		body="It goes for everyone, with its rounds and comments. A doc that placed it will show a missing block. The files it was made from are not touched."
		confirmLabel="Delete prototype"
		tone="danger"
		onconfirm={() => removePrototype(prototype.id)}
		oncancel={() => (library.deletingPrototype = null)}
	/>
{/if}
