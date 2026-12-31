<script lang="ts">
	/*
	 * Editing an automation (A58): `/[org]/[scope]/automations/[automation]/edit` opens the flow editor on the
	 * automation's flow; Save writes a new version over the one it was opened at (`PUT /v1/automations/{id}/flow`).
	 * Its panel's Ask Claude tab shows what an agent changed in the bundle (Keep changes, Show in Raw) and asks for
	 * more changes (`POST /v1/projects/{project}/automations/draft`). Test run and "Run from this step" (A59) put
	 * their banner over the steps and their results on the cards.
	 */
	import { page } from "$app/state";
	import { EmptyState, PageShell, Skeleton } from "@yard/shared/ui";
	import Composer from "#lib/composer/Composer.svelte";
	import AgentChanges from "#lib/automations/AgentChanges.svelte";
	import { AutomationDraftState } from "#lib/automations/draft.svelte.ts";
	import FlowEditor from "#lib/automations/editor/FlowEditor.svelte";
	import { FlowEditorState } from "#lib/automations/editor/flow-editor.svelte.ts";
	import TestRunBanner from "#lib/automations/TestRunBanner.svelte";
	import { TestRunState } from "#lib/automations/test-run.svelte.ts";
	import { filesHref } from "#lib/files/listing.ts";
	import { findOrgState } from "#lib/state/orgs.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { untrack } from "svelte";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const id = $derived(page.params.automation ?? null);
	const org = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const back = $derived(`/${org}/${scope}/automations`);
	const orgState = findOrgState();
	const notify = (text: string, tone?: "default" | "error") => toasts.show(text, tone);
	// A59: a test run of the saved flow (or from one step), its banner over the steps.
	const testRun = new TestRunState({ notify });
	const editor = new FlowEditorState(() => ({ project: null, id }), { notify, onrun: (run) => testRun.follow(run, (editor.flow?.steps ?? []).map((s) => ({ id: s.id, name: s.name }))) });
	const testSteps = $derived((editor.flow?.steps ?? []).map((s) => ({ id: s.id, name: s.name })));
	// Ask Claude: the agent's changes to the bundle, and the composer that asks for more.
	const draft = new AutomationDraftState(() => ({ project: editor.projectId }), { notify, onkept: () => void editor.load() });
	$effect(() => () => testRun.destroy());

	$effect(() => {
		if (id) {
			void editor.load();
			void draft.loadChanges(id);
		}
	});
	// The step panel's pickers once the bundle's project is known: runners and logins (the org's), agents (the project's).
	$effect(() => {
		const project = editor.projectId;
		const orgId = orgState?.org?.id ?? null;
		if (project || orgId) untrack(() => void editor.loadChoices(orgId));
	});
	// "Show in Raw" from an agent's diff chips (A60): `?raw=1` opens the bundle's files.
	$effect(() => {
		if (editor.flow && page.url.searchParams.get("raw") === "1") untrack(() => editor.setView("files"));
	});
	// The test run's steps, as they go, on the cards.
	$effect(() => {
		const run = testRun.run;
		untrack(() => editor.showRun(run));
	});
	// Claude's changes open the panel on Ask Claude, once.
	let askedOnce = false;
	$effect(() => {
		if (draft.pending && !askedOnce) {
			askedOnce = true;
			untrack(() => editor.setPanel("ask"));
		}
	});
	const changed = $derived(draft.changes?.files.map((f) => f.path) ?? []);
	const rawHref = $derived(`${page.url.pathname}?raw=1`);
	const historyHref = $derived(scope !== "all" ? filesHref(org, scope, "~history") : null);
	pageChrome("automation-edit", () => ({ title: editor.flow?.title ?? null }));
</script>

<svelte:head><title>{editor.flow?.title ?? "Automation"} · Edit · Yard</title></svelte:head>

<PageShell title="Edit automation">
	{#if editor.loadError}
		<EmptyState title="The automation could not be opened" icon="triangle-alert">{editor.loadError}</EmptyState>
	{:else if editor.loading || !editor.flow}
		<Skeleton width="100%" height="240px" />
	{:else}
		<FlowEditor {...editor.props(editor.flow, back)} {changed} {historyHref} path=".yard/automations/{editor.flow.name}.flow" ontest={id ? () => void testRun.start(id, testSteps) : null} testing={testRun.busy}>
			{#snippet banner()}
				{#if testRun.view}
					<TestRunBanner view={testRun.view} by="You" runner={null} busy={testRun.busy} onstop={() => void testRun.stop()} ondismiss={() => testRun.dismiss()} />
				{/if}
			{/snippet}
			{#snippet ask()}
				<div class="p-vstack gap-3 ask" data-flow-ask>
					{#if draft.changes && draft.pending}
						<AgentChanges changes={draft.changes} by="Claude" busy={draft.keeping} {rawHref} onkeep={() => void draft.keep()} />
					{:else}
						<p class="p-c3">Ask Claude to change this automation: it edits the bundle's files, and you keep the changes or not. Nothing runs until you save.</p>
					{/if}
					<Composer
						value={draft.prompt}
						oninput={(v) => draft.setPrompt(v)}
						onSubmit={() => void draft.draft(id)}
						placeholder="Ask Claude to change this automation"
						submitLabel="Ask"
						busy={draft.busy}
						disabled={!editor.projectId}
						sources={[]}
						model={null}
						compact
						rows={3}
						label="Ask Claude to change this automation"
					/>
				</div>
			{/snippet}
		</FlowEditor>
	{/if}
</PageShell>

<style>
	.ask {
		min-height: 100%;
	}
</style>
