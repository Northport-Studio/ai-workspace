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
	import { TONE_TEXT as TONE } from "../tone.ts";

	interface Props {
		items: LinkedWork[];
		/** "Used by", in the doc's body under its byline, instead of a band under its header. */
		inline?: boolean;
	}

	let { items, inline = false }: Props = $props();

</script>

{#if items.length && inline}
	<div class="flex min-w-0 flex-col gap-1 pb-4 text-(length:--text-sm)/(--lh)" role="group" aria-label="Used by" data-linked-work={items.length}>
		<span class="text-(--text-2)">Used by</span>
		{#each items as item (item.id)}
			<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5" data-linked-project={item.id}>
				<span class="flex min-w-0 flex-[0_1_auto] items-center gap-2 font-medium text-fg"><Icon name="layers" size={14} class="flex-none text-(--text-2)" /><span class="min-w-0 truncate" title={item.title}>{item.title}</span></span>
				<span class={cx("flex-none", TONE[item.tone ?? "info"])} data-linked-state>{item.state}</span>
				{#if item.progress != null}
					<span class="h-1 w-16 flex-none overflow-hidden rounded-full bg-(--press)" role="progressbar" aria-label="Progress of {item.title}" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(item.progress * 100)}>
						<span class="block h-full rounded-full bg-accent-text" style="width:{Math.round(item.progress * 100)}%"></span>
					</span>
				{/if}
				{#if item.step}<span class="flex-none text-(--text-2)" data-linked-step>{item.step}</span>{/if}
				<button type="button" class="min-h-6 flex-none border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline decoration-line-strong underline-offset-2 hover:text-fg max-sm:min-h-11" aria-label="Open project {item.title}" data-linked-open onclick={item.onopen}>Open project</button>
			</div>
		{/each}
	</div>
{:else if items.length}
	<div class="flex flex-none flex-col border-b border-line bg-accent-subtle" role="region" aria-label="Linked work" data-linked-work={items.length}>
		{#each items as item (item.id)}
			<div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-(length:--text-sm)/(--lh)" data-linked-project={item.id}>
				<span class="flex min-w-0 items-center gap-2 text-fg"><Icon name="layers" size={14} class="flex-none" /><span class="flex-none font-semibold">Linked work:</span><span class="min-w-0 truncate">{item.title}</span></span>
				<span class={cx("flex-none", TONE[item.tone ?? "info"])} data-linked-state>{item.state}</span>
				{#if item.progress != null}
					<span class="h-1 w-[120px] flex-none overflow-hidden rounded-full bg-(--press)" role="progressbar" aria-label="Progress of {item.title}" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(item.progress * 100)}>
						<span class="block h-full rounded-full bg-accent-text" style="width:{Math.round(item.progress * 100)}%"></span>
					</span>
				{/if}
				{#if item.step}<span class="flex-none text-(--text-2)">{item.step}</span>{/if}
				<span class="flex-1"></span>
				<button type="button" class="flex-none border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) font-medium text-fg underline underline-offset-2 hover:text-accent-text" data-linked-open onclick={item.onopen}>Open project</button>
			</div>
		{/each}
	</div>
{/if}
