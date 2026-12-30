<!--
	A round's comments (A46): in time order, each with its moment (a chip that moves the playhead there) or its pin's
	number, the words and replies, Resolve, and a box to pick it for pins → items. The composer at the foot comments
	at the playhead ("Comment at 0:12"); Pin drops one on the screen. Stateless: `ProtoReview` holds the threads, the
	drafts and the picks.
-->
<script lang="ts">
	import { Avatar, Button, Checkbox, EmptyState, Icon } from "@yard/shared/ui";
	import type { ProtoNote } from "./proto-review.svelte.ts";
	import { clock } from "./prototypes-list.svelte.ts";

	interface Props {
		notes: readonly ProtoNote[];
		/** The playhead, in ms: what the composer comments at. */
		t: number;
		round: number | null;
		/** Comments are taken (a bundle); a canvas block's prototype is not. */
		enabled?: boolean;
		focused?: string | null;
		drafts: Readonly<Record<string, string>>;
		/** `start:new:time`, `reply:<id>`, `resolve:<id>` while one is sent. */
		busy?: string | null;
		error?: string | null;
		showResolved?: boolean;
		resolvedCount?: number;
		picked?: readonly string[];
		/** Items made from comments, by thread: a link on the comment. */
		made?: Readonly<Record<string, { key: string; href: string }>>;
		/** Making items of the picked ones. */
		making?: boolean;
		pinning?: boolean;
		ongo?: (threadId: string) => void;
		ondraft?: (key: string, text: string) => void;
		oncomment?: () => void;
		onreply?: (threadId: string) => void;
		onresolve?: (threadId: string, resolved: boolean) => void;
		onpick?: (threadId: string) => void;
		onpickall?: (on: boolean) => void;
		onmakeitems?: () => void;
		onshowresolved?: (on: boolean) => void;
		onpin?: (on: boolean) => void;
	}

	let {
		notes,
		t,
		round,
		enabled = true,
		focused = null,
		drafts,
		busy = null,
		error = null,
		showResolved = false,
		resolvedCount = 0,
		picked = [],
		made = {},
		making = false,
		pinning = false,
		ongo,
		ondraft,
		oncomment,
		onreply,
		onresolve,
		onpick,
		onpickall,
		onmakeitems,
		onshowresolved,
		onpin,
	}: Props = $props();

	const open = $derived(notes.filter((n) => !n.thread.resolved));
	const allPicked = $derived(open.length > 0 && open.every((n) => picked.includes(n.thread.id)));
	const draft = $derived(drafts["new:time"] ?? "");

	function send(e: KeyboardEvent, go: () => void) {
		if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			go();
		}
	}
</script>

