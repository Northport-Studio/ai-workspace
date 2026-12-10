/**
 * A turn that cannot start keeps the code of what stopped it on its agent message (`error.code`), and for a runner that
 * cannot open the org's secrets (`vault_missing`, `runner_outdated`) which runner it was (`error.runnerId`): the chat
 * then offers the fix (approve the runner on the Runners page, update it) instead of a bare message.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { RequestError } from "@yard/shared";
import type { Chat } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import * as Y from "yjs";
import { runner, workspace } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { plainChatPath } from "../../testing/plain-chat.ts";
import { vaultMissing } from "../vault.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

let t: TestApp;
let alex: TestUser;
let wsId: string;
let runnerId: string;
/** What `turnSecrets` throws for the next turn; null: the turn starts. */
let refusal: Error | null = null;

const json = async <T>(res: Response): Promise<T> => (await res.json()) as T;
const chatOf = async (id: string) => json<Chat>(await alex.get(`/v1/chats/${id}`));
const until = async (ok: () => boolean | Promise<boolean>, what: string) => {
	for (let i = 0; i < 600; i++) {
		if (await ok()) return;
		await Bun.sleep(10);
	}
	throw new Error(`timed out waiting for ${what}`);
};

/** Sends `text` in a fresh chat and answers the agent message the failed turn left. */
async function failedTurn(text: string) {
	const chatId = (await json<{ id: string }>(await alex.get(await plainChatPath(alex, wsId)))).id;
	expect((await alex.post(`/v1/chats/${chatId}/messages`, { text })).status).toBe(200);
	let failed: Chat["messages"][number] | undefined;
	await until(async () => {
		const chat = await chatOf(chatId);
		failed = chat.messages.findLast((m) => m.role === "agent" && !!m.error);
		return !!failed && chat.status !== "running";
	}, "the failed turn");
	return failed!;
}

beforeAll(async () => {
	t = await createTestApp();
	const { db, links, agents, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "de-threadripper-1", tokenHash: "h-tr-1", version: "0.66.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "skullgame", name: "Skull game", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;

	links.isOnline = () => true;
	links.version = () => "0.66.0";
	links.capabilities = () => caps;
	links.call = (async () => ({ ok: true })) as never;
	links.openStream = (async () => ({ sid: "s1", runnerId, write() {}, close() {}, onData: (listener: (event: unknown) => void) => queueMicrotask(() => listener({ type: "done", code: 0 })), onEnd() {} })) as never;
	agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
	agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
	// The sealed sign-in is refused the way `requireOpener` refuses it.
	agents.turnSecrets = (async () => {
		if (refusal) throw refusal;
		return {};
	}) as never;
	const docs = new Map<string, Y.Doc>();
	rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!)) as never;
	rooms.drop = () => {};
}, 60_000);
afterAll(() => t.close());

describe("a turn that cannot start", () => {
	test("on a runner without vault access keeps vault_missing and the runner", async () => {
		refusal = vaultMissing("de-threadripper-1");
		const failed = await failedTurn("Give me screenshots");
		expect(failed.error).toMatchObject({ code: "vault_missing", runnerId, auth: false, message: "Computer de-threadripper-1 has no vault access. An org admin approves it on the Computers page." });
	});

	test("on a runner too old to open sealed secrets keeps runner_outdated and the runner", async () => {
		refusal = new RequestError(409, "runner_outdated", "Runner de-threadripper-1 is too old to open sealed secrets: update it (0.26.0 or newer).");
		const failed = await failedTurn("Try again");
		expect(failed.error).toMatchObject({ code: "runner_outdated", runnerId });
	});

	test("with another request error keeps its code but names no runner", async () => {
		refusal = new RequestError(409, "agent_not_connected", "Connect an agent account first.");
		const failed = await failedTurn("And again");
		expect(failed.error).toMatchObject({ code: "agent_not_connected", auth: true });
		expect(failed.error?.runnerId).toBeUndefined();
	});

	test("with an unexpected error keeps only the message, as before", async () => {
		refusal = new Error("boom");
		const failed = await failedTurn("Once more");
		expect(failed.error).toEqual({ message: "boom", auth: false });
	});
});
