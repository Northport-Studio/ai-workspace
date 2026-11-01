<script lang="ts">
	import { ConfirmDialog, GitPanelRow, Icon, Menu, MenuItem, Status, TerminalFrame, Tabs } from "@yard/shared/ui";
	import { agentTabTitle } from "#lib/terminal/list.svelte.ts";
	import Terminal from "#lib/terminal/Terminal.svelte";
	import { terminalPage, type TerminalPageProps } from "./terminal-page.svelte.ts";

	let props: TerminalPageProps = $props();
	const view = terminalPage(() => props);
	const { panel, project: projectSlug, base, embedded = false } = $derived(props);
	const session = $derived(view.session);
	const list = $derived(view.list);
	const current = $derived(view.current);
	const settingUp = $derived(view.settingUp);
	const TAB = "h-8 flex-none whitespace-nowrap rounded-control border-none px-[10px] text-small transition-colors duration-100";
</script>

{#snippet tabStrip()}
		<!-- The tab list holds only the tabs: "New terminal" sits after it, and a tab's × is for the pointer (Delete closes the focused tab). -->
		<div class="flex min-w-0 items-center gap-[2px] overflow-x-auto">
			<div role="tablist" aria-label={panel === "terminal" ? "Terminals" : "Git"} class="flex flex-none items-center gap-[2px]">
				{#if panel === "terminal"}
					{#each list.tabs as tab (tab.key)}
						{@const active = current?.key === tab.key}
						{@const closable = list.closable(tab)}
						{@const name = tab.agent ? agentTabTitle(tab.title) : tab.title}
						<span class={["flex flex-none items-center rounded-control transition-colors duration-100", active ? "bg-surface-hover text-fg" : "text-fg-muted hover:text-fg"]} data-terminal-tab={tab.agent ? "agent" : "shell"} data-terminal-tab-chat={tab.agent?.chatId}>
							<button
								type="button"
								role="tab"
								aria-selected={active}
								aria-label={tab.agent ? `Agent: ${name}` : undefined}
								aria-keyshortcuts={closable ? "Delete" : undefined}
								title={tab.agent ? `The agent of the chat “${name}”, in its terminal` : undefined}
								class={[TAB, "bg-transparent text-inherit", (closable || tab.agent) && "pr-[4px]", tab.agent && "inline-flex items-center gap-[6px] pl-[6px]"]}
								onclick={() => (list.active = tab.key)}
								onkeydown={(event) => view.closeKey(event, tab)}
								oncontextmenu={tab.agent
									? (event) => {
											event.preventDefault();
											view.openAgentMenu(event.currentTarget as HTMLElement, tab);
										}
									: undefined}
							>
								{#if tab.agent}
									<span class="inline-flex h-6 flex-none items-center gap-[4px] rounded-control border border-line px-[6px] text-small text-fg-muted" data-terminal-agent-badge><Icon name="terminal" size={14} />Agent</span>
									<span class="max-w-[220px] truncate">{name}</span>
									{#if view.agentWorking(tab)}<Status variant="icon" tone="info" label="Agent working" />{/if}
								{:else}
									{tab.title}
								{/if}
							</button>
							{#if tab.agent}
								<button type="button" aria-label="Agent terminal actions" aria-haspopup="menu" title="Agent terminal actions" class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" data-terminal-agent-menu onclick={(event) => view.openAgentMenu(event.currentTarget as HTMLElement, tab)}><Icon name="dots" size={14} /></button>
							{/if}
							{#if closable}
								<button type="button" aria-label="Close {name}" aria-hidden="true" tabindex="-1" title={tab.agent ? "Close the tab (the agent keeps running)" : "Close terminal"} class="mr-[3px] grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" data-terminal-tab-close onclick={() => void list.close(tab.key)}><Icon name="close" size={14} /></button>
							{/if}
						</span>
					{/each}
				{:else}
					<button type="button" role="tab" aria-selected="true" class={[TAB, "bg-surface-hover text-fg"]}>Worktrees</button>
				{/if}
			</div>
			{#if panel === "terminal"}
				<button type="button" aria-label="New terminal" title="New terminal" disabled={list.adding || settingUp || !session.runnerOnline} class="grid size-8 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-100 hover:bg-surface-hover hover:text-fg disabled:opacity-50" onclick={() => void view.addTerminal()}><Icon name="plus" size={16} /></button>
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
					<Terminal workspaceId={view.workspaceId} container={current.agent ? (current.container ?? null) : view.place} terminalId={() => list.idFor(key)} agent={!!current.agent} active />
				{/if}
			{/key}
		{:else}
			<TerminalFrame message="Runner offline. The terminal comes back when it reconnects." />
		{/if}
	{:else}
		<div class="flex flex-col gap-[6px] px-[12px] py-[8px]" data-git-panel>
			{#each view.worktrees as row (row.container.id + row.repo.repoId)}
				{@const { container, repo } = row}
				<GitPanelRow
					repo={repo.fullName}
					container={container.title}
					branch={repo.branch}
					additions={repo.additions}
					deletions={repo.deletions}
					actionLabel={view.needsPr(row) ? "Open PR" : "View diff"}
					actionDisabled={!!session.containerState?.isBusy(container.id, "prs") || (view.needsPr(row) && !session.canEdit)}
					onaction={() => (view.needsPr(row) ? void view.openPr(row) : session.openContainer(container.id, container.slug, "git"))}
				/>
			{:else}
				<span class="text-small text-fg-muted">No project worktrees yet.</span>
			{/each}
		</div>
	{/if}
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view={embedded ? undefined : "terminal"} data-project-terminal={embedded ? "" : undefined} data-panel={panel}>
	<div class="flex min-h-10 flex-none items-center gap-2 border-b border-line px-2">
		{#if !embedded}<Tabs variant="pill" label="Terminal or Git" value={panel} items={[{ value: "terminal", label: "Terminal", icon: "terminal", href: `${base}/terminal${projectSlug ? `?project=${encodeURIComponent(projectSlug)}` : ""}` }, { value: "git", label: "Git", icon: "branch", href: `${base}/terminal?${projectSlug ? `project=${encodeURIComponent(projectSlug)}&` : ""}view=git` }]} />{/if}
		<span class="min-w-0 flex-1">{@render tabStrip()}</span>
	</div>
	<div class="flex min-h-0 flex-1 flex-col overflow-auto" data-panel-body>{@render panelBody()}</div>
</div>

{#if view.agentMenu}
	{@const tab = view.agentMenu.tab}
	{@const chat = view.agentMenu.chat}
	<Menu anchor={view.agentMenu.anchor} placement="bottom-start" width={240} label="Agent terminal" onclose={() => (view.agentMenu = null)}>
		<MenuItem onselect={() => ((view.agentMenu = null), void list.close(tab.key))}>Close tab</MenuItem>
		{#if !chat?.loaded || chat.mine}
			<MenuItem tone="danger" disabled={!!chat?.endingTerminal} onselect={() => void view.endSession(chat)}>End session</MenuItem>
		{/if}
	</Menu>
{/if}

{#if view.confirming}
		<ConfirmDialog
		title="Open draft pull requests?"
		body={`${view.sentence}. Pull requests open as drafts, with these criteria listed first; Yard marks them ready for review once the criteria are ticked or accepted.`}
		confirmLabel="Open draft PRs"
		onconfirm={() => {
			const row = view.confirming!;
			view.confirming = null;
			void view.openPr(row, true);
		}}
		oncancel={() => (view.confirming = null)}
	/>
{/if}
