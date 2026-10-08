<script lang="ts" module>
	export interface GitCardCommit {
		sha: string;
		short: string;
		message: string;
	}

	export interface GitCardPr {
		number: number;
		state: "open" | "merged" | "closed";
		url: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		repo: string;
		branch: string;
		additions: number;
		deletions: number;
		/** Read-only worktree: the action button is greyed out and inert. */
		readonly?: boolean;
		actionLabel: string;
		actionDisabled?: boolean;
		/** Optional outline button before the action, e.g. "Pull". */
		secondaryLabel?: string;
		/** Leave out when the commits are shown elsewhere (a `CommitList` in `children`). */
		commits?: GitCardCommit[];
		pr?: GitCardPr;
		onaction: () => void;
		onsecondary?: () => void;
		/** Makes commit rows clickable. */
		oncommit?: (sha: string) => void;
		/** The diff (a DiffLines block). */
		children?: Snippet;
		/** Hides the commits and the body; the header stays. Needs `oncollapse`. */
		collapsed?: boolean;
		/** Shows a chevron before the name; the chevron and the name toggle `collapsed`. */
		oncollapse?: () => void;
		/** Shown after the branch while collapsed, e.g. "3 changed files". */
		summary?: string;
	}

	let { repo, branch, additions, deletions, readonly = false, actionLabel, actionDisabled = false, secondaryLabel, commits, pr, onaction, onsecondary, oncommit, children, collapsed = false, oncollapse, summary }: Props = $props();

	const uid = $props.id();
	const shut = $derived(!!oncollapse && collapsed);
	const PR_TONES = { open: "text-ok-text", merged: "text-accent-text", closed: "text-danger-text" };
	const inert = $derived(readonly || actionDisabled);
</script>

<div class="overflow-hidden rounded-panel border border-line bg-surface text-fg">
	<div class={cx("flex flex-wrap items-center gap-[10px] px-[12px] py-[10px]", !shut && "border-b border-line")}>
		<!-- A basis, so on a narrow card the rest wraps under the name instead of squeezing it away. -->
		{#if oncollapse}
			<button
				type="button"
				class="flex min-w-0 flex-[1_1_140px] items-center gap-[6px] border-none bg-transparent p-0 text-left text-fg hover:text-fg"
				aria-expanded={!collapsed}
				aria-controls="{uid}-body"
				title={collapsed ? "Expand" : "Collapse"}
				onclick={() => oncollapse()}
			>
				<Icon name={collapsed ? "chevron-right" : "chevron-down"} size={12} class="flex-none text-fg-muted" />
				<span class="min-w-0 truncate font-mono text-small font-semibold">{repo}</span>
			</button>
		{:else}
			<span class="min-w-0 flex-[1_1_140px] truncate font-mono text-small font-semibold">{repo}</span>
		{/if}
		<span class="font-mono text-small text-fg-muted">{branch}</span>
		{#if shut && summary}
			<span class="font-mono text-small text-fg-muted" data-git-summary>{summary}</span>
		{/if}
		{#if pr}
			<a href={pr.url} target="_blank" rel="noreferrer" class={cx("rounded-control bg-surface-hover px-[7px] py-[2px] font-mono text-small hover:underline", PR_TONES[pr.state])}>#{pr.number} · {pr.state}</a>
		{/if}
		<span class="font-mono text-small text-ok-text">+{additions}</span>
		<span class="font-mono text-small text-danger-text">−{deletions}</span>
		{#if secondaryLabel}
			<button type="button" class="rounded-control border border-line-strong bg-surface px-[10px] py-[3px] text-small font-semibold text-fg-muted hover:bg-surface" onclick={() => onsecondary?.()}>{secondaryLabel}</button>
		{/if}
		<button
			type="button"
			disabled={inert}
			class={cx("rounded-control border-none px-[10px] py-[4px] text-small font-semibold text-accent-contrast", inert ? "bg-surface-active" : "bg-accent-hover hover:brightness-110")}
			onclick={() => onaction()}
		>
			{actionLabel}
		</button>
	</div>
	<!-- Collapsed: nothing inside is drawn, so a collapsed worktree costs nothing. -->
	<div id="{uid}-body" hidden={shut}>
		{#if !shut}
			{#if commits}
				<div class="flex flex-col gap-[3px] px-[12px] py-[8px]">
					{#each commits as commit (commit.sha)}
						{#if oncommit}
							<button type="button" class="flex gap-[8px] border-none bg-transparent p-0 text-left text-small text-fg hover:text-fg" onclick={() => oncommit(commit.sha)}>
								<span class="flex-none font-mono text-accent-text">{commit.short}</span><span class="min-w-0 truncate">{commit.message}</span>
							</button>
						{:else}
							<div class="flex gap-[8px] text-small text-fg">
								<span class="flex-none font-mono text-accent-text">{commit.short}</span><span class="min-w-0 truncate">{commit.message}</span>
							</div>
						{/if}
					{:else}
						<span class="text-small text-fg-muted">No commits yet</span>
					{/each}
				</div>
			{/if}
			{#if children}{@render children()}{/if}
		{/if}
	</div>
</div>
