<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";

	interface Props {
		/** What it is, as a picture (a worktree, a lock for a read-only one, a pin) … */
		icon?: IconName;
		/** … or as a word in a small tag ("Note", "Link", "Code"). With both, the picture shows and the word is read out. */
		kind?: string;
		title: string;
		/** The title is a path, a repository or a file name. */
		mono?: boolean;
		/** A second line under the title: a branch, "Read-only, on main". */
		sub?: string;
		subMono?: boolean;
		/** 0 for a row of the section, 1 for a row inside another (a pinned block under "From Pinned"). */
		depth?: 0 | 1;
		/** Left out or gone: the title is quieter. */
		muted?: boolean;
		/** With rows inside it: whether they are shown. The whole title folds it. */
		expanded?: boolean;
		ontoggle?: () => void;
		/** Pressing the title opens what the row stands for. Not used with `expanded`. */
		onopen?: () => void;
		/** Quiet texts at the right: "On Dev, tab Context", "Alex, 20 minutes ago". On a phone they drop under the title. */
		meta?: string[];
		/** After the texts: a link, a state word, one small button. */
		children?: Snippet;
		data?: Record<string, string>;
	}

	let { icon, kind, title, mono = false, sub, subMono = false, depth = 0, muted = false, expanded, ontoggle, onopen, meta = [], children, data = {} }: Props = $props();

	const folds = $derived(expanded !== undefined);
	const TITLE = $derived(["block min-w-0 truncate text-body font-medium", mono && "font-mono", muted ? "text-fg-muted" : "text-fg"]);
</script>

<!-- One row of a section of a project's page: a worktree, a linked block, "From Pinned". Not selectable: a row has at most one thing to press at its right end. -->
<div class={["flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0 py-1.5 pr-3", sub ? "min-h-14" : "min-h-12"]} style="padding-left:{12 + depth * 28}px" data-project-row data-depth={depth} data-muted={muted ? "" : undefined} {...data}>
	{#snippet lead()}
		{#if folds}<Icon name={expanded ? "chevron-down" : "chevron-right"} size={16} class="flex-none text-fg-muted" />{/if}
		{#if kind && icon}
			<!-- Both: the picture shows, the word is what a screen reader says before the title. -->
			<Icon name={icon} size={16} class="flex-none text-fg-muted" /><span class="sr-only" data-project-row-kind>{kind}</span>
		{:else if kind}
			<span class="flex-none rounded-control border border-line bg-surface px-2 py-0.5 text-small font-normal text-fg-muted" data-project-row-kind>{kind}</span>
		{:else if icon}
			<Icon name={icon} size={16} class="flex-none text-fg-muted" />
		{/if}
		<span class="flex min-w-0 flex-col text-left">
			<span class={TITLE} {title} data-project-row-title>{title}</span>
			{#if sub}<span class={["block min-w-0 truncate text-small font-normal text-fg-muted", subMono && "font-mono"]} data-project-row-sub>{sub}</span>{/if}
		</span>
	{/snippet}
	{#if folds || onopen}
		<button type="button" aria-expanded={folds ? expanded : undefined} class="-ml-1 flex min-h-9 min-w-0 shrink items-center gap-2 rounded-control border-none bg-transparent px-1 text-left hover:bg-surface-hover max-sm:min-h-11 max-sm:min-w-[60%] max-sm:flex-1" data-project-row-open onclick={() => (folds ? ontoggle?.() : onopen?.())}>
			{@render lead()}
		</button>
	{:else}
		<span class="flex min-w-0 shrink items-center gap-2 max-sm:min-w-[60%] max-sm:flex-1">{@render lead()}</span>
	{/if}
	<!-- On a phone the quiet texts drop to a line of their own under the title; what can be pressed stays at the right. -->
	<span class="flex min-w-0 flex-1 items-center justify-end gap-x-3 overflow-hidden text-small text-fg-muted max-sm:order-last max-sm:basis-full max-sm:flex-wrap max-sm:justify-start max-sm:pb-1" data-project-row-meta>
		{#each meta as text (text)}<span class="min-w-0 truncate">{text}</span>{/each}
	</span>
	{#if children}<span class="flex flex-none items-center gap-2 text-small" data-project-row-actions>{@render children()}</span>{/if}
</div>
