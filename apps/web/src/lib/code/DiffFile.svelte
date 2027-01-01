<script lang="ts" module>
	export type DiffFileStatus = "A" | "M" | "D" | "R";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { plural } from "@yard/shared";
	/*
	 * One changed file of a diff: a head with the fold button, the file's name and folder, its line counts, and Viewed at
	 * its right edge when the caller keeps that; the diff under it while it is open. On Pane's `.p-diff-file` and
	 * `.p-diff-head` (F27, A16), the status as a `.p-change-st` letter and the counts as a `.p-diffstat`.
	 */
	import { Button, Checkbox, Icon, IconButton, Spinner } from "@yard/shared/ui";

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

	const STATUS = { A: "Added", M: "Modified", D: "Deleted", R: "Renamed" };
	const name = $derived(path.split("/").pop() ?? path);
	const dir = $derived(path.slice(0, Math.max(0, path.length - name.length - 1)));
</script>

<section class="p-diff-file" aria-label={path} data-diff-file={path} data-diff-viewed={viewed ? "" : undefined}>
	<div class={["p-diff-head min-h-10 h-auto! py-1 pl-2!", !open && "shadow-none!"]}>
		<IconButton label={`${open ? "Fold" : "Unfold"} ${name}`} size={28} expanded={open} onclick={() => ontoggle()}><Icon name={open ? "chevron-down" : "chevron-right"} size={16} /></IconButton>
		<span class="p-change-st {status.toLowerCase()}" title={STATUS[status]}>{status}<span class="sr-only"> {STATUS[status]}</span></span>
		<button type="button" class="p-diff-path flex min-w-0 flex-[0_1_auto] cursor-pointer items-baseline gap-2 border-none bg-transparent p-0 text-left" title={path} onclick={() => ontoggle()}>
			<span class="flex-none">{name}</span>{#if dir}<span class="p-c3 min-w-0 truncate">{dir}</span>{/if}
		</button>
		<span class="p-diffstat ml-0! flex-none"><span class="add">+{additions}</span> <span class="del">−{deletions}</span></span>
		<span class="flex-1"></span>
		{#if comments}<span class="flex flex-none items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)" title={plural(comments, "open comment")} data-diff-comments={comments}><Icon name="message-square" size={14} /><span class="tabular-nums">{comments}</span><span class="sr-only"> {comments === 1 ? "open comment" : "open comments"}</span></span>{/if}
		{#if ondiscard}<Button size="xs" variant="secondary" onclick={() => ondiscard()}>Discard</Button>{/if}
		{#if onviewed}
			<span class="flex flex-none" data-tip="Viewed (V)" data-diff-viewed-toggle><Checkbox checked={viewed} label={`Viewed ${name}`} onchange={() => onviewed()} /></span>
		{/if}
	</div>
	{#if open}
		<div class="overflow-hidden">
			{#if children}{@render children()}{/if}
			{#if loading && !truncated}
				<div class="flex items-center gap-2 px-3 py-2.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner />Loading diff…</div>
			{/if}
			{#if truncated}
				<div class="flex items-center gap-2.5 px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)" style:box-shadow="inset 0 1px 0 var(--line)">
					<span class="flex-1">Large diff, showing the first part.</span>
					<Button size="sm" variant="secondary" {loading} onclick={() => onloadfull?.()}>Load full diff</Button>
				</div>
			{/if}
		</div>
	{/if}
</section>
