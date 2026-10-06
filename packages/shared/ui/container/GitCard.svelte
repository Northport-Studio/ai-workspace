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
	const PR_TONES = { open: "text-paper-green", merged: "text-paper-accent", closed: "text-paper-red" };
	const inert = $derived(readonly || actionDisabled);
</script>

<div class="overflow-hidden rounded-[11px] border border-paper-line-2 bg-paper-white text-ink">
	<div class={cx("flex flex-wrap items-center gap-[10px] px-[12px] py-[10px]", !shut && "border-b border-paper-line")}>
		<!-- A basis, so on a narrow card the rest wraps under the name instead of squeezing it away. -->
		{#if oncollapse}
			<button
				type="button"
				class="flex min-w-0 flex-[1_1_140px] items-center gap-[6px] border-none bg-transparent p-0 text-left text-ink hover:text-ink-2"
				aria-expanded={!collapsed}
				aria-controls="{uid}-body"
				title={collapsed ? "Expand" : "Collapse"}
				onclick={() => oncollapse()}
			>
				<Icon name={collapsed ? "chevron-right" : "chevron-down"} size={12} class="flex-none text-ink-4" />
				<span class="min-w-0 truncate font-mono text-[12.5px] font-semibold">{repo}</span>
			</button>
		{:else}
			<span class="min-w-0 flex-[1_1_140px] truncate font-mono text-[12.5px] font-semibold">{repo}</span>
		{/if}
		<span class="font-mono text-[11px] text-ink-4">{branch}</span>
		{#if shut && summary}
			<span class="font-mono text-[11px] text-ink-4" data-git-summary>{summary}</span>
		{/if}
		{#if pr}
			<a href={pr.url} target="_blank" rel="noreferrer" class={cx("rounded-[5px] bg-paper-fill px-[7px] py-[2px] font-mono text-[11px] hover:underline", PR_TONES[pr.state])}>#{pr.number} · {pr.state}</a>
		{/if}
		<span class="font-mono text-[11px] text-paper-green">+{additions}</span>
		<span class="font-mono text-[11px] text-paper-red">−{deletions}</span>
		{#if secondaryLabel}
			<button type="button" class="rounded-[6px] border border-paper-line-3 bg-paper-white px-[10px] py-[3px] text-[11px] font-semibold text-ink-3 hover:bg-paper" onclick={() => onsecondary?.()}>{secondaryLabel}</button>
		{/if}
		<button
			type="button"
			disabled={inert}
			class={cx("rounded-[6px] border-none px-[10px] py-[4px] text-[11px] font-semibold text-white", inert ? "bg-paper-disabled" : "bg-accent-strong hover:brightness-110")}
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
							<button type="button" class="flex gap-[8px] border-none bg-transparent p-0 text-left text-[12px] text-ink-2 hover:text-ink" onclick={() => oncommit(commit.sha)}>
								<span class="flex-none font-mono text-paper-accent">{commit.short}</span><span class="min-w-0 truncate">{commit.message}</span>
							</button>
						{:else}
							<div class="flex gap-[8px] text-[12px] text-ink-2">
								<span class="flex-none font-mono text-paper-accent">{commit.short}</span><span class="min-w-0 truncate">{commit.message}</span>
							</div>
						{/if}
					{:else}
						<span class="text-[12px] text-ink-5">No commits yet</span>
					{/each}
				</div>
			{/if}
			{#if children}{@render children()}{/if}
		{/if}
	</div>
</div>
