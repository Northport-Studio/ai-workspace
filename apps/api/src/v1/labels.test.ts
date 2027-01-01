import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { InboxList, Item, ItemList, Label, LabelList } from "@yard/shared/contract";
import { container, inboxEntry, inboxMessage, inboxThread, item, machine, run } from "../db/schema/index.ts";
import { eq } from "drizzle-orm";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let member: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let orgId: string;
let web: string;
let api: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@studio.dev", "Owner");
	orgId = await t.createOrg(owner, "Studio");
	member = await t.addMember(owner, orgId, "member@studio.dev", "Member");
	viewer = await t.addMember(owner, orgId, "viewer@studio.dev", "Viewer", "viewer");
	outsider = await t.signUp("out@elsewhere.dev");
	await t.createOrg(outsider, "Elsewhere");
	web = await t.addWorkspace(orgId, owner, { slug: "web", name: "Web", key: "WEB" });
	api = await t.addWorkspace(orgId, owner, { slug: "api", name: "Api", key: "API" });
});
afterAll(() => t.close());

const json = async <T>(res: Promise<Response>, status = 200): Promise<T> => {
	const r = await res;
	expect(r.status).toBe(status);
	return (await r.json()) as T;
};
const make = (who: TestUser, projectId: string, title: string) => json<Item>(who.post(`/v1/projects/${projectId}/items`, { title }));

describe("item labels (wave 18)", () => {
	let bug: Label;
	let remote: Label;
	let apiOnly: Label;

	test("org and project labels: made, listed, unique per scope; viewers and strangers cannot", async () => {
		bug = await json<Label>(member.post(`/v1/orgs/${orgId}/labels`, { name: "Bug", color: 3 }));
		expect(bug).toMatchObject({ name: "Bug", color: 3, projectId: null });
		remote = await json<Label>(member.post(`/v1/orgs/${orgId}/labels`, { name: "Remote runs", projectId: web }));
		expect(remote.color).toBe(1);
		apiOnly = await json<Label>(owner.post(`/v1/orgs/${orgId}/labels`, { name: "Perf", projectId: api }));
		expect((await member.post(`/v1/orgs/${orgId}/labels`, { name: "bug" })).status).toBe(409);
		// The same name in a project is another scope.
		await json<Label>(member.post(`/v1/orgs/${orgId}/labels`, { name: "Bug", projectId: web }));
		expect((await viewer.post(`/v1/orgs/${orgId}/labels`, { name: "Nope" })).status).toBe(403);
		expect((await outsider.post(`/v1/orgs/${orgId}/labels`, { name: "Nope" })).status).toBe(404);
		expect((await outsider.get(`/v1/orgs/${orgId}/labels`)).status).toBe(404);
		expect((await outsider.patch(`/v1/labels/${bug.id}`, { name: "Mine" })).status).toBe(404);
		expect((await viewer.patch(`/v1/labels/${bug.id}`, { name: "Mine" })).status).toBe(403);

		const webList = await json<LabelList>(member.get(`/v1/orgs/${orgId}/labels?project=${web}`));
		expect(webList.labels.map((l) => l.name)).toEqual(["Bug", "Bug", "Remote runs"]);
		const all = await json<LabelList>(viewer.get(`/v1/orgs/${orgId}/labels`));
		expect(all.labels.map((l) => l.name)).toContain("Perf");
	});

	test("an item takes a label set of its org's and project's labels; the list filters on them", async () => {
		const a = await make(member, web, "Flaky login test");
		const b = await make(member, web, "Remote runner timeouts");
		expect((await member.patch(`/v1/items/${a.id}`, { labelIds: [apiOnly.id] })).status).toBe(404);
		const tagged = await json<Item>(member.patch(`/v1/items/${a.id}`, { labelIds: [bug.id, remote.id] }));
		expect(tagged.labels!.map((l) => l.name)).toEqual(["Bug", "Remote runs"]);
		await json<Item>(member.patch(`/v1/items/${b.id}`, { labelIds: [remote.id] }));
		expect((await viewer.patch(`/v1/items/${b.id}`, { labelIds: [] })).status).toBe(403);

		const bugs = await json<ItemList>(member.get(`/v1/projects/${web}/items?q=${encodeURIComponent("label:bug")}`));
		expect(bugs.items.map((i) => i.key)).toEqual([tagged.key]);
		expect(bugs.items[0]!.labels!.map((l) => l.color)).toEqual([3, 1]);
		const notBugs = await json<ItemList>(member.get(`/v1/projects/${web}/items?q=${encodeURIComponent(`-label:${bug.id}`)}`));
		expect(notBugs.items.map((i) => i.id)).toEqual([b.id]);

		// Renamed: the filter follows the new name. Deleted: it comes off.
		await json<Label>(member.patch(`/v1/labels/${remote.id}`, { name: "Remote", color: 7 }));
		const renamed = await json<ItemList>(member.get(`/v1/projects/${web}/items?q=${encodeURIComponent("label:remote")}`));
		expect(renamed.items).toHaveLength(2);
		await json(member.delete(`/v1/labels/${remote.id}`));
		const after = await json<ItemList>(member.get(`/v1/projects/${web}/items`));
		expect(after.items.find((i) => i.id === b.id)!.labels).toEqual([]);
	});

	test("a row says what blocks it and its latest run with the machine", async () => {
		const blocker = await make(member, web, "Migrate sessions");
		const blocked = await make(member, web, "Drop the old cookie");
		await json(member.post(`/v1/items/${blocker.id}/relations`, { to: blocked.key, kind: "blocks" }));
		const [box] = await t.deps.db.insert(machine).values({ scope: "org", orgId, name: "gpu-box", tokenHash: "h-gpu" }).returning();
		await t.deps.db.insert(run).values([
			{ orgId, projectId: web, number: 1200, kind: "agent", sourceTable: "chat_turn", sourceId: "c:1", itemId: blocked.id, status: "failed" },
			{ orgId, projectId: web, number: 1201, kind: "agent", sourceTable: "chat_turn", sourceId: "c:2", itemId: blocked.id, status: "running", machineId: box!.id },
		]);
		const list = await json<ItemList>(member.get(`/v1/projects/${web}/items`));
		const row = list.items.find((i) => i.id === blocked.id)!;
		expect(row.blockedBy).toEqual([{ id: blocker.id, key: blocker.key }]);
		expect(row.run).toMatchObject({ number: 1201, status: "running", machine: "gpu-box" });
		expect(list.items.find((i) => i.id === blocker.id)!.run).toBeNull();

		// Done, the blocker no longer blocks.
		await json(member.post(`/v1/items/${blocker.id}/move`, { status: "done" }));
		const later = await json<ItemList>(member.get(`/v1/projects/${web}/items?q=${encodeURIComponent("is:open")}`));
		expect(later.items.find((i) => i.id === blocked.id)!.blockedBy).toEqual([]);
	});
});

