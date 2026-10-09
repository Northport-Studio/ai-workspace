<script lang="ts">
	import { BottomPanel, ConfirmDialog, GitPanelRow, Icon, ResizeHandle, Sheet, TerminalFrame, criteriaSentence } from "@yard/shared/ui";
	import { openCriteria } from "#lib/state/containers.svelte.ts";
	import { PANEL_MIN, type PanelKind } from "#lib/state/layout.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { TerminalList } from "#lib/terminal/list.svelte.ts";
	import Terminal from "#lib/terminal/Terminal.svelte";

	interface Props {
		session: WorkspaceSession;
		panel: PanelKind;
	}

	let { session, panel }: Props = $props();

	const layout = $derived(session.layout);
	const workspace = $derived(session.workspace!);
	const workspaceId = $derived(workspace.id);
	// The terminals are those of what is open: the project on its page, the workspace everywhere else.
	const project = $derived(session.openContainerDto);
	const place = $derived(project?.slug ?? null);
	const settingUp = $derived(project?.status === "creating");
	const list = $derived(new TerminalList(workspaceId, place));
	const current = $derived(list.current);

	$effect(() => {
		if (panel === "terminal" && session.runnerOnline && !settingUp) void list.load();
	});

	/** Delete on a terminal's tab closes it, as its × does, while there is more than one. */
	function closeKey(event: KeyboardEvent, key: string) {
		if ((event.key !== "Delete" && event.key !== "Backspace") || list.tabs.length < 2) return;
		event.preventDefault();
		void list.close(key);
	}

	async function addTerminal() {
		const error = await list.add();
		if (error) session.toast(error, "error");
	}

	// One row per worktree a container works in.
	const worktrees = $derived(session.containers.flatMap((container) => container.repos.filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved).map((repo) => ({ container, repo }))));

	type Worktree = (typeof worktrees)[number];
	/** A finished container's pushed branch without a pull request can get one from here. */
	const needsPr = ({ container, repo }: Worktree) => container.status === "done" && repo.pushed && repo.commits > 0 && repo.pr?.state !== "open" && repo.pr?.state !== "merged";

	/** The worktree whose "Open PR" waits for a confirmation: its project has spec criteria open, so the pull requests would be drafts. */
	let confirming = $state<Worktree | null>(null);

	async function openPr(worktree: Worktree, confirmed = false) {
		const containers = session.containerState;
		if (!containers) return;
		const { container } = worktree;
		if (!confirmed && openCriteria(container) > 0) {
			confirming = worktree;
			return;
		}
		if (await containers.openPrs(container.id, confirmed ? { allowOpenCriteria: true } : {})) session.toast(confirmed ? "Draft pull requests opened" : "Pull requests opened");
		else session.toast(containers.error ?? "The pull request could not be opened.", "error");
	}

	const TAB = "h-8 flex-none whitespace-nowrap rounded-control border-none px-[10px] text-small transition-colors duration-100";
</script>

