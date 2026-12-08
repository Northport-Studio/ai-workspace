<script lang="ts">
	/*
	 * The field a message is written in: Enter sends, Shift Enter breaks the line, and `@` lists people, docs and their
	 * sections, tasks, projects, pull requests, files and dates (`MessageMentions`). Enter or Tab writes the picked
	 * one's reference into the text; Shift Enter attaches a file or a doc to the message as a file instead.
	 */
	import { tick } from "svelte";
	import { ComposerSuggest, currentMention, type ComposerSuggestion } from "@yard/shared/ui";
	import type { MessageMention, MessageMentions } from "./message-mentions.svelte.ts";

	interface Props {
		value: string;
		placeholder?: string;
		mentions: MessageMentions | null;
		oninput: (value: string) => void;
		onsend: () => void;
		/** Shift Enter on a file or a doc: the workspace file to attach. */
		onattach?: (path: string, name: string) => void;
		onpaste?: (event: ClipboardEvent) => void;
		disabled?: boolean;
	}

	let { value, placeholder = "Message", mentions, oninput, onsend, onattach, onpaste, disabled = false }: Props = $props();

	const listId = `message-mention-${Math.random().toString(36).slice(2, 8)}`;
	let field = $state<HTMLTextAreaElement | null>(null); // ui-state: the text field's element
	let caret = $state(0); // ui-state: the caret position, for the mention list
	let active = $state(0); // ui-state: the mention row highlighted
	let dismissed = $state(false); // ui-state: the mention list was dismissed
	const typed = $derived(dismissed || disabled ? null : currentMention(value, caret));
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
		const before = value.slice(0, typed.start);
		const after = value.slice(caret).replace(/^\s+/, "");
		if (attach && entry.file && onattach) {
			oninput(before + after);
			onattach(entry.file, entry.file.split("/").pop() || entry.label);
			await place(before.length);
			return;
		}
		const text = `${entry.insert} `;
		oninput(before + text + after);
		await place(before.length + text.length);
	}

	async function place(at: number) {
		await tick();
		field?.focus();
		field?.setSelectionRange(at, at);
		caret = at;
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

	function resize(node: HTMLTextAreaElement) {
		node.style.height = "auto";
		node.style.height = `${Math.min(node.scrollHeight, 8 * 22 + 16)}px`;
	}
	$effect(() => {
		void value;
		if (field) resize(field);
	});
</script>

<div class="relative">
	{#if items.length > 0}
		<ComposerSuggest {items} {active} id={listId} {hint} onpick={(item) => item.kind === "ref" && void pick(item.ref as MessageMention, false)} onhover={(i) => (active = i)} />
	{/if}
	<textarea
		bind:this={field}
		rows={1}
		{placeholder}
		{disabled}
		{value}
		aria-label="Message"
		aria-autocomplete="list"
		aria-controls={items.length > 0 ? listId : undefined}
		aria-activedescendant={items.length > 0 ? `${listId}-${active}` : undefined}
		class="box-border block w-full resize-none rounded-control border border-line bg-surface px-3 py-2 text-body text-fg outline-none placeholder:text-fg-muted focus:border-accent"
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
</div>
