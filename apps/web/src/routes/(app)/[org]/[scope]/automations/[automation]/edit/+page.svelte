<script lang="ts">
	/*
	 * Editing an automation (A58): `/[org]/[scope]/automations/[automation]/edit` opens the flow editor on the
	 * automation's flow; Save writes a new version over the one it was opened at (`PUT /v1/automations/{id}/flow`).
	 */
	import { page } from "$app/state";
	import { EmptyState, PageShell, Skeleton } from "@yard/shared/ui";
	import FlowEditor from "#lib/automations/editor/FlowEditor.svelte";
	import { FlowEditorState } from "#lib/automations/editor/flow-editor.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const id = $derived(page.params.automation ?? null);
	const back = $derived(`/${page.params.org}/${page.params.scope ?? "all"}/automations`);
	const editor = new FlowEditorState(() => ({ project: null, id }), { notify: (text, tone) => toasts.show(text, tone) });

	$effect(() => {
		if (id) void editor.load();
	});
</script>

<svelte:head><title>{editor.flow?.title ?? "Automation"} · Edit · Yard</title></svelte:head>

<PageShell title="Edit automation">
	{#if editor.loadError}
		<EmptyState title="The automation could not be opened" icon="triangle-alert">{editor.loadError}</EmptyState>
	{:else if editor.loading || !editor.flow}
		<Skeleton width="100%" height="240px" />
	{:else}
		<FlowEditor {...editor.props(editor.flow, back)} />
	{/if}
</PageShell>
