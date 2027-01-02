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
import { appConfig, deploySteps, subdomainRefusal, uptimeDays } from "./hosted-apps.ts";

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
		if (method === "objects.tree") {
			const bundle = { kind: "app", path: params.bundle, name: "remap.app", stem: "remap", title: "Remap", madeBy: null, id: null, mtimeMs: 1, broken: false };
			const file = (path: string, dir = false, readOnly = false) => ({ path, dir, size: 10, mtimeMs: 1, schema: null, readOnly });
			return { bundle, files: [file("app.yaml"), file("seed", true), file("seed/data.json"), file(".meta/item.json", false, true)], truncated: false };
		}
		if (method === "objects.trash") return { trashed: `.yard/trash/remap.app-${Date.now()}` };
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
	test("app.yaml for the app page (A71): ports with defaults, volumes, and why a bad file does not read", () => {
		const yaml = "schema: yard/app@1\nname: remap\nbuild:\n  kind: service\n  ports:\n    - port: 3000\n    - name: admin\n      port: 4000\n      public: false\n  volumes:\n    - name: data\n      path: /data\n";
		const ok = appConfig(yaml, 12);
		expect(ok).toMatchObject({ online: true, mtimeMs: 12, error: null, kind: "service", volumes: [{ name: "data", path: "/data" }] });
		expect(ok.ports).toEqual([
			{ name: "web", port: 3000, protocol: "http", public: true, visibility: null, forward: [] },
			{ name: "admin", port: 4000, protocol: "http", public: false, visibility: null, forward: [] },
		]);
		expect(appConfig("schema: nope\n", 1).error).toContain("schema");
		expect(appConfig("a: [", 1).error).toContain("not YAML");
		expect(appConfig(null, null)).toMatchObject({ online: false, yaml: null, ports: [] });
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
	test("move to another project: the bundle's own files are copied there, app.yaml last, and the old one trashed", async () => {
		const toId = await t.addWorkspace(orgId, ada, { slug: "yard-two", name: "Two", runnerId: hostId });
		written.length = 0;
		expect((await ada.post(`/v1/apps/${appId}/move-project`, { projectId: wsId })).status).toBe(400);
		const res = await ada.post(`/v1/apps/${appId}/move-project`, { projectId: toId });
		expect(res.status).toBe(200);
		const writes = written.filter((w) => w.method === "objects.write");
		expect(writes.map((w) => [w.params.workspaceId, w.params.path])).toEqual([
			[toId, "seed/data.json"],
			[toId, "app.yaml"],
		]);
		expect(written.find((w) => w.method === "objects.trash")?.params).toMatchObject({ workspaceId: wsId });
		const [row] = await t.deps.db.select().from(app).where(eq(app.objectId, appId));
		expect(row?.projectId).toBe(toId);
		expect((await ada.get(`/v1/projects/${toId}/apps`).then((r) => r.json()) as HostedAppList).apps.map((a) => a.id)).toEqual([appId]);
	});
	test("move to a project of another org is a 404", async () => {
		const elsewhere = await t.createOrg(ada, "Faraway");
		const theirRunner = await t.addRunner(elsewhere, { name: "far", tokenHash: "h-far" });
		const theirs = await t.addWorkspace(elsewhere, ada, { slug: "far", name: "Far", runnerId: theirRunner });
		expect((await ada.post(`/v1/apps/${appId}/move-project`, { projectId: theirs })).status).toBe(404);
	});
});

