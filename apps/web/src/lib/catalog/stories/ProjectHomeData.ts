/* Fixtures for the project home (O7, O53): the Shed project of Northport, with a cycle, worktrees and its app. */
import type { ProjectHome } from "@yard/shared/contract";

const now = Date.parse("2026-12-30T12:00:00Z");
const at = (min: number): string => new Date(now + min * 60_000).toISOString();

const mac = { id: "rn_mac", name: "alex-mac", kind: "computer" as const, online: true, hosting: true };
const box = { id: "rn_box", name: "studio-box", kind: "box" as const, online: true, hosting: true };
const app = { id: "app_shed", title: "Shed", subdomain: "shed", url: "https://shed.northport.example", status: "live" as const, runsOn: { id: box.id, name: box.name, online: true } };

export const HOME: ProjectHome = {
	project: { id: "ws_shed", key: "SHED", slug: "shed", name: "Shed", colour: "green", defaultAgent: "Claude", canEdit: true },
	org: { id: "org_np", slug: "northport", name: "Northport" },
	machine: mac,
	storage: { folder: "shed/", yardFolder: "shed/.yard/", docs: 3, prototypes: 2, apps: 1 },
	members: [
		{ id: "u_alex", name: "Alex Rivera", role: "owner" },
		{ id: "u_sam", name: "Sam Okafor", role: "editor" },
		{ id: "u_kai", name: "Kai Lund", role: "viewer" },
	],
	prototypes: {
		count: 2,
		rows: [
			{ id: "o_p1", title: "Inventory screen", path: ".yard/prototypes/inventory.yproto", updatedAt: at(-90) },
			{ id: "o_p2", title: "Crafting menu", path: ".yard/prototypes/crafting.yproto", updatedAt: at(-60 * 26) },
		],
	},
	items: {
		count: 7,
		cycle: { id: "c_12", name: "Cycle 12", startsOn: "2026-12-21", endsOn: "2027-01-08", done: 5, total: 12 },
		rows: [
			{ id: "i_14", ref: "SHED-14", title: "Save files lose the last slot", status: "needs_you", assignee: { kind: "user", id: "u_alex", name: "Alex Rivera" } },
			{ id: "i_12", ref: "SHED-12", title: "Controller support for the shop", status: "agents_working", assignee: { kind: "agent", id: "ag_claude", name: "Claude" } },
			{ id: "i_11", ref: "SHED-11", title: "Day and night cycle", status: "queued", assignee: null },
			{ id: "i_9", ref: "SHED-9", title: "Sound settings page", status: "planned", assignee: { kind: "user", id: "u_sam", name: "Sam Okafor" } },
		],
	},
	docs: {
		count: 3,
		rows: [
			{ id: "o_d1", title: "Game design", path: ".yard/docs/design.ydoc", updatedAt: at(-30) },
			{ id: "o_d2", title: "Playtest notes", path: ".yard/docs/playtest-notes.ydoc", updatedAt: at(-60 * 5) },
		],
	},
	worktrees: [
		{ id: "t1", repo: "shed-game", container: "controller-shop", branch: "controller-shop", base: "main", itemRef: "SHED-12", ahead: 4, dirty: 2, pr: { number: 31, url: "https://example.test/pr/31", state: "open" } },
		{ id: "t2", repo: "shed-game", container: "save-slots", branch: "save-slots", base: "main", itemRef: "SHED-14", ahead: 1, dirty: 0, pr: null },
		{ id: "t3", repo: "shed-site", container: "press-kit", branch: "press-kit", base: "main", itemRef: "SHED-7", ahead: 0, dirty: 0, pr: { number: 28, url: "https://example.test/pr/28", state: "merged" } },
	],
	repos: [
		{ id: "r1", slug: "shed-game", defaultBranch: "main" },
		{ id: "r2", slug: "shed-site", defaultBranch: "main" },
	],
	automations: [
		{ id: "a1", slug: "nightly-build", title: "Nightly build", enabled: true, nextRunAt: at(60 * 10), lastHealth: "ok", fromOrg: false },
		{ id: "a2", slug: "weekly-digest", title: "Weekly digest", enabled: true, nextRunAt: at(60 * 48), lastHealth: null, fromOrg: true },
	],
	apps: [app],
	runs: [],
	run: { local: mac, box, app },
	activity: [
		{ kind: "item", id: "i_14", ref: "SHED-14", title: "Save files lose the last slot", at: at(-12) },
		{ kind: "doc", id: "o_d1", ref: null, title: "Game design", at: at(-30) },
		{ kind: "prototype", id: "o_p1", ref: null, title: "Inventory screen", at: at(-90) },
		{ kind: "app", id: "app_shed", ref: null, title: "Shed", at: at(-60 * 3) },
	],
};

/** A new project: nothing yet, every card empty. */
export const EMPTY: ProjectHome = {
	...HOME,
	project: { ...HOME.project, defaultAgent: null },
	storage: { ...HOME.storage, docs: 0, prototypes: 0, apps: 0 },
	members: HOME.members.slice(0, 1),
	prototypes: { count: 0, rows: [] },
	items: { count: 0, rows: [], cycle: null },
	docs: { count: 0, rows: [] },
	worktrees: [],
	automations: [],
	apps: [],
	run: { local: mac, box, app: null },
	activity: [],
};

/** The project's machine is offline. */
export const OFFLINE: ProjectHome = { ...HOME, machine: { ...mac, online: false }, run: { ...HOME.run, local: { ...mac, online: false } } };

/** Running on this computer. */
export const RUNNING: ProjectHome = { ...HOME, apps: [{ ...app, runsOn: { id: mac.id, name: mac.name, online: true } }], run: { ...HOME.run, app: { ...app, runsOn: { id: mac.id, name: mac.name, online: true } } } };

/** Stopped: the Playtest sheet offers to start it on the box. */
export const STOPPED: ProjectHome = { ...HOME, apps: [{ ...app, status: "stopped" }], run: { ...HOME.run, app: { ...app, status: "stopped" } } };
