<script lang="ts">
	/*
	 * The settings of one workspace: a wide dialog with a tab per subject (a tab strip and the whole window on a phone).
	 * Which tab shows is the caller's to say (the address carries it, see `#lib/settings/tabs.ts`); every tab is its own
	 * component over a model in `#lib/settings/*.svelte.ts`, and the models live as long as the dialog is open.
	 */
	import { Banner, Button, DialogFooter, SettingsDialogShell } from "@yard/shared/ui";
	import AccessTab from "#lib/settings/AccessTab.svelte";
	import FieldAccessTab from "#lib/settings/FieldAccessTab.svelte";
	import GeneralTab from "#lib/settings/GeneralTab.svelte";
	import AgentsSettingsTab from "#lib/settings/AgentsSettingsTab.svelte";
	import ProcessesTab from "#lib/settings/ProcessesTab.svelte";
	import ProjectsTab from "#lib/settings/ProjectsTab.svelte";
	import ActionsTab from "#lib/settings/ActionsTab.svelte";
	import RepositoriesTab from "#lib/settings/RepositoriesTab.svelte";
	import ResourcesTab from "#lib/settings/ResourcesTab.svelte";
	import RunnerTab from "#lib/settings/RunnerTab.svelte";
	import { WorkspaceSettings } from "#lib/settings/settings.svelte.ts";
	import { SETTINGS_TABS, type SettingsTab } from "#lib/settings/tabs.ts";
	import type { WorkspaceDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { CrewState } from "#lib/crew/crew.svelte.ts";
	import type { FieldAccessState } from "#lib/insights/field-access.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** The tab on screen. */
		tab: SettingsTab;
		/** On the Resources tab: the project whose own limits to open (a chat's Resources button). */
		project?: string | null;
		/** Another tab was picked. */
		ontab: (tab: SettingsTab) => void;
		/** Saved. The slug changes with the name, so the caller may have to move to the new address. */
		onsaved: (workspace: WorkspaceDto) => void;
		onarchived: () => void;
		/** "Open Share" on the Access tab. */
		onshare: () => void;
		onclose: () => void;
		/** The Agents tab's agents, while it is open. */
		crew: CrewState | null;
		/** The Field access tab's model, while it is open. */
		fieldAccess: FieldAccessState | null;
	}

	let { session, tab, project = null, ontab, onsaved, onarchived, onshare, onclose, crew, fieldAccess }: Props = $props();

	// svelte-ignore state_referenced_locally
	const settings = new WorkspaceSettings(session);
	const form = settings.form;
	const workspace = $derived(session.workspace!);
	const items = $derived(SETTINGS_TABS.map((item) => (item.value === "projects" && settings.projects.closed.length > 0 ? { ...item, count: settings.projects.closed.length } : { ...item })));

	/** Tabs with no field that waits for Save: everything on them applies at once. */
	const SAVES_AT_ONCE = new Set<SettingsTab>(["agents", "repositories", "processes", "projects", "access", "field-access"]);

	async function save() {
		if (!form.dirty) return onclose();
		const saved = await form.save();
		if (saved) onsaved(saved);
	}
</script>

<SettingsDialogShell title="Workspace settings" subtitle={workspace.name} {items} value={tab} spacing="sections" nav="picker" onchange={(value) => ontab(value as SettingsTab)} onclose={() => !form.saving && onclose()} data-dialog="workspace-settings" data-settings-tab={tab}>
	<!-- A tab that fails to render says so here, instead of taking the whole page to the error screen. -->
	<svelte:boundary onerror={(error) => console.error("workspace settings:", error)}>
	{#if tab === "general"}
		<GeneralTab {session} {form} onsave={save} {onarchived} />
	{:else if tab === "agents"}
		{#if crew}<AgentsSettingsTab {session} {form} {crew} />{/if}
	{:else if tab === "repositories"}
		<RepositoriesTab {session} />
	{:else if tab === "runner"}
		<RunnerTab {session} {form} runner={settings.runner} onmoved={onsaved} />
	{:else if tab === "resources"}
		<ResourcesTab {session} resources={settings.resources} runner={settings.runner} queue={settings.queue} focusProject={project} />
	{:else if tab === "processes"}
		<ProcessesTab processes={settings.processes} />
	{:else if tab === "projects"}
		<ProjectsTab {session} projects={settings.projects} resources={settings.resources} />
	{:else if tab === "actions"}
		<ActionsTab actions={settings.actions} />
	{:else if tab === "field-access"}
		{#if fieldAccess}<FieldAccessTab {session} access={fieldAccess} />{/if}
	{:else}
		<AccessTab {session} {onshare} />
	{/if}
		{#snippet failed(error, reset)}
			<div class="flex flex-col items-start gap-[10px]" data-settings-error>
				<Banner tone="red">This tab could not be shown: {(error as Error)?.message || "something went wrong"}.</Banner>
				<Button variant="secondary" size="sm" onclick={reset}>Try again</Button>
			</div>
		{/snippet}
	</svelte:boundary>
	{#if form.error}<Banner tone="red">{form.error}</Banner>{/if}
	{#snippet footer()}
		<DialogFooter justify="between">
			<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-settings-unsaved>
				{#if form.dirty}Unsaved changes{:else if settings.resources.limitsDirty}Limits changed, not applied yet{:else if SAVES_AT_ONCE.has(tab)}Changes save as you make them.{/if}
			</span>
			<Button variant={form.dirty ? "primary" : "secondary"} size="sm" class="!px-[14px]" loading={form.saving} onclick={save}>{form.dirty ? "Save" : "Done"}</Button>
		</DialogFooter>
	{/snippet}
</SettingsDialogShell>
