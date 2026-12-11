/**
 * Agents from mods (round 3, `agents` in mod.json): an imported mod's agent is offered nowhere until its mod is on and
 * an org admin allows `agent: <name>`; then the catalog of the workspace lists it, it can be added to the crew, the
 * crew picks it with no account, and a turn's params carry its files, its command and no key it does not have.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ModSetupDto } from "@yard/shared/contract";
import { modSource } from "../db/schema/index.ts";
import { modAgentTurnParams } from "../lib/mods/agents.ts";
import { setKv } from "../lib/mods/catalog.ts";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

const FILES = {
	"mod.json": JSON.stringify({
		id: "llm",
		name: "Local models",
		version: "1.0.0",
		needs: ["agent: local"],
		kv: { server: { scope: "org" } },
		setup: "setup.yaml",
		agents: { local: { label: "Local model", command: ["bun", "agent/acp.ts"], env: { LLM_URL: "server.url" } } },
	}),
	"setup.yaml": "steps:\n  - type: field\n    key: server\n    label: Server\n    inputs:\n      - { name: url, label: Address, required: true }\n",
	"agent/acp.ts": "console.log('hello');\n",
	"views/page.json": "{}",
};
const PROVIDER = "mod:llm.local";

describe("an imported mod's agent", () => {
	let t: TestApp;
	let alex: TestUser;
	let orgId: string;
	let wsId: string;
	let base: string;
	const json = okJson;
	const catalog = async () => (await json<{ agents: { provider: string; name: string; mod?: string; login: string }[] }>(alex.get(`/v1/agent/catalog?workspace=${wsId}`))).agents;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = await t.createOrg(alex, "Northport");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId: await t.addRunner(orgId, { name: "northport-01" }) });
		base = `/v1/workspaces/${wsId}`;
		await t.deps.db.insert(modSource).values({ orgId, modId: "llm", home: "workspace", homeId: wsId, files: FILES, rev: 1 });
		await json(alex.put(`${base}/mods/llm/enabled`, { scope: "workspace", enabled: true }));
	});
	afterAll(() => t.close());

	test("before consent it is nowhere: not in the catalog, not addable, not picked", async () => {
		expect((await catalog()).some((a) => a.provider === PROVIDER)).toBe(false);
		expect((await alex.post(`${base}/agents`, { provider: PROVIDER, name: "Local" })).status).toBe(412);
		await expect(t.deps.crew.pick(alex.id, { provider: PROVIDER }, { workspaceId: wsId })).rejects.toMatchObject({ status: 412 });
		await expect(modAgentTurnParams(t.deps, { orgId, workspaceId: wsId, userId: alex.id }, PROVIDER, "r")).rejects.toMatchObject({ code: "agent_not_connected" });
	});

	test("allowed: in the workspace's catalog only, added to the crew and picked with no account", async () => {
		const setup = await json<ModSetupDto>(alex.put(`${base}/mods/llm/consent`, { allow: true }));
		expect(setup.consent?.allowed).toEqual(["agent: local"]);
		expect((await catalog()).find((a) => a.provider === PROVIDER)).toMatchObject({ name: "Local model", mod: "llm", login: "none" });
		// Outside a workspace, Yard's own agents only.
		const everywhere = await json<{ agents: { provider: string }[] }>(alex.get("/v1/agent/catalog"));
		expect(everywhere.agents.some((a) => a.provider.startsWith("mod:"))).toBe(false);

		const added = await json<{ id: string; provider: string }>(alex.post(`${base}/agents`, { provider: PROVIDER, name: "Local" }));
		expect(added.provider).toBe(PROVIDER);
		const pick = await t.deps.crew.pick(alex.id, { provider: PROVIDER }, { workspaceId: wsId });
		expect(pick).toMatchObject({ provider: PROVIDER, account: null });
	});

	test("a turn's params carry its code and command, never its views; no key when it names none", async () => {
		const params = await modAgentTurnParams(t.deps, { orgId, workspaceId: wsId, userId: alex.id }, PROVIDER, "r");
		expect(params.modAgent).toMatchObject({ mod: "llm", command: ["bun", "agent/acp.ts"] });
		expect(Object.keys(params.modAgent!.files).sort()).toEqual(["agent/acp.ts", "mod.json", "setup.yaml"]);
		expect(params.modAgent!.env).toBeUndefined();
		expect(params.apiKey).toBeUndefined();
		expect(params.sealedApiKey).toBeUndefined();
		// The way a turn gets there: resolved with no account, its secrets are the mod's.
		const agent = await t.deps.agents.resolve(alex.id, { provider: PROVIDER }, { workspaceId: wsId });
		expect(agent).toMatchObject({ provider: PROVIDER, accountId: null });
		const secrets = await t.deps.agents.turnSecretsIn(agent, alex.id, wsId, "r");
		expect(secrets.modAgent?.command).toEqual(["bun", "agent/acp.ts"]);
	});

	test("its env is the org's setup answers", async () => {
		await setKv(t.deps.db, { orgId, modId: "llm", scope: "org", userId: alex.id }, "server", { url: " http://localhost:11434 " });
		const params = await modAgentTurnParams(t.deps, { orgId, workspaceId: wsId, userId: alex.id }, PROVIDER, "r");
		expect(params.modAgent!.env).toEqual({ LLM_URL: "http://localhost:11434" });
	});

	test("an unknown or malformed mod provider is refused at the door", async () => {
		expect((await alex.post(`${base}/agents`, { provider: "mod:llm.other", name: "Other" })).status).toBe(412);
		expect((await alex.post(`${base}/agents`, { provider: "mod:../x", name: "Bad" })).status).toBe(400);
	});
});