{#snippet tabStrip()}
		<!-- The tab list holds only the tabs: "New terminal" sits after it, and a tab's × is for the pointer (Delete closes the focused tab). -->
		<div class="flex min-w-0 items-center gap-[2px] overflow-x-auto">
			<div role="tablist" aria-label={panel === "terminal" ? "Terminals" : "Git"} class="flex flex-none items-center gap-[2px]">
				{#if panel === "terminal"}
					{#each list.tabs as tab (tab.key)}
						{@const active = current?.key === tab.key}
						<span class={["flex flex-none items-center rounded-control transition-colors duration-100", active ? "bg-surface-hover text-fg" : "text-fg-muted hover:text-fg"]}>
							<button type="button" role="tab" aria-selected={active} aria-keyshortcuts={list.tabs.length > 1 ? "Delete" : undefined} class={[TAB, "bg-transparent text-inherit", list.tabs.length > 1 && "pr-[4px]"]} onclick={() => (list.active = tab.key)} onkeydown={(event) => closeKey(event, tab.key)}>{tab.title}</button>
							{#if list.tabs.length > 1}
								<button type="button" aria-label="Close {tab.title}" aria-hidden="true" tabindex="-1" title="Close terminal" class="mr-[3px] grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" onclick={() => void list.close(tab.key)}><Icon name="close" size={14} /></button>
							{/if}
						</span>
					{/each}
				{:else}
					<button type="button" role="tab" aria-selected="true" class={[TAB, "bg-surface-hover text-fg"]}>Worktrees</button>
				{/if}
			</div>
			{#if panel === "terminal"}
				<button type="button" aria-label="New terminal" title="New terminal" disabled={list.adding || settingUp || !session.runnerOnline} class="grid size-8 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-100 hover:bg-surface-hover hover:text-fg disabled:opacity-50" onclick={() => void addTerminal()}><Icon name="plus" size={16} /></button>
			{/if}
		</div>
{/snippet}

{#snippet panelBody()}
	{#if panel === "terminal"}
		{#if settingUp}
			<TerminalFrame message="This project is still being set up. Its terminal opens when it is ready." />
		{:else if session.runnerOnline}
			<!-- Keyed on the tab, not its terminal: a shell that is replaced keeps its tab. -->
			{#key current?.key}
				{#if current}
					{@const key = current.key}
					<Terminal {workspaceId} container={place} terminalId={() => list.idFor(key)} active />
				{/if}
			{/key}
		{:else}
			<TerminalFrame message="Runner offline. The terminal comes back when it reconnects." />
		{/if}
	{:else}
		<div class="flex flex-col gap-[6px] px-[12px] py-[8px]" data-git-panel>
			{#each worktrees as row (row.container.id + row.repo.repoId)}
				{@const { container, repo } = row}
				<GitPanelRow
					repo={repo.fullName}
					container={container.title}
					branch={repo.branch}
					additions={repo.additions}
					deletions={repo.deletions}
					actionLabel={needsPr(row) ? "Open PR" : "View diff"}
					actionDisabled={!!session.containerState?.isBusy(container.id, "prs") || (needsPr(row) && !session.canEdit)}
					onaction={() => (needsPr(row) ? void openPr(row) : session.openContainer(container.id, container.slug, "git"))}
				/>
			{:else}
				<span class="text-small text-fg-muted">No project worktrees yet.</span>
			{/each}
		</div>
	{/if}
{/snippet}

{#if viewport.phone}
	<!-- A phone has no room for a strip under the page: the terminal or git fills the screen, with a close button. -->
	<Sheet title={panel === "terminal" ? "Terminal" : "Git"} data={{ "data-panel": panel, "data-panel-sheet": "" }} onclose={() => layout.closePanel()}>
		{#snippet header()}{@render tabStrip()}{/snippet}
		{@render panelBody()}
	</Sheet>
{:else}
<!-- The design has no strip above the panel: the handle lies over its top edge and shows on hover or focus (always on a narrow or touch screen). -->
<div class="relative z-10 h-0 flex-none">
	<div class={["absolute inset-x-0 -top-[3px] transition-opacity duration-100 focus-within:opacity-100 hover:opacity-100", viewport.narrow || viewport.touch ? "opacity-100" : "opacity-0"]} data-panel-handle>
		<ResizeHandle direction="vertical" side="left" label="Resize panel" value={layout.panelHeight} min={PANEL_MIN} ondragstart={() => layout.startResize("panel")} ondrag={(delta) => layout.resize("panel", delta)} ondragend={() => layout.endResize()} />
	</div>
</div>
<div class="contents" data-panel={panel}>
	<BottomPanel height={layout.panelHeight} onclose={() => layout.closePanel()}>
		{#snippet tabs()}{@render tabStrip()}{/snippet}
		{@render panelBody()}
	</BottomPanel>
</div>
{/if}

{#if confirming}
	{@const container = confirming.container}
	<ConfirmDialog
		title="Open draft pull requests?"
		body={`${criteriaSentence(container.criteria, container.criteria.open)}. Pull requests open as drafts, with these criteria listed first; Yard marks them ready for review once the criteria are ticked or accepted.`}
		confirmLabel="Open draft PRs"
		onconfirm={() => {
			const row = confirming!;
			confirming = null;
			void openPr(row, true);
		}}
		oncancel={() => (confirming = null)}
	/>
{/if}
