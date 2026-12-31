<script lang="ts">
	/*
	 * The confirms a workspace session asks for from wherever it is asked (a row's ⋯ menu, Settings → Projects): a
	 * project's Close and Delete forever, the question about its unmerged monitors, and "Delete canvas?". Mounted once
	 * per session, where its page draws it (the canvas page, a project's settings). Logic: `ProjectConfirms`,
	 * `./canvas-delete.svelte.ts`.
	 */
	import { ConfirmDialog } from "@yard/shared/ui";
	import ProjectConfirmsView from "#lib/container/ProjectConfirms.svelte";
	import { ProjectConfirms } from "#lib/container/project-confirms.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { CanvasDeleteConfirm } from "./canvas-delete.svelte.ts";

	let { session }: { session: WorkspaceSession } = $props();

	const confirms = new ProjectConfirms(() => session);
	const canvasDelete = new CanvasDeleteConfirm(() => session);
	const ask = $derived(canvasDelete.current);
</script>

<ProjectConfirmsView {confirms} />

{#if ask}
	<ConfirmDialog title={ask.title} body={ask.body} confirmLabel={ask.confirmLabel} tone="danger" busy={canvasDelete.removing} onconfirm={canvasDelete.confirm} oncancel={canvasDelete.cancel} data-dialog="delete-canvas" />
{/if}
