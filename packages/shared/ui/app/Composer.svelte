<script lang="ts" module>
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
	}
</script>

<script lang="ts">
	import { tick } from "svelte";
	import Badge from "../Badge.svelte";
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";
	import ComposerSuggest from "./ComposerSuggest.svelte";
	import DictationButton from "./DictationButton.svelte";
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
		/** Text of the model pill, e.g. `Claude Opus · High`. */
		modelLabel: string;
		attachments: ComposerAttachment[];
		/** Messages waiting for the agent to finish its current turn. */
		queued?: QueuedMessage[];
		oninput: (value: string) => void;
		onsend: () => void;
		onstop: () => void;
		onattach: (files: File[]) => void;
		onremoveattachment: (id: string) => void;
		/** Receives the pill element so the parent can anchor the model picker to it. */
		onpickmodel: (anchor: HTMLElement) => void;
		onremovequeued?: (id: string) => void;
		/** Takes back every removable queued message; offered when there are two or more. */
		onclearqueued?: () => void;
		/** Pushes a queued message into the running turn: the agent reads it at its next step. */
		onsteerqueued?: (id: string) => void;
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
		onremoveattachment,
		onpickmodel,
		onremovequeued,
		onclearqueued,
		onsteerqueued,
		onsteer,
		commands = [],
		files = [],
		onmention,
		dictation,
		busy = null,
	}: Props = $props();

	// 12.5px × 1.5 line height, plus 10px + 4px padding.
	const LINE = 18.75;
	const PAD = 14;
	const MAX_ROWS = 10;

	let field: HTMLTextAreaElement | undefined = $state();
	let picker: HTMLInputElement | undefined = $state();
	let dragDepth = $state(0);

	const canSend = $derived(!disabled && (value.trim().length > 0 || attachments.length > 0));
	const removable = $derived(onremovequeued ? queued.filter((m) => m.removable !== false).length : 0);

	// Grow with the content from 3 rows up to MAX_ROWS, then scroll.
	$effect(() => {
		void value;
		if (!field) return;
		field.style.height = "auto";
		field.style.height = `${Math.min(field.scrollHeight, MAX_ROWS * LINE + PAD)}px`;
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
		if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
		event.preventDefault();
		if (!canSend) return;
		if (working && onsteer && (event.metaKey || event.ctrlKey)) onsteer();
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

<div class="flex flex-col gap-[6px]">
	{#if busy}
		<div class="flex items-center gap-[6px] text-[11.5px] text-fg-3" data-composer-busy>
			<Badge size="xs" tone="amber">{busy}</Badge>
			<span class="min-w-0 truncate">Your message waits until the runner's load comes down.</span>
		</div>
	{/if}
	{#if queued.length > 0}
		<div class="flex flex-col gap-[4px]" aria-label="Queued messages">
			<div class="flex items-center justify-between gap-[6px]">
				<span class="font-mono text-[10px] font-medium tracking-[.06em] text-fg-4">QUEUED · {queued.length}</span>
				{#if onclearqueued && removable > 1}
					<button type="button" onclick={onclearqueued} class="flex-none rounded-[4px] border-none bg-transparent px-[4px] py-0 text-[11px] text-fg-4 transition-colors duration-100 hover:text-fg">Clear all</button>
				{/if}
			</div>
			{#each queued as message (message.id)}
				<div class={cx("flex items-center gap-[6px] rounded-[6px] bg-hover py-[4px] pl-[8px] pr-[4px] text-[11.5px] text-fg-3", message.steering && "opacity-60")} data-queued-message>
					<span class="min-w-0 flex-1 truncate" title={message.text}>{message.text}</span>
					{#if message.steering}
						<span class="flex-none text-[11px] text-fg-4">Steering…</span>
					{:else if onsteerqueued && message.steerable !== false}
						<button
							type="button"
							aria-label="Send now without stopping"
							title="Push into the running turn: the agent reads it at its next step"
							onclick={() => onsteerqueued(message.id)}
							class="flex flex-none items-center gap-[3px] rounded-[4px] border-none bg-transparent px-[4px] py-[1px] text-[11px] text-fg-4 transition-colors duration-100 hover:bg-white/4 hover:text-fg"
						>
							<Icon name="steer" size={12} /><span class="max-sm:hidden">Steer</span>
						</button>
					{/if}
					{#if onremovequeued && message.removable !== false && !message.steering}
						<button type="button" aria-label="Remove queued message" onclick={() => onremovequeued(message.id)} class="flex-none border-none bg-transparent px-[4px] py-0 text-[12px] text-fg-4 hover:text-fg">×</button>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	<div
		role="group"
		aria-label="Message composer"
		ondragenter={dragenter}
		ondragover={dragover}
		ondragleave={dragleave}
		ondrop={drop}
		class={cx(
			"relative flex flex-col rounded-[10px] border transition-colors duration-100",
			dragDepth > 0 ? "border-dashed border-accent bg-accent/8" : "border-line-2 bg-surface-3 focus-within:border-line-check",
			disabled && "opacity-60",
		)}
	>
		{#if items.length > 0}
			<ComposerSuggest {items} {active} id={listId} onpick={(item) => void pick(item)} onhover={(i) => (active = i)} />
		{/if}
		<textarea
			bind:this={field}
			rows="3"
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
			class="box-border w-full resize-none overflow-y-auto border-none bg-transparent px-[10px] pb-[4px] pt-[10px] text-[12.5px] leading-[1.5] text-fg outline-none placeholder:text-fg-4"
		></textarea>

		{#if attachments.length > 0}
			<ul class="m-0 flex list-none flex-wrap gap-[5px] px-[10px] pb-[2px] pt-[4px]">
				{#each attachments as file (file.id)}
					{@const uploading = file.progress !== undefined && file.progress < 1}
					<li class="relative flex max-w-full items-center gap-[4px] overflow-hidden rounded-[5px] bg-hover py-[3px] pl-[8px] pr-[4px] font-mono text-[11px] text-fg-2">
						<Icon name="paperclip" size={11} class="flex-none" /><span class="min-w-0 truncate" title={file.name}>{file.name}</span>
						{#if uploading}<span class="flex-none text-fg-5">{Math.round((file.progress ?? 0) * 100)}%</span>{/if}
						<button type="button" aria-label="Remove {file.name}" onclick={() => onremoveattachment(file.id)} class="flex-none border-none bg-transparent px-[3px] py-0 text-fg-4 hover:text-fg">×</button>
						{#if uploading}
							<span
								class="absolute bottom-0 left-0 h-[2px] bg-accent transition-[width] duration-150"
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

		<div class="flex items-center gap-[6px] p-[6px]">
			<button
				type="button"
				{disabled}
				aria-haspopup="dialog"
				title="Choose model"
				data-composer-model
				onclick={(e) => onpickmodel(e.currentTarget)}
				class="min-w-0 truncate rounded-[6px] border border-line-soft bg-transparent px-[8px] py-[4px] text-[11px] text-fg-3 transition-colors duration-100 hover:bg-white/4 hover:text-fg"
			>
				{modelLabel}
			</button>
			<button
				type="button"
				{disabled}
				aria-label="Attach files"
				title="Attach files"
				data-composer-attach
				onclick={() => picker?.click()}
				class="flex-none rounded-[6px] border-none bg-transparent px-[6px] py-[4px] text-[12px] leading-none text-fg-3 transition-colors duration-100 hover:bg-white/4 hover:text-fg"
			>
				<Icon name="paperclip" size={14} />
			</button>
			<input bind:this={picker} type="file" multiple class="hidden" tabindex="-1" aria-hidden="true" onchange={picked} />
			{#if dictation}<DictationButton listening={dictation.listening} supported={dictation.supported} busy={dictation.busy} {disabled} onclick={dictation.ontoggle} />{/if}
			<div class="flex-1"></div>
			{#if working}
				{#if canSend && onsteer}
					<button
						type="button"
						onclick={onsteer}
						aria-label="Steer"
						title="Push into the running turn: the agent reads it at its next step (⌘/Ctrl+Enter)"
						class="flex flex-none items-center gap-[5px] rounded-[7px] border border-line-2 bg-transparent px-[11px] py-[6px] text-[12.5px] font-semibold leading-[normal] text-fg-2 transition-colors duration-100 hover:bg-white/4 hover:text-fg max-sm:px-[9px]"
					>
						<Icon name="steer" size={13} class="sm:hidden" /><span class="max-sm:hidden">Steer</span>
					</button>
				{/if}
				{#if canSend}
					<button
						type="button"
						onclick={onsend}
						aria-label="Queue"
						title="Queue this message to send when the turn ends"
						class="flex flex-none items-center gap-[5px] rounded-[7px] border-none bg-accent px-[13px] py-[7px] text-[12.5px] font-semibold leading-[normal] text-white transition-[filter] duration-100 hover:brightness-110 max-sm:px-[10px]"
					>
						<Icon name="send" size={13} class="sm:hidden" /><span class="max-sm:hidden">Queue</span>
					</button>
				{/if}
				<button
					type="button"
					onclick={onstop}
					class="flex-none rounded-[7px] border border-red-tint/40 bg-transparent px-[12px] py-[6px] text-[12.5px] font-semibold leading-[normal] text-red-soft transition-colors duration-100 hover:bg-red-tint/10"
				>
					Stop
				</button>
			{:else}
				<button
					type="button"
					disabled={!canSend}
					onclick={onsend}
					class="flex-none rounded-[7px] border-none bg-accent px-[13px] py-[7px] text-[12.5px] font-semibold leading-[normal] text-white transition-[filter] duration-100 enabled:hover:brightness-110"
				>
					Send
				</button>
			{/if}
		</div>
	</div>
</div>
