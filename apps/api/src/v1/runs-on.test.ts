/**
 * "Runs on" in the start box and the workspace chat: a project made on another machine the workspace added has it as
 * its remote computer, and its agent is told to run its commands there. The workspace's own machine is the default; a
 * machine the workspace has not added, or one added for another project only, is refused.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container, project, workspaceRunner } from "../db/schema/index.ts";
import { afterWake, decideRunsOn, OVER_RUN_MINUTES, overRunMinutes, type RunMachine, type RunsOnInput, runLimit, WAKE_FALLBACK_MS } from "../lib/runs-on.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { needsLine } from "../lib/chat/prompt.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let home: string;
let mac: string;
let stranger: string;
let lent: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	home = await t.addRunner(orgId, { name: "northport-01" });
	mac = await t.addRunner(orgId, { name: "studio-mac" });
	stranger = await t.addRunner(orgId, { name: "elsewhere" });
	lent = await t.addRunner(orgId, { name: "lent" });
	wsId = await t.addWorkspace(orgId, alex, { runnerId: home });
	fakeRunner(t, home);
	await t.deps.db.insert(workspaceRunner).values({ workspaceId: wsId, runnerId: mac, source: "settings" });
	const [other] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "other", title: "Other", instructions: "x" }).returning();
	await t.deps.db.insert(workspaceRunner).values({ workspaceId: wsId, runnerId: lent, containerId: other!.id, source: "chat" });
}, 60_000);
afterAll(() => t.close());

const make = (runnerId?: string) => alex.post(`/v1/workspaces/${wsId}/containers`, { title: "Build the app", instructions: "Build it", start: false, ...(runnerId ? { runnerId } : {}) });
const remoteOf = async (id: string) => (await t.deps.db.select({ remote: container.remoteRunnerId }).from(container).where(eq(container.id, id)))[0]!.remote;

describe("Runs on", () => {
	test("a machine the workspace added is the project's remote computer", async () => {
		const made = await json<{ id: string }>(make(mac));
		expect(await remoteOf(made.id)).toBe(mac);
	});

	test("the workspace's own machine, or none, is the default: no remote computer", async () => {
		expect(await remoteOf((await json<{ id: string }>(make(home))).id)).toBeNull();
		expect(await remoteOf((await json<{ id: string }>(make())).id)).toBeNull();
	});

	test("a machine the workspace has not added, or one lent to another project, is refused", async () => {
		expect((await make(stranger)).status).toBe(400);
		expect((await make(lent)).status).toBe(400);
	});

	test("the agent is told where its commands run", () => {
		expect(needsLine({ runnerKind: "official", driver: "docker", gpu: false, gpuOnRunner: false, canManageWorkspace: false, project: true, runsOn: "studio-mac" })).toContain("This project runs on studio-mac");
	});
});

describe("Runs on, on a ticket", () => {
	test("the workspace's computers say which is its own and which every project may run on", async () => {
		const out = await json<{ entities: { id: string; components: { Tags?: { data: { tags: string[] } } } }[] }>(alex.get(`/v1/workspaces/${wsId}/entities?kind=computer`));
		const tagOf = (id: string) => out.entities.find((e) => e.id === `computer:${id}`)?.components.Tags?.data.tags ?? [];
		expect([tagOf(home), tagOf(mac), tagOf(lent), tagOf(stranger)]).toEqual([["home"], ["allowed"], [], []]);
	});

	test("a ticket keeps the machine without anyone set to work on it", async () => {
		const made = await json<{ id: string }>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Port to macOS" }));
		await json(alex.patch(`/v1/tasks/${made.id}`, { agent: { runnerId: mac } }));
		const entity = await json<{ components: { Agent?: { data: { runnerId?: string } } } }>(alex.get(`/v1/workspaces/${wsId}/entities/task:${made.id}`));
		expect(entity.components.Agent?.data.runnerId).toBe(mac);
	});
});

describe("Runs on, by the rules (DM35)", () => {
	const at = new Date("2026-12-30T10:00:00Z");
	const machines: RunMachine[] = [
		{ id: "m_home", name: "northport-01", kind: "computer", online: true },
		{ id: "m_mac", name: "studio-mac", kind: "computer", online: true },
		{ id: "m_box", name: "box-1", kind: "box", online: false },
	];
	const base = (over: Partial<RunsOnInput> = {}): RunsOnInput => ({ org: { runDefault: "own_machine", wakeOfflineBoxes: true }, runs: null, homeId: "m_home", machines, now: at, ...over });

	test("the org's default, then the project's, then tests, then a pick", () => {
		expect(decideRunsOn(base())).toEqual({ kind: "run", machineId: "m_home", why: "org" });
		expect(decideRunsOn(base({ runs: { default: "studio-mac" } }))).toEqual({ kind: "run", machineId: "m_mac", why: "project" });
		expect(decideRunsOn(base({ runs: { default: "studio-mac", tests: { on: "own_machine" } }, tests: true }))).toEqual({ kind: "run", machineId: "m_home", why: "tests" });
		expect(decideRunsOn(base({ runs: { default: "studio-mac" }, picked: "m_home" }))).toEqual({ kind: "run", machineId: "m_home", why: "picked" });
	});

	test("a sleeping box is woken, and after 5 minutes the run goes to the fallback", () => {
		const d = decideRunsOn(base({ org: { runDefault: "remote_box", wakeOfflineBoxes: true }, runs: { fallback: "studio-mac" } }));
		if (d.kind !== "wake") throw new Error(`expected wake, got ${d.kind}`);
		expect(d.machineId).toBe("m_box");
		expect(d.fallbackAt.getTime() - at.getTime()).toBe(WAKE_FALLBACK_MS);
		expect(afterWake(d, false, new Date(at.getTime() + 60_000))).toBe(d);
		expect(afterWake(d, true, new Date(at.getTime() + 60_000))).toEqual({ kind: "run", machineId: "m_box", why: "project" });
		expect(afterWake(d, false, d.fallbackAt)).toEqual({ kind: "run", machineId: "m_mac", why: "fallback" });
	});

	test("a box the org does not wake, or an offline machine, goes to the fallback straight away", () => {
		expect(decideRunsOn(base({ org: { runDefault: "remote_box", wakeOfflineBoxes: false } }))).toEqual({ kind: "run", machineId: "m_home", why: "fallback" });
		const offline = machines.map((m) => (m.id === "m_mac" ? { ...m, online: false } : m));
		expect(decideRunsOn(base({ machines: offline, runs: { default: "studio-mac" } }))).toEqual({ kind: "run", machineId: "m_home", why: "fallback" });
		expect(decideRunsOn(base({ machines: offline.map((m) => ({ ...m, online: false })), runs: { default: "studio-mac" } })).kind).toBe("none");
	});

	test("a run is held to max_minutes, and stopping there says Over run-minutes", () => {
		expect(runLimit({ maxMinutes: 20 }, 60, 30)).toEqual({ minutes: 20, capped: true });
		expect(runLimit({ maxMinutes: 90 }, undefined, 30)).toEqual({ minutes: 30, capped: false });
		expect(runLimit(null, 45, 30)).toEqual({ minutes: 45, capped: false });
		expect(overRunMinutes(at, { maxMinutes: 20 }, new Date(at.getTime() + 20 * 60_000))).toBe(true);
		expect(overRunMinutes(at, { maxMinutes: 20 }, new Date(at.getTime() + 19 * 60_000))).toBe(false);
		expect(OVER_RUN_MINUTES).toBe("Over run-minutes");
	});

	test("a project whose [runs] default names a machine makes its projects there", async () => {
		fakeRunner(t, mac);
		await t.deps.db.update(project).set({ runs: { default: "studio-mac" } }).where(eq(project.id, wsId));
		try {
			expect(await remoteOf((await json<{ id: string }>(make())).id)).toBe(mac);
			expect(await remoteOf((await json<{ id: string }>(make(home))).id)).toBeNull();
		} finally {
			await t.deps.db.update(project).set({ runs: null }).where(eq(project.id, wsId));
		}
	});
});
