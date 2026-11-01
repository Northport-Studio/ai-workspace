<script lang="ts">
	import { untrack } from "svelte";
	import { ConfirmDialog, GitPanelRow, Icon, Menu, MenuItem, Status, TerminalFrame, Tabs, criteriaSentence } from "@yard/shared/ui";
	import { openCriteria } from "#lib/state/containers.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { ChatController } from "#lib/chat/chat.svelte.ts";
	import { agentTabTitle, agentTerminalRequest, TerminalList, type TerminalTab } from "#lib/terminal/list.svelte.ts";
	import Terminal from "#lib/terminal/Terminal.svelte";

	interface Props {
		session: WorkspaceSession;
		panel: "terminal" | "git";
		/** The project whose terminals these are (`?project=<slug>`); none is the workspace's. */
		project: string | null;
		base: string;
	}

	let { session, panel, project: projectSlug, base }: Props = $props();

	const workspace = $derived(session.workspace!);
	const workspaceId = $derived(workspace.id);
	const project = $derived(projectSlug ? (session.containerState?.bySlug(projectSlug) ?? null) : null);
	const place = $derived(projectSlug);
	const settingUp = $derived(project?.status === "creating");
	const list = $derived(new TerminalList(workspaceId, place));
	const current = $derived(list.current);

	/** The chats here whose agent runs in a terminal session: when one starts or ends, its tab comes or goes, for everyone. */
	const agentChats = $derived(
		session.chatTabs.chats
			.filter((chat) => chat.status === "terminal")
			.map((chat) => chat.id)
			.join(),
	);

	$effect(() => {
		void agentChats;
		if (panel === "terminal" && session.runnerOnline && !settingUp) void list.load();
	});

	// "Show terminal" in a chat: the panel opens on that agent's tab.
	$effect(() => {
		const wanted = agentTerminalRequest.current;
		if (panel !== "terminal" || !wanted || wanted.workspaceId !== workspaceId) return;
		const current = list;
		untrack(() => {
			agentTerminalRequest.current = null;
			current.showAgent(wanted.terminalId, wanted.chatId, wanted.container);
			void current.load();
		});
	});

	/** Delete on a terminal's tab closes it, as its × does: a shell while there is more than one, an agent's always (it only detaches). */
	function closeKey(event: KeyboardEvent, tab: TerminalTab) {
		if ((event.key !== "Delete" && event.key !== "Backspace") || !list.closable(tab)) return;
		event.preventDefault();
		void list.close(tab.key);
	}

	/** The chat of an agent's terminal, for its state and for "End session". */
	function chatOf(tab: TerminalTab) {
		if (!tab.agent) return null;
		const containerId = tab.container ? (session.containerState?.bySlug(tab.container)?.id ?? null) : null;
		return session.chats.peek(tab.agent.chatId) ?? session.chats.controller(tab.agent.chatId, containerId);
	}

	/** The agent answers in its terminal right now: the tab's running indicator. */
	function agentWorking(tab: TerminalTab): boolean {
		const live = tab.agent ? session.chats.peek(tab.agent.chatId)?.live : null;
		return !!live && (!!live.text || live.activity.some((step) => !step.done));
	}

	/** An agent's tab's menu: where it hangs from, and which tab. */
	let agentMenu = $state.raw<{ anchor: HTMLElement; tab: TerminalTab; chat: ChatController | null } | null>(null);

	function openAgentMenu(anchor: HTMLElement, tab: TerminalTab) {
		if (agentMenu?.tab.key === tab.key) return void (agentMenu = null);
		const chat = chatOf(tab);
		if (chat && !chat.loaded && !chat.loading) void chat.load();
		agentMenu = { anchor, tab, chat };
	}

	async function endSession(chat: ChatController | null) {
		agentMenu = null;
		if (chat && (await chat.endTerminal())) session.toast("Ending the agent's terminal session…");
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
								onkeydown={(event) => closeKey(event, tab)}
								oncontextmenu={tab.agent
									? (event) => {
											event.preventDefault();
											openAgentMenu(event.currentTarget as HTMLElement, tab);
										}
									: undefined}
							>
								{#if tab.agent}
									<span class="inline-flex h-6 flex-none items-center gap-[4px] rounded-control border border-line px-[6px] text-small text-fg-muted" data-terminal-agent-badge><Icon name="terminal" size={14} />Agent</span>
									<span class="max-w-[220px] truncate">{name}</span>
									{#if agentWorking(tab)}<Status variant="icon" tone="info" label="Agent working" />{/if}
								{:else}
									{tab.title}
								{/if}
							</button>
							{#if tab.agent}
								<button type="button" aria-label="Agent terminal actions" aria-haspopup="menu" title="Agent terminal actions" class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" data-terminal-agent-menu onclick={(event) => openAgentMenu(event.currentTarget as HTMLElement, tab)}><Icon name="dots" size={14} /></button>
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
					<Terminal {workspaceId} container={current.agent ? (current.container ?? null) : place} terminalId={() => list.idFor(key)} agent={!!current.agent} active />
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

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="terminal" data-panel={panel}>
	<div class="flex min-h-10 flex-none items-center gap-2 border-b border-line px-2">
		<Tabs variant="pill" label="Terminal or Git" value={panel} items={[{ value: "terminal", label: "Terminal", icon: "terminal", href: `${base}/terminal${projectSlug ? `?project=${encodeURIComponent(projectSlug)}` : ""}` }, { value: "git", label: "Git", icon: "branch", href: `${base}/terminal?${projectSlug ? `project=${encodeURIComponent(projectSlug)}&` : ""}view=git` }]} />
		<span class="min-w-0 flex-1">{@render tabStrip()}</span>
	</div>
	<div class="flex min-h-0 flex-1 flex-col overflow-auto" data-panel-body>{@render panelBody()}</div>
</div>

{#if agentMenu}
	{@const tab = agentMenu.tab}
	{@const chat = agentMenu.chat}
	<Menu anchor={agentMenu.anchor} placement="bottom-start" width={240} label="Agent terminal" onclose={() => (agentMenu = null)}>
		<MenuItem onselect={() => ((agentMenu = null), void list.close(tab.key))}>Close tab</MenuItem>
		{#if !chat?.loaded || chat.mine}
			<MenuItem tone="danger" disabled={!!chat?.endingTerminal} onselect={() => void endSession(chat)}>End session</MenuItem>
		{/if}
	</Menu>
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
