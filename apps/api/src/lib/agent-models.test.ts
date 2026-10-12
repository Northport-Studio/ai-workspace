/**
 * Codex's models follow what its CLI offers the account: the catalog lists them once the CLI said, a turn runs with no
 * model unless one was picked, and a model the account is not offered (an old default such as gpt-5-codex, which a
 * ChatGPT sign-in refuses with a 400) gives way to the CLI's default instead of failing.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let accountId: string;
type Catalog = { agents: { provider: string; models: { id: string }[]; defaultModel: string; efforts: string[] }[] };
const codexEntry = async () => ((await (await alex.get("/v1/agent/catalog")).json()) as Catalog).agents.find((a) => a.provider === "codex")!;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const made = await alex.post("/v1/agent-accounts", { provider: "codex", apiKey: "sk-test-0123456789abcdef" });
	expect(made.status).toBe(200);
	accountId = ((await made.json()) as { id: string }).id;
});
afterAll(() => t.close());

test("until the CLI said, Codex lists the models its CLI lists by default, with no default model of its own", async () => {
	const entry = await codexEntry();
	expect(entry.defaultModel).toBe("");
	expect(entry.models.map((m) => m.id)).toContain("gpt-6.1-sol");
	expect(entry.models.map((m) => m.id)).not.toContain("gpt-5-codex");

	const { agents } = t.deps;
	// Nothing picked: no model, so the CLI runs its own default; and the runner is asked what the account is offered.
	expect(await agents.resolve(alex.id, { provider: "codex" })).toMatchObject({ provider: "codex", model: null, discoverModels: true });
	// An old default saved on a workspace gives way to the CLI's default instead of failing with a 400.
	const old = await agents.resolve(alex.id, {}, { provider: "codex", model: "gpt-5-codex" });
	expect(old).toMatchObject({ model: null, droppedModel: "gpt-5-codex" });
});

test("once the CLI said what the account is offered, the catalog and the turns follow it", async () => {
	const { agents } = t.deps;
	await agents.saveModels(accountId, [
		{ id: "gpt-6-luna", name: "GPT-6-Luna", efforts: ["low", "medium", "high"] },
		{ id: "gpt-5.5", name: "GPT-5.5", efforts: ["low", "medium", "high", "xhigh"] },
	]);
	const entry = await codexEntry();
	expect(entry.models.map((m) => m.id)).toEqual(["gpt-6-luna", "gpt-5.5"]);
	expect(entry.efforts).toEqual(["low", "medium", "high", "xhigh"]);

	expect(await agents.resolve(alex.id, { provider: "codex", model: "gpt-6-luna" })).toMatchObject({ model: "gpt-6-luna" });
	const picked = await agents.resolve(alex.id, { provider: "codex", model: "gpt-6-astra" });
	expect(picked).toMatchObject({ model: null, droppedModel: "gpt-6-astra" });
	expect(picked.discoverModels).toBeUndefined();
	// Another person's catalog is their own.
	const hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	const theirs = ((await (await hannah.get("/v1/agent/catalog")).json()) as Catalog).agents.find((a) => a.provider === "codex")!;
	expect(theirs.models.map((m) => m.id)).toContain("gpt-6.1-sol");
});
