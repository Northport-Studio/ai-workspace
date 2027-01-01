/**
 * Pages the screenshot capture knows about: the marketing shots, each design-system section, and one shot per page of
 * the app. In `path`, `:org` becomes the seeded org slug, `:project` the seeded project's key, `:item` its container's
 * item (`KEY-n`), `:conversation` and `:thread` a channel and a thread made for the run, `:workspace` the seeded
 * workspace slug, `:container` the seeded container and `:inviteToken` a valid invite token.
 * Plain data so bun scripts can import it.
 */
import { DEMO_HOME_MOCKS } from "./home-demo.ts";

/** One step of a shot. `unless`: these steps, only when nothing matches the selector (made by an earlier shot already). `long`: a `waitFor` for the scripted agent, which takes a while. */
export type Step = { store?: [key: string, value: string]; click?: string; clickIfPresent?: string; clickIfVisible?: string; clickThrough?: string; shiftClick?: string; ctrlClick?: string; rightClick?: string; rightClickAt?: [selector: string, x: number, y: number]; clickOr?: [selector: string, opener: string, item: string]; press?: string; hover?: string; dragOver?: [selector: string, items: unknown[]]; dragHold?: [from: string, to: string, at?: [x: number, y: number]]; drop?: [selector: string, items: unknown[]]; fill?: [selector: string, value: string]; paste?: [selector: string, text: string]; waitFor?: string; gone?: string; unless?: [selector: string, steps: Step[]]; long?: boolean };

export interface CaptureTarget {
	id: string;
	path: string;
	/** Selector that must be visible before the shot is taken. */
	waitFor: string;
	/** Needs the API and seeded data: captured only with `--stack`. */
	needsStack?: boolean;
	/** Seeded person to be signed in as. Omit for signed-out pages. */
	as?: "alex" | "hannah" | "sam";
	/** Interactions to perform before the shot (open a dialog, switch a tab). */
	/** In a step, `{viewport}` becomes the viewport and theme of the shot (`desktop-dark`) so repeated runs stay unique. */
	/** In a `fill` value, `{fixture}` becomes the address of a local web page with a title, a description and a picture (`scripts/preview-fixture.ts`). */
	/** `gone` waits until nothing matches the selector any more (toasts that would lie over what the shot is of). */
	/** `shiftClick` clicks with Shift held (adds a block to the canvas selection); `press` presses a key or a chord (`Control+g`). */
	/** `ctrlClick` clicks with Control held (adds a project to the sidebar selection). */
	/** `rightClick` presses the secondary button (a context menu); `rightClickAt` does so at a point of the element, where its middle is covered. `clickOr` clicks the control when it is shown, else opens the menu that holds it (a phone's "…") and picks the item. */
	/** `store` sets a `localStorage` entry and loads the page again: what this browser keeps (the frame, the chat's size). */
	/** `clickIfPresent` clicks only when the selector matches something now (a step an earlier shot may have taken already); `clickIfVisible` only when it shows (a control only one size has, such as a phone's "…"); `clickThrough` clicks even where a neighbour's edge lies over the control. */
	steps?: Step[];
	/** Captured at this size only: the state does not exist at the other one. */
	only?: "desktop" | "mobile";
	/** The desktop shot is taken at this width (× 1024) instead of 1440 × 900: a tablet or a narrow window. */
	narrow?: number;
	/**
	 * Captured as a split pane of this size (`[width, height]`, its tab strip aside) shows the page the steps reached,
	 * in place of the two viewports (`capture.ts`).
	 */
	pane?: [width: number, height: number];
	/** With `pane`: steps taken in the pane once it is drawn (open what only shows once pressed). */
	paneSteps?: Step[];
	/** Captured in this theme only: the steps change the stack's data, so a second pass would start from another state. */
	theme?: "light" | "dark";
	/** A touch screen (`hover: none`): controls only touch shows, such as a project row's ⓘ. */
	touch?: boolean;
	/**
	 * API answers the capture stands in for, for what the stack cannot produce. `path` is a regular expression tested
	 * against the request's path; the first mock that matches path and method answers.
	 */
	/** `query`: the request's query must contain it (`""`: the request has no query at all). */
	mocks?: { path: string; query?: string; method?: "GET" | "POST" | "PUT" | "DELETE"; status?: number; body: unknown }[];
	/**
	 * A screenshot for the marketing page: `capture --marketing` takes it at 1440 × 900 in both themes, as the window
	 * shows it (not the full page), into `apps/web/static/marketing/<name>-<theme>.png`.
	 */
	marketing?: string;
	/** The browser has no first place of its own: the bare workspace address opens Home, as for someone new. */
	home?: boolean;
	/** A board as its docs. Without it a board shows its old canvas (`?canvas=1`), which the canvas shots are of. */
	docs?: boolean;
}

export const VIEWPORTS = [
	{ id: "desktop", width: 1440, height: 900 },
	{ id: "mobile", width: 390, height: 844 },
] as const;

/** Every target is captured in both themes; the browser's colour scheme picks one, as a visitor's system would. */
export const THEMES = ["light", "dark"] as const;

type Mocks = NonNullable<CaptureTarget["mocks"]>;

/** Toasts that would lie over the shot. */
const NO_TOAST: Step = { gone: "[aria-live='polite'] > [role='status']" };

/** The hero's Home lists a few of the workspace's files under Recent files, as the landing draws it: docs and a prototype besides its repository. */
const MARKETING_LIBRARY: Mocks[number] = {
	path: "^/v1/workspaces/[^/]+/library$",
	method: "GET",
	body: {
		docs: [
			{ id: "doc_mainspec", title: "Main spec", untitled: false, archived: false, excerpt: "", createdAt: "2026-11-07T09:58:00.000Z", sheetId: null },
			{ id: "doc_uirules", title: "UI rules", untitled: false, archived: false, excerpt: "", createdAt: "2026-11-06T16:00:00.000Z", sheetId: null },
			{ id: "doc_pricing", title: "Pricing notes", untitled: false, archived: false, excerpt: "", createdAt: "2026-11-04T10:00:00.000Z", sheetId: null },
		],
		prototypes: [{ id: "proto_bulkbar", title: "Bulk bar", archived: false, round: 3, image: null, sheetId: null }],
	},
};

/** When the mocked objects last changed. In a mock's answer `{projectId}` becomes the seeded project's id (`capture.ts`). */
const AT = "2026-12-30T10:00:00.000Z";

/** One object of the project, as `GET /v1/projects/{p}/objects` lists it. */
const object = (id: string, bundleKind: "doc" | "proto" | "flow", path: string, title: string, refId = path) => ({ id, projectId: "{projectId}", kind: bundleKind === "proto" ? "prototype" : bundleKind === "flow" ? "automation" : "doc", refId, bundleKind, path, name: path.slice(path.lastIndexOf("/") + 1), title, madeBy: null, updatedAt: AT, broken: false, deleted: false });

/** A file of a bundle, as `GET /v1/objects/{id}/file` reads it. */
const file = (path: string, content: string, schema: string | null = null) => ({ path, content, encoding: "utf8", size: content.length, truncated: false, mtimeMs: Date.parse(AT), schema });

