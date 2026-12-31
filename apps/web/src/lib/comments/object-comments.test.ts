// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { CommentAnchor, CommentThread } from "@yard/shared/contract";
import type { ObjectCommentsClient } from "./object-comments.svelte.ts";

const { ObjectComments, NEW_THREAD, itemTitle } = await import("./object-comments.svelte.ts");
const { cellAnchor, lineAnchor } = await import("./anchors.ts");

let seq = 0;
const thread = (objectId: string, anchor: CommentAnchor, body: string, resolved = false): CommentThread => ({
	id: `cth_${++seq}`,
	workspaceId: "prj_1",
	containerId: null,
	objectId,
	anchor,
	resolved,
	resolvedBy: resolved ? { id: "u1", name: "Ada" } : null,
	createdAt: new Date(2026, 11, 1, 0, seq).toISOString(),
	comments: [{ id: `cmt_${seq}`, author: { id: "u1", name: "Ada" }, body, createdAt: "", editedAt: null, deleted: false, attachments: [] }],
	sent: null,
});

/** A fake API: one object's threads, and what was asked of it. */
function fake(initial: CommentThread[] = []) {
	let threads = [...initial];
	const calls: string[] = [];
	let live: ((p: CommentThread | { id: string; deleted: true }) => void) | null = null;
	const client: ObjectCommentsClient = {
		list: async (id) => (calls.push(`list ${id}`), { threads, objectId: "obj_file", projectId: "prj_1" }),
		start: async (id, body) => {
			calls.push(`start ${id} ${body.anchor.kind} ${body.body} ${body.attachments.length}`);
			const t = thread("obj_file", body.anchor, body.body);
			threads = [t, ...threads];
			return t;
		},
		reply: async (id, body) => {
			calls.push(`reply ${id} ${body.body}`);
			const t = threads.find((x) => x.id === id)!;
			return { ...t, comments: [...t.comments, { ...t.comments[0]!, id: `cmt_r${++seq}`, body: body.body }] };
		},
		resolve: async (id, resolved) => (calls.push(`resolve ${id} ${resolved}`), { ...threads.find((x) => x.id === id)!, resolved }),
		remove: async (id) => {
			calls.push(`remove ${id}`);
			threads = threads.filter((t) => !t.comments.some((c) => c.id === id));
		},
		subscribe: (projectId, on) => {
			calls.push(`subscribe ${projectId}`);
			live = on;
			return () => (live = null);
		},
	};
	return { client, calls, push: (p: CommentThread | { id: string; deleted: true }) => live?.(p), listening: () => live !== null };
}

describe("comments on an object", () => {
	test("comment on a file, answer, resolve: the list follows", async () => {
		const api = fake();
		const comments = new ObjectComments(api.client);
		await comments.load("obj_file");
		expect(comments.projectId).toBe("prj_1");
		expect(api.listening()).toBe(true);

		comments.setDraft(NEW_THREAD, "Is this the final logo?");
		expect(comments.canSend(NEW_THREAD)).toBe(true);
		expect(await comments.start()).toBe(true);
		expect(comments.open.length).toBe(1);
		expect(comments.drafts[NEW_THREAD]).toBe("");
		const id = comments.threads[0]!.id;
		expect(comments.focused).toBe(id);

		comments.setDraft(id, "Yes, v3");
		expect(await comments.reply(id)).toBe(true);
		expect(comments.threads[0]!.comments.map((c) => c.body)).toEqual(["Is this the final logo?", "Yes, v3"]);

		expect(await comments.setResolved(id, true)).toBe(true);
		expect(comments.open.length).toBe(0);
		expect(comments.resolvedCount).toBe(1);
		expect(comments.shown.length).toBe(0);
		comments.showResolved = true;
		expect(comments.shown.length).toBe(1);
		expect(await comments.setResolved(id, false)).toBe(true);
		expect(comments.open.length).toBe(1);
		expect(api.calls).toContain(`start obj_file object Is this the final logo? 0`);
	});

	test("an empty draft is not sent; a place's draft is its own", async () => {
		const api = fake();
		const comments = new ObjectComments(api.client);
		await comments.load("obj_file");
		expect(await comments.start()).toBe(false);
		comments.setDraft("new:cell::3:1", "Check this total");
		expect(await comments.start(cellAnchor({ row: 3, col: 1 }), "new:cell::3:1")).toBe(true);
		expect(comments.threads[0]!.anchor).toEqual({ kind: "cell", row: 3, col: 1 });
		expect(api.calls.filter((c) => c.startsWith("start"))).toEqual(["start obj_file cell Check this total 0"]);
	});

	test("files from Files attach as they are", async () => {
		const api = fake();
		const comments = new ObjectComments(api.client);
		await comments.load("obj_file");
		comments.attachPaths(NEW_THREAD, [{ path: "design/logo.png" }]);
		expect(comments.filesOf(NEW_THREAD).ready()).toEqual([{ kind: "file", path: "design/logo.png", name: "logo.png" }]);
		expect(comments.canSend(NEW_THREAD)).toBe(true);
		expect(await comments.start()).toBe(true);
		expect(api.calls.at(-1)).toBe("start obj_file object  1");
		expect(comments.filesOf(NEW_THREAD).items).toEqual([]);
	});

	test("live: another person's thread on this object appears, one on another object does not, a deleted one goes", async () => {
		const mine = thread("obj_file", lineAnchor({ path: "a.ts", line: 3 }), "Typo");
		const api = fake([mine]);
		const comments = new ObjectComments(api.client);
		await comments.load("obj_file");
		api.push(thread("obj_file", { kind: "object" }, "Looks good"));
		api.push(thread("obj_other", { kind: "object" }, "Elsewhere"));
		expect(comments.threads.map((t) => t.comments[0]!.body)).toEqual(["Looks good", "Typo"]);
		api.push({ id: mine.id, deleted: true });
		expect(comments.threads.map((t) => t.comments[0]!.body)).toEqual(["Looks good"]);
	});

	test("asked by an item's id, it keeps the object's; a new object stops the old one's updates", async () => {
		const api = fake();
		const comments = new ObjectComments(api.client);
		await comments.load("itm_42");
		expect(comments.objectId).toBe("obj_file");
		comments.setDraft(NEW_THREAD, "On the item");
		await comments.start();
		expect(api.calls).toContain("start obj_file object On the item 0");
		await comments.load(null);
		expect(api.listening()).toBe(false);
		expect(comments.threads).toEqual([]);
	});

	test("a failed call says why and keeps the draft", async () => {
		const api = fake();
		api.client.start = async () => {
			throw new Error("You can only read this project.");
		};
		const comments = new ObjectComments(api.client);
		await comments.load("obj_file");
		comments.setDraft(NEW_THREAD, "Hello");
		expect(await comments.start()).toBe(false);
		expect(comments.error).toContain("only read");
		expect(comments.drafts[NEW_THREAD]).toBe("Hello");
	});
});

