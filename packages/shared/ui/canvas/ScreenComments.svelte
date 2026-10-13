<script lang="ts" module>
	/** An answer under a comment: the agent's ("Agent: moving Docs to a pinned row…") or a person's. */
	export interface ScreenCommentReply {
		id: string;
		author: string;
		/** "10 min ago". */
		age: string;
		text: string;
		agent?: boolean;
	}

	/** One comment on a screen of a prototype, numbered as its pin is. */
	export interface ScreenCommentItem {
		id: string;
		n: number;
		author: string;
		age: string;
		text: string;
		agent?: boolean;
		/** Sent with a refine: the round being made works from it. */
		sent?: boolean;
		replies: ScreenCommentReply[];
	}
</script>

<script lang="ts">
	/*
	 * The comments of one screen (or one pin) of a prototype: numbered, with author and age, each with its replies, and
	 * one field under them, "Reply, or comment on <screen>". Beside a screen it is a popover; on a phone a bottom sheet.
	 */
	import Avatar from "../Avatar.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		/** "A · Page", "Comment 1", "New comment". */
		title: string;
		comments: ScreenCommentItem[];
		/** The field's placeholder when it does not reply to one comment: "Reply, or comment on A · Page". */
		placeholder: string;
		draft: string;
		/** The comment the field answers, when "Reply" was pressed on one. */
		replyTo?: { id: string; author: string } | null;
		canEdit?: boolean;
		/** A phone: a sheet along the bottom of the screen instead of a popover. */
		sheet?: boolean;
		/** Where the popover sits (absolute), set by what it hangs off. */
		style?: string;
		/** Put the cursor in the field when it opens (a new pin). */
		autofocus?: boolean;
		/** What it says with no comment yet. */
		empty?: string;
		ondraft: (text: string) => void;
		onsubmit: () => void;
		/** "Reply" on a comment, or null to comment on the screen again. */
		onreply?: (id: string | null) => void;
		onclose: () => void;
	}

	let { title, comments, placeholder, draft, replyTo = null, canEdit = true, sheet = false, style = "", autofocus = false, empty = "No comments yet.", ondraft, onsubmit, onreply, onclose }: Props = $props();

	let input = $state<HTMLInputElement>();
	$effect(() => {
		if (autofocus && input) input.focus();
	});
	$effect(() => {
		if (replyTo && input) input.focus();
	});

	function keys(event: KeyboardEvent) {
		if (event.key === "Enter" && !event.isComposing) {
			event.preventDefault();
			if (draft.trim()) onsubmit();
		} else if (event.key === "Escape") {
			event.stopPropagation();
			if (replyTo && onreply) onreply(null);
			else onclose();
		}
	}
</script>

{#if sheet}
	<button type="button" class="fixed inset-0 z-40 border-none bg-scrim p-0" aria-label="Close comments" onclick={onclose}></button>
{/if}
<div
	role="dialog"
	aria-label={`Comments on ${title}`}
	class={sheet
		? "fixed inset-x-0 bottom-0 z-50 flex max-h-[70vh] flex-col gap-2 rounded-t-panel border border-b-0 border-line-strong bg-surface px-3 pb-[calc(12px+var(--safe-bottom,0px))] pt-2 shadow-overlay"
		: "absolute z-30 flex max-h-[420px] w-[340px] max-w-[calc(100vw-32px)] flex-col gap-2 rounded-panel border border-line-strong bg-surface p-2.5 shadow-overlay"}
	{style}
	data-screen-comments
>
	{#if sheet}<span class="mx-auto h-1 w-10 flex-none rounded-full bg-line-strong" aria-hidden="true"></span>{/if}
	<span class="flex flex-none items-center gap-2 text-small">
		<span class="min-w-0 flex-1 truncate font-semibold text-fg">{title}</span>
		<IconButton label="Close" size={sheet ? 36 : 24} onclick={onclose}><Icon name="close" size={12} /></IconButton>
	</span>
	{#if comments.length}
		<ul class="m-0 flex min-h-0 list-none flex-col gap-2 overflow-y-auto p-0">
			{#each comments as comment (comment.id)}
				<li class="flex flex-col gap-1.5 rounded-control border border-line bg-bg-subtle p-2.5" data-screen-comment={comment.id} data-comment-n={comment.n}>
					<span class="flex min-w-0 items-center gap-2 text-small">
						<span class="grid size-5 flex-none place-items-center rounded-full bg-accent text-small font-semibold text-accent-contrast">{comment.n}</span>
						<Avatar name={comment.agent ? "Agent" : comment.author || "?"} size={20} />
						<b class="truncate font-medium">{comment.agent ? "Agent" : comment.author || "Someone"}</b>
						<span class="flex-none text-fg-muted">{comment.age}</span>
						{#if comment.sent}<span class="ml-auto flex-none text-fg-muted" title="Sent with the last refine">sent</span>{/if}
					</span>
					<span class="whitespace-pre-wrap break-words text-small text-fg">{comment.text}</span>
					{#each comment.replies as reply (reply.id)}
						<span class="flex items-start gap-1.5 pl-7 text-small text-fg-muted" data-comment-reply={reply.id}>
							<Icon name="chat" size={12} class="mt-1 flex-none" />
							<span class="min-w-0 break-words">{reply.agent ? "Agent" : reply.author || "Someone"}: {reply.text}</span>
						</span>
					{/each}
					{#if canEdit && onreply}
						<button type="button" class="self-start border-none bg-transparent p-0 pl-7 text-small text-fg-muted hover:text-fg hover:underline" data-comment-reply-to={comment.id} onclick={() => onreply(comment.id)}>Reply</button>
					{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="m-0 px-1 text-small text-fg-muted">{empty}</p>
	{/if}
	{#if canEdit}
		{#if replyTo && onreply}
			<span class="flex flex-none items-center gap-1.5 px-1 text-small text-fg-muted">Replying to {replyTo.author}<button type="button" class="border-none bg-transparent p-0 text-small text-fg-muted underline hover:text-fg" onclick={() => onreply(null)}>Cancel</button></span>
		{/if}
		<span class="flex h-9 min-w-0 flex-none items-center gap-2 rounded-control border border-line-strong bg-surface px-3 focus-within:border-accent">
			<input
				bind:this={input}
				type="text"
				class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none placeholder:text-fg-muted"
				placeholder={replyTo ? `Reply to ${replyTo.author}` : placeholder}
				aria-label={replyTo ? `Reply to ${replyTo.author}` : placeholder}
				value={draft}
				data-screen-comment-field
				oninput={(event) => ondraft((event.currentTarget as HTMLInputElement).value)}
				onkeydown={keys}
			/>
			<IconButton label="Save comment" size={24} disabled={!draft.trim()} onclick={onsubmit}><Icon name="send" size={12} /></IconButton>
		</span>
	{/if}
</div>
