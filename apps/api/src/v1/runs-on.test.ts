/**
 * "Runs on" in the start box and the workspace chat: a project made on another machine the workspace added has it as
 * its remote computer, and its agent is told to run its commands there. The workspace's own machine is the default; a
 * machine the workspace has not added, or one added for another project only, is refused.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container, workspaceRunner } from "../db/schema/index.ts";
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
