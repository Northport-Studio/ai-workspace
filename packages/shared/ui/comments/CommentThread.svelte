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
	import Status from "../Status.svelte";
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
<div class="flex min-w-0 flex-col gap-3" data-comment-thread data-resolved={resolved}>
	{#if quote}<blockquote class="m-0 rounded-control bg-bg-subtle px-3 py-2 text-small text-fg-muted">{quote}</blockquote>{/if}
	{#if resolved}<span class="flex items-center gap-1.5 text-small text-fg-muted"><Status tone="ok" label="Resolved" />{resolvedBy ? `by ${resolvedBy}` : ""}</span>{/if}
	{#each comments as c (c.id)}
		<div class="flex gap-2" data-comment={c.id}>
			<Avatar name={c.author} seed={c.author} size={24} />
			<div class="flex min-w-0 flex-1 flex-col gap-0.5">
				<span class="flex items-center gap-1.5 text-small">
					<span class="font-medium text-fg">{c.author}</span>
					<span class="text-fg-muted">{c.when}{c.edited ? ", edited" : ""}</span>
					{#if c.removable && ondelete}<button type="button" class="ml-auto min-h-6 rounded-control border-none bg-transparent px-1.5 text-small text-fg-muted hover:bg-surface-hover hover:text-danger-text" onclick={() => ondelete(c.id)}>Delete</button>{/if}
				</span>
				<p class="m-0 whitespace-pre-wrap break-words text-body text-fg">{c.body}</p>
			</div>
		</div>
	{/each}
	{#if canWrite}
		<form
			class="flex flex-col gap-1.5"
			onsubmit={(event) => {
				event.preventDefault();
				onreply();
			}}
		>
			<TextArea value={draft} rows={2} placeholder={comments.length ? "Answer… (@name to tell someone)" : "Comment… (@name to tell someone)"} oninput={ondraft} onkeydown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && (e.preventDefault(), onreply())} />
			<div class="flex items-center gap-1.5">
				<Button variant="primary" type="submit" size="sm" loading={busy} disabled={!draft.trim()}>{comments.length ? "Answer" : "Comment"}</Button>
				{#if comments.length && onresolve}<Button variant="ghost" size="sm" disabled={busy} onclick={() => onresolve(!resolved)}>{resolved ? "Reopen" : "Resolve"}</Button>{/if}
			</div>
		</form>
	{/if}
</div>