describe("inbox: Sent and runs on rows (wave 18)", () => {
	test("Sent lists the threads the caller wrote in; a row carries its item's run, progress and diff", async () => {
		const it = await make(member, web, "Thumbnail worker");
		const [box] = await t.deps.db
			.insert(container)
			.values({ workspaceId: web, slug: "thumbs", title: "Thumbs", instructions: "", status: "ready", additions: 120, deletions: 14, filesChanged: 6, plan: [{ content: "a", status: "completed" }, { content: "b", status: "completed" }, { content: "c", status: "in_progress" }, { content: "d", status: "pending" }, { content: "e", status: "pending" }] as never })
			.returning();
		await t.deps.db.update(item).set({ containerId: box!.id }).where(eq(item.id, it.id));
		const [gpu] = await t.deps.db.insert(machine).values({ scope: "org", orgId, name: "gpu-2", tokenHash: "h-gpu-2" }).returning();
		await t.deps.db.insert(run).values({ orgId, projectId: web, number: 1192, kind: "agent", sourceTable: "chat_turn", sourceId: "c:9", itemId: it.id, status: "running", machineId: gpu!.id });

		const [wrote] = await t.deps.db.insert(inboxThread).values({ orgId, projectId: web, source: "mail", subject: "Re: thumbnails", audience: "person", aboutItemId: it.id }).returning();
		const [got] = await t.deps.db.insert(inboxThread).values({ orgId, source: "mail", subject: "Hello", audience: "person" }).returning();
		await t.deps.db.insert(inboxEntry).values([
			{ threadId: wrote!.id, userId: member.id },
			{ threadId: got!.id, userId: member.id },
		]);
		await t.deps.db.insert(inboxMessage).values([
			{ threadId: wrote!.id, kind: "mail_out", bodyText: "On it", authorId: member.id },
			{ threadId: got!.id, kind: "mail_in", bodyText: "Hi" },
		]);

		const sent = await json<InboxList>(member.get(`/v1/orgs/${orgId}/inbox?view=sent`));
		expect(sent.threads.map((x) => x.id)).toEqual([wrote!.id]);
		expect(sent.threads[0]!.run).toMatchObject({ number: 1192, machine: "gpu-2", status: "running", progress: 40, step: "3 of 5", additions: 120, deletions: 14, files: 6 });
		const inbox = await json<InboxList>(member.get(`/v1/orgs/${orgId}/inbox`));
		expect(inbox.threads.find((x) => x.id === got!.id)!.run).toBeNull();
		// Someone else's Sent is their own.
		expect((await json<InboxList>(owner.get(`/v1/orgs/${orgId}/inbox?view=sent`))).threads).toEqual([]);
	});
});
