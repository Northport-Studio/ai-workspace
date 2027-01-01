<script lang="ts">
	import Button from "../Button.svelte";
	import Status from "../Status.svelte";
	import Composer from "../app/Composer.svelte";
	import { cx } from "../cx.ts";
	import type { CommentItem, CommentMention } from "./comment-item.ts";

	/*
	 * A comment thread on one line of a diff, hung under the line (the Changes tab): who wrote it and on which line, what
	 * was said, then Send to the agent, Answer and Resolve. With no comments yet it is the box a new one is written in.
	 * Outdated: its line is no longer in the diff, so it shows the line as it read.
	 */
	interface Props {
		/** "Alex Kim on line 43", or "Comment on line 43" for a new one. */
		title: string;
		/** Oldest first; empty while a new thread is written. */
		comments: CommentItem[];
		resolved?: boolean;
		/** Its line is gone from the diff: `quote` is the line as it read. */
		outdated?: boolean;
		quote?: string;
		/** The caller may answer, resolve and reopen (not a viewer). */
		canWrite?: boolean;
		/** The project's agent, for "Send to <agent>"; without `onsend` there is no such button. */
		agent?: string;
		onsend?: () => void;
		sending?: boolean;
		/** "Sent to Claude Code 2m ago": it went to the agent (Send to <agent> then reads Send again). */
		sent?: string;
		/** "Resolved by Claude Code": who resolved it, in place of the plain "Resolved". */
		resolvedLabel?: string;
		onresolve?: (resolved: boolean) => void;
		/** The answer box is open (a new thread's always is). */
		replying?: boolean;
		onreplying?: (open: boolean) => void;
		draft: string;
		busy?: boolean;
		ondraft: (text: string) => void;
		/** Sends what is in the answer box: an answer, or the first comment. */
		onreply: () => void;
		ondelete?: (id: string) => void;
		mentions?: CommentMention[];
	}

	let { title, comments, resolved = false, outdated = false, quote, canWrite = false, agent, onsend, sending = false, sent, resolvedLabel, onresolve, replying = false, onreplying, draft, busy = false, ondraft, onreply, ondelete, mentions = [] }: Props = $props();
	const fresh = $derived(comments.length === 0);
	const boxOpen = $derived(canWrite && (fresh || replying));
</script>

<div class={cx("my-1 mb-2 ml-[52px] mr-3 flex min-w-0 flex-col gap-2 p-card p-3 font-sans text-(length:--text-md)/(--lh) text-fg max-sm:ml-3", resolved && "text-(--text-2)")} data-diff-thread data-resolved={resolved || undefined} data-outdated={outdated || undefined}>
	<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
		<b class="min-w-0 text-(length:--text-sm)/(--lh) font-bold">{title}</b>
		{#if outdated}<span class="rounded-(--r-2) bg-bg-subtle px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">Outdated</span>{/if}
		{#if resolved}<Status tone="ok" label={resolvedLabel ?? "Resolved"} />{/if}
		{#if sent && !resolved}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-diff-thread-sent>{sent}</span>{/if}
	</div>
	{#if outdated && quote}<code class="block min-w-0 truncate rounded-(--r-2) bg-bg-subtle px-2 py-1 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" title={quote}>{quote}</code>{/if}
	{#each comments as comment, i (comment.id)}
		<div class="group flex min-w-0 flex-col gap-0.5" data-diff-comment-item>
			{#if i > 0}<span class="text-(length:--text-sm)/(--lh)"><b class="font-bold">{comment.author}</b> <span class="text-(--text-2)">{comment.when}</span></span>{/if}
			<p class="m-0 whitespace-pre-wrap break-words text-(length:--text-sm)/(--lh)">{comment.text}{#if comment.edited}<span class="text-(--text-2)"> (edited)</span>{/if}</p>
			<!-- Your own comment can go: shown on hover, reached with Tab. -->
			{#if comment.removable && ondelete && canWrite}<button type="button" class="cursor-pointer self-start border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 opacity-0 hover:text-fg focus-visible:opacity-100 group-hover:opacity-100" aria-label={`Delete ${comment.author}'s comment`} onclick={() => ondelete(comment.id)}>Delete</button>{/if}
		</div>
	{/each}
	{#if boxOpen}
		<Composer variant="comment" value={draft} placeholder={fresh ? "Comment on this line… (@name to tell someone)" : "Answer… (@name to tell someone)"} oninput={ondraft} onsend={onreply} oncancel={() => onreplying?.(false)} people={mentions}>
			{#snippet actions()}
				<div class="flex items-center gap-1.5">
					<Button variant="primary" size="sm" loading={busy} disabled={!draft.trim()} onclick={onreply}>{fresh ? "Comment" : "Answer"}</Button>
					<Button variant="ghost" size="sm" disabled={busy} onclick={() => onreplying?.(false)}>Cancel</Button>
				</div>
			{/snippet}
		</Composer>
	{:else if !fresh}
		<div class="flex flex-wrap items-center gap-2">
			{#if onsend && agent && !resolved}<Button size="sm" variant="secondary" loading={sending} onclick={onsend}>{sent ? "Send again" : `Send to ${agent}`}</Button>{/if}
			{#if canWrite}
				<Button size="sm" variant="ghost" onclick={() => onreplying?.(true)}>Answer</Button>
				{#if onresolve}<Button size="sm" variant="ghost" disabled={busy} onclick={() => onresolve(!resolved)}>{resolved ? "Reopen" : "Resolve"}</Button>{/if}
			{/if}
		</div>
	{/if}
</div>
