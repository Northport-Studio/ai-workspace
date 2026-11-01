<script lang="ts" module>
	import type { EntityRef } from "../../src/entity/index.ts";
	import type { IconName } from "../icons.ts";

	export interface TabsItem {
		value: string;
		/** Else the ref's label. */
		label?: string;
		/** Else the ref kind's icon. */
		icon?: IconName;
		/** What the tab shows: it then drags as that thing, and is named and marked by its kind. */
		ref?: EntityRef;
		/** A count after the label. */
		count?: number;
		/** Shows a close button; `onclose` is what it calls. */
		closable?: boolean;
		/** Makes the tab a link (a page's own tabs). */
		href?: string;
		disabled?: boolean;
	}
	/** `strip` the open tabs above the work, `pill` a page's views, `underline` a dialog's or panel's sections, `rail` a vertical list of them. */
	export type TabsVariant = "strip" | "pill" | "underline" | "rail";
</script>

<script lang="ts">
	import { rovingIndex, focusTab } from "../controls/roving.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import DragIcon from "./DragIcon.svelte";
	import { activateOnKey, resourceView, startResourceDrag, resourceItem } from "./view.ts";

	interface Props {
		items: TabsItem[];
		value: string;
		variant?: TabsVariant;
		/** The list's name. */
		label?: string;
		onchange?: (value: string) => void;
		onclose?: (value: string) => void;
		/** Shows a + after the tabs (`strip`). */
		onadd?: () => void;
		/** Dragging one tab onto another (`strip`) puts it there. */
		onmove?: (from: string, to: string) => void;
		class?: string;
	}

	let { items, value, variant = "pill", label, onchange, onclose, onadd, onmove, class: klass = "" }: Props = $props();

	/** The tab being dragged within the strip; another drag (a row, a file) leaves the order alone. */
	let moving = $state<string | null>(null);

	const shown = $derived(
		items.map((item) => {
			const view = item.ref ? resourceView(item.ref, item.label) : null;
			return { ...item, view, label: view?.label ?? item.label ?? item.value, icon: item.icon ?? view?.icon, draggable: view?.draggable ?? false };
		}),
	);

	let list = $state<HTMLElement>();
	// The open tabs can be more than fit: the one on screen is scrolled into view.
	$effect(() => {
		void value;
		void shown.length;
		if (variant !== "strip") return;
		// On the next frame: a tab just opened has its place then.
		const frame = requestAnimationFrame(() => list?.querySelector<HTMLElement>("[data-tab-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
		return () => cancelAnimationFrame(frame);
	});

	function pick(item: TabsItem) {
		if (!item.disabled && item.value !== value) onchange?.(item.value);
	}

	function keydown(event: KeyboardEvent, index: number) {
		const next = rovingIndex(event, index, items.length);
		if (next >= 0) {
			event.preventDefault();
			focusTab(event.currentTarget as HTMLElement, next);
			pick(items[next]!);
			return;
		}
		activateOnKey(event, () => pick(items[index]!));
	}

	const LIST: Record<TabsVariant, string> = {
		strip: "h-10 items-stretch overflow-x-auto border-b border-line bg-bg-subtle pl-1 max-sm:h-11",
		pill: "flex-wrap items-center gap-1",
		underline: "items-stretch gap-4 overflow-x-auto border-b border-line",
		rail: "flex-col gap-0.5",
	};
	const TAB: Record<TabsVariant, string> = {
		strip: "border-r border-line pl-2.5 pr-2.5",
		pill: "h-8 rounded-control px-2.5",
		underline: "-mb-px h-9 border-b-2",
		rail: "h-8 w-full rounded-control px-2.5",
	};
	const ON: Record<TabsVariant, string> = {
		strip: "bg-bg font-semibold text-fg",
		pill: "bg-surface-active text-fg",
		underline: "border-accent-text text-fg",
		rail: "bg-surface-active text-fg",
	};
</script>

<div bind:this={list} role="tablist" aria-label={label} aria-orientation={variant === "rail" ? "vertical" : "horizontal"} class={cx("flex min-w-0", LIST[variant], klass)} data-tabs={variant}>
	{#each shown as item, i (item.value)}
		{@const on = item.value === value}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class={cx(
				"group flex min-w-0 flex-none items-center gap-1 whitespace-nowrap text-small font-medium transition-colors duration-150",
				TAB[variant],
				on ? ON[variant] : "text-fg-muted hover:text-fg",
				!on && variant === "underline" && "border-transparent",
				!on && variant !== "underline" && "hover:bg-surface-hover",
				item.disabled && "opacity-50",
				item.draggable && "cursor-grab active:cursor-grabbing",
			)}
			draggable={item.draggable || (!!onmove && !!item.closable)}
			ondragstart={(event) => {
				moving = onmove && item.closable ? item.value : null;
				if (item.ref && item.draggable) startResourceDrag(event, item.ref, item.label);
				else if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
			}}
			ondragend={() => (moving = null)}
			ondragover={(event) => {
				if (moving && moving !== item.value && item.closable) event.preventDefault();
			}}
			ondrop={(event) => {
				if (!moving || moving === item.value || !item.closable) return;
				event.preventDefault();
				onmove?.(moving, item.value);
				moving = null;
			}}
			onauxclick={(event) => {
				if (event.button === 1 && item.closable) {
					event.preventDefault();
					onclose?.(item.value);
				}
			}}
			data-tab={item.value}
			data-tab-active={on ? "" : undefined}
			data-resource={item.view?.key}
			data-resource-item={item.ref && item.draggable ? JSON.stringify(resourceItem(item.ref, item.label)) : undefined}
			data-tab-kind={item.ref?.kind}
			data-tab-target={item.ref?.id}
		>
			<svelte:element
				this={item.href ? "a" : "span"}
				href={item.href}
				role="tab"
				aria-selected={on}
				aria-disabled={item.disabled || undefined}
				tabindex={on ? 0 : -1}
				class={cx("flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-control text-inherit no-underline", item.view?.mono && "font-mono font-normal")}
				onclick={() => pick(item)}
				onkeydown={(event: KeyboardEvent) => keydown(event, i)}
			>
				{#if item.icon}<DragIcon icon={item.icon} draggable={item.draggable} />{/if}
				<span class="min-w-0 truncate">{item.label}</span>
				{#if item.count !== undefined}<span class="flex-none font-normal text-fg-muted">{item.count}</span>{/if}
			</svelte:element>
			{#if item.closable}
				<button type="button" aria-label="Close {item.label}" data-tip="Close" draggable="false" class={cx("inline-grid h-6 w-6 flex-none cursor-pointer place-items-center rounded-control text-fg-muted transition-opacity duration-150 hover:bg-surface-active hover:text-fg", !on && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")} onclick={(event) => (event.preventDefault(), onclose?.(item.value))}>
					<Icon name="close" size={14} />
				</button>
			{/if}
		</div>
	{/each}
	{#if onadd}
		<span class="flex flex-none items-center px-1"><IconButton label="New tab" size={32} onclick={onadd}><Icon name="plus" size={16} /></IconButton></span>
	{/if}
</div>
