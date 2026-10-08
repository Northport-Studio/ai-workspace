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
	const dot = $derived(done ? "bg-ok" : state === "form" ? "bg-accent" : "bg-warn");
	const canSend = $derived(formTitle.trim().length > 0 && !sending);
</script>

<div
	class={cx("flex flex-col gap-[10px] rounded-panel border bg-surface p-[12px]", done ? "border-line" : "border-accent")}
	data-chat-action-state={state}
>
	<div class="flex flex-col gap-[3px]">
		<span class="flex items-center gap-[7px] font-mono text-small font-medium text-fg-muted">
			<span class={cx("h-[6px] w-[6px] flex-none rounded-full", dot)} aria-hidden="true"></span>{eyebrow}
		</span>
		<span class="break-words text-small font-semibold text-fg">{title}</span>
		{#if text && state !== "sent"}<span class="whitespace-pre-line break-words text-small text-fg-muted">{text}</span>{/if}
		{#if items.length > 0 && state !== "sent"}
			<div class="mt-[4px] flex flex-wrap gap-[5px]" data-chat-action-items>
				{#each items as item (item.id)}
					{#if onitem && !item.missing}
						<button
							type="button"
							class="max-w-[200px] truncate rounded-control border-none bg-surface-hover px-[7px] py-[3px] font-mono text-small text-fg-muted hover:bg-surface-active hover:text-fg"
							title={`Show "${item.label}" on the canvas`}
							data-chat-action-item={item.id}
							onclick={() => onitem(item.id)}>{item.label}</button
						>
					{:else}
						<span
							class={cx("max-w-[200px] truncate rounded-control bg-surface-hover px-[7px] py-[3px] font-mono text-small", item.missing ? "text-fg-muted line-through" : "text-fg-muted")}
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
			<TextArea label="Details" rows={3} value={formBody} disabled={sending} placeholder="Anything that helps: what you were trying to do, and why." class="!p-[9px] !text-small" oninput={(value) => onformbody?.(value)} />
			{#if error}<span class="text-small text-danger-text" role="alert">{error}</span>{/if}
		</div>
		<div class="flex flex-wrap items-center justify-end gap-[8px]">
			{#if oncancel}<Button variant="ghost" size="sm" disabled={sending} onclick={() => oncancel()}>Back</Button>{/if}
			<Button variant="primary" size="sm" class="!px-[12px]" loading={sending} disabled={!canSend} onclick={() => onsend?.()}>Send</Button>
		</div>
	{:else if state === "sent"}
		<span class="flex items-center gap-[7px] text-small text-fg" role="status"><span class="text-ok-text" aria-hidden="true">✓</span>{sentText}</span>
	{:else}
		{#if state === "connected"}
			<span class="flex items-center gap-[7px] text-small font-medium text-ok-text" role="status">{connectedText}</span>
		{:else if state === "created"}
			<span class="flex items-start gap-[7px] break-words text-small text-fg" role="status" data-chat-action-created><span class="text-ok-text" aria-hidden="true">✓</span><span class="min-w-0">{createdText}</span></span>
		{/if}
		{#if error}<span class="text-small text-danger-text" role="alert" data-chat-action-error>{error}</span>{/if}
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
							"inline-flex items-center gap-[6px] whitespace-nowrap rounded-control px-[11px] py-[6px] text-small transition-[filter,background-color] duration-100 disabled:opacity-55",
							action.primary ? "border-none bg-accent font-semibold text-accent-contrast hover:brightness-110" : "border border-line-strong bg-transparent text-fg hover:bg-surface-active",
							action.menu && "after:text-small after:text-fg-muted after:content-['▾']",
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
