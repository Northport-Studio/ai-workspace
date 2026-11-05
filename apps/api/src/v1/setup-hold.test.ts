/**
 * A message sent to a project's chat while the project is still being set up waits for its worktrees: no turn starts
 * until the runner has made the project (`container.create`), then what was sent runs, in order.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Chat, Container } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import * as Y from "yjs";
import { repo, runner, workspace, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

let t: TestApp;
let alex: TestUser;
let wsId: string;
const docs = new Map<string, Y.Doc>();
const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
const prompts: string[] = [];
const ends: (() => void)[] = [];
/** Opens `container.create`: until then the runner is still making the project. */
let created!: () => void;
const createdGate = new Promise<void>((resolve) => (created = resolve));
let createCalled = false;

const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
	for (let i = 0; i < 600; i++) {
		if (await ok()) return;
		await Bun.sleep(10);
	}
	throw new Error(`timed out waiting for ${what}`);
};

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, agents, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.24.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "asset-library", name: "Asset library", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [rp] = await db.insert(repo).values({ orgId, slug: "atlas", fullName: "northport/atlas", cloneUrl: "https://github.com/northport/atlas.git" }).returning();
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready", head: "1111111" });

	links.isOnline = () => true;
	links.version = () => "0.24.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string) => {
		if (method === "container.create") {
			createCalled = true;
			await createdGate;
		}
		return { ok: true };
	}) as never;
	links.openStream = (async (_runner: string, _method: string, params: { prompt: string }) => {
		// The project's naming is a stream of its own, not a chat turn.
		if (params.prompt.startsWith("<!-- yard:mode=name -->")) return { sid: "name", runnerId: r!.id, write() {}, close() {}, onData: (listener: (event: unknown) => void) => void listener({ type: "done", code: 0 }), onEnd() {} };
		prompts.push(params.prompt);
		return { sid: `s${prompts.length}`, runnerId: r!.id, write() {}, close() {}, onData: (listener: (event: unknown) => void) => void ends.push(() => listener({ type: "done", code: 0 })), onEnd() {} };
	}) as never;
	agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
	agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
	rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(docId))) as never;
	rooms.edit = (async (docId: string, _runner: string, change: (doc: Y.Doc) => unknown) => change(docOf(docId))) as never;
	rooms.drop = () => {};
}, 60_000);
afterAll(() => t.close());

describe("a project being set up", () => {
	test("holds what is sent to its chat until the runner has made it, then runs it", async () => {
		const ctr = await json<Container>(await alex.post(`/v1/workspaces/${wsId}/containers`, { instructions: "Speed up deploys.", start: false }));
		await until(() => createCalled, "the runner to be asked for the project");
		// The project says what setup is doing while it waits for the runner.
		expect((await json<Container>(await alex.get(`/v1/containers/${ctr.id}`))).setup).toBe("Creating the project's directory");
		const chat = await json<Chat>(await alex.get(`/v1/workspaces/${wsId}/chat?container=${ctr.id}`));
		expect((await alex.post(`/v1/chats/${chat.id}/messages`, { text: "Look at the deploy script first." })).status).toBe(200);

		// Set-up is not done: the message waits in the queue, no turn has started.
		await Bun.sleep(300);
		expect(prompts).toHaveLength(0);
		expect((await json<Chat>(await alex.get(`/v1/chats/${chat.id}`))).queue.map((q) => q.text)).toEqual(["Look at the deploy script first."]);

		// The runner made it: the message goes to the agent.
		created();
		await until(() => prompts.length === 1, "the held message's turn to start");
		expect(prompts[0]).toContain("Look at the deploy script first.");
		ends.at(-1)!();
		// Set up: no setup step is left over.
		expect((await json<Container>(await alex.get(`/v1/containers/${ctr.id}`))).setup ?? null).toBeNull();
	});
});
