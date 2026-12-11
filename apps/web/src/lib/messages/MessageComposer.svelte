<script lang="ts">
	/*
	 * The field a message is written in: Enter sends, Shift Enter breaks the line, and `@` lists people, docs and their
	 * sections, tasks, projects, pull requests, files and dates (`MessageMentions`). Enter or Tab writes the picked
	 * one's reference into the text, where it shows as an `@Name` chip that says what it is on hover (`TokenField`);
	 * Shift Enter attaches a file or a doc to the message as a file instead.
	 *
	 * With `onfiles`, the paperclip picks files from the computer and a pasted file attaches; what is attached so far
	 * (`attachments`, `uploading`) shows over the field, each with a button to take it off again (`ondetach`).
	 */
	import { tick } from "svelte";
	import { ComposerSuggest, currentMention, Icon, IconButton, showText, toMarkup, toShown, TokenField, type ComposerSuggestion } from "@yard/shared/ui";
	import type { MessageMention, MessageMentions } from "./message-mentions.svelte.ts";
	import { messageFileName } from "./messages.svelte.ts";

	interface Props {
		value: string;
		placeholder?: string;
		mentions: MessageMentions | null;
		oninput: (value: string) => void;
		onsend: () => void;
		/** Shift Enter on a file or a doc: the workspace file to attach. */
		onattach?: (path: string, name: string) => void;
		onpaste?: (event: ClipboardEvent) => void;
		/** Files picked with the paperclip or pasted. Left out, there is no paperclip. */
		onfiles?: (files: File[]) => void;
		/** The workspace paths attached to the draft so far. */
		attachments?: readonly string[];
		/** How many files are still uploading. */
		uploading?: number;
		/** Takes an attached file off the draft. */
		ondetach?: (path: string) => void;
		disabled?: boolean;
	}

	let { value, placeholder = "Message", mentions, oninput, onsend, onattach, onpaste, onfiles, attachments = [], uploading = 0, ondetach, disabled = false }: Props = $props();

	const listId = `message-mention-${Math.random().toString(36).slice(2, 8)}`;
	let field = $state<HTMLTextAreaElement | null>(null); // ui-state: the text field's element
	let picker = $state<HTMLInputElement | null>(null); // ui-state: the hidden file input the paperclip opens
	let caret = $state(0); // ui-state: the caret position in the shown text, for the mention list
	let active = $state(0); // ui-state: the mention row highlighted
	let dismissed = $state(false); // ui-state: the mention list was dismissed
	/** The text as the box shows it: each reference one `@Name` chip. The caret is a place in it. */
	const shown = $derived(showText(value));
	const typed = $derived(dismissed || disabled ? null : currentMention(shown.masked, caret));
	$effect(() => {
		if (typed && mentions) mentions.load();
	});
	const found = $derived<MessageMention[]>(typed && mentions ? mentions.matches(typed.query) : []);
	const items = $derived<ComposerSuggestion[]>(found.map((ref) => ({ kind: "ref", ref })));
	$effect(() => {
		void found.length;
		active = 0;
	});
	const hint = $derived(found[active]?.file && onattach ? "Enter links it · Shift Enter attaches it as a file" : "Enter or Tab links it");

	const track = (target: HTMLTextAreaElement) => (caret = target.selectionStart);

	async function pick(entry: MessageMention, attach: boolean) {
		if (!typed) return;
		const start = toMarkup(shown, typed.start);
		const before = value.slice(0, start);
		const after = value.slice(toMarkup(shown, caret, true)).replace(/^\s+/, "");
		if (attach && entry.file && onattach) {
			oninput(before + after);
			onattach(entry.file, entry.file.split("/").pop() || entry.label);
			await place(before + after, before.length);
			return;
		}
		const text = `${entry.insert} `;
		await place(before + text + after, before.length + text.length);
	}

	/** Puts `next` in and the caret at `at` (a place in the markup). */
	async function place(next: string, at: number) {
		oninput(next);
		await tick();
		const there = toShown(showText(next), at);
		field?.focus();
		field?.setSelectionRange(there, there);
		caret = there;
	}

	function keydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (found.length > 0) {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				active = (active + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length;
				return;
			}
			if (event.key === "Enter" || event.key === "Tab") {
				event.preventDefault();
				void pick(found[active]!, event.key === "Enter" && event.shiftKey);
				return;
			}
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				dismissed = true;
				return;
			}
		}
		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			onsend();
		}
	}

	function paste(event: ClipboardEvent) {
		onpaste?.(event);
		if (event.defaultPrevented || !onfiles) return;
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length) return;
		event.preventDefault();
		onfiles(files);
	}

	function resize(node: HTMLTextAreaElement) {
		node.style.height = "auto";
		node.style.height = `${Math.min(node.scrollHeight, 8 * 22 + 16)}px`;
	}
	$effect(() => {
		void value;
		if (field) resize(field);
	});
