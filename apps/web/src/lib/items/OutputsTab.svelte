<script lang="ts">
	/* What the item made: its branches and pull requests, the files it wrote, and when its report came. */
	import type { ItemOutputs } from "@yard/shared/contract";
	import { EmptyState, GroupHead, Icon } from "@yard/shared/ui";
	import { shortAgo } from "./format.ts";

	interface Props {
		outputs: ItemOutputs | null;
		/** Opens a file the item wrote (in Files). */
		fileHref?: (path: string) => string | null;
	}

	let { outputs, fileHref }: Props = $props();
	const empty = $derived(!outputs || (!outputs.branches.length && !outputs.files.length && !outputs.reportAt));
</script>

<div class="outputs" data-item-outputs>
	{#if empty || !outputs}
		<EmptyState title="Nothing made yet" icon="package">Branches, pull requests and files the work makes show here.</EmptyState>
	{:else}
		{#if outputs.branches.length}
			<section>
				<GroupHead label="Branches" count={outputs.branches.length} />
				{#each outputs.branches as branch (branch.repo + branch.branch)}
					<div class="p-row out">
						<Icon name="git-branch" class="p-i" />
						<span class="p-mono">{branch.repo}</span>
						<span class="p-c2 p-mono ell">{branch.branch}</span>
						{#if branch.prUrl}<a class="p-link" href={branch.prUrl} target="_blank" rel="noreferrer">Pull request <Icon name="external-link" class="p-i" /></a>{/if}
					</div>
				{/each}
			</section>
		{/if}
		{#if outputs.files.length}
			<section>
				<GroupHead label="Files" count={outputs.files.length} />
				{#each outputs.files as path (path)}
					{@const href = fileHref?.(path) ?? null}
					<div class="p-row out">
						<Icon name="file-text" class="p-i" />
						{#if href}<a class="p-link p-mono ell" {href}>{path}</a>{:else}<span class="p-mono ell">{path}</span>{/if}
					</div>
				{/each}
			</section>
		{/if}
		{#if outputs.reportAt}
			<p class="p-c3">Report written {shortAgo(outputs.reportAt)} ago.</p>
		{/if}
	{/if}
</div>

<style>
	.outputs {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		max-width: 860px;
		padding: var(--s3);
	}
	.out {
		gap: var(--s1);
	}
	.ell {
		overflow: hidden;
		min-width: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
