<script lang="ts">
	import { goto } from "$app/navigation";
	import { belowMinimum } from "@yard/shared";
	import { ConfirmDialog, FooterBar, Icon, IconButton, FooterButton, HealthCard, HistoryList, Menu, MenuDivider, MenuItem, Popover, SavePanel, type HealthTab, type HistoryCommit } from "@yard/shared/ui";
	import { loadSource } from "@yard/shared";
	import { agoText, LAG_AFTER_MS } from "#lib/realtime/health.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { runnerSettingsUrl } from "#lib/runners/settings-param.ts";
	import type { RunnersState } from "#lib/state/runners.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { CommitDiff } from "#lib/state/commit-diff.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import CommitDiffOverlay from "./CommitDiffOverlay.svelte";
	import FeedbackButton from "#lib/feedback/FeedbackButton.svelte";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import FunThemeMenu from "#lib/themes/FunThemeMenu.svelte";
	import { relativeTime } from "./time.ts";

	interface Props {
		session: WorkspaceSession;
		/** People who may edit get a terminal; viewers do not. */
		terminal: boolean;
		/** The organisation's runners, read when the runner menu opens. */
		runners: RunnersState;
		/** Admins of the organisation may connect a runner for it. */
		orgAdmin: boolean;
	}

	let { session, terminal, runners, orgAdmin }: Props = $props();
	const filesHref = $derived(`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}/files`);

	const history = $derived(session.history);
	const layout = $derived(session.layout);
	const dirty = $derived(session.dirty);
	const conflictCount = $derived(session.conflicts?.count ?? 0);
	/**
	 * The runner is known to be away: what was changed waits for it (the server keeps it and applies it when the runner
	 * is back). Saving needs the runner, so Save says why it cannot rather than trying and failing.
	 */
	const away = $derived(session.ready && !session.runnerOnline && session.workspace?.role !== "viewer");
	const AWAY_TEXT = "The runner is offline. These changes are kept and can be saved to history once it is back.";
	const unsavedLabel = $derived(away ? `${dirty.length} ${dirty.length === 1 ? "change" : "changes"} waiting for the runner` : `${dirty.length} unsaved`);

	let historyAnchor = $state<HTMLElement | null>(null);
	let saveAnchor = $state<HTMLElement | null>(null);
	let message = $state("");
	/** The design hangs the save popover 120px from the left end of the footer, wherever the chip is. */
	let saveShift = $state(0);
	/** The commit a Revert was pressed on, waiting to be confirmed. */
	let reverting = $state<HistoryCommit | null>(null);
	/** The commit whose changes are shown large over the page. */
	let viewing = $state.raw<{ commit: HistoryCommit & { author?: string }; diff: CommitDiff } | null>(null);

	const commits = $derived<(HistoryCommit & { author: string })[]>((history?.commits ?? []).map((commit) => ({ sha: commit.sha, short: commit.short, message: commit.message, author: commit.author, isHead: commit.isHead, when: relativeTime(commit.date) })));
	const headLabel = $derived(`${history?.shortHead ?? session.head?.slice(0, 7) ?? "No history"} on main`);
	const synced = $derived(relativeTime(session.lastSyncedAt));

	// The connection: how long a ping takes to the API and on to the runner, and how long ago the last one was answered.
	const health = $derived(session.health);
	const lag = $derived(health.lagReason);
	/** Close to a limit (the machine's, or the workspace's own CPU and memory); null when it is not. */
	const load = $derived(session.ready && session.runnerOnline && health.load && health.load.level !== "normal" ? health.load : null);
	const LAG_TEXT = { reconnecting: "Reconnecting", "no-reply": "No reply from the API", "runner-quiet": "Runner not responding" };
	/** The one status the footer shows; the card behind it has the numbers. */
	const status = $derived.by((): { label: string; dot: "ok" | "warn" | "danger" | "neutral" } => {
		if (!session.ready) return { label: "Not set up", dot: "neutral" };
		if (!session.runnerOnline) return { label: "Runner offline", dot: "danger" };
		if (lag) return { label: "Lagging, read-only", dot: "warn" };
		// A warning, not a failure: red stays for offline, and nothing becomes read-only because of it.
		if (load) return { label: "Under load", dot: "warn" };
		return { label: "Connected", dot: "ok" };
	});
	let healthAnchor = $state<HTMLElement | null>(null);
	/** A phone's "…" menu: History, Git, Terminal and conflicts, which do not fit in its footer. */
	let moreAnchor = $state<HTMLElement | null>(null);
	let moreButton = $state<HTMLElement | null>(null);
	let healthTab = $state<HealthTab>("connection");

	// The runner menu: the organisation's runners, this workspace's first, and where runners are managed.
	let runnerAnchor = $state<HTMLElement | null>(null);
	const runnersHref = $derived(`/${session.orgSlug}/runners`);
	const ownRunner = $derived(session.workspace?.runner ?? null);
	const runnerRows = $derived.by(() => {
		// The session hears this runner connect and drop; the list is only as fresh as its last reading.
		const rows = runners.runners.map((r) => ({ id: r.id, name: r.name, online: r.id === ownRunner?.id ? session.runnerOnline : r.online, own: r.id === ownRunner?.id }));
		// Until the list is read (or when it cannot be), the workspace's own runner is still known.
		if (ownRunner && !rows.some((r) => r.own)) rows.push({ id: ownRunner.id, name: ownRunner.name, online: session.runnerOnline, own: true });
		return rows.sort((a, b) => Number(b.own) - Number(a.own) || a.name.localeCompare(b.name));
	});

	/** The "Just for fun" themes, for anyone in the workspace. */
	let themeAnchor = $state<HTMLElement | null>(null);

	function toggleThemes(event: MouseEvent) {
		historyAnchor = null;
		saveAnchor = null;
		healthAnchor = null;
		runnerAnchor = null;
		themeAnchor = themeAnchor ? null : (event.currentTarget as HTMLElement);
	}

	function toggleRunners(event: MouseEvent) {
		historyAnchor = null;
		saveAnchor = null;
		healthAnchor = null;
		themeAnchor = null;
		if (runnerAnchor) return void (runnerAnchor = null);
		runnerAnchor = event.currentTarget as HTMLElement;
		void runners.load();
	}

	// The chip goes away once everything is saved, and its popover with it.
	$effect(() => {
		if (dirty.length === 0) saveAnchor = null;
	});

	function toggleHealth(event: MouseEvent) {
		historyAnchor = null;
		saveAnchor = null;
		runnerAnchor = null;
		themeAnchor = null;
		healthAnchor = healthAnchor ? null : (event.currentTarget as HTMLElement);
	}

	function toggleHistory(event: MouseEvent | HTMLElement) {
		saveAnchor = null;
		runnerAnchor = null;
		healthAnchor = null;
		themeAnchor = null;
		if (historyAnchor) return void (historyAnchor = null);
		historyAnchor = event instanceof HTMLElement ? event : (event.currentTarget as HTMLElement);
		if (session.runnerOnline) void history?.load();
	}

	function toggleSave(event: MouseEvent) {
		historyAnchor = null;
		runnerAnchor = null;
		healthAnchor = null;
		themeAnchor = null;
		const chip = event.currentTarget as HTMLElement;
		const bar = chip.closest("footer");
		saveShift = bar ? Math.round(bar.getBoundingClientRect().left + 120 - chip.getBoundingClientRect().left) : 0;
		saveAnchor = saveAnchor ? null : chip;
	}

	async function save() {
		if (!history || away) return;
		try {
			await history.save(message);
			message = "";
			saveAnchor = null;
			session.toast("Saved to history");
		} catch (err) {
			// The runner went just now, and the server has not noticed yet: nothing is lost, it waits.
			const code = (err as { code?: string }).code;
			if (code === "runner_offline" || code === "timeout" || code === "runner_timeout") session.toast("The runner did not answer. Your changes are kept and can be saved once it is back.", "error");
			else session.toast(errorText(err), "error");
		}
	}

	function openCommit(sha: string) {
		const commit = commits.find((candidate) => candidate.sha === sha);
		if (!commit || !session.workspace) return;
		const diff = new CommitDiff(session.workspace.id, null, sha);
		viewing = { commit, diff };
		historyAnchor = null;
		void diff.load();
	}

	function askRevert(sha: string) {
		if (!session.canEdit) return session.toast(session.runnerOnline ? "Viewers cannot revert the canvas." : "The runner is offline, so the canvas cannot be reverted.");
		reverting = commits.find((commit) => commit.sha === sha) ?? null;
		historyAnchor = null;
		viewing = null;
	}

	async function revert() {
		if (!history || !reverting) return;
		const target = reverting;
		try {
			await history.revert(target.sha);
			session.toast(`Reverted to ${target.short}`);
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			reverting = null;
		}
	}
