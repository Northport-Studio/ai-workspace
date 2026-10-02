<script lang="ts">
	import { BottomPanel, GitPanelRow, ResizeHandle, TerminalFrame } from "@yard/shared/ui";
	import type { PanelKind } from "#lib/state/layout.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import Terminal from "#lib/terminal/Terminal.svelte";

	interface Props {
		session: WorkspaceSession;
		panel: PanelKind;
	}

	let { session, panel }: Props = $props();

	const layout = $derived(session.layout);
	const workspace = $derived(session.workspace!);
	// The workspace's own shell, then one per container that has a directory to open a shell in.
	const terminals = $derived<(string | null)[]>([null, ...session.containers.filter((container) => container.status !== "creating").map((container) => container.slug)]);
	const terminal = $derived(terminals.includes(session.terminalTab) ? session.terminalTab : null);
	// One row per worktree a container works in.
	const worktrees = $derived(session.containers.flatMap((container) => container.repos.filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved).map((repo) => ({ container, repo }))));

	type Worktree = (typeof worktrees)[number];
	/** A finished container's pushed branch without a pull request can get one from here. */
	const needsPr = ({ container, repo }: Worktree) => container.status === "done" && repo.pushed && repo.commits > 0 && repo.pr?.state !== "open" && repo.pr?.state !== "merged";

	async function openPr({ container }: Worktree) {
		const containers = session.containerState;
		if (!containers) return;
		if (await containers.openPrs(container.id)) session.toast("Pull requests opened");
		else session.toast(containers.error ?? "The pull request could not be opened.", "error");
	}

	const TAB = "flex-none whitespace-nowrap rounded-[6px] border-none px-[10px] py-[4px] font-mono text-[11.5px] transition-colors duration-100";
</script>

<!-- The design has no strip above the panel: the handle lies over its top edge and shows on hover or focus. -->
<div class="relative z-10 h-0 flex-none">
	<div class="absolute inset-x-0 -top-[3px] opacity-0 transition-opacity duration-100 focus-within:opacity-100 hover:opacity-100">
		<ResizeHandle direction="vertical" side="left" label="Resize panel" ondragstart={() => layout.startResize("panel")} ondrag={(delta) => layout.resize("panel", delta)} ondragend={() => layout.endResize()} />
	</div>
</div>
<div class="contents" data-panel={panel}>
	<BottomPanel height={layout.panelHeight} onclose={() => layout.closePanel()}>
		{#snippet tabs()}
			<div role="tablist" aria-label={panel === "terminal" ? "Terminals" : "Git"} class="flex min-w-0 items-center gap-[2px] overflow-x-auto">
				{#if panel === "terminal"}
					{#each terminals as tab (tab ?? "")}
						{@const active = terminal === tab}
						<button type="button" role="tab" aria-selected={active} class={[TAB, active ? "bg-hover-2 text-fg" : "bg-transparent text-fg-4 hover:text-fg"]} onclick={() => (session.terminalTab = tab)}>{tab ?? "workspace"}</button>
					{/each}
				{:else}
					<button type="button" role="tab" aria-selected="true" class={[TAB, "bg-hover-2 text-fg"]}>Worktrees</button>
				{/if}
			</div>
		{/snippet}
		{#if panel === "terminal"}
			{#if session.runnerOnline}
				{#key terminal}
					<Terminal workspaceId={workspace.id} container={terminal} active />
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
					<span class="text-[12px] text-fg-4">No container worktrees yet.</span>
				{/each}
			</div>
		{/if}
	</BottomPanel>
</div>
