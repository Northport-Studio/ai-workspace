/* Fixtures for the project home (O7, O53): the Shed project of Northport, with a cycle, worktrees and its app. */
import type { ProjectHome } from "@yard/shared/contract";

const now = Date.parse("2026-12-30T12:00:00Z");
const at = (min: number): string => new Date(now + min * 60_000).toISOString();

const mac = { id: "rn_mac", name: "alex-mac", kind: "computer" as const, online: true, hosting: true };
const box = { id: "rn_box", name: "studio-box", kind: "box" as const, online: true, hosting: true };
/** Fourteen days of checks: one slow day, one with down time. */
const uptime = Array.from({ length: 14 }, (_, n) => ({ day: new Date(now - (13 - n) * 86_400_000).toISOString().slice(0, 10), percent: n === 4 ? 95 : n === 9 ? 80 : 100 }));
const app = { id: "app_shed", title: "Shed", subdomain: "shed", url: "https://shed.northport.example", status: "live" as const, runsOn: { id: box.id, name: box.name, online: true }, uptime };
const sam = { kind: "user" as const, name: "Sam Okafor" };
const alex = { kind: "user" as const, name: "Alex Rivera" };

export const HOME: ProjectHome = {
	project: { id: "ws_shed", key: "SHED", slug: "shed", name: "Shed", colour: "green", defaultAgent: "Claude", canEdit: true, description: "A cosy farming game about fixing up an old shed.", objectId: "obj_shed", comments: 3 },
	channel: { id: "cv_shed", name: "shed" },
	usedBy: [{ id: "ws_ferry", key: "FERRY", slug: "ferry", name: "Ferry", colour: "blue" }],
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
			{ id: "o_p1", title: "Inventory screen", path: ".yard/prototypes/inventory.yproto", updatedAt: at(-90), author: sam, madeFor: "SHED-12" },
			{ id: "o_p2", title: "Crafting menu", path: ".yard/prototypes/crafting.yproto", updatedAt: at(-60 * 26), author: alex, madeFor: null },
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
			{ id: "o_d1", title: "Game design", path: ".yard/docs/design.ydoc", updatedAt: at(-30), author: alex, madeFor: null },
			{ id: "o_d2", title: "Playtest notes", path: ".yard/docs/playtest-notes.ydoc", updatedAt: at(-60 * 5), author: sam, madeFor: "SHED-14" },
		],
	},
	worktrees: [
		{ id: "t1", repo: "shed-game", container: "controller-shop", branch: "controller-shop", base: "main", itemRef: "SHED-12", ahead: 4, dirty: 2, pr: { number: 31, url: "https://example.test/pr/31", state: "open" }, agent: { name: "Claude", provider: "claude" } },
		{ id: "t2", repo: "shed-game", container: "save-slots", branch: "save-slots", base: "main", itemRef: "SHED-14", ahead: 1, dirty: 0, pr: null, agent: null },
		{ id: "t3", repo: "shed-site", container: "press-kit", branch: "press-kit", base: "main", itemRef: "SHED-7", ahead: 0, dirty: 0, pr: { number: 28, url: "https://example.test/pr/28", state: "merged" }, agent: null },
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
		{ kind: "item", id: "i_12", ref: "SHED-12", title: "Controller support for the shop", at: at(-8), actor: { kind: "agent", name: "Claude" }, from: null },
		{ kind: "item", id: "i_14", ref: "SHED-14", title: "Save files lose the last slot", at: at(-12), actor: null, from: null },
		{ kind: "link", id: "o_f1", ref: null, title: "Ferry crossing map", at: at(-20), actor: { kind: "user", name: "Kai Lund" }, from: { key: "FERRY", name: "Ferry", colour: "blue" } },
		{ kind: "doc", id: "o_d1", ref: null, title: "Game design", at: at(-30), actor: alex, from: null },
		{ kind: "prototype", id: "o_p1", ref: null, title: "Inventory screen", at: at(-90), actor: sam, from: null },
		{ kind: "app", id: "app_shed", ref: null, title: "Shed", at: at(-60 * 3), actor: null, from: null },
	],
};

/** A poster for the inventory prototype (a drawn screen, as `prototype.json`'s first clip would be). */
// tokens-allow: fixture artwork for a prototype poster, not UI colour
const posterSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#f4efe6"/><rect x="16" y="16" width="120" height="148" rx="8" fill="#e2d6c2"/><g fill="#c9b79b">${[0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => `<rect x="${156 + c * 52}" y="${16 + r * 38}" width="44" height="30" rx="4"/>`).join("")).join("")}</g></svg>`;
export const POSTERS: Record<string, string> = { o_p1: `data:image/svg+xml;utf8,${encodeURIComponent(posterSvg)}` };

/** A new project: nothing yet, every card empty. */
export const EMPTY: ProjectHome = {
	...HOME,
	project: { ...HOME.project, defaultAgent: null, description: null, comments: 0 },
	channel: null,
	usedBy: [],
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
