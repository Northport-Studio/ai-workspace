<script lang="ts">
	/*
	 * The left sidebar: the workspace canvas row, one row per project with its stage and what its agent is doing,
	 * and, folded away under them, the projects that were closed (each can be reopened, or deleted for good).
	 */
	import { Menu, MenuDivider, MenuItem, SidebarClosedRow, SidebarContainerRow, SidebarSectionLabel, SidebarToggle, SidebarWorkspaceRow } from "@yard/shared/ui";
	import { activityLine, containerProgress, type ContainerDto } from "#lib/state/containers.svelte.ts";
	import FilesPanel from "#lib/files/FilesPanel.svelte";
	import { openSettings } from "#lib/settings/tabs.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "./time.ts";

	interface Props {
		session: WorkspaceSession;
		/** Width in px, or a CSS length when the sidebar lies over the canvas. */
		width: string;
		/** The workspace row was pressed: go to the workspace canvas. */
		onworkspace: () => void;
		/** The button at the top was pressed: the sidebar goes away. */
		onhide: () => void;
	}

	let { session, width, onworkspace, onhide }: Props = $props();

	const workspace = $derived(session.workspace!);
	const containers = $derived(session.containers);
	const projects = $derived(session.containerState);
	const closed = $derived(projects?.closed ?? []);
	const canEdit = $derived(session.canEdit);

	/** The project whose row menu is open, and the button it hangs from. */
	let menu = $state.raw<{ container: ContainerDto; anchor: HTMLElement } | null>(null);
	let closedOpen = $state(false);
	/** The project whose title is being typed anew in its row. */
	let renaming = $state<string | null>(null);

	async function rename(container: ContainerDto, title: string) {
		renaming = null;
		if (!projects) return;
		if (!(await projects.rename(container.id, title))) session.toast(projects.error ?? "The project could not be renamed.", "error");
	}

	function toggleClosed() {
		closedOpen = !closedOpen;
		// Read again on opening: a project closed while this tab was not listening is still listed.
		if (closedOpen) void projects?.loadClosed();
	}

	/** Quick action: the agent stops, and the project is a draft again. */
	async function stop(container: ContainerDto) {
		if (!projects) return;
		if (await projects.stop(container.id)) session.toast(`Stopped the agent of "${container.title}" · back to draft`);
		else session.toast(projects.error ?? "The agent could not be stopped.", "error");
	}

	/** Quick action: start the work on a draft, or go on with work the agent stopped short of. */
	async function start(container: ContainerDto) {
		if (!projects) return;
		if (!(await projects.start(container.id))) session.toast(projects.error ?? "The agent could not be started.", "error");
	}

	/** What starting would be for this project right now; null when it is not the next step. */
	function startLabel(container: ContainerDto): string | null {
		if (container.agentState === "running" || container.agentState === "awaiting_input") return null;
		return container.status === "draft" ? "Work" : container.status === "ready" ? "Resume" : null;
	}

	/** "+ New project": the Create spec dialog, with the blocks selected on the canvas on screen (if any) as context. */
	function newProject() {
		const blocks = session.contextBlocks;
		session.createSpec(blocks, false, blocks.length > 0 ? (session.openContainerDto?.slug ?? null) : null);
	}

	async function reopen(container: ContainerDto) {
		if (!projects) return;
		if (await projects.reopen(container.id)) {
			session.toast(`Reopened "${container.title}"`);
			session.openContainer(container.id, container.slug);
		} else session.toast(projects.error ?? "The project could not be reopened.", "error");
	}
</script>

