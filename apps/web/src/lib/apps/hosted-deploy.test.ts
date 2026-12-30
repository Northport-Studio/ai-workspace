// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { DeployRequest, HostedApp, RunnerTile } from "@yard/shared/contract";
import { DeployState, type Schedule } from "./deploy.svelte.ts";
import type { HostingClient } from "./hosted-client.ts";
import { HostedAppsState } from "./hosted.svelte.ts";
import { runnerGauge, runnerLine, suggestSubdomain, uptimeBar, uptimeText } from "./hosted.ts";

const runner = (id: string, over: Partial<RunnerTile> = {}): RunnerTile => ({ id, name: id, where: "remote", online: true, hosting: true, apps: 1, cpuPercent: 40, diskPercent: 20, lastSeenAt: null, ...over });

const app = (id: string, over: Partial<HostedApp> = {}): HostedApp => ({
	id,
	projectId: "p1",
	projectKey: "SHED",
	projectName: "Shed",
	name: id,
	title: `${id} demo`,
	subdomain: id,
	url: `https://${id}.northport.run`,
	access: "link",
	persistence: "keep",
	stopAfterDays: 7,
	runsOn: { id: "box", name: "box", online: true },
	status: "live",
	error: null,
	uptime: { days: [], percent: 99.5 },
	updatedAt: "2026-12-30T10:00:00Z",
	...over,
});

const RUNNERS = [runner("box"), runner("gpu", { online: false }), runner("cold", { hosting: false })];

function fake(over: Partial<HostingClient> = {}): HostingClient {
	const fail = () => Promise.reject(new Error("not in this test"));
	return { projectApps: fail, orgApps: fail, create: fail, redeploy: fail, stop: fail, available: fail, ...over } as HostingClient;
}

