<script lang="ts">
	/*
	 * A project's History page (W25): its commits, newest first, with the run that made each; one opens beside the list
	 * (in its place on a phone) to its files and one file's diff on Pane's DiffView, change by change. Revert undoes the
	 * whole commit, Revert file one file of it, Revert this change one hunk; Restore puts the project back as it was
	 * then. Each asks first. Stateless: `ProjectHistory` holds the commits, the diff and the confirm.
	 */
	import { timeAgo } from "@yard/shared";
	import type { HistoryDiff, ProjectCommit } from "@yard/shared/contract";
	import { Button, CommitRow, ConfirmDialog, DiffView, EmptyState, Icon, parseUnified } from "@yard/shared/ui";
	import { revertWords, type RevertAsk } from "./history-model.ts";

	interface Props {
		commits: ProjectCommit[];
		open?: string | null;
		diff?: HistoryDiff | null;
		files?: HistoryDiff["files"];
		diffLoading?: boolean;
		diffError?: string | null;
		loading?: boolean;
		loaded?: boolean;
		error?: string | null;
		filter?: string;
		busy?: boolean;
		ask?: RevertAsk | null;
		phone?: boolean;
		now?: number;
		runHref: (run: string) => string;
		onopen: (sha: string) => void;
		onfile: (sha: string, path: string) => void;
		onclose: () => void;
		onfilter: (text: string) => void;
		onrevert: (ask: RevertAsk) => void;
		onconfirm: () => void;
		oncancel: () => void;
	}

	let { commits, open = null, diff = null, files = [], diffLoading = false, diffError = null, loading = false, loaded = true, error = null, filter = "", busy = false, ask = null, phone = false, now = Date.now(), runHref, onopen, onfile, onclose, onfilter, onrevert, onconfirm, oncancel }: Props = $props();

	const openCommit = $derived(commits.find((c) => c.sha === open) ?? null);
	const hunks = $derived(diff?.diff ? parseUnified(diff.diff) : []);
	const words = $derived(ask ? revertWords(ask) : null);
	const STATUS_WORD: Record<string, string> = { A: "added", M: "changed", D: "deleted", R: "renamed", U: "in conflict" };
	const stat = (h: (typeof hunks)[number]) => ({ add: h.lines.filter((l) => l.kind === "add").length, del: h.lines.filter((l) => l.kind === "del").length });
</script>

