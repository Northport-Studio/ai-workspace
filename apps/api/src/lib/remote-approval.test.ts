/**
 * The permission prompt of remote runs ("Asking first", docs/runner.md → Remote runs): nothing reaches another
 * computer before its owner, or whoever allowed it in the workspace, answers a preview of the run. Each answer is
 * recorded; "Always" answers stand until taken back; Deny and silence cancel the run.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RemoteRunDto, RemoteRunGrants } from "@yard/shared/contract";
import type { LinkMessage, RunnerCapabilities } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { container, inboxThread, orgMember, remoteRun, remoteRunDecision, workspaceMember } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { buildPreview, choiceOfLabel, promptKey, promptText } from "./remote-approval.ts";

let t: TestApp;
let alex: TestUser;
let carl: TestUser;
let bea: TestUser;
let orgA: string;
let orgB: string;
let ctrId: string;
let wsId: string;
let pcId: string;
/** What the target computer was sent, by method. */
const sent: { method: string; params: Record<string, unknown> }[] = [];

const WINDOWS: RunnerCapabilities = { os: "win32", arch: "x64", hostname: "pc", cpus: 4, memBytes: 8e9, docker: null, gpu: [], display: true, driver: "process", posixMode: "off", remoteRuns: true };

function connect(runnerId: string, capabilities: RunnerCapabilities, record = false) {
	const socket = {
		send(message: LinkMessage) {
			if (message.type !== "rpc.req") return;
			if (record) sent.push({ method: message.method, params: message.params as Record<string, unknown> });
			queueMicrotask(() => void t.deps.links.receive(runnerId, { type: "rpc.res", id: message.id, ok: true, result: { ok: true, shown: true, accepted: true, sha: "abc", size: 10 } }));
		},
		close() {
			t.deps.links.detach(runnerId, socket);
		},
	};
	t.deps.links.attach(runnerId, socket, { capabilities, version: "0.99.0", instance: "fake", protocol: 3 });
	return socket;
}
let pcSocket: ReturnType<typeof connect>;

const start = async (who: TestUser) => (await body(await who.post(`/v1/containers/${ctrId}/remote-runs`, { command: "dotnet test\ndotnet run -- --screenshot" }))) as RemoteRunDto;
const decide = (who: TestUser, runId: string, choice: string, org = orgA) => who.post(`/v1/orgs/${org}/remote-runs/${runId}/decision`, { choice });
const pending = async (who: TestUser) => ((await body(await who.get(`/v1/orgs/${orgA}/remote-runs/pending`))) as { runs: RemoteRunDto[] }).runs;
const cancel = (runId: string) => alex.post(`/v1/containers/${ctrId}/remote-runs/${runId}/cancel`);
const sentTo = (method: string, runId: string) => sent.filter((s) => s.method === method && (s.params.runId === runId || (s.params.preview as { runId?: string } | undefined)?.runId === runId));

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev");
	carl = await t.signUp("carl@northport.dev");
	bea = await t.signUp("bea@elsewhere.dev");
	orgA = await t.createOrg(alex, "Northport");
	orgB = await t.createOrg(bea, "Elsewhere");
	await t.deps.db.insert(orgMember).values({ orgId: orgA, userId: carl.id, role: "member" });
	// The bucket is stubbed: these tests are about who says yes, not about moving files.
	t.deps.storage.sign = async (_where, method, key) => `https://bucket.test/${method}/${key}`;

	const home = (await body(await alex.post(`/v1/orgs/${orgA}/runners`, { name: "home" }))).runner.id as string;
	pcId = (await body(await alex.post("/v1/me/runners", { name: "alex-pc" }))).runner.id as string;
	connect(home, { ...WINDOWS, os: "linux", driver: "docker", docker: "27", display: false });
	pcSocket = connect(pcId, WINDOWS, true);
	wsId = await t.addWorkspace(orgA, alex, { runnerId: home });
	await t.deps.db.insert(workspaceMember).values({ workspaceId: wsId, userId: carl.id, role: "editor" }).onConflictDoNothing();
	const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "win-app", title: "Windows app", instructions: "", status: "draft", createdBy: alex.id, needs: { desktop: true, os: "windows", why: "WinForms window" } }).returning();
	ctrId = ctr!.id;
	// Alex allows his own computer in the workspace; Carl starts the runs.
	expect((await alex.put(`/v1/workspaces/${wsId}/runners/${pcId}`, { containerId: null })).status).toBe(200);
	expect((await alex.put(`/v1/containers/${ctrId}/remote-runner`, { runnerId: pcId })).status).toBe(200);
});
afterAll(() => t.close());

