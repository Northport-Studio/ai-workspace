<script lang="ts" module>
	export interface CommentItem {
		id: string;
		author: string;
		/** Already in words: "2m ago". */
		when: string;
		body: string;
		edited?: boolean;
		/** The caller wrote it (or may moderate it): it can be deleted. */
		removable?: boolean;
	}
</script>

<script lang="ts">
	import Avatar from "../Avatar.svelte";
	import Button from "../Button.svelte";
	import Pill from "../Pill.svelte";
	import TextArea from "../TextArea.svelte";

	interface Props {
		comments: CommentItem[];
		/** The passage it is about, for a comment on text. */
		quote?: string;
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
	}

	let { comments, quote, resolved = false, resolvedBy, canWrite = false, draft, busy = false, ondraft, onreply, onresolve, ondelete }: Props = $props();
</script>

<!-- One comment thread: what was said, in order, and an answer box. -->
<div class="flex min-w-0 flex-col gap-[10px]" data-comment-thread data-resolved={resolved}>
	{#if quote}<blockquote class="m-0 border-l-2 border-accent pl-[9px] text-small italic text-fg-muted">{quote}</blockquote>{/if}
	{#if resolved}<span class="flex items-center gap-[6px] text-small text-fg-muted"><Pill tone="green">resolved</Pill>{resolvedBy ? `by ${resolvedBy}` : ""}</span>{/if}
	{#each comments as c (c.id)}
		<div class="flex gap-[8px]" data-comment={c.id}>
			<Avatar name={c.author} seed={c.author} size={22} />
			<div class="flex min-w-0 flex-1 flex-col gap-[2px]">
				<span class="flex items-baseline gap-[6px] text-small">
					<span class="font-medium text-fg">{c.author}</span>
					<span class="text-fg-muted">{c.when}{c.edited ? " · edited" : ""}</span>
					{#if c.removable && ondelete}<button type="button" class="ml-auto border-none bg-transparent p-0 text-small text-fg-muted hover:text-danger-text" onclick={() => ondelete(c.id)}>Delete</button>{/if}
				</span>
				<p class="m-0 whitespace-pre-wrap break-words text-small text-fg">{c.body}</p>
			</div>
		</div>
	{/each}
	{#if canWrite}
		<form
			class="flex flex-col gap-[6px]"
			onsubmit={(event) => {
				event.preventDefault();
				onreply();
			}}
		>
			<TextArea value={draft} rows={2} placeholder={comments.length ? "Answer… (@name to tell someone)" : "Comment… (@name to tell someone)"} oninput={ondraft} onkeydown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && (e.preventDefault(), onreply())} />
			<div class="flex items-center gap-[6px]">
				<Button variant="primary" type="submit" size="sm" loading={busy} disabled={!draft.trim()}>{comments.length ? "Answer" : "Comment"}</Button>
				{#if comments.length && onresolve}<Button variant="ghost" size="sm" disabled={busy} onclick={() => onresolve(!resolved)}>{resolved ? "Reopen" : "Resolve"}</Button>{/if}
			</div>
		</form>
	{/if}
</div>
