<script lang="ts">
	/*
	 * The Git tab of the Code app's bottom panel (plan A21): the worktree's branch and how far it is from its base, its
	 * uncommitted changes or the whole branch compared with the base ("Compare with main"), each file a `DiffFile` with
	 * its diff, and Push and Open PR (or the pull request once there is one). Everything comes from `WorktreeGit`, the
	 * same system the item's Changes tab uses, so the PR flow stays the item's.
	 */
	import { plural } from "@yard/shared";
	import { Button, DiffLines, Icon, Segmented, Spinner } from "@yard/shared/ui";
	import DiffFile, { type DiffFileStatus } from "./DiffFile.svelte";
	import type { GitFileChange, WorktreeGit } from "./git.svelte.ts";

	interface Props {
		git: WorktreeGit;
		readOnly?: boolean;
		phone?: boolean;
		/** A file's name was pressed: the editor opens it. */
		onopenfile?: (path: string) => void;
		/** Make item from this branch, or its pull request once there is one (the Start work dialog, `gitItemRequest`). */
		onmakeitem?: () => void;
	}

	let { git, readOnly = false, phone = false, onopenfile, onmakeitem }: Props = $props();
	const statusOf = (file: GitFileChange): DiffFileStatus => (file.status === "U" ? "A" : file.status);
	const compare = $derived(git.selected !== "uncommitted");
	const pr = $derived(git.pr);
	const options = $derived([
		{ value: "uncommitted", label: `Uncommitted (${git.dirty})` },
		{ value: "all", label: `Compare with ${git.baseLabel}` },
	]);
</script>

<div class="gitp" data-code-git>
	<div class="head">
		<Icon name="git-branch" size={14} class="p-i" />
		<span class="p-mono branch">{git.status?.branch ?? "…"}</span>
		{#if git.status}
			<span class="p-c3 p-sm p-num" title={`Against ${git.baseLabel}`}>↑{git.aheadBase} ↓{git.behindBase}</span>
		{/if}
		<Segmented items={options} value={compare ? "all" : "uncommitted"} size="sm" role="radio" label="What the diff shows" onchange={(value: string) => git.select(value)} />
		<span class="grow"></span>
		{#if onmakeitem}
			<Button size="sm" variant="ghost" disabled={!git.status} title={pr ? `Make an item from PR #${pr.number}` : "Make an item from this branch"} onclick={onmakeitem} data-git-make-item><Icon name="plus" size={14} />Make item</Button>
		{/if}
		{#if !readOnly}
			<Button size="sm" variant="secondary" loading={git.busy === "push"} disabled={!!git.busy || git.dirty > 0} onclick={() => void git.push()}><Icon name="upload" size={14} />Push{#if git.unpushed}&nbsp;{git.unpushed}{/if}</Button>
			{#if pr}
				<Button size="sm" variant="secondary" href={pr.url} external><Icon name="git-pull-request" size={14} />PR #{pr.number}</Button>
			{:else}
				<Button size="sm" variant="primary" loading={git.busy === "pr"} disabled={!!git.busy || git.aheadBase === 0} onclick={() => void git.openPr()}><Icon name="git-pull-request" size={14} />Open PR</Button>
			{/if}
		{/if}
	</div>
	{#if git.error}
		<p class="p-sm none err">{git.error}</p>
	{:else if !git.loaded || (git.filesLoading && !git.files.length)}
		<div class="wait"><Spinner size={16} /></div>
	{:else if !git.files.length}
		<p class="p-sm p-c3 none">{compare ? `Nothing on this branch that ${git.baseLabel} does not have.` : "No uncommitted changes."}</p>
	{:else}
		<p class="p-sm p-c3 sum">{plural(git.files.length, "file")} · {compare ? `${plural(git.aheadBase, "commit")} ahead of ${git.baseLabel}` : "uncommitted"}</p>
		<div class="files">
			{#each git.files as file (file.path)}
				{@const diff = git.diffs.get(file.path)}
				<DiffFile path={file.path} status={statusOf(file)} additions={file.additions} deletions={file.deletions} open={git.open.has(file.path)} loading={diff?.loading ?? false} truncated={diff?.truncated ?? false} ontoggle={() => git.toggleFile(file.path)} onloadfull={() => git.showAll(file.path)}>
					{#if diff?.error}
						<p class="p-sm none err">{diff.error}</p>
					{:else if file.binary}
						<p class="p-sm p-c3 none">Binary file</p>
					{:else if diff && !diff.loading && diff.lines.length}
						<DiffLines lines={git.rowsOf(file.path, diff.lines)} numbers newOnly={phone} maxHeight={360} />
					{/if}
					{#if onopenfile && file.status !== "D"}
						<div class="open"><Button size="xs" variant="ghost" onclick={() => onopenfile(file.path)}>Open in editor</Button></div>
					{/if}
				</DiffFile>
			{/each}
		</div>
	{/if}
</div>

<style>
	.gitp {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.head {
		position: sticky;
		top: 0;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s2);
		padding: var(--s1) var(--s3);
		border-bottom: 1px solid var(--line);
		background: var(--panel);
	}
	.branch {
		font-size: var(--text-sm);
	}
	.grow {
		flex: 1;
	}
	.none,
	.sum {
		margin: 0;
		padding: var(--s2) var(--s3);
	}
	.err {
		color: var(--danger-text);
	}
	.wait {
		display: grid;
		place-items: center;
		padding: var(--s4);
	}
	.files {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
		padding: 0 var(--s3) var(--s3);
	}
	.open {
		display: flex;
		justify-content: flex-end;
		padding: var(--s1) var(--s2);
	}
</style>
