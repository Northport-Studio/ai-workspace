import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { SubscriptionDto, TaskDto, UnreadDto, UnreadItemDto } from "@yard/shared/contract";
import { container, runner, workspace } from "../db/schema/index.ts";
import { noteProjectState } from "../lib/subscriptions.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

describe("unread state and subscriptions", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let sam: TestUser;
	let wsId: string;
	let otherWs: string;
	const events: Record<string, { name: string; payload: unknown }[]> = {};

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const join = async (email: string, name: string) => {
			const created = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email, role: "member" })).json()) as { url: string };
			const person = await t.signUp(email, name);
			await person.post(`/v1/invites/${created.url.split("/invite/")[1]}/accept`, {});
			return person;
		};
		mia = await join("mia@northport.dev", "Mia Chen");
		sam = await t.signUp("sam@elsewhere.dev", "Sam Ruiz");
		const samOrg = ((await (await sam.post("/v1/orgs", { name: "Elsewhere" })).json()) as { id: string }).id;
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.23.0" }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
		const [other] = await t.deps.db.insert(workspace).values({ orgId: samOrg, slug: "else", name: "Else", status: "ready", runnerId: host!.id, createdBy: sam.id }).returning();
		otherWs = other!.id;
		for (const person of [alex, mia]) {
			events[person.id] = [];
			t.deps.broker.subscribe(`user:${person.id}`, { send: (text) => events[person.id]!.push(JSON.parse(text)) });
		}
	});
	afterAll(() => t.close());

	const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
	const unread = async (who: TestUser): Promise<UnreadItemDto[]> => (await json<UnreadDto>(who.get(`/v1/workspaces/${wsId}/unread`))).items;
	const item = async (who: TestUser, key: string) => (await unread(who)).find((i) => i.key === key);

	test("the maker follows what they make, and their own changes are not news to them", async () => {
		const made = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Checkout copy" }));
		const key = `task:${made.id}`;
		expect(await item(alex, key)).toMatchObject({ reason: "owner", unread: false, mentions: 0 });
		await alex.patch(`/v1/tasks/${made.id}`, { title: "Checkout copy, again" });
		expect((await item(alex, key))?.unread).toBe(false);
		// Mia does not follow it.
		expect(await item(mia, key)).toBeUndefined();

		// Someone else changing it is news for its maker, until they open it.
		await mia.patch(`/v1/tasks/${made.id}`, { title: "Checkout copy, by Mia" });
		expect((await item(alex, key))?.unread).toBe(true);
		expect((await alex.post(`/v1/workspaces/${wsId}/subscriptions/${key}/seen`, {})).status).toBe(200);
		expect((await item(alex, key))?.unread).toBe(false);
		expect(events[alex.id]!.some((e) => e.name === "unread.changed")).toBe(true);
	});

	test("a mention follows the thing for the person mentioned, with an @ count; opening it clears it for them only", async () => {
		const made = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Ask Mia", body: `Can you check this, [[person:${mia.id}]](Mia)?` }));
		const key = `task:${made.id}`;
		expect(await item(mia, key)).toMatchObject({ reason: "mentioned", unread: true, mentions: 1 });

		// Mia's change is news for Alex; Mia opening it does not clear Alex's.
		await mia.patch(`/v1/tasks/${made.id}`, { body: `Can you check this, [[person:${mia.id}]](Mia)? Done.` });
		await mia.post(`/v1/workspaces/${wsId}/subscriptions/${key}/seen`, {});
		expect(await item(mia, key)).toMatchObject({ unread: false, mentions: 0 });
		expect((await item(alex, key))?.unread).toBe(true);
	});

	test("Subscribe and Unsubscribe: an unsubscribe holds when mentioned again", async () => {
		const made = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Watch me" }));
		const key = `task:${made.id}`;
		expect(await json<SubscriptionDto>(mia.get(`/v1/workspaces/${wsId}/subscriptions/${key}`))).toEqual({ key, subscribed: false, reason: null });
		expect(await json<SubscriptionDto>(mia.put(`/v1/workspaces/${wsId}/subscriptions/${key}`, {}))).toEqual({ key, subscribed: true, reason: "subscribed" });
		// Subscribing marks it seen as it is now.
		expect(await item(mia, key)).toMatchObject({ unread: false });
		await alex.patch(`/v1/tasks/${made.id}`, { title: "Watch me change" });
		expect((await item(mia, key))?.unread).toBe(true);

		expect((await json<SubscriptionDto>(mia.delete(`/v1/workspaces/${wsId}/subscriptions/${key}`))).subscribed).toBe(false);
		expect(await item(mia, key)).toBeUndefined();
		await alex.patch(`/v1/tasks/${made.id}`, { body: `Still here, [[person:${mia.id}]](Mia)?` });
		expect(await item(mia, key)).toBeUndefined();
	});

	test("a project: its owner sees it settle, once per settling", async () => {
		const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "bulk-select", title: "Bulk select", instructions: "Select many", status: "ready", agentState: "running", createdBy: alex.id }).returning();
		const key = `project:${row!.id}`;
		expect(await item(alex, key)).toMatchObject({ reason: "owner", unread: false });
		expect(await noteProjectState(t.deps.db, { ...row!, agentState: "idle" })).toBe(true);
		expect((await item(alex, key))?.unread).toBe(true);
		// The same state again is not news; working and settling again is.
		await alex.post(`/v1/workspaces/${wsId}/subscriptions/${key}/seen`, {});
		expect(await noteProjectState(t.deps.db, { ...row!, agentState: "idle" })).toBe(false);
		expect((await item(alex, key))?.unread).toBe(false);
		expect(await noteProjectState(t.deps.db, { ...row!, agentState: "running" })).toBe(false);
		expect(await noteProjectState(t.deps.db, { ...row!, agentState: "idle" })).toBe(true);
		expect((await item(alex, key))?.unread).toBe(true);
		// Mia is not its contributor.
		expect(await item(mia, key)).toBeUndefined();
	});

	test("only docs, tasks, cycles and projects; another workspace's thing is not found", async () => {
		const made = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Ours" }));
		expect((await alex.put(`/v1/workspaces/${wsId}/subscriptions/conversation:cnv_x`, {})).status).toBe(400);
		expect((await alex.put(`/v1/workspaces/${wsId}/subscriptions/task:tsk_none`, {})).status).toBe(404);
		// Sam, in their own workspace, naming our task: not found, and nothing written.
		expect((await sam.put(`/v1/workspaces/${otherWs}/subscriptions/task:${made.id}`, {})).status).toBe(404);
		expect((await sam.post(`/v1/workspaces/${otherWs}/subscriptions/task:${made.id}/seen`, {})).status).toBe(404);
		expect((await sam.get(`/v1/workspaces/${wsId}/unread`)).status).toBe(404);
	});

	test("a doc not in the search index yet (just made) reads as not followed and can be opened, but not followed", async () => {
		const key = "doc:doc_justmade0000000000000000";
		expect(await json<{ key: string; subscribed: boolean; reason: string | null }>(alex.get(`/v1/workspaces/${wsId}/subscriptions/${key}`))).toEqual({ key, subscribed: false, reason: null });
		expect((await alex.post(`/v1/workspaces/${wsId}/subscriptions/${key}/seen`, {})).status).toBe(200);
		expect((await alex.put(`/v1/workspaces/${wsId}/subscriptions/${key}`, {})).status).toBe(404);
		expect((await json<{ items: { key: string }[] }>(alex.get(`/v1/workspaces/${wsId}/unread`))).items.some((each) => each.key === key)).toBe(false);
	});
});
