/**
 * Comments: who may read and write them, that they reach everyone looking at
 * the workspace, and who is told.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { commentThread, container, dataMigration, item, notification, object, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";
import { eq } from "drizzle-orm";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let sam: TestUser;
let mallory: TestUser;
let wsId: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	sam = await t.addMember(alex, orgId, "sam@northport.dev", "Sam Ortiz");
	mallory = await t.signUp("mallory@elsewhere.dev");
	wsId = await t.addWorkspace(orgId, alex);
	// Sam only views this workspace.
	await t.deps.db.insert(workspaceMember).values({ workspaceId: wsId, userId: sam.id, role: "viewer" });
});
afterAll(() => t.close());

type Thread = { id: string; resolved: boolean; comments: { id: string; body: string; deleted: boolean; author: { name: string } | null }[] };
const notes = async (who: TestUser) => (await t.deps.db.select().from(notification).where(eq(notification.userId, who.id))).map((n) => n.title);
const threads = async (who: TestUser, query = "") => (await json<{ threads: Thread[] }>(who.get(`/v1/workspaces/${wsId}/comments${query}`))).threads;
const start = (who: TestUser, payload: Record<string, unknown>) => who.post(`/v1/workspaces/${wsId}/comments`, payload);
const reply = (who: TestUser, threadId: string, payload: Record<string, unknown>) => who.post(`/v1/comment-threads/${threadId}/comments`, payload);

describe("comments", () => {
	// A viewer writing and a stranger reading are authz.test.ts's.
	test("a thread on a block: members write, a viewer reads; mentions and replies notify", async () => {
		const published: unknown[] = [];
		t.deps.broker.subscribe(`ws:${wsId}`, { send: (text) => published.push(JSON.parse(text)) });

		const started = await start(alex, { anchor: { kind: "block", blockId: "blk_brief" }, body: "@hannah can you check the numbers?" });
		expect(started.status).toBe(200);
		const thread = await json<Thread>(started);
		expect(thread.comments.map((c) => c.body)).toEqual(["@hannah can you check the numbers?"]);
		expect(published).toContainEqual(expect.objectContaining({ name: "comment.thread", payload: expect.objectContaining({ id: thread.id }) }));
		expect(await notes(hannah)).toEqual(["Alex Kim mentioned you in Atlas"]);
		expect((await threads(sam)).map((x) => x.id)).toEqual([thread.id]);

		// A reply tells the others in the thread.
		const replied = await json<Thread>(reply(hannah, thread.id, { body: "Checked, they add up." }));
		expect(replied.comments).toHaveLength(2);
		expect(await notes(alex)).toEqual(["Hannah Lee commented in Atlas"]);

		// Resolve, and a later answer opens it again.
		expect((await json<Thread>(alex.post(`/v1/comment-threads/${thread.id}/resolve`))).resolved).toBe(true);
		expect((await json<Thread>(reply(hannah, thread.id, { body: "One more thing" }))).resolved).toBe(false);
	});

	test("only the author changes a comment; the author or a workspace owner deletes it; an empty thread goes", async () => {
		const anchor = { kind: "text", doc: "note", blockId: "blk_notes", quote: "ship on Friday" };
		const thread = await json<Thread>(start(hannah, { anchor, body: "Is Friday still right?" }));
		const first = thread.comments[0]!;
		expect((await alex.patch(`/v1/comments/${first.id}`, { body: "changed" })).status).toBe(403);
		const edited = await json<Thread>(hannah.patch(`/v1/comments/${first.id}`, { body: "Is Friday right?" }));
		expect(edited.comments[0]!.body).toBe("Is Friday right?");
		expect((await sam.delete(`/v1/comments/${first.id}`)).status).toBe(403);
		// Alex owns the workspace (they made it): a moderator's delete.
		expect((await alex.delete(`/v1/comments/${first.id}`)).status).toBe(200);
		expect((await threads(alex)).some((x) => x.id === thread.id)).toBe(false);
	});

	test.each([
		["a block id that walks out", { kind: "block", blockId: "../../etc" }],
		["an overlong quote", { kind: "text", doc: "spec", quote: "x".repeat(400) }],
	])("an anchor is validated like the canvas validates block ids: %s", async (_, anchor) => {
		expect((await start(alex, { anchor, body: "x" })).status).toBe(400);
	});

	test("a comment attaches files, docs and blocks as a prototype's comments do; words or an attachment, not neither", async () => {
		const attachments = [{ kind: "file", path: "uploads/sketch.png", name: "sketch.png" }, { kind: "block", id: "blk_brief", sheetId: null, blockType: "note", name: "Brief" }];
		const started = await start(alex, { anchor: { kind: "block", blockId: "blk_attach" }, attachments });
		expect(started.status).toBe(200);
		const thread = await json<Thread & { comments: { attachments: unknown[] }[] }>(started);
		expect(thread.comments[0]!.body).toBe("");
		expect(thread.comments[0]!.attachments).toEqual(attachments);
		const replied = await json<typeof thread>(reply(hannah, thread.id, { body: "See this", attachments: [{ kind: "file", path: "notes/a.md" }] }));
		expect(replied.comments[1]!.attachments).toEqual([{ kind: "file", path: "notes/a.md", name: "" }]);
		expect((await reply(alex, thread.id, { body: "  " })).status).toBe(400);
		expect((await reply(alex, thread.id, { attachments: [{ kind: "file", path: "../etc/passwd" }] })).status).toBe(400);
	});

	test("a comment on a line of a project's diff is that project's, authorised from the project's row", async () => {
		const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "bulk-select", title: "Bulk select", instructions: "", createdBy: alex.id } as never).returning();
		const anchor = { kind: "diff", repo: "atlas", path: "src/lib/assets/AssetGrid.svelte", line: 43, side: "new", quote: "onselect={(range) => selection.toggle(asset.id, range)} />" };
		// Without its project there is nowhere for it to be.
		expect((await start(alex, { anchor, body: "x" })).status).toBe(400);
		expect((await start(alex, { anchor: { ...anchor, repo: "../x" }, container: "bulk-select", body: "x" })).status).toBe(400);
		expect((await start(alex, { anchor: { ...anchor, side: "both" }, container: "bulk-select", body: "x" })).status).toBe(400);
		const body = "Shift-click should select a range from the last one, like Finder.";
		const thread = await json<Thread & { containerId: string; anchor: unknown }>(start(alex, { anchor, container: "bulk-select", body }));
		expect(thread.containerId).toBe(ctr!.id);
		expect(thread.anchor).toEqual(anchor);
		expect((await threads(sam, "?container=bulk-select")).map((x) => x.id)).toEqual([thread.id]);
		// The workspace canvas does not show it.
		expect((await threads(alex)).some((x) => x.id === thread.id)).toBe(false);
		expect((await reply(hannah, thread.id, { body: "Agreed" })).status).toBe(200);
		expect((await sam.post(`/v1/comment-threads/${thread.id}/resolve`)).status).toBe(403);
		expect((await mallory.post(`/v1/comment-threads/${thread.id}/resolve`)).status).toBe(404);
		expect((await mallory.get(`/v1/workspaces/${wsId}/comments?container=bulk-select`)).status).toBe(404);

		// A thread row naming another tenant's workspace with this project in it is refused: the project's row decides.
		const theirs = await t.createOrg(mallory, "Elsewhere");
		const their = await t.addWorkspace(theirs, mallory, { slug: "theirs", name: "Theirs" });
		const [forged] = await t.deps.db.insert(commentThread).values({ workspaceId: their,containerId: ctr!.id, anchor: anchor as never, createdBy: mallory.id }).returning();
		expect((await reply(mallory, forged!.id, { body: "hi" })).status).toBe(404);
		expect((await mallory.post(`/v1/comment-threads/${forged!.id}/resolve`)).status).toBe(404);
	});
});

describe("reactions and mute", () => {
	type Reacted = Thread & { muted: boolean; comments: (Thread["comments"][number] & { reactions: { id: string; count: number; mine: boolean }[] })[] };
	const react = (who: TestUser, commentId: string, reaction: string) => json<Reacted>(who.post(`/v1/comments/${commentId}/reactions`, { reaction }));
	const mute = (who: TestUser, threadId: string, muted: boolean) => who.put(`/v1/comment-threads/${threadId}/mute`, { muted });

	test("a reaction toggles the reader's own; counts are everyone's, `mine` is the reader's", async () => {
		const published: { name: string; payload: Reacted }[] = [];
		t.deps.broker.subscribe(`ws:${wsId}`, { send: (text) => published.push(JSON.parse(text)) });
		const thread = await json<Reacted>(start(alex, { anchor: { kind: "block", blockId: "blk_react" }, body: "Ship it?" }));
		const first = thread.comments[0]!.id;
		expect(thread.comments[0]!.reactions).toEqual([]);
		expect((await react(alex, first, "thumbs-up")).comments[0]!.reactions).toEqual([{ id: "thumbs-up", count: 1, mine: true }]);
		expect((await react(hannah, first, "thumbs-up")).comments[0]!.reactions).toEqual([{ id: "thumbs-up", count: 2, mine: true }]);
		// Everyone looking sees the count; whose it is stays the reader's.
		expect(published.at(-1)?.payload.comments[0]!.reactions).toEqual([{ id: "thumbs-up", count: 2, mine: false }]);
		expect((await react(alex, first, "thumbs-up")).comments[0]!.reactions).toEqual([{ id: "thumbs-up", count: 1, mine: false }]);
		const listed = (await threads(hannah)).find((x) => x.id === thread.id) as Reacted;
		expect(listed.comments[0]!.reactions).toEqual([{ id: "thumbs-up", count: 1, mine: true }]);
		// Only the reactions offered; a viewer does not react, a stranger does not see the comment.
		expect((await alex.post(`/v1/comments/${first}/reactions`, { reaction: "party" })).status).toBe(400);
		expect((await sam.post(`/v1/comments/${first}/reactions`, { reaction: "heart" })).status).toBe(403);
		expect((await mallory.post(`/v1/comments/${first}/reactions`, { reaction: "heart" })).status).toBe(404);
	});

	test("a muted thread's replies and mentions do not notify the one who muted it; unmuting brings them back", async () => {
		const thread = await json<Reacted>(start(hannah, { anchor: { kind: "block", blockId: "blk_mute" }, body: "Who owns the launch email?" }));
		await reply(alex, thread.id, { body: "I do." });
		const muted = await json<Reacted>(mute(hannah, thread.id, true));
		expect(muted.muted).toBe(true);
		expect(((await threads(hannah)).find((x) => x.id === thread.id) as Reacted).muted).toBe(true);
		expect(((await threads(alex)).find((x) => x.id === thread.id) as Reacted).muted).toBe(false);

		const before = (await notes(hannah)).length;
		await reply(alex, thread.id, { body: "@hannah draft is in the doc" });
		expect((await notes(hannah)).length).toBe(before);

		expect((await json<Reacted>(mute(hannah, thread.id, false))).muted).toBe(false);
		await reply(alex, thread.id, { body: "Sent." });
		expect((await notes(hannah)).length).toBe(before + 1);
		// A viewer mutes for themselves; a stranger gets 404.
		expect((await mute(sam, thread.id, true)).status).toBe(200);
		expect((await mute(mallory, thread.id, true)).status).toBe(404);
	});
});

describe("comments on any object (DM16)", () => {
	type ObjThread = Thread & { objectId: string | null; anchor: { kind: string } };
	let orgId: string;
	const objectOf = async (kind: string, refId: string, path: string | null = null) => {
		const { ensureObject } = await import("../lib/objects.ts");
		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		orgId = ws!.orgId;
		return ensureObject(t.deps.db, { kind, refId, orgId, projectId: wsId, title: refId, path });
	};
	const startOn = (who: TestUser, id: string, payload: Record<string, unknown>) => who.post(`/v1/objects/${id}/comments`, payload);
	const listOn = async (who: TestUser, id: string) => (await json<{ threads: ObjThread[] }>(who.get(`/v1/objects/${id}/comments`))).threads;

	test("on an item, a prototype frame, a file line, a run and a message", async () => {
		const published: { name: string; payload: Record<string, unknown> }[] = [];
		t.deps.broker.subscribe(`project:${wsId}`, { send: (text) => published.push(JSON.parse(text)) });
		const cases: [string, string, string | null, Record<string, unknown> | undefined][] = [
			["item", "itm_dm16", null, undefined],
			["prototype", "checkout", ".yard/prototypes/checkout.yproto", { kind: "frame", frameId: "pay", x: 0.4, y: 0.2 }],
			["file", "src/app.ts", "src/app.ts", { kind: "line", path: "src/app.ts", line: 12, endLine: 14, quote: "const app" }],
			["run", "run_dm16", null, { kind: "time", at: 42 }],
			["message", "msg_dm16", null, { kind: "region", x: 0.1, y: 0.1, w: 0.5, h: 0.2 }],
		];
		for (const [kind, refId, path, anchor] of cases) {
			const id = await objectOf(kind, refId, path);
			const res = await startOn(alex, id, { body: `On the ${kind}`, ...(anchor ? { anchor } : {}) });
			expect(res.status).toBe(200);
			const thread = await json<ObjThread>(res);
			expect(thread.objectId).toBe(id);
			expect(thread.anchor.kind).toBe(anchor ? (anchor.kind as string) : "object");
			// Members and viewers read it on the object; replies go through the usual thread routes.
			expect((await listOn(sam, id)).map((x) => x.id)).toEqual([thread.id]);
			expect((await reply(hannah, thread.id, { body: "Seen" })).status).toBe(200);
			expect(published).toContainEqual(expect.objectContaining({ name: "comment.thread", payload: expect.objectContaining({ objectId: id, threadId: thread.id }) }));
		}
		// Object threads stay off the canvas's list.
		expect((await threads(alex)).some((x) => (x as ObjThread).objectId)).toBe(false);
	});

	test("authz: a viewer cannot start one, a stranger gets 404, a place anchor is refused on the canvas route", async () => {
		const id = await objectOf("item", "itm_dm16_authz");
		expect((await startOn(sam, id, { body: "hi" })).status).toBe(403);
		expect((await startOn(mallory, id, { body: "hi" })).status).toBe(404);
		expect((await mallory.get(`/v1/objects/${id}/comments`)).status).toBe(404);
		expect((await alex.get(`/v1/objects/obj_missing/comments`)).status).toBe(404);
		expect((await start(alex, { anchor: { kind: "line", path: "a.ts", line: 1 }, body: "x" })).status).toBe(400);
		expect((await start(alex, { anchor: { kind: "cell", row: 1, col: 2 }, body: "x" })).status).toBe(400);
	});

	test("an item's id stands for its object, and the list says which object and project it is", async () => {
		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId));
		const [row] = await t.deps.db.insert(item).values({ orgId: ws!.orgId, projectId: wsId, number: 9001, title: "By item id" }).returning({ id: item.id });
		const res = await startOn(alex, row!.id, { body: "On the item", anchor: { kind: "cell", sheet: "Budget", row: 3, col: 1, rowEnd: 4 } });
		expect(res.status).toBe(200);
		const thread = await json<ObjThread>(res);
		const listed = await json<{ threads: ObjThread[]; objectId: string; projectId: string }>(sam.get(`/v1/objects/${row!.id}/comments`));
		expect(listed.objectId).toBe(thread.objectId!);
		expect(listed.projectId).toBe(wsId);
		expect(listed.threads.map((x) => x.id)).toEqual([thread.id]);
		expect((await listOn(alex, thread.objectId!)).map((x) => x.id)).toEqual([thread.id]);
		expect((await mallory.get(`/v1/objects/${row!.id}/comments`)).status).toBe(404);
		expect((await alex.get(`/v1/objects/itm_missing/comments`)).status).toBe(404);
	});

	test("the comment-objects job gives old threads their object", async () => {
		const { commentObjectsJob } = await import("../lib/migrate/jobs/comment-objects.ts");
		const { runJob } = await import("../lib/migrate/run.ts");
		const [old] = await t.deps.db
			.insert(commentThread)
			.values({ workspaceId: wsId, anchor: { kind: "text", doc: "doc", docId: "doc_dm16", quote: "x" } as never, createdBy: alex.id })
			.returning();
		const [canvas] = await t.deps.db.insert(commentThread).values({ workspaceId: wsId, anchor: { kind: "block", blockId: "blk_old" } as never, createdBy: alex.id }).returning();
		expect(await commentObjectsJob.scopes(t.deps)).not.toContain(wsId);
		await t.deps.db.insert(dataMigration).values({ name: "object-backfill", scopeKind: "org", scopeId: orgId, state: "done" } as never);
		expect(await commentObjectsJob.scopes(t.deps)).toContain(wsId);
		expect(await runJob(t.deps, commentObjectsJob, wsId, "api_t")).toBe("done");
		const after = async (id: string) => (await t.deps.db.select().from(commentThread).where(eq(commentThread.id, id)))[0]!;
		const objectId = (await after(old!.id)).objectId;
		expect(objectId).toBeTruthy();
		const [obj] = await t.deps.db.select().from(object).where(eq(object.id, objectId!));
		expect(obj).toMatchObject({ kind: "doc", refId: "doc_dm16" });
		expect((await after(canvas!.id)).objectId).toBeNull();
		// The anchor is kept as it was.
		expect((await after(old!.id)).anchor).toMatchObject({ kind: "text", docId: "doc_dm16" });
	});
});
