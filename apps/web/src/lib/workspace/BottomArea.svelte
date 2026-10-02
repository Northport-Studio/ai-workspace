<script lang="ts">
	import { BottomPanel, GitPanelRow, ResizeHandle, TerminalFrame } from "@horus/shared/ui";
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
	const terminals = $derived<(string | null)[]>([null, ...session.terminalTabs]);
	// One row per worktree a container works in.
	const worktrees = $derived(session.containers.flatMap((container) => container.repos.filter((repo) => repo.mode === "worktree").map((repo) => ({ container, repo }))));

	const TAB = "flex-none whitespace-nowrap rounded-[6px] border-none px-[10px] py-[4px] font-mono text-[11.5px] leading-[1.4] transition-colors duration-100";
</script>

<ResizeHandle direction="vertical" side="left" label="Resize panel" ondragstart={() => layout.startResize("panel")} ondrag={(delta) => layout.resize("panel", delta)} ondragend={() => layout.endResize()} />
<div class="contents" data-panel={panel}>
	<BottomPanel height={layout.panelHeight} onclose={() => layout.closePanel()}>
		{#snippet tabs()}
			<div role="tablist" aria-label={panel === "terminal" ? "Terminals" : "Git"} class="flex min-w-0 items-center gap-[2px] overflow-x-auto">
				{#if panel === "terminal"}
					{#each terminals as tab (tab ?? "")}
						{@const active = session.terminalTab === tab}
						<button type="button" role="tab" aria-selected={active} class={[TAB, active ? "bg-hover-2 text-fg" : "bg-transparent text-fg-4 hover:text-fg"]} onclick={() => (session.terminalTab = tab)}>{tab ?? "workspace"}</button>
					{/each}
				{:else}
					<button type="button" role="tab" aria-selected="true" class={[TAB, "bg-hover-2 text-fg"]}>Worktrees</button>
				{/if}
			</div>
		{/snippet}
		{#if panel === "terminal"}
			{#if session.runnerOnline}
				{#key session.terminalTab}
					<Terminal workspaceId={workspace.id} container={session.terminalTab} active />
				{/key}
			{:else}
				<TerminalFrame message="Runner offline. The terminal comes back when it reconnects." />
			{/if}
		{:else}
			<div class="flex flex-col gap-[6px] px-[12px] py-[8px]" data-git-panel>
				{#each worktrees as { container, repo } (container.id + repo.repoId)}
					<GitPanelRow repo={repo.fullName} container={container.title} branch={repo.branch} additions={container.additions} deletions={container.deletions} actionLabel="View diff" onaction={() => session.openContainer(container.id, container.slug)} />
				{:else}
					<span class="text-[12px] text-fg-4">No container worktrees yet.</span>
				{/each}
			</div>
		{/if}
	</BottomPanel>
</div>