describe("asking first", () => {
	test("concurrent web and desktop answers record one decision and dispatch at most once", async () => {
		for (const choices of [["once", "deny"], ["deny", "once"], ["once", "once"]] as const) {
			const run = await start(carl);
			const otherProcess = new (t.deps.remoteRuns.constructor as typeof import("./remote-runs.ts").RemoteRuns)(t.deps);
			const results = await Promise.allSettled([
				t.deps.remoteRuns.decide(run.id, choices[0], { userId: alex.id, via: "web" }),
				otherProcess.decide(run.id, choices[1], { userId: alex.id, via: "desktop" }),
			]);
			expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
			const decisions = await t.deps.db.select().from(remoteRunDecision).where(eq(remoteRunDecision.remoteRunId, run.id));
			expect(decisions).toHaveLength(1);
			expect(sentTo("remote.run", run.id)).toHaveLength(decisions[0]!.choice === "deny" ? 0 : 1);
			await cancel(run.id);
		}
	});

	test("a sent run whose end was never heard is sent again when its computer comes back, and stays one run", async () => {
		const run = await start(carl);
		expect((await decide(alex, run.id, "once")).status).toBe(200);
		expect(sentTo("remote.run", run.id)).toHaveLength(1);
		// The link drops and comes back: the runner's journal turns the second send into a replay, never a second run.
		pcSocket.close();
		pcSocket = connect(pcId, WINDOWS, true);
		for (let i = 0; i < 50 && sentTo("remote.run", run.id).length < 2; i++) await Bun.sleep(10);
		expect(sentTo("remote.run", run.id)).toHaveLength(2);
		const [row] = await t.deps.db.select().from(remoteRun).where(eq(remoteRun.id, run.id));
		expect(row!.state).toBe("running");
		await cancel(run.id);
	});

	test("a run waits for the computer's owner, with a preview of what would run, and nothing is sent before", async () => {
		const run = await start(carl);
		expect(run.state).toBe("queued");
		expect(run.approval).toMatchObject({ state: "waiting", approvers: [alex.id] });
		expect(run.approval!.preview).toMatchObject({ computer: { id: pcId, name: "alex-pc" }, project: { title: "Windows app" }, commands: ["dotnet test", "dotnet run -- --screenshot"], probe: false, files: { count: 0 } });
		expect(run.approval!.preview.returns).toContain("$YARD_OUT");
		expect(sentTo("remote.run", run.id)).toHaveLength(0);
		// The desktop app on that computer is asked too.
		expect(sentTo("remote.ask", run.id)).toHaveLength(1);
		// Only the approver sees it waiting; the Inbox has it, with the choices as answers.
		expect((await pending(alex)).map((r) => r.id)).toEqual([run.id]);
		expect(await pending(carl)).toEqual([]);
		const [thread] = await t.deps.db.select().from(inboxThread).where(eq(inboxThread.subjectKey, promptKey(run.id)));
		expect(thread!.offers[0]).toMatchObject({ kind: "answer", options: ["Run once", "Always for this project", "Deny", "Always on this computer"], ref: `remote_run:${run.id}` });

		// Someone who is not an approver, or another org, cannot answer it.
		expect((await decide(carl, run.id, "once")).status).toBe(404);
		expect((await decide(bea, run.id, "once", orgB)).status).toBe(404);

		const res = await decide(alex, run.id, "once");
		expect(res.status).toBe(200);
		expect(((await body(res)) as RemoteRunDto)).toMatchObject({ state: "running", approval: { state: "approved", choice: "once", via: "web" } });
		const [call] = sentTo("remote.run", run.id);
		expect(call!.params.approval).toMatchObject({ choice: "once", via: "web" });
		expect(sentTo("remote.settled", run.id)).toHaveLength(1);
		const [record] = await t.deps.db.select().from(remoteRunDecision).where(eq(remoteRunDecision.remoteRunId, run.id));
		expect(record).toMatchObject({ choice: "once", via: "web", decidedBy: alex.id, runnerName: "alex-pc" });
		expect(record!.summary).toContain("dotnet test");
		const [settled] = await t.deps.db.select().from(inboxThread).where(eq(inboxThread.subjectKey, promptKey(run.id)));
		expect(settled!.settledAt).not.toBeNull();
		// Answered once: a second answer is refused.
		expect((await decide(alex, run.id, "deny")).status).toBe(409);
		await cancel(run.id);
	});

	test("Run once does not stand: the next run asks again. Deny cancels it, with who said no", async () => {
		const run = await start(carl);
		expect(run.approval!.state).toBe("waiting");
		const out = (await body(await decide(alex, run.id, "deny"))) as RemoteRunDto;
		expect(out).toMatchObject({ state: "cancelled", approval: { state: "denied", choice: "deny" } });
		expect(out.error).toContain("Denied by");
		expect(sentTo("remote.run", run.id)).toHaveLength(0);
	});

	test("Always for this project stands for its later runs until taken back", async () => {
		const first = await start(carl);
		await decide(alex, first.id, "project");
		await cancel(first.id);
		const second = await start(carl);
		expect(second).toMatchObject({ state: "running", approval: { state: "standing", choice: "project", via: "standing" } });
		expect(sentTo("remote.run", second.id)[0]!.params.approval).toMatchObject({ via: "standing", choice: "project" });
		await cancel(second.id);

		const grants = ((await body(await alex.get(`/v1/orgs/${orgA}/remote-runs/grants`))) as RemoteRunGrants).grants;
		expect(grants).toHaveLength(1);
		expect(grants[0]).toMatchObject({ runnerName: "alex-pc", containerTitle: "Windows app", choice: "project" });
		// Carl neither gave it nor owns the computer: he does not see it, and cannot take it back.
		expect(((await body(await carl.get(`/v1/orgs/${orgA}/remote-runs/grants`))) as RemoteRunGrants).grants).toEqual([]);
		expect((await carl.delete(`/v1/orgs/${orgA}/remote-runs/grants/${grants[0]!.id}`)).status).toBe(404);
		expect((await alex.delete(`/v1/orgs/${orgA}/remote-runs/grants/${grants[0]!.id}`)).status).toBe(200);
		const third = await start(carl);
		expect(third.approval!.state).toBe("waiting");
		await cancel(third.id);
		const [row] = await t.deps.db.select().from(remoteRun).where(eq(remoteRun.id, third.id));
		// Cancelled while asking: the prompt goes, and its thread settles.
		expect(row!.approval!.state).toBe("expired");
	});

	test("answering in the Inbox decides it as the person who pressed it", async () => {
		const run = await start(carl);
		const [thread] = await t.deps.db.select().from(inboxThread).where(and(eq(inboxThread.subjectKey, promptKey(run.id))));
		const res = await alex.post(`/v1/inbox/${thread!.id}/offers/decide`, { answer: "Run once" });
		expect(res.status).toBe(200);
		const [row] = await t.deps.db.select().from(remoteRun).where(eq(remoteRun.id, run.id));
		expect(row).toMatchObject({ state: "running" });
		expect(row!.approval).toMatchObject({ state: "approved", via: "inbox" });
		await cancel(run.id);
	});

	test("answering in the desktop app on that computer counts only from that computer", async () => {
		const run = await start(carl);
		// Another runner saying yes changes nothing.
		const [home] = await t.deps.db.select({ runnerId: remoteRun.runnerId }).from(remoteRun).where(eq(remoteRun.id, run.id));
		expect(home!.runnerId).toBe(pcId);
		await t.deps.links.receive("rnr_not_it", { type: "event", name: "remote.decision", payload: { runId: run.id, choice: "once" } });
		await t.deps.links.receive(pcId, { type: "event", name: "remote.decision", payload: { runId: run.id, choice: "computer" } });
		for (let i = 0; i < 50; i++) {
			const [r] = await t.deps.db.select().from(remoteRun).where(eq(remoteRun.id, run.id));
			if (r!.state !== "queued") break;
			await Bun.sleep(20);
		}
		const [row] = await t.deps.db.select().from(remoteRun).where(eq(remoteRun.id, run.id));
		expect(row).toMatchObject({ state: "running" });
		expect(row!.approval).toMatchObject({ state: "approved", choice: "computer", via: "desktop" });
		await cancel(run.id);
		// Always on this computer: every project of the workspace runs there without asking, until taken back.
		const next = await start(carl);
		expect(next.approval!.state).toBe("standing");
		await cancel(next.id);
		const [grant] = ((await body(await alex.get(`/v1/orgs/${orgA}/remote-runs/grants`))) as RemoteRunGrants).grants;
		expect(grant).toMatchObject({ choice: "computer", containerId: null });
		await alex.delete(`/v1/orgs/${orgA}/remote-runs/grants/${grant!.id}`);
	});
});

