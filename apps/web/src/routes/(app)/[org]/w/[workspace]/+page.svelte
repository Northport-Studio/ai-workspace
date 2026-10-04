<script lang="ts">
	import { untrack } from "svelte";
	import { CanvasState } from "#lib/canvas/canvas.svelte.ts";
	import WorkspaceCanvas from "#lib/canvas/WorkspaceCanvas.svelte";
	import { page } from "$app/state";
	import { ViewTabs } from "@yard/shared/ui";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { workspaceTabs } from "#lib/workspace/views.svelte.ts";

	const session = useSession();
	let canvas = $state.raw<CanvasState | null>(null);

	// The server decides at subscription time whether a document accepts edits from this person.
	const viewer = $derived(session.workspace?.role === "viewer");

	// One canvas for as long as this page is up (the layout only renders it for a ready workspace),
	// opened again when the person's right to edit changes so the document is joined with the new right.
	$effect(() => {
		void viewer;
		const state = untrack(() => new CanvasState(session.canvasHost));
		canvas = state;
		const release = untrack(() => {
			session.setView("canvas");
			return session.bindCanvas({ select: (ids) => state.select(ids), titleOf: (block) => state.titleOf(block), block: (id) => state.byId.get(id) });
		});
		return () => {
			release();
			state.destroy();
			canvas = null;
		};
	});

	// What is pinned on this canvas, for the chat's context line and "Create spec" (pins are the workspace canvas's own).
	$effect(() => {
		const state = canvas;
		if (!state || state.sync !== "synced") return;
		const pinned = state.pinned.map((block) => ({ id: block.id, label: state.titleOf(block) || "Untitled" }));
		untrack(() => {
			const now = session.pinned;
			if (now.length !== pinned.length || now.some((entry, i) => entry.id !== pinned[i]!.id || entry.label !== pinned[i]!.label)) session.pinned = pinned;
		});
	});

	// Something asked for a block to be shown here (a chat log that was just put on the canvas): select it and bring it into view once the document has it.
	$effect(() => {
		const wanted = session.focusRequest;
		const state = canvas;
		if (!wanted || !state || state.sync !== "synced" || !state.byId.has(wanted)) return;
		untrack(() => {
			session.focusRequest = null;
			state.focusBlock(wanted);
		});
	});
</script>

<div class="relative min-h-0 min-w-0 flex-1" data-view="canvas">
	<!-- Keyed: the canvas component binds its gestures to the state it was created with. -->
	{#key canvas}
		{#if canvas}
			<WorkspaceCanvas {canvas}>
				{#snippet tabs()}<ViewTabs tabs={workspaceTabs(`/${page.params.org}/w/${page.params.workspace}`)} value="canvas" label="Workspace views" />{/snippet}
			</WorkspaceCanvas>
		{/if}
	{/key}
</div>
