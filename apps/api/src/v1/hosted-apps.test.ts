/**
 * Hosted apps (plan A68, A69): the list with its runners and uptime, a deploy that writes `app.yaml` and the `app`
 * row (waiting while its runner has no hosting), the address check, and a password that is only ever stored hashed.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { DeployResult, HostedAppList, SubdomainAvailability } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { app, appUptimeBucket, runner } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { caps, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { deploySteps, subdomainRefusal, uptimeDays } from "./hosted-apps.ts";

let t: TestApp;
let ada: TestUser;
let orgId: string;
let wsId: string;
let hostId: string;
let laptopId: string;
const written: { method: string; params: Record<string, unknown> }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	ada = await t.signUp("ada@northport.dev", "Ada Shed");
	orgId = await t.createOrg(ada, "Northport");
	hostId = await t.addRunner(orgId, { name: "shed-host", hostingEnabled: true, hostingDomain: "northport.run" });
	laptopId = await t.addRunner(orgId, { name: "ada-laptop" });
	wsId = await t.addWorkspace(orgId, ada, { slug: "shed", name: "Shed", runnerId: hostId });
	fakeRunner(t, hostId, (method, params: Record<string, unknown>) => {
		written.push({ method, params });
		if (method === "objects.create") return { kind: "app", path: `.yard/apps/${params.stem as string}.app`, name: `${params.stem as string}.app`, stem: params.stem, title: params.title, madeBy: null, id: null, mtimeMs: 1, broken: false };
		if (method === "objects.read") return { content: "schema: yard/app@1\nname: remap\nbuild:\n  kind: service\n", encoding: "utf8", size: 40, truncated: false, mtimeMs: 5, schema: "yard/app@1" };
		if (method === "objects.write") return { ok: true, size: 50, mtimeMs: 6 };
		return { ok: true };
	});
	t.deps.links.capabilities = () => ({ ...caps, features: ["objects@1"] });
});
afterAll(() => t?.close());

describe("pure parts", () => {
	test("uptime by day: missing days are null, the span's share over the hours checked", () => {
		const now = new Date("2026-12-30T12:00:00Z");
		const s = uptimeDays([{ day: "2026-12-30", up: 3600 * 23, hours: 24 }, { day: "2026-12-29", up: 3600 * 24, hours: 24 }], now, 3);
		expect(s.days).toEqual([{ day: "2026-12-28", percent: null }, { day: "2026-12-29", percent: 100 }, { day: "2026-12-30", percent: 95.8 }]);
		expect(s.percent).toBe(97.9);
	});
	test("addresses", () => {
		expect(subdomainRefusal("remap")).toBeNull();
		expect(subdomainRefusal("Remap!")).toBe("invalid");
		expect(subdomainRefusal("api")).toBe("reserved");
	});
	test("a deploy waiting for its runner starts nothing", () => {
		expect(deploySteps("waiting", null).map((s) => s.state)).toEqual(["waiting", "pending", "pending", "pending", "pending"]);
		expect(deploySteps("deploying", "shed").at(-1)?.label).toBe("Post the link in #shed");
	});
});

describe("deploying a demo", () => {
	let appId = "";
	test("writes app.yaml, records the app, and answers its steps", async () => {
		const res = await ada.post(`/v1/projects/${wsId}/apps`, { runsOn: hostId, subdomain: "remap", access: "password", password: "open sesame", persistence: "reset_daily", title: "Remap" });
		expect(res.status).toBe(200);
		const body = (await res.json()) as DeployResult;
		appId = body.app.id;
		expect(body.app).toMatchObject({ subdomain: "remap", url: "https://remap.northport.run", status: "deploying", access: "password", persistence: "reset_daily", runsOn: { id: hostId, name: "shed-host", online: true } });
		expect(body.steps[0]?.state).toBe("running");
		const create = written.find((w) => w.method === "objects.create")!;
		expect(create.params.identity).toMatchObject({ subdomain: "remap", access: "password", persistence: "reset_daily", seed: "seed", runsOn: hostId });
		// The password is in neither the file nor the row as written.
		expect(JSON.stringify(create.params)).not.toContain("open sesame");
		const [row] = await t.deps.db.select().from(app).where(eq(app.objectId, appId));
		expect(row?.passwordHash).toBeTruthy();
		expect(row?.passwordHash).not.toContain("open sesame");
	});
	test("the address is taken now", async () => {
		const free = (await (await ada.get(`/v1/hosting/subdomains/remap/available?org=${orgId}`)).json()) as SubdomainAvailability;
		expect(free).toMatchObject({ available: false, reason: "taken", address: "remap.northport.run" });
		const mine = (await (await ada.get(`/v1/hosting/subdomains/remap/available?org=${orgId}&app=${appId}`)).json()) as SubdomainAvailability;
		expect(mine.available).toBe(true);
		expect((await ada.post(`/v1/projects/${wsId}/apps`, { runsOn: hostId, subdomain: "remap" })).status).toBe(409);
	});
	test("on a runner without hosting it waits", async () => {
		const res = (await (await ada.post(`/v1/apps/${appId}/deploy`, { runsOn: laptopId, subdomain: "remap", access: "org", persistence: "keep" })).json()) as DeployResult;
		expect(res.app.status).toBe("waiting");
		expect(res.steps[0]?.state).toBe("waiting");
		const write = written.find((w) => w.method === "objects.write")!;
		expect(write.params.content).toContain(`runsOn: ${laptopId}`);
		const [row] = await t.deps.db.select().from(app).where(eq(app.objectId, appId));
		expect(row?.passwordHash).toBeNull();
	});
	test("another org's runner is refused", async () => {
		const otherOrg = await t.createOrg(ada, "Elsewhere");
		const theirs = await t.addRunner(otherOrg, { name: "theirs", tokenHash: "h-theirs" });
		expect((await ada.post(`/v1/apps/${appId}/deploy`, { runsOn: theirs, subdomain: "remap" })).status).toBe(400);
	});
	test("the list: apps, runner tiles with their app counts, 14 days of uptime", async () => {
		await t.deps.db.insert(appUptimeBucket).values({ appId, hour: new Date(Date.now() - 3600_000), upSeconds: 3600, checks: 60 });
		const list = (await (await ada.get(`/v1/projects/${wsId}/apps`)).json()) as HostedAppList;
		expect(list.domain).toBe("northport.run");
		expect(list.apps[0]?.uptime.days).toHaveLength(14);
		expect(list.apps[0]?.uptime.percent).toBe(100);
		expect(list.runners.find((r) => r.id === laptopId)).toMatchObject({ apps: 1, hosting: false });
		const org = (await (await ada.get(`/v1/orgs/${orgId}/apps`)).json()) as HostedAppList;
		expect(org.apps.map((a) => a.id)).toEqual([appId]);
	});
	test("stop", async () => {
		await t.deps.db.update(runner).set({ hostingEnabled: true }).where(eq(runner.id, laptopId));
		const res = await ada.post(`/v1/apps/${appId}/stop`, {});
		expect(((await res.json()) as { status: string }).status).toBe("stopped");
	});
});
