<script lang="ts" module>
	import type { StatusTone } from "../Status.svelte";
	import type { IconName } from "../icons.ts";

	/** What the card of a mention shows. */
	export interface MentionPeekView {
		/** "Note", "Doc", "Repository", "Flow", "Person". */
		kindLabel: string;
		icon: IconName;
		heading: string;
		/** Where it lives: a canvas, the library, a repository's full name. */
		location?: string;
		/** A note's or doc's first lines, a link's address. */
		preview?: string;
		/** A picture of it (a prototype's screen). */
		image?: string;
		/** A monitor's last run, a cron monitor's health. */
		status?: { tone: StatusTone; label: string } | null;
		/** Short facts: a branch, when it changed. */
		details?: string[];
		state: "loading" | "ready" | "missing" | "error";
		error?: string;
	}
</script>

<script lang="ts">
	/*
	 * The card a mention in the chat shows while the pointer rests on it (or it has keyboard focus): what it is, where
	 * it lives and a short preview, with Open. Built like `GithubPeek`; the feed decides when it opens.
	 */
	import { portal } from "../anchor.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import { floating } from "../controls/floating.ts";

	interface Props extends MentionPeekView {
		/** The chip the card belongs to. */
		anchor: HTMLElement | null;
		/** The card's id: the chip names it with `aria-describedby`. */
		id?: string;
		/** Open where it lives; left out, the card has no Open button. */
		onopen?: () => void;
		/** Drawn where it stands instead of floating next to `anchor` (the design-system catalog). */
		inline?: boolean;
		onenter?: () => void;
		onleave?: () => void;
	}

	let { anchor, id, kindLabel, icon, heading, location, preview, image, status = null, details = [], state, error, onopen, inline = false, onenter, onleave }: Props = $props();

	const CARD = "w-[360px] max-w-[calc(100vw-16px)] overflow-hidden rounded-(--r-3) border border-line-strong bg-(--panel) text-fg shadow-overlay";
</script>

{#snippet card()}
	<div class="flex min-w-0 items-start gap-[8px] border-b border-line px-[10px] py-[8px]">
		<Icon name={icon} size={16} class={cx("mt-1 flex-none", state === "missing" ? "text-danger-text" : "text-info-text")} />
		<div class="flex min-w-0 flex-1 flex-col gap-[2px]">
			{#if state === "loading" && !heading}
				<Skeleton width="80%" />
			{:else}
				<span class="line-clamp-2 min-w-0 text-(length:--text-md)/(--lh) text-fg" data-mention-peek-heading>{heading}</span>
			{/if}
			<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{kindLabel}{location ? ` · ${location}` : ""}</span>
		</div>
		{#if status}<Status tone={status.tone} label={status.label} />{/if}
	</div>
	{#if state === "loading"}
		<div class="flex flex-col gap-[6px] px-[10px] py-[10px]" data-mention-peek-loading>
			<Skeleton width="70%" />
			<Skeleton width="45%" />
		</div>
	{:else if state === "error" || state === "missing"}
		<p class="m-0 px-[10px] py-[10px] text-(length:--text-sm)/(--lh) {state === 'missing' ? 'text-danger-text' : 'text-(--text-2)'}" data-mention-peek-error>{error || (state === "missing" ? "It is no longer there: deleted or moved." : "Could not read it.")}</p>
	{:else}
		{#if image}<img src={image} alt="" class="block max-h-[160px] w-full border-b border-line bg-bg-subtle object-cover object-top" />{/if}
		{#if preview}<p class="m-0 line-clamp-4 whitespace-pre-line break-words px-[10px] pt-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-mention-peek-preview>{preview}</p>{/if}
		{#if details.length}
			<div class="flex flex-wrap gap-[4px] px-[10px] pt-[8px]">
				{#each details as detail (detail)}<Tag>{detail}</Tag>{/each}
			</div>
		{/if}
		<div class="h-[8px]"></div>
	{/if}
	{#if onopen && state !== "missing"}
		<div class="flex items-center gap-2 border-t border-line px-[10px] py-[5px] text-(length:--text-sm)/(--lh) text-(--text-2)">
			<span class="flex-1">Click to open</span>
			<button type="button" class="inline-flex h-6 items-center rounded-(--r-2) border border-line-strong bg-(--panel) px-2 text-(length:--text-sm)/(--lh) font-medium text-fg transition-colors duration-100 hover:bg-(--hover)" onclick={onopen} data-mention-peek-open>Open</button>
		</div>
	{/if}
{/snippet}

{#if inline}
	<div class={CARD} {id} data-mention-peek={state}>{@render card()}</div>
{:else}
	<div use:portal use:floating={{ anchor, placement: "top-start", gap: 6 }} {id} role="tooltip" data-mention-peek={state} class={cx("z-[80]", CARD)} onpointerenter={onenter} onpointerleave={onleave}>
		{@render card()}
	</div>
{/if}