/** Runs a check at once, and counts how many were cancelled. */
function now() {
	const s: { cancelled: number; run: Schedule } = { cancelled: 0, run: (run) => (run(), () => void s.cancelled++) };
	return s;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("hosted.ts", () => {
	test("uptime bars and words", () => {
		expect(uptimeBar({ day: "d", percent: 100 })).toBe("");
		expect(uptimeBar({ day: "d", percent: 95 })).toBe("w");
		expect(uptimeBar({ day: "d", percent: 40 })).toBe("d");
		expect(uptimeBar({ day: "d", percent: null })).toBe("n");
		expect(uptimeText(app("a", { status: "stopped", uptime: { days: [], percent: null } }))).toBe("on demand");
		expect(uptimeText(app("a", { uptime: { days: [], percent: 98.66 } }))).toBe("98.7%");
	});

	test("runner tiles: disk once nearly full, offline with waiting apps", () => {
		expect(runnerGauge(runner("a", { diskPercent: 91 }))).toEqual({ label: "Disk", value: 91, warn: true });
		expect(runnerGauge(runner("a"))).toEqual({ label: "CPU", value: 40, warn: false });
		expect(runnerLine(runner("gpu", { online: false }), 0, 1)).toBe("offline · 1 app waiting");
		expect(runnerLine(runner("box", { apps: 3 }))).toBe("Remote · box · 3 apps");
		expect(suggestSubdomain("  Shed Démo!! ")).toBe("shed-demo");
	});
});

describe("HostedAppsState", () => {
	test("reads a project's apps, or the org's with no project", async () => {
		const asked: string[] = [];
		const list = { apps: [app("shed")], runners: RUNNERS, domain: "northport.run" };
		let scope = { org: "o1", project: "p1" as string | null };
		const hosted = new HostedAppsState(() => scope, { client: fake({ projectApps: async (p) => (asked.push(`p:${p}`), list), orgApps: async (o) => (asked.push(`o:${o}`), list) }) });
		await hosted.load();
		scope = { org: "o1", project: null };
		await hosted.load();
		expect(asked).toEqual(["p:p1", "o:o1"]);
		expect(hosted.domain).toBe("northport.run");
	});

	test("a runner tile narrows the list; Stop puts the stopped app in", async () => {
		const list = { apps: [app("shed"), app("cms", { runsOn: { id: "gpu", name: "gpu", online: false }, status: "waiting" })], runners: RUNNERS, domain: "northport.run" };
		const hosted = new HostedAppsState(() => ({ org: "o1", project: "p1" }), { client: fake({ projectApps: async () => list, stop: async (id) => app(id, { status: "stopped" }) }) });
		await hosted.load();
		hosted.filterRunner("gpu");
		expect(hosted.shown.map((a) => a.id)).toEqual(["cms"]);
		expect(hosted.counts("gpu")).toEqual({ crashing: 0, waiting: 1 });
		hosted.filterRunner("gpu");
		expect(hosted.shown).toHaveLength(2);
		await hosted.stop(hosted.apps[0]!);
		expect(hosted.apps[0]!.status).toBe("stopped");
	});

	test("move to another project: nothing without a pick, then the app leaves this project's list", async () => {
		const list = { apps: [app("shed"), app("cms")], runners: RUNNERS, domain: "northport.run" };
		const asked: string[] = [];
		const notes: string[] = [];
		const client = fake({ projectApps: async () => list, moveToProject: async (id, to) => (asked.push(`${id}>${to}`), app(id, { projectId: to, projectKey: "MOON" })) });
		const hosted = new HostedAppsState(() => ({ org: "o1", project: "p1" }), { client, notify: (text) => notes.push(text) });
		await hosted.load();
		hosted.select("shed");
		hosted.openMoveProject(hosted.apps[0]!);
		expect(await hosted.moveProject("Moon")).toBeNull();
		hosted.pickProject("p1");
		expect(await hosted.moveProject("Shed")).toBeNull();
		hosted.pickProject("p2");
		const moved = await hosted.moveProject("Moon");
		expect(moved?.projectKey).toBe("MOON");
		expect(asked).toEqual(["shed>p2"]);
		expect(hosted.apps.map((a) => a.id)).toEqual(["cms"]);
		expect(hosted.selected).toBeNull();
		expect(hosted.movingProject).toBeNull();
		expect(notes).toEqual(["Moved shed demo to Moon"]);
	});

	test("move to another project that fails keeps the dialog open and says why", async () => {
		const notes: string[] = [];
		const client = fake({ moveToProject: () => Promise.reject(new Error("The app is being deployed")) });
		const hosted = new HostedAppsState(() => ({ org: "o1", project: null }), { client, notify: (text, tone) => notes.push(`${tone}:${text}`) });
		hosted.openMoveProject(app("shed"));
		hosted.pickProject("p2");
		expect(await hosted.moveProject("Moon")).toBeNull();
		expect(hosted.movingProject?.id).toBe("shed");
		expect(hosted.busy).toBeNull();
		expect(notes[0]).toStartWith("error:");
	});
});

describe("DeployState", () => {
	const target = { org: "o1", project: "p1", domain: "northport.run", runners: RUNNERS };

	test("a new demo: the title makes the subdomain, the first online hosting runner is picked, offline ones cannot be", () => {
		const d = new DeployState(() => target, { client: fake({ available: async (_o, sub) => ({ subdomain: sub, available: true, reason: null, address: `${sub}.northport.run` }) }), schedule: now().run });
		d.start();
		expect(d.runsOn).toBe("box");
		expect(d.blocker).toBe("Give it a name");
		d.setTitle("Shed Demo");
		expect(d.subdomain).toBe("shed-demo");
		expect(d.address).toBe("shed-demo.northport.run");
		d.setRunner("gpu");
		d.setRunner("cold");
		expect(d.runsOn).toBe("box");
		d.setSubdomain("remap");
		d.setTitle("Other");
		expect(d.subdomain).toBe("remap");
		expect(d.ready).toBe(true);
	});

	test("a taken subdomain blocks the deploy; only the latest answer counts", async () => {
		const timer = now();
		const d = new DeployState(() => target, {
			client: fake({ available: async (_o, sub) => ({ subdomain: sub, available: sub !== "shed", reason: sub === "shed" ? "taken" : null, address: `${sub}.northport.run` }) }),
			schedule: timer.run,
		});
		d.start();
		d.setTitle("x");
		d.setSubdomain("shed");
		await tick();
		expect(d.availability?.available).toBe(false);
		expect(d.blocker).toBe("That address is taken");
		d.setSubdomain("shed-2");
		await tick();
		expect(d.blocker).toBeNull();
		expect(timer.cancelled).toBeGreaterThan(0);
		d.setSubdomain("Bad_Name");
		expect(d.blocker).toBe("Letters, digits and dashes only");
	});

	test("password access needs a password, sent only then", () => {
		const d = new DeployState(() => target, { client: fake({ available: () => new Promise(() => {}) }), schedule: now().run });
		d.start();
		d.setTitle("Shed");
		d.setAccess("password");
		d.setPassword("short");
		expect(d.blocker).toBe("The password needs 8 characters or more");
		d.setPassword("long enough");
		expect(d.body()).toMatchObject({ title: "Shed", access: "password", password: "long enough", stopAfterDays: 7, runsOn: "box", subdomain: "shed" });
		d.setAccess("org");
		d.setStopAfter(false);
		expect(d.body().password).toBeUndefined();
		expect(d.body().stopAfterDays).toBeNull();
	});

	test("submit creates the demo, shows its steps and hands the app to the list", async () => {
		const sent: DeployRequest[] = [];
		const deployed: string[] = [];
		const d = new DeployState(() => target, {
			client: fake({
				available: () => new Promise(() => {}),
				create: async (_p, body) => (
					sent.push(body),
					{ app: app("shed", { status: "waiting" }), steps: [{ id: "pull", label: "Pull", state: "done", ms: 1200, note: null }, { id: "start", label: "Start", state: "waiting", ms: null, note: "gpu is offline" }] }
				),
			}),
			schedule: now().run,
			ondeployed: (a) => deployed.push(a.id),
		});
		d.start();
		d.setTitle("Shed");
		const run = d.submit();
		expect(d.busy).toBe(true);
		expect(d.steps[0]!.state).toBe("running");
		await run;
		expect(sent).toHaveLength(1);
		expect(d.result?.status).toBe("waiting");
		expect(d.steps.map((s) => s.state)).toEqual(["done", "waiting"]);
		expect(deployed).toEqual(["shed"]);
		expect(d.error).toBeNull();
	});

	test("deploying again keeps the app's settings and its runner", async () => {
		let to = "";
		const d = new DeployState(() => target, {
			client: fake({ available: () => new Promise(() => {}), redeploy: async (id) => ((to = id), { app: app(id), steps: [] }) }),
			schedule: now().run,
		});
		d.start(app("shed", { access: "org", persistence: "reset_daily", stopAfterDays: null }));
		expect(d.subdomain).toBe("shed");
		expect(d.access).toBe("org");
		expect(d.stopAfter).toBe(false);
		expect(d.body().title).toBeUndefined();
		await d.submit();
		expect(to).toBe("shed");
	});

	test("a failed request shows the error and clears the steps", async () => {
		const d = new DeployState(() => target, { client: fake({ available: () => new Promise(() => {}), create: () => Promise.reject(new Error("runner went away")) }), schedule: now().run });
		d.start();
		d.setTitle("Shed");
		await d.submit();
		expect(d.error).toContain("runner went away");
		expect(d.steps).toEqual([]);
		expect(d.busy).toBe(false);
	});
});
