<script lang="ts">
	/* A panel with a head, a body and a foot. With a `ref` and `draggable` its head is the drag handle for that thing. */
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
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
		/** `false` when the body brings its own padding (a table, a diff). */
		padded?: boolean;
		class?: string;
		children?: Snippet;
	}

	let { title, icon, head, actions, footer, tone = "neutral", ref, draggable = false, onselect, selected = false, disabled = false, description, padded = true, class: klass = "", children }: Props = $props();

	let root = $state<HTMLElement>();
	const view = $derived(ref ? resourceView(ref, title) : null);
	const canDrag = $derived(draggable && !!view?.draggable);
	const hasHead = $derived(!!(title || head || actions || canDrag));
	const TONE = { neutral: "bg-bg-subtle text-fg", ok: "bg-ok-bg text-ok-text", warn: "bg-warn-bg text-warn-text", danger: "bg-danger-bg text-danger-text", info: "bg-info-bg text-info-text" };

	function dragstart(event: DragEvent) {
		if (!ref || !canDrag) return;
		startResourceDrag(event, ref, view?.label);
		if (root) event.dataTransfer?.setDragImage(root, 16, 16);
	}
	const shownIcon = $derived(icon ?? view?.icon);
</script>

{#if onselect}
	<button type="button" role="radio" aria-checked={selected} {disabled} onclick={() => onselect()} class={cx("flex flex-col gap-1 rounded-panel border p-3.5 text-left text-fg transition-colors duration-150", selected ? "border-accent-text bg-accent-subtle" : "border-line-strong bg-surface hover:bg-surface-hover", disabled && "opacity-50", klass)}>
		<span class="flex items-center gap-2 text-body font-medium">{#if icon}<Icon name={icon} size={16} class={selected ? "flex-none text-accent-text" : "flex-none text-fg-muted"} />{/if}{title}</span>
		{#if description}<span class="text-small text-fg-muted">{description}</span>{/if}
	</button>
{:else}
<section bind:this={root} class={cx("flex-none overflow-hidden rounded-panel border border-line-strong bg-surface", klass)} data-card={tone} data-resource={view?.key}>
	{#if hasHead}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<header class={cx("group flex items-center gap-2 border-b border-line px-3.5 py-2.5 text-small font-medium", TONE[tone], canDrag && "cursor-grab active:cursor-grabbing")} draggable={canDrag} ondragstart={dragstart}>
			{#if canDrag}
				<DragIcon icon={shownIcon} size={16} draggable />
			{:else if shownIcon}
				<Icon name={shownIcon} size={16} class="flex-none" />
			{/if}
			<div class="min-w-0 flex-1 truncate">
				{#if head}{@render head()}{:else}{title}{/if}
			</div>
			{#if actions}<div class="flex flex-none items-center gap-1.5">{@render actions()}</div>{/if}
		</header>
	{/if}
	{#if children}<div class={cx("text-small text-fg", padded && "flex flex-col gap-2 px-3.5 py-3")}>{@render children()}</div>{/if}
	{#if footer}<footer class="flex items-center gap-2 border-t border-line px-3.5 py-2.5 text-small">{@render footer()}</footer>{/if}
</section>
{/if}
