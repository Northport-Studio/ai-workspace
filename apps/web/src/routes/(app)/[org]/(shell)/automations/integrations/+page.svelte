<script lang="ts">
	/*
	 * Automations → Integrations (A64): what agents built for the organization's automations to call, each a folder
	 * `.yard/integrations/<name>/` (manifest, script, tests) in a project's home. Build integration… opens a form
	 * (project, title, prompt) and an agent builds it in a chat of that project; the table shows the prompt it came
	 * from, its version and its tests, with Run tests and Ask to change. Logic: `./integrations.svelte.ts`.
	 */
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { WorkspacesState } from "#lib/state/workspaces.svelte.ts";
	import BuildIntegrationForm from "./BuildIntegrationForm.svelte";
	import BuiltIntegrationsTable from "./BuiltIntegrationsTable.svelte";
	import { BuiltIntegrationsState } from "./integrations.svelte.ts";

	const org = getOrgState();
	const integrations = new BuiltIntegrationsState(() => org.org?.id);
	const projects = new WorkspacesState(() => org.org?.id);
	const projectList = $derived(projects.workspaces.map((w) => ({ id: w.id, name: w.name })));
	const projectName = (id: string) => projectList.find((p) => p.id === id)?.name ?? "A project";
	const askingFor = $derived(integrations.asking ? (integrations.list.find((i) => i.id === integrations.asking!.id) ?? null) : null);

	$effect(() => {
		if (!org.org?.id) return;
		void projects.load();
		return integrations.watch();
	});
</script>

<svelte:head><title>Integrations · {org.org?.name ?? "Yard"}</title></svelte:head>

<div class="page">
	<div class="p-section-head head">
		<h1>Integrations</h1>
		<span class="p-c3">Built by agents, tested in a project's computer, called by automations.</span>
		<button class="p-btn primary" disabled={!projectList.length || !!integrations.draft} onclick={() => integrations.openDraft(projectList[0]!.id)}>Build integration…</button>
	</div>

	{#if integrations.draft}
		<BuildIntegrationForm
			draft={integrations.draft}
			projects={projectList}
			valid={integrations.draftValid}
			submitting={integrations.submitting}
			error={integrations.draftError}
			onChange={(patch) => integrations.editDraft(patch)}
			onSubmit={() => void integrations.submitDraft()}
			onCancel={() => integrations.closeDraft()}
		/>
	{/if}

	{#if integrations.asking && askingFor}
		<form
			class="p-card"
			onsubmit={(e) => {
				e.preventDefault();
				void integrations.sendAsk();
			}}
		>
			<div class="p-card-head">Ask to change {askingFor.title}</div>
			<div class="p-card-body">
				<label class="p-field">
					<span class="p-field-label">What should change?</span>
					<span class="p-input ask"><textarea rows="3" value={integrations.asking.prompt} oninput={(e) => integrations.editAsk(e.currentTarget.value)}></textarea></span>
					<span class="p-field-hint">The agent changes it in its chat; the next version is tested when it is done.</span>
				</label>
			</div>
			<div class="p-card-foot">
				<button type="submit" class="p-btn primary" disabled={!integrations.asking.prompt.trim() || integrations.busy === askingFor.id}>Send</button>
				<button type="button" class="p-btn ghost" onclick={() => integrations.closeAsk()}>Cancel</button>
			</div>
		</form>
	{/if}

	{#if integrations.error}
		<div class="p-banner danger"><span class="p-banner-text">{integrations.error}</span></div>
	{:else if !integrations.loaded}
		<div class="p-empty"><span class="p-spinner"></span></div>
	{:else if !integrations.list.length}
		<div class="p-empty">
			<div class="p-empty-title">No integrations yet</div>
			<div class="p-empty-text">Describe what an automation needs from another service; an agent writes the script and its tests in one of your projects.</div>
		</div>
	{:else}
		<BuiltIntegrationsTable
			integrations={integrations.list}
			{projectName}
			busy={integrations.busy}
			onTest={(id) => void integrations.runTests(id)}
			onAsk={(id) => integrations.openAsk(id)}
		/>
	{/if}
</div>

<style>
	.page {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 20px 24px;
		max-width: 1100px;
	}
	.head {
		display: flex;
		align-items: baseline;
		gap: 12px;
	}
	.head h1 {
		margin: 0;
		font-size: var(--text-lg);
	}
	.head .p-btn {
		margin-left: auto;
	}
	.ask {
		height: auto;
		padding: 6px 8px;
	}
</style>
