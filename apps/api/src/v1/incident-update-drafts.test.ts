/**
 * "Draft update" on an incident (w8): the agent is asked for the next public update from the health blocks' states;
 * the draft is shown for Accept / Edit / Discard, and only Accept posts it. The agent here is the fake runner's.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FLOW_SCHEMA, FlowBundle } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { automation } from "../db/schema/index.ts";
import { saveImported } from "../lib/automations/import.ts";
import { type FakeRunner, fakeRunner, until } from "../testing/fake-runner.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let runner: FakeRunner;
let incidentId: string;

const healthFlow = FlowBundle.parse({ schema: FLOW_SCHEMA, name: "api-health", title: "API health", kind: "healthcheck", steps: [{ id: "probe", name: "Probe", type: "script", run: "curl -f $URL" }, { id: "h", name: "Health", type: "health", from: ["probe"], component: "API" }] });

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId);
	const wsId = await t.addWorkspace(orgId, alex, { slug: "ops", name: "Ops", runnerId });
	const check = (await saveImported(t.deps, wsId, healthFlow, alex.id)).objectId;
	await t.deps.db.update(automation).set({ lastHealth: "degraded", lastRunAt: new Date() }).where(eq(automation.objectId, check));
	const page = await json(await alex.post(`/v1/workspaces/${wsId}/status-pages`, { title: "Northport" }));
	await json(await alex.post(`/v1/status-pages/${page.id}/components`, { name: "API", automationIds: [check] }));
	incidentId = (await json(await alex.post(`/v1/status-pages/${page.id}/incidents`, { title: "Slow API", body: "Requests are slow." }))).id;
	runner = fakeRunner(t, runnerId);
});
afterAll(() => t?.close());

/** Requests an update draft and has the fake agent answer `answer`. */
async function draftWith(answer: unknown) {
	const asked = runner.prompts.length;
	const res = await alex.post(`/v1/incidents/${incidentId}/drafts`, { kind: "update" });
	expect(res.status).toBe(202);
	const pending = (await res.json()) as { id: string; status: string };
	expect(pending.status).toBe("pending");
	await until(() => runner.events.length > asked, "the agent's turn");
	runner.events.at(-1)!({ type: "message", text: JSON.stringify(answer) });
	runner.ends.at(-1)!();
	await t.deps.status.drafts.settle();
	return { prompt: runner.prompts.at(-1)!, draft: await json(await alex.get(`/v1/incident-drafts/${pending.id}`)) };
}

describe("update drafts", () => {
	test("the agent is asked from the health blocks' states; Accept posts the edited update", async () => {
		const { prompt, draft } = await draftWith({ observations: [], hypotheses: [], update: "The API is slower than usual. We are looking into it.", status: "identified" });
		expect(prompt).toContain("public status update");
		expect(prompt).toContain("API is degraded now");
		expect(prompt).toContain('"health":"degraded"');
		expect(draft.kind).toBe("update");
		expect(draft.status).toBe("ready");
		expect(draft.draft.update).toBe("The API is slower than usual. We are looking into it.");
		expect(draft.draft.nextStatus).toBe("identified");
		expect(draft.evidence.some((e: { sourceType: string }) => e.sourceType === "health")).toBe(true);

		// Nothing is posted until Accept.
		let incident = await json(await alex.get(`/v1/incidents/${incidentId}`));
		expect(incident.updates).toHaveLength(1);

		const accepted = await json(await alex.post(`/v1/incident-drafts/${draft.id}/accept`, { body: "The API is slow. A fix is rolling out.", status: "monitoring" }));
		expect(accepted.draft.status).toBe("applied");
		expect(accepted.update.body).toBe("The API is slow. A fix is rolling out.");
		incident = await json(await alex.get(`/v1/incidents/${incidentId}`));
		expect(incident.status).toBe("monitoring");
		expect(incident.updates).toHaveLength(2);
		expect((await alex.post(`/v1/incident-drafts/${draft.id}/accept`, {})).status).toBe(409);
	});

	test("Accept without edits posts the draft as written; Discard posts nothing", async () => {
		const { draft } = await draftWith({ observations: [], hypotheses: [], update: "The API is back to normal.", status: "resolved" });
		const accepted = await json(await alex.post(`/v1/incident-drafts/${draft.id}/accept`, {}));
		expect(accepted.update.body).toBe("The API is back to normal.");
		expect(accepted.update.status).toBe("resolved");

		const { draft: other } = await draftWith({ observations: [], hypotheses: [], update: "Something else.", status: "investigating" });
		const discarded = await json(await alex.post(`/v1/incident-drafts/${other.id}/discard`));
		expect(discarded.status).toBe("discarded");
		expect((await alex.post(`/v1/incident-drafts/${other.id}/accept`, {})).status).toBe(409);
		const incident = await json(await alex.get(`/v1/incidents/${incidentId}`));
		expect(incident.updates).toHaveLength(3);
		expect(incident.status).toBe("resolved");
	});
});