/** The Photos shots' library: eight pictures of the asset grid's shoot, each a flat landscape drawn as an SVG. */
const PHOTO_SKIES: [id: string, w: number, h: number, sky: string, ground: string, caption: string][] = [
	["ph_dock", 1600, 1067, "#9cc3e4", "#3f6b4e", "The dock at seven"], // tokens-allow: photo fixture colours
	["ph_crane", 1067, 1600, "#f0b87a", "#5a4636", "Crane over the yard"], // tokens-allow: photo fixture colours
	["ph_stack", 1600, 1200, "#c9d6df", "#7a8794", "Container stacks"], // tokens-allow: photo fixture colours
	["ph_dusk", 1600, 900, "#e58f6f", "#2e3a59", "Dusk from the quay"], // tokens-allow: photo fixture colours
	["ph_fog", 1200, 1600, "#dfe4e8", "#9aa5ad", "Fog on berth 4"], // tokens-allow: photo fixture colours
	["ph_rail", 1600, 1067, "#b5d3ea", "#6b5a45", "Rail spur"], // tokens-allow: photo fixture colours
	["ph_night", 1600, 1067, "#1d2742", "#0d121f", "Night shift"], // tokens-allow: photo fixture colours
	["ph_gulls", 1600, 1200, "#a9d2f0", "#d9c9a3", "Gulls on the breakwater"], // tokens-allow: photo fixture colours
];
const svgPhoto = (w: number, h: number, sky: string, ground: string) =>
	btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${sky}"/><circle cx="${w * 0.72}" cy="${h * 0.3}" r="${Math.min(w, h) * 0.08}" fill="#fff6d8" opacity="0.8"/><path d="M0 ${h * 0.68} L${w * 0.3} ${h * 0.55} L${w * 0.55} ${h * 0.64} L${w} ${h * 0.5} V${h} H0 Z" fill="${ground}"/></svg>`); // tokens-allow: photo fixture colours
/** A remote run waiting for permission on Settings › Machines, and one standing "Always for this project". */
const REMOTE_PROMPT_FILES = ["package.json", "src/app.ts", "src/window.ts", "src/window.test.ts", "tests/windows/open.ps1", "README.md"];
const REMOTE_PROMPT_MOCKS: Mocks = [
	{
		path: "^/v1/orgs/[^/]+/remote-runs/pending$",
		body: {
			runs: [
				{
					id: "rrn_capture01",
					containerId: "ctr_atlas",
					runnerId: "rnr_winbox",
					runnerName: "win-desk-02",
					needKey: "desktop:windows",
					command: "npm run test:windows",
					state: "queued",
					exitCode: null,
					error: null,
					probe: false,
					artifacts: [],
					screenshots: [],
					startedBy: "usr_alex",
					createdAt: AT,
					finishedAt: null,
					approval: {
						state: "waiting",
						choice: null,
						by: null,
						via: null,
						at: null,
						approvers: [],
						preview: {
							runId: "rrn_capture01",
							computer: { id: "rnr_winbox", name: "win-desk-02" },
							project: { id: "ctr_atlas", title: "Atlas app" },
							workspace: { id: "ws_north", name: "Northport" },
							requestedBy: { id: "usr_alex", name: "Alex K" },
							commands: ["npm run test:windows"],
							probe: false,
							files: { count: 214, bytes: 3_482_112, list: REMOTE_PROMPT_FILES.map((p, i) => ({ path: `atlas/${p}`, size: 1200 + i * 830 })), truncated: true, repos: [{ repo: "atlas", sha: "3f2a9c1", count: 214, bytes: 3_482_112 }] },
							returns: "The log, the exit code and the files the command writes to $YARD_OUT, into .yard/remote/<run>/ (200 MB at most).",
							maxOutputBytes: 209_715_200,
							timeoutMinutes: 30,
							expiresAt: "2099-01-01T00:00:00.000Z",
						},
					},
				},
			],
		},
	},
	{
		path: "^/v1/orgs/[^/]+/remote-runs/grants$",
		body: { grants: [{ id: "rrd_capture01", runnerId: "rnr_gpu", runnerName: "northport-gpu-01", workspaceId: "ws_north", workspaceName: "Northport", containerId: "ctr_atlas", containerTitle: "Atlas app", choice: "project", by: "Sam R", createdAt: AT }] },
	},
];

const PHOTO_MOCKS: Mocks = [
	{
		path: "^/v1/projects/[^/]+/photos$",
		body: {
			photos: PHOTO_SKIES.map(([id, width, height, , , caption], i) => ({ id, projectId: "{projectId}", path: `photos/shoot/${id.slice(3)}.jpg`, kind: "photo", takenAt: `2026-12-${i < 5 ? 28 : 27}T${String(16 - i).padStart(2, "0")}:15:00.000Z`, width, height, durationMs: null, shotBy: null, caption, exif: null, favourite: i === 1, favourites: i === 1 ? 1 : 0, deleted: false, addedAt: AT })),
			nextCursor: null,
		},
	},
	// Recently deleted has none (the later mock answers first).
	{ path: "^/v1/projects/[^/]+/photos$", query: "trashed=true", body: { photos: [], nextCursor: null } },
	{ path: "^/v1/projects/[^/]+/albums$", body: { albums: [] } },
	...PHOTO_SKIES.map(([id, w, h, sky, ground]): Mocks[number] => ({ path: `^/v1/photos/${id}/thumb$`, body: { mime: "image/svg+xml", content: svgPhoto(w, h, sky, ground) } })),
];

/** A doc kept as a bundle (layout v2), for its Raw view: its Markdown and its identity file. */
const DOC_BUNDLE_MOCKS: Mocks = [
	{ path: "^/v1/projects/[^/]+/objects$", query: "kind=doc", body: { objects: [object("obj_relnotes", "doc", ".yard/docs/release-notes.ydoc", "Release notes", "")], truncated: false } },
	{
		path: "^/v1/objects/obj_relnotes/tree$",
		body: {
			object: object("obj_relnotes", "doc", ".yard/docs/release-notes.ydoc", "Release notes", ""),
			files: [
				{ path: "index.md", dir: false, size: 412, mtimeMs: Date.parse(AT), schema: null, readOnly: false },
				{ path: ".meta", dir: true, size: 0, mtimeMs: Date.parse(AT), schema: null, readOnly: false },
				{ path: ".meta/meta.json", dir: false, size: 96, mtimeMs: Date.parse(AT), schema: "yard/doc@1", readOnly: false },
			],
			truncated: false,
		},
	},
	{ path: "^/v1/objects/obj_relnotes/file$", query: "meta", body: file(".meta/meta.json", `{\n  "schema": "yard/doc@1",\n  "id": "doc_relnotes01",\n  "title": "Release notes",\n  "madeBy": { "item": "ASSET-3" }\n}\n`, "yard/doc@1") },
	{ path: "^/v1/objects/obj_relnotes/file$", query: "index.md", body: file("index.md","# Release notes\n\n## Asset library 1.4\n\n- Bulk select: Shift-click a range of assets, then tag, move or delete them at once.\n- Undo: the last bulk change can be undone from its toast for ten seconds.\n- The grid keeps its scroll position when you come back from an asset.\n\n## Known issues\n\n- On small screens the Undo toast can cover the last row. Fixed in 1.4.1.\n") },
];

