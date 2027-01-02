// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { OrgHomeProject } from "@yard/shared/contract";
import { activityVerb, firstRunSteps, healthBadge, homeChrome, NEW_OTHER_ROWS, NEW_PROJECT_ROWS, newHref, nextFirstRunStep, projectFoot, projectHref, projectStats, sharedLines } from "./org-home.ts";

/* O3: what a project card's foot says, where a card opens, where New's rows go. */

const NOW = Date.parse("2026-12-30T12:00:00Z");
const project = (over: Partial<OrgHomeProject> = {}): OrgHomeProject =>
	({ id: "p1", slug: "web", key: "WEB", name: "Web", status: "ready", updatedAt: "2026-12-30T11:00:00Z", counts: { running: 0, needsYou: 0 }, ...over }) as unknown as OrgHomeProject;

describe("org home", () => {
	test("the foot says set-up first, then running work, then what needs you, else when it changed", () => {
		expect(projectFoot(project({ status: "provisioning" } as Partial<OrgHomeProject>), NOW)).toMatchObject({ text: "Setting up…", spin: true });
		expect(projectFoot(project({ status: "error" } as Partial<OrgHomeProject>), NOW).text).toBe("Set-up failed");
		expect(projectFoot(project({ counts: { running: 2, needsYou: 1 } } as Partial<OrgHomeProject>), NOW)).toMatchObject({ text: "2 running now", tone: "p-t-info" });
		expect(projectFoot(project({ counts: { running: 0, needsYou: 1 } } as Partial<OrgHomeProject>), NOW).text).toBe("1 item needs you");
		expect(projectFoot(project({ counts: { running: 0, needsYou: 3 } } as Partial<OrgHomeProject>), NOW).text).toBe("3 items need you");
		const quiet = projectFoot(project(), NOW);
		expect(quiet.tone).toBe("p-t-success");
		expect(quiet.text.startsWith("Updated ")).toBe(true);
	});

	test("a quiet card's foot says failing tests, then the cycle, then live apps", () => {
		const cycle = { name: "Cycle 12", endsOn: "2027-01-09" };
		expect(projectFoot(project({ failingTests: 2, cycle, liveApps: 1 }), NOW)).toMatchObject({ text: "2 tests failing", tone: "p-t-danger" });
		expect(projectFoot(project({ cycle, liveApps: 1 }), NOW).text).toBe("Cycle 12 · ends 9 Jan");
		expect(projectFoot(project({ liveApps: 1 }), NOW).text).toBe("App live");
		expect(projectFoot(project({ liveApps: 3 }), NOW).text).toBe("3 apps live");
	});

	test("the stats: runs today on a thin home; the fuller counts, with no repos as none, otherwise", () => {
		const thin = project({ counts: { running: 0, needsYou: 0, openItems: 4, docs: 2, runsToday: 1 } } as Partial<OrgHomeProject>);
		expect(projectStats(thin).map((s) => s.label)).toEqual(["Items", "Docs", "Runs today"]);
		const full = project({ counts: { running: 0, needsYou: 0, openItems: 4, docs: 2, runsToday: 1, prototypes: 1, automations: 0, apps: 2, repos: 0 } } as Partial<OrgHomeProject>);
		expect(projectStats(full).map((s) => [s.label, s.value])).toEqual([
			["Items", 4],
			["Docs", 2],
			["Prototypes", 1],
			["Automations", 0],
			["Apps", 2],
			["Repos", null],
		]);
	});

	test("the shared tiles' lines say what each count is made of", () => {
		const lines = sharedLines({ inbox: 3, people: 9, guests: 2, integrations: 4, machines: { total: 3, online: 2 }, chat: { org: 2, project: 5 }, logins: { total: 3, expired: 1 }, secrets: 4 } as never, [{ provider: "claude" }, { provider: "codex" }, { provider: "claude" }]);
		expect(lines).toMatchObject({ chat: "2 org · 5 project", agents: "Claude, Codex", machines: "2 online · 1 offline", integrations: "1 login to renew · 4 secrets", people: "7 staff · 2 guests" });
	});

	test("the chrome: projects with hues and keys, the shared rows, machines, and projects · worktrees", () => {
		const home = {
			projects: [project({ counts: { repos: 2 } as never, colour: "blue" } as Partial<OrgHomeProject>), project({ id: "p2", key: "SHED", slug: "shed", name: "Shed", counts: { repos: 1 } as never } as Partial<OrgHomeProject>)],
			shared: { inbox: 4, people: 7, agents: 2, integrations: 6, machines: { total: 1, online: 0 } },
			github: { login: "northport", repos: 6 },
			machines: [{ id: "m1", name: "gpu-box", kind: "box", online: false, lastSeenAt: null }],
		} as never;
		const chrome = homeChrome("acme", home, (c) => (c === "blue" ? 1 : null));
		expect(chrome.items).toEqual([{ key: "home-projects", label: "2 projects · 3 worktrees", icon: "box" }]);
		expect(chrome.sections?.map((s) => s.label)).toEqual(["Projects", "Shared across the org", "Machines"]);
		expect(chrome.sections?.[0]?.rows[0]).toMatchObject({ label: "Web", href: "/acme/WEB", hue: 1, count: "WEB" });
		// Not the apps the sidebar lists already.
		expect(chrome.sections?.[1]?.rows.map((r) => r.key)).toEqual(["integrations", "github"]);
		expect(chrome.sections?.[1]?.rows.at(-1)).toMatchObject({ label: "GitHub · northport", status: "ok" });
		expect(chrome.sections?.[2]?.rows[0]).toMatchObject({ label: "gpu-box", icon: "server", count: "offline" });
		const thin = homeChrome("acme", { ...(home as object), projects: [project()], shared: null, machines: [] } as never, () => null);
		expect(thin.items?.[0]?.label).toBe("1 project");
		expect(thin.sections).toHaveLength(1);
	});

	test("an automation's health badge and an activity row's verb", () => {
		expect(healthBadge("up")).toBeNull();
		expect(healthBadge("down")).toEqual({ tone: "danger", label: "Failing" });
		expect(activityVerb({ status: "done" } as never)).toBe("closed");
		expect(activityVerb({ status: "agents_working" } as never)).toBe("is working on");
		expect(activityVerb({ status: "open" } as never)).toBe("updated");
	});

	test("a card opens the project by key, else its classic address", () => {
		expect(projectHref("acme", { key: "WEB", slug: "web" })).toBe("/acme/WEB");
		expect(projectHref("acme", { key: null, slug: "web" } as never)).toBe("/acme/w/web");
	});

	test("New: project rows open the dialog; the others go to their pages", () => {
		for (const row of NEW_PROJECT_ROWS) expect(newHref("acme", row.id)).toBeNull();
		expect(NEW_PROJECT_ROWS.find((r) => r.id === "repos")?.hint).toBe("Each gets a worktree");
		expect(Object.fromEntries(NEW_OTHER_ROWS.map((r) => [r.id, newHref("acme", r.id)]))).toEqual({
			automation: "/acme/all/automations?new=1",
			agent: "/acme/settings/agents",
			folder: "/acme/all/files?new=folder",
			upload: "/acme/all/files?upload=1",
			repo: "/acme/settings/integrations",
			invite: "/acme/settings/members",
		});
	});
});

describe("first-run checklist", () => {
	test("a new org leads with connecting this computer, then the project, then an agent; inviting is optional", () => {
		const none = firstRunSteps("acme", { machine: null, projects: 0, agentSignedIn: false, people: 1 });
		expect(none.map((s) => s.id)).toEqual(["machine", "project", "agent", "invite"]);
		expect(nextFirstRunStep(none)?.id).toBe("machine");
		expect(none[0]?.href).toBe("/acme/settings/machines");
		expect(nextFirstRunStep(firstRunSteps("acme", { machine: "Priya's Mac", projects: 0, agentSignedIn: false, people: 1 }))?.id).toBe("project");
		expect(nextFirstRunStep(firstRunSteps("acme", { machine: "Priya's Mac", projects: 1, agentSignedIn: false, people: 1 }))?.id).toBe("agent");
	});

	test("done once the computer, a project and an agent are there, whoever else joined", () => {
		const steps = firstRunSteps("acme", { machine: "Priya's Mac", projects: 1, agentSignedIn: true, people: 1 });
		expect(nextFirstRunStep(steps)).toBeNull();
		expect(steps.find((s) => s.id === "invite")?.done).toBe(false);
	});
});
