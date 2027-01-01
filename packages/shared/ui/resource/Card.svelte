<script lang="ts">
	/*
	 * A panel with a head, a body and a foot; with a `ref` and `draggable` its head is the drag handle for that thing. With
	 * `onselect` it is one choice of a radio group. With `layout="item"` it stands for one thing, with no head: its mark,
	 * title, badges and lines beside its actions, and what opens from it below.
	 */
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import { TONE_CHIP } from "../tone.ts";
	import type { IconName } from "../icons.ts";
	import type { EntityRef } from "../../src/entity/index.ts";
	import DragIcon from "./DragIcon.svelte";
	import { resourceView, startResourceDrag } from "./view.ts";

	interface Props {
		/** The head's text. */
		title?: string;
		icon?: IconName;
		/** Replaces the head's title. */
		head?: Snippet;
		/** Buttons on the right of the head. */
		actions?: Snippet;
		footer?: Snippet;
		/** The head's wash: a state, always with its word in the title or head. */
		tone?: "neutral" | "ok" | "warn" | "danger" | "info";
		/** What the card stands for. */
		ref?: EntityRef;
		/** Its head drags `ref`, as its kind allows. */
		draggable?: boolean;
		/** With `onselect`, the whole card is one choice of a radio group; `description` is its second line. */
		onselect?: () => void;
		selected?: boolean;
		disabled?: boolean;
		description?: string;
		/** One card of a page made of cards: its title is a heading, its head plain, and `id` is what the address names. */
		page?: boolean;
		id?: string;
		/** `item`: one thing, with its mark and lines; `panel`: head, body, foot. */
		layout?: "panel" | "item";
		/** Item: what leads it, an avatar or a mark. */
		leading?: Snippet;
		/** Item: a short line above the title. */
		eyebrow?: string;
		/** Item: tags and states beside the title. */
		badges?: Snippet;
		/** Item: more lines under the description. */
		details?: Snippet;
		/** Item: a picture across its top. */
		media?: Snippet;
		/** Item: tighter, for what sits inside a note. */
		compact?: boolean;
		/** Item: what it points at is gone. */
		missing?: boolean;
		/** Item: the waiting for it to load. */
		busy?: boolean;
		/** Item: pressed, it opens what it stands for. */
		onopen?: () => void;
		/** Item: a tooltip. */
		hover?: string;
		/** Attributes on the card. */
		data?: Record<string, string | undefined>;
		/** `false` when the body brings its own padding (a table, a diff). */
		padded?: boolean;
		class?: string;
		children?: Snippet;
	}

	let { title, icon, head, actions, footer, tone = "neutral", ref, draggable = false, onselect, selected = false, disabled = false, description, page = false, id, layout = "panel", leading, eyebrow, badges, details, media, compact = false, missing = false, busy = false, onopen, hover, data, padded = true, class: klass = "", children }: Props = $props();

	let root = $state<HTMLElement>();
	const view = $derived(ref ? resourceView(ref, title) : null);
	const canDrag = $derived(draggable && !!view?.draggable);
	const hasHead = $derived(!!(title || head || actions || canDrag));
	/** The head in its tone's chip colours; a neutral head is the subtle panel colour, not a chip's grey. */
	const TONE = { ...TONE_CHIP, neutral: "bg-bg-subtle text-fg" };

	function dragstart(event: DragEvent) {
		if (!ref || !canDrag) return;
		startResourceDrag(event, ref, view?.label);
		if (root) event.dataTransfer?.setDragImage(root, 16, 16);
	}
	const shownIcon = $derived(icon ?? view?.icon);

	function openKey(event: KeyboardEvent) {
		if (!onopen || (event.key !== "Enter" && event.key !== " ")) return;
		event.preventDefault();
		onopen();
	}
</script>

