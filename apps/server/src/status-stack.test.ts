/**
 * An AI postmortem draft end to end: "Draft postmortem" collects the incident's evidence with the workspace's secrets
 * masked, asks the requester's own (scripted) agent account in a one-shot turn, keeps only claims that cite real
 * evidence, and changes nothing in the postmortem until a person applies chosen fields.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentAccount, AgentLoginState } from "@yard/shared/contract";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { sealSecret } from "@yard/shared/vault";
import type { TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const SECRET = "sk-live-0123456789abcdef";
let stack: TestStack;
let alex: Person;
let incidentId: string;
let wsIdOf = "";
let runnerOf: { test: TestRunner } | null = null;

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const runner = await stack.startRunner(alex, orgId);
	const wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Shop", runnerId: runner.runnerId } })).id;
	wsIdOf = wsId;
	runnerOf = runner;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
	await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
	await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in URL");
	await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
	await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "signed in");

	// A secret of the workspace's monitors, which someone pasted into an update by mistake.
	const env = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/monitors/environments`, { json: { name: "production" } });
	// Sealed in the browser to the org vault (decision 22): only a runner can open it, and it masks the evidence.
	await until(async () => (await alex.json<{ vault: unknown }>(`/v1/workspaces/${wsId}/vault`)).vault !== null, 8000, "the org vault");
	const vault = await alex.json<{ orgId: string; vault: { id: string; publicKey: string } }>(`/v1/workspaces/${wsId}/vault`);
	await alex.json(`/v1/monitors/environments/${env.id}/vars/API_KEY`, { method: "PUT", json: { value: null, secret: true, sealed: await sealSecret(vault.vault, "org", vault.orgId, SECRET) } });
	const page = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/status-pages`, { json: { title: "Shop status" } });
	const incident = await alex.json<{ id: string }>(`/v1/status-pages/${page.id}/incidents`, { json: { title: "Checkout failing", body: `Payments time out. We rotated ${SECRET} to be safe.` } });
	incidentId = incident.id;
	// What the scripted agent answers: one claim citing real evidence, one citing evidence that does not exist.
	const answer = { summary: "Card payments timed out for a while.", rootCause: "The gateway was slow.", observations: [{ text: "People reported payment timeouts.", citations: ["ev1"] }, { text: "The database was down.", citations: ["ev99"] }], hypotheses: [{ text: "The gateway was overloaded.", citations: ["ev1"] }], actionItems: ["Add a gateway timeout alert"] };
	await alex.json(`/v1/incidents/${incidentId}/updates`, { json: { status: "identified", body: `Draft notes for the agent.\n@@answer ${JSON.stringify(answer)}` } });
});
afterAll(() => stack.stop());

describe("AI postmortem drafts", () => {
	test("a draft runs on the requester's agent, drops uncited claims, masks secrets and leaves the postmortem alone until applied", async () => {
		const pending = await alex.request(`/v1/incidents/${incidentId}/drafts`, { json: { kind: "postmortem" } });
		expect(pending.status).toBe(202);
		const { id } = (await pending.json()) as { id: string };
		await until(async () => (await alex.json<{ status: string }>(`/v1/incident-drafts/${id}`)).status !== "pending", 30_000, "the draft");
		const draft = await alex.json<{ status: string; agent: string; dropped: number; draft: { observations: { text: string }[]; hypotheses: unknown[]; summary: string }; evidence: unknown[] }>(`/v1/incident-drafts/${id}`);
		expect(draft.status).toBe("ready");
		expect(draft.agent).toBe("fake");
		expect(draft.draft.observations.map((o) => o.text)).toEqual(["People reported payment timeouts."]);
		expect(draft.draft.hypotheses).toHaveLength(1);
		expect(draft.dropped).toBe(1);
		expect(JSON.stringify(draft.evidence)).not.toContain(SECRET);

		const before = await alex.json<{ summary: string | null }>(`/v1/incidents/${incidentId}/postmortem`);
		expect(before.summary ?? null).toBeNull();
		await alex.json(`/v1/incident-drafts/${id}/apply`, { json: { fields: ["summary", "actionItems"] } });
		const after = await alex.json<{ summary: string; rootCause: string | null; actionItems: { title: string }[]; published: boolean }>(`/v1/incidents/${incidentId}/postmortem`);
		expect(after.summary).toBe("Card payments timed out for a while.");
		expect(after.rootCause ?? null).toBeNull();
		expect(after.actionItems.map((a) => a.title)).toEqual(["Add a gateway timeout alert"]);
		expect(after.published).toBe(false);
	}, 60_000);

	test("yard incident in a box: list, post an update, draft a postmortem to read in the same turn", async () => {
		const r = runnerOf!.test.runner;
		const box = r.boxes.spec(r.account(wsIdOf), null);
		const release = r.boxCli.hold(box);
		mkdirSync(join(box.runDir, "cli"), { recursive: true });
		const yard = async (...argv: string[]) => {
			const session = stack.api.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsIdOf, container: null, kind: "turn", ref: "evc_inc", ttlMs: 60_000 });
			const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], { env: { ...process.env, YARD_BOX_SESSION: session, YARD_RUN_DIR: box.runDir }, cwd: box.home, stdout: "pipe", stderr: "pipe" });
			const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
			return { code: await proc.exited, out, err };
		};
		try {
			expect((await yard("incident", "list")).out).toContain("Checkout failing");
			expect((await yard("incident", "update", incidentId, "monitoring", "Payments work again.")).code).toBe(0);
			const drafted = await yard("incident", "postmortem", incidentId);
			expect(drafted.code).toBe(0);
			expect(drafted.out).toContain("observed: People reported payment timeouts.");
			expect(drafted.out).toContain("claim without evidence dropped");
		} finally {
			release();
		}
	}, 60_000);
});
