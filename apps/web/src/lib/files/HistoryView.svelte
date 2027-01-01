<script lang="ts">
	import { timeAgo } from "@yard/shared";
	import type { HistoryDiff, ProjectCommit } from "@yard/shared/contract";
	import { CommitRow, ConfirmDialog, DiffView, EmptyState, parseUnified } from "@yard/shared/ui";
	import type { RevertConfirm } from "./history.svelte.ts";

	/**
	 * A project's History (A12): every commit of its home, newest first, with the run that made it. One opens to the
	 * files it changed and the diff of one; Revert undoes it with a new commit, Restore puts the whole project back as it
	 * was then. Stateless: `HistoryState` reads the commits and the diff, and holds the confirm.
	 */
	let {
		commits,
		open = null,
		diff = null,
		diffLoading = false,
		diffError = null,
		loading = false,
		loaded = true,
		error = null,
		busy = false,
		confirm = null,
		now = Date.now(),
		runHref,
		onopen,
		onfile,
		onrevert,
		onconfirm,
		oncancel,
	}: {
		commits: ProjectCommit[];
		open?: string | null;
		diff?: HistoryDiff | null;
		diffLoading?: boolean;
		diffError?: string | null;
		loading?: boolean;
		loaded?: boolean;
		error?: string | null;
		busy?: boolean;
		confirm?: RevertConfirm | null;
		now?: number;
		/** The run page a commit came from. */
		runHref: (run: string) => string;
		onopen: (sha: string) => void;
		onfile: (sha: string, path: string) => void;
		onrevert: (sha: string, mode: RevertConfirm["mode"]) => void;
		onconfirm: () => void;
		oncancel: () => void;
	} = $props();

	const openCommit = $derived(commits.find((c) => c.sha === open) ?? null);
	const hunks = $derived(diff?.diff ? parseUnified(diff.diff) : []);
	const stat = $derived(diff ? diff.files.reduce((s, f) => ({ add: s.add + f.additions, del: s.del + f.deletions }), { add: 0, del: 0 }) : undefined);
	const STATUS_WORD: Record<string, string> = { A: "added", M: "changed", D: "deleted", R: "renamed", U: "in conflict" };
</script>

<div class="history" class:with-open={!!openCommit}>
	<section class="commits" aria-label="Commits">
		{#if error}
			<div class="p-alert danger" role="alert"><div class="p-alert-title">History could not be read</div><div>{error}</div></div>
		{:else if !loaded && loading}
			<div class="p-c3 pad">Reading the history…</div>
		{:else if !commits.length}
			<EmptyState title="No history yet" icon="history">Each change an agent or a person saves in this project shows here, with the run that made it.</EmptyState>
		{:else}
			<div class="p-list lined" role="list" aria-label="Commits">
				{#each commits as commit (commit.sha)}
					<CommitRow sha={commit.short} message={commit.message} author={commit.author} at={timeAgo(commit.date, { now })} selected={commit.sha === open} onOpen={() => onopen(commit.sha)}>
						{#snippet actions()}
							{#if commit.run}<a class="p-badge outline" href={runHref(commit.run)} title="The run that made this commit">{commit.run}</a>{/if}
						{/snippet}
					</CommitRow>
				{/each}
			</div>
		{/if}
	</section>

	{#if openCommit}
		<section class="open" aria-label="Commit {openCommit.short}">
			<header class="head">
				<div class="p-row-main">
					<span class="p-row-title">{openCommit.message}</span>
					<span class="p-row-sub"><span class="p-mono">{openCommit.short}</span> · {openCommit.author} · {timeAgo(openCommit.date, { now })}</span>
				</div>
				<span class="p-row-actions">
					<button type="button" class="p-btn sm ghost" disabled={busy} onclick={() => onrevert(openCommit.sha, "revert")} data-history-revert>Revert</button>
					<button type="button" class="p-btn sm ghost" disabled={busy} onclick={() => onrevert(openCommit.sha, "restore")} data-history-restore>Restore project to here</button>
				</span>
			</header>
			{#if diffError}
				<div class="p-alert danger" role="alert"><div class="p-alert-title">The change could not be read</div><div>{diffError}</div></div>
			{:else if diff}
				<div class="p-list files">
					{#each diff.files as file (file.path)}
						<button type="button" class="p-row" class:is-selected={file.path === diff.path} onclick={() => onfile(openCommit.sha, file.path)}>
							<span class="p-row-main"><span class="p-mono p-ell">{file.path}</span></span>
							<span class="p-c3">{STATUS_WORD[file.status] ?? file.status}</span>
							{#if !file.binary}<span class="p-row-meta"><span class="p-t-success">+{file.additions}</span> <span class="p-t-danger">−{file.deletions}</span></span>{/if}
						</button>
					{/each}
				</div>
				{#if diff.path}
					{#if hunks.length}
						<DiffView {hunks} path={diff.path} {stat} />
					{:else}
						<div class="p-c3 pad">No text changes to show for {diff.path}.</div>
					{/if}
					{#if diff.truncated}<div class="p-c3 pad">The diff is long: the first part is shown.</div>{/if}
				{/if}
			{:else if diffLoading}
				<div class="p-c3 pad">Reading the change…</div>
			{/if}
		</section>
	{/if}
</div>

{#if confirm}
	<ConfirmDialog
		title={confirm.mode === "restore" ? `Restore the project to ${confirm.sha.slice(0, 7)}?` : `Revert ${confirm.sha.slice(0, 7)}?`}
		body={confirm.mode === "restore"
			? "Every file goes back to how it was at this commit, in a new commit. Later changes stay in the history and can be brought back."
			: "A new commit undoes what this one changed. Nothing in the history is lost."}
		confirmLabel={confirm.mode === "restore" ? "Restore" : "Revert"}
		tone={confirm.mode === "restore" ? "danger" : "accent"}
		{busy}
		{onconfirm}
		{oncancel}
		data-history-confirm=""
	/>
{/if}

<style>
	.history {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.history.with-open {
		grid-template-columns: minmax(340px, 1fr) minmax(0, 1fr);
	}
	.commits,
	.open {
		min-height: 0;
		overflow: auto;
	}
	.open {
		border-left: 1px solid var(--line);
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding-bottom: 12px;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 14px;
		border-bottom: 1px solid var(--line);
	}
	.files {
		padding: 0 6px;
	}
	.files .p-row {
		width: 100%;
		text-align: left;
	}
	.pad {
		padding: 12px 16px;
	}
</style>
