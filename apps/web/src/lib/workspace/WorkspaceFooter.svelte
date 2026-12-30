<script lang="ts">
	/*
	 * The slim bar under the work. A phone has room for the hash (its tooltip says the branch), the unsaved pill and the status: the rest is in "…".
	 * What it does is `workspace-footer.svelte.ts`.
	 */
	import { ConfirmDialog, Dot, FooterBar, FooterButton, HealthCard, HistoryList, Icon, IconButton, Menu, MenuDivider, MenuItem, Popover, SavePanel } from "@yard/shared/ui";
	import DesktopDownloadButtons from "#lib/runners/DesktopDownloadButtons.svelte";
	import CommitDiffOverlay from "./CommitDiffOverlay.svelte";
	import { workspaceFooter, type WorkspaceFooterProps } from "./workspace-footer.svelte.ts";

	let props: WorkspaceFooterProps = $props();
	const bar = workspaceFooter(() => props);
	const { session, place, canTerminal, onfeedback, chats } = $derived(props);
	const open = $derived(bar.open);
	const panel = $derived(bar.layout.panel);
	const conflictWord = $derived(`${bar.conflictCount} conflict${bar.conflictCount === 1 ? "" : "s"}`);
</script>

<FooterBar>
	{#snippet left()}
		<FooterButton data={{ "data-footer-history": "" }} icon="git-branch" code={bar.headHash ?? undefined} label={bar.headHash ? (bar.phone ? "" : "on main") : "No history"} tip={bar.headHash && bar.phone ? `${bar.headHash} on main` : undefined} active={open?.what === "history"} onclick={bar.fromEvent("history")} />
		{#if bar.canSave}
			<FooterButton data={{ "data-footer-unsaved": "", "data-waiting": bar.away ? "" : undefined }} tip={bar.away ? bar.AWAY_TEXT : undefined} label={bar.unsavedLabel} tone="warn" active={open?.what === "save"} onclick={bar.fromEvent("save")} />
		{/if}
		{#if bar.phone}
			<span class="flex flex-none" data-footer-more>
				<IconButton label={bar.conflictCount ? `More, ${conflictWord}` : "More"} size={44} active={open?.what === "more"} class="relative" onclick={(event: MouseEvent) => bar.toggle("more", (bar.moreButton = event.currentTarget as HTMLElement))}>
					<Icon name="ellipsis" size={20} />
					{#if bar.conflictCount > 0}<Dot tone="danger" class="absolute right-2 top-2" />{/if}
				</IconButton>
			</span>
		{:else}
			{#if bar.conflictCount > 0}
				<!-- Two changes to one file that could not be merged wait for someone to decide. -->
				<FooterButton data={{ "data-footer-conflicts": "" }} label={conflictWord} dot="danger" active={place === "conflicts"} onclick={() => session.openConflict()} />
			{/if}
			<FooterButton data={{ "data-footer-git": "" }} label="Git" icon="git-branch" active={panel === "git"} onclick={() => bar.layout.togglePanel("git")} />
			{#if canTerminal}<FooterButton data={{ "data-footer-terminal": "" }} label="Terminal" icon="square-terminal" active={panel === "terminal"} onclick={() => bar.layout.togglePanel("terminal")} />{/if}
		{/if}
	{/snippet}
	{#snippet right()}
		{#if !bar.phone && chats}
			<FooterButton data={{ "data-chat-button": "", "data-chat-button-unread": chats.unread ? String(chats.unread) : undefined, "aria-expanded": String(chats.open) }} icon="message-square" label={chats.unread ? `Chats · ${chats.unread} unread` : "Chats"} active={chats.open} onclick={chats.toggle} />
		{/if}
		{#if !bar.phone && bar.downloads}
			<FooterButton data={{ "data-footer-desktop": "" }} icon="download" label="Desktop app" active={open?.what === "desktop"} onclick={bar.fromEvent("desktop")} />
		{/if}
		{#if !bar.phone}
			<FooterButton data={{ "data-feedback-button": "", "data-footer-feedback": "" }} label="Send feedback" onclick={onfeedback} />
		{/if}
		<!-- One status for the connection, the runner and storage (its card: the round trips, how busy the machine is and the rest). The runner itself is in the Runners pill. -->
		<span class="flex min-w-0 items-center" data-footer-runner-status>
			<FooterButton data={{ "data-footer-status": bar.status.dot, "data-lagging": bar.lag ?? undefined, "data-load": bar.load?.level ?? "normal", "data-load-source": bar.loadSource ?? undefined }} label={bar.status.label} dot={bar.status.dot} active={open?.what === "health"} onclick={bar.fromEvent("health")} />
		</span>
	{/snippet}
</FooterBar>

{#if open?.what === "more"}
	<Menu anchor={open.anchor} placement="top-start" width={240} label="More" onclose={bar.close}>
		<MenuItem onselect={() => bar.fromMore("history")}><span data-footer-item="history">History</span></MenuItem>
		<MenuItem onselect={() => (bar.close(), bar.layout.openPanel("git"))}><span data-footer-item="git">Git</span></MenuItem>
		{#if canTerminal}<MenuItem onselect={() => (bar.close(), bar.layout.openPanel("terminal"))}><span data-footer-item="terminal">Terminal</span></MenuItem>{/if}
		<MenuItem onselect={() => (bar.close(), bar.goRunners())}><span data-footer-item="runner">Computers</span></MenuItem>
		{#if bar.downloads}<MenuItem onselect={() => bar.fromMore("desktop")}><span data-footer-item="desktop">Desktop app</span></MenuItem>{/if}
		<MenuItem onselect={() => (bar.close(), onfeedback())}><span data-footer-item="feedback">Send feedback</span></MenuItem>
		{#if bar.conflictCount > 0}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (bar.close(), session.openConflict())}><span data-footer-item="conflicts">{conflictWord}</span></MenuItem>
		{/if}
	</Menu>
{/if}


{#if open?.what === "desktop" && bar.downloads}
	<Popover anchor={open.anchor} placement="top-end" gap={8} width={300} padding={12} label="Download Yard for desktop" onclose={bar.close}>
		<div class="flex flex-col gap-3" data-footer-desktop-panel>
			<p class="m-0 text-(length:--text-sm)/(--lh)">Runs workspaces on this computer and keeps it connected.</p>
			<DesktopDownloadButtons downloads={bar.downloads} stacked />
			<div class="flex items-center justify-between gap-2 text-(length:--text-sm)/(--lh)">
				<a class="text-accent-text underline-offset-2 hover:underline" href={bar.DESKTOP_DOCS} data-footer-desktop-docs>Install guide</a>
				<a class="text-accent-text underline-offset-2 hover:underline" href={bar.connectHref} onclick={bar.close} data-footer-desktop-connect>Connect a machine</a>
			</div>
		</div>
	</Popover>
{/if}

{#if open?.what === "history"}
	<Popover anchor={open.anchor} placement="top-start" gap={8} width={380} padding={8} maxHeight={320} label="Workspace history" onclose={bar.close}>
		<div data-footer-history-list><HistoryList commits={bar.commits} canRevert={bar.canRevert} loading={bar.historyLoading} empty={bar.emptyHistory} onrevert={bar.askRevert} onopen={bar.canOpenCommit ? bar.openCommit : undefined} /></div>
	</Popover>
{/if}

{#if open?.what === "health"}
	{@const health = bar.health}
	<Popover anchor={open.anchor} placement="top-end" gap={8} width={300} padding={0} label="Workspace health" onclose={bar.close}>
		<HealthCard
			tab={bar.healthTab}
			ontab={(tab) => (bar.healthTab = tab)}
			apiMs={health.apiRttMs}
			runnerMs={health.runnerRttMs}
			lastReply={bar.lastReply}
			replyAge={bar.replyAge}
			trips={health.trips}
			runner={!session.ready ? "none" : session.runnerOnline ? "online" : "offline"}
			host={session.runnerOnline ? health.host : null}
			load={session.runnerOnline ? health.load : null}
			boxes={session.runnerOnline ? health.boxes : null}
			onlimits={bar.limits}
			readOnly={session.ready && (!session.runnerOnline || bar.lag !== null)}
			lag={bar.lagText}
			persisted={!!session.lastSyncedAt}
			lastSync={bar.synced || null}
			sizeWarning={bar.sizeWarning}
		/>
	</Popover>
{/if}

{#if open?.what === "save"}
	<Popover anchor={open.anchor} placement="top-start" gap={8} width={340} padding={12} label="Save to history" onclose={bar.close}>
		<SavePanel changes={bar.dirty} message={bar.message} busy={bar.saving} blocked={bar.away ? bar.AWAY_TEXT : undefined} oninput={(value) => (bar.message = value)} onsave={bar.save} />
	</Popover>
{/if}

{#if bar.viewing}
	{@const shown = bar.viewing}
	<CommitDiffOverlay commit={shown.commit} diff={shown.diff} onrevert={!shown.commit.isHead && bar.canRevert ? () => bar.askRevert(shown.commit.sha) : undefined} onclose={() => (bar.viewing = null)} />
{/if}

{#if bar.reverting}
	<ConfirmDialog title={`Revert to ${bar.reverting.short}?`} body={`The canvas goes back to how it was at "${bar.reverting.message}". This is saved as a new entry, so nothing in the history is lost.`} confirmLabel="Revert canvas" busy={bar.revertBusy} onconfirm={bar.revert} oncancel={() => (bar.reverting = null)} />
{/if}
