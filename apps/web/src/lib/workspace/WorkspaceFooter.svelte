<script lang="ts">
	import { ConfirmDialog, FooterBar, FooterButton, HistoryList, Popover, SavePanel, StatusDot, type HistoryCommit } from "@horus/shared/ui";
	import { errorText } from "#lib/state/nav.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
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

	let historyAnchor = $state<HTMLElement | null>(null);
	let saveAnchor = $state<HTMLElement | null>(null);
	let message = $state("");
	/** The design hangs the save popover 120px from the left end of the footer, wherever the chip is. */
	let saveShift = $state(0);
	/** The commit a Revert was pressed on, waiting to be confirmed. */
	let reverting = $state<HistoryCommit | null>(null);

	const commits = $derived<HistoryCommit[]>((history?.commits ?? []).map((commit) => ({ sha: commit.sha, short: commit.short, message: commit.message, isHead: commit.isHead, when: relativeTime(commit.date) })));
	const headLabel = $derived(`${history?.shortHead ?? session.head?.slice(0, 7) ?? "no history"} · main ▾`);
	const synced = $derived(relativeTime(session.lastSyncedAt));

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
		if (!history) return;
		try {
			await history.save(message);
			message = "";
			saveAnchor = null;
			session.toast("Saved to history");
		} catch (err) {
			session.toast(errorText(err), "error");
		}
	}

	function askRevert(sha: string) {
		if (!session.canEdit) return session.toast(session.runnerOnline ? "Viewers cannot revert the canvas." : "The runner is offline, so the canvas cannot be reverted.");
		reverting = commits.find((commit) => commit.sha === sha) ?? null;
		historyAnchor = null;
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
		{#if dirty.length > 0 && session.canEdit}
			<span class="contents" data-footer-unsaved><FooterButton label={`● ${dirty.length} unsaved`} tone="amber" active={saveAnchor !== null} onclick={toggleSave} /></span>
		{/if}
		<FooterButton label="Git" active={layout.panel === "git"} onclick={() => layout.togglePanel("git")} />
		{#if terminal}
			<FooterButton label="Terminal" active={layout.panel === "terminal"} onclick={() => layout.togglePanel("terminal")} />
		{/if}
	{/snippet}
	{#snippet right()}
		<span class="flex min-w-0 items-center gap-[6px]" data-footer-status title={synced ? `Last synced ${synced}` : undefined}>
			{#if !session.ready}
				<StatusDot tone="muted" size={7} /><span class="hidden truncate min-[640px]:inline">Not set up yet</span>
			{:else if !session.runnerOnline}
				<StatusDot tone="red" size={7} /><span class="truncate max-[639px]:max-w-[90px]">Runner offline · read-only</span>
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
		<HistoryList {commits} canRevert={session.workspace?.role !== "viewer"} loading={history?.loading ?? false} empty={session.runnerOnline ? "No history yet." : "History is not available while the runner is offline."} onrevert={askRevert} />
	</Popover>
{/if}

{#if saveAnchor}
	<Popover anchor={saveAnchor} placement="top-start" gap={11} shift={saveShift} width={340} padding={12} label="Save to history" onclose={() => (saveAnchor = null)}>
		<SavePanel changes={dirty} {message} busy={history?.saving ?? false} oninput={(value) => (message = value)} onsave={save} />
	</Popover>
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
