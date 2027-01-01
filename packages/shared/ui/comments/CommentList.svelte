<script lang="ts">
	/*
	 * Comments in order, each with its author, when, words, attachments and answers. One list for every thread:
	 *
	 * - `thread`: a canvas block's or the spec's thread: avatar, name, when ("edited"), Delete for the reader's own.
	 * - `pins`: a prototype screen's comments, numbered as their pins, in cards with the answers under each, Reply, and
 *   Edit and Delete for the reader's own open comments and answers.
	 * - `review`: a round's comments in rows: "sent with the refine" or used (a round was made from it), Edit and Delete
	 *   for the reader's own open ones. `editor` takes the words' place while one is edited (`editing`).
	 */
	import type { Snippet } from "svelte";
	import Avatar from "../Avatar.svelte";
	import Icon from "../Icon.svelte";
	import { cx } from "../cx.ts";
	import CommentAttachments from "./CommentAttachments.svelte";
	import type { CommentItem } from "./comment-item.ts";

	interface Props {
		comments: CommentItem[];
		variant?: "thread" | "pins" | "review";
		/** "Reply" on a comment (the pins). */
		onreply?: (id: string) => void;
		ondelete?: (id: string) => void;
		onedit?: (id: string) => void;
		/** The comment whose words are being changed: `editor` is drawn in their place. */
		editing?: string | null;
		editor?: Snippet<[CommentItem]>;
		/** A reaction pressed on a comment of a `thread` (it toggles the reader's); with it, each comment offers 👍. */
		onreact?: (id: string, reaction: string) => void;
		/** "Make item" on a comment of a `thread`: an item from its words. */
		onmakeitem?: (id: string) => void;
		class?: string;
	}

	let { comments, variant = "thread", onreply, ondelete, onedit, editing = null, editor, onreact, onmakeitem, class: klass = "" }: Props = $props();
	const reactionsOf = (c: CommentItem) => c.reactions ?? (onreact ? [{ id: "thumbs-up", icon: "thumbs-up" as const, label: "Thumbs up", count: 0 }] : []);

	const who = (c: CommentItem) => (c.agent ? "Agent" : c.author || "Someone");
	const link = "self-start border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) hover:text-fg hover:underline";
	const icon = "grid size-8 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg";
</script>

