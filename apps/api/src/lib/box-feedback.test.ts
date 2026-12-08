/**
 * `yard feedback` from a box (`box.call` op `feedback`): refused while the organization has not let agents send
 * feedback (the default), stored as the person's and marked as sent by an agent, with the runner's details, once it
 * has, and at most five per turn.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { container, feedback, org, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli, FEEDBACK_PER_TURN } from "./box-cli.ts";

let t: TestApp;
let alex: TestUser;
let orgId: string;
let wsId: string;
let runnerId: string;
let cli: BoxCli;
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

type Answer = { ok: true; data: { id: string } } | { ok: false; code: string; error: string };
/** What the runner relays from a box of project `menu`, for a turn. */
function call(turn: string, request: Record<string, unknown>): Promise<Answer> {
	const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: "menu", kind: "turn", ref: turn, ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: "menu", session, request: BoxCliOp.parse(request) }).then(
		(data: { id: string }) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", createdBy: alex.id });
	t.deps.links.capabilities = () => caps;
	cli = new BoxCli(t.deps);
});
afterAll(() => t.close());

describe("yard feedback", () => {
	test("is refused while the organization has not turned it on", async () => {
		const answer = await call("turn-1", { op: "feedback", title: "No psql", details: "psql: command not found", area: "environment" });
		expect(answer).toMatchObject({ ok: false, code: "agent_feedback_off" });
		if (!answer.ok) expect(answer.error).toContain("offer a feedback card instead");
		expect(await t.deps.db.select().from(feedback)).toHaveLength(0);
	});

	test("is stored as sent by an agent, with the runner's details, once it is on", async () => {
		// Only admins change it, through the org settings.
		expect((await alex.patch(`/v1/orgs/${orgId}`, { agentFeedback: true })).status).toBe(200);
		expect((await (await alex.get(`/v1/orgs/${orgId}`)).json()) as { agentFeedback: boolean }).toMatchObject({ agentFeedback: true });
		const answer = await call("turn-1", { op: "feedback", title: "No psql", details: "psql: command not found", area: "environment" });
		expect(answer.ok).toBe(true);
		const [row] = await t.deps.db.select().from(feedback).where(eq(feedback.id, answer.ok ? answer.data.id : ""));
		expect(row).toMatchObject({ userId: alex.id, kind: "bug", title: "No psql", body: "psql: command not found", workspaceId: wsId });
		expect(row!.context).toMatchObject({ by: "agent", area: "environment", orgId, workspaceId: wsId, runner: { kind: "org", driver: "docker", os: "linux" } });
		expect(row!.context?.containerId).toBeString();
	});

	test(`stops after ${FEEDBACK_PER_TURN} in one turn`, async () => {
		for (let i = 1; i < FEEDBACK_PER_TURN; i++) expect((await call("turn-1", { op: "feedback", title: `Gap ${i}` })).ok).toBe(true);
		expect(await call("turn-1", { op: "feedback", title: "One too many" })).toMatchObject({ ok: false, code: "feedback_limit" });
		// The next turn starts again.
		expect((await call("turn-2", { op: "feedback", title: "Another turn" })).ok).toBe(true);
	});

	test("the API never takes `by` from a person's request", async () => {
		await t.deps.db.update(org).set({ agentFeedback: false }).where(eq(org.id, orgId));
		const res = await alex.post("/v1/feedback", { kind: "bug", title: "From the button", context: { by: "agent", workspaceId: wsId } });
		expect(res.status).toBe(200);
		const [row] = await t.deps.db.select().from(feedback).where(eq(feedback.id, ((await res.json()) as { id: string }).id));
		expect(row!.context?.by).toBeUndefined();
	});
});

describe("yard feedback connect", () => {
	type Connect = { workspace: string; settingsUrl: string; canEdit: boolean; variable: string; form: null | { published: boolean; slug: string; email: string; submitUrl: string; publicUrl: string }; fields: { name: string }[] };
	const connect = async () => {
		const answer = (await call("turn-3", { op: "feedback.connect" })) as unknown as { ok: true; data: Connect };
		expect(answer.ok).toBe(true);
		return answer.data;
	};

	test("says there is no form yet, with where to set one up", async () => {
		const d = await connect();
		expect(d).toMatchObject({ workspace: "atlas", canEdit: true, variable: "YARD_FEEDBACK_URL", form: null });
		expect(d.settingsUrl).toEndWith("/w/atlas/feedback");
		expect(d.fields.map((f) => f.name)).toEqual(["kind", "title", "body", "name", "email", "page"]);
	});

	test("gives the form's submit address once it is saved, and whether it is published", async () => {
		expect((await alex.put(`/v1/workspaces/${wsId}/feedback/form`, { title: "Atlas feedback", slug: "atlas-app", email: "optional" })).status).toBe(200);
		expect((await connect()).form).toMatchObject({ published: false, slug: "atlas-app", email: "optional" });
		expect((await alex.put(`/v1/workspaces/${wsId}/feedback/form`, { published: true })).status).toBe(200);
		const { form } = await connect();
		expect(form).toMatchObject({ published: true });
		expect(form!.submitUrl).toEndWith("/v1/feedback-forms/atlas-app");
		expect(form!.publicUrl).toContain("/feedback/atlas-app");
		// What the agent wires the app to takes an entry without a key.
		const sent = await t.request(new URL(form!.submitUrl).pathname, { method: "POST", origin: null, json: { kind: "bug", title: "From the app", page: "/checkout" } });
		expect(sent.status).toBe(200);
	});
});
