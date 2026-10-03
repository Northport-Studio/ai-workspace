<script lang="ts">
	import { ConfirmDialog, FooterBar, FooterButton, HistoryList, Popover, SavePanel, StatusDot, type HistoryCommit } from "@yard/shared/ui";
	import { agoText, LAG_AFTER_MS, rttText, rttTone } from "#lib/realtime/health.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { CommitDiff } from "#lib/state/commit-diff.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import CommitDiffOverlay from "./CommitDiffOverlay.svelte";
	import { relativeTime } from "./time.ts";

	interface Props {
		session: WorkspaceSession;
		/** People who may edit get a terminal; viewers do not. */
		terminal: boolean;
	}

	let { session, terminal }: Props = $props();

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
	const unsavedLabel = $derived(away ? `● ${dirty.length} ${dirty.length === 1 ? "change" : "changes"} waiting for the runner` : `● ${dirty.length} unsaved`);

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
	const headLabel = $derived(`${history?.shortHead ?? session.head?.slice(0, 7) ?? "no history"} · main ▾`);
	const synced = $derived(relativeTime(session.lastSyncedAt));

	// The connection: how long a ping takes to the API and on to the runner, and how long ago the last one was answered.
	const health = $derived(session.health);
	const lag = $derived(health.lagReason);
	const PING_TONE = { green: "text-fg-3", amber: "text-amber", red: "text-red-text", muted: "text-fg-5" };
	const LAG_TEXT = { reconnecting: "Reconnecting", "no-reply": "Connection lagging", "runner-quiet": "Runner not responding" };

	// The chip goes away once everything is saved, and its popover with it.
	$effect(() => {
		if (dirty.length === 0) saveAnchor = null;
	});

	function toggleHistory(event: MouseEvent) {
		saveAnchor = null;
		if (historyAnchor) return void (historyAnchor = null);
		historyAnchor = event.currentTarget as HTMLElement;
		if (session.runnerOnline) void history?.load();
	}

	function toggleSave(event: MouseEvent) {
		historyAnchor = null;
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
					<span class="contents max-[639px]:hidden"><FooterButton label={unsavedLabel} tone="amber" active={saveAnchor !== null} onclick={toggleSave} /></span>
					<span class="hidden max-[639px]:contents"><FooterButton label={`● ${dirty.length} waiting`} tone="amber" active={saveAnchor !== null} onclick={toggleSave} /></span>
				{:else}
					<FooterButton label={unsavedLabel} tone="amber" active={saveAnchor !== null} onclick={toggleSave} />
				{/if}
			</span>
		{/if}
		{#if conflictCount > 0}
			<!-- Two changes to one file that could not be merged wait for someone to decide. -->
			<span class="contents" data-footer-conflicts><FooterButton label={`${conflictCount} conflict${conflictCount === 1 ? "" : "s"}`} dot="red" active={session.view === "conflicts"} onclick={() => session.openConflict()} /></span>
		{/if}
		<FooterButton label="Git" active={layout.panel === "git"} onclick={() => layout.togglePanel("git")} />
		{#if terminal}
			<FooterButton label="Terminal" active={layout.panel === "terminal"} onclick={() => layout.togglePanel("terminal")} />
		{/if}
	{/snippet}
	{#snippet right()}
		{#if session.ready && (health.apiRttMs !== null || health.stale)}
			<!-- Ping times. A phone has no room for them: there, only how long ago the last reply was, once that is over 5 s. -->
			<span
				class="flex min-w-0 flex-none items-center gap-[6px]"
				data-footer-ping
				data-api-ms={health.apiRttMs ?? undefined}
				data-runner-ms={health.runnerRttMs ?? undefined}
				data-stale={health.stale || undefined}
				title="Round trip of the last ping: this browser to the API, and the API to the runner"
			>
				{#if health.apiRttMs !== null}
					<span class="flex items-center gap-[6px] max-[639px]:hidden">
						<span>API</span>
						<span class={PING_TONE[rttTone(health.apiRttMs)]}>{rttText(health.apiRttMs)}</span>
						{#if health.runnerRttMs !== null}
							<span>· runner</span>
							<span class={PING_TONE[rttTone(health.runnerRttMs)]}>{rttText(health.runnerRttMs)}</span>
						{/if}
					</span>
				{/if}
				{#if health.stale}
					<span class={health.sinceReplyMs > LAG_AFTER_MS ? "text-red-text" : "text-amber"} data-footer-stale><span class="max-[639px]:hidden">last reply</span> {agoText(health.sinceReplyMs)} ago</span>
				{/if}
			</span>
			<span class="h-[11px] w-px flex-none bg-line-soft max-[639px]:hidden" aria-hidden="true"></span>
		{/if}
		<span class="flex min-w-0 items-center gap-[6px]" data-footer-status data-lagging={lag ?? undefined} title={synced ? `Last synced ${synced}` : undefined}>
			{#if !session.ready}
				<StatusDot tone="muted" size={7} /><span class="hidden truncate min-[640px]:inline">Not set up yet</span>
			{:else if !session.runnerOnline}
				<StatusDot tone="red" size={7} /><span class="truncate max-[639px]:max-w-[90px]">Runner offline · read-only</span>
			{:else if lag}
				<StatusDot tone="amber" size={7} /><span class="truncate text-amber" role="status"><span class="max-[639px]:hidden">{LAG_TEXT[lag]} ·</span> read-only</span>
			{:else if !session.lastSyncedAt}
				<StatusDot tone="muted" size={7} /><span class="hidden truncate min-[640px]:inline">Not synced to storage yet</span>
			{:else}
				<StatusDot tone="green" size={7} /><span class="hidden truncate min-[640px]:inline">Persisted to storage · runner online</span>
			{/if}
		</span>
	{/snippet}
</FooterBar>

{#if historyAnchor}
	<!-- 5px above the footer and 8px in from its left end, as in the design. -->
	<Popover anchor={historyAnchor} placement="top-start" gap={11} shift={-2} width={380} padding={8} maxHeight={320} label="Workspace history" onclose={() => (historyAnchor = null)}>
		<HistoryList {commits} canRevert={session.workspace?.role !== "viewer"} loading={history?.loading ?? false} empty={session.runnerOnline ? "No history yet." : "History is not available while the runner is offline."} onrevert={askRevert} onopen={session.runnerOnline ? openCommit : undefined} />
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