<div class="history" class:with-open={!!openCommit} class:phone data-history-page>
	{#if !(phone && openCommit)}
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
	{/if}

	{#if openCommit}
		<section class="open" aria-label="Commit {openCommit.short}" data-history-open={openCommit.sha}>
			<header class="head">
				{#if phone}<Button size="sm" variant="ghost" icon="arrow-left" onclick={onclose}>Commits</Button>{/if}
				<div class="p-row-main">
					<span class="p-row-title">{openCommit.message}</span>
					<span class="p-row-sub"><span class="p-mono">{openCommit.short}</span> · {openCommit.author} · {timeAgo(openCommit.date, { now })}</span>
				</div>
				<span class="p-row-actions">
					<Button size="sm" icon="undo-2" disabled={busy} onclick={() => onrevert({ sha: openCommit.sha, mode: "revert" })} data-history-revert>Revert</Button>
					<Button size="sm" variant="ghost" disabled={busy} onclick={() => onrevert({ sha: openCommit.sha, mode: "restore" })} data-history-restore>{phone ? "Restore" : "Restore project to here"}</Button>
					{#if !phone}<Button size="sm" variant="ghost" icon="x" onclick={onclose}>Close</Button>{/if}
				</span>
			</header>
			{#if diffError}
				<div class="p-alert danger" role="alert"><div class="p-alert-title">The change could not be read</div><div>{diffError}</div></div>
			{:else if diff}
				{#if diff.files.length > 6}
					<label class="filter">
						<Icon name="search" class="p-i" />
						<input class="p-input" value={filter} placeholder="Filter files" aria-label="Filter files" oninput={(e) => onfilter(e.currentTarget.value)} data-history-filter />
					</label>
				{/if}
				<div class="p-list files">
					{#each files as file (file.path)}
						<div class="p-row file" class:is-selected={file.path === diff.path}>
							<button type="button" class="pick" onclick={() => onfile(openCommit.sha, file.path)}>
								<span class="p-row-main"><span class="p-mono p-ell">{file.path}</span></span>
								<span class="p-c3">{STATUS_WORD[file.status] ?? file.status}</span>
								{#if !file.binary}<span class="p-row-meta"><span class="p-t-success">+{file.additions}</span> <span class="p-t-danger">−{file.deletions}</span></span>{/if}
							</button>
							{#if !file.binary && file.status !== "U"}
								<Button size="sm" variant="ghost" disabled={busy} onclick={() => onrevert({ sha: openCommit.sha, mode: "file", path: file.path })} data-history-revert-file={file.path}>Revert file</Button>
							{/if}
						</div>
					{:else}
						<div class="p-c3 pad">No file matches “{filter}”.</div>
					{/each}
				</div>
				{#if diff.path}
					{#if hunks.length}
						<div class="hunks" aria-label="Changes in {diff.path}">
							{#each hunks as hunk, i (i)}
								<div class="hunk" data-history-hunk={i}>
									<div class="hunk-head">
										<span class="p-c3 p-mono p-ell">{diff.path} · change {i + 1} of {hunks.length}</span>
										{#if !diff.truncated}
											<Button size="sm" variant="ghost" icon="undo-2" disabled={busy} onclick={() => onrevert({ sha: openCommit.sha, mode: "hunk", path: diff.path!, index: i })} data-history-revert-hunk={i}>{phone ? "Revert" : "Revert this change"}</Button>
										{/if}
									</div>
									<DiffView hunks={[hunk]} path={diff.path} stat={stat(hunk)} headless />
								</div>
							{/each}
						</div>
					{:else}
						<div class="p-c3 pad">No text changes to show for {diff.path}.</div>
					{/if}
					{#if diff.truncated}<div class="p-c3 pad">The diff is long: the first part is shown, and it reverts as a whole file or commit.</div>{/if}
				{/if}
			{:else if diffLoading}
				<div class="p-c3 pad">Reading the change…</div>
			{/if}
		</section>
	{/if}
</div>

{#if ask && words}
	<ConfirmDialog title={words.title} body={words.body} confirmLabel={words.confirm} tone={words.danger ? "danger" : "accent"} {busy} {onconfirm} {oncancel} data-history-confirm="" />
{/if}

<style>
	.history {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		height: 100%;
		min-height: 0;
	}
	.history.with-open:not(.phone) {
		grid-template-columns: minmax(320px, 2fr) minmax(0, 3fr);
	}
	.commits,
	.open {
		min-height: 0;
		overflow: auto;
	}
	.open {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding-bottom: var(--s3);
	}
	.history.with-open:not(.phone) .open {
		border-left: 1px solid var(--line);
	}
	.head {
		position: sticky;
		top: 0;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding: var(--s2) var(--s3);
		border-bottom: 1px solid var(--line);
		background: var(--bg);
	}
	.phone .head {
		flex-wrap: wrap;
	}
	.filter {
		display: flex;
		align-items: center;
		gap: var(--s1);
		margin: 0 var(--s3);
		color: var(--text-3);
	}
	.filter input {
		flex: 1;
	}
	.files {
		padding: 0 var(--s1);
	}
	.file {
		display: flex;
		align-items: center;
		gap: var(--s2);
	}
	.pick {
		display: flex;
		flex: 1;
		align-items: center;
		gap: var(--s2);
		min-width: 0;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.hunks {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: 0 var(--s3);
	}
	.hunk {
		border: 1px solid var(--line);
		border-radius: var(--r-2);
		overflow: hidden;
	}
	.hunk-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s2);
		padding: var(--s1) var(--s2);
		border-bottom: 1px solid var(--line);
		background: var(--panel);
	}
	.pad {
		padding: var(--s3) var(--s4);
	}
</style>
