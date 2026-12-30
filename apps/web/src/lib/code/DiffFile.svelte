<script lang="ts" module>
	export type DiffFileStatus = "A" | "M" | "D" | "R";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	/*
	 * One changed file of a diff: a head with the fold button, the file's name and folder, its line counts, and Viewed at
	 * its right edge when the caller keeps that; the diff under it while it is open.
	 */
	import { Button, Checkbox, cx, Icon, IconButton, Spinner } from "@yard/shared/ui";

	interface Props {
		path: string;
		status: DiffFileStatus;
		additions: number;
		deletions: number;
		open: boolean;
		/** The diff was cut short: shows a "Load full diff" row under the body. */
		truncated?: boolean;
		/** The diff (or the full diff) is being fetched. */
		loading?: boolean;
		ontoggle: () => void;
		onloadfull?: () => void;
		/** Shows a Discard button (uncommitted changes only). */
		ondiscard?: () => void;
		/** Marked as read: the checkbox at the right edge of the head. Without `onviewed` there is none. */
		viewed?: boolean;
		onviewed?: () => void;
		/** Open comment threads on its lines: a count in the head. */
		comments?: number;
		/** The diff body (a DiffLines block). */
		children?: Snippet;
	}

	let { path, status, additions, deletions, open, truncated = false, loading = false, ontoggle, onloadfull, ondiscard, viewed = false, onviewed, comments = 0, children }: Props = $props();

	const STATUS = {
		A: { tone: "bg-ok-bg text-ok-text", label: "Added" },
		M: { tone: "", label: "Modified" },
		D: { tone: "bg-danger-bg text-danger-text", label: "Deleted" },
		R: { tone: "bg-info-bg text-info-text", label: "Renamed" },
	};
	const name = $derived(path.split("/").pop() ?? path);
	const dir = $derived(path.slice(0, Math.max(0, path.length - name.length - 1)));
</script>

<section class="min-w-0 overflow-hidden rounded-panel border border-line bg-surface" aria-label={path} data-diff-file={path} data-diff-viewed={viewed ? "" : undefined}>
	<div class={cx("flex min-h-10 min-w-0 items-center gap-2 bg-bg-subtle py-1 pl-2 pr-3", open && "border-b border-line")}>
		<IconButton label={`${open ? "Fold" : "Unfold"} ${name}`} size={28} expanded={open} onclick={() => ontoggle()}><Icon name={open ? "chevron-down" : "chevron-right"} size={16} /></IconButton>
		<button type="button" class="flex min-w-0 flex-[0_1_auto] cursor-pointer items-baseline gap-2 overflow-hidden whitespace-nowrap rounded-control border-none bg-transparent p-0 text-left font-mono text-small text-fg" title={path} onclick={() => ontoggle()}>
			<span class="flex-none">{name}</span>{#if dir}<span class="min-w-0 truncate text-fg-muted">{dir}</span>{/if}
		</button>
		{#if status !== "M"}<span class={cx("flex-none rounded-control px-1.5 text-small font-medium", STATUS[status].tone)}>{STATUS[status].label}</span>{/if}
		<span class="flex-none whitespace-nowrap font-mono text-small tabular-nums"><span class="text-ok-text">+{additions}</span> <span class="text-danger-text">−{deletions}</span></span>
		<span class="flex-1"></span>
		{#if comments}<span class="flex flex-none items-center gap-1 text-small text-fg-muted" title={`${comments} open comment${comments === 1 ? "" : "s"}`} data-diff-comments={comments}><Icon name="message-square" size={14} /><span class="tabular-nums">{comments}</span><span class="sr-only"> open comment{comments === 1 ? "" : "s"}</span></span>{/if}
		{#if ondiscard}<Button size="xs" variant="secondary" onclick={() => ondiscard()}>Discard</Button>{/if}
		{#if onviewed}
			<span class="flex flex-none" data-tip="Viewed (V)" data-diff-viewed-toggle><Checkbox checked={viewed} label={`Viewed ${name}`} onchange={() => onviewed()} /></span>
		{/if}
	</div>
	{#if open}
		<div class="overflow-hidden">
			{#if children}{@render children()}{/if}
			{#if loading && !truncated}
				<div class="flex items-center gap-2 px-3 py-2.5 text-small text-fg-muted"><Spinner />Loading diff…</div>
			{/if}
			{#if truncated}
				<div class="flex items-center gap-2.5 border-t border-line px-3 py-2 text-small text-fg-muted">
					<span class="flex-1">Large diff, showing the first part.</span>
					<Button size="sm" variant="secondary" {loading} onclick={() => onloadfull?.()}>Load full diff</Button>
				</div>
			{/if}
		</div>
	{/if}
</section>
