<script lang="ts">
	/*
	 * The box a message is written in: the message it quotes, the files waiting to go with it (`tray`), what it
	 * references (`referencing`), the text, and a toolbar: Attach (+, or the paperclip), Reference (@), code, list,
	 * link, emoji, the hint and Send. Enter sends, Shift Enter breaks the line. `@` opens the reference picker
	 * (`MessageMentions`): tabs by kind with counts, a preview of the highlighted one; Enter writes its reference into
	 * the text, where it shows as an `@Name` chip that says what it is on hover (`TokenField`); Shift Enter puts it on a
	 * line of its own (a card under the message) or, for a file, attaches the file. Tab goes to the next kind.
	 *
	 * With `onfiles` and no attach menu, the paperclip picks files from the computer; with `onfiles` a pasted file
	 * attaches. Without a `tray`, what is attached so far (`attachments`, `uploading`) shows over the field, each with a
	 * button to take it off again (`ondetach`).
	 */
	import { tick, type Snippet } from "svelte";
	import { Button, currentMention, Icon, IconButton, Menu, MenuItem, QUICK_REACTIONS, ReferencePicker, nextPickerKind, pickerShown, showText, toMarkup, toShown, TokenField, type PickerEntry, type PickerKind } from "@yard/shared/ui";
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
		/** The + button: open the attach menu under it. */
		onattachmenu?: (anchor: HTMLElement) => void;
		attachOpen?: boolean;
		onpaste?: (event: ClipboardEvent) => void;
		/** Files are waiting to go: Send is offered with no text. */
		hasFiles?: boolean;
		/** Files are still uploading: Send waits. */
		busy?: boolean;
		/** Files picked with the paperclip or pasted. Left out, there is no paperclip. */
		onfiles?: (files: File[]) => void;
		/** The workspace paths attached to the draft so far. */
		attachments?: readonly string[];
		/** How many files are still uploading. */
		uploading?: number;
		/** Takes an attached file off the draft. */
		ondetach?: (path: string) => void;
		disabled?: boolean;
		/** The message this one quotes, above everything. */
		quote?: Snippet;
		/** The files waiting to go with it. */
		tray?: Snippet;
		/** The chips of what the text references. */
		referencing?: Snippet;
	}

	let { value, placeholder = "Message", mentions, oninput, onsend, onattach, onattachmenu, attachOpen = false, onpaste, hasFiles = false, busy = false, onfiles, attachments = [], uploading = 0, ondetach, disabled = false, quote, tray, referencing }: Props = $props();

	const listId = `message-mention-${Math.random().toString(36).slice(2, 8)}`;
	let field = $state<HTMLTextAreaElement | null>(null); // ui-state: the text field's element
	let picker = $state<HTMLInputElement | null>(null); // ui-state: the hidden file input the paperclip opens
	let caret = $state(0); // ui-state: the caret position in the shown text, for the reference picker
	let active = $state(0); // ui-state: the picker row highlighted
	let kind = $state<PickerKind | "all">("all"); // ui-state: the picker's kind tab
	let dismissed = $state(false); // ui-state: the picker was dismissed
	let emojiAnchor = $state<HTMLElement | null>(null); // ui-state: the emoji menu's button, while it is open
	/** The text as the box shows it: each reference one `@Name` chip. The caret is a place in it. */
	const shown = $derived(showText(value));
	const typed = $derived(dismissed || disabled ? null : currentMention(shown.masked, caret));
	$effect(() => {
		if (typed && mentions) mentions.load();
	});
	$effect(() => {
		if (typed && mentions) mentions.search(typed.query);
	});

	const GROUPS: Record<string, string> = { people: "People", docs: "Docs", tasks: "Tasks", projects: "Projects", files: "Files", messages: "Messages" };
	const entries = $derived<(PickerEntry & { mention: MessageMention })[]>(
		typed && mentions
			? mentions.picker(typed.query).map((mention) => ({
					id: mention.id,
					kind: mention.kind ?? "other",
					group: mention.kind === "prs" ? (mention.group ?? "Pull requests").replace(/^Pull request\b/, "Pull requests") : (GROUPS[mention.kind ?? ""] ?? mention.group ?? "More"),
					icon: mention.icon ?? "at",
					label: mention.label,
					meta: mention.meta ?? mention.group ?? "",
					status: mention.status ?? null,
					preview: mention.preview,
					mention,
				}))
			: [],
	);
	const rows = $derived(pickerShown(entries, kind));
	$effect(() => {
		void typed?.query;
		active = 0;
		kind = "all";
	});
	$effect(() => {
		if (active >= rows.length) active = 0;
	});
	const open = $derived(!!typed && entries.length + (mentions?.searched === typed.query ? 0 : 1) > 0);

	const track = (target: HTMLTextAreaElement) => (caret = target.selectionStart);

	async function pick(entry: MessageMention, asCard: boolean) {
		if (!typed) return;
		const before = value.slice(0, toMarkup(shown, typed.start));
		const after = value.slice(toMarkup(shown, caret, true)).replace(/^\s+/, "");
		if (asCard && entry.file && onattach && entry.kind === "files") {
			onattach(entry.file, entry.file.split("/").pop() || entry.label);
			await place(before + after, before.length);
			return;
		}
		if (asCard) {
			// On a line of its own: the message shows it as a card.
			const head = before.replace(/[ \t]+$/, "");
			const lead = head && !head.endsWith("\n") ? `${head}\n` : head;
			const text = `${entry.insert.trim()}\n`;
			await place(lead + text + after, lead.length + text.length);
			return;
		}
		const text = `${entry.insert.trimEnd()} `;
		await place(before + text + after, before.length + text.length);
	}

	/** Puts `next` in and selects from `at` to `to` (places in the markup). */
	async function place(next: string, at: number, to = at) {
		oninput(next);
		await tick();
		const text = showText(next);
		const from = toShown(text, at);
		const end = toShown(text, to);
		field?.focus();
		field?.setSelectionRange(from, end);
		caret = end;
	}

	function keydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (open && typed) {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				if (rows.length) active = (active + (event.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length;
				return;
			}
			if (event.key === "Tab") {
				event.preventDefault();
				kind = nextPickerKind(entries, kind);
				active = 0;
				return;
			}
			if (event.key === "Enter" && rows[active]) {
				event.preventDefault();
				void pick(rows[active]!.mention, event.shiftKey);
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
			if (!waiting) onsend();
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

	// ── The toolbar: each writes Markdown around what is selected ──
	/** The selection, as places in the markup: a chip is taken whole. */
	function selection(): { start: number; end: number; text: string } {
		const start = field ? toMarkup(shown, field.selectionStart) : value.length;
		const end = field ? toMarkup(shown, field.selectionEnd, true) : value.length;
		return { start, end, text: value.slice(start, end) };
	}
	function reference() {
		const { start, end } = selection();
		const pad = start > 0 && !/\s$/.test(value.slice(0, start)) ? " " : "";
		dismissed = false;
		void place(`${value.slice(0, start)}${pad}@${value.slice(end)}`, start + pad.length + 1);
	}
	function code() {
		const { start, end, text } = selection();
		const fence = text.includes("\n") ? "```" : "`";
		const open = fence === "```" ? "```\n" : "`";
		const close = fence === "```" ? "\n```" : "`";
		void place(`${value.slice(0, start)}${open}${text}${close}${value.slice(end)}`, start + open.length, start + open.length + text.length);
	}
	function list() {
		const { start, end } = selection();
		const from = value.lastIndexOf("\n", start - 1) + 1;
		const lines = value.slice(from, end).split("\n");
		const listed = lines.every((line) => /^- /.test(line)) ? lines.map((line) => line.slice(2)) : lines.map((line) => `- ${line}`);
		const text = listed.join("\n");
		void place(`${value.slice(0, from)}${text}${value.slice(end)}`, from + text.length);
	}
	function link() {
		const { start, end, text } = selection();
		const label = text || "link";
		const made = `[${label}](https://)`;
		const url = start + label.length + 3;
		void place(`${value.slice(0, start)}${made}${value.slice(end)}`, url, url + "https://".length);
	}
	function emoji(char: string) {
		const { start, end } = selection();
		void place(`${value.slice(0, start)}${char}${value.slice(end)}`, start + char.length);
	}

	function resize(node: HTMLTextAreaElement) {
		node.style.height = "auto";
		node.style.height = `${Math.min(node.scrollHeight, 8 * 22 + 16)}px`;
	}
	$effect(() => {
		void value;
		if (field) resize(field);
	});
	const waiting = $derived(busy || uploading > 0);
	const canSend = $derived(!disabled && !waiting && (!!value.trim() || hasFiles || attachments.length > 0));
</script>

<div class="relative rounded-(--r-2) border border-line bg-(--panel)" data-field="box" data-message-box data-message-composer-box>
	{#if open && typed}
		<ReferencePicker query={typed.query} entries={entries} {kind} {active} id={listId} loading={mentions?.searched !== typed.query.trim()} onkind={(k) => ((kind = k), (active = 0), field?.focus())} onpick={(entry, asCard) => void pick((entry as (typeof entries)[number]).mention, asCard)} onhover={(i) => (active = i)} />
	{/if}
	{#if quote}<div class="px-3 pt-3">{@render quote()}</div>{/if}
	{#if tray}
		<div class="flex flex-wrap gap-2 px-3 pt-3" data-attachment-tray>{@render tray()}</div>
	{:else if attachments.length || uploading}
		<ul class="m-0 flex list-none flex-wrap gap-2 px-3 pt-3 text-(length:--text-sm)/(--lh)" aria-label="Attached to this message" data-message-attachments>
			{#each attachments as path (path)}
				<li class="flex items-center gap-1 rounded bg-(--press) py-0.5 pl-2 pr-0.5" data-message-attachment={path}>
					<Icon name="paperclip" size={12} />
					<span class="max-w-60 truncate">{messageFileName(path)}</span>
					{#if ondetach}<IconButton label={`Remove ${messageFileName(path)}`} size={24} variant="bare" onclick={() => ondetach(path)}><Icon name="x" size={12} /></IconButton>{/if}
				</li>
			{/each}
			{#if uploading}<li class="py-0.5 text-(--text-2)">Uploading…</li>{/if}
		</ul>
	{/if}
	{#if referencing}
		<div class="flex flex-wrap items-center gap-1.5 px-3 pt-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-referencing><span>Referencing</span>{@render referencing()}</div>
	{/if}
	<TokenField
		onfield={(el) => (field = el)}
		rows={1}
		{placeholder}
		{disabled}
		{value}
		aria-label="Message"
		aria-autocomplete="list"
		aria-controls={open ? listId : undefined}
		aria-activedescendant={open && rows.length ? `${listId}-${active}` : undefined}
		class="box-border block w-full resize-none border-none bg-transparent px-3 py-2.5 text-(length:--text-md)/(--lh) text-fg outline-none placeholder:text-(--text-2)"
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
	<div class="flex items-center gap-0.5 px-1.5 pb-1.5" role="toolbar" aria-label="Message tools" data-composer-tools>
		{#if onattachmenu}
			<IconButton label="Attach" shortcut="⌘U" size={28} variant="bare" haspopup="menu" expanded={attachOpen} onclick={(event) => onattachmenu(event.currentTarget as HTMLElement)} data-composer-attach><Icon name="plus" size={15} /></IconButton>
		{:else if onfiles}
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
			<IconButton label="Attach files" size={28} variant="bare" {disabled} onclick={() => picker?.click()}><Icon name="paperclip" size={15} /></IconButton>
		{/if}
		<IconButton label="Reference" shortcut="@" size={28} variant="bare" {disabled} onclick={reference} data-composer-reference><Icon name="at-sign" size={15} /></IconButton>
		<span class="mx-1 h-4 w-px bg-line" aria-hidden="true"></span>
		<IconButton label="Code" size={28} variant="bare" {disabled} onclick={code} data-composer-code><Icon name="code" size={15} /></IconButton>
		<IconButton label="List" size={28} variant="bare" {disabled} onclick={list} data-composer-list><Icon name="list" size={15} /></IconButton>
		<IconButton label="Link" size={28} variant="bare" {disabled} onclick={link} data-composer-link><Icon name="link" size={15} /></IconButton>
		<IconButton label="Emoji" size={28} variant="bare" {disabled} haspopup="menu" expanded={!!emojiAnchor} onclick={(event) => (emojiAnchor = emojiAnchor ? null : (event.currentTarget as HTMLElement))} data-composer-emoji><Icon name="smile-plus" size={15} /></IconButton>
		<span class="ml-auto flex min-w-0 items-center gap-3">
			<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden" data-composer-hint>{waiting ? "Uploading…" : "Drop or paste files · @ to reference"}</span>
			<Button variant="primary" size="sm" disabled={!canSend} onclick={onsend} data-composer-send><Icon name="send" size={13} />Send</Button>
		</span>
	</div>
</div>

{#if emojiAnchor}
	<Menu anchor={emojiAnchor} placement="top-start" label="Emoji" onclose={() => (emojiAnchor = null)}>
		<div class="flex gap-0.5 p-0.5">
			{#each QUICK_REACTIONS as char (char)}
				<MenuItem onselect={() => ((emojiAnchor = null), emoji(char))}><span class="text-base">{char}</span></MenuItem>
			{/each}
		</div>
	</Menu>
{/if}
