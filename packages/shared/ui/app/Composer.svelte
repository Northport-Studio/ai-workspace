<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface ComposerAttachment {
		id: string;
		name: string;
		/** Upload progress 0–1; omit once the file is uploaded. */
		progress?: number;
	}

	export interface QueuedMessage {
		id: string;
		text: string;
		/** Whether this person may take it back. Defaults to true. */
		removable?: boolean;
		/** Whether it can be pushed into the running turn now (steered). Defaults to true when `onsteerqueued` is set. */
		steerable?: boolean;
		/** On its way into the running turn. */
		steering?: boolean;
		/** Whether this person may change its words. Defaults to `removable` when `oneditqueued` is set. */
		editable?: boolean;
		/** Its words are in the box being edited. */
		editing?: boolean;
	}

	/** One more place the paperclip attaches from, beside this device: a workspace file, a screenshot, a link. */
	export interface ComposerAttachSource {
		id: string;
		label: string;
		icon: IconName;
		run: () => void;
	}
</script>

<script lang="ts">
	import { tick } from "svelte";
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import Status from "../Status.svelte";
	import ComposerSuggest from "./ComposerSuggest.svelte";
	import DictationButton from "./DictationButton.svelte";
	import UsageMeter, { type UsageTotals, type UsageWindow } from "./UsageMeter.svelte";
	import { applySuggestion, suggestionsFor, type ComposerCommand, type ComposerSuggestion } from "./composer-assist.ts";

	interface Props {
		value: string;
		placeholder: string;
		/**
		 * The agent is running: Send becomes Stop, with Queue beside it while there is something to send. Queue and Enter
		 * call `onsend` (the parent queues it); Steer and ⌘/Ctrl+Enter call `onsteer`, when it is set.
		 */
		working: boolean;
		disabled?: boolean;
		/** Text of the model button, e.g. `Claude Opus, High`. Left out, there is no model button (the caller picks the agent elsewhere). */
		modelLabel?: string;
		attachments: ComposerAttachment[];
		/** Messages waiting for the agent to finish its current turn. */
		queued?: QueuedMessage[];
		oninput: (value: string) => void;
		onsend: () => void;
		onstop: () => void;
		onattach: (files: File[]) => void;
		/** Other places to attach from: the paperclip then opens a menu, with this device first. */
		attachFrom?: ComposerAttachSource[];
		onremoveattachment: (id: string) => void;
		/** Receives the pill element so the parent can anchor the model picker to it. */
		onpickmodel?: (anchor: HTMLElement) => void;
		onremovequeued?: (id: string) => void;
		/** Takes back every removable queued message; offered when there are two or more. */
		onclearqueued?: () => void;
		/** Pushes a queued message into the running turn: the agent reads it at its next step. */
		onsteerqueued?: (id: string) => void;
		/** "Edit" on a queued message: its words go into the box, and Send saves them in its place (`editing`). */
		oneditqueued?: (id: string) => void;
		/** A queued message is being edited in the box: Send saves it, and a line above the box offers Cancel. */
		editing?: boolean;
		oncanceledit?: () => void;
		/** Sends the draft straight into the running turn instead of queueing it. Left out, only Queue is offered. */
		onsteer?: () => void;
		/** Offered when the text starts with `/`. */
		commands?: ComposerCommand[];
		/** Paths offered after `@`. */
		files?: string[];
		/** An `@file` was picked from the list. */
		onmention?: (path: string) => void;
		/** The mic button; left out, there is none. */
		dictation?: { listening: boolean; supported: boolean; busy?: boolean; ontoggle: () => void };
		/** Said above the box while the agent's turn waits for the runner's load: `Runner busy`. */
		busy?: string | null;
		/** The sentence beside `busy`: why a message waits now. */
		busyText?: string;
		/** The tallest the text box grows (px) before it scrolls; ten lines when left out. The toolbar below it always shows. */
		maxHeight?: number;
		/** The word on the send button: `Send`, or what sending does elsewhere (`Create`). */
		sendLabel?: string;
		/** Rows the empty box starts with. */
		rows?: number;
		/** Focus the text box when it appears (the first field of a dialog). */
		autofocus?: boolean;
		/** What the conversation used and the plan limits, as a ring before the send buttons; left out, there is none. */
		usage?: { totals: UsageTotals | null; windows?: UsageWindow[]; observedAt?: string | null; now: number; open: boolean; ontoggle: (open: boolean) => void };
	}

	let {
		value,
		placeholder,
		working,
		disabled = false,
		modelLabel,
		attachments,
		queued = [],
		oninput,
		onsend,
		onstop,
		onattach,
		attachFrom = [],
		onremoveattachment,
		onpickmodel,
		onremovequeued,
		onclearqueued,
		onsteerqueued,
		oneditqueued,
		editing = false,
		oncanceledit,
		onsteer,
		commands = [],
		files = [],
		onmention,
		dictation,
		busy = null,
		busyText = "Your message waits until the runner's load comes down.",
		maxHeight,
		sendLabel = "Send",
		rows = 3,
		autofocus = false,
		usage,
	}: Props = $props();

	// 16px × 1.5 line height, plus 10px + 4px padding.
	const LINE = 24;
	const PAD = 14;
	const MAX_ROWS = 10;

	let field: HTMLTextAreaElement | undefined = $state();
	let picker: HTMLInputElement | undefined = $state();
	let dragDepth = $state(0);
	let attachMenu = $state<HTMLElement | null>(null);

	/** `@` names a file already in the workspace: offered in the attach menu when there are files to name. */
	const canMention = $derived(files.length > 0 && !!onmention);

	function attach(button: HTMLElement) {
		if (attachFrom.length === 0 && !canMention) picker?.click();
		else attachMenu = attachMenu ? null : button;
	}

	/** "A file in the workspace": an `@` at the end of the text opens the file list. */
	async function startMention() {
		const next = `${value}${value && !/\s$/.test(value) ? " " : ""}@`;
		oninput(next);
		dismissed = false;
		await tick();
		field?.focus();
		field?.setSelectionRange(next.length, next.length);
		caret = next.length;
	}

	const canSend = $derived(!disabled && (value.trim().length > 0 || attachments.length > 0));
	const removable = $derived(onremovequeued ? queued.filter((m) => m.removable !== false).length : 0);

	// Grow with the content from `rows` up to the cap (MAX_ROWS, or `maxHeight`), then scroll.
	const cap = $derived(Math.max(LINE + PAD, Math.round(maxHeight ?? MAX_ROWS * LINE + PAD)));
	$effect(() => {
		void value;
		const limit = cap;
		if (!field) return;
		field.style.height = "auto";
		field.style.height = `${Math.min(field.scrollHeight, limit)}px`;
	});

	// ── /commands and @files ────────────────────────────────────────────
	const uid = $props.id();
	const listId = `composer-suggest-${uid}`;
	let caret = $state(0);
	let active = $state(0);
	/** Escape closed the list; typing opens it again. */
	let dismissed = $state(false);
	const items = $derived(dismissed || disabled ? [] : suggestionsFor(value, caret, commands, files));
	$effect(() => {
		void items.length;
		active = 0;
	});

	function track(target: HTMLTextAreaElement) {
		caret = target.selectionStart;
	}

	async function pick(item: ComposerSuggestion) {
		const next = applySuggestion(value, caret, item);
		oninput(next.value);
		if (item.kind === "file") onmention?.(item.path);
		next.run?.();
		await tick();
		field?.focus();
		field?.setSelectionRange(next.caret, next.caret);
		caret = next.caret;
	}

	function keydown(event: KeyboardEvent) {
		if (items.length > 0 && !event.isComposing) {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				active = (active + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
				return;
			}
			if (event.key === "Enter" || event.key === "Tab") {
				event.preventDefault();
				void pick(items[active]!);
				return;
			}
			if (event.key === "Escape") {
				// Only the list closes, not a dialog around the composer.
				event.preventDefault();
				event.stopPropagation();
				dismissed = true;
				return;
			}
		}
		if (event.key === "Escape" && editing && oncanceledit) {
			event.preventDefault();
			event.stopPropagation();
			oncanceledit();
			return;
		}
		if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
		event.preventDefault();
		if (!canSend) return;
		if (working && onsteer && !editing && (event.metaKey || event.ctrlKey)) onsteer();
		else onsend();
	}

	function paste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (files.length === 0) return;
		event.preventDefault();
		onattach(files);
	}

	function hasFiles(event: DragEvent): boolean {
		return !disabled && [...(event.dataTransfer?.types ?? [])].includes("Files");
	}

	function dragenter(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		dragDepth += 1;
	}

	function dragover(event: DragEvent) {
		if (hasFiles(event)) event.preventDefault();
	}

	function dragleave(event: DragEvent) {
		if (hasFiles(event)) dragDepth = Math.max(0, dragDepth - 1);
	}

	function drop(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		dragDepth = 0;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length) onattach(files);
	}

	function picked(event: Event & { currentTarget: HTMLInputElement }) {
		const files = [...(event.currentTarget.files ?? [])];
		event.currentTarget.value = "";
		if (files.length) onattach(files);
	}
