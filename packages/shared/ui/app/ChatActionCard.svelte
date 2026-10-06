<script lang="ts" module>
	/** One button of a chat action card. */
	export interface ChatActionButton {
		id: string;
		label: string;
		/** The card's main button. At most one. */
		primary?: boolean;
		disabled?: boolean;
		/** Opens a menu: a `▾` follows the label and `onaction` gets the button to hang it from. */
		menu?: boolean;
		/** Tooltip. */
		title?: string;
	}

	/** Something the card names, as a small label under its text: a block a spec card would link. */
	export interface ChatActionItem {
		id: string;
		label: string;
		/** It is not there any more: shown struck through, and not pressable. */
		missing?: boolean;
	}

	/**
	 * `offer`: a sentence and buttons (connect something, or suggest it). `form`: the "suggest this" form, title and
	 * details editable. `sent`: the suggestion went out. `connected`: what the card offered to connect is there.
	 * `created`: what the card offered was made (a project from a spec card); its buttons stay, to open it or make another.
	 */
	export type ChatActionState = "offer" | "form" | "sent" | "connected" | "created";
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Spinner from "../Spinner.svelte";
	import TextArea from "../TextArea.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		state: ChatActionState;
		/** Caps line above the title: `SUGGEST TO THE YARD TEAM`, `CONNECT`, `NOT AVAILABLE YET`. */
		eyebrow: string;
		title: string;
		/** A sentence under the title. Line breaks are kept. */
		text?: string;
		/** Labels under the text: what the card names. */
		items?: ChatActionItem[];
		/** A label was pressed (missing ones cannot be). Without it the labels are plain text. */
		onitem?: (id: string) => void;
		actions?: ChatActionButton[];
		/** The id of the action in flight: its button spins and the others wait. */
		busy?: string | null;
		onaction?: (id: string, anchor: HTMLElement) => void;
		/** Form state: the suggestion's title and details, as the person has edited them. */
		formTitle?: string;
		formBody?: string;
		/** Form state: the suggestion is on its way. */
		sending?: boolean;
		/** Why it did not work: the suggestion was not sent (form state), or an action failed (offer and connected states). */
		error?: string | null;
		onformtitle?: (value: string) => void;
		onformbody?: (value: string) => void;
		onsend?: () => void;
		/** Form state: shows "Back" (the form was opened from an offer). */
		oncancel?: () => void;
		/** Sent state: what is said. */
		sentText?: string;
		/** Connected state: what is said. */
		connectedText?: string;
		/** Created state: what is said, e.g. `Project "Fix chat cards" created`. */
		createdText?: string;
	}

	let {
		state,
		eyebrow,
		title,
		text,
		items = [],
		onitem,
		actions = [],
		busy = null,
		onaction,
		formTitle = "",
		formBody = "",
		sending = false,
		error = null,
		onformtitle,
		onformbody,
		onsend,
		oncancel,
		sentText = "Sent — thank you",
		connectedText = "Connected ✓",
		createdText = "Created",
	}: Props = $props();

	const done = $derived(state === "sent" || state === "connected" || state === "created");
	const dot = $derived(done ? "bg-green" : state === "form" ? "bg-accent" : "bg-amber");
	const canSend = $derived(formTitle.trim().length > 0 && !sending);
</script>

<div
	class={cx("flex flex-col gap-[10px] rounded-[12px] border bg-surface-3 p-[12px]", done ? "border-line" : "border-accent/35")}
	data-chat-action-state={state}