</script>

<FooterBar>
	{#snippet left()}
		<span class="contents" data-footer-history><FooterButton label={headLabel} dot="accent" active={historyAnchor !== null} onclick={toggleHistory} /></span>
		{#if dirty.length > 0 && (session.canEdit || away)}
			<span class="contents" data-footer-unsaved data-waiting={away ? "" : undefined} title={away ? AWAY_TEXT : undefined}>
				{#if away}
					<!-- A phone has room for the count and a word. -->
					<span class="contents max-[639px]:hidden"><FooterButton label={unsavedLabel} tone="warn" active={saveAnchor !== null} onclick={toggleSave} /></span>
					<span class="hidden max-[639px]:contents"><FooterButton label={`${dirty.length} waiting`} tone="warn" active={saveAnchor !== null} onclick={toggleSave} /></span>
				{:else}
					<FooterButton label={unsavedLabel} tone="warn" active={saveAnchor !== null} onclick={toggleSave} />
				{/if}
			</span>
		{/if}
		{#if viewport.phone}
			<!-- A phone's footer has room for the branch, the unsaved pill and the status: the rest is in "…". -->
			<span class="contents" data-footer-more>
				<IconButton label={conflictCount ? `More, ${conflictCount} conflict${conflictCount === 1 ? "" : "s"}` : "More"} size={44} active={moreAnchor !== null} class="relative" onclick={(event) => ((moreButton = event.currentTarget as HTMLElement), (moreAnchor = moreAnchor ? null : moreButton))}>
					<Icon name="dots" size={20} />
					{#if conflictCount > 0}<span class="absolute right-[8px] top-[8px] size-2 rounded-full bg-danger" aria-hidden="true"></span>{/if}
				</IconButton>
			</span>
		{:else if conflictCount > 0}
			<!-- Two changes to one file that could not be merged wait for someone to decide. -->
			<span class="contents" data-footer-conflicts><FooterButton label={`${conflictCount} conflict${conflictCount === 1 ? "" : "s"}`} dot="danger" active={session.view === "conflicts"} onclick={() => session.openConflict()} /></span>
		{/if}
		{#if !viewport.phone}
			<span class="contents" data-footer-files><FooterButton label="Files" active={session.view === "files"} onclick={() => void goto(filesHref)} /></span>
			<FooterButton label="Git" active={layout.panel === "git"} onclick={() => layout.togglePanel("git")} />
			{#if terminal}
				<FooterButton label="Terminal" active={layout.panel === "terminal"} onclick={() => layout.togglePanel("terminal")} />
			{/if}
		{/if}
	{/snippet}
	{#snippet right()}
		<span class="hidden sm:contents" data-footer-fun-theme><FooterButton label={appearance.skin?.label ?? "Just for fun"} icon="palette" active={themeAnchor !== null} onclick={toggleThemes} /></span>
		<FeedbackButton variant="footer" where={{ orgId: session.workspace?.orgId, workspaceId: session.workspace?.id }} />
		<!-- The runner this workspace is on; it opens the organisation's runners and where they are managed. -->
		<span class="hidden sm:contents" data-footer-runner><FooterButton label={ownRunner?.name ?? "No runner"} icon="server" mono active={runnerAnchor !== null} onclick={toggleRunners} /></span>
		<!-- One status for the connection, the runner and storage; the card it opens has the round trips, how busy the runner's machine is and the rest. -->
		<span class="contents" data-footer-status data-lagging={lag ?? undefined} data-load={load?.level ?? "normal"} data-load-source={loadSource(load) ?? undefined}><FooterButton label={status.label} dot={status.dot} active={healthAnchor !== null} onclick={toggleHealth} /></span>
	{/snippet}
</FooterBar>

{#if moreAnchor}
	<Menu anchor={moreAnchor} placement="top-start" width={240} label="More" onclose={() => (moreAnchor = null)}>
		<MenuItem onselect={() => ((moreAnchor = null), moreButton && toggleHistory(moreButton))}>History</MenuItem>
		<MenuItem onselect={() => ((moreAnchor = null), void goto(filesHref))}>Files</MenuItem>
		<MenuItem onselect={() => ((moreAnchor = null), layout.togglePanel("git"))}>Git</MenuItem>
		{#if terminal}<MenuItem onselect={() => ((moreAnchor = null), layout.togglePanel("terminal"))}>Terminal</MenuItem>{/if}
		<MenuItem onselect={() => ((moreAnchor = null), void goto(runnersHref))}>Runners</MenuItem>
		{#if conflictCount > 0}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => ((moreAnchor = null), session.openConflict())}>{conflictCount} conflict{conflictCount === 1 ? "" : "s"}</MenuItem>
		{/if}
	</Menu>
{/if}

{#if themeAnchor}
	<FunThemeMenu anchor={themeAnchor} current={appearance.skin?.id ?? null} onchoose={(id) => appearance.setTheme(id ?? "system")} onclose={() => (themeAnchor = null)} />
{/if}

{#if runnerAnchor}
	<Menu anchor={runnerAnchor} placement="top-end" width={320} label="Runners" onclose={() => (runnerAnchor = null)}>
		<div class="flex max-h-[240px] flex-col overflow-y-auto" data-runner-menu>
			{#each runnerRows as row (row.id)}
				<!-- A runner's settings open over the workspace, as from the organisation's Runners menu. -->
				<MenuItem checked={row.own} onselect={() => void goto(runnerSettingsUrl(location.href, row.id), { replace: true, reset: false })}>
					{#snippet leading()}<Icon name={row.online ? "check-circle" : "x-circle"} size={14} class={row.online ? "flex-none text-ok-text" : "flex-none text-danger-text"} />{/snippet}
					<span class="flex min-w-0 items-baseline gap-2" data-runner-row={row.name} data-online={row.online}>
						<span class="min-w-0 truncate font-mono text-small">{row.name}</span>
						<span class="flex-none text-small text-fg-muted">{row.own ? "Current" : row.online ? "Online" : "Offline"}</span>
					</span>
				</MenuItem>
			{:else}
				<p class="m-0 px-2.5 py-2 text-small text-fg-muted">{runners.loaded ? "No runners yet." : "Loading runners…"}</p>
			{/each}
		</div>
		<MenuDivider />
		{#if session.workspace && session.workspace.role !== "viewer"}
			<MenuItem onselect={() => void openSettings("runner")}>
				{#snippet leading()}<Icon name="gear" size={16} class="flex-none text-fg-muted" />{/snippet}
				Workspace runner settings
			</MenuItem>
		{/if}
		<MenuItem onselect={() => void goto(runnersHref)}>
			{#snippet leading()}<Icon name="server" size={16} class="flex-none text-fg-muted" />{/snippet}
			Manage runners
		</MenuItem>
		<!-- Anyone may connect a personal runner; an admin connects one for the organisation. -->
		<MenuItem onselect={() => void goto(`${runnersHref}?register=1`)}>
			{#snippet leading()}<Icon name="plus" size={16} class="flex-none text-fg-muted" />{/snippet}
			{orgAdmin ? "Connect a runner" : "Connect your own runner"}
		</MenuItem>
	</Menu>
{/if}

{#if historyAnchor}
	<!-- 5px above the footer and 8px in from its left end, as in the design. -->
	<Popover anchor={historyAnchor} placement="top-start" gap={11} shift={-2} width={380} padding={8} maxHeight={320} label="Workspace history" onclose={() => (historyAnchor = null)}>
		<HistoryList {commits} canRevert={session.workspace?.role !== "viewer"} loading={history?.loading ?? false} empty={session.runnerOnline ? "No history yet." : "History is not available while the runner is offline."} onrevert={askRevert} onopen={session.runnerOnline ? openCommit : undefined} />
	</Popover>
{/if}

{#if healthAnchor}
	<Popover anchor={healthAnchor} placement="top-end" gap={11} width={300} padding={0} label="Workspace health" onclose={() => (healthAnchor = null)}>
		<HealthCard
			tab={healthTab}
			ontab={(tab) => (healthTab = tab)}
			apiMs={health.apiRttMs}
			runnerMs={health.runnerRttMs}
			lastReply={health.apiRttMs !== null || health.stale ? `${agoText(health.sinceReplyMs)} ago` : null}
			replyAge={health.sinceReplyMs > LAG_AFTER_MS ? "late" : health.stale ? "stale" : "fresh"}
			trips={health.trips}
			runner={!session.ready ? "none" : session.runnerOnline ? "online" : "offline"}
			host={session.runnerOnline ? health.host : null}
			load={session.runnerOnline ? health.load : null}
			boxes={session.runnerOnline ? health.boxes : null}
			onlimits={() => {
				healthAnchor = null;
				void openSettings("resources");
			}}
			readOnly={session.ready && (!session.runnerOnline || lag !== null)}
			lag={lag ? LAG_TEXT[lag] : null}
			persisted={!!session.lastSyncedAt}
			lastSync={synced || null}
			sizeWarning={session.runnerOnline && health.host?.memTotalBytes ? belowMinimum({ memBytes: health.host.memTotalBytes }) : null}
		/>
	</Popover>
{/if}

{#if saveAnchor}
	<Popover anchor={saveAnchor} placement="top-start" gap={11} shift={saveShift} width={340} padding={12} label="Save to history" onclose={() => (saveAnchor = null)}>
		<SavePanel changes={dirty} {message} busy={history?.saving ?? false} blocked={away ? AWAY_TEXT : undefined} oninput={(value) => (message = value)} onsave={save} />
	</Popover>
{/if}

{#if viewing}
	{@const shown = viewing}
	<CommitDiffOverlay
		commit={shown.commit}
		diff={shown.diff}
		onrevert={!shown.commit.isHead && session.workspace?.role !== "viewer" ? () => askRevert(shown.commit.sha) : undefined}
		onclose={() => (viewing = null)}
	/>
{/if}

{#if reverting}
	<ConfirmDialog
		title={`Revert to ${reverting.short}?`}
		body={`The canvas goes back to how it was at "${reverting.message}". This is saved as a new entry, so nothing in the history is lost.`}
		confirmLabel="Revert canvas"
		busy={history?.reverting !== null}
		onconfirm={revert}
		oncancel={() => (reverting = null)}
	/>
{/if}