<section class="p-thread proto-comments" aria-label="Comments" data-proto-comments>
	<header class="p-thread-head">
		<Icon name="message-square" size="sm" />
		<span>Comments{round ? ` · round ${round}` : ""}</span>
		<span class="p-c3">{open.length}</span>
		<span class="grow"></span>
		{#if resolvedCount}
			<button type="button" class="p-tbtn" aria-pressed={showResolved} onclick={() => onshowresolved?.(!showResolved)}>{showResolved ? "Hide" : "Show"} {resolvedCount} resolved</button>
		{/if}
	</header>

	{#if !enabled}
		<p class="p-c3 note">This prototype is still a block of the canvas: it takes comments once its project is moved to bundles.</p>
	{:else}
		{#if open.length}
			<div class="picks">
				<Checkbox checked={allPicked} mixed={!allPicked && picked.length > 0} label="Pick every comment" onchange={(on) => onpickall?.(on)} />
				<span class="p-c3">{picked.length ? `${picked.length} picked` : "Pick comments to make items"}</span>
				<span class="grow"></span>
				<Button size="sm" icon="list-todo" disabled={!picked.length} loading={making} onclick={() => onmakeitems?.()} data-proto-make-items>Make {picked.length > 1 ? `${picked.length} items` : "item"}</Button>
			</div>
		{/if}
		<ol class="list">
			{#each notes as note (note.thread.id)}
				{@const id = note.thread.id}
				<li class="note-row" class:is-focus={focused === id} class:is-resolved={note.thread.resolved} data-proto-note={id}>
					<div class="row-head">
						{#if !note.thread.resolved}<Checkbox checked={picked.includes(id)} label="Pick comment {note.n}" onchange={() => onpick?.(id)} />{/if}
						<span class="p-badge {note.kind === 'pin' ? 'accent' : 'outline'} num" title={note.kind === "pin" ? "A pin on the screen" : "A moment of the round"}>{#if note.kind === "pin"}<Icon name="map-pin" size="xs" />{/if}{note.n}</span>
						{#if note.at !== null}
							<button type="button" class="p-badge outline time" title="Play from here" onclick={() => ongo?.(id)} data-proto-time>{clock(note.at * 1000)}</button>
						{/if}
						{#if made[id]}<a class="p-badge outline" href={made[id]!.href}>{made[id]!.key}</a>{/if}
						<span class="grow"></span>
						<button type="button" class="p-ib sm" aria-label={note.thread.resolved ? "Reopen" : "Resolve"} title={note.thread.resolved ? "Reopen" : "Resolve"} disabled={busy === `resolve:${id}`} onclick={() => onresolve?.(id, !note.thread.resolved)}>
							<Icon name={note.thread.resolved ? "rotate-ccw" : "check"} size="sm" />
						</button>
					</div>
					{#each note.thread.comments.filter((c) => !c.deleted) as c (c.id)}
						<div class="p-comment" class:is-resolved={note.thread.resolved}>
							<Avatar name={c.author?.name ?? "Someone"} size={22} />
							<div class="p-comment-meta"><b>{c.author?.name ?? "Someone"}</b></div>
							<div class="p-comment-body">{c.body}</div>
						</div>
					{/each}
					{#if focused === id && !note.thread.resolved}
						<div class="p-composer reply">
							<textarea rows="1" placeholder="Reply" aria-label="Reply" value={drafts[id] ?? ""} oninput={(e) => ondraft?.(id, e.currentTarget.value)} onkeydown={(e) => send(e, () => onreply?.(id))}></textarea>
							<div class="p-composer-bar"><Button size="sm" variant="primary" disabled={!(drafts[id] ?? "").trim()} loading={busy === `reply:${id}`} onclick={() => onreply?.(id)}>Reply</Button></div>
						</div>
					{/if}
				</li>
			{:else}
				<li class="empty"><EmptyState title="No comments on this round" icon="message-square">Pause where something is off and comment at that moment, or drop a pin on the screen.</EmptyState></li>
			{/each}
		</ol>
		{#if error}<div class="p-alert danger" role="alert">{error}</div>{/if}
		<div class="p-composer" data-proto-composer>
			<textarea rows="2" placeholder="Comment at {clock(t)}" aria-label="Comment at {clock(t)}" value={draft} oninput={(e) => ondraft?.("new:time", e.currentTarget.value)} onkeydown={(e) => send(e, () => oncomment?.())}></textarea>
			<div class="p-composer-bar">
				<button type="button" class="p-tbtn" class:on={pinning} aria-pressed={pinning} title="Drop a pin on the screen (P)" onclick={() => onpin?.(!pinning)} data-proto-pin><Icon name="map-pin" size="sm" />Pin</button>
				<Button size="sm" variant="primary" disabled={!draft.trim()} loading={busy === "start:new:time"} onclick={() => oncomment?.()} data-proto-comment>Comment at {clock(t)}</Button>
			</div>
		</div>
	{/if}
</section>

<style>
	.proto-comments {
		min-height: 0;
	}
	.grow {
		flex: 1;
	}
	.note {
		margin: 0;
		padding: 12px;
	}
	.picks {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 12px;
		border-bottom: 1px solid var(--line);
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		overflow: auto;
		min-height: 0;
		flex: 1;
	}
	.note-row {
		padding: 4px 0;
		border-bottom: 1px solid var(--line);
	}
	.note-row.is-focus {
		background: var(--select-soft);
	}
	.note-row.is-resolved {
		opacity: 0.6;
	}
	.row-head {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 4px 12px 0;
	}
	.num {
		gap: 2px;
	}
	.time {
		cursor: pointer;
		font-variant-numeric: tabular-nums;
	}
	.reply {
		margin-top: 0;
	}
	.empty {
		padding: 12px;
	}
	.on {
		color: var(--accent-text);
	}
</style>