>
	<div class="flex flex-col gap-[3px]">
		<span class="flex items-center gap-[7px] font-mono text-[10px] font-medium tracking-[.06em] text-fg-4">
			<span class={cx("h-[6px] w-[6px] flex-none rounded-full", dot)} aria-hidden="true"></span>{eyebrow}
		</span>
		<span class="break-words text-[12.5px] font-semibold leading-[1.45] text-fg">{title}</span>
		{#if text && state !== "sent"}<span class="whitespace-pre-line break-words text-[12px] leading-[1.5] text-fg-3">{text}</span>{/if}
		{#if items.length > 0 && state !== "sent"}
			<div class="mt-[4px] flex flex-wrap gap-[5px]" data-chat-action-items>
				{#each items as item (item.id)}
					{#if onitem && !item.missing}
						<button
							type="button"
							class="max-w-[200px] truncate rounded-[5px] border-none bg-hover px-[7px] py-[3px] font-mono text-[10.5px] text-fg-3 hover:bg-hover-3 hover:text-fg"
							title={`Show "${item.label}" on the canvas`}
							data-chat-action-item={item.id}
							onclick={() => onitem(item.id)}>{item.label}</button
						>
					{:else}
						<span
							class={cx("max-w-[200px] truncate rounded-[5px] bg-hover px-[7px] py-[3px] font-mono text-[10.5px]", item.missing ? "text-fg-4 line-through" : "text-fg-3")}
							title={item.missing ? "Not on the workspace canvas any more" : undefined}
							data-chat-action-item={item.id}
							data-missing={item.missing ? "" : undefined}>{item.label}</span
						>
					{/if}
				{/each}
			</div>
		{/if}
	</div>

	{#if state === "form"}
		<div class="flex flex-col gap-[8px]">
			<TextField size="sm" inset label="What it should do" value={formTitle} disabled={sending} oninput={(value) => onformtitle?.(value)} onenter={() => canSend && onsend?.()} />
			<TextArea label="Details" rows={3} value={formBody} disabled={sending} placeholder="Anything that helps: what you were trying to do, and why." class="!p-[9px] !text-[12.5px]" oninput={(value) => onformbody?.(value)} />
			{#if error}<span class="text-[11.5px] leading-[1.45] text-red-text" role="alert">{error}</span>{/if}
		</div>
		<div class="flex flex-wrap items-center justify-end gap-[8px]">
			{#if oncancel}<Button variant="ghost" size="xs" disabled={sending} onclick={() => oncancel()}>Back</Button>{/if}
			<Button size="xs" class="!px-[12px]" loading={sending} disabled={!canSend} onclick={() => onsend?.()}>Send</Button>
		</div>
	{:else if state === "sent"}
		<span class="flex items-center gap-[7px] text-[12px] text-fg-2" role="status"><span class="text-green" aria-hidden="true">✓</span>{sentText}</span>
	{:else}
		{#if state === "connected"}
			<span class="flex items-center gap-[7px] text-[12px] font-medium text-green" role="status">{connectedText}</span>
		{:else if state === "created"}
			<span class="flex items-start gap-[7px] break-words text-[12px] leading-[1.45] text-fg-2" role="status" data-chat-action-created><span class="text-green" aria-hidden="true">✓</span><span class="min-w-0">{createdText}</span></span>
		{/if}
		{#if error}<span class="text-[11.5px] leading-[1.45] text-red-text" role="alert" data-chat-action-error>{error}</span>{/if}
		{#if actions.length > 0}
			<div class="flex flex-wrap items-center justify-end gap-[8px]">
				{#each actions as action (action.id)}
					<button
						type="button"
						title={action.title}
						disabled={action.disabled || (busy !== null && busy !== action.id)}
						aria-haspopup={action.menu ? "menu" : undefined}
						data-chat-action={action.id}
						class={cx(
							"inline-flex items-center gap-[6px] whitespace-nowrap rounded-[7px] px-[11px] py-[6px] text-[12px] transition-[filter,background-color] duration-100 disabled:opacity-55",
							action.primary ? "border-none bg-accent font-semibold text-white hover:brightness-110" : "border border-line-3 bg-transparent text-fg hover:bg-hover-3",
							action.menu && "after:text-[9px] after:text-fg-4 after:content-['▾']",
						)}
						onclick={(event) => onaction?.(action.id, event.currentTarget)}
					>
						{#if busy === action.id}<Spinner size={9} />{/if}{action.label}
					</button>
				{/each}
			</div>
		{/if}
	{/if}
</div>