/** A run and a hosted app for a doc's live cards and Chat's chips: the seed has neither. */
const W21_LIVE_MOCKS: Mocks = [
	{
		path: "^/v1/runs/run_w21demo$",
		body: { id: "run_w21demo", number: 12, kind: "test", sourceTable: "items", sourceId: "itm_1", projectId: "{projectId}", itemId: null, title: "Nightly tests", status: "succeeded", agentAccountId: null, startedBy: null, machineId: null, location: "remote", queuedAt: AT, startedAt: AT, endedAt: AT, durationMs: 41_000, testsPassed: 212, testsFailed: 0, costCents: null, tokensIn: null, tokensOut: null, diagnosis: null },
	},
	{
		path: "^/v1/apps/app_w21demo$",
		body: { id: "app_w21demo", projectId: "{projectId}", projectKey: null, projectName: "Shed", name: "shed-site", title: "Shed site", subdomain: "shed", url: "https://shed.example.com", access: "org", persistence: "none", stopAfterDays: null, runsOn: null, status: "live", error: null, uptime: [], updatedAt: AT },
	},
];

/** A prototype kept as a bundle, opened on its first round: two HTML screens. */
const PROTO_MANIFEST = {
	schema: "yard/proto@2",
	title: "Bulk bar",
	rounds: [{ round: 1, tracks: [{ id: "screen", kind: "screen", clips: [{ id: "grid", kind: "html", src: "round-1/grid.html", startMs: 0, durationMs: 5000 }, { id: "selected", kind: "html", src: "round-1/selected.html", startMs: 5000, durationMs: 5000 }] }] }],
	madeBy: { item: "ASSET-3" },
};
const protoScreen = (selected: number) =>
	`<!doctype html><html><body style="margin:0;font:14px system-ui;background:#f7f7f5;color:#1f1f1f"><div style="padding:16px;display:grid;grid-template-columns:repeat(4,1fr);gap:10px">${Array.from({ length: 12 }, (_, i) => `<div style="aspect-ratio:4/3;border-radius:8px;background:${i < selected ? "#d6e4ff" : "#e6e6e3"};outline:${i < selected ? "2px solid #3b6fe0" : "none"}"></div>`).join("")}</div>${selected ? `<div style="position:fixed;left:50%;bottom:16px;transform:translateX(-50%);background:#1f1f1f;color:#fff;border-radius:10px;padding:8px 14px">${selected} selected · Tag · Move · Delete</div>` : ""}</body></html>`; // tokens-allow: prototype fixture page
const PROTO_MOCKS: Mocks = [
	{ path: "^/v1/projects/[^/]+/objects$", query: "kind=proto", body: { objects: [object("obj_bulkbar", "proto", ".yard/prototypes/bulk-bar.yproto", "Bulk bar")], truncated: false } },
	{ path: "^/v1/objects/obj_bulkbar/file$", query: "prototype.json", body: file("prototype.json", JSON.stringify(PROTO_MANIFEST), "yard/proto@2") },
	{ path: "^/v1/objects/obj_bulkbar/file$", query: "grid.html", body: file("round-1/grid.html", protoScreen(0)) },
	{ path: "^/v1/objects/obj_bulkbar/file$", query: "selected.html", body: file("round-1/selected.html", protoScreen(3)) },
	{ path: "^/v1/objects/obj_bulkbar/comments$", body: { threads: [], objectId: "obj_bulkbar", projectId: "{projectId}" } },
	// The bundle's files, for the Details inspector (Inside, Size).
	{
		path: "^/v1/objects/obj_bulkbar/tree$",
		body: {
			object: object("obj_bulkbar", "proto", ".yard/prototypes/bulk-bar.yproto", "Bulk bar"),
			files: [
				{ path: "prototype.json", dir: false, size: 512, mtimeMs: Date.parse(AT), schema: "yard/proto@2", readOnly: false },
				{ path: "round-1", dir: true, size: 0, mtimeMs: Date.parse(AT), schema: null, readOnly: false },
				{ path: "round-1/grid.html", dir: false, size: 2140, mtimeMs: Date.parse(AT), schema: null, readOnly: false },
				{ path: "round-1/selected.html", dir: false, size: 2310, mtimeMs: Date.parse(AT), schema: null, readOnly: false },
			],
			truncated: false,
		},
	},
];

/** The nightly asset check: an automation with four steps, and its last run, where the agent's step failed. */
const NIGHTLY_STEPS = [
	{ id: "export", name: "Export the asset index", type: "script" },
	{ id: "review", name: "Review broken thumbnails", type: "agent" },
	{ id: "approve", name: "Approve the fixes", type: "approval" },
	{ id: "tell", name: "Tell #design-review", type: "notify" },
];
const NIGHTLY = {
	id: "auto_nightly",
	indexed: true,
	slug: "nightly-asset-check",
	title: "Nightly asset check",
	kind: "workflow",
	enabled: true,
	triggers: [{ type: "schedule", cron: "0 3 * * *", timezone: "UTC" }, { type: "manual" }],
	path: ".yard/automations/nightly-asset-check.flow",
	bundleState: "written",
	legacy: {},
	health: null,
	nextRunAt: "2026-12-31T03:00:00.000Z",
	description: "Rebuilds the asset index every night, has an agent fix broken thumbnails and posts what changed.",
	draft: false,
	steps: NIGHTLY_STEPS,
	inputs: [],
	button: null,
	ownerId: null,
	runsOn: null,
	lastRunAt: "2026-12-30T03:00:00.000Z",
	version: 3,
	flow: {
		schema: "yard/flow@1",
		name: "nightly-asset-check",
		title: "Nightly asset check",
		description: "Rebuilds the asset index every night, has an agent fix broken thumbnails and posts what changed.",
		kind: "workflow",
		triggers: [{ type: "schedule", cron: "0 3 * * *", timezone: "UTC" }, { type: "manual" }],
		inputs: [],
		steps: [
			{ id: "export", name: "Export the asset index", type: "script", run: "bun run assets:index --out index.json", secrets: [], logins: [], alwaysRun: false, tools: [], reads: [], writes: ["index.json"] },
			{ id: "review", name: "Review broken thumbnails", type: "agent", prompt: "Open index.json, find assets whose thumbnail is missing or blank, and regenerate them.", optional: false, secrets: [], logins: [], alwaysRun: false, tools: [], reads: ["index.json"], writes: [] },
			{ id: "approve", name: "Approve the fixes", type: "approval", approvers: [], secrets: [], logins: [], alwaysRun: false, tools: [], reads: [], writes: [] },
			{ id: "tell", name: "Tell #design-review", type: "notify", message: "Nightly asset check: {{steps.review.summary}}", to: [], secrets: [], logins: [], alwaysRun: true, tools: [], reads: [], writes: [] },
		],
		outputs: [],
		repos: [],
	},
};
const AUTOMATION_MOCKS: Mocks = [
	{ path: "^/v1/automations/auto_nightly$", body: NIGHTLY },
	// The editor reads the last runs and the agent's unsaved bundle changes; the real API answers both for a known automation.
	{ path: "^/v1/automations/auto_nightly/runs$", body: { runs: [] } },
	{ path: "^/v1/automations/auto_nightly/changes$", body: { files: [], flowYaml: null, flow: null, problems: [], version: 1 } },
	{ path: "^/v1/objects/auto_nightly/tree$", body: { object: object("auto_nightly", "flow", NIGHTLY.path, NIGHTLY.title), files: [{ path: "flow.yaml", dir: false, size: 920, mtimeMs: Date.parse(AT), schema: null, readOnly: false }], truncated: false } },
	{
		path: "^/v1/automation-runs/run_nightly_30$",
		body: {
			id: "run_nightly_30",
			automationId: "auto_nightly",
			status: "failed",
			health: null,
			test: false,
			trigger: "schedule",
			waitingFor: null,
			error: "Review broken thumbnails: 2 thumbnails could not be regenerated (assets/brand/hero@2x.png, assets/ui/empty.svg).",
			steps: [
				{ id: "export", name: "Export the asset index", type: "script", status: "passed", durationMs: 4200, error: null },
				{ id: "review", name: "Review broken thumbnails", type: "agent", status: "failed", durationMs: 96_000, error: "2 thumbnails could not be regenerated." },
				{ id: "approve", name: "Approve the fixes", type: "approval", status: "skipped", durationMs: null, error: null, skipReason: "An earlier step failed" },
				{ id: "tell", name: "Tell #design-review", type: "notify", status: "passed", durationMs: 300, error: null },
			],
			startedAt: "2026-12-30T03:00:00.000Z",
			finishedAt: "2026-12-30T03:01:41.000Z",
		},
	},
];

