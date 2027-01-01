<script lang="ts">
	/*
	 * The format bar over a text selection (Pane's `.p-floatbar`, plan A28): Bold, Italic, Code, Link as icon buttons,
	 * then the selection's actions (Comment, Quote in chat, Create issue, Start a project) as text buttons.
	 */
	import { Icon, portal } from "@yard/shared/ui";
	import type { SelectionActions } from "./selection-actions.ts";

	interface Props {
		/** Where it goes (viewport px): over the selection. */
		bubble: { left: number; top: number };
		marks: { bold: boolean; italic: boolean; strike?: boolean; code: boolean; link: boolean };
		/** The link field is open in place of the buttons. */
		linkOpen: boolean;
		linkValue: string;
		selectionActions: SelectionActions | null;
		/** A selection action is making its thing: its buttons wait. */
		selectionBusy: boolean;
		/** The toolbar's element: focus moving into it is not leaving the editor. */
		menu?: HTMLDivElement;
		ontoggle: (mark: "bold" | "italic" | "strike" | "code") => void;
		onlink: () => void;
		onlinkinput: (value: string) => void;
		onlinkkey: (event: KeyboardEvent) => void;
		onlinkblur: () => void;
		onapplylink: () => void;
		onaction: (kind: "comment" | "quote" | "ask" | "task" | "project") => void;
	}

	let { bubble, marks, linkOpen, linkValue, selectionActions, selectionBusy, menu = $bindable(), ontoggle, onlink, onlinkinput, onlinkkey, onlinkblur, onapplylink, onaction }: Props = $props();
</script>

<!-- The editor keeps focus (and its selection) while the menu is pressed. -->
<div
	bind:this={menu}
	use:portal
	role="toolbar"
	aria-label="Text formatting"
	tabindex="-1"
	data-nodrag="1"
	class="p-floatbar bubble"
	style="left:{bubble.left}px;top:{bubble.top - 8}px"
	onmousedown={(event) => {
		if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
	}}
>
	{#if linkOpen}
		<!-- svelte-ignore a11y_autofocus -->
		<input
			autofocus
			value={linkValue}
			placeholder="Paste or type a link"
			aria-label="Link address"
			class="link"
			oninput={(event) => onlinkinput(event.currentTarget.value)}
			onkeydown={onlinkkey}
			onblur={onlinkblur}
		/>
		<button type="button" class="p-tbtn" onclick={onapplylink}>Add</button>
	{:else}
		<button type="button" class="p-ib" aria-label="Bold" title="Bold" aria-pressed={marks.bold} onclick={() => ontoggle("bold")}><Icon name="bold" class="p-i" /></button>
		<button type="button" class="p-ib" aria-label="Italic" title="Italic" aria-pressed={marks.italic} onclick={() => ontoggle("italic")}><Icon name="italic" class="p-i" /></button>
		<button type="button" class="p-ib" aria-label="Strikethrough" title="Strikethrough" aria-pressed={!!marks.strike} onclick={() => ontoggle("strike")}><Icon name="strikethrough" class="p-i" /></button>
		<button type="button" class="p-ib" aria-label="Code" title="Code" aria-pressed={marks.code} onclick={() => ontoggle("code")}><Icon name="code" class="p-i" /></button>
		<button type="button" class="p-ib" aria-label={marks.link ? "Unlink" : "Link"} title={marks.link ? "Unlink" : "Link"} aria-pressed={marks.link} onclick={onlink}><Icon name={marks.link ? "unlink" : "link"} class="p-i" /></button>
		{#if selectionActions}
			<span class="p-vsep" aria-hidden="true"></span>
			{#if selectionActions.comment}
				<button type="button" class="p-tbtn" data-selection-comment disabled={selectionBusy} onclick={() => onaction("comment")}><Icon name="message-square-plus" class="p-i" />Comment</button>
			{/if}
			{#if selectionActions.quote}
				<button type="button" class="p-tbtn" data-selection-quote disabled={selectionBusy} onclick={() => onaction("quote")}><Icon name="text-quote" class="p-i" />Quote in chat</button>
			{/if}
			{#if selectionActions.ask}
				<button type="button" class="p-tbtn" data-selection-ask disabled={selectionBusy} onclick={() => onaction("ask")}><Icon name="message-circle-question" class="p-i" />Ask</button>
			{/if}
			{#if selectionActions.task}
				<button type="button" class="p-tbtn" data-selection-task disabled={selectionBusy} onclick={() => onaction("task")}><Icon name="circle-dot" class="p-i" />Create issue</button>
			{/if}
			{#if selectionActions.project}
				<button type="button" class="p-tbtn agent" data-selection-project disabled={selectionBusy} onclick={() => onaction("project")}><Icon name="bot" class="p-i" />Start a project</button>
			{/if}
		{/if}
	{/if}
</div>

<style>
	/* Pane's bar sits in the flow; this one is put over the selection in the viewport. */
	.bubble {
		position: fixed;
		z-index: 60;
		transform: translate(-50%, -100%);
	}
	.link {
		all: unset;
		width: 220px;
		height: 24px;
		padding: 0 var(--s2);
		border-radius: var(--r-2);
		box-shadow: inset 0 0 0 1px var(--line);
		font-size: var(--text-sm);
		color: var(--text);
	}
	.link:focus {
		box-shadow: inset 0 0 0 1px var(--accent);
	}
</style>
