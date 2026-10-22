<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One thing the selection can do: a button of the bar. */
	export interface SelectionAction {
		id: string;
		label: string;
		/** How many of the selection it acts on, when not all of them. */
		count?: number;
		/** Spans the bar's width (`stack`): the main action. */
		wide?: boolean;
		/** Destructive (close, delete): in the danger colour. */
		danger?: boolean;
		/** `secondary` (bordered, the default) or `ghost` (a quieter button beside them). */
		tone?: "secondary" | "ghost";
		/** Buttons with the same group sit together (`row`): "make", "mark". */
		group?: string;
		icon?: IconName;
		disabled?: boolean;
		/** It opens a menu (a caret after its label); `onaction` gets the button to hang it from. */
		menu?: boolean;
		/** Its menu is open. */
		expanded?: boolean;
		title?: string;
		/** Set on its button, for tests and callers that look it up. */
		data?: Record<string, string>;
	}
</script>

<script lang="ts">
	/*
	 * What is selected and what can be done to it at once, wherever several things are selected: sidebar rows, the
	 * feedback inbox, Uploads, blocks on a board. "N selected", the actions, and Clear.
	 *
	 * - `stack`: a card under a list (the sidebar): the count and Clear, then the actions two to a row.
	 * - `row`: a card that wraps on one line (the feedback inbox): the count, then each group of actions.
	 * - `strip`: no card, one line in a toolbar or along the bottom of a board: the count and the actions.
	 * - `float`: pills over a board, each with the overlay shadow.
	 */
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		count: number;
		/** What the count says; "N selected" by default. */
		text?: string;
		/** The actions that apply to at least one selected thing; none for a viewer. */
		actions: SelectionAction[];
		/** The action going through the selection now: every button waits. */
		running?: string | null;
		/** Names the bar for a screen reader: "Selected projects". */
		label?: string;
		variant?: "stack" | "row" | "strip" | "float";
		/** Taller targets (a phone). */
		large?: boolean;
		class?: string;
		/** Set on the bar: `{ "data-feedback-selection-bar": "2" }`. */
		data?: Record<string, string>;
		/** Set on the count. */
		countData?: Record<string, string>;
		onaction: (id: string, anchor: HTMLElement) => void;
		/** "Clear": left out, there is none. */
		onclear?: () => void;
	}

	let { count, text, actions, running = null, label = "Selected", variant = "stack", large = false, class: klass = "", data = {}, countData = {}, onaction, onclear }: Props = $props();

	const said = $derived(text ?? `${count} selected`);
	const groups = $derived([...new Set(actions.map((a) => a.group ?? ""))].map((group) => ({ group, items: actions.filter((a) => (a.group ?? "") === group) })));
	const height = $derived(large ? "h-11" : variant === "strip" ? "h-9" : "h-8");

	function buttonClass(action: SelectionAction): string {
		const ghost = action.tone === "ghost";
		return cx(
			"inline-flex min-w-0 items-center justify-center gap-1.5 rounded-control px-2.5 text-small font-medium transition-colors duration-150 disabled:opacity-60",
			height,
			ghost ? "border-none bg-transparent hover:bg-surface-hover" : "border border-line-strong bg-surface hover:bg-surface-hover",
			variant === "float" && !ghost && "border-line shadow-overlay",
			action.danger ? "text-danger-text" : "text-fg",
			variant === "stack" && cx("truncate", action.wide && "col-span-2"),
		);
	}
</script>

{#snippet button(action: SelectionAction)}
	<button
		type="button"
		class={buttonClass(action)}
		disabled={running !== null || action.disabled}
		aria-busy={running === action.id || undefined}
		aria-haspopup={action.menu ? "menu" : undefined}
		aria-expanded={action.menu ? !!action.expanded : undefined}
		title={action.title ?? (variant === "stack" ? action.label : undefined)}
		data-bulk-action={action.id}
		{...action.data ?? {}}
		onclick={(event) => onaction(action.id, event.currentTarget)}
	>
		{#if action.icon}<Icon name={action.icon} size={14} class="flex-none" />{/if}
		<span class="min-w-0 truncate">{running === action.id ? "Working…" : action.label}</span>
		{#if action.menu}<Icon name="chevron-down" size={16} class="flex-none" />{/if}
	</button>
{/snippet}

{#snippet clear()}
	{#if onclear}<button type="button" class={cx("rounded-control border-none bg-transparent px-2 text-small text-fg hover:bg-surface-hover", large ? "min-h-11" : "min-h-8 max-sm:min-h-11")} data-selection-clear onclick={onclear}>Clear</button>{/if}
{/snippet}

{#if variant === "stack"}
	<div class={cx("sticky bottom-2 z-10 flex flex-none flex-col gap-2 rounded-panel border border-line-strong bg-surface px-3 py-2 shadow-overlay", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<div class="flex items-center gap-2">
			<span class="min-w-0 flex-1 truncate text-small text-fg" aria-live="polite" data-selection-count {...countData}>{said}</span>
			{@render clear()}
		</div>
		{#if actions.length}
			<div class="grid grid-cols-2 gap-1.5" data-selection-actions>
				{#each actions as action (action.id)}{@render button(action)}{/each}
			</div>
		{/if}
	</div>
{:else if variant === "row"}
	<div class={cx("sticky bottom-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-panel border border-line-strong bg-surface px-3 py-2 shadow-overlay", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<span class="min-w-0 flex-1 basis-[160px] text-small text-fg" aria-live="polite" data-selection-count {...countData}>{said}</span>
		{#each groups as { group, items } (group)}
			<div class="flex flex-wrap items-center gap-[6px]" data-selection-group={group || undefined}>
				{#each items as action (action.id)}{@render button(action)}{/each}
				{#if onclear && group === groups.at(-1)?.group}{@render clear()}{/if}
			</div>
		{/each}
		{#if onclear && !groups.length}{@render clear()}{/if}
	</div>
{:else if variant === "strip"}
	<div class={cx("flex min-w-0 items-center gap-2", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<span class={cx("min-w-0 truncate text-small", large ? "flex-1 text-fg-muted" : "font-medium text-accent-text")} aria-live="polite" data-selection-count {...countData}>{said}</span>
		{#each actions as action (action.id)}{@render button(action)}{/each}
		{@render clear()}
	</div>
{:else}
	<div class={cx("flex items-center justify-end gap-2", klass)} role="group" aria-label={label} data-selection-bar={count} {...data}>
		<span class="rounded-control bg-surface px-2 py-1 text-small text-fg-muted shadow-overlay" aria-live="polite" data-selection-count {...countData}>{said}</span>
		{#each actions as action (action.id)}{@render button(action)}{/each}
	</div>
{/if}
