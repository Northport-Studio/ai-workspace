/**
 * An API-key account may name its own endpoint (an OpenAI-compatible one; Anthropic-compatible for Claude) and model:
 * stored in plain on the account, editable without touching the key, never for Cursor or a sign-in, and carried into
 * the turn's params. The key itself is never returned.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { AgentAccount } from "@yard/shared/contract";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
const KEY = "sk-deepseek-0123456789abcdef";
type Catalog = { agents: { provider: string; models: { id: string }[]; defaultModel: string; efforts: string[] }[] };

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
});
afterAll(() => t.close());

test("a key account with a base URL and model: stored, returned, and the one model it offers", async () => {
	const made = await alex.post("/v1/agent-accounts", { provider: "qwen", apiKey: KEY, baseUrl: "https://api.deepseek.com/v1/", model: "deepseek-chat" });
	expect(made.status).toBe(200);
	const text = await made.clone().text();
	const account = (await made.json()) as AgentAccount;
	expect(account).toMatchObject({ provider: "qwen", auth: "api_key", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" });
	expect(text).not.toContain(KEY);

	const catalog = ((await (await alex.get("/v1/agent/catalog")).json()) as Catalog).agents.find((a) => a.provider === "qwen")!;
	expect(catalog).toMatchObject({ models: [{ id: "deepseek-chat" }], defaultModel: "deepseek-chat", efforts: [] });

	const { agents } = t.deps;
	// Whatever the workspace's default, the turn runs the account's model on its endpoint; a model picked for the turn is said to be dropped.
	const resolved = await agents.resolve(alex.id, {}, { provider: "qwen", model: "qwen3-coder-plus" });
	expect(resolved).toMatchObject({ provider: "qwen", model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1", apiKey: KEY });
	expect(resolved.droppedModel).toBeUndefined();
	expect(await agents.resolve(alex.id, { provider: "qwen", model: "qwen3-coder-flash" })).toMatchObject({ model: "deepseek-chat", droppedModel: "qwen3-coder-flash" });
	expect(await agents.turnSecrets(resolved, alex.id, "", "")).toMatchObject({ apiKey: KEY, baseUrl: "https://api.deepseek.com/v1" });

	const listed = await (await alex.get("/v1/agent-accounts")).text();
	expect(listed).toContain("api.deepseek.com");
	expect(listed).not.toContain(KEY);
});

test("PATCH changes the label, base URL and model and leaves the key alone", async () => {
	const made = (await (await alex.post("/v1/agent-accounts", { provider: "opencode", apiKey: KEY })).json()) as AgentAccount;
	expect(made).toMatchObject({ baseUrl: null, model: null });
	const before = await t.deps.secrets.read("user", alex.id, `agent:${made.id}`);

	const res = await alex.patch(`/v1/agent-accounts/${made.id}`, { label: "Local Ollama", baseUrl: "http://192.168.1.20:11434/v1", model: "qwen3-coder:30b" });
	expect(res.status).toBe(200);
	const text = await res.clone().text();
	expect(text).not.toContain(KEY);
	expect((await res.json()) as AgentAccount).toMatchObject({ label: "Local Ollama", baseUrl: "http://192.168.1.20:11434/v1", model: "qwen3-coder:30b" });
	expect(await t.deps.secrets.read("user", alex.id, `agent:${made.id}`)).toEqual(before);

	// Left out stays; null clears.
	const cleared = (await (await alex.patch(`/v1/agent-accounts/${made.id}`, { model: null })).json()) as AgentAccount;
	expect(cleared).toMatchObject({ label: "Local Ollama", baseUrl: "http://192.168.1.20:11434/v1", model: null });
	// Someone else's account is not found.
	const hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	expect((await hannah.patch(`/v1/agent-accounts/${made.id}`, { label: "Mine" })).status).toBe(404);
});

test("bad addresses, Cursor and sign-in accounts are refused", async () => {
	for (const baseUrl of ["ftp://example.com/v1", "http://api.deepseek.com/v1", "not a url", "http://169.254.169.254/v1", "https://user:pw@example.com/v1"]) {
		expect((await alex.post("/v1/agent-accounts", { provider: "codex", apiKey: KEY, baseUrl })).status).toBe(400);
	}
	for (const baseUrl of ["http://localhost:11434/v1", "http://ollama:11434/v1", "http://10.0.0.5:8000/v1", "http://100.101.102.103:8000/v1"]) {
		const res = await alex.post("/v1/agent-accounts", { provider: "codex", apiKey: KEY, baseUrl });
		expect(res.status).toBe(200);
		await alex.delete(`/v1/agent-accounts/${((await res.json()) as AgentAccount).id}`);
	}
	const cursor = await alex.post("/v1/agent-accounts", { provider: "cursor", apiKey: KEY, baseUrl: "https://api.example.com/v1" });
	expect(cursor.status).toBe(400);
	expect(((await cursor.json()) as { code: string }).code).toBe("endpoint_unsupported");

	const login = (await (await alex.post("/v1/agent-accounts", { provider: "claude" })).json()) as AgentAccount;
	const refused = await alex.patch(`/v1/agent-accounts/${login.id}`, { baseUrl: "https://api.example.com" });
	expect(refused.status).toBe(400);
	expect(((await refused.json()) as { code: string }).code).toBe("endpoint_needs_key");
	expect((await alex.patch(`/v1/agent-accounts/${login.id}`, { label: "Work Claude" })).status).toBe(200);
});