/** The design system's sections made of stories (`catalog/registry.ts`, round 3), each drawn whole under `?section=`. */
const SECTIONS = ["actions", "menus", "inputs", "collections", "navigation", "feedback", "objects", "layout", "data", "code", "rich"];
/** The sections that are sheets of their own, with what each waits for. */
const SHEETS: [id: string, waitFor: string][] = [
	["foundations", "[data-foundations-colour]"],
	["hierarchy", "[data-hierarchy-levels]"],
	["logo-marks", "[data-agent-marks] [data-agent-logo]"],
	["dark", "[data-dark-sheet] [data-theme-copy='dark']"],
];

/** A signed-in page of the seeded workspace: `[id, path, waitFor]`. */
const PAGES: [id: string, path: string, waitFor: string][] = [
	["setup", "/setup", "form[data-setup-step='1'] input[name='slug']"],

	["org-settings-general", "/:org/settings/general", "[data-page='settings'][data-section='general'] .p-setgroup"],
	["org-settings-members", "/:org/settings/members", "[data-page='settings'][data-section='members'] [data-person]"],
	["org-settings-storage", "/:org/settings/storage", "[data-page='settings'][data-section='storage'] [role='radiogroup']"],
	["org-settings-usage", "/:org/settings/usage", "[data-page='settings'][data-section='usage'] .p-setgroup"],
	["org-settings-api-keys", "/:org/settings/api-keys", "[data-api-keys='organization']"],
	["settings-models", "/:org/settings/models", "[data-page='settings'][data-section='models'] [data-roster-account], [data-page='settings'][data-section='models'] .p-setgroup"],
	// The old Account pages are the You sections of Settings now (the old `/:org` and `/:org/runners` pages are
	// `org-home` and `settings-machines`).
	["account", "/:org/settings/account", "[data-page='settings'][data-section='account'] input[name='name']"],
	["account-email", "/:org/settings/notifications", "[data-page='settings'][data-section='notifications'] [data-notif-event]"],
	["account-api-keys", "/:org/settings/personal-api-keys", "[data-page='settings'][data-section='personal-api-keys'] [data-api-keys='personal']"],
	["account-connections", "/:org/settings/agents", "[data-page='settings'][data-section='agents'] :is([data-agent-account], [data-agent-group])"],
	["account-github", "/:org/settings/github-accounts", "[data-page='settings'][data-section='github-accounts'] .p-setgroup"],
	["account-appearance", "/:org/settings/appearance", "[data-page='settings'][data-section='appearance'] input[type='radio']"],
	["account-features", "/:org/settings/my-features", "[data-page='settings'][data-section='my-features'] [data-hide-feature]"],
	// What the old workspace pages (`/:org/w/:workspace/…`, now redirects) showed, at the places they moved to. Home,
	// the canvas, Everything, Projects, Apps, Runners and the spec tab are the project's home, `a-canvas`, `w-items`,
	// `a-apps`, `settings-machines` and the item page (wave 10) already.
	["mods", "/:org/mods", "[data-view='mods']"],
	["mod-page", "/:org/mods/studio", "[data-view='mod'] h1"],
	["insights", "/:org/:project/insights", "[data-view='insights'] h1"],
	["studio-pipeline", "/:org/:project/studio", "[data-view='studio'] [data-studio-showcase]"],
	["studio-videos", "/:org/:project/studio?tab=videos", "[data-view='studio'] [data-studio-video-row]"],
	["studio-templates", "/:org/:project/studio?tab=templates", "[data-view='studio'] [data-studio-template]"],
	["studio-library", "/:org/:project/studio?tab=library", "[data-view='studio'] [data-studio-phrase]"],
	["studio-brief", "/:org/:project/studio?tab=brief", "[data-view='studio'] [data-studio-brief] [data-studio-swatch]"],
	["files-conflicts-empty", "/:org/:project/files/~conflicts", "[data-files-conflicts]"],
	["feedback-empty", "/:org/:project/feedback", "[data-view='feedback'][data-feedback-loaded='true'] [data-feedback-settings]"],
	["checks-empty", "/:org/:project/automations/checks", "[data-automations-health]"],
	["search-results", "/:org/:project/files?q=asset", "[data-files-page]"],
	["project-settings-access", "/:org/:project/settings/access", "[data-project-section='access'] [data-project-machines]"],
	["project-settings-resources", "/:org/:project/settings/resources", "[data-project-section='resources'] [data-storage] [data-legend]"],
	["project-settings-processes", "/:org/:project/settings/processes", "[data-project-section='processes'] :is([data-processes], [data-processes-unsupported], [data-processes-empty])"],
	["project-settings-items", "/:org/:project/settings/items", "[data-project-section='projects'] [data-closed-projects]"],
	["project-settings-members", "/:org/:project/settings/members", "[data-project-section='members'] [data-access-members] [data-member]"],
	["item-tab-plan", "/:org/:project/items/:item?tab=plan", "[data-item-page] [data-item-tab='plan']"],
	["item-tab-context", "/:org/:project/items/:item?tab=context", "[data-item-page] [data-item-tab]"],
	["item-tab-files", "/:org/:project/items/:item?tab=files", "[data-item-page] [data-item-tab]"],
	["item-tab-changes", "/:org/:project/items/:item?tab=changes", "[data-item-page] [data-item-tab='changes']"],
];

