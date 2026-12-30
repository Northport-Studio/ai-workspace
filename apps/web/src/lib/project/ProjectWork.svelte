<script lang="ts">
	/* The right of a project's page, beside its chat: the work tabs (Plan, Changes, Files, App…) and the tab that shows. */
	import { Banner, Button, Popover, Select, Tabs } from "@yard/shared/ui";
	import { goto } from "$app/navigation";
	import PaneHost from "#lib/workspace/PaneHost.svelte";
	import FileWorkbench from "#lib/code/FileWorkbench.svelte";
	import AppsPanel from "#lib/apps/AppsPanel.svelte";
	import ProjectPrototypes from "#lib/canvas/ProjectPrototypes.svelte";
	import ProjectScreens from "./ProjectScreens.svelte";
	import PortsPanel from "#lib/container/PortsPanel.svelte";
	import { projectPreviews } from "#lib/container/previews.svelte.ts";
	import ProjectContext from "./ProjectContext.svelte";
	import ProjectChanges from "./ProjectChanges.svelte";
	import ProjectCrew from "./ProjectCrew.svelte";
	import ProjectApprovals from "./ProjectApprovals.svelte";
	import ProjectConversation from "./ProjectConversation.svelte";
	import { ApprovalRules } from "./project-conversation.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";

	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import ProjectModSwitches from "#lib/mods/ProjectModSwitches.svelte";
	import ModSwitchAskDialog from "#lib/mods/ModSwitchAskDialog.svelte";
	import ProjectOverview from "./ProjectOverview.svelte";
	import ProjectPlan from "./ProjectPlan.svelte";
	import ProjectResources from "./ProjectResources.svelte";
	import type { Inspect } from "#lib/inspect/inspect.svelte.ts";
	import { tabRows, visibleTabs } from "#lib/inspect/slots.ts";
	import ProjectTabsPopover from "#lib/inspect/ProjectTabsPopover.svelte";
	import type { ProjectPage } from "./project.svelte.ts";
	import type { ViewRegistry } from "#lib/views/registry.svelte.ts";
	import type { Hotkey } from "#lib/hotkeys.svelte.ts";

	interface Props {
		project: ProjectPage;
		/** The views the app knows (`viewRegistry`): a mod's own tab is drawn from it. */
		registry: ViewRegistry;
		/** Adds a tab's keys to the app's hotkeys (`hotkeys.register`); returns what takes them away. */
		register: (rows: Hotkey[]) => () => void;
		/** Inspect mode (`inspect`): its popover on the project's tabs. */
		inspect: Inspect;
	}

	let { project, registry, register, inspect }: Props = $props();
	const container = $derived(project.container!);
	const tab = $derived(project.tab);
	const root = $derived(project.root);
	const fills = $derived(tab === "files" || (tab === "apps" && !project.phone));
	/** The Crew tab's approval rules: mine, on a project I own. */
	const approvals = $derived(new ApprovalRules(container.id));
	$effect(() => {
		if (tab === "crew") approvals.load();
	});
	/** The Mods tab's switches: each mod on or off for this project. */
	const modSwitches = $derived(project.modSwitches!);
	$effect(() => {
		if (tab === "mods" && !project.modTab) void modSwitches.load();
	});
	/** Inspect mode: the tab row is the `project.tab` slot; its label opens the Project tabs popover. */
	let tabsBar = $state<HTMLDivElement | null>(null); // ui-state: where the Project tabs popover opens
	const tabsPicked = $derived(inspect.on && inspect.pickedRegion?.kind === "project.tabs");
	const shownTabs = $derived(visibleTabs(project.tabItems, inspect.hiddenTabs, project.tabValue));
	const fromMods = $derived(project.tabItems.filter((item) => project.modTabItems.some((mod) => mod.value === item.value)).length);
</script>

