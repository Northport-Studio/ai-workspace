<script lang="ts">
	import type { CommentAnchor, CommentThread } from "@yard/shared/contract";
	import { ObjectComments, type ObjectCommentsClient } from "#lib/comments/object-comments.svelte.ts";
	import { changeRuns, editsForThread, type DocEdit } from "#lib/library/agent-changes.svelte.ts";
	import DocAside, { type DocAsideTab } from "#lib/library/DocAside.svelte";
	import DocSheet from "#lib/library/DocSheet.svelte";

	/* Fixtures for a doc's right column (A29) and its phone sheet (A35): comments on passages, an agent's proposal, and two runs of agent changes. */
	let { view = "comments" }: { view?: DocAsideTab | "sheet" } = $props();

	const never = <T,>(): Promise<T> => new Promise<T>(() => {});
	const edit = (id: string, batchId: string, chatId: string, before: string, after: string, state: DocEdit["state"], createdAt: string): DocEdit => ({
		id,
		docId: "doc_brief",
		chatId,
		chatMessageId: null,
		batchId,
		position: Number(id.slice(-1)),
		mode: state === "applied" ? "direct" : "proposed",
		agent: "claude",
		userId: "u1",
		userName: "Ada",
		before,
		after,
		state,
		createdAt,
	});
	const EDITS: DocEdit[] = [
		edit("ed_1", "bt_a", "cht_a", "The shed sits on a slab.", "The shed sits on a 100 mm reinforced slab.", "applied", "2026-12-30T09:00:00Z"),
		edit("ed_2", "bt_a", "cht_a", "", "## Drainage\nA French drain along the north wall.", "applied", "2026-12-30T09:00:01Z"),
		edit("ed_3", "bt_b", "cht_b", "Budget: about 4k.", "Budget: 4,200 with a 10% contingency.", "proposed", "2026-12-30T10:00:00Z"),
		edit("ed_4", "bt_b", "cht_b", "Start in spring.", "Start in March, after the frost.", "proposed", "2026-12-30T10:00:01Z"),
	];
	const runs = changeRuns(EDITS);

	let seq = 0;
	const thread = (anchor: CommentAnchor, bodies: [string, string][], at: string, sent: CommentThread["sent"] = null): CommentThread => ({
		id: `cth_${++seq}`,
		workspaceId: "prj_shed",
		containerId: null,
		objectId: "obj_doc",
		anchor,
		resolved: false,
		resolvedBy: null,
		createdAt: at,
		comments: bodies.map(([who, body], i) => ({ id: `cmt_${seq}_${i}`, author: { id: who === "Ada" ? "u1" : "u2", name: who }, body, createdAt: at, editedAt: null, deleted: false, attachments: [], reactions: i === 1 ? [{ id: "thumbs-up", count: 2, mine: true }, { id: "check", count: 1, mine: false }] : [] })),
		sent,
		muted: false,
	});
	const quote = (text: string): CommentAnchor => ({ kind: "text", doc: "doc", docId: "doc_brief", quote: text });
	const THREADS: CommentThread[] = [
		thread(quote("Budget: about 4k."), [["Lin", "@Claude can you firm this up with a contingency?"]], "2026-12-30T09:50:00Z"),
		thread(quote("A French drain along the north wall."), [["Ada", "Do we need a permit for this?"], ["Lin", "Not under 30 m, I checked."]], "2026-12-30T09:30:00Z"),
	];
	const client: ObjectCommentsClient = {
		list: async () => ({ threads: THREADS, objectId: "obj_doc", projectId: "prj_shed" }),
		start: () => never(),
		reply: () => never(),
		resolve: () => never(),
		remove: async () => {},
		// Reactions and Mute answer at once, as the API would; Make item names a made-up key.
		react: async (id, reaction) => {
			const t = THREADS.find((x) => x.comments.some((c) => c.id === id))!;
			const comments = t.comments.map((c) => {
				if (c.id !== id) return c;
				const had = c.reactions?.find((r) => r.id === reaction);
				const others = (c.reactions ?? []).filter((r) => r.id !== reaction);
				const count = (had?.count ?? 0) + (had?.mine ? -1 : 1);
				return { ...c, reactions: count ? [...others, { id: reaction, count, mine: !had?.mine }] : others };
			});
			return Object.assign(t, { comments });
		},
		mute: async (id, muted) => Object.assign(THREADS.find((x) => x.id === id)!, { muted }),
		makeItem: async () => ({ key: "SHED-12" }),
	};
	const comments = new ObjectComments(client);
	void comments.load("obj_doc");
	const noop = () => {};
	const MEMBERS = [
		{ id: "u1", name: "Ada" },
		{ id: "u2", name: "Lin" },
	];
</script>

{#if view === "sheet"}
	<div class="phone">
		<DocSheet title="Shed brief" offered={["start", "share", "history", "files", "export", "settings", "trash"]} onselect={noop} onclose={noop} inline />
	</div>
{:else}
	<div class="aside">
		<DocAside tab={view} ontab={noop} title="Shed brief" {comments} members={MEMBERS} me="u1" canWrite canEdit {runs} proposalsFor={(t) => editsForThread(t, EDITS)} onapply={noop} onaccept={noop} onreject={noop} onundo={noop} onacceptrun={noop} onseerun={noop} />
	</div>
{/if}

<style>
	.aside {
		flex: none;
		width: 360px;
		height: 820px;
		border-left: 1px solid var(--line);
	}
	.phone {
		flex: none;
		position: relative;
		width: 390px;
		height: 640px;
		overflow: hidden;
	}
</style>
