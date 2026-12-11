<script lang="ts">
	/*
	 * The box a message is written in: the message it quotes, the files waiting to go with it (`tray`), what it
	 * references (`referencing`), the text, and a toolbar: Attach (+), Reference (@), code, list, link, emoji, the
	 * hint and Send. Enter sends, Shift Enter breaks the line. `@` opens the reference picker (`MessageMentions`): tabs
	 * by kind with counts, a preview of the highlighted one; Enter writes its reference into the text, Shift Enter puts
	 * it on a line of its own (a card under the message) or, for a file, attaches the file. Tab goes to the next kind.
	 */
	import { tick, type Snippet } from "svelte";
	import { Button, currentMention, Icon, IconButton, Menu, MenuItem, QUICK_REACTIONS, ReferencePicker, nextPickerKind, pickerShown, type PickerEntry, type PickerKind } from "@yard/shared/ui";
	import type { MessageMention, MessageMentions } from "./message-mentions.svelte.ts";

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
		disabled?: boolean;
		/** The message this one quotes, above everything. */
		quote?: Snippet;
		/** The files waiting to go with it. */
		tray?: Snippet;
		/** The chips of what the text references. */
		referencing?: Snippet;
	}

	let { value, placeholder = "Message", mentions, oninput, onsend, onattach, onattachmenu, attachOpen = false, onpaste, hasFiles = false, busy = false, disabled = false, quote, tray, referencing }: Props = $props();

	const listId = `message-mention-${Math.random().toString(36).slice(2, 8)}`;
	let field = $state<HTMLTextAreaElement | null>(null); // ui-state: the text field's element
	let caret = $state(0); // ui-state: the caret position, for the reference picker
	let active = $state(0); // ui-state: the picker row highlighted
	let kind = $state<PickerKind | "all">("all"); // ui-state: the picker's kind tab
	let dismissed = $state(false); // ui-state: the picker was dismissed
	let emojiAnchor = $state<HTMLElement | null>(null); // ui-state: the emoji menu's button, while it is open
	const typed = $derived(dismissed || disabled ? null : currentMention(value, caret));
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
	const shown = $derived(pickerShown(entries, kind));
	$effect(() => {
		void typed?.query;
		active = 0;
		kind = "all";
	});
	$effect(() => {
		if (active >= shown.length) active = 0;
	});
	const open = $derived(!!typed && entries.length + (mentions?.searched === typed.query ? 0 : 1) > 0);

	const track = (target: HTMLTextAreaElement) => (caret = target.selectionStart);

	async function pick(entry: MessageMention, asCard: boolean) {
		if (!typed) return;
		const before = value.slice(0, typed.start);
		const after = value.slice(caret).replace(/^\s+/, "");
		if (asCard && entry.file && onattach && entry.kind === "files") {
			oninput(before + after);
			onattach(entry.file, entry.file.split("/").pop() || entry.label);
			await place(before.length);
			return;
		}
		if (asCard) {
			// On a line of its own: the message shows it as a card.
			const head = before.replace(/[ \t]+$/, "");
			const lead = head && !head.endsWith("\n") ? `${head}\n` : head;
			const text = `${entry.insert.trim()}\n`;
			oninput(lead + text + after);
			await place(lead.length + text.length);
			return;
		}
		const text = `${entry.insert.trimEnd()} `;
		oninput(before + text + after);
		await place(before.length + text.length);
	}

	async function place(at: number, to = at) {
		await tick();
		field?.focus();
		field?.setSelectionRange(at, to);
		caret = to;
	}

	function keydown(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (open && typed) {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				if (shown.length) active = (active + (event.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length;
				return;
			}
			if (event.key === "Tab") {
				event.preventDefault();
				kind = nextPickerKind(entries, kind);
				active = 0;
				return;
			}
			if (event.key === "Enter" && shown[active]) {
				event.preventDefault();
				void pick(shown[active]!.mention, event.shiftKey);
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
			if (!busy) onsend();
		}
	}

	// ── The toolbar: each writes Markdown around what is selected ──
	function selection(): { start: number; end: number; text: string } {
		const start = field?.selectionStart ?? value.length;
		const end = field?.selectionEnd ?? value.length;
		return { start, end, text: value.slice(start, end) };
	}
	function reference() {
		const { start, end } = selection();
		const pad = start > 0 && !/\s$/.test(value.slice(0, start)) ? " " : "";
		oninput(`${value.slice(0, start)}${pad}@${value.slice(end)}`);
		dismissed = false;
		void place(start + pad.length + 1);
	}
	function code() {
		const { start, end, text } = selection();
		const fence = text.includes("\n") ? "```" : "`";
		const open = fence === "```" ? "```\n" : "`";
		const close = fence === "```" ? "\n```" : "`";
		oninput(`${value.slice(0, start)}${open}${text}${close}${value.slice(end)}`);
		void place(start + open.length, start + open.length + text.length);
	}
	function list() {
		const { start, end } = selection();
		const from = value.lastIndexOf("\n", start - 1) + 1;
		const lines = value.slice(from, end).split("\n");
		const listed = lines.every((line) => /^- /.test(line)) ? lines.map((line) => line.slice(2)) : lines.map((line) => `- ${line}`);
		const text = listed.join("\n");
		oninput(`${value.slice(0, from)}${text}${value.slice(end)}`);
		void place(from + text.length);
	}
	function link() {
		const { start, end, text } = selection();
		const label = text || "link";
		const made = `[${label}](https://)`;
		oninput(`${value.slice(0, start)}${made}${value.slice(end)}`);
		const url = start + label.length + 3;
		void place(url, url + "https://".length);
	}
	function emoji(char: string) {
		const { start, end } = selection();
		oninput(`${value.slice(0, start)}${char}${value.slice(end)}`);
		void place(start + char.length);
	}

	function resize(node: HTMLTextAreaElement) {
		node.style.height = "auto";
		node.style.height = `${Math.min(node.scrollHeight, 8 * 22 + 16)}px`;
	}
	$effect(() => {
		void value;
		if (field) resize(field);
	});
	const canSend = $derived(!disabled && !busy && (!!value.trim() || hasFiles));
</script>

<div class="relative rounded-control border border-line bg-surface" data-field="box" data-message-box>
	{#if open && typed}
		<ReferencePicker query={typed.query} entries={entries} {kind} {active} id={listId} loading={mentions?.searched !== typed.query.trim()} onkind={(k) => ((kind = k), (active = 0), field?.focus())} onpick={(entry, asCard) => void pick((entry as (typeof entries)[number]).mention, asCard)} onhover={(i) => (active = i)} />
	{/if}
	{#if quote}<div class="px-3 pt-3">{@render quote()}</div>{/if}
	{#if tray}<div class="flex flex-wrap gap-2 px-3 pt-3" data-attachment-tray>{@render tray()}</div>{/if}
	{#if referencing}
		<div class="flex flex-wrap items-center gap-1.5 px-3 pt-2 text-small text-fg-muted" data-referencing><span>Referencing</span>{@render referencing()}</div>
	{/if}
	<textarea
		bind:this={field}
		rows={1}
		{placeholder}
		{disabled}
		{value}
		aria-label="Message"
		aria-autocomplete="list"
		aria-controls={open ? listId : undefined}
		aria-activedescendant={open && shown.length ? `${listId}-${active}` : undefined}
		class="box-border block w-full resize-none border-none bg-transparent px-3 py-2.5 text-body text-fg outline-none placeholder:text-fg-muted"
		data-message-composer
		data-composer-text
		oninput={(event) => {
			dismissed = false;
			track(event.currentTarget);
			oninput(event.currentTarget.value);
		}}
		onkeyup={(event) => !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key) && track(event.currentTarget)}
		onclick={(event) => track(event.currentTarget)}
		onfocus={(event) => {
			dismissed = false;
			track(event.currentTarget);
		}}
		onblur={() => (dismissed = true)}
		onkeydown={keydown}
		{onpaste}
	></textarea>
	<div class="flex items-center gap-0.5 px-1.5 pb-1.5" role="toolbar" aria-label="Message tools" data-composer-tools>
		{#if onattachmenu}
			<IconButton label="Attach" shortcut="⌘U" size={28} variant="bare" haspopup="menu" expanded={attachOpen} onclick={(event) => onattachmenu(event.currentTarget as HTMLElement)} data-composer-attach><Icon name="plus" size={15} /></IconButton>
		{/if}
		<IconButton label="Reference" shortcut="@" size={28} variant="bare" {disabled} onclick={reference} data-composer-reference><Icon name="at" size={15} /></IconButton>
		<span class="mx-1 h-4 w-px bg-line" aria-hidden="true"></span>
		<IconButton label="Code" size={28} variant="bare" {disabled} onclick={code} data-composer-code><Icon name="code" size={15} /></IconButton>
		<IconButton label="List" size={28} variant="bare" {disabled} onclick={list} data-composer-list><Icon name="list" size={15} /></IconButton>
		<IconButton label="Link" size={28} variant="bare" {disabled} onclick={link} data-composer-link><Icon name="link" size={15} /></IconButton>
		<IconButton label="Emoji" size={28} variant="bare" {disabled} haspopup="menu" expanded={!!emojiAnchor} onclick={(event) => (emojiAnchor = emojiAnchor ? null : (event.currentTarget as HTMLElement))} data-composer-emoji><Icon name="smile-plus" size={15} /></IconButton>
		<span class="ml-auto flex items-center gap-3">
			<span class="text-small text-fg-muted max-sm:hidden" data-composer-hint>{busy ? "Uploading…" : "Drop or paste files · @ to reference"}</span>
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