describe("a thread's reactions, Mute, Make item and Copy link", () => {
	function setup() {
		const first = thread("obj_file", { kind: "object" }, "Logo is blurry on retina\nSee the 2x export");
		const api = fake([first]);
		const said: string[] = [];
		const copied: string[] = [];
		api.client.react = async (id, reaction) => {
			api.calls.push(`react ${id} ${reaction}`);
			return { ...first, comments: first.comments.map((c) => (c.id === id ? { ...c, reactions: [{ id: reaction, count: 2, mine: true }] } : c)) };
		};
		api.client.mute = async (id, muted) => (api.calls.push(`mute ${id} ${muted}`), { ...first, muted });
		api.client.makeItem = async (project, item) => (api.calls.push(`item ${project} ${item.title}`, `body ${item.body}`), { key: "ENG-7" });
		const comments = new ObjectComments(api.client, { toast: (t) => said.push(`error: ${t}`), notify: (t) => said.push(t), copy: async (t) => void copied.push(t), linkOf: (id) => `https://yard.test/p?comment=${id}` });
		return { api, comments, first, said, copied };
	}

	test("a reaction toggles through the API; a live update keeps whose it is", async () => {
		const { api, comments, first } = setup();
		await comments.load("obj_file");
		expect(comments.offers).toEqual({ react: true, mute: true, makeItem: true });
		const cmt = first.comments[0]!.id;
		expect(await comments.react(first.id, cmt, "thumbs-up")).toBe(true);
		expect(api.calls).toContain(`react ${cmt} thumbs-up`);
		expect(comments.threads[0]!.comments[0]!.reactions).toEqual([{ id: "thumbs-up", count: 2, mine: true }]);
		// Someone else adds theirs: the live update says `mine: false` for everyone; the reader's stays.
		api.push({ ...first, comments: [{ ...first.comments[0]!, reactions: [{ id: "thumbs-up", count: 3, mine: false }] }] });
		expect(comments.threads[0]!.comments[0]!.reactions).toEqual([{ id: "thumbs-up", count: 3, mine: true }]);
		// Not a reaction the API takes: nothing is asked.
		expect(await comments.react(first.id, cmt, "party")).toBe(false);
	});

	test("Mute: the thread says so, and a live update does not unmute it", async () => {
		const { api, comments, first, said } = setup();
		await comments.load("obj_file");
		expect(await comments.setMuted(first.id, true)).toBe(true);
		expect(api.calls).toContain(`mute ${first.id} true`);
		expect(comments.threads[0]!.muted).toBe(true);
		api.push({ ...first, muted: false });
		expect(comments.threads[0]!.muted).toBe(true);
		expect(said).toContain("Thread muted");
	});

	test("Make item: an item in the thread's project, titled from the comment's first line; the key is told", async () => {
		const { api, comments, first, said } = setup();
		await comments.load("obj_file");
		expect(await comments.makeItem(first.id, first.comments[0]!.id)).toBe(true);
		expect(api.calls).toContain("item prj_1 Logo is blurry on retina");
		expect(api.calls).toContain(`body Logo is blurry on retina\nSee the 2x export\n\nFrom [a comment by Ada](https://yard.test/p?comment=${first.id})`);
		expect(said).toContain("Made ENG-7");
		// The thread's ⋯ menu: from its first comment.
		expect(await comments.makeItem(first.id, null)).toBe(true);
		expect(itemTitle("\n\n  ")).toBe("From a comment");
		expect(itemTitle("x".repeat(300))).toHaveLength(200);
	});

	test("Copy link: the thread's link goes on the clipboard", async () => {
		const { comments, first, said, copied } = setup();
		await comments.load("obj_file");
		expect(await comments.copyLink(first.id)).toBe(true);
		expect(copied).toEqual([`https://yard.test/p?comment=${first.id}`]);
		expect(said).toContain("Link copied");
	});

	test("a client without them offers none", async () => {
		const api = fake([thread("obj_file", { kind: "object" }, "Hi")]);
		const comments = new ObjectComments(api.client);
		await comments.load("obj_file");
		expect(comments.offers).toEqual({ react: false, mute: false, makeItem: false });
		expect(await comments.setMuted(comments.threads[0]!.id, true)).toBe(false);
	});
});
