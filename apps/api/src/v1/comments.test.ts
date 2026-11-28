/**
 * Comments: who may read and write them, that they reach everyone looking at
 * the workspace, and who is told.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { commentThread, container, notification, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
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
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	for (const email of ["hannah@northport.dev", "sam@northport.dev"]) {
		const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email, role: "member" })).json()) as { url: string };
		const who = await t.signUp(email, email === "sam@northport.dev" ? "Sam Ortiz" : "Hannah Lee");
		await who.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
		if (email.startsWith("hannah")) hannah = who;
		else sam = who;
	}
	mallory = await t.signUp("mallory@elsewhere.dev");
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
	// Sam only views this workspace.
	await t.deps.db.insert(workspaceMember).values({ workspaceId: wsId, userId: sam.id, role: "viewer" });
});
afterAll(() => t.close());

type Thread = { id: string; resolved: boolean; comments: { id: string; body: string; deleted: boolean; author: { name: string } | null }[] };
const notes = async (who: TestUser) => (await t.deps.db.select().from(notification).where(eq(notification.userId, who.id))).map((n) => n.title);

describe("comments", () => {
	test("a thread on a block: members write, a viewer reads, a stranger sees nothing; mentions and replies notify", async () => {
		const published: unknown[] = [];
		t.deps.broker.subscribe(`ws:${wsId}`, { send: (text) => published.push(JSON.parse(text)) });

		const started = await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "blk_brief" }, body: "@hannah can you check the numbers?" });
		expect(started.status).toBe(200);
		const thread = (await started.json()) as Thread;
		expect(thread.comments.map((c) => c.body)).toEqual(["@hannah can you check the numbers?"]);
		expect(published).toContainEqual(expect.objectContaining({ name: "comment.thread", payload: expect.objectContaining({ id: thread.id }) }));
		expect(await notes(hannah)).toEqual(["Alex Kim mentioned you in Atlas"]);

		// A viewer reads but does not write; a stranger does not even see it.
		expect(((await (await sam.get(`/v1/workspaces/${wsId}/comments`)).json()) as { threads: Thread[] }).threads.map((x) => x.id)).toEqual([thread.id]);
		expect((await sam.post(`/v1/comment-threads/${thread.id}/comments`, { body: "me too" })).status).toBe(403);
		expect((await mallory.get(`/v1/workspaces/${wsId}/comments`)).status).toBe(404);
		expect((await mallory.post(`/v1/comment-threads/${thread.id}/comments`, { body: "hi" })).status).toBe(404);

		// A reply tells the others in the thread.
		const replied = (await (await hannah.post(`/v1/comment-threads/${thread.id}/comments`, { body: "Checked, they add up." })).json()) as Thread;
		expect(replied.comments).toHaveLength(2);
		expect(await notes(alex)).toEqual(["Hannah Lee commented in Atlas"]);

		// Resolve, and a later answer opens it again.
		expect(((await (await alex.post(`/v1/comment-threads/${thread.id}/resolve`)).json()) as Thread).resolved).toBe(true);
		expect(((await (await hannah.post(`/v1/comment-threads/${thread.id}/comments`, { body: "One more thing" })).json()) as Thread).resolved).toBe(false);
	});

	test("only the author changes a comment; the author or a workspace owner deletes it; an empty thread goes", async () => {
		const thread = (await (await hannah.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "text", doc: "note", blockId: "blk_notes", quote: "ship on Friday" }, body: "Is Friday still right?" })).json()) as Thread;
		const [first] = thread.comments;
		expect((await alex.patch(`/v1/comments/${first!.id}`, { body: "changed" })).status).toBe(403);
		expect(((await (await hannah.patch(`/v1/comments/${first!.id}`, { body: "Is Friday right?" })).json()) as Thread).comments[0]!.body).toBe("Is Friday right?");
		expect((await sam.delete(`/v1/comments/${first!.id}`)).status).toBe(403);
		// Alex owns the workspace (they made it): a moderator's delete.
		expect((await alex.delete(`/v1/comments/${first!.id}`)).status).toBe(200);
		const left = ((await (await alex.get(`/v1/workspaces/${wsId}/comments`)).json()) as { threads: Thread[] }).threads;
		expect(left.some((x) => x.id === thread.id)).toBe(false);
	});

	test("an anchor is validated like the canvas validates block ids", async () => {
		expect((await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "../../etc" }, body: "x" })).status).toBe(400);
		expect((await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "text", doc: "spec", quote: "x".repeat(400) }, body: "x" })).status).toBe(400);
	});

	test("a comment attaches files, docs and blocks as a prototype's comments do; words or an attachment, not neither", async () => {
		const attachments = [{ kind: "file", path: "uploads/sketch.png", name: "sketch.png" }, { kind: "block", id: "blk_brief", sheetId: null, blockType: "note", name: "Brief" }];
		const started = await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "blk_attach" }, attachments });
		expect(started.status).toBe(200);
		const thread = (await started.json()) as Thread & { comments: { attachments: unknown[] }[] };
		expect(thread.comments[0]!.body).toBe("");
		expect(thread.comments[0]!.attachments).toEqual(attachments);
		const replied = (await (await hannah.post(`/v1/comment-threads/${thread.id}/comments`, { body: "See this", attachments: [{ kind: "file", path: "notes/a.md" }] })).json()) as typeof thread;
		expect(replied.comments[1]!.attachments).toEqual([{ kind: "file", path: "notes/a.md", name: "" }]);
		expect((await alex.post(`/v1/comment-threads/${thread.id}/comments`, { body: "  " })).status).toBe(400);
		expect((await alex.post(`/v1/comment-threads/${thread.id}/comments`, { attachments: [{ kind: "file", path: "../etc/passwd" }] })).status).toBe(400);
	});

	test("a comment on a line of a project's diff is that project's, authorised from the project's row", async () => {
		const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "bulk-select", title: "Bulk select", instructions: "", createdBy: alex.id } as never).returning();
		const anchor = { kind: "diff", repo: "atlas", path: "src/lib/assets/AssetGrid.svelte", line: 43, side: "new", quote: "onselect={(range) => selection.toggle(asset.id, range)} />" };
		// Without its project there is nowhere for it to be.
		expect((await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor, body: "x" })).status).toBe(400);
		expect((await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { ...anchor, repo: "../x" }, container: "bulk-select", body: "x" })).status).toBe(400);
		expect((await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { ...anchor, side: "both" }, container: "bulk-select", body: "x" })).status).toBe(400);
		const thread = (await (await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor, container: "bulk-select", body: "Shift-click should select a range from the last one, like Finder." })).json()) as Thread & { containerId: string; anchor: unknown };
		expect(thread.containerId).toBe(ctr!.id);
		expect(thread.anchor).toEqual(anchor);
		const listed = ((await (await sam.get(`/v1/workspaces/${wsId}/comments?container=bulk-select`)).json()) as { threads: Thread[] }).threads;
		expect(listed.map((x) => x.id)).toEqual([thread.id]);
		// The workspace canvas does not show it.
		expect(((await (await alex.get(`/v1/workspaces/${wsId}/comments`)).json()) as { threads: Thread[] }).threads.some((x) => x.id === thread.id)).toBe(false);
		expect((await hannah.post(`/v1/comment-threads/${thread.id}/comments`, { body: "Agreed" })).status).toBe(200);
		expect((await sam.post(`/v1/comment-threads/${thread.id}/resolve`)).status).toBe(403);
		expect((await mallory.post(`/v1/comment-threads/${thread.id}/resolve`)).status).toBe(404);
		expect((await mallory.get(`/v1/workspaces/${wsId}/comments?container=bulk-select`)).status).toBe(404);

		// A thread row naming another tenant's workspace with this project in it is refused: the project's row decides.
		const theirs = ((await (await mallory.post("/v1/orgs", { name: "Elsewhere" })).json()) as { id: string }).id;
		const [their] = await t.deps.db.insert(workspace).values({ orgId: theirs, slug: "theirs", name: "Theirs", status: "ready", createdBy: mallory.id }).returning();
		const [forged] = await t.deps.db.insert(commentThread).values({ workspaceId: their!.id, containerId: ctr!.id, anchor: anchor as never, createdBy: mallory.id }).returning();
		expect((await mallory.post(`/v1/comment-threads/${forged!.id}/comments`, { body: "hi" })).status).toBe(404);
		expect((await mallory.post(`/v1/comment-threads/${forged!.id}/resolve`)).status).toBe(404);
	});
});
