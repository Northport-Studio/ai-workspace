<script lang="ts">
	import { cx, portal } from "@yard/shared/ui";
	import type { SelectionActions } from "./selection-actions.ts";

	interface Props {
		/** Where it goes (viewport px): over the selection. */
		bubble: { left: number; top: number };
		marks: { bold: boolean; italic: boolean; code: boolean; link: boolean };
		/** The link field is open in place of the buttons. */
		linkOpen: boolean;
		linkValue: string;
		selectionActions: SelectionActions | null;
		/** A selection action is making its thing: its buttons wait. */
		selectionBusy: boolean;
		/** The toolbar's element: focus moving into it is not leaving the editor. */
		menu?: HTMLDivElement;
		ontoggle: (mark: "bold" | "italic" | "code") => void;
		onlink: () => void;
		onlinkinput: (value: string) => void;
		onlinkkey: (event: KeyboardEvent) => void;
		onlinkblur: () => void;
		onapplylink: () => void;
		onaction: (kind: "comment" | "quote" | "task" | "project") => void;
	}

	let { bubble, marks, linkOpen, linkValue, selectionActions, selectionBusy, menu = $bindable(), ontoggle, onlink, onlinkinput, onlinkkey, onlinkblur, onapplylink, onaction }: Props = $props();

	const BUTTON = "h-8 rounded-(--r-2) border-none px-[8px] text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)";
</script>

<!-- The editor keeps focus (and its selection) while the menu is pressed. -->
<div
	bind:this={menu}
	use:portal
	role="toolbar"
	aria-label="Text formatting"
	tabindex="-1"
	data-nodrag="1"
	class="fixed z-[60] flex -translate-x-1/2 -translate-y-full items-center gap-[2px] whitespace-nowrap rounded-(--r-3) border border-line-strong bg-(--panel) p-[3px] shadow-overlay"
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
			class="w-[220px] rounded-(--r-2) border border-line-strong bg-bg px-[8px] py-[4px] text-(length:--text-sm)/(--lh) text-fg outline-none focus:border-accent-text"
			oninput={(event) => onlinkinput(event.currentTarget.value)}
			onkeydown={onlinkkey}
			onblur={onlinkblur}
		/>
		<button type="button" class={cx(BUTTON, "bg-(--press)")} onclick={onapplylink}>Add</button>
	{:else}
		<button type="button" aria-pressed={marks.bold} class={cx(BUTTON, "font-semibold", marks.bold ? "bg-(--press)" : "bg-transparent")} onclick={() => ontoggle("bold")}>Bold</button>
		<button type="button" aria-pressed={marks.italic} class={cx(BUTTON, "italic", marks.italic ? "bg-(--press)" : "bg-transparent")} onclick={() => ontoggle("italic")}>Italic</button>
		<button type="button" aria-pressed={marks.code} class={cx(BUTTON, "font-mono", marks.code ? "bg-(--press)" : "bg-transparent")} onclick={() => ontoggle("code")}>Code</button>
		<button type="button" aria-pressed={marks.link} class={cx(BUTTON, marks.link ? "bg-(--press)" : "bg-transparent")} onclick={onlink}>{marks.link ? "Unlink" : "Link"}</button>
		{#if selectionActions}
			<span aria-hidden="true" class="mx-[2px] h-5 w-px bg-line"></span>
			{#if selectionActions.comment}
				<button type="button" data-selection-comment class={cx(BUTTON, "bg-transparent")} disabled={selectionBusy} onclick={() => onaction("comment")}>Comment</button>
			{/if}
			{#if selectionActions.quote}
				<button type="button" data-selection-quote class={cx(BUTTON, "bg-transparent")} disabled={selectionBusy} onclick={() => onaction("quote")}>Quote in chat</button>
			{/if}
			{#if selectionActions.task}
				<button type="button" data-selection-task class={cx(BUTTON, "bg-transparent")} disabled={selectionBusy} onclick={() => onaction("task")}>Task</button>
			{/if}
			{#if selectionActions.project}
				<button type="button" data-selection-project class={cx(BUTTON, "bg-transparent")} disabled={selectionBusy} onclick={() => onaction("project")}>Start a project</button>
			{/if}
		{/if}
	{/if}
</div>