</script>

<div class="relative" data-message-composer-box>
	{#if attachments.length || uploading}
		<ul class="m-0 mb-2 flex list-none flex-wrap gap-2 p-0 text-small" aria-label="Attached to this message" data-message-attachments>
			{#each attachments as path (path)}
				<li class="flex items-center gap-1 rounded bg-surface-active py-0.5 pl-2 pr-0.5" data-message-attachment={path}>
					<Icon name="paperclip" size={12} />
					<span class="max-w-60 truncate">{messageFileName(path)}</span>
					{#if ondetach}<IconButton label={`Remove ${messageFileName(path)}`} size={24} variant="bare" onclick={() => ondetach(path)}><Icon name="close" size={12} /></IconButton>{/if}
				</li>
			{/each}
			{#if uploading}<li class="py-0.5 text-fg-muted">Uploading…</li>{/if}
		</ul>
	{/if}
	{#if items.length > 0}
		<ComposerSuggest {items} {active} id={listId} {hint} onpick={(item) => item.kind === "ref" && void pick(item.ref as MessageMention, false)} onhover={(i) => (active = i)} />
	{/if}
	<div class="flex items-end gap-1 rounded-control border border-line bg-surface focus-within:border-accent">
		{#if onfiles}
			<input
				bind:this={picker}
				type="file"
				multiple
				class="hidden"
				tabindex="-1"
				aria-hidden="true"
				data-message-picker
				onchange={(event) => {
					const files = [...(event.currentTarget.files ?? [])];
					event.currentTarget.value = "";
					if (files.length) onfiles(files);
				}}
			/>
			<span class="shrink-0 py-1 pl-1">
				<IconButton label="Attach files" size={28} variant="bare" {disabled} onclick={() => picker?.click()}><Icon name="paperclip" size={16} /></IconButton>
			</span>
		{/if}
		<TokenField
			onfield={(el) => (field = el)}
			wrapClass="min-w-0 flex-1"
			rows={1}
			{placeholder}
			{disabled}
			{value}
			aria-label="Message"
			aria-autocomplete="list"
			aria-controls={items.length > 0 ? listId : undefined}
			aria-activedescendant={items.length > 0 ? `${listId}-${active}` : undefined}
			class="box-border block w-full resize-none border-none bg-transparent px-3 py-2 text-body text-fg outline-none placeholder:text-fg-muted"
			data-message-composer
			data-composer-text
			oninput={(next, el) => {
				dismissed = false;
				track(el);
				oninput(next);
			}}
			onkeyup={(event) => !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key) && track(event.currentTarget)}
			onclick={(event) => track(event.currentTarget)}
			onfocus={(event) => {
				dismissed = false;
				track(event.currentTarget);
			}}
			onblur={() => (dismissed = true)}
			onkeydown={keydown}
			onpaste={paste}
		/>
	</div>
</div>
