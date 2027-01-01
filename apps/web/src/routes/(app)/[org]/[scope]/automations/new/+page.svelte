<script lang="ts">
	/*
	 * A new automation (A58): `/[org]/[scope]/automations/new` opens the flow editor on a blank flow; Create makes it
	 * in the scope's project (`POST /v1/projects/{project}/automations`) and moves on to its edit page. `?trigger=`
	 * (the list's New automation menu: schedule, webhook, event) starts the blank flow on that trigger in place of manual.
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { EmptyState, PageShell } from "@yard/shared/ui";
	import FlowEditor from "#lib/automations/editor/FlowEditor.svelte";
	import { FlowEditorState, newTrigger, type TriggerType } from "#lib/automations/editor/flow-editor.svelte.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const org = getOrgState();
	const scope = $derived(page.params.scope ?? "all");
	const back = $derived(`/${page.params.org}/${scope}/automations`);
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));

	const editor = new FlowEditorState(() => ({ project: project?.id ?? null, id: null }), {
		notify: (text, tone) => toasts.show(text, tone),
		onsaved: (id) => void goto(`${back}/${id}/edit`, { replaceState: true }),
	});
	const PRESETS: readonly TriggerType[] = ["schedule", "webhook", "event"];
	const preset = page.url.searchParams.get("trigger") as TriggerType | null;
	void editor.load().then(() => {
		if (preset && PRESETS.includes(preset) && editor.flow) editor.updateTrigger(0, newTrigger(preset));
	});

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
</script>

<svelte:head><title>New automation · Yard</title></svelte:head>

<PageShell title="New automation">
	{#if scopes.loaded && !project}
		<EmptyState title="Pick a project" icon="workflow">An automation lives in a project's `.yard/automations` folder. Open a project to make one.</EmptyState>
	{:else if editor.flow}
		<FlowEditor {...editor.props(editor.flow, back)} />
	{/if}
</PageShell>