</script>

<div class="flex flex-col gap-1.5">
	{#if busy}
		<div class="flex items-center gap-1.5 text-small text-fg-muted" data-composer-busy>
			<Status tone="warn" label={busy} />
			<span class="min-w-0 truncate">{busyText}</span>
		</div>
	{/if}
	{#if queued.length > 0}
		<div class="flex max-h-32 flex-none flex-col gap-1 overflow-y-auto" aria-label="Queued messages">
			<div class="flex items-center justify-between gap-1.5">
				<span class="text-small font-medium text-fg-muted">{queued.length} queued</span>
				{#if onclearqueued && removable > 1}
					<button type="button" onclick={onclearqueued} class="min-h-6 flex-none rounded-control border-none bg-transparent px-1.5 text-small text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg">Clear all</button>
				{/if}
			</div>
			{#each queued as message (message.id)}
				<div class={cx("flex min-h-8 items-center gap-1.5 rounded-control py-0.5 pl-2 pr-1 text-small text-fg-muted", message.editing ? "bg-accent-subtle" : "bg-surface-hover")} data-queued-message data-queued-editing={message.editing ? "" : undefined}>
					<span class="min-w-0 flex-1 truncate" title={message.text}>{message.text}</span>
					{#if message.editing}
						<span class="flex-none text-small text-fg-muted">Editing</span>
					{:else if oneditqueued && (message.editable ?? message.removable !== false) && !message.steering}
						<button
							type="button"
							aria-label="Edit queued message"
							title="Change its words; it keeps its place in the queue"
							onclick={() => oneditqueued(message.id)}
							class="flex min-h-6 flex-none items-center gap-1 rounded-control border-none bg-transparent px-1.5 text-small text-fg-muted transition-colors duration-150 hover:bg-surface-active hover:text-fg"
						>
							<Icon name="pencil" size={14} /><span class="max-sm:hidden">Edit</span>
						</button>
					{/if}
					{#if message.steering}
						<span class="flex-none text-small text-fg-muted">Steering…</span>
					{:else if onsteerqueued && message.steerable !== false && !message.editing}
						<button
							type="button"
							aria-label="Send now without stopping"
							title="Push into the running turn: the agent reads it at its next step"
							onclick={() => onsteerqueued(message.id)}
							class="flex min-h-6 flex-none items-center gap-1 rounded-control border-none bg-transparent px-1.5 text-small text-fg-muted transition-colors duration-150 hover:bg-surface-active hover:text-fg"
						>
							<Icon name="steer" size={14} /><span class="max-sm:hidden">Steer</span>
						</button>
					{/if}
					{#if onremovequeued && message.removable !== false && !message.steering}
						<button type="button" aria-label="Remove queued message" onclick={() => onremovequeued(message.id)} class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-active hover:text-fg"><Icon name="close" size={14} /></button>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	{#if editing}
		<div class="flex items-center gap-1.5 text-small text-fg-muted" data-composer-editing>
			<Icon name="pencil" size={14} class="flex-none" /><span class="min-w-0 truncate">Editing queued message</span><span aria-hidden="true">·</span>
			{#if oncanceledit}<button type="button" onclick={oncanceledit} class="min-h-6 flex-none rounded-control border-none bg-transparent px-1 text-small font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline">Cancel</button>{/if}
		</div>
	{/if}
	<div
		role="group"
		aria-label="Message composer"
		data-field="box"
		ondragenter={dragenter}
		ondragover={dragover}
		ondragleave={dragleave}
		ondrop={drop}
		class={cx(
			"relative flex flex-none flex-col rounded-panel border transition-colors duration-150",
			dragDepth > 0 ? "border-dashed border-focus bg-accent-subtle" : "border-line-strong bg-surface",
			disabled && "opacity-60",
		)}
	>
		{#if items.length > 0}
			<ComposerSuggest {items} {active} id={listId} onpick={(item) => void pick(item)} onhover={(i) => (active = i)} />
		{/if}
		<!-- svelte-ignore a11y_autofocus -->
		<textarea
			bind:this={field}
			{autofocus}
			{rows}
			{placeholder}
			{disabled}
			{value}
			aria-label="Message"
			aria-autocomplete={commands.length || files.length ? "list" : undefined}
			aria-controls={items.length > 0 ? listId : undefined}
			aria-activedescendant={items.length > 0 ? `${listId}-${active}` : undefined}
			oninput={(e) => {
				dismissed = false;
				track(e.currentTarget);
				oninput(e.currentTarget.value);
			}}
			onkeyup={(e) => !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key) && track(e.currentTarget)}
			onclick={(e) => track(e.currentTarget)}
			onblur={() => (dismissed = true)}
			onfocus={(e) => {
				dismissed = false;
				track(e.currentTarget);
			}}
			onkeydown={keydown}
			onpaste={paste}
			class="box-border w-full resize-none overflow-y-auto border-none bg-transparent px-2.5 pb-1 pt-2.5 text-body text-fg outline-none placeholder:text-fg-muted"
		></textarea>

		{#if attachments.length > 0}
			<ul class="m-0 flex list-none flex-wrap gap-1.5 px-2.5 pb-0.5 pt-1">
				{#each attachments as file (file.id)}
					{@const uploading = file.progress !== undefined && file.progress < 1}
					<li class="relative flex h-7 max-w-full items-center gap-1 overflow-hidden rounded-control border border-line bg-surface pl-2 pr-0.5 text-small text-fg">
						<Icon name="paperclip" size={14} class="flex-none text-fg-muted" /><span class="min-w-0 truncate" title={file.name}>{file.name}</span>
						{#if uploading}<span class="flex-none tabular-nums text-fg-muted">{Math.round((file.progress ?? 0) * 100)}%</span>{/if}
						<button type="button" aria-label="Remove {file.name}" onclick={() => onremoveattachment(file.id)} class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg"><Icon name="close" size={14} /></button>
						{#if uploading}
							<span
								class="absolute bottom-0 left-0 h-[2px] bg-info"
								style="width:{Math.round((file.progress ?? 0) * 100)}%"
								role="progressbar"
								aria-label="Uploading {file.name}"
								aria-valuemin={0}
								aria-valuemax={100}
								aria-valuenow={Math.round((file.progress ?? 0) * 100)}
							></span>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<!-- The buttons follow the box's own width, not the window's: a narrow chat panel on a wide screen shortens them too. -->
		<div class="@container flex flex-none items-center gap-1.5 p-1.5" data-composer-toolbar>
			{#if modelLabel !== undefined && onpickmodel}
				<button
					type="button"
					{disabled}
					aria-haspopup="dialog"
					title="Choose model"
					data-composer-model
					onclick={(e) => onpickmodel(e.currentTarget)}
					class="h-8 min-w-0 truncate rounded-control border border-line bg-transparent px-2.5 text-small text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg"
				>
					{modelLabel}
				</button>
			{/if}
			<button
				type="button"
				{disabled}
				aria-label="Attach files"
				title="Attach files"
				aria-haspopup={attachFrom.length || canMention ? "menu" : undefined}
				aria-expanded={attachFrom.length || canMention ? !!attachMenu : undefined}
				data-composer-attach
				onclick={(e) => attach(e.currentTarget)}
				class="grid size-8 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg"
			>
				<Icon name="paperclip" size={16} />
			</button>
			<input bind:this={picker} type="file" multiple class="hidden" tabindex="-1" aria-hidden="true" data-composer-picker onchange={picked} />
			{#if attachMenu}
				<Menu anchor={attachMenu} placement="top-start" width={240} label="Attach from" onclose={() => (attachMenu = null)}>
					<MenuItem onselect={() => ((attachMenu = null), picker?.click())}>
						{#snippet leading()}<Icon name="upload" size={16} class="flex-none text-fg-muted" />{/snippet}
						<span data-attach-from="device">This device</span>
					</MenuItem>
					{#if canMention}
						<MenuItem onselect={() => ((attachMenu = null), void startMention())}>
							{#snippet leading()}<Icon name="folder" size={16} class="flex-none text-fg-muted" />{/snippet}
							<span data-attach-from="workspace">A file in the workspace <span class="text-fg-muted">@</span></span>
						</MenuItem>
					{/if}
					{#each attachFrom as source (source.id)}
						<MenuItem onselect={() => ((attachMenu = null), source.run())}>
							{#snippet leading()}<Icon name={source.icon} size={16} class="flex-none text-fg-muted" />{/snippet}
							<span data-attach-from={source.id}>{source.label}</span>
						</MenuItem>
					{/each}
				</Menu>
			{/if}
			{#if dictation}<DictationButton listening={dictation.listening} supported={dictation.supported} busy={dictation.busy} {disabled} onclick={dictation.ontoggle} />{/if}
			<div class="flex-1"></div>
			{#if usage}<UsageMeter totals={usage.totals} windows={usage.windows} observedAt={usage.observedAt} now={usage.now} open={usage.open} ontoggle={usage.ontoggle} placement="top-end" />{/if}
			{#if working && editing}
				<button
					type="button"
					disabled={!canSend}
					onclick={onsend}
					title="Save the queued message; it keeps its place"
					class="h-8 flex-none rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-fg transition-colors duration-150 enabled:hover:bg-surface-hover disabled:opacity-60"
				>
					Save
				</button>
				<button
					type="button"
					onclick={onstop}
					class="flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-danger-text transition-colors duration-150 hover:bg-danger-bg @max-xs:px-2"
				>
					<Icon name="stop" size={16} class="@max-xs:hidden" />Stop
				</button>
			{:else if working}
				{#if canSend && onsteer}
					<button
						type="button"
						onclick={onsteer}
						aria-label="Steer"
						title="Push into the running turn: the agent reads it at its next step (⌘/Ctrl+Enter)"
						class="flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-fg transition-colors duration-150 hover:bg-surface-hover @max-sm:px-2"
					>
						<Icon name="steer" size={16} class="@sm:hidden" /><span class="@max-sm:hidden">Steer</span>
					</button>
				{/if}
				{#if canSend}
					<button
						type="button"
						onclick={onsend}
						aria-label="Queue"
						title="Queue this message to send when the turn ends"
						class="flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-fg transition-colors duration-150 hover:bg-surface-hover @max-sm:px-2"
					>
						<Icon name="send" size={16} class="@sm:hidden" /><span class="@max-sm:hidden">Queue</span>
					</button>
				{/if}
				<button
					type="button"
					onclick={onstop}
					class="flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-danger-text transition-colors duration-150 hover:bg-danger-bg @max-xs:px-2"
				>
					<Icon name="stop" size={16} class="@max-xs:hidden" />Stop
				</button>
			{:else}
				<button
					type="button"
					disabled={!canSend}
					onclick={onsend}
					class="h-8 flex-none rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-fg transition-colors duration-150 enabled:hover:bg-surface-hover disabled:opacity-60"
				>
					{editing ? "Save" : sendLabel}
				</button>
			{/if}
		</div>
	</div>
</div>