describe("what the prompt shows", () => {
	test("counts and sizes every file sent, lists the first ones, and says when the list is cut", () => {
		const files = Array.from({ length: 150 }, (_, i) => ({ path: `src/f${i}.cs`, size: 100 }));
		const p = buildPreview({
			runId: "rrn_1",
			computer: { id: "rnr_1", name: "win" },
			project: { id: "ctr_1", title: "App" },
			workspace: { id: "ws_1", name: "Main" },
			requestedBy: { id: "usr_1", name: "Carl" },
			command: "dotnet test",
			probe: false,
			sources: [
				{ repo: "app", sha: "a1", size: 9000, fileCount: 150, fileBytes: 15_000, files },
				{ repo: "lib", sha: "b2", size: 9000, fileCount: 500, fileBytes: 50_000, files: files.slice(0, 100) },
			],
			maxOutputBytes: 1024,
			timeoutMinutes: 20,
			now: new Date("2027-01-01T10:00:00Z"),
		});
		expect(p.files).toMatchObject({ count: 650, bytes: 65_000, truncated: true });
		expect(p.files.list).toHaveLength(200);
		expect(p.files.list[0]!.path).toBe("app/src/f0.cs");
		expect(p.expiresAt).toBe("2027-01-01T10:30:00.000Z");
		expect(promptText(p)).toContain("$ dotnet test");
		expect(promptText(p)).toContain("Files sent: 650");
		expect(promptText(p)).toContain("Time limit: 20 minutes");
	});

	test("an Inbox answer maps back to its choice", () => {
		expect(choiceOfLabel("Always for this project")).toBe("project");
		expect(choiceOfLabel("deny")).toBe("deny");
		expect(choiceOfLabel("Sure")).toBeNull();
	});
});
