/**
 * A message sent to a project's chat while the project is still being set up waits for its worktrees: no turn starts
 * until the runner has made the project (`container.create`), then what was sent runs, in order.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Chat, Container } from "@yard/shared/contract";
import { repo, workspaceRepo } from "../db/schema/index.ts";
import { fakeRunner, until, type FakeRunner } from "../testing/fake-runner.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let fake: FakeRunner;
/** Opens `container.create`: until then the runner is still making the project. */
let created!: () => void;
const createdGate = new Promise<void>((resolve) => (created = resolve));
let createCalled = false;

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { slug: "asset-library", name: "Asset library", runnerId });
	const [rp] = await db.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready", head: "1111111" });

	fake = fakeRunner(t, runnerId, async (method) => {
		if (method === "container.create") {
			createCalled = true;
			await createdGate;
		}
		return { ok: true };
	});
	const turn = links.openStream;
	links.openStream = (async (r: string, method: string, params: { prompt: string }) => {
		// The project's naming is a stream of its own, not a chat turn.
		if (!params.prompt.startsWith("<!-- yard:mode=name -->")) return turn(r, method as never, params as never);
		return { sid: "name", runnerId, write() {}, close() {}, onData: (listener: (event: unknown) => void) => void listener({ type: "done", code: 0 }), onEnd() {} };
	}) as never;
}, 60_000);
afterAll(() => t.close());

describe("a project being set up", () => {
	test("holds what is sent to its chat until the runner has made it, then runs it", async () => {
		const { prompts, ends } = fake;
		const ctr = await json<Container>(alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Speed up deploys.", start: false }));
		await until(() => createCalled, "the runner to be asked for the project");
		// The project says what setup is doing while it waits for the runner.
		expect((await json<Container>(alex.get(`/v1/containers/${ctr.id}`))).setup).toBe("Creating the project's directory");
		const chat = await json<Chat>(alex.get(`/v1/workspaces/${wsId}/chat?container=${ctr.id}`));
		expect((await alex.post(`/v1/chats/${chat.id}/messages`, { text: "Look at the deploy script first." })).status).toBe(200);

		// Set-up is not done: the message waits in the queue, no turn has started.
		await Bun.sleep(300);
		expect(prompts).toHaveLength(0);
		expect((await json<Chat>(alex.get(`/v1/chats/${chat.id}`))).queue.map((q) => q.text)).toEqual(["Look at the deploy script first."]);

		// The runner made it: the message goes to the agent.
		created();
		await until(() => prompts.length === 1, "the held message's turn to start");
		expect(prompts[0]).toContain("Look at the deploy script first.");
		ends.at(-1)!();
		// Set up: no setup step is left over.
		expect((await json<Container>(alex.get(`/v1/containers/${ctr.id}`))).setup ?? null).toBeNull();
	});
});
