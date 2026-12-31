<script lang="ts">
	/*
	 * Automations → Integrations (A64, round 3): what agents built for the organization's automations to call, each a
	 * folder `.yard/integrations/<name>/` (manifest, script, tests) in a project's home. Build integration… opens a
	 * form (project, title, prompt) and an agent builds it in a chat of that project. The table selects one into the
	 * detail card below it (prompt, what it uses, tests, versions); under that, the org's logins (with expiry and
	 * Re-login) and secrets they sign in with. Logic: `./integrations.svelte.ts` and `#lib/vault/vault.svelte.ts`.
	 */
	import { page } from "$app/state";
	import { plural } from "@yard/shared";
	import { Button, PageShell } from "@yard/shared/ui";
	import { filesHref } from "#lib/files/listing.ts";
	import { scopeOf } from "#lib/files/scope.ts";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { hueOf } from "#lib/shell/shell.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import LoginsCard from "#lib/vault/LoginsCard.svelte";
	import SecretsCard from "#lib/vault/SecretsCard.svelte";
	import { VaultNamesState } from "#lib/vault/vault.svelte.ts";
	import BuildIntegrationForm from "./BuildIntegrationForm.svelte";
	import BuiltIntegrationsTable from "./BuiltIntegrationsTable.svelte";
	import IntegrationDetail from "./IntegrationDetail.svelte";
	import { BuiltIntegrationsState } from "./integrations.svelte.ts";

	const org = getOrgState();
	const integrations = new BuiltIntegrationsState(() => org.org?.id);
	const projects = new ScopeProjects(() => org.org?.id);
	const names = new VaultNamesState(
		() => org.org?.id,
		(text, tone) => toasts.show(text, tone === "error" ? "error" : "default"),
	);
	const projectList = $derived(projects.projects.map((w) => ({ id: w.id, name: w.name })));
	const projectOf = (id: string) => projects.projects.find((p) => p.id === id);
	const project = (id: string) => {
		const p = projectOf(id);
		return { name: p?.name ?? "A project", hue: p ? hueOf(p.colour) : null };
	};
	const loginName = (id: string) => names.logins.find((l) => l.id === id)?.domain ?? null;
	const memberName = (id: string) => org.members.find((m) => m.userId === id)?.name ?? null;
	const scriptHref = (i: { projectId: string; path: string }) => {
		const p = projectOf(i.projectId);
		return p && page.params.org ? filesHref(page.params.org, scopeOf(p), i.path) : null;
	};
	const askingFor = $derived(integrations.asking ? (integrations.list.find((i) => i.id === integrations.asking!.id) ?? null) : null);
	const selected = $derived(integrations.selectedIntegration);
	const building = $derived(integrations.list.filter((i) => i.buildState === "building").length);
	const subtitle = $derived(
		integrations.list.length ? `${integrations.list.length} built by agents${building ? ` · ${building} building` : ""} · tested in a project's computer, called by automations` : "Built by agents, tested in a project's computer, called by automations.",
	);

	$effect(() => {
		if (!org.org?.id) return;
		void projects.load();
		void names.load();
		return integrations.watch();
	});
	/* The status bar's count (cross-screen gap 2): "6 integrations · 1 building". */
	pageChrome("automation-integrations", () => {
		const n = integrations.list.length;
		if (!n) return {};
		return { items: [{ key: "integrations-count", label: `${plural(n, "integration")}${building ? ` · ${building} building` : ""}`, icon: "puzzle", ...(building ? { tone: "warn" as const } : {}) }] };
	});
</script>

<svelte:head><title>Integrations · {org.org?.name ?? "Yard"}</title></svelte:head>

<PageShell title="Integrations">
	{#snippet lead()}
		<a class="p-c3 crumb" href="/{page.params.org}/all/automations">Automations</a><span class="p-c3 sep" aria-hidden="true">/</span>
	{/snippet}
	{#snippet actions()}
		<Button variant="primary" size="sm" icon="plus" disabled={!projectList.length || !!integrations.draft} onclick={() => integrations.openDraft(projectList[0]!.id)}>{viewport.phone ? "Build" : "Build integration…"}</Button>
	{/snippet}

	<div class="page">
		<p class="p-c3 sub" data-integrations-summary>{subtitle}</p>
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
				{project}
				{loginName}
				{memberName}
				{scriptHref}
				selected={integrations.selected}
				busy={integrations.busy}
				compact={viewport.phone}
				onSelect={(id) => integrations.select(id)}
				onTest={(id) => void integrations.runTests(id)}
				onAsk={(id) => integrations.openAsk(id)}
				onVersions={(id) => void integrations.toggleVersions(id)}
			/>
			{#if selected}
				<IntegrationDetail
					integration={selected}
					detail={integrations.detail}
					versions={integrations.versions}
					versionsOpen={integrations.versionsOpen}
					projectName={project(selected.projectId).name}
					{loginName}
					{memberName}
					busy={integrations.busy === selected.id}
					onTest={() => void integrations.runTests(selected.id)}
					onAsk={() => integrations.openAsk(selected.id)}
					onVersions={() => void integrations.toggleVersions(selected.id)}
				/>
			{/if}
		{/if}

		{#if names.error}<div class="p-banner danger"><span class="p-banner-text">{names.error}</span></div>{/if}
		<div class="vault" data-integrations-vault>
			{#if !names.loginsHidden}
				<LoginsCard
					title="Logins and cookies"
					logins={names.logins}
					loading={!names.loaded}
					form={names.login}
					formError={names.loginError}
					busy={names.busy}
					usedByName={(id) => integrations.list.find((i) => i.id === id)?.title ?? null}
					onopen={() => names.openLogin()}
					onedit={(patch) => names.editLogin(patch)}
					onadd={() => void names.addLogin()}
					onclose={() => names.closeLogin()}
					onremove={(id) => void names.removeLogin(id)}
					relogin={names.relogin}
					reloginError={names.reloginError}
					onrelogin={(id) => names.openRelogin(id)}
					oneditrelogin={(patch) => names.editRelogin(patch)}
					onsaverelogin={() => void names.saveRelogin()}
					oncloserelogin={() => names.closeRelogin()}
				/>
			{/if}
			<SecretsCard
				secrets={names.secrets}
				loading={!names.loaded}
				canManage={org.isAdmin}
				form={names.secret}
				formError={names.secretError}
				busy={names.busy}
				onopen={(s) => names.openSecret(s)}
				onedit={(patch) => names.editSecret(patch)}
				onsave={() => void names.saveSecret()}
				onclose={() => names.closeSecret()}
				onvisibility={(id, v) => void names.setVisibility(id, v)}
			/>
		</div>
	</div>
</PageShell>

<style>
	/* PageShell's body has no inset of its own. */
	.page {
		display: flex;
		flex-direction: column;
		gap: 16px;
		max-width: 1100px;
		padding: 20px 24px;
	}
	@media (max-width: 599px) {
		.page {
			padding: 12px 16px;
		}
	}
	.sub {
		margin: 0;
	}
	.crumb {
		text-decoration: none;
	}
	.sep {
		margin-inline: 6px;
	}
	.vault {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
		align-items: start;
	}
	.ask {
		height: auto;
		padding: 6px 8px;
	}
	/* Tablet and phone: the logins and secrets stack. */
	@media (max-width: 899px) {
		.vault {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
