<script lang="ts">
	/* A commit of the canvas history, large over the page: what it changed, file by file. */
	import { Button, DiffFileCard, DiffLines, Icon, IconButton, Modal, Spinner, type DiffFileStatus, type HistoryCommit } from "@yard/shared/ui";
	import "#lib/code/highlight.css";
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
	<div class="flex flex-none items-start gap-[12px] border-b border-line px-[20px] pb-[14px] pt-[16px]" data-commit-diff={commit.sha}>
		<div class="flex min-w-0 flex-1 flex-col gap-[5px]">
			<h2 class="m-0 truncate text-body font-semibold" title={commit.message}>{commit.message}</h2>
			<div class="flex flex-wrap items-center gap-x-[10px] gap-y-[2px] font-mono text-small text-fg-muted">
				<span class="text-accent-text">{commit.short}</span>
				{#if commit.author}<span>{commit.author}</span>{/if}
				{#if commit.when}<span>{commit.when}</span>{/if}
				{#if !diff.loading && !diff.error}
					<span>{diff.files.length} {diff.files.length === 1 ? "file" : "files"}</span>
					<span><span class="text-ok-text">+{diff.additions}</span> <span class="text-danger-text">−{diff.deletions}</span></span>
				{/if}
				{#if commit.isHead}<span class="rounded-control bg-accent-subtle px-[5px] py-[1px] text-accent-text">current</span>{/if}
			</div>
		</div>
		{#if onrevert}<Button size="sm" variant="secondary" onclick={() => onrevert()}>Revert to this</Button>{/if}
		<IconButton label="Close" variant="bare" onclick={() => onclose()}><Icon name="close" size={14} /></IconButton>
	</div>
	<div class="flex min-h-0 flex-1 flex-col gap-[10px] overflow-auto px-[20px] py-[16px]">
		{#if diff.loading}
			<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner />Loading changes…</div>
		{:else if diff.error}
			<p class="m-0 text-small text-danger-text" role="alert">{diff.error}</p>
		{:else}
			{#each diff.files as file (file.path)}
				{@const body = diff.diffs.get(file.path)}
				<DiffFileCard path={file.path} status={statusOf(file)} additions={file.additions} deletions={file.deletions} open={diff.open.has(file.path)} loading={body?.loading ?? false} ontoggle={() => diff.toggle(file.path)}>
					{#if body?.error}
						<p class="m-0 px-[12px] py-[10px] text-small text-danger-text">{body.error}</p>
					{:else if file.binary}
						<p class="m-0 px-[12px] py-[10px] text-small text-fg-muted">Binary file</p>
					{:else if body && !body.loading}
						{#if body.lines.length}
							<!-- Canvas files are mostly prose (notes): long lines wrap. -->
							<DiffLines lines={body.lines} numbers wrap />
						{:else}
							<p class="m-0 px-[12px] py-[10px] text-small text-fg-muted">No text changes.</p>
						{/if}
						{#if body.truncated}
							<p class="m-0 border-t border-line px-[12px] py-[8px] text-small text-fg-muted">Large diff: only its first part is shown.</p>
						{/if}
					{/if}
				</DiffFileCard>
			{:else}
				<span class="text-small text-fg-muted">This commit changed no files{commit.isHead ? "" : " (it may be the first one)"}.</span>
			{/each}
		{/if}
	</div>
</Modal>