{#if onselect}
	<button type="button" role="radio" aria-checked={selected} {disabled} onclick={() => onselect()} class={cx("flex flex-col gap-1 rounded-(--r-3) border p-3.5 text-left text-fg transition-colors duration-150", selected ? "border-accent-text bg-accent-subtle" : "border-line-strong bg-(--panel) hover:bg-(--hover)", disabled && "opacity-50", klass)}>
		<span class="flex items-center gap-2 text-(length:--text-md)/(--lh) font-medium">{#if icon}<Icon name={icon} size={16} class={selected ? "flex-none text-accent-text" : "flex-none text-(--text-2)"} />{/if}{title}</span>
		{#if description}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{description}</span>{/if}
	</button>
{:else if layout === "item"}
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		role={onopen ? "button" : undefined}
		tabindex={onopen ? -1 : undefined}
		title={hover}
		aria-busy={busy || undefined}
		class={cx("flex flex-col overflow-hidden rounded-(--r-3) border", missing ? "border-dashed border-line-strong bg-transparent" : "border-line bg-(--panel)", onopen && "cursor-pointer transition-colors duration-150 hover:border-line-strong", klass)}
		onclick={onopen}
		onkeydown={openKey}
		data-card-item
		{...data}
	>
		{#if media}{@render media()}{/if}
		<div class={cx("flex flex-wrap gap-x-3 gap-y-2", compact ? "items-center gap-x-2 px-2 py-1.5" : "items-start px-3.5 py-3")}>
			{#if leading}{@render leading()}{/if}
			<div class="flex min-w-[160px] flex-1 flex-col gap-[3px]">
				{#if eyebrow}<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{eyebrow}</span>{/if}
				{#if title || badges}
					<div class="flex min-w-0 flex-wrap items-center gap-2">
						{#if title}<span class={cx("min-w-0 break-words font-medium", compact ? "truncate text-(length:--text-sm)/(--lh)" : "text-(length:--text-md)/(--lh)", missing ? "text-(--text-2)" : "text-fg")}>{title}</span>{/if}
						{#if badges}{@render badges()}{/if}
					</div>
				{/if}
				{#if description}<span class={cx("whitespace-pre-line break-words", compact ? "truncate text-(length:--text-sm)/(--lh)" : "text-(length:--text-md)/(--lh)", missing ? "text-danger-text" : "text-(--text-2)")}>{description}</span>{/if}
				{#if details}{@render details()}{/if}
			</div>
			{#if actions}<div class="flex flex-wrap items-center gap-2">{@render actions()}</div>{/if}
		</div>
		{#if children}<div class="flex flex-col gap-2.5 px-3.5 pb-3">{@render children()}</div>{/if}
	</div>
{:else}
<section bind:this={root} {id} class={cx("min-w-0 flex-none overflow-hidden rounded-(--r-3) border bg-(--panel)", page ? "scroll-mt-4 border-line" : "border-line-strong", klass)} aria-label={page ? title : undefined} data-card={tone} data-resource={view?.key} {...data}>
	{#if hasHead}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<header class={cx("group flex items-center gap-2 border-b border-line px-3.5 py-2.5 text-(length:--text-sm)/(--lh) font-medium", page ? "bg-(--panel) text-fg" : TONE[tone], canDrag && "cursor-grab active:cursor-grabbing")} draggable={canDrag} ondragstart={dragstart}>
			{#if canDrag}
				<DragIcon icon={shownIcon} size={16} draggable />
			{:else if shownIcon}
				<Icon name={shownIcon} size={16} class="flex-none" />
			{/if}
			<div class="min-w-0 flex-1 truncate">
				{#if head}{@render head()}{:else if page}<h2 class="m-0 truncate text-(length:--text-md)/(--lh) font-bold text-fg">{title}</h2>{:else}{title}{/if}
			</div>
			{#if actions}<div class={cx("flex flex-none items-center gap-1.5", page && "flex-wrap font-normal text-(--text-2)")} data-card-actions>{@render actions()}</div>{/if}
		</header>
	{/if}
	{#if children}<div class={cx("text-(length:--text-sm)/(--lh) text-fg", padded ? (page ? "flex min-w-0 flex-col gap-3 p-4" : "flex flex-col gap-2 px-3.5 py-3") : page && "flex min-w-0 flex-col py-1")}>{@render children()}</div>{/if}
	{#if footer}<footer class="flex items-center gap-2 border-t border-line px-3.5 py-2.5 text-(length:--text-sm)/(--lh)">{@render footer()}</footer>{/if}
</section>
{/if}
