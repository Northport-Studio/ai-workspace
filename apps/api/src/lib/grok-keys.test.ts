/**
 * Grok and Gemini on API keys: a person's key goes to their own turns and nowhere else. The runner is stubbed
 * here, capturing what each turn is handed; `apps/runner/src/agent/adapters/acp.test.ts` follows the key from there.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { AgentProvider } from "@yard/shared/contract";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { agentAccount, chat, chatMessage, container, runner, secret, workspace, workspaceMember } from "../db/schema/index.ts";
import { providerUnknownToRunner } from "./agents.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const ALEX_KEY = "xai-alex-key-aaaaaaaaaaaaaaaa";
const HANNAH_KEY = "xai-hannah-key-hhhhhhhhhhhhhh";
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let ctrId: string;
const turns: { method: string; params: Record<string, unknown> }[] = [];
const logged: string[] = [];
const realWrite = process.stdout.write.bind(process.stdout);
const realErr = process.stderr.write.bind(process.stderr);

beforeAll(async () => {
	process.stdout.write = ((chunk: string) => (logged.push(String(chunk)), realWrite(chunk))) as never;
	process.stderr.write = ((chunk: string) => (logged.push(String(chunk)), realErr(chunk))) as never;
	t = await createTestApp();
	const { db, links, rooms } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Berg");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.47.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: hannah.id, role: "editor" }).onConflictDoNothing();
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "x", status: "draft" }).returning();
	ctrId = ctr!.id;
	links.isOnline = () => true;
	links.version = () => "0.47.0";
	links.capabilities = () => caps;
	links.call = (async () => ({ ok: true })) as never;
	links.openStream = (async (_r: string, method: string, params: Record<string, unknown>) => {
		turns.push({ method, params });
		return { sid: `s${turns.length}`, runnerId: r!.id, write() {}, close() {}, onData: (listener: (e: unknown) => void) => void queueMicrotask(() => { listener({ type: "session", id: `acp-${turns.length}` }); listener({ type: "message", text: "Done." }); listener({ type: "done", code: 0 }); }), onEnd() {} };
	}) as never;
	const docs = new Map<string, Y.Doc>();
	rooms.read = (async (id: string, _r: string, read: (doc: Y.Doc) => unknown) => read(docs.get(id) ?? docs.set(id, new Y.Doc()).get(id)!)) as never;
	rooms.drop = () => {};
}, 60_000);
afterAll(async () => {
	process.stdout.write = realWrite as never;
	process.stderr.write = realErr as never;
	await t.close();
});

async function say(who: TestUser, chatId: string, text: string, provider = "grok") {
	const n = turns.length;
	expect((await who.post(`/v1/chats/${chatId}/messages`, { text, provider })).status).toBe(200);
	for (let i = 0; i < 500 && (turns.length === n || (await t.deps.chats.isRunning(chatId))); i++) await Bun.sleep(10);
	return turns.at(-1)!.params;
}

describe("Grok accounts", () => {
	test("the catalog says experimental, how each signs in, and what key it takes", async () => {
		const { agents } = (await (await alex.get("/v1/agent/catalog")).json()) as { agents: { provider: string; login: string; experimental?: boolean; keyHint?: string }[] };
		expect(agents.find((a) => a.provider === "grok")).toMatchObject({ login: "device", experimental: true, keyHint: expect.any(String) });
		expect(agents.find((a) => a.provider === "gemini")).toMatchObject({ login: "none", experimental: true, keyHint: expect.any(String) });
		expect(agents.find((a) => a.provider === "claude")?.experimental).toBeFalsy();
	});

	test("Grok has a sign-in: an account without a key waits for it", async () => {
		const res = await alex.post("/v1/agent-accounts", { provider: "grok" });
		expect(await res.json()).toMatchObject({ provider: "grok", auth: "login", status: "pending", isActive: false });
		await t.deps.db.delete(agentAccount).where(eq(agentAccount.userId, alex.id));
	});

	test("Gemini's account without a key is refused, and so is signing one in", async () => {
		const res = await alex.post("/v1/agent-accounts", { provider: "gemini" });
		expect(res.status).toBe(400);
		expect(((await res.json()) as { code: string }).code).toBe("api_key_required");
		// A row made some other way (an import, an older build) still cannot start a sign-in.
		const [row] = await t.deps.db.insert(agentAccount).values({ userId: alex.id, provider: "gemini", label: "Stray" }).returning();
		const login = await alex.post(`/v1/agent-accounts/${row!.id}/login`, {});
		expect(login.status).toBe(409);
		expect(((await login.json()) as { code: string }).code).toBe("api_key_required");
		await t.deps.db.delete(agentAccount).where(eq(agentAccount.id, row!.id));
	});

	test("two people's keys: each turn gets its sender's, and nothing keeps one in the open", async () => {
		const added = await Promise.all([alex.post("/v1/agent-accounts", { provider: "grok", apiKey: ALEX_KEY }), hannah.post("/v1/agent-accounts", { provider: "grok", apiKey: HANNAH_KEY })]);
		const bodies = await Promise.all(added.map(async (res) => (expect(res.status).toBe(200), await res.text())));
		expect(JSON.parse(bodies[0]!)).toMatchObject({ provider: "grok", auth: "api_key", status: "active", isActive: true });
		expect(bodies.join()).not.toContain("xai-");

		const shared = await t.deps.chats.create(wsId, ctrId, alex.id);
		const own = await t.deps.chats.create(wsId, ctrId, hannah.id);
		const first = await say(alex, shared.id, "From Alex");
		expect(first).toMatchObject({ provider: "grok", apiKey: ALEX_KEY });
		const second = await say(hannah, own.id, "From Hannah");
		expect(second).toMatchObject({ provider: "grok", apiKey: HANNAH_KEY });
		const third = await say(alex, shared.id, "Alex again");
		expect(third.apiKey).toBe(ALEX_KEY);

		for (const { params } of turns) {
			expect(String(params.prompt)).not.toContain(ALEX_KEY);
			expect(String(params.prompt)).not.toContain(HANNAH_KEY);
			expect(params.credentials).toBeUndefined();
		}

		const rows = JSON.stringify([await t.deps.db.select().from(agentAccount), await t.deps.db.select().from(chatMessage), await t.deps.db.select().from(chat), await t.deps.db.select().from(secret)]);
		expect(rows).not.toContain(ALEX_KEY);
		expect(rows).not.toContain(HANNAH_KEY);
		expect(logged.join("")).not.toContain(ALEX_KEY);
		expect(logged.join("")).not.toContain(HANNAH_KEY);
	});

	test("Gemini on a key: the turn gets it, and nothing keeps it in the open", async () => {
		const key = "gemini-alex-key-aaaaaaaaaaaaa";
		const added = await alex.post("/v1/agent-accounts", { provider: "gemini", apiKey: key });
		expect(await added.json()).toMatchObject({ provider: "gemini", auth: "api_key", status: "active" });
		const own = await t.deps.chats.create(wsId, ctrId, alex.id);
		expect(await say(alex, own.id, "From Alex", "gemini")).toMatchObject({ provider: "gemini", apiKey: key });
		expect(JSON.stringify([await t.deps.db.select().from(agentAccount), await t.deps.db.select().from(secret)])).not.toContain(key);
		expect(logged.join("")).not.toContain(key);
	});

	test("a runner that has never heard of the agent: the turn says to update it", () => {
		const issue = AgentProvider.extract(["claude", "codex"]).safeParse("gemini").error!.issues[0]!.message;
		expect(providerUnknownToRunner({ code: "invalid_params", message: issue }, "gemini")).toContain("too old to run Gemini CLI");
		expect(providerUnknownToRunner({ code: "invalid_params", message: "prompt: too long" }, "gemini")).toBeNull();
		expect(providerUnknownToRunner(new Error("boom"), "gemini")).toBeNull();
	});
});
