<script lang="ts" module>
	export type DiffFileStatus = "A" | "M" | "D" | "R";
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import { cx } from "../cx.ts";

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
		/** The diff body (a DiffLines block). */
		children?: Snippet;
	}

	let { path, status, additions, deletions, open, truncated = false, loading = false, ontoggle, onloadfull, ondiscard, children }: Props = $props();

	const STATUS = {
		A: { tone: "bg-ok-bg text-ok-text", label: "added" },
		M: { tone: "bg-warn-bg text-warn-text", label: "modified" },
		D: { tone: "bg-danger-bg text-danger-text", label: "deleted" },
		R: { tone: "bg-accent-subtle text-accent-text", label: "renamed" },
	};
</script>

<div class="flex min-w-0 flex-col">
	<div class={cx("flex items-center gap-[10px] border border-line bg-surface px-[10px] py-[7px]", open ? "rounded-t-panel" : "rounded-panel")}>
		<button type="button" class="flex min-w-0 flex-1 items-center gap-[8px] border-none bg-transparent p-0 text-left text-fg hover:text-fg" aria-expanded={open} onclick={() => ontoggle()}>
			<Icon name={open ? "chevron-down" : "chevron-right"} size={12} class="flex-none text-fg-muted" />
			<span class="min-w-0 truncate font-mono text-small">{path}</span>
		</button>
		<span class={cx("flex-none rounded-control px-[5px] py-[1px] font-mono text-small font-semibold", STATUS[status].tone)} title={STATUS[status].label}>{status}</span>
		<span class="flex-none whitespace-nowrap font-mono text-small"><span class="text-ok-text">+{additions}</span> <span class="text-danger-text">−{deletions}</span></span>
		{#if ondiscard}<Button size="sm" variant="secondary" onclick={() => ondiscard()}>Discard</Button>{/if}
	</div>
	{#if open}
		<div class="overflow-hidden rounded-b-panel border-x border-b border-line bg-bg-subtle">
			{#if children}{@render children()}{/if}
			{#if loading && !truncated}
				<div class="flex items-center gap-[8px] px-[12px] py-[10px] text-small text-fg-muted"><Spinner />Loading diff…</div>
			{/if}
			{#if truncated}
				<div class="flex items-center gap-[10px] border-t border-line px-[12px] py-[8px] text-small text-fg-muted">
					<span class="flex-1">Large diff, showing the first part.</span>
					<Button size="sm" variant="secondary" {loading} onclick={() => onloadfull?.()}>Load full diff</Button>
				</div>
			{/if}
		</div>
	{/if}
</div>
