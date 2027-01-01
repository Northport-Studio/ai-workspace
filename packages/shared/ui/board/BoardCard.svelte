<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface BoardCardAction {
		id: string;
		label: string;
		/** Said in words, without a border: the way out ("Not now", "Talk it through"). */
		quiet?: boolean;
	}

	export interface BoardCardItem {
		id: string;
		/** What kind of card it is, in a word: "Decision", "New project", "Ready to merge". */
		label: string;
		icon: IconName;
		title: string;
		/** A line under the title. */
		body?: string;
		/** `code` in a mono face: "Into goal/big-assets". */
		mono?: string;
		/** A list under a rule, with its heading when it has one: the plan already written. */
		list?: { heading?: string; lines: string[] };
		/** The agent at work on it (`claude`): its logo before the line. */
		agent?: string;
		/** The latest screenshot. */
		picture?: string;
		/** It has a report.md to open. */
		report?: boolean;
		/** It opens beside the board. */
		openable?: boolean;
		/** It can be moved between columns. */
		movable?: boolean;
		/** `urgent`: the card that unblocks the board (a stalled goal's decision), filled to stand out. */
		tone?: "default" | "warn" | "danger" | "urgent";
		actions: BoardCardAction[];
	}
</script>

<script lang="ts">
	/*
	 * A card on a board: its kind, its title, a line, the latest screenshot, its report and what can be done to it. Stateless:
	 * the column says what a drag means, and what happens goes out by `onaction` and `onopen`.
	 */
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import AgentLogo from "../resource/AgentLogo.svelte";
	import ResourceChip from "../resource/ResourceChip.svelte";
	import { BOARD_CARD_TYPE } from "./board-card-type.ts";

	interface Props {
		card: BoardCardItem;
		/** The panel beside the board shows this card. */
		selected?: boolean;
		/** The action on its way. */
		busy?: string | null;
		/** Who may only read sees no buttons, and cannot drag. */
		readOnly?: boolean;
		onaction?: (action: string) => void;
		onopen?: () => void;
	}

	let { card, selected = false, busy = null, readOnly = false, onaction, onopen }: Props = $props();
	const movable = $derived(!!card.movable && !readOnly);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<article
	class={cx(
		"p-kcard group min-w-0 flex-none flex-col gap-2 p-3 text-(length:--text-sm)/(--lh) text-fg",
		card.tone === "urgent" && "bg-warn-bg",
		selected ? "is-selected" : card.tone === "danger" ? "border border-danger" : card.tone === "warn" || card.tone === "urgent" ? "border border-warn" : "",
		movable && "cursor-grab active:cursor-grabbing",
	)}
	draggable={movable}
	aria-label={card.title}
	data-board-card={card.id}
	data-board-card-kind={card.label}
	ondragstart={(event) => {
		if (!movable || !event.dataTransfer) return;
		event.dataTransfer.effectAllowed = "move";
		event.dataTransfer.setData(BOARD_CARD_TYPE, card.id);
	}}
>
	<div class="flex min-w-0 items-center gap-2 text-(--text-2)">
		<Icon name={card.icon} size={16} class="flex-none" />
		<span class="min-w-0 flex-1 truncate">{card.label}</span>
		{#if movable}<Icon name="grip-vertical" size={14} class="flex-none" />{/if}
	</div>
	{#if card.openable && onopen}
		<button type="button" class="m-0 min-w-0 cursor-pointer border-none bg-transparent p-0 text-left text-(length:--text-md)/(--lh) font-bold text-fg [overflow-wrap:anywhere] hover:underline max-sm:min-h-11" data-board-card-open onclick={onopen}>{card.title}</button>
	{:else}
		<span class="min-w-0 text-(length:--text-md)/(--lh) font-bold [overflow-wrap:anywhere]">{card.title}</span>
	{/if}
	{#if card.body}
		<p class="m-0 flex min-w-0 items-center gap-1.5 text-(--text-2) [overflow-wrap:anywhere]">
			{#if card.agent}<AgentLogo provider={card.agent} size={16} class="flex-none" />{/if}<span class="min-w-0">{card.body}</span>
		</p>
	{/if}
	{#if card.mono}<p class="m-0 min-w-0 truncate font-mono text-(--text-2)">{card.mono}</p>{/if}
	{#if card.list}
		<div class={cx("flex min-w-0 flex-col gap-1", card.list.heading && "border-t border-line pt-2")}>
			{#if card.list.heading}<span class="font-medium">{card.list.heading}</span>{/if}
			{#each card.list.lines as line (line)}<span class="min-w-0 text-(--text-2) [overflow-wrap:anywhere]">{line}</span>{/each}
		</div>
	{/if}
	{#if card.picture}
		<img src={card.picture} alt="Latest screenshot of {card.title}" loading="lazy" class="aspect-[16/8] w-full rounded-(--r-2) border border-line bg-bg-subtle object-cover object-top" data-board-card-picture />
	{/if}
	{#if card.report}
		<ResourceChip class="self-start" ref={{ kind: "file", id: "report.md", label: "report.md" }} onopen={onopen ? () => onopen() : undefined} />
	{/if}
	{#if card.actions.length && !readOnly}
		<div class="flex min-w-0 flex-wrap items-center gap-2">
			{#each card.actions as action (action.id)}
				<span data-board-action={action.id}>
					<Button variant={action.quiet ? "ghost" : "secondary"} size="sm" loading={busy === action.id} disabled={!!busy} onclick={() => onaction?.(action.id)}>{action.label}</Button>
				</span>
			{/each}
		</div>
	{/if}
</article>
