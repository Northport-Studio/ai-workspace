<script lang="ts">
	/*
	 * Editing an automation (A58): `/[org]/[scope]/automations/[automation]/edit` opens the flow editor on the
	 * automation's flow; Save writes a new version over the one it was opened at (`PUT /v1/automations/{id}/flow`).
	 */
	import { page } from "$app/state";
	import { EmptyState, PageShell, Skeleton } from "@yard/shared/ui";
	import FlowEditor from "#lib/automations/editor/FlowEditor.svelte";
	import { FlowEditorState } from "#lib/automations/editor/flow-editor.svelte.ts";
	import TestRunBanner from "#lib/automations/TestRunBanner.svelte";
	import { TestRunState } from "#lib/automations/test-run.svelte.ts";
	import { untrack } from "svelte";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const id = $derived(page.params.automation ?? null);
	const back = $derived(`/${page.params.org}/${page.params.scope ?? "all"}/automations`);
	const notify = (text: string, tone?: "default" | "error") => toasts.show(text, tone);
	const editor = new FlowEditorState(() => ({ project: null, id }), { notify });
	// A59: a test run of the saved flow, its banner over the steps.
	const testRun = new TestRunState({ notify });
	$effect(() => () => testRun.destroy());

	$effect(() => {
		if (id) void editor.load();
	});
	// "Show in Raw" from an agent's diff chips (A60): `?raw=1` opens the bundle's files.
	$effect(() => {
		if (editor.flow && page.url.searchParams.get("raw") === "1") untrack(() => editor.setView("files"));
	});
	const testSteps = $derived((editor.flow?.steps ?? []).map((s) => ({ id: s.id, name: s.name })));
</script>

<svelte:head><title>{editor.flow?.title ?? "Automation"} · Edit · Yard</title></svelte:head>

<PageShell title="Edit automation">
	{#if editor.loadError}
		<EmptyState title="The automation could not be opened" icon="triangle-alert">{editor.loadError}</EmptyState>
	{:else if editor.loading || !editor.flow}
		<Skeleton width="100%" height="240px" />
	{:else}
		<FlowEditor {...editor.props(editor.flow, back)} ontest={id ? () => void testRun.start(id, testSteps) : null} testing={testRun.busy}>
			{#snippet banner()}
				{#if testRun.view}
					<TestRunBanner view={testRun.view} by="You" runner={null} busy={testRun.busy} onstop={() => void testRun.stop()} ondismiss={() => testRun.dismiss()} />
				{/if}
			{/snippet}
		</FlowEditor>
	{/if}
</PageShell>
