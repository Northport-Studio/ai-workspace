<script lang="ts">
	import { BottomPanel, Button, ConfirmDialog, GitPanelRow, Icon, Menu, MenuItem, ResizeHandle, Sheet, Status, TerminalFrame } from "@yard/shared/ui";
	import { agentTabTitle } from "#lib/terminal/list.svelte.ts";
	import Terminal from "#lib/terminal/Terminal.svelte";
	import { terminalPanel, type TerminalPanelProps } from "./terminal-panel.svelte.ts";

	let props: TerminalPanelProps = $props();
	const view = terminalPanel(() => props);
	const { panel, phone, asked, height, minHeight, onclose, onresize, onresizeend, onresizereset, project } = $derived(props);
	/** Where a drag of the top edge started: it reports what it moved since. */
	let dragFrom = 0;
	/** The person pressed in the panel: a terminal that comes with a tab they pick may take the keyboard. */
	let touched = $state(false); // ui-state: the person pressed in the panel
	const session = $derived(view.session);
	const list = $derived(view.list);
	const current = $derived(view.current);
	const settingUp = $derived(view.settingUp);
	const TAB = "h-8 flex-none whitespace-nowrap rounded-(--r-2) border-none px-[10px] text-(length:--text-sm)/(--lh) transition-colors duration-100";
</script>

{#snippet tabStrip()}
		<!-- The tab list holds only the tabs: "New terminal" sits after it, and a tab's × is for the pointer (Delete closes the focused tab). -->
		<div class="flex min-w-0 items-center gap-[2px] overflow-x-auto">
			<div role="tablist" aria-label="Terminals" class="flex flex-none items-center gap-[2px]">
				{#each list.tabs as tab (tab.key)}
					{@const active = current?.key === tab.key}
					{@const closable = list.closable(tab)}
					{@const name = tab.agent ? agentTabTitle(tab.title) : tab.title}
					<span class={["flex flex-none items-center rounded-(--r-2) transition-colors duration-100", active ? "bg-(--hover) text-fg" : "text-(--text-2) hover:text-fg"]} data-terminal-tab={tab.agent ? "agent" : "shell"} data-terminal-tab-chat={tab.agent?.chatId}>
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
								<span class="inline-flex h-6 flex-none items-center gap-[4px] rounded-(--r-2) border border-line px-[6px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-terminal-agent-badge><Icon name="square-terminal" size={14} />Agent</span>
								<span class="max-w-[220px] truncate">{name}</span>
								{#if view.agentWorking(tab)}<Status variant="icon" tone="info" label="Agent working" />{/if}
							{:else}
								{tab.title}
							{/if}
						</button>
						{#if tab.agent}
							<button type="button" aria-label="Agent terminal actions" aria-haspopup="menu" title="Agent terminal actions" class="grid size-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" data-terminal-agent-menu onclick={(event) => view.openAgentMenu(event.currentTarget as HTMLElement, tab)}><Icon name="ellipsis" size={14} /></button>
						{/if}
						{#if closable}
							<button type="button" aria-label="Close {name}" aria-hidden="true" tabindex="-1" title={tab.agent ? "Close the tab (the agent keeps running)" : "Close terminal"} class="mr-[3px] grid size-6 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" data-terminal-tab-close onclick={() => void list.close(tab.key)}><Icon name="x" size={14} /></button>
						{/if}
					</span>
				{/each}
			</div>
			<button type="button" aria-label="New terminal" title="New terminal" disabled={list.adding || settingUp || !session.runnerOnline} class="grid size-8 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) transition-colors duration-100 hover:bg-(--hover) hover:text-fg disabled:opacity-50" onclick={() => void view.addTerminal()}><Icon name="plus" size={16} /></button>
		</div>
{/snippet}

{#snippet panelBody()}
	{#if panel === "terminal"}
		{#if view.setup?.state === "failed"}
			<div class="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-2.5 bg-bg p-4 text-center font-sans text-(length:--text-md)/(--lh) text-(--text-2)" role="status" data-terminal-setup-failed>
				<p class="m-0 max-w-[560px] break-words">{view.setup.message}</p>
				{#if view.canRetrySetup}<Button variant="secondary" size="sm" onclick={() => view.retrySetup()}>Retry setup</Button>{/if}
			</div>
		{:else if view.setup}
			<TerminalFrame message={view.setup.message} />
		{:else if session.runnerOnline}
			<!-- Keyed on the tab, not its terminal: a shell that is replaced keeps its tab. -->
			{#key current?.key}
				{#if current}
					{@const key = current.key}
					<Terminal workspaceId={view.workspaceId} container={current.agent ? (current.container ?? null) : view.place} terminalId={() => list.idFor(key)} agent={!!current.agent} active takeFocus={asked || touched} />
				{/if}
			{/key}
		{:else}
			<TerminalFrame message="Computer offline. The terminal comes back when it reconnects." />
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
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">No project worktrees yet.</span>
			{/each}
		</div>
	{/if}
{/snippet}

<!-- The bar's Git and Terminal buttons switch between the panels: the header only names the open one, and a terminal adds its tabs. -->
{#snippet panelTabs()}
	<span class="flex h-8 flex-none items-center gap-[6px] px-[6px] text-(length:--text-sm)/(--lh) text-fg" data-panel-title><Icon name={panel === "terminal" ? "terminal" : "branch"} size={14} />{panel === "terminal" ? "Terminal" : "Git"}</span>
	{#if panel === "terminal"}<span class="min-w-0 flex-1">{@render tabStrip()}</span>{/if}
{/snippet}

{#if phone}
	<!-- A phone has no room for a strip under the page: the terminal or git fills the screen, with a close button. -->
	<Sheet title={panel === "terminal" ? "Terminal" : "Git"} data={{ "data-panel": panel, "data-panel-sheet": "" }} {onclose}>
		<div class="flex min-h-0 flex-1 flex-col" data-project-terminal={project ? "" : undefined} onpointerdowncapture={() => (touched = true)} role="presentation">
			{#if panel === "terminal"}<div class="flex min-h-11 flex-none items-center gap-2 border-b border-line px-2">{@render tabStrip()}</div>{/if}
			<div class="flex min-h-0 flex-1 flex-col overflow-auto" data-panel-body>{@render panelBody()}</div>
		</div>
	</Sheet>
{:else}
	<!-- Nothing above the panel: the handle lies over its top edge and shows on hover or focus. -->
	<div class="relative z-10 h-0 flex-none">
		<div class="absolute inset-x-0 -top-[3px] opacity-0 transition-opacity duration-100 focus-within:opacity-100 hover:opacity-100" data-panel-handle>
			<ResizeHandle direction="vertical" side="left" label="Resize panel" value={height} min={minHeight} title="Drag to resize, double-click to reset" ondragstart={() => (dragFrom = height)} ondrag={(delta) => onresize(dragFrom - delta)} ondragend={onresizeend} onreset={onresizereset} />
		</div>
	</div>
	<div class="contents" data-panel={panel} data-project-terminal={project ? "" : undefined} onpointerdowncapture={() => (touched = true)} role="presentation">
		<BottomPanel {height} {onclose} tabs={panelTabs}>
			<div class="flex min-h-0 flex-1 flex-col overflow-auto" data-panel-body>{@render panelBody()}</div>
		</BottomPanel>
	</div>
{/if}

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
