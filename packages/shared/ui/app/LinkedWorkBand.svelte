<script lang="ts" module>
	/** A project started from a doc, as the doc's band shows it. */
	export interface LinkedWork {
		id: string;
		title: string;
		/** Its state in a word: "Writing spec", "Working", "Needs you", "Done". */
		state: string;
		tone?: "info" | "warn" | "danger" | "ok" | "neutral";
		/** Done of total, 0–1; null without steps. */
		progress?: number | null;
		/** "step 3 of 6". */
		step?: string;
		onopen: () => void;
	}
</script>

<script lang="ts">
	/*
	 * The projects started from a doc, one row each, the active ones first: its state, a slim bar and "step 3 of 6", and
	 * Open project. As a band under the doc's header, or `inline` as the doc's "Used by" lines under its byline.
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		items: LinkedWork[];
		/** "Used by", in the doc's body under its byline, instead of a band under its header. */
		inline?: boolean;
	}

	let { items, inline = false }: Props = $props();
	const TONE: Record<NonNullable<LinkedWork["tone"]>, string> = { info: "text-info-text", warn: "text-warn-text", danger: "text-danger-text", ok: "text-ok-text", neutral: "text-fg-muted" };
</script>

{#if items.length && inline}
	<div class="flex min-w-0 flex-col gap-1 pb-4 text-small" role="group" aria-label="Used by" data-linked-work={items.length}>
		<span class="text-fg-muted">Used by</span>
		{#each items as item (item.id)}
			<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5" data-linked-project={item.id}>
				<span class="flex min-w-0 flex-[0_1_auto] items-center gap-2 font-medium text-fg"><Icon name="layers" size={14} class="flex-none text-fg-muted" /><span class="min-w-0 truncate" title={item.title}>{item.title}</span></span>
				<span class={cx("flex-none", TONE[item.tone ?? "info"])} data-linked-state>{item.state}</span>
				{#if item.progress != null}
					<span class="h-1 w-16 flex-none overflow-hidden rounded-full bg-surface-active" role="progressbar" aria-label="Progress of {item.title}" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(item.progress * 100)}>
						<span class="block h-full rounded-full bg-accent-text" style="width:{Math.round(item.progress * 100)}%"></span>
					</span>
				{/if}
				{#if item.step}<span class="flex-none text-fg-muted" data-linked-step>{item.step}</span>{/if}
				<button type="button" class="min-h-6 flex-none border-none bg-transparent p-0 text-small text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg max-sm:min-h-11" aria-label="Open project {item.title}" data-linked-open onclick={item.onopen}>Open project</button>
			</div>
		{/each}
	</div>
{:else if items.length}
	<div class="flex flex-none flex-col border-b border-line bg-accent-subtle" role="region" aria-label="Linked work" data-linked-work={items.length}>
		{#each items as item (item.id)}
			<div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-small" data-linked-project={item.id}>
				<span class="flex min-w-0 items-center gap-2 text-fg"><Icon name="layers" size={14} class="flex-none" /><span class="flex-none font-semibold">Linked work:</span><span class="min-w-0 truncate">{item.title}</span></span>
				<span class={cx("flex-none", TONE[item.tone ?? "info"])} data-linked-state>{item.state}</span>
				{#if item.progress != null}
					<span class="h-1 w-[120px] flex-none overflow-hidden rounded-full bg-surface-active" role="progressbar" aria-label="Progress of {item.title}" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(item.progress * 100)}>
						<span class="block h-full rounded-full bg-accent-text" style="width:{Math.round(item.progress * 100)}%"></span>
					</span>
				{/if}
				{#if item.step}<span class="flex-none text-fg-muted">{item.step}</span>{/if}
				<span class="flex-1"></span>
				<button type="button" class="flex-none border-none bg-transparent p-0 text-small font-medium text-fg underline underline-offset-2 hover:text-accent-text" data-linked-open onclick={item.onopen}>Open project</button>
			</div>
		{/each}
	</div>
{/if}
