<script lang="ts">
	import DiffFile, { type DiffFileStatus } from "#lib/code/DiffFile.svelte";

	/* A commit of the canvas history, large over the page: what it changed, file by file. */
	import { Button, DiffLines, Icon, IconButton, Modal, Spinner, Tag, WindowHeader, type HistoryCommit } from "@yard/shared/ui";
	import type { CommitDiff, CommitFile } from "#lib/state/commit-diff.svelte.ts";

	interface Props {
		commit: HistoryCommit & { author?: string };
		diff: CommitDiff;
		/** Absent for viewers and for the head commit: there is nothing to go back to. */
		onrevert?: () => void;
		onclose: () => void;
	}

	let { commit, diff, onrevert, onclose }: Props = $props();

	const statusOf = (file: CommitFile): DiffFileStatus => (file.status === "U" ? "A" : file.status);
</script>

<Modal label={`Changes in ${commit.short}`} width={1100} height={860} sheet {onclose}>
	<div class="contents" data-commit-diff={commit.sha}>
		<WindowHeader icon="git-commit-horizontal" title={commit.message} {onclose}>
			{#snippet subtitle()}
				<span class="font-mono text-accent-text">{commit.short}</span>
				{#if commit.author}<span>{commit.author}</span>{/if}
				{#if commit.when}<span>{commit.when}</span>{/if}
				{#if !diff.loading && !diff.error}
					<span>{diff.files.length} {diff.files.length === 1 ? "file" : "files"}</span>
					<span><span class="text-ok-text">+{diff.additions}</span> <span class="text-danger-text">−{diff.deletions}</span></span>
				{/if}
				{#if commit.isHead}<Tag>Current</Tag>{/if}
			{/snippet}
			{#snippet tools()}
				{#if onrevert}<Button size="sm" variant="secondary" onclick={() => onrevert()}>Revert to this</Button>{/if}
			{/snippet}
		</WindowHeader>
	</div>
	<div class="flex min-h-0 flex-1 flex-col gap-[10px] overflow-auto px-[20px] py-[16px]">
		{#if diff.loading}
			<div class="flex items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Loading changes…</div>
		{:else if diff.error}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{diff.error}</p>
		{:else}
			{#each diff.files as file (file.path)}
				{@const body = diff.diffs.get(file.path)}
				<DiffFile path={file.path} status={statusOf(file)} additions={file.additions} deletions={file.deletions} open={diff.open.has(file.path)} loading={body?.loading ?? false} ontoggle={() => diff.toggle(file.path)}>
					{#if body?.error}
						<p class="m-0 px-[12px] py-[10px] text-(length:--text-sm)/(--lh) text-danger-text">{body.error}</p>
					{:else if file.binary}
						<p class="m-0 px-[12px] py-[10px] text-(length:--text-sm)/(--lh) text-(--text-2)">Binary file</p>
					{:else if body && !body.loading}
						{#if body.lines.length}
							<!-- Canvas files are mostly prose (notes): long lines wrap. -->
							<DiffLines lines={body.lines} numbers wrap />
						{:else}
							<p class="m-0 px-[12px] py-[10px] text-(length:--text-sm)/(--lh) text-(--text-2)">No text changes.</p>
						{/if}
						{#if body.truncated}
							<p class="m-0 border-t border-line px-[12px] py-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)">Large diff: only its first part is shown.</p>
						{/if}
					{/if}
				</DiffFile>
			{:else}
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">This commit changed no files{commit.isHead ? "" : " (it may be the first one)"}.</span>
			{/each}
		{/if}
	</div>
</Modal>
