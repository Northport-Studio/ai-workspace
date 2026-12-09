/**
 * Comments: who may read and write them, that they reach everyone looking at
 * the workspace, and who is told.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { commentThread, container, notification, workspaceMember } from "../db/schema/index.ts";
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
