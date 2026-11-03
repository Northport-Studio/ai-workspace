<script lang="ts">
	/* The workspace's Uploads (`<base>/uploads`, `?sheet=<id>` for those of a restricted document of docs): the document is opened as on its doc page. */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { Spinner } from "@yard/shared/ui";
	import { detachedCanvas } from "#lib/canvas/canvas.svelte.ts";
	import { holdCanvas } from "#lib/library/canvas-hold.ts";
	import { openLibraryScreen, type LibraryParts } from "#lib/library/screen.svelte.ts";
	import UploadsPage from "#lib/library/UploadsPage.svelte";
	import { UploadsState } from "#lib/library/uploads.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	// The workspace's own document, or the restricted one the address names; one this person may not open is not found.
	const home = $derived(session.sheets?.homeFor(page.url.searchParams.get("sheet")));
	const missing = $derived(home === "missing");
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);
	$effect(() => {
		const id = home;
		if (id === undefined || id === "missing") return;
		untrack(() => {
			if (session.sheetId !== id) session.sheetId = id;
		});
	});

	let parts = $state.raw<LibraryParts | null>(null);
	let uploads = $state.raw<UploadsState | null>(null);
	$effect(() => {
		if (home === undefined || home === "missing") return;
		void session.sheetId;
		void viewer;
		const opened = untrack(() => {
			session.setView("canvas");
			const canvas = holdCanvas(session.canvasHost, viewer, () => detachedCanvas(session.canvasHost));
			const screen = openLibraryScreen(session, canvas.state, { base, onUploads: true });
			return { canvas, screen };
		});
		parts = opened.screen.parts;
		uploads = new UploadsState(session, opened.screen.parts.library, opened.screen.parts.chats);
		return () => {
			opened.screen.dispose();
			opened.canvas.release();
			parts = null;
			uploads = null;
		};
	});
</script>

<svelte:head><title>Uploads</title></svelte:head>

{#if missing}
	<div class="grid flex-1 place-items-center p-6 text-body text-fg-muted" data-uploads-state="missing">These uploads are not there, or you cannot open them.</div>
{:else if parts && uploads}
	<UploadsPage {session} phone={viewport.phone} {parts} {uploads} />
{:else}
	<div class="grid flex-1 place-items-center"><Spinner size={16} /></div>
{/if}
