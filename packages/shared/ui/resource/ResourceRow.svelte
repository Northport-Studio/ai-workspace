<script lang="ts">
	/* A reference as a row of a list or tree: the sidebar, Resources, a picker. Draggable and openable by what its kind says. */
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Status, { type StatusTone } from "../Status.svelte";
	import type { EntityRef } from "../../src/entity/index.ts";
	import DragIcon from "./DragIcon.svelte";
	import { activateOnKey, resourceItem, resourceView, startResourceDrag } from "./view.ts";

	interface Props {
		ref: EntityRef;
		/** What it is called here; else the ref's own label. */
		label?: string;
		/** A second line: "3 repos, crew of 3 working". */
		meta?: string;
		/** Nesting in a tree: 16px each. */
		depth?: number;
		/** The chosen row of a list (a filled tile). */
		selected?: boolean;
		/** The place you are, in navigation (the lichen fill). */
		current?: boolean;
		/** Drawn in place of the kind's icon, with its word as the name. */
		status?: { label: string; tone?: StatusTone };
		/** With `ontoggle`, on a kind that can unfold: the chevron's state. */
		expanded?: boolean;
		/** Makes the row a link. */
		href?: string;
		/** Repository directory name, kept on the drag for doc references. */
		slug?: string;
		onopen?: (ref: EntityRef) => void;
		ontoggle?: (ref: EntityRef) => void;
		/** A count, a +12, a row menu. */
		trailing?: Snippet;
		class?: string;
	}

	let { ref, label, meta, depth = 0, selected = false, current = false, status, expanded = false, href, slug, onopen, ontoggle, trailing, class: klass = "" }: Props = $props();

	const view = $derived(resourceView(ref, label));
	const canOpen = $derived(view.openable && (!!href || !!onopen));
	const canToggle = $derived(view.expandable && !!ontoggle);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={cx(
		"group flex min-h-7 min-w-0 items-center gap-1 rounded-control py-0.5 pr-1 text-small transition-colors duration-150",
		current ? "bg-accent text-accent-contrast" : selected ? "bg-surface-active text-fg" : "text-fg hover:bg-surface-hover",
		view.draggable && "cursor-grab active:cursor-grabbing",
		klass,
	)}
	style="padding-left:{4 + depth * 16}px"
	draggable={view.draggable}
	ondragstart={(event) => view.draggable && startResourceDrag(event, ref, view.label, slug)}
	data-resource={view.key}
	data-resource-item={view.draggable ? JSON.stringify(resourceItem(ref, view.label, slug)) : undefined}
	data-resource-kind={ref.kind}
>
	{#if canToggle}
		<button type="button" aria-label="{expanded ? 'Fold' : 'Unfold'} {view.label}" aria-expanded={expanded} draggable="false" class="inline-grid h-6 w-6 flex-none cursor-pointer place-items-center rounded-control hover:bg-surface-active" onclick={() => ontoggle?.(ref)}>
			<Icon name={expanded ? "chevron-down" : "chevron-right"} size={14} />
		</button>
	{:else}
		<span class="h-6 w-1 flex-none"></span>
	{/if}
	<svelte:element
		this={canOpen && href ? "a" : "span"}
		href={canOpen ? href : undefined}
		role={canOpen && !href ? "button" : undefined}
		tabindex={canOpen && !href ? 0 : undefined}
		aria-current={current ? "page" : undefined}
		class={cx("flex min-w-0 flex-1 items-center gap-2 rounded-control no-underline", canOpen && "cursor-pointer")}
		onclick={canOpen && !href ? () => onopen?.(ref) : undefined}
		onkeydown={canOpen && !href ? (event: KeyboardEvent) => activateOnKey(event, () => onopen?.(ref)) : undefined}
	>
		<DragIcon icon={view.icon} size={16} draggable={view.draggable}>
			{#if status}<Status label={status.label} tone={status.tone} variant="icon" class={current ? "text-accent-contrast!" : ""} />{:else}<Icon name={view.icon} size={16} />{/if}
		</DragIcon>
		<span class="flex min-w-0 flex-1 flex-col">
			<span class={cx("truncate", view.mono ? "font-mono" : "font-medium")}>{view.label}</span>
			{#if meta}<span class={cx("truncate font-normal", current ? "text-accent-contrast" : "text-fg-muted")}>{meta}</span>{/if}
		</span>
	</svelte:element>
	{#if trailing}<span class="flex flex-none items-center gap-1 text-fg-muted">{@render trailing()}</span>{/if}
</div>