<aside aria-label="Workspace and projects" class="box-border flex min-h-0 flex-none flex-col gap-[6px] overflow-auto bg-bg-deep px-[10px] pb-[12px] pt-[10px]" style="width:{width}" data-sidebar="left">
	<!-- The button is where "Show sidebar" appears once this is hidden, so one spot toggles it. -->
	<div class="flex flex-none items-center gap-[8px] pb-[2px]">
		<SidebarToggle side="left" label="Hide sidebar" open onclick={onhide} />
		<span class="truncate font-mono text-[10px] font-medium tracking-[.06em] text-fg-4">WORKSPACE</span>
	</div>
	<div class="contents" data-workspace-row><SidebarWorkspaceRow name={workspace.name} blockCount={session.blockCount} active={session.view === "canvas"} onselect={onworkspace} /></div>
	<SidebarSectionLabel label={`PROJECTS · ${containers.length}`}>
		{#snippet trailing()}
			{#if canEdit}
				<!-- Whatever stage the open project is at: a new one can always be started here. -->
				<button type="button" aria-label="New project" title="New project: Create spec from the selected blocks, or from instructions alone" class="-mr-[4px] rounded-[4px] border-none bg-transparent px-[4px] py-[2px] font-mono text-[10px] font-medium tracking-[.06em] text-accent-text transition-colors duration-100 hover:bg-hover hover:text-fg" data-new-project onclick={newProject}>+ NEW</button>
			{/if}
		{/snippet}
	</SidebarSectionLabel>
	{#each containers as container (container.id)}
		{@const progress = containerProgress(container)}
		{@const starts = canEdit ? startLabel(container) : null}
		{@const busy = !!projects?.isBusy(container.id)}
		<div class="contents" data-container-row={container.slug} data-status={container.status} data-agent={container.agentState} data-progress={progress?.percent} data-progress-source={progress?.source}>
			<SidebarContainerRow
				title={container.title}
				status={container.status}
				direct={container.flow === "direct"}
				agentRunning={container.agentState === "running"}
				working={container.status === "done" && container.agentState === "running"}
				needsInput={container.agentState === "awaiting_input"}
				additions={container.additions}
				deletions={container.deletions}
				active={session.view === container.slug}
				{progress}
				caption={activityLine(container) ?? progress?.current ?? (container.status === "creating" && container.agentState === "running" ? (container.flow === "direct" ? "setting up" : "writing spec.md") : undefined)}
				{busy}
				dropId={container.id}
				onselect={() => session.openContainer(container.id, container.slug)}
				onstop={canEdit && container.status === "ready" && container.agentState === "running" ? () => void stop(container) : undefined}
				onstart={starts ? () => void start(container) : undefined}
				startLabel={starts ?? undefined}
				onclose={canEdit ? () => session.closeContainer(container.id, container.slug) : undefined}
				renaming={renaming === container.id}
				onrename={(title) => void rename(container, title)}
				onrenamecancel={() => (renaming = null)}
				renameHint={`The folder and branch keep the name ${container.slug}`}
				onmenu={canEdit ? (anchor) => (menu = menu?.container.id === container.id ? null : { container, anchor }) : undefined}
			/>
		</div>
	{:else}
		<div class="mx-[6px] my-[4px] rounded-[8px] border border-dashed border-line-2 p-[11px] text-[12px] leading-[1.5] text-fg-4">"Create spec" on the canvas starts a project for a task. Select blocks first to use only those as context.</div>
	{/each}

	{#if closed.length > 0}
		<div data-closed-section={closedOpen ? "open" : "folded"} data-closed-count={closed.length}>
			<SidebarSectionLabel label={`CLOSED · ${closed.length}`} expanded={closedOpen} ontoggle={toggleClosed} />
		</div>
		{#if closedOpen}
			{#each closed as container (container.id)}
				<div class="contents" data-closed-row={container.slug}>
					<SidebarClosedRow
						title={container.title}
						closed={relativeTime(container.closedAt)}
						active={session.view === container.slug}
						busy={!!projects?.isBusy(container.id)}
						onselect={() => session.openContainer(container.id, container.slug)}
						onreopen={canEdit ? () => void reopen(container) : undefined}
						ondelete={canEdit ? () => session.deleteContainer(container.id, container.slug) : undefined}
					/>
				</div>
			{/each}
			<!-- Sizes, "Delete all" and the rest live in the workspace settings. -->
			<button type="button" class="mx-[6px] self-start rounded-[5px] border-none bg-transparent px-[4px] py-[2px] font-mono text-[10px] text-fg-5 transition-colors duration-100 hover:text-fg-2" data-closed-manage onclick={() => openSettings("projects")}>Manage…</button>
		{/if}
	{/if}

	<!-- The files of the canvas on screen (files brief): the workspace home, or the open project's directory. -->
	<FilesPanel {session} />
</aside>

{#if menu}
	{@const target = menu.container}
	<Menu anchor={menu.anchor} placement="bottom-end" width={228} label={`Actions for ${target.title}`} onclose={() => (menu = null)}>
		<MenuItem onselect={() => session.openContainer(target.id, target.slug)}>Open project</MenuItem>
		<MenuItem onselect={() => (renaming = target.id)}>Rename</MenuItem>
		<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}>{target.chatLogBlockId ? "Show chat log on canvas" : "Add chat log to canvas"}</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}>Close project</MenuItem>
		<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}>Delete…</MenuItem>
	</Menu>
{/if}
