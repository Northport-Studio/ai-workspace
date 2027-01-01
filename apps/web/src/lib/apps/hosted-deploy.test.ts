// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { DeployRequest, HostedApp, RunnerTile } from "@yard/shared/contract";
import { appsChrome } from "./apps-chrome.ts";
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

describe("apps page gaps (w15)", () => {
	const deploy = (id: string, startedAt: string, status: "live" | "failed" = "live") => ({ id, kind: "deploy" as const, status, runnerName: "box", sourceSha: "abc1234def", error: status === "failed" ? "out of disk" : null, startedBy: "Henrik", startedAt, finishedAt: null });

	test("Delete stops a running app, puts it in the trash and takes it out of the list", async () => {
		const calls: string[] = [];
		const list = { apps: [app("shed"), app("cms", { status: "stopped" })], runners: RUNNERS, domain: "northport.run" };
		const hosted = new HostedAppsState(() => ({ org: "o1", project: "p1" }), {
			client: fake({ projectApps: async () => list, stop: async (id) => (calls.push(`stop:${id}`), app(id, { status: "stopped" })), trash: async (id) => void calls.push(`trash:${id}`) }),
		});
		await hosted.load();
		hosted.select("shed");
		hosted.askDelete(hosted.apps[0]!);
		expect(await hosted.remove()).toBe(true);
		hosted.askDelete(hosted.apps[0]!);
		await hosted.remove();
		expect(calls).toEqual(["stop:shed", "trash:shed", "trash:cms"]);
		expect(hosted.apps).toEqual([]);
		expect(hosted.selected).toBeNull();
		expect(hosted.deleting).toBeNull();
	});

	test("Recent deploys: every app's, newest first, a few rows; an app whose history fails is skipped", async () => {
		const list = { apps: [app("shed"), app("cms"), app("gone")], runners: RUNNERS, domain: "northport.run" };
		const history: Record<string, ReturnType<typeof deploy>[]> = {
			shed: [deploy("s1", "2026-12-30T04:30:00Z"), deploy("s0", "2026-12-20T04:30:00Z")],
			cms: [deploy("c1", "2026-12-30T09:12:00Z", "failed")],
		};
		const hosted = new HostedAppsState(() => ({ org: "o1", project: "p1" }), {
			client: fake({ projectApps: async () => list, deploys: async (id) => (history[id] ? { deploys: history[id]! } : Promise.reject(new Error("gone"))) }),
		});
		await hosted.load();
		await hosted.loadRecent(12, 2);
		expect(hosted.recent.map((r) => [r.app.id, r.entry.id])).toEqual([
			["cms", "c1"],
			["shed", "s1"],
		]);
		expect(hosted.recentLoading).toBe(false);
	});

	test("Project and build: a new demo builds the project's repo at its default branch; a deploy again keeps its own source until a branch is picked", async () => {
		const client = fake({
			repos: async () => [{ repo: { id: "r1", slug: "shed-game", defaultBranch: "main" } }] as never,
			branches: async () => ({ branches: ["main", "feat/remap"], current: "main", details: [{ name: "main", commit: "1111111aaa", date: "", subject: "Ship it" }, { name: "feat/remap", commit: "2222222bbb", date: "", subject: "Remap" }] }),
		});
		const d = new DeployState(() => ({ org: "o1", project: "p1", domain: "northport.run", runners: RUNNERS }), { client, schedule: () => () => {} });
		d.start();
		await tick();
		await tick();
		expect(d.repo).toBe("shed-game");
		expect(d.build?.commit).toBe("1111111aaa");
		d.setTitle("Shed");
		expect(d.body()).toMatchObject({ repo: "shed-game", ref: "main" });
		d.start(app("shed"));
		await tick();
		await tick();
		expect(d.body().repo).toBeUndefined();
		d.setRef("feat/remap");
		expect(d.body()).toMatchObject({ repo: "shed-game", ref: "feat/remap" });
		expect(d.build?.subject).toBe("Remap");
	});
});

describe("apps page chrome (w15)", () => {
	test("status groups filter the list; the sidebar, CPU foot and status item follow the apps", async () => {
		const apps = [app("a"), app("b", { status: "deploying" }), app("c", { status: "crashing", projectId: "p2", projectName: "Harbor" }), app("d", { status: "stopped" }), app("e", { status: "waiting", runsOn: null })];
		const s = new HostedAppsState(() => ({ org: "o1", project: null }), { client: fake({ orgApps: async () => ({ apps, runners: RUNNERS, domain: null }) }) });
		await s.load();
		expect(s.groups).toEqual({ live: 2, failing: 1, stopped: 1, waiting: 1 });
		s.filterGroup("failing");
		expect(s.shown.map((a) => a.id)).toEqual(["c"]);
		s.filterGroup("failing");
		expect(s.shown).toHaveLength(5);

		const picked: string[] = [];
		const c = appsChrome({
			apps: s.apps,
			runners: s.runners,
			groups: s.groups,
			group: null,
			runner: null,
			projects: [{ id: "p1", href: "/o/SHED/apps", hue: 5 }],
			crashingOf: (id) => s.counts(id).crashing,
			onGroup: (g) => picked.push(g),
			onRunner: (r) => picked.push(r),
		});
		expect(c.sections?.map((x) => x.label)).toEqual(["Status", "Runners", "By project"]);
		const [status, runners, projects] = c.sections ?? [];
		expect(status?.rows.map((r) => r.count)).toEqual([2, 1, 1, 1]);
		expect(runners?.rows.map((r) => [r.label, r.count, r.status])).toEqual([["box", "1 crashing", "warn"], ["gpu", "offline", undefined], ["cold", "1 app", "ok"]]);
		expect(projects?.rows.map((r) => [r.label, r.count, r.href ?? null])).toEqual([["Shed", 4, "/o/SHED/apps"], ["Harbor", 1, null]]);
		expect(c.foot?.[0]).toMatchObject({ label: "box", count: "40% CPU" });
		expect(c.items?.[0]).toMatchObject({ label: "2 live · 1 crashing", tone: "err" });
		c.items?.[0]?.onpress?.();
		expect(picked).toEqual(["failing"]);
		expect(appsChrome({ apps: [], runners: [], groups: s.groups, group: null, runner: null, projects: null, crashingOf: () => 0, onGroup: () => {}, onRunner: () => {} })).toEqual({});
	});
});
