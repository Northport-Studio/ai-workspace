<script lang="ts" module>
	/** One button of a chat action card. */
	export interface ChatActionButton {
		id: string;
		label: string;
		/** The card's main button. At most one. */
		primary?: boolean;
		disabled?: boolean;
		/** Opens a menu: a chevron follows the label and `onaction` gets the button to hang it from. */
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
	import Icon from "../Icon.svelte";
	import Spinner from "../Spinner.svelte";
	import TextArea from "../TextArea.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		state: ChatActionState;
		/** A short sentence-case line above the title: `Suggest to the Yard team`, `Connect`, `Not available yet`. */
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
		sentText = "Sent. Thank you.",
		connectedText = "Connected",
		createdText = "Created",
	}: Props = $props();

	const done = $derived(state === "sent" || state === "connected" || state === "created");
	const canSend = $derived(formTitle.trim().length > 0 && !sending);
</script>

<div
	class={cx("flex flex-col gap-2.5 rounded-panel border bg-surface p-3", done ? "border-line" : "border-line-strong")}
	data-chat-action-state={state}
>
	<div class="flex flex-col gap-[3px]">
		<span class="text-small font-medium text-fg-muted">{eyebrow}</span>
		<span class="break-words text-body font-semibold text-fg">{title}</span>
		{#if text && state !== "sent"}<span class="whitespace-pre-line break-words text-body text-fg-muted">{text}</span>{/if}
		{#if items.length > 0 && state !== "sent"}
			<div class="mt-1 flex flex-wrap gap-1.5" data-chat-action-items>
				{#each items as item (item.id)}
					{#if onitem && !item.missing}
						<button
							type="button"
							class="h-6 max-w-[200px] truncate rounded-control border border-line bg-surface px-2 text-small text-fg hover:bg-surface-hover"
							title={`Show "${item.label}" on the canvas`}
							data-chat-action-item={item.id}
							onclick={() => onitem(item.id)}>{item.label}</button
						>
					{:else}
						<span
							class={cx("inline-flex h-6 max-w-[200px] items-center truncate rounded-control border border-line bg-surface px-2 text-small text-fg-muted", item.missing && "line-through")}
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
		<div class="flex flex-col gap-2">
			<TextField size="sm" inset label="What it should do" value={formTitle} disabled={sending} oninput={(value) => onformtitle?.(value)} onenter={() => canSend && onsend?.()} />
			<TextArea label="Details" rows={3} value={formBody} disabled={sending} placeholder="Anything that helps: what you were trying to do, and why." oninput={(value) => onformbody?.(value)} />
			{#if error}<span class="text-small text-danger-text" role="alert">{error}</span>{/if}
		</div>
		<div class="flex flex-wrap items-center justify-end gap-2">
			{#if oncancel}<Button variant="ghost" size="md" disabled={sending} onclick={() => oncancel()}>Back</Button>{/if}
			<Button variant="secondary" size="lg" loading={sending} disabled={!canSend} onclick={() => onsend?.()}>Send</Button>
		</div>
	{:else if state === "sent"}
		<span class="flex items-center gap-2 text-body text-fg" role="status"><Icon name="check-circle" size={16} class="flex-none text-ok-text" />{sentText}</span>
	{:else}
		{#if state === "connected"}
			<span class="flex items-center gap-2 text-body font-medium text-ok-text" role="status"><Icon name="check-circle" size={16} class="flex-none" />{connectedText}</span>
		{:else if state === "created"}
			<span class="flex items-start gap-2 break-words text-body text-fg" role="status" data-chat-action-created><Icon name="check-circle" size={16} class="mt-1 flex-none text-ok-text" /><span class="min-w-0">{createdText}</span></span>
		{/if}
		{#if error}<span class="text-small text-danger-text" role="alert" data-chat-action-error>{error}</span>{/if}
		{#if actions.length > 0}
			<div class="flex flex-wrap items-center justify-end gap-2">
				{#each actions as action (action.id)}
					<button
						type="button"
						title={action.title}
						disabled={action.disabled || (busy !== null && busy !== action.id)}
						aria-haspopup={action.menu ? "menu" : undefined}
						data-chat-action={action.id}
						class={cx(
							"inline-flex items-center gap-1.5 whitespace-nowrap rounded-control border px-4 text-body font-medium transition-colors duration-150 disabled:opacity-60",
							// The chat floats over every page, which has its own one lichen button: a card's main action is 44px and
							// bordered, never accent-filled; the others 36px.
							action.primary ? "h-11 border-fg bg-surface text-fg hover:bg-surface-hover" : "h-9 border-line-strong bg-surface text-fg hover:bg-surface-hover",
						)}
						onclick={(event) => onaction?.(action.id, event.currentTarget)}
					>
						{#if busy === action.id}<Spinner size={14} tone="current" />{/if}{action.label}{#if action.menu}<Icon name="chevron-down" size={16} class="flex-none" />{/if}
					</button>
				{/each}
			</div>
		{/if}
	{/if}
</div>
