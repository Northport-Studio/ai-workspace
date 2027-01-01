/**
 * An agent DM: a chat of a person's own in a project with no container of the project's (Chat lists it under Agent
 * DMs). It is made, listed, found again and run in the project's box; a doc's chat is never taken for one.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Chat } from "@yard/shared/contract";
import { fakeRunner, until, type FakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let fake: FakeRunner;

interface Summary {
	id: string;
	containerId: string | null;
	docId: string | null;
	scope: string;
	title: string | null;
	messages: number;
}
const listed = async () => (await json<{ chats: Summary[] }>(await alex.get(`/v1/workspaces/${wsId}/chats?doc=none`))).chats;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { slug: "asset-library", name: "Asset library", runnerId });
	fake = fakeRunner(t, runnerId);
}, 60_000);
afterAll(() => t.close());

describe("an agent DM with no container", () => {
	let dm: string;

	test("is made with a title, not refused, and found again by the workspace chat route", async () => {
		const res = await alex.post(`/v1/workspaces/${wsId}/chats`, { title: "Thumbnails" });
		expect(res.status).toBe(200);
		const made = await json<Chat>(res);
		dm = made.id;
		const again = await alex.get(`/v1/workspaces/${wsId}/chat`);
		expect(again.status).toBe(200);
		expect((await json<Chat>(again)).id).toBe(dm);
	});

	test("its message runs a turn, and Chat's list shows it as the project's (scope workspace)", async () => {
		const res = await alex.post(`/v1/chats/${dm}/messages`, { text: "Sketch the thumbnail worker" });
		expect(res.status).toBe(200);
		await until(() => fake.prompts.some((p) => p.includes("Sketch the thumbnail worker")), "the turn to start");
		fake.ends.shift()!();
		const row = (await listed()).find((c) => c.id === dm);
		expect(row).toMatchObject({ containerId: null, docId: null, scope: "workspace", title: "Thumbnails" });
		expect(row!.messages).toBeGreaterThan(0);
	});

	test("an empty doc chat is not taken for the DM, and a new DM is another chat beside the first", async () => {
		const doc = await json<Chat>(await alex.post(`/v1/workspaces/${wsId}/chats`, { docId: "doc_notes01" }));
		expect((await json<Chat>(await alex.get(`/v1/workspaces/${wsId}/chat`))).id).toBe(dm);
		const second = await json<Chat>(await alex.post(`/v1/workspaces/${wsId}/chats`, { title: "Retries" }));
		expect([dm, doc.id]).not.toContain(second.id);
	});
});
