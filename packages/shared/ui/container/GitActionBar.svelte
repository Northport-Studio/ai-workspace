<script lang="ts" module>
	export type GitBarMergeable = "mergeable" | "conflicting" | "unknown";
	export type GitBarBusy = "fetch" | "pull" | "update" | "push" | "primary";

	export interface GitBarPr {
		number: number;
		url: string;
		state: "open" | "merged" | "closed";
		/** Whether GitHub can merge it; only said for an open one. */
		mergeable?: GitBarMergeable | null;
	}
</script>

<script lang="ts">
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		/** The base branch as people say it: `main`. */
		base: string;
		/** Commits the branch has that the base does not, and the other way round (as last fetched). */
		ahead: number;
		behind: number;
		/** Uncommitted files. */
		changed: number;
		/** Commits on the branch's own upstream that are not here: Pull is offered when there are any. */
		upstreamBehind?: number;
		pr?: GitBarPr | null;
		/** The next step of the ladder for this worktree. Leave out where another button already is that step. */
		primary?: { label: string; disabled?: boolean } | null;
		/** What is going on instead of a step: "Resolving conflicts…", "A merge is half done". */
		status?: string;
		/** `amber` for a state that needs someone, `accent` while something runs. */
		statusTone?: "accent" | "amber";
		/** The action in flight: its button spins and the others wait. */
		busy?: GitBarBusy | null;
		/** Nothing can be changed (a viewer, or the runner is offline): only the counts show. */
		readonly?: boolean;
		onprimary?: () => void;
		onfetch?: () => void;
		/** Shown only when the upstream is ahead. */
		onpull?: () => void;
		/** "Update from <base>", shown only when the branch is behind its base. */
		onupdate?: () => void;
		/** Shown when given: a Push beside the primary step. */
		onpush?: () => void;
	}

	let { base, ahead, behind, changed, upstreamBehind = 0, pr = null, primary = null, status, statusTone = "accent", busy = null, readonly = false, onprimary, onfetch, onpull, onupdate, onpush }: Props = $props();

	const MERGEABLE: Record<GitBarMergeable, { label: (base: string) => string; tone: string }> = {
		mergeable: { label: () => "can be merged", tone: "text-ok-text" },
		conflicting: { label: (base) => `conflicts with ${base}`, tone: "text-warn-text" },
		unknown: { label: () => "checking…", tone: "text-fg-muted" },
	};
	const mergeable = $derived(pr?.state === "open" && pr.mergeable ? { label: MERGEABLE[pr.mergeable].label(base), tone: MERGEABLE[pr.mergeable].tone } : null);

	const BTN = "flex flex-none items-center gap-[6px] rounded-control border border-line-strong bg-transparent px-[9px] py-[3px] text-small font-medium text-fg transition-colors duration-100 hover:bg-surface-hover hover:text-fg disabled:opacity-50";
	const COUNT = "flex-none whitespace-nowrap font-mono text-small";
</script>

<!-- One worktree's git state and what can be done about it: counts on the left, then the state, then the actions. -->
<div class="flex flex-wrap items-center gap-x-[10px] gap-y-[6px] border-b border-line bg-bg-subtle px-[12px] py-[7px] text-fg" data-git-actions>
	<span class={cx(COUNT, ahead > 0 ? "text-fg" : "text-fg-muted")} title={`${ahead} commit(s) on this branch that ${base} does not have`} data-git-ahead={ahead}>↑ {ahead}</span>
	<span class={cx(COUNT, behind > 0 ? "text-warn-text" : "text-fg-muted")} title={`${behind} commit(s) on ${base} that this branch does not have (as last fetched)`} data-git-behind={behind}>↓ {behind}</span>
	<span class={cx(COUNT, changed > 0 ? "text-fg" : "text-fg-muted")} title="Uncommitted files" data-git-changed={changed}>{changed} changed</span>
	{#if pr}
		<a href={pr.url} target="_blank" rel="noopener noreferrer" class="flex-none whitespace-nowrap font-mono text-small text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg" data-git-pr={pr.state}>#{pr.number} · {pr.state} ↗</a>
		{#if mergeable}<span class={cx("flex-none whitespace-nowrap font-mono text-small", mergeable.tone)} data-git-mergeable={pr.mergeable}>{mergeable.label}</span>{/if}
	{/if}
	{#if status}
		<span class={cx("flex min-w-0 items-center gap-[6px] text-small", statusTone === "amber" ? "text-warn-text" : "text-accent-text")} role="status" data-git-status>
			{#if statusTone === "accent"}<Spinner size={8} />{/if}<span class="min-w-0 truncate">{status}</span>
		</span>
	{/if}
	<span class="min-w-[4px] flex-1"></span>
	{#if !readonly}
		{#if onfetch}
			<button type="button" class={BTN} disabled={busy !== null} title="Ask GitHub what is new; nothing in the worktree changes" data-git-action="fetch" onclick={() => onfetch()}>{#if busy === "fetch"}<Spinner size={8} tone="current" />{/if}Fetch</button>
		{/if}
		{#if onpull && upstreamBehind > 0}
			<button type="button" class={BTN} disabled={busy !== null} title={`Bring ${upstreamBehind} commit(s) from the branch on GitHub (fast-forward only)`} data-git-action="pull" onclick={() => onpull()}>{#if busy === "pull"}<Spinner size={8} tone="current" />{/if}Pull ↓{upstreamBehind}</button>
		{/if}
		{#if onupdate && behind > 0}
			<button type="button" class={BTN} disabled={busy !== null} title={`Merge ${base} into this branch`} data-git-action="update" onclick={() => onupdate()}>{#if busy === "update"}<Spinner size={8} tone="current" />{/if}Update from {base}</button>
		{/if}
		{#if onpush}
			<button type="button" class={BTN} disabled={busy !== null} data-git-action="push" onclick={() => onpush()}>{#if busy === "push"}<Spinner size={8} tone="current" />{/if}Push</button>
		{/if}
		{#if primary}
			<button
				type="button"
				disabled={busy !== null || primary.disabled}
				class="flex flex-none items-center gap-[6px] rounded-control border-none bg-accent-hover px-[10px] py-[4px] text-small font-semibold text-accent-contrast transition-[filter] duration-100 hover:brightness-110 disabled:opacity-55"
				data-git-action="primary"
				onclick={() => onprimary?.()}
			>
				{#if busy === "primary"}<Spinner size={8} tone="current" />{/if}{primary.label}
			</button>
		{/if}
	{/if}
</div>