{#if variant === "thread"}
	<div class={cx("flex min-w-0 flex-col gap-3", klass)} data-comment-list="thread">
		{#each comments as c (c.id)}
			<div class="flex gap-2" data-comment={c.id}>
				<Avatar name={c.author} seed={c.author} size={24} />
				<div class="flex min-w-0 flex-1 flex-col gap-0.5">
					<span class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh)">
						<span class="font-medium text-fg">{c.author}</span>
						<span class="text-(--text-2)">{c.when}{c.edited ? ", edited" : ""}</span>
						{#if c.removable && ondelete}<button type="button" class="ml-auto min-h-6 rounded-(--r-2) border-none bg-transparent px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-danger-text" onclick={() => ondelete(c.id)}>Delete</button>{/if}
					</span>
					{#if editing === c.id && editor}{@render editor(c)}{:else if c.text}<p class="m-0 whitespace-pre-wrap break-words text-(length:--text-md)/(--lh) text-fg">{c.text}</p>{/if}
					{#if c.attachments.length}<div class="pt-1"><CommentAttachments items={c.attachments} /></div>{/if}
					{#if reactionsOf(c).length || onmakeitem}
						<div class="p-comment-actions" data-comment-actions>
							{#each reactionsOf(c) as r (r.id)}
								<button
									type="button"
									class={["p-react", r.mine && "on"]}
									aria-pressed={!!r.mine}
									aria-label="{r.label}{r.count ? `, ${r.count}` : ''}"
									disabled={!onreact}
									data-comment-react={r.id}
									onclick={() => onreact?.(c.id, r.id)}><Icon name={r.icon} class="p-i sm" />{#if r.count}{r.count}{/if}</button
								>
							{/each}
							{#if onmakeitem}<button type="button" class="p-tbtn" data-comment-make-item onclick={() => onmakeitem(c.id)}><Icon name="circle-dot" class="p-i sm" />Make item</button>{/if}
						</div>
					{/if}
				</div>
			</div>
		{/each}
	</div>
{:else if variant === "pins"}
	<ul class={cx("m-0 flex min-h-0 list-none flex-col gap-2 overflow-y-auto p-0", klass)} data-comment-list="pins">
		{#each comments as comment (comment.id)}
			<li class="flex flex-col gap-1.5 rounded-(--r-2) border border-line bg-bg-subtle p-2.5" data-screen-comment={comment.id} data-comment-n={comment.pin} data-comment-state={comment.state}>
				<span class="flex min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh)">
					{#if comment.pin !== undefined}<span class="grid size-5 flex-none place-items-center rounded-full bg-accent text-(length:--text-sm)/(--lh) font-semibold text-accent-contrast">{comment.pin}</span>{/if}
					<Avatar name={comment.agent ? "Agent" : comment.author || "?"} size={20} />
					<b class="truncate font-medium">{who(comment)}</b>
					<span class="flex-none text-(--text-2)">{comment.when}</span>
					{#if comment.state === "sent"}<span class="ml-auto flex-none text-(--text-2)" title="Sent with the last refine">sent</span>{/if}
				</span>
				{#if editing === comment.id && editor}
					{@render editor(comment)}
				{:else if comment.text}<span class="whitespace-pre-wrap break-words text-(length:--text-sm)/(--lh) text-fg" data-screen-comment-text>{comment.text}</span>{/if}
				{#if comment.attachments.length}<CommentAttachments items={comment.attachments} />{/if}
				{#each comment.replies as reply (reply.id)}
					<span class="flex items-start gap-1.5 pl-7 text-(length:--text-sm)/(--lh) text-(--text-2)" data-comment-reply={reply.id}>
						<Icon name="message-square" size={12} class="mt-1 flex-none" />
						<span class="flex min-w-0 flex-1 flex-col gap-1">
							{#if editing === reply.id && editor}{@render editor(reply)}{:else}<span class="min-w-0 break-words">{who(reply)}: {reply.text}</span>{/if}
							{#if reply.attachments.length}<CommentAttachments items={reply.attachments} />{/if}
							{#if editing !== reply.id && (reply.editable || reply.removable)}<span class="flex items-center gap-3">{@render own(reply, "reply")}</span>{/if}
						</span>
					</span>
				{/each}
				{#if onreply || (editing !== comment.id && (comment.editable || comment.removable))}
					<span class="flex items-center gap-3 pl-7">
						{#if onreply}<button type="button" class={link} data-comment-reply-to={comment.id} onclick={() => onreply(comment.id)}>Reply</button>{/if}
						{#if editing !== comment.id}{@render own(comment, "comment")}{/if}
					</span>
				{/if}
			</li>
		{/each}
	</ul>
{:else}
	<ul class={cx("m-0 flex min-w-0 list-none flex-col p-0", klass)} data-comment-list="review">
		{#each comments as comment (comment.id)}
			{@const past = comment.state === "used"}
			<li class="flex min-w-0 flex-col gap-1 border-t border-line py-2.5 first:border-t-0" data-prototype-comment={comment.id} data-comment-state={comment.state}>
				<div class="flex min-h-7 min-w-0 items-center gap-2">
					{#if past}<Icon name="history" size={14} class="flex-none text-(--text-2)" />{/if}
					<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{who(comment)}, {comment.when}{comment.state === "sent" ? ", sent with the refine" : ""}</span>
					<span class="min-w-0 flex-1"></span>
					{#if editing !== comment.id}
						{#if comment.editable && onedit}<button type="button" class={icon} aria-label="Edit this comment" title="Edit" data-prototype-comment-edit onclick={() => onedit(comment.id)}><Icon name="pencil" size={16} /></button>{/if}
						{#if comment.removable && ondelete}<button type="button" class={icon} aria-label="Delete this comment" title="Delete" data-prototype-comment-delete onclick={() => ondelete(comment.id)}><Icon name="trash-2" size={16} /></button>{/if}
					{/if}
				</div>
				{#if editing === comment.id && editor}
					{@render editor(comment)}
				{:else}
					<p class={cx("m-0 min-w-0 whitespace-pre-wrap break-words text-(length:--text-sm)/(--lh)", past ? "text-(--text-2)" : "text-fg")} data-prototype-comment-text>{comment.text}</p>
				{/if}
				{#if comment.attachments.length}<CommentAttachments items={comment.attachments} />{/if}
			</li>
		{/each}
	</ul>
{/if}

{#snippet own(c: CommentItem, what: string)}
	{#if c.editable && onedit}<button type="button" class={link} aria-label="Edit this {what}" data-comment-edit={c.id} onclick={() => onedit(c.id)}>Edit</button>{/if}
	{#if c.removable && ondelete}<button type="button" class={cx(link, "hover:text-danger-text")} aria-label="Delete this {what}" data-comment-delete={c.id} onclick={() => ondelete(c.id)}>Delete</button>{/if}
{/snippet}
