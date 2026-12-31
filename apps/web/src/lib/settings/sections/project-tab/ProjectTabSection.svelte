<script lang="ts">
	/*
	 * A project section that is an old workspace settings tab (Members, Repos, Agents, …): the tab's component over the
	 * project's session. Stateless: the system is `./project-tab.svelte.ts`.
	 */
	import { Alert, Button, Skeleton } from "@yard/shared/ui";
	import { goto } from "$app/navigation";
	import AccessTab from "#lib/settings/AccessTab.svelte";
	import ActionsTab from "#lib/settings/ActionsTab.svelte";
	import AgentsSettingsTab from "#lib/settings/AgentsSettingsTab.svelte";
	import FieldAccessTab from "#lib/settings/FieldAccessTab.svelte";
	import GeneralTab from "#lib/settings/GeneralTab.svelte";
	import ProcessesTab from "#lib/settings/ProcessesTab.svelte";
	import ProjectsTab from "#lib/settings/ProjectsTab.svelte";
	import RepositoriesTab from "#lib/settings/RepositoriesTab.svelte";
	import SessionDialogs from "#lib/workspace/SessionDialogs.svelte";
	import ResourcesTab from "#lib/settings/ResourcesTab.svelte";
	import type { SectionContext } from "../../registry.ts";
	import type { ProjectTabSystem } from "./project-tab.svelte.ts";

	interface Props {
		system: ProjectTabSystem;
		ctx: SectionContext;
	}

	let { system, ctx }: Props = $props();

	const projectId = $derived(ctx.project?.id ?? null);
	$effect(() => {
		void projectId;
		return system.start(ctx.project);
	});
	$effect(() => system.ready());

	const session = $derived(system.session);
	const settings = $derived(system.settings);
	const form = $derived(settings?.form ?? null);
</script>

<div class="p-settings" data-project-section={system.tab}>
	{#if session?.error}
		<Alert tone="danger" title="This project's settings did not load">{session.error}</Alert>
	{:else if !session || !settings || !form}
		<div class="p-vstack" aria-busy="true"><Skeleton shape="title" width="40%" /><Skeleton /><Skeleton width="70%" /></div>
	{:else}
		<svelte:boundary onerror={(error) => console.error("project settings:", error)}>
			{#if system.tab === "general"}
				<GeneralTab {session} {form} onsave={() => void system.save()} onarchived={() => void goto(`/${ctx.org}/all`)} />
			{:else if system.tab === "agents"}
				{#if system.crew}<AgentsSettingsTab {session} {form} crew={system.crew} />{/if}
			{:else if system.tab === "repositories"}
				<RepositoriesTab {session} />
			{:else if system.tab === "resources"}
				<ResourcesTab {session} resources={settings.resources} runner={settings.runner} queue={settings.queue} />
			{:else if system.tab === "processes"}
				<ProcessesTab processes={settings.processes} />
			{:else if system.tab === "projects"}
				<ProjectsTab {session} projects={settings.projects} resources={settings.resources} />
			{:else if system.tab === "actions"}
				<ActionsTab actions={settings.actions} />
			{:else if system.tab === "field-access"}
				{#if system.fieldAccess}<FieldAccessTab {session} access={system.fieldAccess} />{/if}
			{:else}
				<AccessTab {session} onshare={() => system.share()} />
			{/if}
			{#snippet failed(error, reset)}
				<div class="p-vstack" data-settings-error>
					<Alert tone="danger" title="This section could not be shown">{(error as Error)?.message || "Something went wrong"}.</Alert>
					<Button variant="secondary" size="sm" onclick={reset}>Try again</Button>
				</div>
			{/snippet}
		</svelte:boundary>
		{#if form.dirty}
			<div class="p-hstack save">
				{#if form.error}<Alert tone="danger" title={form.error} />{/if}
				<Button variant="primary" size="sm" loading={form.saving} onclick={() => void system.save()}>Save</Button>
			</div>
		{/if}
	{/if}
</div>

<!-- The session's confirms (Projects' Close and Delete forever, a canvas's Delete): one mount per session. -->
{#if session}<SessionDialogs {session} />{/if}

<style>
	.save {
		justify-content: flex-end;
		margin-top: var(--s4);
	}
</style>