describe("running a bundle on its runner (A72) and opening it (A70)", () => {
	const yaml = "schema: yard/app@1\nname: remap\nsource:\n  repo: remap\nbuild:\n  kind: service\n  start: bun start\n  ports:\n    - port: 3000\n  env:\n    MODE: demo\n    KEY: '{{secret:KEY}}'\naccess: password\npersistence: keep\n";
	let appId = "";
	const calls: { runner: string; method: string; params: Record<string, unknown> }[] = [];
	const settle = () => new Promise((r) => setTimeout(r, 30));

	beforeAll(async () => {
		t.deps.links.capabilities = () => ({ ...caps, features: ["objects@1"], hosting: { docker: true, maxApps: 5, volumes: true, proxyLog: true } });
		await t.deps.db.update(runner).set({ hostingEnabled: true, hostingDomain: "northport.run" }).where(eq(runner.id, laptopId));
		t.deps.links.call = (async (id: string, method: string, params: Record<string, unknown>) => {
				calls.push({ runner: id, method, params });
				if (method === "objects.create") return { kind: "app", path: `.yard/apps/${params.stem as string}.app`, name: `${params.stem as string}.app`, stem: params.stem, title: params.title, madeBy: null, id: null, mtimeMs: 1, broken: false };
				if (method === "objects.read") return { content: yaml, encoding: "utf8", size: yaml.length, truncated: false, mtimeMs: 5, schema: "yard/app@1" };
				if (method === "objects.write") return { ok: true, size: 50, mtimeMs: 6 };
				if (method === "container.sourceArchive") return { sha: "abc123" };
				if (method === "app.start" || method === "app.restart") return { instanceId: params.instanceId, state: "running", error: null, sourceSha: "abc123" };
				if (method === "app.logs") return { lines: params.stream === "proxy" ? [{ seq: 1, t: 2, stream: "system", text: "GET / → 200 · 3 ms" }] : [{ seq: 1, t: 1, stream: "run", text: "listening" }] };
				return { ok: true };
			}) as never;
		const res = await ada.post(`/v1/projects/${wsId}/apps`, { runsOn: hostId, subdomain: "tide", access: "password", password: "open sesame", persistence: "keep", title: "Tide" });
		appId = ((await res.json()) as DeployResult).app.id;
		await settle();
	});

	test("a deploy packs the source on the home runner and starts it there, with its saves and a team host", async () => {
		const start = calls.find((c) => c.method === "app.start")!;
		expect(start.runner).toBe(hostId);
		expect(start.params).toMatchObject({ instanceId: `bnd_${appId}`, source: { url: "local:abc123", sha: "abc123" }, hosts: [{ host: "tide.northport.run", visibility: "team" }], env: { MODE: "demo" } });
		expect((start.params.volumes as { path: string }[]).map((v) => v.path)).toEqual(["/data/saves"]);
		expect(JSON.stringify(start.params.notices)).toContain("KEY");
		const [row] = await t.deps.db.select().from(app).where(eq(app.objectId, appId));
		expect(row).toMatchObject({ status: "live", sourceSha: "abc123" });
	});

	test("restart, the deploys history and the logs by stream", async () => {
		expect((await ada.post(`/v1/apps/${appId}/restart`, {})).status).toBe(200);
		await settle();
		expect(calls.some((c) => c.method === "app.restart")).toBe(true);
		const { deploys } = (await (await ada.get(`/v1/apps/${appId}/deploys`)).json()) as { deploys: { kind: string; status: string }[] };
		expect(deploys.map((d) => d.kind)).toEqual(["restart", "deploy"]);
		expect(deploys.every((d) => d.status === "live")).toBe(true);
		const app1 = (await (await ada.get(`/v1/apps/${appId}/logs`)).json()) as { lines: { text: string }[] };
		expect(app1.lines.map((l) => l.text)).toEqual(["listening"]);
		const proxy = (await (await ada.get(`/v1/apps/${appId}/logs?stream=proxy`)).json()) as { lines: { text: string }[] };
		expect(proxy.lines.map((l) => l.text)).toEqual(["GET / → 200 · 3 ms"]);
	});

	test("the gate says a password is asked; a wrong one is refused, the right one opens only this app", async () => {
		const gate = (await (await t.request(`/v1/hosted/apps/gate?url=${encodeURIComponent("https://tide.northport.run/x")}`)).json()) as { access: string; title: string };
		expect(gate).toMatchObject({ access: "password", title: "Tide" });
		expect((await t.request("/v1/hosted/apps/unlock", { method: "POST", json: { url: "https://tide.northport.run/", password: "nope" } })).status).toBe(403);
		const ok = await t.request("/v1/hosted/apps/unlock", { method: "POST", json: { url: "https://tide.northport.run/x", password: "open sesame" } });
		expect(ok.status).toBe(200);
		const { redirect } = (await ok.json()) as { redirect: string };
		const ticket = new URL(redirect).searchParams.get("ticket")!;
		expect(await t.deps.apps.checkTicket(ticket, "tide.northport.run", hostId)).toEqual({ userId: `guest:${appId}` });
		expect(await t.deps.apps.checkTicket(ticket, "tide.northport.run", laptopId)).toBeNull();
	});

	test("a member gets a ticket for an org app's address", async () => {
		const res = await ada.post("/v1/hosted/auth/ticket", { url: "https://tide.northport.run/" });
		expect(res.status).toBe(200);
	});

	test("move: saves go through the bucket, then it starts on the other runner", async () => {
		const signed: string[] = [];
		t.deps.storage.sign = (async (_w: unknown, method: string, key: string) => {
			signed.push(`${method} ${key}`);
			return `https://bucket.test/${key}?${method}`;
		}) as typeof t.deps.storage.sign;
		const res = await ada.post(`/v1/apps/${appId}/move`, { runnerId: laptopId });
		expect(res.status).toBe(200);
		// The move runs on after the answer: wait for where it ends, not for a fixed time.
		const moved = async () => (await t.deps.db.select({ runsOn: app.runsOn, status: app.status }).from(app).where(eq(app.objectId, appId)))[0];
		for (let i = 0; i < 100; i++) {
			const at = await moved();
			if (at?.runsOn === laptopId && at.status === "live") break;
			await settle();
		}
		const order = calls.filter((c) => ["app.stop", "app.volume.export", "app.volume.import", "app.start"].includes(c.method)).slice(-4).map((c) => `${c.runner === hostId ? "host" : "laptop"} ${c.method}`);
		expect(order).toEqual(["host app.stop", "host app.volume.export", "laptop app.volume.import", "laptop app.start"]);
		const [row] = await t.deps.db.select().from(app).where(eq(app.objectId, appId));
		expect(row?.runsOn).toBe(laptopId);
		expect(signed.some((s) => s.startsWith("PUT ") && s.includes("/saves/"))).toBe(true);
	});
});
