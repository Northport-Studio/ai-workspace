<script lang="ts">
	/*
	 * The prototypes list. Every "Build prototype" made away from a doc lands here (from the feedback inbox, Home, a canvas,
	 * a monitor): the request is made in the workspace's prototype library (its own document, never a canvas),
	 * held open without showing it, and the page lists the new prototype.
	 */
	import { untrack } from "svelte";
	import { CanvasState, detachedCanvas } from "#lib/canvas/canvas.svelte.ts";
	import { holdCanvas } from "#lib/library/canvas-hold.ts";
	import { makeOnLibrary } from "#lib/library/make-prototype.svelte.ts";
	import SectionOverviewPage from "#lib/workspace/SectionOverviewPage.svelte";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const wanted = $derived(session.prototypeRequest);
	const sheet = $derived(session.sheets?.loaded ? null : undefined);
	const viewer = $derived(session.workspace?.role === "viewer" || session.sheetReadOnly);

	let canvas = $state.raw<CanvasState | null>(null);
	$effect(() => {
		const sheetId = sheet;
		void viewer;
		if (!wanted || sheetId === undefined) return;
		const held = untrack(() => {
			if (session.sheetId !== sheetId) session.sheetId = sheetId;
			return holdCanvas(session.canvasHost, viewer, () => detachedCanvas(session.canvasHost));
		});
		canvas = held.state;
		return () => {
			held.release();
			canvas = null;
		};
	});

	$effect(() => {
		const state = canvas;
		const request = session.prototypeRequest;
		if (!request || !state || state.sync !== "synced") return;
		if (request.links.length > 0 && state.blocks.length === 0) return;
		untrack(() => {
			session.prototypeRequest = null;
			void makeOnLibrary(session, state, request);
		});
	});
</script>

<SectionOverviewPage kind="prototypes" {session} />
