<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Status from "../Status.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuDivider from "../controls/MenuDivider.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import type { ComposerAttachFind } from "../app/composer/ComposerAttachMenu.svelte";
	import type { ComposerCommand } from "../app/composer-assist.ts";
	import type { PasteTextRule } from "../app/composer/pasted-text.svelte.ts";
	import CommentComposer from "./CommentComposer.svelte";
	import CommentList from "./CommentList.svelte";
	import type { CommentAttachmentChip, CommentItem, CommentMention } from "./comment-item.ts";

	interface Props {
		comments: CommentItem[];
		/** The passage it is about, for a comment on text. */
		quote?: string;
		/** Where in the object it is, in words ("Lines 12–14", "B4", "Point on the canvas"); none for the whole object. */
		place?: string;
		/** Pressing the place goes to it (scrolls to the lines, selects the cell). */
		onplace?: () => void;
		resolved?: boolean;
		/** Who resolved it, when it is resolved. */
		resolvedBy?: string;
		/** The caller may answer, resolve and reopen (not a viewer). */
		canWrite?: boolean;
		draft: string;
		busy?: boolean;
		ondraft: (text: string) => void;
		onreply: () => void;
		onresolve?: (resolved: boolean) => void;
		ondelete?: (id: string) => void;
		/** Esc in the answer box. */
		oncancel?: () => void;
		/** People `@` offers. */
		mentions?: CommentMention[];
		/** What the answer being written has attached; with `onfiles` it can attach files. */
		attachments?: CommentAttachmentChip[];
		onfiles?: (files: File[]) => void;
		/** Long pasted text becomes a file given to `onfiles` (`Composer`'s `pasteText`). */
		pasteText?: PasteTextRule | null;
		accepts?: (types: readonly string[]) => boolean;
		ondropdata?: (data: DataTransfer) => void;
		onremoveattachment?: (id: string) => void;
		onretryattachment?: (id: string) => void;
		attachFind?: ComposerAttachFind | null;
		/** "A screenshot" in the paperclip's menu. */
		onscreenshot?: () => void;
		/** "From Files": attach files of the project with the Files picker. */
		onfromfiles?: () => void;
		/** What `/` offers in the answer box. */
		commands?: ComposerCommand[];
		/** The thread's ⋯ menu: "Copy link to thread". */
		oncopylink?: () => void;
		/** The ⋯ menu's and each comment's "Make item": an item from the thread (or from comment `id`). */
		onmakeitem?: (id: string | null) => void;
		/** The ⋯ menu's "Mute thread": no more notifications from it; `muted` turns it into "Unmute". */
		onmute?: (muted: boolean) => void;
		muted?: boolean;
		/** A reaction pressed on a comment (Pane's `.p-react`). */
		onreact?: (id: string, reaction: string) => void;
	}

	let {
		comments,
		quote,
		place,
		onplace,
		resolved = false,
		resolvedBy,
		canWrite = false,
		draft,
		busy = false,
		ondraft,
		onreply,
		onresolve,
		ondelete,
		oncancel,
		mentions = [],
		attachments = [],
		onfiles,
		pasteText = null,
		accepts,
		ondropdata,
		onremoveattachment,
		onretryattachment,
		attachFind = null,
		onscreenshot,
		onfromfiles,
		commands = [],
		oncopylink,
		onmakeitem,
		onmute,
		muted = false,
		onreact,
	}: Props = $props();

	// ui-state: the ⋯ button and whether its menu is open.
	let menuAnchor = $state<HTMLButtonElement | null>(null);
	// ui-state: whether the ⋯ menu is open.
	let menuOpen = $state(false);
	const hasMenu = $derived(!!(oncopylink || onmakeitem || onmute || (onresolve && canWrite && comments.length)));
	const pick = (fn: () => void) => () => {
		menuOpen = false;
		fn();
	};
</script>

<!-- One comment thread: where it is, what was said, in order, and an answer box. -->
<div class="flex min-w-0 flex-col gap-3" data-comment-thread data-resolved={resolved}>
	{#if place || hasMenu}
		<div class="flex min-h-6 items-center gap-1">
			{#if place && onplace}
				<button type="button" class="flex w-fit items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2) hover:text-fg" data-comment-place onclick={onplace}><Icon name="map-pin" size={13} />{place}</button>
			{:else if place}
				<span class="flex items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)" data-comment-place><Icon name="map-pin" size={13} />{place}</span>
			{/if}
			{#if hasMenu}
				<button
					bind:this={menuAnchor}
					type="button"
					class="p-ib sm p-ml-auto"
					aria-label="Thread options"
					aria-haspopup="menu"
					aria-expanded={menuOpen}
					data-comment-thread-menu
					onclick={() => (menuOpen = !menuOpen)}><Icon name="ellipsis" class="p-i" /></button
				>
			{/if}
		</div>
	{/if}
	{#if menuOpen}
		<Menu anchor={menuAnchor} placement="bottom-end" label="Thread options" onclose={() => (menuOpen = false)}>
			{#if oncopylink}<MenuItem icon="link" onselect={pick(oncopylink)}>Copy link to thread</MenuItem>{/if}
			{#if onmakeitem}<MenuItem icon="circle-dot" onselect={pick(() => onmakeitem(null))}>Make item</MenuItem>{/if}
			{#if onmute}<MenuItem icon={muted ? "bell" : "bell-off"} onselect={pick(() => onmute(!muted))}>{muted ? "Unmute thread" : "Mute thread"}</MenuItem>{/if}
			{#if onresolve && canWrite && comments.length}
				{#if oncopylink || onmakeitem || onmute}<MenuDivider />{/if}
				<MenuItem icon={resolved ? "rotate-ccw" : "check-check"} onselect={pick(() => onresolve(!resolved))}>{resolved ? "Reopen thread" : "Resolve thread"}</MenuItem>
			{/if}
		</Menu>
	{/if}
	{#if quote}<blockquote class="p-comment-quote m-0">{quote}</blockquote>{/if}
	{#if resolved}<span class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><Status tone="ok" label="Resolved" />{resolvedBy ? `by ${resolvedBy}` : ""}</span>{/if}
	{#if comments.length}<CommentList {comments} {ondelete} {onreact} onmakeitem={onmakeitem ? (id) => onmakeitem(id) : undefined} />{/if}
	{#if canWrite}
		<CommentComposer
			{draft}
			sendLabel={comments.length ? "Answer" : "Comment"}
			placeholder={comments.length ? "Answer… (@name to tell someone)" : "Comment… (@name to tell someone)"}
			{busy}
			{ondraft}
			onsend={onreply}
			{oncancel}
			{mentions}
			{attachments}
			{onfiles}
			{onfromfiles}
			{pasteText}
			{accepts}
			{ondropdata}
			{onremoveattachment}
			{onretryattachment}
			{attachFind}
			{commands}
			{onscreenshot}
		>
			{#snippet extra()}
				{#if comments.length && onresolve}<Button variant="ghost" size="sm" disabled={busy} onclick={() => onresolve(!resolved)} data-comment-resolve>{resolved ? "Reopen" : "Resolve"}</Button>{/if}
			{/snippet}
		</CommentComposer>
	{/if}
</div>
