<!--
	A round's comments (A46), as they were written: each with its number (the one on its pin), the screen it is on (a
	press shows it there), the words and answers, Resolve, and Make item. The box at the foot comments on the whole
	screen looked at. Stateless: `ProtoReview` holds the threads and the drafts.
-->
<script lang="ts">
	import { timeAgo } from "@yard/shared";
	import { Avatar, CommentComposer, EmptyState, Icon, IconButton } from "@yard/shared/ui";
	import { WHOLE, type ProtoNote } from "./proto-review.svelte.ts";

	interface Props {
		notes: readonly ProtoNote[];
		/** What the screen looked at is called: what the box at the foot comments on. */
		screen: string | null;
		/** Comments are taken; a prototype made before bundles takes none. */
		enabled?: boolean;
		focused?: string | null;
		drafts: Readonly<Record<string, string>>;
		/** `start:new:whole`, `reply:<id>`, `resolve:<id>` while one is sent. */
		busy?: string | null;
		error?: string | null;
		showResolved?: boolean;
		resolvedCount?: number;
		/** Items made from comments, by thread. */
		made?: Readonly<Record<string, { key: string; href: string }>>;
		/** The thread an item is being made of. */
		making?: string | null;
		ongo?: (threadId: string) => void;
		ondraft?: (key: string, text: string) => void;
		oncomment?: () => void;
		onreply?: (threadId: string) => void;
		onresolve?: (threadId: string, resolved: boolean) => void;
		onmakeitem?: (threadId: string) => void;
		onshowresolved?: (on: boolean) => void;
	}

	let { notes, screen, enabled = true, focused = null, drafts, busy = null, error = null, showResolved = false, resolvedCount = 0, made = {}, making = null, ongo, ondraft, oncomment, onreply, onresolve, onmakeitem, onshowresolved }: Props = $props();

	let list = $state<HTMLElement>(); // ui-state: the list's element, to scroll a comment into sight
	// A pin pressed on the stage brings its comment into sight, moving only the list.
	$effect(() => {
		const row = focused ? list?.querySelector<HTMLElement>(`[data-proto-note="${CSS.escape(focused)}"]`) : null;
		if (row && list) {
			const top = row.offsetTop - list.offsetTop;
			if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = Math.max(0, top - 8);
		}
	});
</script>

<section class="comments" aria-label="Comments" data-proto-comments>
	{#if !enabled}
		<p class="p-c3 quiet">This prototype is of an older kind and takes no comments. Ask an agent for a new one to review it here.</p>
	{:else}
		<ol class="list" bind:this={list}>
			{#each notes as note (note.thread.id)}
				{@const id = note.thread.id}
				<li class="note" class:is-focus={focused === id} class:is-resolved={note.thread.resolved} data-proto-note={id}>
					<div class="head">
						<button type="button" class="where" title="Show it on the screen" onclick={() => ongo?.(id)} data-proto-go>
							<span class="num" class:pin={!!note.area}>{note.n}</span>
							<span class="p-ell">{note.itemName ?? "The round"}</span>
						</button>
						{#if made[id]}<a class="p-badge outline" href={made[id]!.href}>{made[id]!.key}</a>
						{:else if !note.thread.resolved}<IconButton label="Make item" size={24} disabled={making === id} onclick={() => onmakeitem?.(id)} data-proto-make-item><Icon name="list-todo" size="sm" /></IconButton>{/if}
						<IconButton label={note.thread.resolved ? "Reopen" : "Resolve"} size={24} disabled={busy === `resolve:${id}`} onclick={() => onresolve?.(id, !note.thread.resolved)}><Icon name={note.thread.resolved ? "rotate-ccw" : "check"} size="sm" /></IconButton>
					</div>
					{#each note.thread.comments.filter((c) => !c.deleted) as c (c.id)}
						<div class="said">
							<Avatar name={c.author?.name ?? "Someone"} size={20} />
							<div class="words">
								<div><b>{c.author?.name ?? "Someone"}</b> <span class="p-c3">{c.createdAt ? timeAgo(c.createdAt) : ""}</span></div>
								<div class="body">{c.body}</div>
							</div>
						</div>
					{/each}
					{#if focused === id && !note.thread.resolved}
						<div data-proto-reply><CommentComposer draft={drafts[id] ?? ""} sendLabel="Reply" placeholder="Reply, @ to ask an agent" busy={busy === `reply:${id}`} ondraft={(text) => ondraft?.(id, text)} onsend={() => onreply?.(id)} /></div>
					{/if}
				</li>
			{:else}
				<li class="empty"><EmptyState title="No comments on this round" icon="message-square">Press Comment (C), then click the screen or drag over the part you mean.</EmptyState></li>
			{/each}
			{#if resolvedCount}
				<li class="resolved"><button type="button" class="p-tbtn" aria-pressed={showResolved} onclick={() => onshowresolved?.(!showResolved)}>{showResolved ? "Hide" : "Show"} {resolvedCount} resolved</button></li>
			{/if}
		</ol>
		{#if error}<div class="p-alert danger error" role="alert">{error}</div>{/if}
		{#if screen}
			<div class="foot" data-proto-composer>
				<CommentComposer draft={drafts[WHOLE] ?? ""} sendLabel="Comment" placeholder="Comment on {screen}" busy={busy === `start:${WHOLE}`} ondraft={(text) => ondraft?.(WHOLE, text)} onsend={() => oncomment?.()} />
			</div>
		{/if}
	{/if}
</section>

<style>
	.comments {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-height: 0;
	}
	.quiet {
		margin: 0;
		padding: 12px 14px;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		overflow: auto;
		flex: 1;
		min-height: 0;
	}
	.note {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 14px 12px;
		border-bottom: 1px solid var(--line);
	}
	.note.is-focus {
		background: var(--select-soft);
	}
	.note.is-resolved {
		opacity: 0.6;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.where {
		display: flex;
		align-items: center;
		gap: 8px;
		flex: 1;
		min-width: 0;
		padding: 0;
		border: 0;
		background: none;
		color: var(--text-2);
		text-align: left;
		cursor: pointer;
	}
	.where:hover {
		color: var(--text);
	}
	.num {
		flex: none;
		min-width: 20px;
		height: 20px;
		padding: 0 5px;
		border-radius: 999px;
		background: var(--sunken);
		color: var(--text-2);
		font-size: var(--text-xs); /* tokens-allow: a pin's number */
		font-weight: 600;
		line-height: 20px;
		text-align: center;
	}
	.num.pin {
		background: var(--accent);
		color: var(--on-accent);
	}
	.said {
		display: flex;
		gap: 8px;
		min-width: 0;
	}
	.words {
		min-width: 0;
		flex: 1;
	}
	.body {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.empty,
	.resolved {
		padding: 12px 14px;
	}
	.error {
		margin: 8px 14px;
	}
	.foot {
		flex: none;
		padding: 10px 14px;
		border-top: 1px solid var(--line);
	}
	@media (max-width: 640px) {
		.list {
			overflow: visible;
		}
	}
</style>