export const CAPTURE_TARGETS: CaptureTarget[] = [
	// ── Marketing screenshots (`--marketing`) ──────────────────────
	{ id: "marketing-spec", marketing: "spec", path: "/:org/w/:workspace/c/:container?tab=plan", waitFor: "[data-spec-pane] [data-spec-editor] .paper-doc h1, [data-plan-tab]", needsStack: true, as: "alex", only: "desktop" },
	// Start work, and let the scripted agent finish: its commits fill the Git view, and its report is on the project page.
	{
		id: "marketing-report",
		marketing: "report",
		path: "/:org/w/:workspace/c/:container",
		waitFor: "[data-project-card='report'][data-report-state='read'] [data-report-title]",
		needsStack: true,
		as: "alex",
		only: "desktop",
		steps: [{ waitFor: "[data-spec-actions] button, [data-view='container'][data-container-status='done']" }, { clickIfPresent: "[data-spec-actions] button:text-is('Start work')" }, { waitFor: "[data-view='container'][data-container-status='done'] [data-project-card='report'][data-report-state='read']", long: true }, { hover: "[data-project-card='report'] [data-report-title]" }, NO_TOAST],
	},
	{ id: "marketing-git", marketing: "git", path: "/:org/w/:workspace/c/:container?tab=changes", waitFor: "[data-worktree] [role='listbox'] [role='option'] >> nth=1", needsStack: true, as: "alex", only: "desktop" },
	// The workspace as it opens: Home with its one composer, what needs you and recent files, as the demo workspace has
	// them (a real agent, five projects, five files), without the sidebar, as the hero draws it.
	{
		id: "marketing-board",
		marketing: "board",
		path: "/:org/w/:workspace",
		waitFor: "[data-view='home'] [data-home-section='needs-you'] [data-home-row]",
		needsStack: true,
		as: "alex",
		home: true,
		only: "desktop",
		mocks: [...DEMO_HOME_MOCKS, MARKETING_LIBRARY],
		steps: [{ store: ["yard:frame", JSON.stringify({ sidebarOpen: false })] }, { waitFor: "[data-view='home'] h1" }, { clickIfPresent: "[data-bind-prompt] button[aria-label='Not now']" }, { clickIfVisible: "[data-bind-prompt] button[aria-label='Not now']" }, { waitFor: "[data-home-section='recent'] [data-home-row]" }],
	},
	// The homepage's tour: Everything (context), Mods, Computers, from the demo workspace as it is.
	...(["everything", "mods", "computers"] as const).map((place): CaptureTarget => ({ id: `marketing-${place}`, marketing: place, path: `/:org/w/:workspace/${place}`, waitFor: `[data-view='${place}']`, needsStack: true, as: "alex", only: "desktop", steps: [NO_TOAST] })),

	// ── The design system: its front page, then each section whole ──
	{ id: "design-system", path: "/design-system", waitFor: "[data-section='overview'] a" },
	...SHEETS.map(([id, waitFor]): CaptureTarget => ({ id: `design-system-${id}`, path: `/design-system?section=${id}`, waitFor })),
	// It waits for the frame's document too (`data-frame-ready`), so the custom element is drawn, not blank.
	{ id: "design-system-patterns", path: "/design-system?section=patterns", waitFor: "[data-view-frame][data-frame-ready]" },
	...SECTIONS.map((id): CaptureTarget => ({ id: `design-system-${id}`, path: `/design-system?section=${id}`, waitFor: `[data-section='${id}'] [data-component]` })),
	...SHEETS.map(([id, waitFor]): CaptureTarget => ({ id: `design-system-${id}-comfortable`, path: `/design-system?section=${id}&scale=comfortable`, waitFor })),

	// ── Marketing, docs and auth: static pages that need no API ──
	{ id: "home", path: "/", waitFor: "#hero" },
	{ id: "pricing", path: "/pricing", waitFor: "[data-page='pricing'] [data-sizing-table]" },
	{ id: "privacy", path: "/privacy", waitFor: "article h1" },
	{ id: "terms", path: "/terms", waitFor: "article h1" },
	{ id: "docs", path: "/docs", waitFor: "#docs-hub" },
	{ id: "docs-mods", path: "/docs/mods/mods", waitFor: "article h1" },
	{ id: "docs-page", path: "/docs/features/canvas", waitFor: "article h1" },
	{ id: "docs-tutorial", path: "/docs/tutorials/first-project", waitFor: "[data-demo]" },
	{ id: "docs-api", path: "/docs/api", waitFor: "#schemas" },
	{ id: "signin", path: "/signin", waitFor: "form[data-page='signin'] button[type='submit']" },
	{ id: "signup", path: "/signup", waitFor: "form[data-page='signup'] button[type='submit']" },
	{ id: "site-mega", path: "/", waitFor: "#hero", steps: [{ clickIfVisible: "[aria-controls='site-product']" }], only: "desktop" },
	{ id: "download", path: "/download", waitFor: "[data-page='download'] h1" },

	// ── The app: need the API and the seeded Northport org ──
	{ id: "invite", path: "/invite/:inviteToken", waitFor: "[data-page='invite'] h1", needsStack: true },
	{ id: "admin-claim", path: "/admin", waitFor: "[data-page='admin-claim']", needsStack: true, as: "sam" },
	...PAGES.map(([id, path, waitFor]): CaptureTarget => ({ id, path, waitFor, needsStack: true, as: "alex", ...(id === "item-tab-changes" ? { only: "desktop" as const } : {}) })),
	{ id: "studio-video", path: "/:org/:project/studio?tab=videos", waitFor: "[data-studio-outputs] [data-needs-look]", steps: [{ click: "[data-studio-video-row]:has-text('Devlog #12')" }], needsStack: true, as: "alex" },
	{ id: "studio-uses", path: "/:org/:project/items/:item?tab=mod:studio/uses", waitFor: "table >> text=Bulk select and Undo", needsStack: true, as: "alex", only: "desktop" },
	{ id: "studio-music", path: "/:org/:project/studio?tab=library", waitFor: "[data-view='studio'] [data-studio-clip-panel]", steps: [{ click: "[data-studio-filter='music']" }, { waitFor: "[data-studio-clip-panel]" }], needsStack: true, as: "alex", only: "desktop" },
	{ id: "studio-make", path: "/:org/:project/studio?tab=templates", waitFor: "[data-view='studio'] [data-studio-plan]", steps: [{ click: "[data-studio-make]" }], needsStack: true, as: "alex", only: "desktop" },
	{ id: "studio-suggestions", path: "/:org/:project/studio", waitFor: "[data-view='studio'] [data-studio-showcase]", steps: [{ click: "[data-studio-suggest]" }, { waitFor: "[data-studio-suggestions] [data-studio-suggestion]" }], needsStack: true, as: "alex" },
	// ── Wave 7: calendar, onboarding, connect a machine and the admin sections ──
	{ id: "calendar", path: "/:org/:project/calendar", waitFor: "[data-calendar]", needsStack: true, as: "alex" },
	{ id: "calendar-month", path: "/:org/:project/calendar", waitFor: "[data-calendar]", steps: [{ clickIfPresent: "button:text-is('Month')" }, { waitFor: "[data-calendar-month]" }], needsStack: true, as: "alex" },
	...([1, 2, 3] as const).map(
		(step): CaptureTarget => ({
			id: `onboarding-${step}`,
			path: "/onboarding",
			waitFor: "form[data-page='onboarding'][data-onboarding-step='1']",
			needsStack: true,
			as: "hannah",
			// Seeded people are onboarded: the page is shown as a new account sees it.
			mocks: [{ path: "/v1/auth/me$", body: { user: { id: "u-new", email: "new@northport.dev", name: "New Person", emailVerified: true, isAdmin: false, pendingApproval: false, onboarded: false, twoFactor: { totp: false, email: false, passkeys: 0, recoveryCodesLeft: 0, preferred: null }, createdAt: "2026-12-01T00:00:00.000Z" }, orgs: [] } }],
			steps: Array.from({ length: step - 1 }, (): Step => ({ click: "form[data-page='onboarding'] button[type='submit']" })),
		}),
	),
	{ id: "connect-machine", path: "/connect", waitFor: "[data-connect-add]", needsStack: true, as: "alex" },
	{ id: "admin-overview", path: "/admin", waitFor: "[data-admin-overview]", needsStack: true, as: "alex" },
	{ id: "admin-users", path: "/admin/users", waitFor: "[data-admin-users]", needsStack: true, as: "alex" },
	{ id: "admin-storage", path: "/admin/storage", waitFor: "[data-page='admin'] h1", needsStack: true, as: "alex" },
	{ id: "admin-audit", path: "/admin/audit", waitFor: "[data-admin-audit], [data-page='admin'] .p-empty", needsStack: true, as: "alex" },
	{ id: "admin-system", path: "/admin/system", waitFor: "[data-admin-system]", needsStack: true, as: "alex" },
	{ id: "admin-instance-settings", path: "/admin/system", waitFor: "[data-admin-instance-settings] [data-instance-setting='AUTOMATIONS_ENGINE']", needsStack: true, as: "alex" },
	{ id: "admin-feedback", path: "/admin/feedback", waitFor: "[data-admin-feedback-workspace]", needsStack: true, as: "alex" },
	{ id: "admin-usage", path: "/admin/usage", waitFor: "[data-page='admin'] h1", needsStack: true, as: "alex" },
	// ── Wave 9: the mod editor in the new shell (O33) ──
	{ id: "mod-editor", path: "/:org/mods/studio/edit", waitFor: "[data-view='mod-editor'] [data-mod-editor-chat], [data-view='mod-editor'] [data-mod-editor-phone]", needsStack: true, as: "alex" },
	// ── Wave 9: the org home (O3) and New project (O5) ──
	// With its New menu open: what can be made from the org's home.
	{ id: "org-home", path: "/:org/all", waitFor: ":is([menu='m-new'], [role='menu'][aria-label='New'])", steps: [{ waitFor: "[data-page='org-home'] [data-project], [data-page='org-home'] [data-home-empty]" }, { click: "[data-home-new]" }], needsStack: true, as: "alex" },
	{ id: "new-project", path: "/:org/all?new=project", waitFor: "[data-dialog='new-project'] :is([data-create-project], [data-new-project-steps])", needsStack: true, as: "alex" },
	// ── Wave 10: every W page (work: items, inbox, chat, runs, people) and A page (apps of a project), under the seeded project's key (`:project`) or the org ──
	...(
		[
			["w-items", "/:org/:project/items", "[data-items-list]"],
			["w-items-board", "/:org/:project/items?layout=board", "[data-items-board]"],
			["w-items-cycles", "/:org/:project/items?view=cycles", "[data-items-page='cycles']"],
			["w-items-projects", "/:org/:project/items?view=projects", "[data-items-page]"],
			["w-items-ready", "/:org/:project/items?view=ready", "[data-ready-to-ship]"],
			["w-all-items", "/:org/all/items", "[data-all-items], [data-items-page='all']"],
			["w-inbox", "/:org/inbox", "[data-inbox]"],
			["w-inbox-rules", "/:org/inbox/rules", "[data-folders]"],
			["w-chat", "/:org/chat", "[data-mount='main'] :is([data-chat-sidebar], [data-chat-intro], [data-chat-off], [data-chat-list], .p-empty)"],
			["w-pinned", "/:org/pinned", "[data-page='pinned']"],
			["w-history", "/:org/:project/history", "[data-history-route]"],
			["w-people", "/:org/people", "[data-page='people']"],
			["w-agents", "/:org/agents", "[data-page='agents']"],
			["w-runs", "/:org/all/runs", "nav[aria-label='Runs'] a[aria-current='page']"],
			["w-runs-project", "/:org/:project/runs", "nav[aria-label='Runs'] a[aria-current='page']"],
			["w-runs-running", "/:org/:project/runs/running", "nav[aria-label='Runs'] a[aria-current='page']"],
			["w-runs-tests", "/:org/:project/runs/tests", "nav[aria-label='Runs'] a[aria-current='page']"],
			["w-runs-merge-queue", "/:org/:project/runs/merge-queue", "[data-runs-merge-queue]"],
			["a-files", "/:org/:project/files", "[data-files-view]"],
			["a-docs", "/:org/:project/docs", "[data-docs-list], [data-mount='main'] .p-empty"],
			["a-code", "/:org/:project/code", "[data-code-app]"],
			["a-photos", "/:org/:project/photos", "[data-photos-app]"],
			["a-prototypes", "/:org/:project/prototypes", "[data-prototypes-page]"],
			["a-canvas", "/:org/:project/canvas", "[data-canvas-app] [data-canvas]"],
			["a-automations", "/:org/:project/automations", "[data-automations-page]"],
			["a-apps", "/:org/:project/apps", "[data-apps-page]"],
		] as const
	).map(([id, path, waitFor]): CaptureTarget => ({ id, path, waitFor, needsStack: true, as: "alex" })),
	// A phone opens the row's page straight away (no split detail, no Open full page): the second click lands on its open tab.
	{ id: "w-item-page", path: "/:org/:project/items", waitFor: "[data-item-page] [data-item-tabs]", steps: [{ click: "[data-items-list] [data-item-row]" }, { click: "[data-item-full], [data-shell='phone'] [data-item-page] [data-item-tabs] [aria-selected='true']" }], needsStack: true, as: "alex" },
	// Wave 21 (step 78): the item's description, written in the Docs editor and saved, then shown folded at the top.
	{ id: "w-item-description", path: "/:org/:project/items", waitFor: "[data-item-description='read'] [data-item-description-more]", steps: [{ click: "[data-items-list] [data-item-row]" }, { click: "[data-item-full], [data-shell='phone'] [data-item-page] [data-item-tabs] [aria-selected='true']" }, { waitFor: "[data-item-description]" }, { unless: ["[data-item-description='read']", [{ click: "[data-item-description-add]" }, { fill:["[data-item-description-editor] [contenteditable='true']", "People pick many assets at once and act on them together. The bulk bar from the users table comes back here: select with a checkbox or shift-click a range, then delete the batch or move it to a folder. Every bulk action offers Undo for ten seconds, and a batch over 500 assets asks first. Selection survives paging and filtering, and the count in the bar says how many are picked across pages. Keyboard: Space toggles the row, Shift+Down extends, Escape clears. Out of scope: bulk tagging and bulk sharing, which come with the tags rework."] }, { click: "[data-item-description-save]" }]] }], needsStack: true, as: "alex" },
	// Wave 21 (G1): `#` references as chips, model files and a research example opened in the conversation; run and app embeds in a doc.
	{ id: "w21-conv-references", path: "/design-system?c=ItemConversation&view=references", waitFor: "[data-item-conversation] [data-example-embed]" },
	{ id: "w21-conv-example-open", path: "/design-system?c=ItemConversation&view=references&exampleOpen=true", waitFor: "[data-item-conversation] [data-example-state='ready']" },
	{ id: "w21-conv-model-open", path: "/design-system?c=ItemConversation&view=references", waitFor: "[data-item-conversation] [data-model-view]", steps: [{ click: "[data-item-conversation] [data-model-open-button]" }] },
	{ id: "w21-doc-embed-run", path: "/design-system?c=DocEmbed&embed=run", waitFor: "[data-doc-embed='run']" },
	{ id: "w21-doc-embed-states", path: "/design-system?c=DocEmbed&tab=states", waitFor: "[data-doc-embed='app']" },
	// A real doc of the seeded project: a run and an app pasted on lines of their own draw as their live cards.
	{
		id: "w21-doc-live-embeds",
		path: "/:org/:project/docs",
		waitFor: "[data-doc-page] [data-doc-embed='run'] >> text=Nightly tests",
		steps: [
			{ click: "[data-docs-app] .p-main button:has-text('New doc') >> nth=0" },
			// A phone opens a doc to read: Edit first.
			{ waitFor: "[data-doc-page] [contenteditable]" },
			{ clickIfPresent: "[data-doc-reading='true']" },
			// The templates show once the empty doc is in step and can be written in.
			{ waitFor: "[data-doc-page] [data-doc-templates]" },
			{ fill: ["[data-doc-page] input[aria-label='Title']", "Release check"] },
			{ paste: ["[data-doc-page] [contenteditable='true']", "Before we ship, the nightly run and the preview:\n\n[[run:run_w21demo]](Nightly tests)\n\n[[app:app_w21demo]](Shed site)\n"] },
			{ waitFor: "[data-doc-page] [data-doc-embed='app'] >> text=Shed site" },
		],
		mocks: W21_LIVE_MOCKS,
		needsStack: true,
		as: "alex",
		theme: "light",
	},
	// The seeded channel: a message naming a run, an app and a doc draws them as chips, as an item's conversation does.
	{
		id: "w21-chat-chips",
		path: "/:org/chat/:conversation",
		waitFor: "[data-message] [href*='/runs/run_w21demo']",
		steps: [{ unless: ["[data-message] [href*='/runs/run_w21demo']", [{ fill: ["[data-composer-field]:visible", "Nightly is green: [[run:run_w21demo]](Nightly tests). Preview on [[app:app_w21demo]](Shed site), notes in [[doc:doc_k2m9xq]](Release check)."] }, { press: "Enter" }]] }],
		mocks: W21_LIVE_MOCKS,
		needsStack: true,
		as: "alex",
		theme: "light",
	},
	{ id: "w-run-page", path: "/:org/all/runs", waitFor: ".y-run[data-run], section[aria-label='Recent runs']", steps: [{ clickIfPresent: "section[aria-label='Recent runs'] [data-run] a" }], needsStack: true, as: "alex" },
	{ id: "a-doc-page", path: "/:org/:project/docs", waitFor: "[data-doc-page]", steps: [{ click: "[data-docs-list] a" }], needsStack: true, as: "alex" },
	// ── Wave 10: the phone (O54, O55), at 390 × 844 on a touch screen; the tap-target check runs on each ──
	{ id: "phone-shell", path: "/:org/inbox", waitFor: "[data-shell='phone'] .p-tabbar", needsStack: true, as: "alex", only: "mobile", touch: true },
	{ id: "phone-more", path: "/:org/inbox", waitFor: "[data-phone-more] nav a", steps: [{ click: "[data-shell='phone'] .p-tabbar button[aria-haspopup='dialog']" }], needsStack: true, as: "alex", only: "mobile", touch: true },
	{ id: "phone-inbox", path: "/:org/inbox", waitFor: "[data-shell='phone'] [data-inbox-list], [data-shell='phone'] .p-empty", needsStack: true, as: "alex", only: "mobile", touch: true },
	// A project's items: All items (/all/items) is its own cross-project table, drawn without the items list.
	{ id: "phone-items", path: "/:org/:project/items", waitFor: "[data-shell='phone'] [data-items-list], [data-shell='phone'] .p-empty", needsStack: true, as: "alex", only: "mobile", touch: true },
	{
		id: "phone-start-work",
		path: "/:org/:project/items",
		waitFor: "[data-start-work-sheet] [data-start-work-go]",
		steps: [{ click: "[data-items-list] [data-item-row]" }, { click: "[data-item-start]" }],
		needsStack: true,
		as: "alex",
		only: "mobile",
		touch: true,
	},
	{ id: "phone-doc", path: "/:org/all/docs", waitFor: "[data-shell='phone'] [data-doc-page]", steps: [{ click: "[data-docs-list] a" }], needsStack: true, as: "alex", only: "mobile", touch: true },
	{ id: "phone-automations", path: "/:org/all/automations", waitFor: "[data-shell='phone'] [data-automations-page]", needsStack: true, as: "alex", only: "mobile", touch: true },

	// ── Round 3: the states the design's screens draw, reached by their steps ──
	// The project's home with Ask open beside it; a phone has no Ask in its bar, so it shows the home.
	{ id: "w-project-home", path: "/:org/:project", waitFor: "[data-panel='ask'], [data-shell='phone'] [data-page='project-home']", steps: [{ waitFor: "[data-page='project-home']" }, { clickIfVisible: "[data-shell='ask']" }], needsStack: true, as: "alex" },
	// A channel with a thread open beside it (the seed has no chat: `capture.ts` makes #design-review).
	{ id: "chat-thread", path: "/:org/chat/:conversation?thread=:thread", waitFor: "[data-thread-panel] [data-message], [data-thread-panel] li", needsStack: true, as: "alex" },
	// The same on a tablet (768 wide): the shell folds the sidebar into the rail and the thread takes the list's place.
	{ id: "tablet-chat", path: "/:org/chat/:conversation?thread=:thread", waitFor: "[data-thread-panel] [data-message], [data-thread-panel] li", needsStack: true, as: "alex", only: "desktop", narrow: 768 },
	// Items with one open in the split detail, in both themes.
	// Opened by a click, as `?item=` in the address keeps the network busy (the detail follows the item) past `goto`'s idle.
	{ id: "items-split", path: "/:org/:project/items", waitFor: "[data-items-detail] [data-item-full]", steps: [{ click: "[data-items-list] [data-item-row]" }], needsStack: true, as: "alex", only: "desktop" },
	// The same on a tablet and a small laptop: the row's title still shows, its Start folds to an icon, the toolbar fits.
	{ id: "items-split-768", path: "/:org/:project/items", waitFor: "[data-items-detail] [data-item-full]", steps: [{ click: "[data-items-list] [data-item-row]" }], needsStack: true, as: "alex", only: "desktop", narrow: 768 },
	{ id: "items-split-1024", path: "/:org/:project/items", waitFor: "[data-items-detail] [data-item-full]", steps: [{ click: "[data-items-list] [data-item-row]" }], needsStack: true, as: "alex", only: "desktop", narrow: 1024 },
	// The built-in Items › Conflicts view.
	{ id: "w-items-conflicts", path: "/:org/:project/items?view=conflicts", waitFor: "[data-items-conflicts]", needsStack: true, as: "alex" },
	// The project switcher (the scope picker), open.
	{ id: "project-switcher", path: "/:org/:project/items", waitFor: ".p-scope-menu", steps: [{ waitFor: "[data-items-list]" }, { click: ".p-scope" }], needsStack: true, as: "alex", only: "desktop" },
	// Files: a row renamed in place (F2), in the dark.
	{ id: "files-dark-rename", path: "/:org/:project/files", waitFor: "[data-files-rename]", steps: [{ click: "[data-files-table] tbody tr >> nth=0 >> td >> nth=-1" }, { press: "F2" }], needsStack: true, as: "alex", only: "desktop", theme: "dark" },
	// Files as a grid, a folder held over another mid-drag (the seeded project's top level is folders only).
	{
		id: "files-grid-drag",
		path: "/:org/:project/files",
		waitFor: "[data-files-grid] [data-files-tile].is-hover",
		steps: [{ click: "button[data-files-view='grid']" }, { waitFor: "[data-files-grid] [data-files-tile]" }, { dragHold: ["[data-files-grid] [data-files-tile='uploads']", "[data-files-grid] [data-files-tile='prototypes']"] }],
		needsStack: true,
		as: "alex",
		only: "desktop",
	},
	// Files with hidden files shown (⇧⌘.; the toggle when the chord is read as ">").
	{
		id: "files-hidden",
		path: "/:org/:project/files",
		waitFor: "[data-files-hidden][aria-pressed='true']",
		steps: [{ waitFor: "[data-files-table], [data-files-empty]" }, { press: "ControlOrMeta+Shift+Period" }, { unless: ["[data-files-hidden][aria-pressed='true']", [{ click: "[data-files-hidden]" }]] }],
		needsStack: true,
		as: "alex",
		only: "desktop",
	},
	// A doc bundle in Raw: its files and the Markdown open.
	{ id: "files-raw", path: "/:org/:project/docs/release-notes", waitFor: "[data-object-page='raw'] [data-raw-view] >> text=Asset library 1.4", steps: [{ click: "[role='group'][aria-label='View or raw'] button:text-is('Raw')" }, { click: "[data-raw-view] :text-is('index.md') >> nth=0" }], mocks: DOC_BUNDLE_MOCKS, needsStack: true, as: "alex", only: "desktop" },
	// A prototype opened from Files, its first screen live.
	{ id: "files-open", path: "/:org/:project/prototypes/bulk-bar", waitFor: "[data-proto-player] [data-proto-frame]", steps: [{ waitFor: "[data-proto-player]" }, { clickIfVisible: "[data-proto-live]" }], mocks: PROTO_MOCKS, needsStack: true, as: "alex" },
	// Photos: a range picked with Shift (the bulk bar), and one open in the lightbox.
	{ id: "photos-bulk", path: "/:org/:project/photos", waitFor: "[data-photos-bulk]", steps: [{ shiftClick: "[data-photo='ph_dock']" }, { shiftClick: "[data-photo='ph_stack']" }, { shiftClick: "[data-photo='ph_dusk']" }], mocks: PHOTO_MOCKS, needsStack: true, as: "alex" },
	{ id: "photos-lightbox", path: "/:org/:project/photos", waitFor: "[data-lightbox='ph_crane'] [data-lightbox-image]", steps: [{ click: "[data-photo='ph_crane']" }], mocks: PHOTO_MOCKS, needsStack: true, as: "alex" },
	// Settings: a project's repos, and the org's machines.
	{ id: "settings-repos", path: "/:org/:project/settings/repos", waitFor: "[data-project-section='repositories'] :is([data-repositories], [data-repositories-empty])", needsStack: true, as: "alex" },
	{ id: "settings-machines", path: "/:org/settings/machines", waitFor: "[data-machines-table] [data-machine], [data-add-machine]", needsStack: true, as: "alex" },
	{ id: "settings-machines-remote-prompt", path: "/:org/settings/machines", waitFor: "[data-remote-prompt='rrn_capture01']", mocks: REMOTE_PROMPT_MOCKS, needsStack: true, as: "alex" },
	// Settings › Features (D5): calendar, insights, feedback and preview, for the org and for a project.
	{ id: "settings-features", path: "/:org/settings/features", waitFor: "[data-features-section='org'] [data-feature='calendar']", needsStack: true, as: "alex" },
	{ id: "project-settings-features", path: "/:org/:project/settings/features", waitFor: "[data-features-section='project'] [data-feature='calendar']", needsStack: true, as: "alex" },
	// Automations: the flow editor, the org's integrations, and a failed run on a phone.
	{ id: "automation-editor", path: "/:org/:project/automations/auto_nightly/edit", waitFor: "[data-flow-editor] [data-flow-steps]", mocks: AUTOMATION_MOCKS, needsStack: true, as: "alex", only: "desktop" },
	{ id: "automation-integrations", path: "/:org/automations/integrations", waitFor: ".p-empty-title, [data-mount='main'] table", needsStack: true, as: "alex" },
	{ id: "automations-phone-run", path: "/:org/:project/automations/auto_nightly/runs/run_nightly_30", waitFor: "[data-run-detail] [data-run-steps] [data-run-step]", mocks: AUTOMATION_MOCKS, needsStack: true, as: "alex", only: "mobile", touch: true },
	// The site: the Northport story in the dark, the phone's menu sheet, and the docs' search.
	{ id: "site-home-alt", path: "/stories/northport", waitFor: "[data-page='stories-northport']", theme: "dark" },
	{ id: "site-home-phone", path: "/", waitFor: "[data-phone-menu].is-open", steps: [{ click: "[data-phone-menu-button]" }], only: "mobile", touch: true },
	{ id: "site-docs", path: "/docs/computers/remote-box", waitFor: "article h1" },
	{
		id: "site-docs-search",
		path: "/docs/computers/remote-box",
		waitFor: "[role='dialog'][aria-label='Search the docs'] [role='option']",
		steps: [{ waitFor: "article h1" }, { clickIfVisible: "[data-docs-search]" }, { unless: ["[role='dialog'][aria-label='Search the docs']", [{ press: "/" }]] }, { fill: ["[role='dialog'][aria-label='Search the docs'] [role='combobox']", "remote"] }],
	},
];
