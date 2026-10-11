<script lang="ts">
	/*
	 * The settings of one workspace: a wide dialog with a tab per subject (a tab strip and the whole window on a phone).
	 * Which tab shows is the caller's to say (the address carries it, see `#lib/settings/tabs.ts`); every tab is its own
	 * component over a model in `#lib/settings/*.svelte.ts`, and the models live as long as the dialog is open.
	 */
	import { onMount } from "svelte";
	import { Banner, Button, DialogFooter, Icon, IconButton, Modal, TabRail } from "@yard/shared/ui";
	import WorkspaceAppsTab from "#lib/apps/WorkspaceAppsTab.svelte";
	import AccessTab from "#lib/settings/AccessTab.svelte";
	import GeneralTab from "#lib/settings/GeneralTab.svelte";
	import ProcessesTab from "#lib/settings/ProcessesTab.svelte";
	import ProjectsTab from "#lib/settings/ProjectsTab.svelte";
	import RepositoriesTab from "#lib/settings/RepositoriesTab.svelte";
	import ResourcesTab from "#lib/settings/ResourcesTab.svelte";
	import RunnerTab from "#lib/settings/RunnerTab.svelte";
	import { WorkspaceSettings } from "#lib/settings/settings.svelte.ts";
	import { SETTINGS_TABS, type SettingsTab } from "#lib/settings/tabs.ts";
	import type { WorkspaceDto, WorkspaceSession } from "#lib/state/workspace.svelte.ts";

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
	}

	let { session, tab, project = null, ontab, onsaved, onarchived, onshare, onclose }: Props = $props();

	// svelte-ignore state_referenced_locally
	const settings = new WorkspaceSettings(session);
	const form = settings.form;
	const workspace = $derived(session.workspace!);
	const items = $derived(SETTINGS_TABS.map((item) => (item.value === "projects" && settings.projects.closed.length > 0 ? { ...item, count: settings.projects.closed.length } : { ...item })));

	// The dialog opens with the tab that is on focused (the shell focuses the first control, which is the first tab).
	onMount(() => {
		const timer = setTimeout(() => document.getElementById(`settings-tab-${tab}`)?.focus({ preventScroll: true }), 0);
		return () => clearTimeout(timer);
	});

	async function save() {
		if (!form.dirty) return onclose();
		const saved = await form.save();
		if (saved) onsaved(saved);
	}
</script>

<Modal width={880} height={620} sheet label="Workspace settings" onclose={() => !form.saving && onclose()}>
	<div class="relative flex min-h-0 flex-1 flex-col" data-dialog="workspace-settings" data-settings-tab={tab}>
		<div class="flex flex-none flex-col gap-[2px] border-b border-line py-[14px] pl-[20px] pr-[56px]">
			<h2 class="m-0 text-body font-semibold">Workspace settings</h2>
			<p class="m-0 truncate text-small text-fg-muted">{workspace.name}</p>
		</div>
		<div class="flex min-h-0 flex-1 max-sm:flex-col">
			<TabRail {items} value={tab} label="Settings" onchange={(value) => ontab(value as SettingsTab)} />
			<div id="settings-panel" role="tabpanel" aria-labelledby="settings-tab-{tab}" class="flex min-h-0 min-w-0 flex-1 flex-col gap-[20px] overflow-y-auto px-[20px] py-[16px]" data-settings-panel={tab}>
				<!-- A tab that fails to render says so here, instead of taking the whole page to the error screen. -->
				<svelte:boundary onerror={(error) => console.error("workspace settings:", error)}>
				{#if tab === "general"}
					<GeneralTab {session} {form} onsave={save} {onarchived} />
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
				{:else if tab === "apps"}
					<WorkspaceAppsTab apps={settings.apps} />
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
			</div>
		</div>
		<DialogFooter justify="between">
			<span class="min-w-0 truncate text-small text-fg-muted" data-settings-unsaved>
				{#if form.dirty}Unsaved changes{:else if settings.resources.limitsDirty}Limits changed, not applied yet{/if}
			</span>
			<Button variant="primary" size="sm" class="!px-[14px]" loading={form.saving} onclick={save}>{form.dirty ? "Save" : "Done"}</Button>
		</DialogFooter>
		<!-- Last in the document, so the dialog opens with the tabs focused, not this. -->
		<div class="absolute right-[14px] top-[14px]"><IconButton label="Close settings" variant="bare" onclick={() => !form.saving && onclose()}><Icon name="close" size={14} /></IconButton></div>
	</div>
</Modal>