<PaneHost pane={project.workPane}>
<div class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg" data-project-work={project.tabValue}>
	<div bind:this={tabsBar} class="flex flex-none items-end overflow-x-auto border-b border-line px-6 max-sm:px-4" data-project-tabs data-slot="project.tabs" data-inspect-note={`${project.tabItems.length} tabs${fromMods ? `, ${fromMods} from mods` : ""}`}>
		<Tabs variant="underline" label="Work" value={project.tabValue} items={shownTabs} class="min-w-0 border-b-0" />
	</div>
	{#if tabsPicked}
		<Popover anchor={tabsBar} placement="bottom-end" width={330} gap={8} shift={-16} label="Project tabs" onclose={() => inspect.pick(null)}>
			<ProjectTabsPopover
				rows={tabRows(project.tabItems, project.modTabItems, inspect.summaries, inspect.hiddenTabs)}
				scope={inspect.scope}
				loading={inspect.loading}
				error={inspect.error}
				busy={inspect.busy}
				canEdit={project.canEdit}
				needsOf={(mod) => inspect.needsOf(mod)}
				addHref={inspect.makeHref("Add a tab to every project that shows ")}
				describing={inspect.describing}
				onscope={(scope) => (inspect.scope = scope)}
				onhide={(value, hidden) => inspect.hideTab(value, hidden)}
				onturn={(mod, on) => void inspect.turn(mod, on)}
				ondescribe={(text) => (inspect.describing = text)}
				onmake={(text) => {
					inspect.close();
					void goto(inspect.makeHref(`A project tab: ${text}`));
				}}
			/>
		</Popover>
	{/if}
	<div class={["min-h-0 min-w-0 flex-1", fills && !project.modTab ? "flex flex-col overflow-hidden" : "overflow-y-auto overflow-x-hidden"]} data-scroll data-project-panel={project.tabValue} data-project-page>
		{#if project.modTab}
			<!-- A mod's own tab: the view it added to the project, under the name it gave it. -->
			<div class="px-6 py-5 max-sm:px-4" data-project-mod-tab={project.modTab}>
				<ViewSlot {registry} workspaceId={container.workspaceId} slot="project.tab" only={project.modTab} context={{ project: container, me: project.session.user }} open={(ref) => { if (typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string") void goto(ref.href); }} />
			</div>
		{:else if tab === "overview"}
			<ProjectOverview {project} />
		{:else if tab === "changes"}
			<ProjectChanges {project} {register} />
		{:else if tab === "context"}
			<ProjectContext {project} />
		{:else if tab === "plan"}
			<ProjectPlan {project} />
		{:else if tab === "screens"}
			<div data-project-screens>{#if project.view}<ProjectScreens {project} canvas={project.view.canvas} />{/if}</div>
		{:else if tab === "sheet"}
			<ProjectResources kind="canvas" items={project.sheetItems} />
		{:else if tab === "files"}
			{#if project.roots.length > 1 || project.canEdit}
				<div class="flex min-w-0 flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-2 max-sm:px-4" data-view-bar>
					{#if project.roots.length > 1}
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Showing</span>
						<Select size="sm" placeholder="Which files" value={root?.value ?? ""} options={project.roots} class="w-[280px] max-w-full" onchange={(value) => project.goRoot(value)} />
						{#if project.worktrees.length > 0}<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden">Files the agent changed are marked A and M</span>{/if}
					{/if}
					{#if project.canEdit}<span class="ml-auto flex flex-none" data-files-take><Button variant="ghost" size="sm" disabled={container.status === "creating"} onclick={() => project.session.takeFiles(container.id)}>Take files into the workspace…</Button></span>{/if}
				</div>
			{/if}
			<div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
				{#if root && project.bench}
					{#key project.bench}
						<FileWorkbench workspaceId={container.workspaceId} bench={project.bench} target={project.wantedFile} readOnly={!project.canEdit || !!root.readonly} readOnlyReason={project.readOnlyReason} compact={project.phone} ondirtychange={(value) => (project.dirty = value)} />
					{/key}
				{/if}
			</div>
		{:else if tab === "apps"}
			<div class={["flex min-w-0 flex-col", fills ? "min-h-[320px] flex-[3] overflow-auto" : "min-h-[320px]"]} data-project-apps-panel>
				{#if project.apps}
					{#key project.apps}
						<AppsPanel view={project.apps} repos={project.repos.map((repo) => repo.slug)} readOnly={!project.canEdit} />
					{/key}
				{/if}
			</div>
			<div id="ports" class={["flex min-w-0 flex-col", fills ? "min-h-[200px] flex-[2] overflow-auto" : ""]} data-project-ports-panel>
				{#key container.id}
					<PortsPanel previews={projectPreviews(container.id)} runnerOnline={!project.offline} publishHrefs={project.publishHrefs} />
				{/key}
			</div>
		{:else if tab === "talk"}
			<ProjectConversation session={project.session} containerId={container.id} />
		{:else if tab === "mods"}
			<!-- Which mods are on for this project: opened from the project menu; the mods' own tabs are on the row. -->
			<div class="flex flex-col gap-6 px-6 py-5 max-sm:px-4" data-project-mods>
				<ProjectModSwitches switches={modSwitches.switches} loading={modSwitches.loading} error={modSwitches.error} busy={modSwitches.busy} canEdit={project.canEdit} href={(id) => `${project.base}/mods/${id}?project=${container.id}`} allHref={`${project.base}/mods?project=${container.id}`} onturn={(id, on) => void modSwitches.turn(id, on)} />
			</div>
		{:else if tab === "crew"}
			<ProjectCrew crew={project.crew} canEdit={project.session.canEdit} canOwn={project.session.isOwner} onedit={() => void openSettings("agents")} onsteer={(id) => project.showThread(id)} onretry={() => void project.crew.load()} />
			<div class="mt-6"><ProjectApprovals {approvals} /></div>
		{/if}
	</div>

	<!-- Mounted whichever tab shows: it says whether there is anything for the Screens tab and Context's count. -->
	{#if project.openable && tab !== "screens"}
		<div class="hidden" data-made={project.madeCount}>
			{#if project.view}<ProjectPrototypes canvas={project.view.canvas} oncount={(n) => (project.prototypeCount = n)} />{/if}
		</div>
	{/if}
</div>
<ModSwitchAskDialog ask={modSwitches.ask} />
</PaneHost>
