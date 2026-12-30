// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { HostedApp, ProjectHome, ProjectHomeApp, ProjectHomeMachine, ProjectHomeWorktree } from "@yard/shared/contract";
import { appState, branchMenu, cyclePercent, homeLinks, runMenu, runningOn, slugOf, targetProblem, treeMenu } from "./project-home.ts";
import { ProjectHomeState, type ProjectHomeClient } from "./project-home.svelte.ts";

const mac: ProjectHomeMachine = { id: "mac", name: "alex-mac", kind: "computer", online: true, hosting: true };
const box: ProjectHomeMachine = { id: "box", name: "studio-box", kind: "box", online: true, hosting: true };
const app: ProjectHomeApp = { id: "app1", title: "Shed", subdomain: "shed", url: "https://shed.example.test", status: "stopped", runsOn: { id: "box", name: "studio-box", online: true } };
const tree: ProjectHomeWorktree = { id: "t1", repo: "shed-web", container: "fix-login", branch: "fix-login", base: "main", itemRef: "SHED-4", ahead: 2, dirty: 0, pr: null };

function home(over: Partial<ProjectHome> = {}): ProjectHome {
	return {
		project: { id: "p1", key: "SHED", slug: "shed", name: "Shed", colour: null, defaultAgent: "Claude", canEdit: true },
		org: { id: "o1", slug: "northport", name: "Northport" },
		machine: mac,
		storage: { folder: "shed/", yardFolder: "shed/.yard/", docs: 1, prototypes: 1, apps: 1 },
		members: [],
		prototypes: { count: 0, rows: [] },
		items: { count: 0, rows: [], cycle: null },
		docs: { count: 0, rows: [] },
		worktrees: [],
		repos: [{ id: "r1", slug: "shed-web", defaultBranch: "main" }],
		automations: [],
		apps: [app],
		runs: [],
		run: { local: mac, box, app },
		activity: [],
		...over,
	} as ProjectHome;
}

describe("run menu", () => {
	test("all four rows; local and box run when the app and machines can", () => {
		const rows = runMenu(home());
		expect(rows.map((r) => r.id)).toEqual(["local", "box", "playtest", "deploy"]);
		expect(rows.every((r) => !r.disabled)).toBe(true);
		expect(rows[0]!.shortcut).toBe("⌘R");
		expect(rows[1]!.label).toBe("Run on studio-box");
	});

	test("a row that cannot run stays, disabled, with the reason", () => {
		const rows = runMenu(home({ run: { local: { ...mac, online: false }, box: null, app } }));
		expect(rows[0]).toMatchObject({ disabled: true, reason: "alex-mac is offline" });
		expect(rows[1]).toMatchObject({ disabled: true, reason: "No box of the org hosts apps" });
		expect(rows[2]!.disabled).toBe(false);
	});

	test("no app: deploy first; a viewer runs nothing", () => {
		expect(runMenu(home({ run: { local: mac, box, app: null } }))[0]!.reason).toMatch(/Deploy a demo first/);
		const viewer = home();
		viewer.project.canEdit = false;
		expect(runMenu(viewer).every((r) => r.disabled)).toBe(true);
	});

	test("target problems", () => {
		expect(targetProblem(null, "computer")).toMatch(/Connect this computer/);
		expect(targetProblem({ ...box, hosting: false }, "box")).toBe("Turn on hosting for studio-box in its settings");
		expect(targetProblem(box, "box")).toBeNull();
	});

	test("running on a machine and the app's state", () => {
		expect(runningOn({ ...app, status: "live", runsOn: { id: "mac", name: "alex-mac", online: true } }, mac)).toBe(true);
		expect(runningOn(app, mac)).toBe(false);
		expect(appState({ ...app, status: "waiting" }).label).toBe("Waiting for studio-box");
		expect(appState({ ...app, status: "crashing" }).tone).toBe("danger");
	});
});

describe("worktrees and links", () => {
	test("#m-tree: PR needs one, changes need edit rights, hand names the agent", () => {
		const rows = treeMenu(tree, true, "Claude");
		expect(rows.map((r) => r.id)).toEqual(["open", "rename", "pr", "hand", "remove"]);
		expect(rows.find((r) => r.id === "pr")!.disabled).toBe(true);
		expect(rows.find((r) => r.id === "hand")!.label).toBe("Hand to Claude");
		expect(rows.find((r) => r.id === "hand")!.icon).toBe("bot");
		expect(treeMenu({ ...tree, pr: { number: 7, url: "https://example.test/pr/7", state: "open" } }, false, null).filter((r) => !r.disabled).map((r) => r.id)).toEqual(["open", "pr"]);
	});

	test("#m-branch-new lists each repo from its default branch", () => {
		expect(branchMenu([{ id: "r1", slug: "shed-web", defaultBranch: "main" }])).toEqual([{ id: "shed-web", label: "From main in shed-web" }]);
	});

	test("links and slugs", () => {
		const l = homeLinks("northport", "SHED");
		expect(slugOf(".yard/docs/plan.ydoc")).toBe("plan");
		expect(l.doc(".yard/docs/plan.ydoc")).toBe("/northport/SHED/docs/plan");
		expect(l.code(tree)).toBe("/northport/SHED/code?root=worktree%3Afix-login%3Ashed-web");
		expect(l.orgAutomations).toBe("/northport/all/automations");
		expect(cyclePercent({ done: 1, total: 3 })).toBe(33);
		expect(cyclePercent({ done: 0, total: 0 })).toBe(0);
	});
});

describe("ProjectHomeState", () => {
	function client(data: ProjectHome) {
		const calls: string[] = [];
		const answer = (id: string, status: HostedApp["status"], runsOn: string) =>
			({ ...app, id, status, runsOn: { id: runsOn, name: runsOn, online: true } }) as unknown as HostedApp;
		const c: ProjectHomeClient = {
			home: async () => data,
			move: async (id, runner) => (calls.push(`move ${id} ${runner}`), answer(id, "deploying", runner)),
			wake: async (id) => (calls.push(`wake ${id}`), answer(id, "live", "mac")),
			stop: async (id) => (calls.push(`stop ${id}`), answer(id, "stopped", "mac")),
		};
		return { c, calls };
	}

	test("Run locally moves the app to this computer; again it wakes it; Stop stops it", async () => {
		const { c, calls } = client(home());
		const s = new ProjectHomeState("p1", c);
		await s.load();
		expect(await s.run("local")).toBe(true);
		expect(calls).toEqual(["move app1 mac"]);
		expect(s.runningLocally).toBe(true);
		expect(s.home!.apps[0]!.runsOn!.id).toBe("mac");
		await s.run("local");
		expect(calls.at(-1)).toBe("wake app1");
		await s.stop();
		expect(calls.at(-1)).toBe("stop app1");
		expect(s.runningLocally).toBe(false);
	});

	test("a target that cannot run says why and calls nothing", async () => {
		const { c, calls } = client(home({ run: { local: null, box, app } }));
		const s = new ProjectHomeState("p1", c);
		await s.load();
		expect(await s.run("local")).toBe(false);
		expect(s.runError).toMatch(/Connect this computer/);
		expect(calls).toEqual([]);
	});

	test("a failed load is an error", async () => {
		const s = new ProjectHomeState("p1", { home: async () => Promise.reject(new Error("nope")) } as unknown as ProjectHomeClient);
		await s.load();
		expect(s.error).toBe("nope");
		expect(s.loading).toBe(false);
	});
});
