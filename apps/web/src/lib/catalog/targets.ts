/**
 * Pages the screenshot capture knows about. In `path`, `:org` becomes the
 * seeded org slug, `:workspace` the seeded workspace slug and `:inviteToken`
 * a valid invite token.
 * Plain data so bun scripts can import it.
 */
import { DEMO_ADMIN_RUNNERS, DEMO_BEHIND_HOSTING, DEMO_COOLIFY_HOSTING, DEMO_EDGE_HOSTING, DEMO_PROMOTIONS, DEMO_PROXY_CONFIG, DEMO_PUBLIC_HOSTING, DEMO_RUNNER_HOSTING } from "./hosting-demo.ts";
import { DEMO_QUEUE_CONTAINERS, DEMO_QUEUE_PAUSED } from "./merge-queue-demo.ts";
import { DEMO_HOME_MOCKS } from "./home-demo.ts";
import { DEMO_FAILING_FLOW, DEMO_MONITORS_MOCKS } from "./monitors-demo.ts";
import { DEMO_VAULT, DEMO_VAULT_STUCK } from "./vault-demo.ts";
import { DEMO_INSIGHTS_MOCKS, DEMO_INSIGHTS_NO_STAT_MOCKS } from "./insights-demo.ts";
import { DEMO_ACTIONS_MOCKS } from "./actions-demo.ts";
import { DEMO_FEEDBACK_MOCKS, demoAdminFeedbackMocks } from "./feedback-demo.ts";
import { PANE_TARGETS } from "./pane-targets.ts";
import { DEMO_APP_ENV, DEMO_ENV, DEMO_LOGS, DEMO_ORG_CONFIGS, DEMO_PROJECT_APPS, DEMO_PROJECT_APPS_EMPTY, DEMO_ROWS, DEMO_TABLES, DEMO_WORKSPACE_APPS, DEMO_WORKSPACE_APPS_EMPTY, DEMO_WORKSPACE_APPS_EMPTY_SETTINGS, DEMO_WORKSPACE_APPS_SETTINGS, DEMO_WORKSPACE_CONFIGS, DEMO_WORKSPACE_ENV } from "./apps-demo.ts";

/** One step of a shot. `unless`: these steps, only when nothing matches the selector (made by an earlier shot already). `long`: a `waitFor` for the scripted agent, which takes a while. */
export type Step = { store?: [key: string, value: string]; click?: string; clickIfPresent?: string; clickIfVisible?: string; clickThrough?: string; shiftClick?: string; ctrlClick?: string; rightClick?: string; rightClickAt?: [selector: string, x: number, y: number]; clickOr?: [selector: string, opener: string, item: string]; press?: string; hover?: string; dragOver?: [selector: string, items: unknown[]]; dragHold?: [from: string, to: string, at?: [x: number, y: number]]; drop?: [selector: string, items: unknown[]]; fill?: [selector: string, value: string]; waitFor?: string; gone?: string ; unless?: [selector: string, steps: Step[]]; long?: boolean };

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
	 * API answers the capture stands in for, for what the stack cannot produce (apps need a runner with hosting). `path` is a
	 * regular expression tested against the request's path; the first mock that matches path and method answers.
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

type Steps = NonNullable<CaptureTarget["steps"]>;
type Mocks = NonNullable<CaptureTarget["mocks"]>;

/** The admin pages without claiming the instance first: the signed-in person is its admin. */
const ADMIN_CLAIMED = { path: "^/v1/admin/claim$", method: "GET" as const, body: { open: false, method: "code", isAdmin: true, isOwner: true } };
/** The stack's person is not really the instance admin, so the admin API answers "forbidden": its numbers are demo ones. */
const ADMIN_DAYS = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 10, 7 + i)).toISOString());
const ADMIN_RANGE = { from: ADMIN_DAYS[0]!, to: "2026-12-06T23:59:59.000Z", previousFrom: "2026-10-08T00:00:00.000Z", previousTo: "2026-11-06T23:59:59.000Z", bucket: "day" as const, buckets: ADMIN_DAYS };
const adminSeries = (base: number, step: number) => ({ current: ADMIN_DAYS.map((_, i) => Math.round(base + step * i + ((i * 7) % 5))), previous: ADMIN_DAYS.map((_, i) => Math.round(base * 0.8 + step * 0.7 * i + ((i * 3) % 4))) });
const ADMIN_INSIGHT_MOCKS: Mocks = [
	ADMIN_CLAIMED,
	{
		path: "^/v1/admin/insights/overview$",
		method: "GET",
		body: {
			range: ADMIN_RANGE,
			activePeople: { current: 38, previous: 31 },
			people: 112,
			turns: { current: 4210, previous: 3380 },
			costUsd: { current: 612.4, previous: 540.1 },
			failedTurns: { current: 63, previous: 71 },
			newOrgs: { current: 4, previous: 2 },
			orgs: 19,
			series: { turns: adminSeries(110, 2), people: adminSeries(14, 0.3), costUsd: adminSeries(16, 0.4), failedTurns: adminSeries(2, 0) },
			changes: [
				{ id: "org_northport", name: "Northport", turns: 1320, previousTurns: 860 },
				{ id: "org_lumen", name: "Lumen Labs", turns: 410, previousTurns: 690 },
				{ id: "org_harbor", name: "Harbor & Co", turns: 380, previousTurns: 120 },
			],
			needs: {
				runners: { offline: [{ id: "run_demo1", name: "build-box", lastSeenAt: "2026-12-05T18:00:00.000Z" }], total: 7, pendingDevices: 1, pendingPromotions: 0 },
				waiting: { count: 3, oldestAt: "2026-12-03T09:00:00.000Z" },
				feedback: { open: 5, lastDay: 2 },
				failedEmails: { lastDay: 0, error: null },
			},
		},
	},
	{
		path: "^/v1/admin/insights/people$",
		method: "GET",
		body: {
			range: ADMIN_RANGE,
			people: 112,
			newAccounts: { current: 14, previous: 9 },
			weeklyActive: { current: 29, previous: 24 },
			ranAgentWeek1: { current: 0.64, previous: 0.56 },
			waiting: 3,
			signupsPerWeek: { weeks: Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, 8, 14 + i * 7)).toISOString()), current: [2, 3, 1, 4, 3, 5, 2, 4, 3, 6, 4, 5], previous: [1, 2, 2, 1, 3, 2, 2, 3, 1, 2, 3, 2] },
			funnel: { current: { signedUp: 14, inWorkspace: 12, ranAgent: 9, cameBack: 6 }, previous: { signedUp: 9, inWorkspace: 7, ranAgent: 5, cameBack: 3 } },
			cohorts: Array.from({ length: 7 }, (_, i) => ({ week: new Date(Date.UTC(2026, 9, 19 + i * 7)).toISOString(), people: 3 + (i % 3), active: Array.from({ length: 7 - i }, (_, w) => Math.max(1, 3 + (i % 3) - w)) })),
		},
	},
	{
		path: "^/v1/admin/users$",
		method: "GET",
		body: {
			users: [
				{ id: "usr_alex", name: "Alex Rivera", email: "alex@northport.dev", isAdmin: true, isOwner: true, disabled: false, approved: true, sessions: 2, orgs: 1, createdAt: "2026-09-02T10:00:00.000Z" },
				{ id: "usr_hannah", name: "Hannah Park", email: "hannah@northport.dev", isAdmin: false, isOwner: false, disabled: false, approved: true, sessions: 1, orgs: 1, createdAt: "2026-09-12T10:00:00.000Z" },
				{ id: "usr_sam", name: "Sam Okafor", email: "sam@northport.dev", isAdmin: false, isOwner: false, disabled: false, approved: true, sessions: 1, orgs: 1, createdAt: "2026-10-01T10:00:00.000Z" },
				{ id: "usr_wait", name: "Jordan Lee", email: "jordan@example.com", isAdmin: false, isOwner: false, disabled: false, approved: false, sessions: 0, orgs: 0, createdAt: "2026-12-03T09:00:00.000Z" },
			],
		},
	},
];

/** `/admin/usage` reads its own insights; without them an admin page that only claims answers 403. */
const usageTotals = (turns: number, cost: number) => ({ turns, inputTokens: turns * 5200, outputTokens: turns * 900, cacheReadTokens: turns * 31000, cacheWriteTokens: turns * 2100, costUsd: cost, errors: Math.round(turns / 70) });
const ADMIN_USAGE_MOCK = {
	path: "^/v1/admin/insights/usage$",
	method: "GET" as const,
	body: {
		range: ADMIN_RANGE,
		total: { current: usageTotals(4210, 612.4), previous: usageTotals(3380, 540.1) },
		rows: [
			{ key: "org_northport", label: "Northport", detail: null, current: usageTotals(1320, 241.2), previous: usageTotals(860, 170.3), uncostedTurns: 0 },
			{ key: "org_lumen", label: "Lumen Labs", detail: null, current: usageTotals(410, 66.8), previous: usageTotals(690, 101.5), uncostedTurns: 12 },
			{ key: "org_harbor", label: "Harbor & Co", detail: null, current: usageTotals(380, 52.1), previous: usageTotals(120, 18.4), uncostedTurns: 0 },
		],
		series: {
			keys: [{ key: "org_northport", label: "Northport" }, { key: "org_lumen", label: "Lumen Labs" }, { key: "org_harbor", label: "Harbor & Co" }, { key: "other", label: "Other" }],
			costUsd: ADMIN_DAYS.map((_, i) => [7 + (i % 4), 2 + (i % 3), 1.5 + (i % 2), 9 + (i % 5)]),
			turns: ADMIN_DAYS.map((_, i) => [40 + (i % 9), 14 + (i % 5), 12 + (i % 4), 70 + (i % 11)]),
			tokens: ADMIN_DAYS.map((_, i) => [1.6e6 + i * 2e4, 5e5 + i * 1e4, 4e5 + i * 8e3, 2.6e6 + i * 3e4]),
			all: { costUsd: adminSeries(16, 0.4), turns: adminSeries(110, 2), tokens: adminSeries(5_000_000, 40_000), cacheHitRate: { current: ADMIN_DAYS.map((_, i) => 0.78 + (i % 5) / 100), previous: ADMIN_DAYS.map((_, i) => 0.72 + (i % 4) / 100) } },
		},
		uncosted: [{ provider: "local", label: "Local model", turns: 12 }],
	},
};

/** The workspace's container list for the merge-queue shots: open projects, none closed. */
const QUEUE_MOCKS: Mocks = [
	{ path: "^/v1/workspaces/[^/]+/containers$", query: "closed=true", body: { containers: [] } },
	{ path: "^/v1/workspaces/[^/]+/containers$", query: "", body: { containers: DEMO_QUEUE_CONTAINERS } },
];
const QUEUE_PAUSED_MOCKS: Mocks = [QUEUE_MOCKS[0]!, { ...QUEUE_MOCKS[1]!, body: { containers: DEMO_QUEUE_PAUSED } }];
/** The workspace's databases, for the stat form: one connected, read-only. */
const STAT_MOCKS: Mocks = [{ path: "^/v1/workspaces/[^/]+/insights/sources$", method: "GET", body: { sources: [{ id: "isrc_atlasproduction0000000000", workspaceId: "ws", name: "atlas-production", display: "db.northport.dev:5432/atlas", sslMode: "require", allowSelfSigned: false, tables: [], introspectedAt: null, stats: 2, createdAt: "2026-10-01T09:00:00.000Z" }] } }];
/** The sidebar open: the shots of its rows on a desktop set it first (kept by the browser, so the page loads again). */
const SIDEBAR_OPEN: Steps[number] = { store: ["yard:frame", JSON.stringify({ sidebarOpen: true })] };
/** What a message's `@` list reads that the demo stack does not have: open tasks, a pull request, a file, a doc's text. */
const MESSAGE_AT_MOCKS: Mocks = [
	{ path: "^/v1/workspaces/[^/]+/tasks$", method: "GET", body: { tasks: [{ id: "tsk_demo42", ref: "T-42", number: 42, title: "Export queue stalls when a file is over 2 GB", status: "doing" }, { id: "tsk_demo43", ref: "T-43", number: 43, title: "Retry failed uploads", status: "todo" }] } },
	{ path: "^/v1/tasks/tsk_demo42$", method: "GET", body: { id: "tsk_demo42", ref: "T-42", number: 42, title: "Export queue stalls when a file is over 2 GB", status: "doing", assignee: { id: "usr_mia", name: "Mia Chen" }, dueOn: "2026-12-16" } },
	{ path: "^/v1/workspaces/[^/]+/repos$", method: "GET", body: { repos: [{ repo: { id: "repo_atlas", slug: "atlas", fullName: "northport/atlas" }, branch: "main", readOnly: false }] } },
	{ path: "^/v1/workspaces/[^/]+/repos/repo_atlas/pulls$", method: "GET", body: { pulls: [{ number: 445, title: "Stream exports in chunks", url: "https://github.com/northport/atlas/pull/445", branch: "export-chunks", base: "main", author: "alex", draft: false }] } },
	{ path: "^/v1/workspaces/[^/]+/fs/files$", query: "scope=workspace", method: "GET", body: { files: ["uploads/export-report.csv", "uploads/q4-budget.xlsx", "notes/launch.md"], truncated: false } },
	{ path: "^/v1/workspaces/[^/]+/fs/file$", query: "path=docs", method: "GET", body: { path: "docs/x.md", content: "# Guide\n\n## Exports\n\nThe export runs every night and mails the report.\n\n## Imports\n\nCSV only.", binary: false, size: 90, truncated: false } },
	{ path: "^/v1/workspaces/[^/]+/file$", query: "export-report", method: "GET", body: "date,rows\n2026-12-03,1200\n" },
];
/** Two Done projects and one still being worked on, picked with Ctrl-click. */
const QUEUE_PICK: Steps = [
	{ waitFor: "[data-view='projects'] [data-container-row='export-to-csv']" },
	// The projects are a list table now: each row is picked by its check box, as on a phone (no ⌘/Ctrl-click there).
	{ click: "[data-container-row='export-to-csv'] [data-list-check]" },
	{ click: "[data-container-row='bulk-select'] [data-list-check]" },
	{ click: "[data-container-row='keyboard-shortcuts'] [data-list-check]" },
];

/** What the scripted agent is told to do while drafting: write the spec itself, and leave a file and a folder beside it. */
const NO_REPO_SCRIPT = (title: string) =>
	["@@write spec.md", `# ${title}`, "", "## Goal", "", "Write down what was found, with the numbers behind it.", "", "## Acceptance criteria", "", "- [x] The findings are written down", "- [x] The numbers are in a table", "@@end", "@@write findings.md", "# Findings", "", "The grid is fine.", "@@end", "@@write data/rows.csv", "a,b", "1,2", "@@end"].join("\n");

/**
 * The board's request field with nothing selected ("R"; the request alone is its context): the kind is chosen, the
 * request written and sent. No dialog follows: work and a spec open the new project's page.
 */
const ASK_ON_BOARD = (kind: "work" | "spec" | "prototype" | "investigate", text: string): Steps => [
	{ press: "r" },
	{ waitFor: "[data-board-request] [data-composer]" },
	...(kind === "investigate"
		? [{ fill: ["[data-board-request] [data-composer-text]", "/investigate"] }, { press: "Enter" }]
		: [{ unless: [`[data-board-request] [data-composer-mode-now='${kind === "spec" ? "work" : kind}']`, [{ click: "[data-board-request] [data-composer-modes]" }, { click: `[role='menu'] [data-composer-mode='${kind === "spec" ? "work" : kind}']` }]] }]) as Steps,
	...(kind === "spec" ? [{ unless: ["[data-board-request] [data-composer-spec-first='on']", [{ click: "[data-board-request] [data-composer-modes]" }, { click: "[role='menu'] [data-composer-spec-first-item]" }, { press: "Escape" }]] } as Steps[number]] : []),
	{ fill: ["[data-board-request] [data-composer-text]", text] },
	{ click: "[data-board-request] [data-composer-submit]" },
];
/** The Projects page, from anywhere in the workspace: its row in the sidebar; a narrow window and a phone open the sidebar from ☰ first. */
const TO_PROJECTS: Steps = [{ clickIfVisible: "[data-sidebar-open]" }, { click: "[data-nav-section-link='active']:visible" }, { waitFor: "[data-view='projects'] [data-projects-list]" }];

/**
 * From a board: "Work now" in the request field with nothing selected (so no repository is in its context), the scripted
 * agent writes the spec (leaving a file and a folder beside it) and finishes, and the project is done with nothing to push.
 */
function finishedWithoutRepo(title: string): Steps {
	return [
		{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
		...ASK_ON_BOARD("work", `${title} {viewport}. Write down what was found.\n${NO_REPO_SCRIPT(title)}`),
		{ waitFor: "[data-view='container']" },
		{ waitFor: "[data-done-bar='no-repo']" },
		// "Project created" and "… is done" lie over the bar for a moment.
		{ gone: "[aria-live='polite'] > [role='status']" },
	];
}

/** The same project, closed from its done bar: the page it goes back to is there (another open project's tab, as likely as not). */
function closedWithoutRepo(title: string): Steps {
	return [...finishedWithoutRepo(title), { click: "[data-done-bar] [data-next-action='close'] button" }, { click: "[role='dialog'] button:has-text('Close project')" }, { gone: "[role='dialog']" }, { gone: "[data-done-bar='no-repo']" }, { waitFor: "[data-view]" }, { gone: "[aria-live='polite'] > [role='status']" }];
}

/** Home's one composer (⌘J opens it from any page). */
const HOME_COMPOSER = "[data-view='home'] [data-composer='start']";
/** A prototype's row in Home's Recent files: its page. */
const RECENT_PROTOTYPE = "[data-view='home'] [data-home-section='recent'] a[href*='/prototypes/']";
/** The questions the prototype's agent asks before its first round, in its chat. */
const PROTO_QUESTIONS = "[data-chat-questions='open']";

/**
 * A prototype of the workspace, made by the scripted agent from Home's composer in its Prototype mode, unless Home's
 * Recent files list one already (made by an earlier shot). The workspace opens on Home; ⌘J goes there from any page.
 */
const MAKE_PROTOTYPE: Step[] = [
	{ press: "Control+j" },
	{ waitFor: `${HOME_COMPOSER} [data-composer-text]` },
	{ waitFor: "[data-view='home'] [data-home-section='recent'] [data-home-row]" },
	{
		unless: [
			RECENT_PROTOTYPE,
			[
				{ fill: [`${HOME_COMPOSER} [data-composer-text]`, "Board rethink: a doc with its files in a side nav"] },
				{ click: `${HOME_COMPOSER} [data-composer-modes]` },
				{ click: "[role='menu'] [data-composer-mode='prototype']" },
				{ click: `${HOME_COMPOSER} [data-composer-submit]` },
				// Sending goes to the new prototype's page.
				{ waitFor: `[data-prototype-page], ${RECENT_PROTOTYPE}`, long: true },
			],
		],
	},
];
/**
 * Its page, from Home's Recent files. Before its first round the agent asks: the answers go in its chat (beside the
 * page; a phone's full-screen chats, closed again after), and the round is waited for.
 */
const OPEN_PROTOTYPE: Step[] = [
	{ clickIfPresent: `${RECENT_PROTOTYPE} >> nth=0` },
	{ waitFor: "[data-prototype-page] [data-prototype-header]" },
	{
		unless: [
			"[data-prototype-page] [data-screen-card]",
			[
				{ clickIfVisible: "[data-library-phone-head] [data-phone-chats]" },
				// The card's first questions can be scrolled out of the chat column (drawn lazily there): its choices are pressed without scrolling to them.
				{ waitFor: `${PROTO_QUESTIONS} textarea:visible`, long: true },
				{ fill: [`${PROTO_QUESTIONS} textarea:visible >> nth=0`, "The asset library, for the people who keep it tidy."] },
				{ clickThrough: `${PROTO_QUESTIONS} [role='radio']:has-text('Web')` },
				{ clickThrough: `${PROTO_QUESTIONS} [role='radio']:has-text('No references, just start')` },
				{ click: `${PROTO_QUESTIONS} button:text-is('Submit')` },
				{ gone: PROTO_QUESTIONS },
				// A phone's chats cover the page: Escape closes the sheet.
				{ press: "Escape" },
			],
		],
	},
	{ waitFor: "[data-prototype-page] [data-screen-card]", long: true },
];

/** A doc once its document is in and its page is drawn. */
const DOC_READY = "[data-doc-page] [data-doc-body] .paper-doc";
/** The sidebar open, then the stack's doc "Main" from Home's Recent files. */
/** The org's runner as an installed build (it updates itself), online, with hosting off. */
const INSTALLED_RUNNER = {
	id: "rnr_installed",
	name: "northport-gpu-01",
	kind: "org",
	online: true,
	capabilities: { os: "linux", arch: "x64", hostname: "northport-gpu-01", cpus: 36, memBytes: 269939339264, docker: null, gpu: [], display: false, driver: "process", posixMode: "off", sandboxedDocker: false, kvm: null, dataDirProblem: null, hosting: { docker: false, maxApps: 0, release: true }, vault: true, loginTerminal: true, composeFile: null, install: "build", checkoutRoot: null, remoteRuns: true },
	version: "0.59.0",
	lastSeenAt: "2026-11-30T09:00:00.000Z",
	workspaceCount: 1,
	createdAt: "2026-10-01T09:00:00.000Z",
	setupPending: false,
	device: { state: "pinned", hostname: "northport-gpu-01", os: "linux", pinnedAt: "2026-10-01T09:00:00.000Z", change: null },
	direct: null,
	owner: null,
	mine: false,
	othersCanEdit: false,
	agentConcurrency: null,
	load: { cpuThreshold: 90, memoryThreshold: 90, hysteresis: 10, maxQueueWaitMinutes: null, autoPauseIdleBoxes: true, busyIdleMinutes: 5 },
	updatePending: false,
	hosting: { enabled: false, domain: null, domainStatus: null, publicSubdomains: false, edge: false, acceptsWorkspaces: true },
	promotion: null,
	token: { rotatedAt: "2026-10-01T09:00:00.000Z", rotatedBy: null },
};
const OFF_HOSTING = {
	enabled: false, supported: true, domain: null, domains: [], tls: "off", maxApps: null, maxAppsPerOrg: null, listen: null, publicSubdomains: false, publicMode: "tunnel", publicOrigin: null, publicOriginStatus: null, publicOriginError: null, acceptsWorkspaces: true, edge: false, edgeDomain: null,
	state: { enabled: false, docker: false, dockerReason: null, proxy: "off", ports: [], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 0, lastError: null, listen: "0.0.0.0:443", listenFrom: "default", listenSuggestion: null, behindProxy: null },
};

const BOARD_OPEN: Step[] = [
	{ store: ["yard:frame", JSON.stringify({ sidebarOpen: true })] },
	// Home first: the sidebar no longer lists docs, so the doc opens from Home's Recent files (on a phone too).
	{ waitFor: "[data-view='home']" },
	{ click: "[data-view='home'] [data-home-section='recent'] a[href*='/docs/']:has-text('Main') >> nth=0" },
	{ waitFor: DOC_READY },
];
/** A doc's chat composer: a phone shows it under the doc's "Chat" tab. */
const DOC_CHAT: Step[] = [{ clickIfVisible: "[data-phone-chats]" }, { waitFor: "[data-doc-chats] [data-composer-text]" }];
/**
 * The workspace has no chat of its own any more: a sheet has, its "Sheet agent". From Everything, a new sheet (each shot its
 * own, so no shot finds another's turn); its chat is a box at the bottom right, a bar along the bottom on a phone.
 */
const NEW_SHEET: Step[] = [{ click: "[data-files-new]" }, { click: "[data-new-resource='canvas']" }, { waitFor: "[data-canvas][data-sync='synced']" }];
/** A project's chat is open beside it on a desktop; on a phone it waits behind a toggle and opens from the left. */
const PROJECT_CHAT: Step[] = [{ clickIfVisible: "[data-project-chat-toggle='closed'] button" }, { waitFor: "[data-sidebar='right'] [data-chat-tabs]" }];
const SHEET_CHAT: Step[] =[...NEW_SHEET, { clickIfVisible: "[data-chat-window='minimised'] [data-chat-bar] button" }, { waitFor: "[data-sidebar='right'] textarea:not([disabled])" }];

/** Start work and wait for the scripted agent to finish: the project is then in review. */
// The review digest is off until the person turns it on (kept in the browser): turned on first. The report card is on
// Overview, not on the Changes tab these open: done is the review shown on a done project.
const REVIEW_DONE: Step[] = [{ store: ["yard:review-digest", "on"] }, { waitFor: "[data-spec-actions] button, [data-view='container'][data-container-status='done']" }, { clickIfPresent: "[data-spec-actions] button:text-is('Start work')" }, { waitFor: "[data-view='container'][data-container-status='done'] [data-review-section]", long: true }];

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
		steps: [{ waitFor: "[data-spec-actions] button, [data-view='container'][data-container-status='done']" }, { clickIfPresent: "[data-spec-actions] button:text-is('Start work')" }, { waitFor: "[data-view='container'][data-container-status='done'] [data-project-card='report'][data-report-state='read']", long: true }, { hover: "[data-project-card='report'] [data-report-title]" }, { gone: "[aria-live='polite'] > [role='status']" }],
	},
	// A project in review: the digest the runner computed of the scripted agent's commits, in each of the three tabs.
	{ id: "project-review-brief", path: "/:org/w/:workspace/c/:container?tab=changes&review=brief", waitFor: "[data-review-section='brief']", needsStack: true, as: "alex", steps: [...REVIEW_DONE, { waitFor: "[data-review-headline]", long: true }, { hover: "[data-review-card='read-first']" }] },
	{ id: "project-review-structure", path: "/:org/w/:workspace/c/:container?tab=changes&review=structure", waitFor: "[data-review-section='structure']", needsStack: true, as: "alex", steps: [...REVIEW_DONE, { waitFor: "[data-review-ledger]", long: true }, { click: "[data-ledger-row] button[aria-pressed] >> nth=0" }, { waitFor: "[data-change-detail]" }, { hover: "[data-review-stats]" }] },
	{ id: "project-review-diff", path: "/:org/w/:workspace/c/:container?tab=changes&review=diff", waitFor: "[data-review-section='diff']", needsStack: true, as: "alex", steps: [...REVIEW_DONE, { waitFor: "[data-plain-diff]", long: true }, { hover: "[data-plain-range]" }] },
	{ id: "marketing-git", marketing: "git", path: "/:org/w/:workspace/c/:container?tab=changes", waitFor: "[data-worktree] [role='listbox'] [role='option'] >> nth=1", needsStack: true, as: "alex", only: "desktop" },
	// The workspace as it opens: Home with its one composer, what needs you and recent files, as the demo workspace has
	// them (the `home-r38` mocks: a real agent, five projects, five files), without the sidebar, as the hero draws it.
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
	{ id: "marketing-everything", marketing: "everything", path: "/:org/w/:workspace/everything", waitFor: "[data-view='everything']", needsStack: true, as: "alex", only: "desktop", steps: [{ gone: "[aria-live='polite'] > [role='status']" }] },
	{ id: "marketing-mods", marketing: "mods", path: "/:org/w/:workspace/mods", waitFor: "[data-view='mods']", needsStack: true, as: "alex", only: "desktop", steps: [{ gone: "[aria-live='polite'] > [role='status']" }] },
	{ id: "marketing-computers", marketing: "computers", path: "/:org/w/:workspace/computers", waitFor: "[data-view='computers']", needsStack: true, as: "alex", only: "desktop", steps: [{ gone: "[aria-live='polite'] > [role='status']" }] },
	// The places of the new sidebar, at both sizes (a phone gets them one at a time).
	{ id: "everything", path: "/:org/w/:workspace/everything", waitFor: "[data-view='everything']", needsStack: true, as: "alex" },
	{ id: "mods", path: "/:org/w/:workspace/mods", waitFor: "[data-view='mods']", needsStack: true, as: "alex" },
	{ id: "mod-page", path: "/:org/w/:workspace/mods/checklist", waitFor: "[data-view='mod'] h1", needsStack: true, as: "alex" },
	{ id: "computers", path: "/:org/w/:workspace/computers", waitFor: "[data-view='computers']", needsStack: true, as: "alex" },
	// The catalogue's front page is now a grid of section cards; components open one at a time under `?c=`.
	{ id: "design-system", path: "/design-system", waitFor: "[data-section='overview'] a" },
	{ id: "design-system-resources", path: "/design-system?section=resources", waitFor: "main" },
	{ id: "design-system-resource-row", path: "/design-system?c=ResourceRow&theme=both", waitFor: "main" },
	{ id: "design-system-primitives", path: "/design-system?section=primitives", waitFor: "[data-component='Button']" },
	// The composer's chips with their sizes and the budget bar under them, near the model's limit (amber).
	{ id: "design-system-context-budget", path: "/design-system?c=ContextBudgetBar&tab=states", waitFor: "[data-context-budget='near']" },
	{ id: "design-system-review", path: "/design-system?c=ReviewLedger", waitFor: "[data-component='ReviewLedger'] [data-review-ledger]" },
	// A view's table: rows as cards on a phone (`[data-view-cards]`), a table on a wide screen.
	// It waits for the frame's document too (`data-frame-ready`), so the custom element is drawn, not blank.
	{ id: "design-system-views", path: "/design-system?section=views", waitFor: "[data-view-frame][data-frame-ready]" },
	// The view components' states (loading, failed, empty, long words) on the All states tab.
	{ id: "design-system-view-states", path: "/design-system?c=ViewRenderer&tab=states", waitFor: "[data-views-story='ViewRenderer'][data-views-state='long text']" },
	{ id: "design-system-view-stat-states", path: "/design-system?c=ViewStat&tab=states", waitFor: "[data-views-story='ViewStat'][data-views-state='long text']" },
	{ id: "design-system-view-card-states", path: "/design-system?c=ViewCard&tab=states", waitFor: "[data-views-story='ViewCard'][data-views-state='long text']" },
	{ id: "design-system-tokens", path: "/design-system?section=tokens", waitFor: "[data-gray-scale]" },
	{ id: "design-system-controls", path: "/design-system?section=controls", waitFor: "main" },
	{ id: "design-system-app", path: "/design-system?section=app", waitFor: "main" },
	{ id: "design-system-chat-tabs", path: "/design-system?c=ChatForkConfirm", waitFor: "[data-component='ChatForkConfirm'] [data-chat-fork]" },
	// The connect card when "Send it now" was refused: it says why, rather than nothing happening.
	// Obsolete: the "app" section is empty now and no story renders ActionCard with an error (only the app does, ActionCard.svelte).
	{ id: "design-system-chat-action-error", path: "/design-system?section=app", waitFor: "[data-chat-action-error]", steps: [{ hover: "[data-chat-action-error]" }], only: "desktop" },
	{ id: "design-system-canvas", path: "/design-system?section=canvas", waitFor: "main" },
	{ id: "design-system-container", path: "/design-system?section=container", waitFor: "main" },
	{ id: "design-system-files", path: "/design-system?c=FileTree", waitFor: "[data-component='FileTree']" },
	{ id: "design-system-settings", path: "/design-system?c=StackedBar", waitFor: "[data-component='StackedBar']" },
	{ id: "design-system-conflicts", path: "/design-system?c=ConflictHunk", waitFor: "[data-component='ConflictHunk'] [data-conflict-hunk]" },

	// Marketing and auth: static pages that need no API.
	{ id: "home", path: "/", waitFor: "#hero" },
	{ id: "privacy", path: "/privacy", waitFor: "article h1" },
	{ id: "docs", path: "/docs", waitFor: "#docs-hub" },
	{ id: "docs-mods", path: "/docs/mods/mods", waitFor: "article h1" },
	{ id: "docs-page", path: "/docs/features/canvas", waitFor: "article h1" },
	{ id: "docs-tutorial", path: "/docs/tutorials/first-project", waitFor: "[data-demo]" },
	{ id: "docs-api", path: "/docs/api", waitFor: "#schemas" },
	{ id: "terms", path: "/terms", waitFor: "article h1" },
	{ id: "signin", path: "/signin", waitFor: "form[data-page='signin'] button[type='submit']" },
	{ id: "signup", path: "/signup", waitFor: "form[data-page='signup'] button[type='submit']" },

	// Accounts: need the API and the seeded Northport org.
	// The seeded people are all verified, and /verify sends a verified one on: the account is shown as not yet verified.
	{
		id: "verify",
		path: "/verify",
		waitFor: "form[data-page='verify'] [role='group'] input",
		needsStack: true,
		as: "alex",
		mocks: [
			{
				path: "^/v1/auth/me$",
				method: "GET",
				body: {
					user: { id: "usr_alex", email: "alex@northport.dev", name: "Alex Kim", emailVerified: false, isAdmin: false, pendingApproval: false, onboarded: true, twoFactor: { totp: false, email: true, passkeys: 0, recoveryCodesLeft: 0, preferred: null }, createdAt: "2026-11-01T09:00:00.000Z" },
					orgs: [],
				},
			},
		],
	},
	{ id: "setup", path: "/setup", waitFor: "form[data-setup-step='1'] input[name='slug']", needsStack: true, as: "alex" },
	{ id: "org-workspaces", path: "/:org", waitFor: "[data-page='workspaces'] h1", needsStack: true, as: "alex" },
	{ id: "org-runners", path: "/:org/runners", waitFor: "[data-runner-list]", needsStack: true, as: "alex" },
	{
		id: "org-runners-update-busy",
		path: "/:org/runners",
		waitFor: "[data-runner='northport-gpu-01'] button:has-text('Update')",
		needsStack: true,
		as: "alex",
		mocks: [
			{ path: "^/v1/runner/releases$", method: "GET", body: { latest: { version: "99.0.0", builtAt: "2026-10-12T00:00:00.000Z", files: [] }, installScript: { sh: "", ps1: "" }, composeFile: "", composeVersion: 2 } },
			{
				path: "^/v1/orgs/[^/]+/runners/[^/]+/busy$",
				method: "GET",
				body: {
					work: [
						{ kind: "turn", workspace: { id: "ws_demo", name: "Asset library", slug: "asset-library" }, project: { id: "ctr_demo", slug: "bulk-select", title: "Bulk select in the asset library" }, chatId: "cht_demo", since: "2026-10-12T00:00:00.000Z" },
						{ kind: "cli", workspace: { id: "ws_demo", name: "Asset library", slug: "asset-library" }, project: null, chatId: null, since: "2026-10-12T00:00:00.000Z" },
					],
					hidden: 1,
				},
			},
		],
		steps: [{ click: "[data-runner='northport-gpu-01'] button:has-text('Update')" }, { waitFor: "[data-runner-busy-list]" }],
	},
	{
		// Connect a machine, step 1: install (no token in any command).
		id: "org-runners-register",
		path: "/:org?connect",
		waitFor: "[data-connect-dialog]",
		needsStack: true,
		as: "alex",
		steps: [{ click: 'text="macOS, Linux"' }, { waitFor: "[data-connect-command]" }],
	},
	{
		// The first option: this computer, with Yard for desktop, its downloads published (DESKTOP_DOWNLOAD_URL).
		id: "org-runners-register-desktop",
		path: "/:org?connect",
		waitFor: "[data-connect-dialog]",
		needsStack: true,
		as: "alex",
		mocks: [
			{
				path: "^/v1/runner/releases$",
				method: "GET",
				body: {
					latest: null,
					installScript: { sh: "", ps1: "" },
					composeFile: "",
					composeVersion: 2,
					desktop: { macArm: "https://downloads.example.com/Yard-macos-arm64.dmg", macIntel: "https://downloads.example.com/Yard-macos-x64.dmg", windows: "https://downloads.example.com/Yard-windows-x64.exe", linux: "https://downloads.example.com/Yard-linux-x64.AppImage" },
				},
			},
		],
		// Opened by its address the dialog is made before the releases arrive, so it starts on a command: pick the app.
		steps: [{ clickIfVisible: "[data-connect-dialog] [role='tab']:has-text('Desktop app')" }, { waitFor: "[data-connect-way='desktop']" }],
	},
	{
		// Connect a machine, step 2: yard connect and the code it shows.
		id: "org-runners-register-name",
		path: "/:org?connect",
		waitFor: "[data-connect-dialog]",
		needsStack: true,
		as: "alex",
		steps: [{ click: "text=Next: connect it" }, { fill: ["[data-connect-code-input]", "K7QM-4P2X"] }],
	},
	{
		id: "org-runners-settings",
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex",
		// A runner's row is its link now (no "Settings" button in it), here and in the targets below.
		// It has never connected, so the dialog opens on its setup steps; "Settings" shows the rest.
		steps: [{ click: "[data-runner='yard-server-01'] a" }, { waitFor: "[data-runner-setup] [data-runner-command]" }, { click: "[role='dialog'] button:has-text('Settings')" }, { waitFor: "[data-runner-settings-tab='general'] [data-runner-glance]" }],
	},
	{
		// A runner's Hosting section: on, its domain waiting for the TXT record, a free subdomain through the tunnel.
		id: "org-runners-hosting",
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex",
		mocks: [{ path: "^/v1/orgs/[^/]+/runners/[^/]+/hosting$", method: "GET", body: DEMO_RUNNER_HOSTING }],
		steps: [{ click: "[data-runner='yard-server-01'] a" }, { waitFor: "[data-runner-setup] [data-runner-command]" }, { click: "[role='dialog'] button:has-text('Settings')" }, { click: "#runner-settings-tab-hosting" }, { waitFor: "[data-runner-hosting-settings] [data-dns-records]" }, { hover: "[data-hosting-domain] [data-dns-record='TXT']" }],
	},
	{
		// The runner found coolify-proxy on 443 and went behind it by itself: the config to paste into it, and the DNS-01 note.
		id: "org-runners-hosting-behind",
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex",
		mocks: [
			{ path: "^/v1/orgs/[^/]+/runners/[^/]+/hosting$", method: "GET", body: DEMO_BEHIND_HOSTING },
			{ path: "^/v1/orgs/[^/]+/runners/[^/]+/hosting/proxy-config", method: "GET", body: DEMO_PROXY_CONFIG },
		],
		steps: [{ click: "[data-runner='yard-server-01'] a" }, { waitFor: "[data-runner-setup] [data-runner-command]" }, { click: "[role='dialog'] button:has-text('Settings')" }, { click: "#runner-settings-tab-hosting" }, { waitFor: "[data-hosting-snippet]" }, { hover: "[data-hosting-wildcard-note]" }],
	},
	{
		// A runner on a Coolify server: port 443 is coolify-proxy's, and one click gives the proxy 127.0.0.1:8443 and a free subdomain.
		id: "org-runners-hosting-port-taken",
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex",
		mocks: [{ path: "^/v1/orgs/[^/]+/runners/[^/]+/hosting$", method: "GET", body: DEMO_COOLIFY_HOSTING }],
		steps: [{ click: "[data-runner='yard-server-01'] a" }, { waitFor: "[data-runner-setup] [data-runner-command]" }, { click: "[role='dialog'] button:has-text('Settings')" }, { click: "#runner-settings-tab-hosting" }, { waitFor: "[data-hosting-port-taken]" }, { hover: "[data-hosting-port-taken]" }],
	},
	{
		id: "org-runners-rotate-confirm",
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex",
		steps: [{ click: "[data-runner='yard-server-01'] a" }, { waitFor: "[data-runner-setup] [data-runner-command]" }, { click: "[role='dialog'] button:has-text('Settings')" }, { click: "#runner-settings-tab-security" }, { click: "[data-runner-settings] button:has-text('Rotate token')" }, { waitFor: "text=Rotate the token of" }],
	},
	{
		id: "org-runners-rotated",
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex",
		steps: [
			{ click: "[data-runner='yard-server-01'] a" },
			{ waitFor: "[data-runner-setup] [data-runner-command]" },
			{ click: "[role='dialog'] button:has-text('Settings')" },
			{ click: "#runner-settings-tab-security" },
			{ click: "[data-runner-settings] button:has-text('Rotate token')" },
			{ click: "[role='dialog']:has-text('Rotate the token of') button:has-text('Rotate token')" },
			// Offline it cannot take the new token: the dialog sets it up again, with a new setup token and the CLI command.
			{ waitFor: "[data-runner-setup] [data-runner-step='command']" },
		],
	},
	{
		// The live runner takes the new token over its link and stays connected.
		id: "org-runners-rotated-live",
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex",
		steps: [
			{ click: "[data-runner='northport-gpu-01'] a" },
			{ waitFor: "[data-runner-settings]" },
			{ click: "#runner-settings-tab-security" },
			{ click: "[data-runner-settings] button:has-text('Rotate token')" },
			{ click: "[role='dialog']:has-text('Rotate the token of') button:has-text('Rotate token')" },
			{ waitFor: "[data-runner-rotated='delivered']" },
		],
	},
	// Each tab of a live runner's settings, by its address; and someone who does not manage it.
	...(["general", "agents", "queue", "hosting", "network", "security"] as const).map((tab) => ({
		id: `org-runners-tab-${tab}`,
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex" as const,
		steps: [{ click: "[data-runner='northport-gpu-01'] a" }, { waitFor: "[data-runner-settings-tab='general'] [data-runner-glance]" }, { click: `#runner-settings-tab-${tab}` }, { waitFor: `[data-runner-settings-tab='${tab}'] [data-settings-panel='${tab}'] > *` }],
	})),
	{
		// A runner behind the newest build: General offers Update now. The stack's own runner runs from a checkout, which
		// is updated by hand (no Update now), so the list holds an installed build of it instead.
		id: "org-runners-tab-general-update",
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex",
		mocks: [
			{ path: "^/v1/runner/releases$", method: "GET", body: { latest: { version: "99.0.0", builtAt: "2026-10-12T00:00:00.000Z", files: [] }, installScript: { sh: "", ps1: "" }, composeFile: "", composeVersion: 2 } },
			{ path: "^/v1/orgs/[^/]+/runners$", method: "GET", body: { runners: [INSTALLED_RUNNER] } },
			{ path: "^/v1/orgs/[^/]+/runners/rnr_installed/hosting$", method: "GET", body: OFF_HOSTING },
			{ path: "^/v1/orgs/[^/]+/runners/rnr_installed/queue$", method: "GET", body: { host: { state: "ok", cpuPercent: 4, memPercent: 7, queueLength: 0, runningTurns: 0, diskUsedBytes: 1.6e9, diskTotalBytes: 1.35e11 }, hostedApps: 0, counts: { running: 0, queued: 0, held: 0, failed: 0 }, entries: [] } },
		],
		steps: [{ click: "[data-runner='northport-gpu-01'] a" }, { waitFor: "[data-runner-settings-tab='general'] [data-runner-update]" }, { hover: "[data-runner-update] button" }],
	},
	{
		id: "org-runners-readonly",
		// `:runner` is the live runner.
		path: "/:org?runner=:runner",
		waitFor: "[data-runner-settings-readonly] [data-runner-glance]",
		needsStack: true,
		as: "hannah",
	},
	{
		id: "org-runners-readonly-queue",
		path: "/:org?runner=:runner&runner-tab=queue",
		waitFor: "[data-runner-settings-readonly] [data-runner-queue-own]",
		needsStack: true,
		as: "hannah",
	},
	{
		id: "org-runners-compose",
		path: "/:org?connect",
		waitFor: "[data-connect-dialog]",
		needsStack: true,
		as: "alex",
		steps: [{ click: 'text="Docker"' }, { waitFor: "[data-connect-way='docker']" }],
	},
	{ id: "org-settings-storage", path: "/:org/settings/storage", waitFor: "[data-page='settings-storage'] [role='radiogroup']", needsStack: true, as: "alex" },
	{ id: "org-settings-general", path: "/:org/settings/general", waitFor: "[data-page='settings-general'] h2", needsStack: true, as: "alex" },
	{
		id: "org-settings-delete",
		path: "/:org/settings/general",
		waitFor: "[role='dialog'] input[name='confirm-name']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-page='settings-general'] h2" }, { click: "text=Delete…" }],
	},
	{ id: "org-settings-members", path: "/:org/settings/members", waitFor: "[data-page='settings-members'] ul li", needsStack: true, as: "alex" },
	{ id: "account", path: "/account", waitFor: "[data-page='account'] input[name='name']", needsStack: true, as: "alex" },
	{ id: "account-security", path: "/account/security", waitFor: "[data-page='account'] [data-totp]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-page='account'] [data-passkey-list]" }] },
	{ id: "account-appearance-dyslexic", path: "/account/appearance", waitFor: "[data-appearance='font'] input[value='dyslexic']", needsStack: true, as: "alex", steps: [{ store: ["yard:font", "dyslexic"] }, { waitFor: "html[data-font='dyslexic'] [data-appearance='font']" }] },
	// Appearance has no project-rows setting any more (only theme, text size and font).
	{ id: "account-appearance-project-rows", only: "desktop", path: "/account/appearance", waitFor: "[data-appearance='project-rows'] input[value='compact']:checked", needsStack: true, as: "alex", steps: [{ store: ["yard:project-rows", "compact"] }, { waitFor: "[data-appearance='project-rows']" }] },
	{ id: "account-email", path: "/account/email", waitFor: "[data-account-section='email'] [data-email-category='security'] [role='switch']", needsStack: true, as: "alex" },
	{ id: "account-api-keys", path: "/account/api-keys", waitFor: "[data-api-keys='personal']", needsStack: true, as: "alex" },
	{ id: "account-api-key-new", path: "/account/api-keys", waitFor: "[data-api-keys='personal']", needsStack: true, as: "alex", steps: [{ click: "[data-api-keys] button:has-text('Create key') >> nth=0" }, { fill: ["input[name='api-key-name']", "Nightly report {viewport}"] }, { click: "button[type='submit']:has-text('Create key')" }, { waitFor: "[data-api-key-secret]" }] },
	{ id: "org-settings-api-keys", path: "/:org/settings/api-keys", waitFor: "[data-api-keys='organization']", needsStack: true, as: "alex" },
	{ id: "admin-claim", path: "/admin", waitFor: "[data-page='admin-claim']", needsStack: true, as: "sam" },
	{ id: "admin-overview", path: "/admin", waitFor: "[data-admin-overview]", needsStack: true, as: "alex", mocks: ADMIN_INSIGHT_MOCKS },
	{ id: "admin-users", path: "/admin/users", waitFor: "[data-admin-users]", needsStack: true, as: "alex", mocks: ADMIN_INSIGHT_MOCKS, steps: [{ waitFor: "[data-admin-funnel]" }] },
	{ id: "admin-public-hosting", path: "/admin/public-hosting", waitFor: "[data-page='admin-public-hosting'] [data-public-labels]", needsStack: true, as: "alex", mocks: [ADMIN_CLAIMED, { path: "^/v1/admin/public-hosting$", method: "GET", body: DEMO_PUBLIC_HOSTING }] },
	{
		// An official runner as the public edge: its settings in Admin → Runners.
		id: "admin-runners-edge",
		path: "/admin/runners",
		waitFor: "[data-admin-runners]",
		needsStack: true,
		as: "alex",
		mocks: [
			ADMIN_CLAIMED,
			{ path: "^/v1/admin/runners$", method: "GET", body: DEMO_ADMIN_RUNNERS },
			{ path: "^/v1/runner/releases$", method: "GET", body: { latest: null, installScript: { sh: "", ps1: "" }, composeFile: "", composeVersion: 2 } },
			{ path: "^/v1/admin/runners/[^/]+/hosting$", method: "GET", body: DEMO_EDGE_HOSTING },
			{ path: "^/v1/admin/runner-promotions$", method: "GET", body: { promotions: [] } },
		],
		steps: [{ click: "[data-runner='yard-edge-01'] button:has-text('Public edge')" }, { waitFor: "[data-runner-hosting-settings] [data-hosting-state]" }],
	},
	{
		// A request to make Northport's hosting runner official, reviewed: what stays, what goes back, what the admin may change.
		id: "admin-runners-promotion",
		path: "/admin/runners",
		waitFor: "[data-promotion-request='preview-01']",
		needsStack: true,
		as: "alex",
		mocks: [
			ADMIN_CLAIMED,
			{ path: "^/v1/admin/runners$", method: "GET", body: DEMO_ADMIN_RUNNERS },
			{ path: "^/v1/admin/runner-promotions$", method: "GET", body: DEMO_PROMOTIONS },
			{ path: "^/v1/runner/releases$", method: "GET", body: { latest: null, installScript: { sh: "", ps1: "" }, composeFile: "", composeVersion: 2 } },
		],
		steps: [{ click: "[data-promotion-request='preview-01'] button:has-text('Review')" }, { waitFor: "[data-promotion-confirm='preview-01'] [data-confirm-domains]" }],
	},
	// Admin, Feedback: in-app feedback sent to a workspace as well (each item opens there and shows what was made from it), and before one is chosen.
	{ id: "admin-feedback", path: "/admin/feedback", waitFor: "[data-admin-feedback-workspace='ws_demo_product'] [role='combobox']", needsStack: true, as: "alex", mocks: [ADMIN_CLAIMED, ...demoAdminFeedbackMocks(true)], steps: [{ waitFor: "[data-feedback-open-in-workspace]" }] },
	{ id: "admin-feedback-off", path: "/admin/feedback", waitFor: "[data-admin-feedback-workspace=''] [role='combobox']", needsStack: true, as: "alex", mocks: [ADMIN_CLAIMED, ...demoAdminFeedbackMocks(false)], steps: [{ waitFor: "[data-admin-feedback] article" }] },
	{ id: "admin-usage", path: "/admin/usage", waitFor: "[data-page='admin']", needsStack: true, as: "alex", mocks: [ADMIN_CLAIMED, ADMIN_USAGE_MOCK], steps: [{ waitFor: "[data-admin-usage-tiles]" }] },
	{ id: "account-totp-setup", path: "/account/security", waitFor: "[data-page='account'] [data-totp-setup] [data-qr]", needsStack: true, as: "sam", steps: [{ waitFor: "[data-page='account'] [data-totp='off']" }, { click: "[data-totp] >> text=Set up" }] },
	{ id: "org-settings-usage", path: "/:org/settings/usage", waitFor: "[data-page='settings-usage'] [data-usage-table]", needsStack: true, as: "alex" },
	{ id: "org-settings-members-domains", path: "/:org/settings/members", waitFor: "[data-page='settings-members'] [data-allowed-domains]", needsStack: true, as: "alex" },
	{ id: "invite", path: "/invite/:inviteToken", waitFor: "[data-page='invite'] h1", needsStack: true },

	{ id: "design-system-navigation", path: "/design-system?c=Sidebar", waitFor: "[data-component='Sidebar'] [data-workspace-nav]" },
	{ id: "design-system-specs", path: "/design-system?c=SpecBlock", waitFor: "[data-component='SpecBlock'] [data-spec-block], #SpecBlock [data-spec-block]" },
	// The workspace canvas: needs the seeded "Asset library" workspace on a live runner.
	// The bare address is Home: the seeded blocks are on the workspace's own canvas.
	{ id: "workspace-canvas", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-bid]", needsStack: true, as: "alex" },
	// Zoomed out to the farthest step: every block still shows what it says.
	{ id: "workspace-canvas-zoomed-out", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-bid]", needsStack: true, as: "alex", steps: [{ clickOr: ["[aria-label='Zoom out']", "[data-tool='overflow']", "[role='menuitem']:has-text('Zoom out')"] }, { clickOr: ["[aria-label='Zoom out']", "[data-tool='overflow']", "[role='menuitem']:has-text('Zoom out')"] }, { clickOr: ["[aria-label='Zoom out']", "[data-tool='overflow']", "[role='menuitem']:has-text('Zoom out')"] }, { clickOr: ["[aria-label='Zoom out']", "[data-tool='overflow']", "[role='menuitem']:has-text('Zoom out')"] }, { waitFor: "[data-canvas] [data-bid] .paper-doc" }] },
	{
		id: "workspace-canvas-selected",
		// The bare address is Home: the sheet with the seeded blocks is the workspace's own canvas. Two blocks selected: the bulk bar.
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-selection-bar='2']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[data-canvas-layer] > [data-bid]:has(.paper-doc) >> nth=0" }, { shiftClick: "[data-canvas-layer] > [data-bid]:has(.paper-doc) >> nth=1" }],
	},
	{
		id: "workspace-canvas-expand",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-expand-pane] [role='dialog'] .paper-doc",
		needsStack: true,
		as: "alex",
		// A note is written in the pane beside the canvas (full screen on a phone): "Edit" opens it there.
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[data-canvas-layer] > [data-bid]:has(.paper-doc)" }, { click: "[aria-label='Block actions'] [data-action='expand']" }],
	},
	{
		id: "workspace-canvas-organize",
		// "Organize the board" and its dialog have left the product (no `data-dialog='organize'` anywhere in the app): kept for the record.
		only: "desktop",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-dialog='organize'] [data-organize-preview='after'] rect",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { clickIfVisible: "[data-tool='overflow']" }, { click: "[aria-label='Canvas tools'] [data-tool='organize'], [role='menuitem']:has-text('Organize the board')" }],
	},
	{
		id: "workspace-canvas-organize-proximity",
		// As `workspace-canvas-organize`: the organize dialog is gone.
		only: "desktop",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-dialog='organize'] [data-organize-distance]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { clickIfVisible: "[data-tool='overflow']" }, { click: "[aria-label='Canvas tools'] [data-tool='organize'], [role='menuitem']:has-text('Organize the board')" }, { click: "[data-dialog='organize'] [role='radio'] >> text=By proximity" }],
	},
	{
		id: "workspace-canvas-menu",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='menu'][aria-label='Canvas']",
		needsStack: true,
		as: "alex",
		// The top-right corner: the middle of the canvas holds a block, whose own menu would open.
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { rightClickAt: ["[data-canvas-surface]", -8, 8] }],
	},
	{
		id: "workspace-canvas-repo-menu",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-bid]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { clickIfVisible: "[data-tool='overflow']" }, { click: "[aria-label='Canvas tools'] [data-tool='add'], [role='menuitem']:has-text('Repository, group or tree')" }, { click: "[data-add='repo']" }, { waitFor: "[data-repo-connect]" }],
	},
	{
		id: "workspace-connect-repos",
		path: "/:org/w/:workspace?connect-repos=1",
		waitFor: "[role='dialog'][aria-label='Connect a repository']",
		needsStack: true,
		as: "alex",
	},

	// A note as blocks: the handle beside the block under the pointer, and its options.
	{
		id: "workspace-note-block-menu",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='menu'][aria-label='Block options']",
		needsStack: true,
		as: "alex",
		// The handles are the expanded note's: on the canvas a note is shown, not edited.
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ click: "[data-canvas-layer] > [data-bid]:has(.paper-doc)" },
			{ click: "[aria-label='Block actions'] [data-action='expand']" },
			{ hover: "[data-expand-pane] [role='dialog'] .ProseMirror > p" },
			{ click: "[data-expand-pane] [role='dialog'] [data-block-handle]" },
		],
	},
	{
		id: "workspace-note-expand-turn-into",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='menu'][aria-label='Block options'] [role='menuitemradio']",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ click: "[data-canvas-layer] > [data-bid]:has(.paper-doc)" },
			{ click: "[aria-label='Block actions'] [data-action='expand']" },
			{ hover: "[role='dialog'] .ProseMirror > p" },
			{ click: "[role='dialog'] [data-block-handle]" },
			{ click: "[role='menu'] >> text=Turn into" },
		],
	},

	// GitHub, repositories and agent accounts. Alex is connected and signed in; Sam has neither.
	{
		id: "settings-repositories",
		path: "/:org/settings/repositories",
		waitFor: "[data-page='settings-repositories'] [data-repo-add] li",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-page='settings-repositories'] [data-installations]" }, { waitFor: "[data-page='settings-repositories'] [data-repo-list] li" }],
	},
	{
		id: "settings-repositories-unconnected",
		path: "/:org/settings/repositories",
		waitFor: "text=Connect your GitHub account",
		needsStack: true,
		as: "sam",
		steps: [{ waitFor: "[data-page='settings-repositories'] [data-installations]" }, { waitFor: "[data-page='settings-repositories'] [data-repo-list] li" }],
	},
	{ id: "settings-models", path: "/:org/settings/models", waitFor: "[data-page='settings-models'] [data-agent-catalog] li", needsStack: true, as: "alex" },
	{ id: "account-connections", path: "/account/agents", waitFor: "[data-page='account'] [data-agent-list] li", needsStack: true, as: "alex" },
	{ id: "account-github", path: "/account/github", waitFor: "[data-account-section='github'] >> text=@alexkim", needsStack: true, as: "alex" },
	{
		id: "account-agent-login",
		path: "/account/agents",
		waitFor: "[role='dialog'] [data-login-phase='awaiting_code']",
		needsStack: true,
		as: "sam",
		steps: [{ waitFor: "[data-page='account'] [data-agent-list]" }, { click: "text=Add agent" }, { click: "[role='menu'] >> text=Scripted agent" }],
	},
	// "Add agent" → an agent that can run on a key: sign in, or paste an API key.
	{
		id: "account-agent-add",
		path: "/account/agents",
		waitFor: "[role='dialog'] [data-agent-add] input[name='agent-api-key']",
		needsStack: true,
		as: "sam",
		steps: [{ waitFor: "[data-page='account'] [data-agent-list]" }, { click: "text=Add agent" }, { click: "[role='menu'] >> text=Claude Code" }],
	},
	// An account that runs on an API key, in the list: its chip, and "Replace key" where a sign-in has "Sign in again".
	{
		id: "account-agent-key",
		path: "/account/agents",
		waitFor: "[data-page='account'] [data-agent-list] [data-agent-auth='api_key']",
		needsStack: true,
		as: "hannah",
		steps: [
			{ waitFor: "[data-page='account'] [data-agent-list]" },
			{ click: "text=Add agent" },
			{ click: "[role='menu'] >> text=Claude Code" },
			{ fill: ["input[name='agent-api-key']", "sk-ant-capture-{viewport}-0123456789abcdef"] },
			{ click: "[role='dialog'] button:has-text('Add key')" },
			{ waitFor: "[data-page='account'] [data-agent-list] [data-agent-auth='api_key']" },
			{ gone: "[aria-live='polite'] > [role='status']" },
			{ click: "[data-page='account'] h2#agents" },
		],
	},
	// A link block that has read its page: the site, the page's own title, two lines of what it says about itself.
	{
		id: "workspace-link-preview",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-canvas-layer] > [data-bid].shadow-selected [data-link-description]",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='link']" },
			{ fill: ["input[name='link-url']", "{fixture}/article?from={viewport}"] },
			{ click: "button:text-is('Add link')" },
		],
	},
	// "Show page" on a link block: the page itself, live in the block, under a bar with its address. Selected, it takes the pointer.
	{
		id: "workspace-link-page",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-link-view='web'] iframe >> internal:control=enter-frame >> [data-fixture-title]",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='link']" },
			{ fill: ["input[name='link-url']", "{fixture}/article?page={viewport}"] },
			{ click: "button:text-is('Add link')" },
			{ waitFor: "[data-canvas-layer] > [data-bid].shadow-selected [data-link-description]" },
			{ clickThrough: "[aria-label='Block actions'] [aria-label='More actions']" }, { click: "[role='menu'][aria-label='More block actions'] >> text=Show page" },
			// Selected, the block is under the request field where it landed low on the board: the shot is of the page in the block.
			{ waitFor: "[data-link-view='web']" }, { press: "Escape" },
		],
	},
	// A site that refuses frames (`X-Frame-Options: DENY`): the block says so and offers to open it.
	{
		id: "workspace-link-page-refused",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-link-view='web'] [data-web-notice]",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='link']" },
			{ fill: ["input[name='link-url']", "{fixture}/private?from={viewport}"] },
			{ click: "button:text-is('Add link')" },
			{ waitFor: "[data-canvas-layer] > [data-bid].shadow-selected [data-link-site]" },
			{ clickThrough: "[aria-label='Block actions'] [aria-label='More actions']" }, { click: "[role='menu'][aria-label='More block actions'] >> text=Show page" },
			// Selected, the block is under the request field where it landed low on the board: the shot is of the page in the block.
			{ waitFor: "[data-link-view='web']" }, { press: "Escape" },
		],
	},
	// The page expanded beside the canvas: larger, under its address with Reload and Open. On a phone the new block's
	// action bar lands under the top controls of the shared capture canvas, so only the desktop shot is taken.
	{
		id: "workspace-link-page-expanded",
		only: "desktop",
		path: "/:org/w/:workspace",
		waitFor: "[data-expand-pane] iframe >> internal:control=enter-frame >> [data-fixture-title]",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='link']" },
			{ fill: ["input[name='link-url']", "{fixture}/article?expanded={viewport}"] },
			{ click: "button:text-is('Add link')" },
			{ waitFor: "[data-canvas-layer] > [data-bid].shadow-selected [data-link-description]" },
			{ click: "[aria-label='Block actions'] [aria-label='More actions']" }, { click: "[role='menu'][aria-label='More block actions'] >> text=Show page" },
			{ click: "[aria-label='Block actions'] [data-action='expand']" },
			{ waitFor: "[data-web-urlbar]" },
		],
	},
	// The wizard creates a throwaway org to get past step 1; `{viewport}` keeps its URL unique per shot.
	{
		id: "setup-github",
		path: "/setup",
		waitFor: "form[data-setup-step='6'] [data-setup-github]",
		needsStack: true,
		as: "sam",
		steps: [
			{ fill: ["input[name='organization']", "Lumen {viewport}"] },
			{ click: "form[data-setup-step='1'] button[type='submit']", waitFor: "form[data-setup-step='2'] [data-setup-tools]" },
			{ click: "[data-tool-group='code'] [data-tool='github']" },
			{ click: "form[data-setup-step='2'] button[type='submit']", waitFor: "form[data-setup-step='3'] [data-setup-runner]" },
			{ click: "form[data-setup-step='3'] button[type='submit']", waitFor: "form[data-setup-step='4'] [data-setup-agents]" },
			{ click: "form[data-setup-step='4'] button[type='submit']" },
		],
	},
	{
		id: "setup-models",
		path: "/setup",
		waitFor: "form[data-setup-step='4'] [data-login-phase='awaiting_code']",
		needsStack: true,
		as: "sam",
		steps: [
			{ fill: ["input[name='organization']", "Orbit {viewport}"] },
			{ click: "form[data-setup-step='1'] button[type='submit']", waitFor: "form[data-setup-step='2'] [data-setup-tools]" },
			{ click: "form[data-setup-step='2'] button[type='submit']", waitFor: "form[data-setup-step='3'] [data-setup-runner]" },
			{ click: "form[data-setup-step='3'] button[type='submit']", waitFor: "form[data-setup-step='4'] [data-setup-agents]" },
			{ click: "[data-setup-agents] >> text=Scripted agent" },
		],
	},

	// The workspace frame around the canvas: header, sidebars, footer popovers, bottom panel, dialogs.
	// ── A board as docs: the screens of the board rethink (round 11) ───────────────
	// Obsolete: BoardFiles (`data-board-files-panel`) is gone from the source and the "boards" section is empty.
	{ id: "design-system-boards", path: "/design-system?section=boards", waitFor: "[data-component='BoardFiles'] [data-board-files-panel]", only: "desktop" },
	{ id: "board-page", path: "/:org/w/:workspace", waitFor: DOC_READY, needsStack: true, as: "alex", docs: true, steps: BOARD_OPEN },
	// A new doc is made from "New" on the Everything page now (the sidebar has no Docs section any more).
	{ id: "board-untitled", path: "/:org/w/:workspace/everything", waitFor: "[data-doc-page] [data-doc-naming]", needsStack: true, as: "alex", docs: true, steps: [{ click: "[data-files-new]" }, { click: "[data-new-resource='doc']" }] },
	{ id: "board-blocks", path: "/:org/w/:workspace", waitFor: "[data-slash-menu] [data-slash-section='blocks']", needsStack: true, as: "alex", docs: true, steps: [...BOARD_OPEN, { click: "[data-doc-body] .paper-doc > h2 >> nth=0" }, { press: "End" }, { press: "Enter" }, { press: "/" }, { press: "c" }, { press: "a" }, { press: "r" }] },
	{ id: "board-preview", path: "/:org/w/:workspace", waitFor: "[data-file-preview]", needsStack: true, as: "alex", docs: true, only: "desktop", steps: [...BOARD_OPEN, { click: "[data-file-group='notes'] > button" }, { click: "[data-file-group='notes'] [data-board-file] [data-file-open] >> nth=0" }] },
	// Asking on a doc: its chat's composer, with what the question reads (the doc) under it; the old context list is gone.
	{ id: "board-ask", path: "/:org/w/:workspace", waitFor: "[data-doc-chats] [data-chat-drop] [data-chat-reads]", needsStack: true, as: "alex", docs: true, steps: [...BOARD_OPEN, ...DOC_CHAT, { click: "[data-doc-chats] [data-composer-text]" }, { fill: ["[data-doc-chats] [data-composer-text]", "What did Sam say about handing things to the agent?"] }] },
	// Adding a file to the request: the composer's "@" list (the old "Add" search is now this).
	{ id: "board-compose", path: "/:org/w/:workspace", waitFor: "[role='listbox'][data-composer-suggest='ref'] [role='option']", needsStack: true, as: "alex", docs: true, steps: [...BOARD_OPEN, ...DOC_CHAT, { click: "[data-doc-chats] [data-composer-text]" }, { fill: ["[data-doc-chats] [data-composer-text]", "Make the hero match the new copy."] }, { click: "[data-doc-chats] [data-composer-mention]" }] },
	{ id: "board-attach", path: "/:org/w/:workspace", waitFor: "[role='menu'][aria-label='Attach'] [data-attach-from]", needsStack: true, as: "alex", docs: true, steps: [...BOARD_OPEN, ...DOC_CHAT, { click: "[data-doc-chats] [data-composer-text]" }, { fill: ["[data-doc-chats] [data-composer-text]", "Here is the interview with Sam."] }, { click: "[data-doc-chats] [data-composer-attach]" }] },
	// A doc's chat composer has no modes any more: a prototype is started, with its Specify, from Home's composer.
	{ id: "board-proto-new", path: "/:org/w/:workspace", waitFor: "[data-composer-specify]", needsStack: true, as: "alex", docs: true, steps: [{ fill: [`${HOME_COMPOSER} [data-composer-text]`, "A board that opens on a doc, with its files in a side nav."] }, { unless: [`${HOME_COMPOSER} [data-composer-mode-now='prototype']`, [{ click: `${HOME_COMPOSER} [data-composer-modes]` }, { click: "[role='menu'] [data-composer-mode='prototype']" }]] }, { click: "[data-composer-specify-toggle]" }] },
	{ id: "board-chats", path: "/:org/w/:workspace", waitFor: "[data-chat-history]", needsStack: true, as: "alex", docs: true, only: "desktop", steps: [...BOARD_OPEN, { click: "[aria-label='All chats by doc']" }] },
	{ id: "board-chats-phone", path: "/:org/w/:workspace", waitFor: "[data-phone-chats-open] [data-doc-chats]", needsStack: true, as: "alex", docs: true, only: "mobile", steps: [...BOARD_OPEN, { click: "[data-phone-chats]" }] },
	// A phone: ☰ opens the same tree as a drawer, the board unfolded to its docs.
	// Obsolete: the sidebar/drawer has no Docs section any more (Recents, Projects, Messages); docs are under Everything.
	{ id: "board-drawer", path: "/:org/w/:workspace", waitFor: "[data-projects-drawer] [data-nav-kind-section='docs'] [data-nav-doc]", needsStack: true, as: "alex", docs: true, only: "desktop", steps: [...BOARD_OPEN, { click: "[data-sidebar-open]" }] },
	// "Files" in the doc's bar: the panel at the right of the doc (a phone's bottom sheet).
	// Obsolete: the doc's Files panel (`data-board-files-panel`, `data-doc-files`) is gone from the source.
	{ id: "board-files", path: "/:org/w/:workspace", waitFor: "[data-board-files-panel] [data-board-uploads]", needsStack: true, as: "alex", docs: true, only: "desktop", steps: [...BOARD_OPEN, { unless: ["[data-board-files-panel]", [{ click: "[data-doc-files] >> nth=0" }]] }] },
	{ id: "board-prototype", path: "/:org/w/:workspace", waitFor: "[data-prototype-page] [data-screen-card]", needsStack: true, as: "alex", docs: true, steps: [...MAKE_PROTOTYPE, ...OPEN_PROTOTYPE] },
	{ id: "board-proto-comments", path: "/:org/w/:workspace", waitFor: "[data-screen-comments]", needsStack: true, as: "alex", docs: true, steps: [...MAKE_PROTOTYPE, ...OPEN_PROTOTYPE, { click: "[data-screen-comments-button] >> nth=1" }] },
	{ id: "board-proto-screen", path: "/:org/w/:workspace", waitFor: "[data-screen-picture]", needsStack: true, as: "alex", docs: true, steps: [...MAKE_PROTOTYPE, ...OPEN_PROTOTYPE, { click: "[data-screen-card] img >> nth=1" }] },
	{ id: "board-proto-in-doc", path: "/:org/w/:workspace", waitFor: "[data-doc-embed='prototype']", needsStack: true, as: "alex", docs: true, steps: [
			...MAKE_PROTOTYPE,
			...OPEN_PROTOTYPE,
			// A phone shows "Insert into Main" in the header; a desktop keeps it under More. The doc opens from Home (the sidebar lists no docs).
			{ clickOr: ["[data-prototype-page] [aria-label^='Insert into']:visible", "[aria-label='More prototype actions']", "[data-prototype-command='insert']"] },
			{ click: "a[role='tab']:has-text('Home') >> nth=0" },
			...BOARD_OPEN,
			{ press: "End" },
		],
	},
	// The workspace's own canvas: the bare address is Home.
	{ id: "workspace", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-bid]", needsStack: true, as: "alex" },
	{
		id: "workspace-history",
		path: "/:org/w/:workspace/history",
		waitFor: "[data-view='history'] li",
		needsStack: true,
		as: "alex",
	},
	{
		id: "workspace-terminal",
		path: "/:org/w/:workspace/terminal",
		waitFor: ".xterm",
		needsStack: true,
		as: "alex",
	},
	{
		id: "workspace-share",
		path: "/:org/w/:workspace",
		waitFor: "[data-dialog='share'] [data-share-org-access]",
		needsStack: true,
		as: "alex",
		// "People" in the sidebar's More menu; on a phone the sidebar is the drawer behind ☰.
		steps: [{ clickIfVisible: "[data-sidebar-open]" }, { click: "[data-sidebar-more]:visible" }, { click: "[role='menu'][aria-label='More'] [role='menuitem']:has-text('People')" }],
	},
	{
		id: "workspace-settings",
		only: "desktop",
		path: "/:org/w/:workspace",
		waitFor: "[data-dialog='workspace-settings'] input[name='workspace-name']",
		needsStack: true,
		as: "alex",
		// "Workspace settings" at the foot of the sidebar. Home has no canvas blocks any more: wait for the foot itself.
		steps: [{ waitFor: "[data-sidebar='left'] [data-sidebar-foot='settings']" }, { click: "[data-sidebar='left'] [data-sidebar-foot='settings']:visible" }],
	},
	// On a phone, "Workspace settings" at the foot of the sidebar's drawer (behind ☰).
	{ id: "workspace-settings", only: "mobile", path: "/:org/w/:workspace", waitFor: "[data-dialog='workspace-settings'] input[name='workspace-name']", needsStack: true, as: "alex", steps: [{ waitFor: "[data-sidebar-open]" }, { click: "[data-sidebar-open]" }, { click: "[data-sidebar-foot='settings']:visible" }] },
	// General, scrolled to "How far agents verify their work".
	{ id: "workspace-settings-verification", path: "/:org/w/:workspace?settings=general", waitFor: "[data-dialog='workspace-settings'] [data-verification-depth]", needsStack: true, as: "alex", steps: [{ hover: "[data-verification-depth] button" }] },
	// The other tabs, each by its address (`?settings=<tab>`). The test stack's runner works in direct mode: Resources shows the disk and says why the rest is missing.
	{ id: "workspace-settings-runner", path: "/:org/w/:workspace?settings=runner", waitFor: "[data-dialog='workspace-settings'] [data-settings-panel='runner'] [data-runner-card] [data-runner-item]", needsStack: true, as: "alex" },
	{ id: "workspace-settings-resources", path: "/:org/w/:workspace?settings=resources", waitFor: "[data-dialog='workspace-settings'] [data-storage] [data-legend]", needsStack: true, as: "alex" },
	{ id: "workspace-settings-processes", path: "/:org/w/:workspace?settings=processes", waitFor: "[data-dialog='workspace-settings'] :is([data-processes], [data-processes-unsupported], [data-processes-empty])", needsStack: true, as: "alex" },
	{ id: "workspace-settings-projects", path: "/:org/w/:workspace?settings=projects", waitFor: "[data-dialog='workspace-settings'] [data-closed-projects]", needsStack: true, as: "alex" },
	{ id: "workspace-settings-access", path: "/:org/w/:workspace?settings=access", waitFor: "[data-dialog='workspace-settings'] [data-access-members] [data-member]", needsStack: true, as: "alex" },
	// Projects with something closed in it: a finished project closed from its done bar, then "Manage…" under "Done" on the Projects page.
	{
		id: "workspace-settings-closed",
		only: "desktop",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-dialog='workspace-settings'] [data-closed-project]",
		needsStack: true,
		as: "alex",
		steps: [...closedWithoutRepo("Release notes"), ...TO_PROJECTS, { click: "[data-closed-section='folded']" }, { click: "[data-closed-manage]" }],
	},
	{
		id: "org-workspaces-new",
		path: "/:org",
		waitFor: "[data-dialog='new-workspace'] [data-runner-picker] input[type='radio']",
		needsStack: true,
		as: "alex",
		// The page's button is "New workspace" now.
		steps: [{ waitFor: "[data-page='workspaces'] h1" }, { click: "[data-page='workspaces'] button:has-text('New workspace') >> nth=0" }],
	},

	// Reading and editing code: the repository explorer in the Expand overlay, the file workbench and the git view.
	{
		id: "workspace-repo-explorer",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-repo-explorer] [data-explorer-code] [data-code-editor][data-ready='true'] .view-line",
		needsStack: true,
		as: "alex",
		// On a phone's shorter board the file block below lies over the button's lower edge: the click goes through to the button.
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid]" }, { clickThrough: "[data-bid] >> [data-repo-action='explore']" }],
	},
	// The Files view with hidden files shown, from its own "…".
	{
		id: "workspace-files-hidden-shown",
		only: "desktop",
		path: "/:org/w/:workspace/files?editor",
		waitFor: "[data-file-workbench] [data-file-row^='.']",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-file-workbench] [data-code-editor][data-ready='true'] .view-line" },
			// The workspace folder of the stack holds no hidden file of its own: the scripted agent of the chat beside the page writes one.
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", "@@write .editorconfig\nroot = true\n@@end\n@@say `.editorconfig` is at the root of the workspace."] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='running']" },
			{ waitFor: "[data-sidebar='right'][data-chat-status='idle']" },
			{ click: "[data-file-workbench] [data-files-view-menu]" },
			// The choice is the person's, kept across runs: turned on only when it is off.
			{ clickIfPresent: "[role='menu'] [aria-checked='false']:has-text('Show hidden files')" },
		],
	},
	{
		id: "workspace-files-hidden-shown-mobile",
		only: "mobile",
		path: "/:org/w/:workspace/files?editor",
		waitFor: "[data-file-workbench] [data-file-row^='.']",
		needsStack: true,
		as: "alex",
		// The stack's workspace holds no hidden file of its own (the desktop target has its agent write one): one is listed.
		mocks: [
			{ path: "^/v1/workspaces/[^/]+/fs/files$", query: "scope=workspace", body: { files: [".editorconfig", "notes/plan.md"], truncated: false } },
			{ path: "^/v1/workspaces/[^/]+/fs/file$", query: "path=notes%2Fplan.md", body: { path: "notes/plan.md", content: "# Plan\n\nBulk select, then the bulk bar.\n", binary: false, size: 40, truncated: false } },
		],
		steps: [
			// A Markdown file opens as its preview: "Source" shows it in the editor.
			{ waitFor: "[data-file-workbench] [data-view='raw'], [data-file-workbench] [data-code-editor]" },
			{ clickIfPresent: "[data-file-workbench] [data-view='raw']" },
			{ waitFor: "[data-file-workbench] [data-code-editor][data-ready='true'] .view-line" },
			{ click: "[data-file-workbench] [data-files-view-menu]" },
			// The choice is the person's, kept across runs: turned on only when it is off.
			{ clickIfPresent: "[role='menu'] [aria-checked='false']:has-text('Show hidden files')" },
			{ click: "[data-file-workbench] button:text-is('Files')" },
		],
	},
	// A Markdown file opens as its preview: "Source" shows it in the editor.
	{ id: "workspace-files", path: "/:org/w/:workspace/files?editor", waitFor: "[data-file-workbench] [data-code-editor][data-ready='true'] .view-line", needsStack: true, as: "alex", steps: [{ waitFor: "[data-file-workbench] [data-view='raw'], [data-file-workbench] [data-code-editor]" }, { clickIfPresent: "[data-file-workbench] [data-view='raw']" }] },
	{ id: "workspace-conflicts-empty", path: "/:org/w/:workspace/conflicts", waitFor: "[data-view='conflicts'] [data-conflicts-empty]", needsStack: true, as: "alex" },

	// The projects panel opens from its rail; the chat minimises to its bar and opens again.
	{ id: "workspace-projects-open", only: "desktop", path: "/:org/w/:workspace", waitFor: "[data-projects-panel='open']", needsStack: true, as: "alex", steps: [{ waitFor: "[data-bid]" }, { click: "[aria-label='Show the sidebar']" }] },
	// A sheet's chat put away (the workspace has none of its own any more): a phone starts with it so.
	{ id: "workspace-chat-minimised", path: "/:org/w/:workspace/everything", waitFor: "[data-chat-window='minimised']", needsStack: true, as: "alex", steps: [...NEW_SHEET, { clickIfPresent: "[data-chat-window='open'] [aria-label='Minimise chat']" }] },
	// Expanded it is wider, from under the toolbar row to the bottom edge; resized, it has the size this browser kept.
	// On a wide window the chat is a column beside the page; resized, it has the width this browser kept.
	{ id: "workspace-chat-resized", only: "desktop", path: "/:org/w/:workspace", waitFor: "[data-chat-window='open'][data-chat-docked] [data-chat-resize='left']", needsStack: true, as: "alex", steps: [{ store: ["yard:frame", JSON.stringify({ sidebarOpen: true, chatSize: { dockWidth: 480 } })], waitFor: "[data-bid]" }] },
	// One sidebar of places, boards and projects, with the open tab's blocks under them; the same tab as a list.
	{ id: "workspace-overview", path: "/:org/w/:workspace", waitFor: "[data-overview] [data-home-section='recent'] [data-home-row]", needsStack: true, as: "alex", steps: [{ store: ["yard:frame", JSON.stringify({ sidebarOpen: true })] }] },
	{ id: "repo-overview", only: "desktop", path: "/:org/w/:workspace/repos/atlas", waitFor: "[data-repo-overview] [data-repo-card='branches']", needsStack: true, as: "alex", steps: [{ store: ["yard:frame", JSON.stringify({ sidebarOpen: true })] }, { click: "[data-sidebar='left'] [data-place-list-chip='repos']" }] },
	{ id: "workspace-nav", only: "desktop", path: "/:org/w/:workspace", waitFor: "[data-workspace-nav='open'] [data-sidebar-pane='resources'] [data-nav-doc]", needsStack: true, as: "alex", steps: [{ store: ["yard:frame", JSON.stringify({ sidebarOpen: true })] }] },
	{ id: "workspace-list", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-board-list-view] [data-list-row]", needsStack: true, as: "alex", steps: [{ store: ["yard:frame", JSON.stringify({ sidebarOpen: true })], waitFor: "[data-canvas][data-sync='synced'] [data-bid]" }, { clickIfVisible: "[data-board-view='list'][aria-checked='false']" }] },
	{ id: "workspace-list-selected", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-board-list-view] [data-list-row][data-selected]", needsStack: true, as: "alex", steps: [{ store: ["yard:frame", JSON.stringify({ sidebarOpen: true })], waitFor: "[data-canvas][data-sync='synced'] [data-bid]" }, { clickIfVisible: "[data-board-view='list'][aria-checked='false']" }, { click: "[data-board-list-view] [data-list-row] >> nth=0" }] },
	// A spec that waits for its review, as its own page: the request, the spec in the editor, its chat at the right (a sheet on a phone) and "Start work" at the foot. Then the chat's "Context N" tab: the linked blocks and the repositories. (`container-progress`: the plan, under the spec.)
	{ id: "container-context", path: "/:org/w/:workspace/c/:container", waitFor: "[data-project-form='spec'] [data-spec-pane] [data-spec-editor] .paper-doc h1", needsStack: true, as: "alex", steps: [{ waitFor: "[data-spec-foot] button:text-is('Start work')" }, { waitFor: "[data-spec-request]" }] },
	// The chat has no Context tab any more: the project's header has "Context, N items", which opens the linked blocks and the repositories as chips.
	{ id: "container-spec-context", path: "/:org/w/:workspace/c/:container", waitFor: "[data-project-context-chips] [data-project-context-chip^='repo:']", needsStack: true, as: "alex", steps: [{ waitFor: "[data-project-form='spec'] [data-spec-pane] [data-spec-editor] .paper-doc h1" }, { clickIfVisible: "[data-view='container'] button[aria-haspopup='dialog']:has-text('Context,'):visible" }, { waitFor: "[data-project-context-chips] [data-project-context-chip^='block:']" }] },
	{ id: "container-progress", path: "/:org/w/:workspace/c/:container?tab=plan", waitFor: "[data-project-progress]", needsStack: true, as: "alex" },
	{ id: "org-menu-runners", only: "desktop", path: "/:org", waitFor: "[data-runner-card] [data-runner-other]", needsStack: true, as: "alex", steps: [{ click: "[data-top-nav] [data-runner-chip]" }] },
	{ id: "account-appearance", path: "/account/appearance", waitFor: "[data-account-section='appearance'] input[type='radio']", needsStack: true, as: "alex" },
	// the view's top row keeps free. A small window starts with both hidden (the plain shots show that): there the first two
	// open one as an overlay, and the others have nothing to hide.

	// Chat with the scripted agent, and the notifications menu. On a small window the chat starts closed: the first
	// click opens it there and lands on the chat's own header (which does nothing) on a wide one.
	{
		id: "workspace-chat",
		// A new sheet's own chat (`SHEET_CHAT`): the workspace has none of its own any more.
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-sidebar='right'][data-chat-status='idle'] [data-chat-activity]",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", "@@say Here is a summary.\n@@write canvas/summary.md\n# Summary\n\nDone.\n@@end"] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='running']" },
		],
	},
	// Several chats of one's own: the first is named by how it started, "+" opened the empty one beside it, the bin clears the one shown.
	{
		id: "workspace-chat-tabs",
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-sidebar='right'] [data-chat-tab][data-chat-tab-mine] >> nth=1",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", "@@say Three notes mention Undo."] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='idle'] [data-chat-message='agent']" },
			{ click: "[data-sidebar='right'] [data-chat-new-tab]", waitFor: "[data-sidebar='right'] [data-chat-tab][data-chat-tab-mine] >> nth=1" },
		],
	},
	// A file the agent made and names in its reply: the name is a link that opens it in Files.
	{
		id: "workspace-chat-file-link",
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-sidebar='right'][data-chat-status='idle'] [data-chat-message='agent'] a[data-file-link]",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", "@@write release-notes.md\n# Release notes\n\nBulk select shipped.\n@@end\n@@say `release-notes.md` now exists at the root of the workspace, laid out as asked. `npm test` was not needed."] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='running']" },
			// The finished turn's steps, opened: the one that wrote the file links to it too.
			{ waitFor: "[data-sidebar='right'][data-chat-status='idle'] [data-chat-message='agent'] a[data-file-link]" },
			{ clickIfPresent: "[data-sidebar='right'] [data-chat-activity] button[aria-expanded='false']" },
			// A step with something to show is a row that opens: the link is inside it.
			{ clickIfPresent: "[data-sidebar='right'] [data-chat-activity] details:not([open]) > summary" },
			{ waitFor: "[data-sidebar='right'] [data-chat-activity] a[data-file-link]" },
		],
	},
	{
		id: "workspace-chat-questions",
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-sidebar='right'][data-chat-status='awaiting_input'] [data-chat-questions='open'] [role='radio']",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", "@@ask Which table holds assets?|assets|files"] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='running']" },
		],
	},
	{
		id: "workspace-notifications",
		path: "/:org/w/:workspace",
		waitFor: "[role='dialog'][aria-label='Notifications']",
		needsStack: true,
		as: "alex",
		// The workspace opens on Home; a phone's bell is in the drawer.
		steps: [{ waitFor: "[data-view='home']" }, { clickIfVisible: "[data-sidebar-open]" }, { click: "[data-notifications] button:visible" }],
	},

	// ── Parity sweep: states the design shows that had no shot of their own ──
	// Kept after everything above so the things they add (wizard orgs, setup blocks, chat turns) do not show up in earlier shots.
	{
		id: "org-menu",
		path: "/:org",
		waitFor: "[data-nav-panel='context'] [data-nav-org]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-page='workspaces'] h1" }, { click: "[data-context-switcher]" }],
	},
	{
		id: "setup-tools",
		path: "/setup",
		waitFor: "form[data-setup-step='2'] [data-setup-tools]",
		needsStack: true,
		as: "sam",
		steps: [
			{ fill: ["input[name='organization']", "Tessel {viewport}"] },
			{ click: "form[data-setup-step='1'] button[type='submit']" },
		],
	},
	{
		id: "setup-invite",
		path: "/setup",
		waitFor: "form[data-setup-step='1'] [data-setup-invite] ul li",
		needsStack: true,
		as: "sam",
		steps: [
			{ fill: ["input[name='organization']", "Quarry {viewport}"] },
			{ fill: ["input[name='invite-email']", "hannah@northport.dev"] },
			{ click: "form[data-setup-step='1'] [data-setup-invite] button:text-is('Add')" },
		],
	},
	{
		// A workspace block goes into a project from its action bar: "Link to project ▾" lists the projects (and the ones it is in already, to unlink from).
		id: "workspace-link-menu",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='menu'][aria-label='Projects'] [role='menuitem']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[data-canvas-layer] > [data-bid] >> text=Open questions" }, { click: "[aria-label='Block actions'] [data-action='more']" }, { click: "[role='menu'] >> text=Link to project" }],
	},
	{
		// The badge of a block a project links is a button: the same menu, with "Unlink from …".
		id: "workspace-link-badge",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='menu'][aria-label='Projects'] [data-project-unlink]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] button[data-block-badge]" }, { click: "[data-canvas-layer] > [data-bid] button[data-block-badge] >> nth=0" }],
	},
	{
		// The repo block's branch as a dropdown: the repository's branches, the one checked out marked.
		id: "workspace-repo-branch",
		path: "/:org/w/:workspace/canvases/main",
		// The branch is "Main branch" in the block's menu now (its corner: the middle lists the block's projects, which open).
		waitFor: "[role='dialog'][aria-label='Main branch'] [data-branch]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] [data-repo-branch]" }, { rightClickAt: ["[data-canvas-layer] > [data-bid][data-kind='repo']", 12, 12] }, { click: "[role='menu'] [role='menuitem']:has-text('Main branch')" }],
	},
	{
		id: "workspace-expand-file",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-repo-explorer] [data-explorer-code] [data-code-editor][data-ready='true'] .view-line",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[data-canvas-layer] > [data-bid] >> text=Read-only" }, { click: "[aria-label='Block actions'] button >> nth=0" }],
	},
	{
		// A project is deleted from its row on the Projects page (there is no frame on the canvas to delete it from).
		id: "workspace-confirm-delete",
		only: "desktop",
		path: "/:org/w/:workspace/projects",
		waitFor: "[role='dialog'] >> text=Delete project",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-view='projects'] [data-container-row]" }, { hover: "[data-container-row] >> nth=0" }, { click: "[data-container-row] [data-row-action='menu'] >> nth=0" }, { click: "[role='menu'] >> text=Delete…" }],
	},
	{
		id: "workspace-git-panel",
		path: "/:org/w/:workspace/terminal?view=git",
		waitFor: "[data-panel='git'] [data-git-panel]",
		needsStack: true,
		as: "alex",
	},
	{
		id: "workspace-chat-error",
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-sidebar='right']:not([data-chat-status='running']) [data-chat-error]",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", "@@say Looking at the canvas.\n@@fail The agent stopped: the model returned an error."] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='running']" },
		],
	},
	// The agent is held mid-turn for a few seconds; the next shot of this chat waits for it to finish first.
	{
		id: "workspace-chat-streaming",
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-sidebar='right'][data-chat-status='running'] [data-chat-streaming], [data-sidebar='right'][data-chat-status='running'] [data-chat-live]",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", "@@say Reading the brief and the open questions, then I will summarise them.\n@@run ls canvas\n@@sleep 6000\n@@say Done."] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1" },
		],
	},
	{
		id: "workspace-repo-menu",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='dialog'][aria-label='Add a repository'] [role='option']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='repo']" }],
	},
	{
		id: "workspace-repo-menu-create",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='dialog'][aria-label='Add a repository'] input[placeholder='new-repo-name']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='repo']" }, { waitFor: "[role='dialog'][aria-label='Add a repository'] [role='option']" }, { click: "[data-repo-create]" }],
	},
	{
		// A new group made from the toolbar, selected together with everything else on the canvas (the seeded group among it): grouping them (Ctrl/Cmd+G) puts a frame around
		// them all, straight into its name. Frames hold frames: the warning this target was named for ("Nest anyway") left the product with the frames.
		id: "workspace-group-nest-warning",
		// No new frame can be made any more: the add menu has no Group, and a canvas only ungroups the frames older documents hold.
		only: "desktop",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-frame-rename]",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='group']" },
			{ fill: ["[data-frame-rename]", "Shots {viewport}"] },
			{ press: "Enter" },
			{ waitFor: "[data-group-title='Shots {viewport}']" },
			{ gone: "[data-frame-rename]" },
			// Select all: on a phone the new group may lie over the seeded one, which could then not be clicked.
			{ press: "Control+a" },
			{ press: "Control+g" },
		],
	},
	{
		// The Group tool: an empty group in a free place, straight into its name. Nothing is offered from other workspaces.
		id: "workspace-group-tool",
		// Each run leaves its group on the shared canvas: once is enough (the nesting warning above makes one on a phone).
		only: "desktop",
		path: "/:org/w/:workspace",
		waitFor: "[data-frame-rename]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='group']" }],
	},
	{
		// Ctrl/Cmd+G on two selected blocks: the new group with its name being typed.
		id: "workspace-group-new",
		path: "/:org/w/:workspace",
		waitFor: "[data-frame-rename]",
		needsStack: true,
		as: "alex",
		// On a phone a new block's action bar lies over its neighbour: there is no second block to shift-click.
		only: "desktop",
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='link']" },
			// The local page: a link block reads its page for a preview, and nothing outside answers in a capture.
			{ fill: ["input[name='link-url']", "{fixture}/article?group={viewport}"] },
			{ fill: ["input[name='link-title']", "Reference {viewport}"] },
			{ click: "button:text-is('Add link')" },
			{ waitFor: "[data-canvas-layer] > [data-bid].shadow-selected >> text=Reference {viewport}" },
			{ click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='note']" },
			// A new note opens to be written in, in a window over the board: it gets a title and is put away again.
			{ waitFor: "[data-expand-pane] .ProseMirror" },
			{ fill: ["[data-expand-pane] .ProseMirror", "Scratch {viewport}"] },
			{ press: "Escape" },
			{ gone: "[data-expand-pane]" },
			{ waitFor: "[data-canvas-layer] > [data-bid].shadow-selected .paper-doc" },
			{ shiftClick: "[data-canvas-layer] > [data-bid] >> text=Reference {viewport}" },
			{ press: "Control+g" },
		],
	},
	{
		id: "workspace-save",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='dialog'][aria-label='Save to history'] input",
		needsStack: true,
		as: "alex",
		// A new note is an unsaved change; the footer's "1 unsaved" opens the save.
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='note']" }, { click: "[data-footer-unsaved]" }],
	},
	{
		id: "container-terminal",
		path: "/:org/w/:workspace/terminal?project=:container",
		waitFor: "[data-panel='terminal'] .xterm-rows",
		needsStack: true,
		as: "alex",
	},

	// Containers. `:container` is the seeded "Bulk select for assets" (a drafted spec, one worktree). The last two start the
	// agent on it, so they come after the shots of the draft; "working" may already show the finished plan (the scripted agent is quick).
	{ id: "container-draft", path: "/:org/w/:workspace/c/:container?tab=spec", waitFor: "[data-spec-pane] [data-spec-editor] .paper-doc h1", needsStack: true, as: "alex" },
	// Someone else's project: its chat is Alex's, shown live; Hannah's own is the "You" tab beside it.
	{
		id: "container-chat-tabs",
		path: "/:org/w/:workspace/c/:container?tab=spec",
		waitFor: "[data-sidebar='right'] [data-chat-tabs] [aria-selected='true']:not([data-chat-tab-mine])",
		needsStack: true,
		as: "hannah",
		steps: [{ waitFor: "[data-spec-pane] [data-spec-editor] .paper-doc h1" }, ...PROJECT_CHAT],
	},
	// Someone else's chat: a note takes the composer's place, with Summarize and continue in a new chat.
	{
		id: "container-chat-owner-note",
		path: "/:org/w/:workspace/c/:container?tab=spec",
		waitFor: "[data-sidebar='right'] [data-chat-owner-note]",
		needsStack: true,
		as: "hannah",
		steps: [{ waitFor: "[data-spec-pane] [data-spec-editor] .paper-doc h1" }, ...PROJECT_CHAT],
	},
	// Only Alex writes in his chat: "Start my own chat from this one" asks first, then starts a chat of Hannah's own that quotes Alex's.
	{
		id: "container-chat-fork",
		path: "/:org/w/:workspace/c/:container?tab=spec",
		waitFor: "[data-sidebar='right'] [data-chat-fork]",
		needsStack: true,
		as: "hannah",
		steps: [
			{ waitFor: "[data-spec-pane] [data-spec-editor] .paper-doc h1" },
			...PROJECT_CHAT,
			{ click: "[data-sidebar='right'] [data-chat-more] button" }, { click: "[role='menu'][aria-label='Chat actions'] >> text=Start my own chat from this one" },
		],
	},
	{
		// The spec pointing at the canvas beside it: a note and a link as cards, the repository as a mention in a line of text.
		id: "container-spec-references",
		path: "/:org/w/:workspace/c/:container?open=spec",
		waitFor: "[data-spec-editor] p [data-reference='repo']",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-spec-pane] [data-spec-editor] .paper-doc h1" },
			{ hover: "[data-spec-editor] .paper-doc > p" },
			{ click: "[data-spec-editor] [data-block-handle]" },
			{ click: "[role='menu'] >> text=Reference a block below…" },
			{ click: "[data-reference-option='Support thread #4471']" },
			{ waitFor: "[data-spec-editor] [data-reference='link']" },
			{ hover: "[data-spec-editor] .paper-doc > p" },
			{ click: "[data-spec-editor] [data-block-handle]" },
			{ click: "[role='menu'] >> text=Reference a block below…" },
			{ click: "[data-reference-option='Bulk select in the asset library']" },
			{ waitFor: "[data-spec-editor] [data-reference='block']" },
			{ hover: "[data-spec-editor] .paper-doc > p" },
			{ click: "[data-spec-editor] [data-block-handle]" },
			{ click: "[role='menu'] >> text=Mention a repository below…" },
			{ click: "[data-reference-option='northport/atlas']" },
		],
	},
	{
		// The picker that "Reference a block…" opens, from the handle's menu.
		id: "container-spec-reference-picker",
		path: "/:org/w/:workspace/c/:container?open=spec",
		waitFor: "[data-reference-menu='block'] [role='option']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-spec-pane] [data-spec-editor] .paper-doc h1" }, { hover: "[data-spec-editor] .paper-doc > p" }, { click: "[data-spec-editor] [data-block-handle]" }, { click: "[role='menu'] >> text=Reference a block below…" }],
	},
	// A Markdown file opens as its preview: "Source" shows it in the editor.
	{ id: "container-files", path: "/:org/w/:workspace/c/:container?tab=files", waitFor: "[data-file-workbench] [data-code-editor][data-ready='true'] .view-line", needsStack: true, as: "alex", steps: [{ click: "[data-file-workbench] [data-view='raw']" }] },
	{ id: "container-git", path: "/:org/w/:workspace/c/:container?tab=changes", waitFor: "[data-git-view] [data-worktree] [role='listbox']", needsStack: true, as: "alex", only: "desktop" },
	{
		id: "container-working",
		path: "/:org/w/:workspace/c/:container",
		waitFor: "[data-view='container']:is([data-container-status='ready'], [data-container-status='done']) [data-spec-actions] :is([data-working-bar], [data-done-bar])",
		needsStack: true,
		as: "alex",
		// "Start work" on a draft; "Continue working" once an earlier shot has finished it.
		steps: [{ waitFor: "[data-spec-actions] button:text-is('Start work'), [data-spec-actions] button:has-text('Continue working')" }, { click: "[data-spec-actions] button:text-is('Start work'), [data-spec-actions] button:has-text('Continue working')" }],
	},
	// "Take a screenshot" sits over the project's context, on its Context tab.
	{ id: "container-screenshot", path: "/:org/w/:workspace/c/:container?tab=context", waitFor: "input[name='screenshot-url']", needsStack: true, as: "alex", steps: [{ click: "[data-project-context-tab] [data-attached-screenshot]" }] },
	// A started project's Overview after "Take a screenshot…": the picture shows under Screenshots.
	{
		id: "container-screenshots",
		path: "/:org/w/:workspace/c/:container",
		waitFor: "[data-project-card='screenshots'] [data-project-screenshot] img",
		needsStack: true,
		as: "alex",
		only: "desktop",
		steps: [
			{ waitFor: "[data-view='container'][data-project-form='project'] [data-project-header]" },
			{ click: "[data-project-header] [aria-label='More']" },
			{ click: "[role='menuitem'] >> text=Take a screenshot…" },
			{ fill: ["input[name='screenshot-url']", "{fixture}/article"] },
			{ click: "button:text-is('Capture page')" },
			{ waitFor: "[data-project-card='screenshots'] [data-project-screenshot] img", long: true },
			// The form stays open over the page when the capture came with warnings.
			{ press: "Escape" },
			{ hover: "[data-project-card='screenshots'] [data-project-screenshot]" },
		],
	},
	{ id: "container-done", path: "/:org/w/:workspace/c/:container", waitFor: "[data-view='container'][data-container-status='done'] [data-spec-actions] >> text=Push branch", needsStack: true, as: "alex" },
	{ id: "container-git-done", path: "/:org/w/:workspace/c/:container?tab=changes", waitFor: "[data-worktree] [role='listbox'] [role='option'] >> nth=1", needsStack: true, as: "alex", only: "desktop" },
	{
		id: "container-local-edit",
		// The context is a tab of its own now ("All context"), and its button says "Send back".
		path: "/:org/w/:workspace/c/:container?tab=context",
		waitFor: "[data-local-edits] >> text=Send back",
		needsStack: true,
		as: "alex",
		// Typing into a note linked from a board makes it a local edit: the Context section says so and offers to send it back.
		steps: [
			{ waitFor: "[data-project-section='context'] [data-context-block][data-context-kind='note']" },
			{ click: "[data-project-section='context'] [data-context-block][data-context-kind='note'] [data-attachment-open] >> nth=0" },
			{ fill: ["[data-expand-pane] .paper-doc[contenteditable='true']", "Bulk select in the asset library, v2"] },
			{ click: "[data-expand-pane] [aria-label='Close (Esc)']" },
		],
	},
	// The end of a project's flow. Each of these starts its own project without a repository from the whole canvas, lets the
	// scripted agent draft and finish it, and looks at one part of what follows. Kept last: the projects stay in the sidebar.
	// They start on the canvas: the workspace's bare address is Home now, which has no board to ask on. The done bar sits
	// in the project's header: its one button is `data-next-action`, the rest (and "Start a new project…") under "More next steps".
	{ id: "project-done-no-repo", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-done-bar='no-repo'] [data-next-action='close']", needsStack: true, as: "alex", steps: finishedWithoutRepo("Research notes") },
	{
		id: "project-take-files",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-dialog='take-files'] [data-take-list] [data-take-entry]",
		needsStack: true,
		as: "alex",
		steps: [...finishedWithoutRepo("Interview summary"), { click: "[aria-label='More next steps']:visible" }, { click: "[data-next-others] [data-next-action='take-files'] button" }],
	},
	{
		id: "project-close-dialog",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='dialog'] >> text=Close project \"",
		needsStack: true,
		as: "alex",
		steps: [...finishedWithoutRepo("Pricing survey"), { click: "[data-done-bar] [data-next-action='close'] button" }],
	},
	{
		// A finished project starts the next one: "Start a new project…" under its done bar, Home's composer with what it linked.
		id: "project-done-new-project",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-view='home'] [data-composer='start'] [data-composer-spec-first='on']",
		needsStack: true,
		as: "alex",
		steps: [...finishedWithoutRepo("Churn study"), { click: "[aria-label='More next steps']:visible" }, { click: "[data-done-new-project]" }],
	},
	{
		// An agent reply that offers to send the request to the Yard team, to set up storage, and an integration Yard lacks.
		id: "workspace-chat-actions",
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-sidebar='right'][data-chat-status='idle'] [data-chat-action-kind='feedback'] input",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{
				fill: [
					"[data-sidebar='right'] textarea >> nth=-1",
					'@@say Yard cannot make videos yet, and backups need storage.\n@@say ```json chat-actions\n@@say [{"kind":"feedback","title":"Generate videos with Luma","summary":"A teaser video made from the canvas sketches."},{"kind":"connect","target":"storage","label":"Set up storage"},{"kind":"connect","target":"integration","integration":"luma","label":"Connect Luma"}]\n@@say ```',
				],
			},
			// The composer's field and Send are the last ones: a reply's suggestion form has its own (the mobile capture finds the desktop's).
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='running']" },
			{ waitFor: "[data-sidebar='right'] [data-chat-action-kind='feedback']" },
		],
	},
	// Closed: the project is under "Done" on the Projects page, folded until it is opened.
	{
		id: "workspace-closed-section",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-view='projects'] [data-closed-section='open'] ~ * [data-closed-row], [data-view='projects'] [data-closed-row]",
		needsStack: true,
		as: "alex",
		steps: [...closedWithoutRepo("Launch checklist"), ...TO_PROJECTS, { click: "[data-closed-section='folded']" }],
	},
	// A finished project, opened from "Done" on the Projects page: its sections read-only, from the archive, with Reopen in its header.
	{
		id: "project-closed",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-container-state='closed'] [data-spec-summary-title]",
		needsStack: true,
		as: "alex",
		steps: [...closedWithoutRepo("Onboarding copy"), ...TO_PROJECTS, { click: "[data-closed-section='folded']" }, { click: "[data-closed-row]:visible >> nth=0 >> button >> nth=0" }, { waitFor: "[data-project-header] button:has-text('Reopen')" }],
	},

	// The top bar's one switcher: the organisations at the left, their workspaces at the right; a phone's is a sheet.
	{
		id: "workspace-nav-workspaces",
		path: "/:org/w/:workspace",
		waitFor: "[data-nav-panel='context'] [data-nav-item]",
		needsStack: true,
		as: "alex",
		// The workspace opens on Home; a phone's switcher is at the top of the drawer.
		steps: [{ waitFor: "[data-view='home']" }, { clickIfVisible: "[data-sidebar-open]" }, { click: "[data-context-switcher]:visible" }],
	},
	// The account: you, the organisation and your role there, your settings and the theme.
	{ id: "workspace-account", path: "/:org/w/:workspace", waitFor: "[data-account-panel] [data-account-who]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-view='home']" }, { clickIfVisible: "[data-sidebar-open]" }, { click: "[data-account-menu]:visible" }] },
	// Who is here: on a phone a pill that opens a sheet with Invite at its foot.
	// Obsolete on a phone: the layout shows the presence pill only off a phone (`!viewport.phone`), so there is no sheet.
	{ id: "workspace-presence", only: "desktop", path: "/:org/w/:workspace", waitFor: "[data-presence-sheet]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-bid]" }, { click: "[data-presence]" }] },
	// A project's row with the pointer on it: its quick actions (start or stop, close, the menu).
	{
		id: "workspace-sidebar-row-actions",
		only: "desktop",
		path: "/:org/w/:workspace/projects",
		waitFor: "[data-container-row] [data-row-actions]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-view='projects'] [data-container-row]" }, { hover: "[data-container-row] >> nth=0" }],
	},
	// The terminal's right-click menu: Copy, Paste, Select all, Clear.
	{
		id: "workspace-terminal-menu",
		only: "desktop",
		path: "/:org/w/:workspace/terminal",
		waitFor: "[role='menu'][aria-label='Terminal']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-terminal='workspace'] .xterm-rows" }, { rightClick: "[data-terminal='workspace']" }],
	},
	// An agent reply that hands work to a project: the Write spec card under it.
	{
		id: "workspace-chat-spec-action",
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-sidebar='right'][data-chat-status='idle'] [data-chat-action-kind='spec'] [data-chat-action='create']",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", '@@say That needs a project: the clone under repos/ is read-only.\n@@say ```json chat-actions\n@@say [{"kind":"spec","title":"Add the Yard logo to assets/","instructions":"Create assets/ at the root of atlas and add the logo files from the attachments.","repos":["atlas"],"files":["uploads/yard-logo.png","uploads/yard-mark.svg"]}]\n@@say ```'] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='running']" },
			{ waitFor: "[data-sidebar='right'] [data-chat-action-kind='spec']" },
		],
	},
	// "Write spec…" on that card: the work composer, with the agent's instructions, its repository and its files.
	{
		id: "workspace-chat-spec-dialog",
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-composer='start'] [data-composer-chip]",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", '@@say That needs a project: the clone under repos/ is read-only.\n@@say ```json chat-actions\n@@say [{"kind":"spec","title":"Add the Yard logo to assets/","instructions":"Create assets/ at the root of atlas and add the logo files from the attachments.","repos":["atlas"],"files":["uploads/yard-logo.png","uploads/yard-mark.svg"]}]\n@@say ```'] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='running']" },
			{ waitFor: "[data-sidebar='right'][data-chat-status='idle'] [data-chat-action-kind='spec'] [data-chat-action='create']" },
			{ click: "[data-sidebar='right'] [data-chat-action-kind='spec'] [data-chat-action='create'] >> nth=-1" },
		],
	},
	// A selection on a board: the request field takes it as its context (`workspace-board-request`), and "More" over it holds
	// Pin to the sidebar, Frame, Show on sheet and Draft monitors.
	{
		id: "workspace-selection-bar",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[role='menu'] [data-bulk-action='pin-nav']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { clickIfVisible: "[data-board-view='canvas'][aria-checked='false']" }, { click: "[data-canvas-layer] > [data-bid]:has(.paper-doc)" }, { click: "[data-selection-more]:visible >> nth=0" }],
	},
	// A spec block, from "Add": it opens in its panel along the right of the board, where the blocks it is about are linked.
	{
		id: "workspace-spec-open",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-spec-panel] [data-spec-editor] .ProseMirror",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { clickIfVisible: "[data-board-view='canvas'][aria-checked='false']" }, { click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='spec']" }],
	},
	// The spec block on the board, once its panel is closed: the title, the counts and "Write spec".
	{
		id: "workspace-spec-block",
		only: "desktop",
		path: "/:org/w/:workspace",
		waitFor: "[data-canvas-layer] [data-spec-block] [data-spec-footer]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='spec']" }, { waitFor: "[data-spec-panel] [data-spec-editor] .ProseMirror" }, { fill: ["[data-spec-panel] [data-spec-editor] .ProseMirror", "Add bulk select to the asset library"] }, { waitFor: "[data-canvas-layer] [data-spec-block] [data-spec-title]" }, { click: "[data-spec-close]" }],
	},
	// "Add" on a board: one menu of tiles, each with a sentence on what it is.
	{
		id: "workspace-add-menu",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-add-menu] [data-add-tile='spec']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[aria-label='Canvas tools'] [data-tool='add']" }],
	},
	// The Automation switches at the end of General. Turning pull requests on turns pushing on with it.
	{
		id: "workspace-settings-automation",
		path: "/:org/w/:workspace?settings=general",
		waitFor: "[data-dialog='workspace-settings'] [data-automation] [role='switch'][aria-checked='true'] >> nth=1",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-dialog='workspace-settings'] [data-automation]" }, { click: "[data-automation] [role='switch'] >> nth=2" }],
	},
	// The Apps tab. The stack has no runner with hosting, so the apps routes are answered with the demo data of /design-system.
	{ id: "design-system-apps", path: "/design-system?c=DbTableView", waitFor: "[data-component='DbTableView'] [data-db-rows]" },
	{ id: "apps-empty", path: "/:org/w/:workspace/c/:container?tab=apps", waitFor: "[data-apps-view] [data-apps-empty]", needsStack: true, as: "alex", mocks: APPS_MOCKS(DEMO_PROJECT_APPS_EMPTY) },
	{ id: "apps-running", path: "/:org/w/:workspace/c/:container?tab=apps", waitFor: "[data-apps-view] [data-app-row='atlas/db']", needsStack: true, as: "alex", mocks: APPS_MOCKS(DEMO_PROJECT_APPS) },
	{
		id: "apps-logs",
		path: "/:org/w/:workspace/c/:container?tab=apps",
		waitFor: "[data-apps-drawer='logs'] [data-log-view][data-log-lines='20']",
		needsStack: true,
		as: "alex",
		mocks: APPS_MOCKS(DEMO_PROJECT_APPS),
		steps: [{ click: "[data-app-row='atlas/web'] button:text-is('Logs')" }],
	},
	{
		id: "apps-data",
		path: "/:org/w/:workspace/c/:container?tab=apps",
		waitFor: "[data-apps-drawer='data'] [data-db-rows='8']",
		needsStack: true,
		as: "alex",
		mocks: APPS_MOCKS(DEMO_PROJECT_APPS),
		steps: [{ click: "[data-app-row='atlas/db'] button:text-is('Browse data')" }],
	},
	{
		id: "apps-env",
		path: "/:org/w/:workspace/c/:container?tab=apps",
		waitFor: "[data-apps-drawer='env'] [data-env-editor]",
		needsStack: true,
		as: "alex",
		mocks: APPS_MOCKS(DEMO_PROJECT_APPS),
		steps: [{ waitFor: "[data-app-row]" }, { click: "[data-apps-view] button:text-is('Env')" }],
	},
	// The Ports view: the ports the project's box listens on, and one shown in the frame (docs/previews.md). The stack's box runs no server, so the ports are answered here.
	{ id: "ports-view", path: "/:org/w/:workspace/c/:container?tab=apps", waitFor: "[data-preview-view] [data-preview-port='5173']", needsStack: true, as: "alex", mocks: PREVIEW_MOCKS(demoPreviewPorts()) },
	{ id: "ports-empty", path: "/:org/w/:workspace/c/:container?tab=apps", waitFor: "[data-preview-view] [data-preview-empty='none']", needsStack: true, as: "alex", mocks: PREVIEW_MOCKS([]) },
	// Publishing a port (docs/previews.md, Publishing a port): two published (Public and Team) with their address and Unpublish, the dialog, and the dialog without a hosting runner.
	{ id: "ports-published", path: "/:org/w/:workspace/c/:container?tab=apps", waitFor: "[data-preview-view] [data-preview-address='bulk-select-5173.preview.northport.dev']", needsStack: true, as: "alex", mocks: PREVIEW_MOCKS(demoPreviewPorts(true)) },
	{ id: "publish-dialog", path: "/:org/w/:workspace/c/:container?tab=apps", waitFor: "[data-preview-view] [data-preview-publish='5173']", needsStack: true, as: "alex", mocks: PREVIEW_MOCKS(demoPreviewPorts()), steps: [{ click: "[data-preview-publish='5173']" }, { waitFor: "[data-publish-dialog='5173'] [data-publish-runner]" }] },
	{ id: "publish-no-hosting", path: "/:org/w/:workspace/c/:container?tab=apps", waitFor: "[data-preview-view] [data-preview-publish='5173']", needsStack: true, as: "alex", mocks: PREVIEW_MOCKS(demoPreviewPorts(), demoNoHosting()), steps: [{ click: "[data-preview-publish='5173']" }, { waitFor: "[data-publish-dialog='5173'] [data-publish-blocked]" }] },
	{
		id: "ports-frame",
		// A phone has no room for a frame beside the ports: "Show here" is hidden there and a port opens in a tab.
		only: "desktop",
		path: "/:org/w/:workspace/c/:container?tab=apps",
		waitFor: "[data-preview-frame='5173'] iframe",
		needsStack: true,
		as: "alex",
		mocks: PREVIEW_MOCKS(demoPreviewPorts()),
		steps: [{ click: "[data-preview-show='5173']" }],
	},
	// A project's Git tab with its worktree collapsed from the chevron before the repository's name.
	{
		id: "workspace-git-collapsed",
		// No worktree folds any more: the Git tab has no chevron, `data-collapsed` or `data-git-summary` (commits and files are a "Show commits and files" list).
		only: "desktop",
		path: "/:org/w/:workspace/c/:container?tab=changes",
		waitFor: "[data-worktree][data-collapsed='true'] [data-git-summary]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-git-view] [data-worktree] [role='listbox']" }, { click: "[data-worktree] button[aria-expanded='true'] >> nth=0" }],
	},
	// The chat's usage ring with its details open: plan windows with their reset times, and the conversation's tokens.
	// The merge queue on the Projects page, unfolded: Done projects in the order it merges them, the failed one last (stand-in container list: the stack seeds one draft).
	{ id: "workspace-merge-queue", path: "/:org/w/:workspace/projects", waitFor: "[data-view='projects'] [data-container-row][data-merge-queue-state='resolving']", needsStack: true, as: "alex", mocks: QUEUE_MOCKS, steps: [{ waitFor: "[data-view='projects'] [data-merge-queue-list] [data-merge-queue-item]" }] },
	// Paused: the strip over the queue offers Resume, and every queued row says the queue is paused.
	{ id: "workspace-merge-queue-paused", path: "/:org/w/:workspace/projects", waitFor: "[data-view='projects'] [data-merge-queue-strip='paused']", needsStack: true, as: "alex", mocks: QUEUE_PAUSED_MOCKS, steps: [{ waitFor: "[data-view='projects'] [data-merge-queue-list] [data-merge-queue-item]" }] },
	// The sidebar's "Merge queue 3" link under the projects (the failed one is listed on the page, not counted).
	{ id: "workspace-merge-queue-sidebar", path: "/:org/w/:workspace/projects", waitFor: "[data-sidebar='left'] [data-place-list-link='merge-queue']", needsStack: true, as: "alex", mocks: QUEUE_MOCKS, steps: [SIDEBAR_OPEN, { clickIfVisible: "[data-sidebar-open]" }, { waitFor: "[data-sidebar='left'] [data-place-list-link='merge-queue']:visible" }] },
	// ⌘/Ctrl-click picks rows: the bar under the projects queues the Done ones and says how many are left out.
	{ id: "workspace-merge-queue-selection", path: "/:org/w/:workspace/projects", waitFor: "[data-view='projects'] [data-selection-bar]", needsStack: true, as: "alex", mocks: QUEUE_MOCKS, steps: QUEUE_PICK },
	// "Queue for merge": the order, the merge method, "Close projects after merging", and whether the queue waits for CI.
	{ id: "workspace-merge-queue-confirm", path: "/:org/w/:workspace/projects", waitFor: "[data-queue-dialog]", needsStack: true, as: "alex", mocks: QUEUE_MOCKS, steps: [...QUEUE_PICK, { click: "[data-queue-selected]" }] },
	// A project's own limits, as a chat's Resources button opens them: /dev/shm beside CPU and memory, and the Projects list with the override open.
	{ id: "workspace-settings-resources-project", path: "/:org/w/:workspace?settings=resources&project=:container", waitFor: "[data-dialog='workspace-settings'] [data-project-limits-form]", needsStack: true, as: "alex" },

	// ── A phone: the frame's drawer, sheets and menus, a project's header and the organization's workspaces ──
	{ id: "workspace-projects-drawer-mobile", only: "mobile", path: "/:org/w/:workspace", waitFor: "[data-view='projects'] [data-container-row]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-view='home']" }, ...TO_PROJECTS] },
	{ id: "workspace-boards-mobile", only: "mobile", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-projects-drawer] [data-nav-kind-section]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-bid]" }, { click: "[data-sidebar-open]" }] },
	{ id: "workspace-chat-sheet-mobile", only: "mobile", path: "/:org/w/:workspace/everything", waitFor: "[data-chat-sheet] textarea:not([disabled])", needsStack: true, as: "alex", steps: [...NEW_SHEET, { click: "[data-chat-bar-phone] [data-chat-bar] button" }] },
	{ id: "container-header-mobile", only: "mobile", path: "/:org/w/:workspace/c/:container", waitFor: "[data-project-header] [data-project-title]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-project-page]" }] },
	// The workspaces are one list on every screen now (no cards layout).
	{ id: "org-workspaces-mobile", only: "mobile", path: "/:org", waitFor: "[data-workspace-grid] [data-workspace]", needsStack: true, as: "alex" },
	// The pricing page: Yard is free during the beta.
	{ id: "pricing", path: "/pricing", waitFor: "[data-page='pricing'] [data-sizing-table]" },
	{ id: "design-system-monitors", path: "/design-system?c=FlowBlock", waitFor: "[data-component='FlowBlock'] [data-flow-pipeline]" },
	{ id: "monitors-empty", path: "/:org/w/:workspace/monitors", waitFor: "[data-view='monitors'] [data-monitors-list] [data-monitors-state='empty']", needsStack: true, as: "alex" },
	{ id: "monitors-alerts", path: "/:org/w/:workspace/monitors?section=alerts", waitFor: "[data-view='monitors'] [data-monitors-group='alerts'][data-open='true'] [data-monitors-alerts]", needsStack: true, as: "alex" },
	// Drafts on boards, the workspace merge and linked files: the Draft monitors dialog on the Monitors page, and the catalogue's samples of the draft blocks, "Needs you", the changed-files notice, the outputs list and the rows of the Monitors list.
	{ id: "monitors-draft-dialog", path: "/:org/w/:workspace/monitors", waitFor: "[data-draft-monitors-dialog] [data-draft-repo]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-view='monitors'] [data-monitors-list]" }, { click: "[data-view='monitors'] [data-add-check] button" }, { click: "[data-add-check-way='repository']" }] },
	// "New monitor" on the Monitors page: the ways a check is written without the agent.
	{ id: "monitors-new-menu", path: "/:org/w/:workspace/monitors", waitFor: "[data-add-check-way='hand']", needsStack: true, as: "alex", steps: [{ waitFor: "[data-view='monitors'] [data-monitors-list]" }, { click: "[data-view='monitors'] [data-add-check] button" }] },
	{ id: "design-system-monitor-drafts", path: "/design-system?c=FlowBlock&state=draft%20needs%20values", waitFor: "[data-component='FlowBlock'] [data-flow-block][data-draft] [data-draft-footer]" },
	{ id: "design-system-needs-you", path: "/design-system?c=NeedsYou", waitFor: "[data-component='NeedsYou'] [data-needs-you]", steps: [{ hover: "[data-component='NeedsYou'][data-theme-copy='light']" }] },
	{ id: "design-system-changed-files", path: "/design-system?c=ChangedFilesNotice", waitFor: "[data-component='ChangedFilesNotice'] [data-changed-list]", steps: [{ hover: "[data-component='ChangedFilesNotice'][data-theme-copy='light']" }] },
	{ id: "design-system-monitor-outputs", path: "/design-system?c=MonitorOutputs", waitFor: "[data-component='MonitorOutputs'] [data-outputs-merge]", steps: [{ hover: "[data-component='MonitorOutputs'][data-theme-copy='light']" }] },
	{ id: "design-system-monitor-rows", path: "/design-system?c=MonitorRow", waitFor: "[data-component='MonitorRow'] [data-monitor-row]", steps: [{ hover: "[data-component='MonitorRow'][data-theme-copy='light']" }] },
	// Stats on boards and Quick start (docs/public/features/stats.md): each state of a stat block is in the catalogue; here the form
	// that adds one, a stat right after "Ask" (working), and the guide a new workspace opens on.
	{ id: "design-system-stats", path: "/design-system?c=StatBlock", waitFor: "[data-component='StatBlock'] [data-stat-block], #StatBlock [data-stat-block]" },
	// One component per page now: the change log here; the block's screens are its own `?c=PrototypeBlock` story.
	{ id: "design-system-prototypes", path: "/design-system?c=PrototypeChangeLog", waitFor: "[data-component='PrototypeChangeLog'] [data-change-log]" },
	{ id: "workspace-add-stat", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-add-stat] [data-stat-form]", needsStack: true, as: "alex", mocks: STAT_MOCKS, steps: [{ waitFor: "[data-bid]" }, { click: "[aria-label='Canvas tools'] [data-tool='add']" }, { click: "[data-add-menu] [data-add='stat']" }, { waitFor: "[data-add-stat] [data-stat-form-source]" }, { fill: ["[data-add-stat] textarea", "How much storage does each plan use?"] }] },
	// The guide's old address: it lands on Home, where the guide is now.
	{ id: "workspace-quick-start", path: "/:org/w/:workspace", waitFor: "[data-view='home'] h1", needsStack: true, as: "alex" },
	// The project page (docs/public/features/projects-and-specs.md): the project sections in the catalogue. The page itself is
	// `container-context` (review), `container-working`, `container-done`; a finished one is `project-closed`.
	{ id: "design-system-project-sections", path: "/design-system?c=ProjectSections&state=done", waitFor: "[data-component='ProjectSections'] [data-project-sections] [data-next-action='merge-close']", steps: [{ hover: "[data-component='ProjectSections'][data-theme-copy='light']" }] },
	// The databases stats ask, on the Monitors page (the old Insights address opens the section): name, address, how many stats use each.
	{ id: "monitors-databases", path: "/:org/w/:workspace/monitors?section=insights", waitFor: "[data-view='insights'] h1", needsStack: true, as: "alex", mocks: STAT_MOCKS },
	// "Change icon" in a board's menu: the picker open under the row, the board's own icon marked.
	// The simpler workspace: one sidebar of places, and a page for each. The tabs of a board are along its top.
	{ id: "workspace-home", path: "/:org/w/:workspace", waitFor: "[data-view='home'] h1", needsStack: true, as: "alex", home: true },
	// The sidebar's two lists, Projects and Resources, and a phone's drawer.
	{ id: "workspace-sidebar-work", only: "desktop", path: "/:org/w/:workspace/projects", waitFor: "[data-place-list='work'] [data-nav-kind-section]", needsStack: true, as: "alex" },
	{ id: "workspace-sidebar-library", only: "desktop", path: "/:org/w/:workspace", waitFor: "[data-place-list='library'] [data-nav-kind-section='docs']", needsStack: true, as: "alex", steps: [{ click: "[data-sidebar='left'] [data-place-list-chip='docs']" }] },
	// The drawer's panes (`data-sidebar-panes`) are gone: it is one list now, with Projects among its sections.
	{ id: "workspace-sidebar-drawer-phone", only: "mobile", path: "/:org/w/:workspace", waitFor: "[data-projects-drawer] [data-nav-kind-section='active']", needsStack: true, as: "alex", steps: [{ click: "[data-sidebar-open]" }] },
	{ id: "workspace-projects", path: "/:org/w/:workspace/projects", waitFor: "[data-view='projects'] [data-projects-list]", needsStack: true, as: "alex" },
	{ id: "workspace-insights", path: "/:org/w/:workspace/insights", waitFor: "[data-view='insights'] h1", needsStack: true, as: "alex" },
	{ id: "workspace-apps", path: "/:org/w/:workspace/apps", waitFor: "[data-view='apps'] h1", needsStack: true, as: "alex" },
	{ id: "workspace-settings-repositories", path: "/:org/w/:workspace/projects?settings=repositories", waitFor: "[data-settings-panel='repositories'] [data-repositories], [data-settings-panel='repositories'] [data-repositories-empty]", needsStack: true, as: "alex" },
	// Getting started, one of each: the guide Home shows while it is open, in the catalogue (a member's, then a viewer's with the runner offline).
	{ id: "design-system-first-run", path: "/design-system?c=FirstRun", waitFor: "[data-first-run-row='repos']" },
	{ id: "design-system-boardcard", path: "/design-system?c=BoardCard", waitFor: "[data-board-card]" },
	{ id: "design-system-boardcolumn", path: "/design-system?c=BoardColumn", waitFor: "[data-board-column]" },
	{ id: "design-system-reportpanel", path: "/design-system?c=ReportPanel", waitFor: "[data-report-panel]" },
		// The request field: on Home with the sidebar's pins as context, on a board with the selection, and "Edit context".
	{ id: "workspace-home-sidebar", path: "/:org/w/:workspace", waitFor: "[data-workspace-nav='open'] [data-sidebar-foot]", needsStack: true, as: "alex", steps: [SIDEBAR_OPEN], only: "desktop" },
	// On a phone the selection's bar keeps the field closed: "Ask for something" is under its More.
	{ id: "workspace-board-request", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-board-request] [data-composer]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-bid]" }, { click: "[data-bid] >> nth=0" }, { waitFor: "[data-board-request]" }, { unless: ["[data-board-request] [data-composer]", [{ clickOr: ["[data-request-open]:visible", "[data-selection-more]:visible", "[role='menuitem']:has-text('Ask for something')"] }]] }] },
	// Home's composer adds context from its Add menu: the one context dialog, at its Blocks (the blocks-only picker is a project's).
	{
		id: "workspace-context-picker",
		path: "/:org/w/:workspace",
		waitFor: "[data-dialog='context-selector'] [data-pick-block]",
		needsStack: true,
		as: "alex",
		steps: [
			{ click: "[data-view='home'] [data-composer-attach]" },
			{ click: "[role='menu'] [role='menuitem']:has-text('Add context')" },
			{ click: "[data-dialog='context-selector'] nav[aria-label='Categories'] button:has-text('Blocks')" },
		],
	},
	{ id: "design-system-request-field", path: "/design-system?c=Composer", waitFor: "[data-component='Composer'] [data-composer]" },
	// Monitors for any address: the checks with a failing flow unfolded to its steps and the environment editor beside them (under them on a phone), "Written by hand" and the file import as dialogs, the drafts behind "Review drafts", and the editor with a secret and a variable being added.
	// The list as the prototype draws it: each check with its runs, its state, what the last run said and one next step.
	{ id: "monitors-checks", path: "/:org/w/:workspace/monitors", waitFor: "[data-view='monitors'] [data-flow-name='Sign in and create a workspace'] [data-check-result]:has-text('Step 3')", needsStack: true, as: "alex", mocks: DEMO_MONITORS_MOCKS, steps: [{ waitFor: "[data-view='monitors'] [data-cron-name='Nightly backup'] [data-monitor-status='Healthy']" }] },
	// The failing check unfolded to its steps, with the environment editor open beside the list.
	{ id: "monitors-checks-wide", path: "/:org/w/:workspace/monitors", waitFor: "[data-view='monitors'] [data-flow-name='Sign in and create a workspace'] [data-check-details] [data-step-row='3']", needsStack: true, as: "alex", only: "desktop", mocks: DEMO_MONITORS_MOCKS, steps: [{ store: ["yard:frame", JSON.stringify({ sidebarOpen: true })] }, { waitFor: "[data-view='monitors'] [data-flow-name='API is up'] [data-monitor-detail]:has-text('GET')" }, { click: "[data-view='monitors'] [data-flow-name='Sign in and create a workspace'] [data-check-toggle]" }, { click: "[data-view='monitors'] [data-environments-toggle] button" }, { waitFor: "[data-environment='production'] [data-env-needs='API_KEY']" }] },
	{ id: "monitors-by-hand", path: "/:org/w/:workspace/monitors", waitFor: "[data-monitor-dialog='hand'][data-hand-kind='health']", needsStack: true, as: "alex", mocks: DEMO_MONITORS_MOCKS, steps: [{ waitFor: "[data-view='monitors'] [data-checks]" }, { click: "[data-view='monitors'] [data-add-check] button" }, { click: "[data-add-check-way='hand']" }, { fill: ["[data-monitor-dialog='hand'] input >> nth=0", "Public site loads"] }, { fill: ["[data-monitor-dialog='hand'] input >> nth=1", "useyard.app"] }] },
	{ id: "monitors-from-file", path: "/:org/w/:workspace/monitors", waitFor: "[data-monitor-dialog='import'][data-import-format='openapi']", needsStack: true, as: "alex", mocks: DEMO_MONITORS_MOCKS, steps: [{ waitFor: "[data-view='monitors'] [data-checks]" }, { click: "[data-view='monitors'] [data-add-check] button" }, { click: "[data-add-check-way='openapi']" }] },
	{ id: "monitors-drafts", path: "/:org/w/:workspace/monitors", waitFor: "[data-view='monitors'][data-monitors-filter='drafts'] [data-monitors-group='drafts'] [data-drafts-tab]", needsStack: true, as: "alex", mocks: DEMO_MONITORS_MOCKS, steps: [{ click: "[data-view='monitors'] [data-drafts-banner] button" }] },
	{ id: "monitors-environment", path: "/:org/w/:workspace/monitors", waitFor: "[data-environment-editor] [data-environment='production'] [data-secret-state]", needsStack: true, as: "alex", mocks: DEMO_MONITORS_MOCKS, steps: [{ click: "[data-view='monitors'] [data-environments-toggle] button" }, { waitFor: "[data-environment='production'] [data-env-needs='API_KEY']" }, { fill: ["[data-environment-editor] [data-env-add] input[aria-label='New variable name']", "SIGNING_KEY"] }, { fill: ["[data-environment-editor] [data-env-add] input[aria-label='New variable value']", "whsec_demo"] }, { click: "[data-environment-editor] [data-env-add] [role='checkbox']" }, { hover: "[data-environment-editor] [data-environment-used]" }] },
	{ id: "design-system-check-rows", path: "/design-system?c=CheckRow&open=true", waitFor: "[data-component='CheckRow'] [data-check-row] [data-step-row]", steps: [{ hover: "[data-component='CheckRow'][data-theme-copy='light']" }] },
	// Insights with field access: the stats as cards (a funnel as bars on their side, a number, a table whose "Only people" columns carry a lock), nothing connected yet, a source with no stat, a stat's "more" menu with what the AI may read per column, and the Field access tab of the settings.
	{ id: "insights-stats", path: "/:org/w/:workspace/insights", waitFor: "[data-view='insights'] [data-insight-stat] [data-insight-column='email'][data-insight-locked]", needsStack: true, as: "alex", mocks: DEMO_INSIGHTS_MOCKS, steps: [{ waitFor: "[data-view='insights'] [data-insight-bars='horizontal']" }] },
	{ id: "insights-empty", path: "/:org/w/:workspace/insights", waitFor: "[data-view='insights'] [data-insights-empty='no-source']", needsStack: true, as: "alex" },
	{ id: "insights-no-stat", path: "/:org/w/:workspace/insights", waitFor: "[data-view='insights'] [data-insights-empty='no-stat']", needsStack: true, as: "alex", mocks: DEMO_INSIGHTS_NO_STAT_MOCKS },
	{ id: "insights-stat-menu", path: "/:org/w/:workspace/insights", waitFor: "[data-stat-menu] [data-column='email'][data-column-value='people']", needsStack: true, as: "alex", mocks: DEMO_INSIGHTS_MOCKS, steps: [{ click: "[data-insight-stat-title='Newest customers'] [data-insight-more] button" }] },
	{ id: "settings-field-access", path: "/:org/w/:workspace/insights?settings=field-access", waitFor: "[data-settings-panel='field-access'] [data-field-access-table='users'] [data-column='email']", needsStack: true, as: "alex", mocks: DEMO_INSIGHTS_MOCKS },
	// The catalogue's insights-cards demo is gone; the cards themselves are `insights-stats`.
	{ id: "design-system-field-access", path: "/design-system?c=ColumnAccessList", waitFor: "[data-component='ColumnAccessList'] [data-column-access], #ColumnAccessList [data-column-access]" },
	// A select inside a menu: picking "Only people" for a column keeps the stat's menu open and changes that row.
	{ id: "design-system-stat-menu", path: "/design-system?c=StatMenu", waitFor: "[data-stat-menu] [data-column='plan'][data-column-value='people']", steps: [{ click: "aside[aria-label='Controls'] button:text-is('Open menu')" }, { click: "[data-stat-menu] [data-column='plan'] [role='combobox']" }, { click: "[role='listbox'] [role='option']:has-text('Only people')" }] },
	// Apps under the runner's domain: the workspace's own apps of one repository with two domains (the chosen one another runner's, with the warning) and a project's preview; before the first app; "Add app" with its form over the JSON. The stack has no runner with hosting, so the routes are answered with demo data; `workspace-apps` above is the page as the stack really has it.
	{ id: "apps-page", path: "/:org/w/:workspace/apps", waitFor: "[data-view='apps'] [data-apps-proxied]", needsStack: true, as: "alex", mocks: APPS_PAGE_MOCKS(DEMO_WORKSPACE_APPS, DEMO_WORKSPACE_APPS_SETTINGS, 3), steps: [SIDEBAR_OPEN, { waitFor: "[data-view='apps'] [data-app-row='atlas/db']" }] },
	{ id: "apps-page-empty", path: "/:org/w/:workspace/apps", waitFor: "[data-view='apps'] [data-apps-empty]", needsStack: true, as: "alex", mocks: APPS_PAGE_MOCKS(DEMO_WORKSPACE_APPS_EMPTY, DEMO_WORKSPACE_APPS_EMPTY_SETTINGS, 0), steps: [{ waitFor: "[data-view='apps'] [data-domain-option='apps.example.com']" }] },
	{ id: "apps-page-add", path: "/:org/w/:workspace/apps", waitFor: "[data-dialog='app-config'] [data-app-form]", needsStack: true, as: "alex", mocks: APPS_PAGE_MOCKS(DEMO_WORKSPACE_APPS, DEMO_WORKSPACE_APPS_SETTINGS, 3), steps: [{ waitFor: "[data-view='apps'] [data-app-row='atlas/db']" }, { click: "[data-add-app] button" }] },
	// An app's settings opened from its "2 need a value": the Environment section, what needs attention first.
	{ id: "apps-page-env", path: "/:org/w/:workspace/apps", waitFor: "[data-dialog='app-config'] [data-app-config-env] [data-app-env-var='STRIPE_SECRET_KEY']", needsStack: true, as: "alex", mocks: APPS_PAGE_MOCKS(DEMO_WORKSPACE_APPS, DEMO_WORKSPACE_APPS_SETTINGS, 3), steps: [{ waitFor: "[data-view='apps'] [data-app-row='atlas/api']" }, { click: "[data-app-row='atlas/api'] [data-app-env-issues] button" }] },
	// The guide on Home, as a new workspace has it: a workspace is made from the organization's page and opens on Home, which
	// is "Getting started, one of each" until it is hidden (the seeded workspace has it hidden: `workspace-home` is Home after that).
	// Each shot makes a workspace of its own, so these are kept last.
	{
		id: "workspace-home-guide",
		path: "/:org",
		waitFor: "[data-view='home'] [data-first-run]",
		needsStack: true,
		as: "alex",
		home: true,
		steps: [
			{ waitFor: "[data-page='workspaces'] h1" },
			// The page's button is "New workspace"; the dialog's own is still "Create workspace".
			{ click: "[data-page='workspaces'] button:has-text('New workspace') >> nth=0" },
			{ fill: ["[data-dialog='new-workspace'] input[name='workspace-name']", "Docs site"] },
			{ click: "[data-dialog='new-workspace'] button:has-text('Create workspace')" },
			{ waitFor: "[data-view='home']" },
			{ gone: "[aria-live='polite'] > [role='status']" },
		],
	},
	// An investigation's tab: a block is selected on the board, "Investigate" in the request field asks the scripted agent,
	// and the tab it opens has the bar over the canvas ("Finished", with the three ways on), the blocks the agent posted and
	// its own chat as the canvas's box floating at the bottom right (a sheet on a phone) ending in the "Suggested next step" card.
	{
		id: "workspace-investigation",
		// An investigation now answers in a doc (work-draft.svelte.ts `#investigate` opens its doc): the canvas tab with its bar is gone.
		only: "desktop",
		path: "/:org/w/:workspace/canvases/main",
		waitFor: "[data-view='canvas'][data-investigation] [data-investigation-bar='finished'] [data-investigation-action='work']",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ clickIfVisible: "[data-board-view='canvas'][aria-checked='false']" },
			{ click: "[data-canvas-layer] > [data-bid]:has(.paper-doc)" },
			{ clickIfVisible: "[data-request-open]" },
			{ fill: ["[data-board-request] [data-composer-text]", "/investigate"] },
			{ press: "Enter" },
			{ fill: ["[data-board-request] [data-composer-text]", "Why is sign-in slow for large teams?"] },
			{ click: "[data-board-request] [data-composer-submit]" },
			// The scripted agent reads, posts its blocks and finishes: each of these is there within a few seconds of the last.
			{ waitFor: "[data-view='canvas'][data-investigation] [data-investigation-bar]" },
			{ waitFor: "[data-view='canvas'][data-investigation] [data-canvas-layer] > [data-bid]" },
			{ waitFor: "[data-investigation-bar='finished']" },
			{ gone: "[aria-live='polite'] > [role='status']" },
			// The pointer is still where "Investigate" was pressed: off the board's edge, so no tooltip is in the picture.
			{ hover: "[data-investigation-bar]" },
		],
	},
	// The Files page reading a file of a repository: the tree unfolded to it, the file read-only on the right.
	{ id: "workspace-files-repo", path: "/:org/w/:workspace/files?root=repo:atlas&path=README.md", waitFor: "[data-repo-file='atlas/README.md'] [data-file-preview][data-preview-state='ready']", needsStack: true, as: "alex" },
	// A workspace's Feedback page: the inbox with entries from every source (demo answers), as it is before anything is set up, and the form's dialog.
	{ id: "workspace-feedback", path: "/:org/w/:workspace/feedback", waitFor: "[data-view='feedback'] [data-feedback-entries='inbox'] [data-feedback-made]", needsStack: true, as: "alex", mocks: DEMO_FEEDBACK_MOCKS, steps: [{ click: "[data-feedback-states] [role='tab']:has-text('All')" }] },
	{ id: "workspace-feedback-empty", path: "/:org/w/:workspace/feedback", waitFor: "[data-view='feedback'][data-feedback-loaded='true'] [data-feedback-settings]", needsStack: true, as: "alex" },
	// An entry's Make menu (Prototype, Write spec, Start work) and its More menu (the other marks, Archive, Delete).
	{ id: "workspace-feedback-make", path: "/:org/w/:workspace/feedback", waitFor: "[role='menu'][aria-label^='Make from']", needsStack: true, as: "alex", mocks: DEMO_FEEDBACK_MOCKS, steps: [{ click: "[data-feedback-entry-id='fbe_demo1'] [data-feedback-make] button" }] },
	{ id: "workspace-feedback-more", path: "/:org/w/:workspace/feedback", waitFor: "[role='menu'][aria-label^='More for']", needsStack: true, as: "alex", mocks: DEMO_FEEDBACK_MOCKS, steps: [{ click: "[data-feedback-entry-id='fbe_demo1'] [data-feedback-actions] button[aria-label='More']" }] },
	// The Send feedback dialog from the footer: it opens on Feedback, then Idea and Problem.
	{ id: "workspace-feedback-send", only: "desktop", path: "/:org/w/:workspace/feedback", waitFor: "[data-dialog='feedback']", needsStack: true, as: "alex", mocks: DEMO_FEEDBACK_MOCKS, steps: [{ click: "[data-feedback-button] button" }] },
	// Feedback settings: where feedback comes from, the hosted form and the API.
	{ id: "workspace-feedback-settings", path: "/:org/w/:workspace/feedback", waitFor: "[data-feedback-dialog='settings'] [data-feedback-source-row='form']", needsStack: true, as: "alex", mocks: DEMO_FEEDBACK_MOCKS, steps: [{ click: "[data-feedback-settings] button" }] },
	// "Write spec" and "Prototype" on an entry: the work composer (the dock) with the entry's text and a Feedback chip.
	{ id: "workspace-feedback-spec", path: "/:org/w/:workspace/feedback", waitFor: "[data-composer='start']:has([data-composer-spec-first='on']) [data-composer-chip='feedback']", needsStack: true, as: "alex", mocks: DEMO_FEEDBACK_MOCKS, steps: [{ click: "[data-feedback-entry-id='fbe_demo1'] [data-feedback-make] button" }, { click: "[role='menu'] [role='menuitem']:has-text('Write spec')" }] },
	{ id: "workspace-feedback-prototype", path: "/:org/w/:workspace/feedback", waitFor: "[data-composer='start']:has([data-composer-mode-now='prototype']) [data-composer-chip='feedback']", needsStack: true, as: "alex", mocks: DEMO_FEEDBACK_MOCKS, steps: [{ click: "[data-feedback-entry-id='fbe_demo1'] [data-feedback-make] button" }, { click: "[role='menu'] [role='menuitem']:has-text('Prototype')" }] },
	// Two entries ticked: the selection bar under the list, and "Write spec" on it opens the work composer with both in one request.
	{ id: "workspace-feedback-selected", path: "/:org/w/:workspace/feedback", waitFor: "[data-feedback-selection-bar='2']", needsStack: true, as: "alex", mocks: DEMO_FEEDBACK_MOCKS, steps: [{ click: "[data-feedback-entry-id='fbe_demo1'] [role='checkbox']" }, { click: "[data-feedback-entry-id='fbe_demo2'] [role='checkbox']" }] },
	{ id: "workspace-feedback-selected-spec", path: "/:org/w/:workspace/feedback", waitFor: "[data-composer='start']:has([data-composer-spec-first='on']) [data-composer-chip='feedback']", needsStack: true, as: "alex", mocks: DEMO_FEEDBACK_MOCKS, steps: [{ click: "[data-feedback-entry-id='fbe_demo1'] [role='checkbox']" }, { click: "[data-feedback-entry-id='fbe_demo2'] [role='checkbox']" }, { click: "[data-feedback-selection-bar='2'] button:has-text('Write spec')" }] },
	{ id: "workspace-feedback-form", path: "/:org/w/:workspace/feedback", waitFor: "[data-feedback-dialog='form']", needsStack: true, as: "alex", steps: [{ click: "[data-feedback-settings] button" }, { click: "[data-feedback-edit-form] button" }] },
	// The org vault (decision 22): its fingerprint, the runner that holds it and one waiting for an admin (demo answer).
	{ id: "org-settings-vault", path: "/:org/settings/vault", waitFor: "[data-page='settings-vault'] [data-vault-pending]", needsStack: true, as: "alex", mocks: [{ path: "^/v1/orgs/[^/]+/vault$", method: "GET", body: DEMO_VAULT }] },
	// No online runner can share the key: why each runner has none, and Reset vault for an admin.
	{ id: "org-settings-vault-stuck", path: "/:org/settings/vault", waitFor: "[data-page='settings-vault'] [data-vault-unreachable]", needsStack: true, as: "alex", mocks: [{ path: "^/v1/orgs/[^/]+/vault$", method: "GET", body: DEMO_VAULT_STUCK }] },
	{ id: "org-settings-vault-reset", path: "/:org/settings/vault", waitFor: "[role='dialog']:has-text('Reset the vault?')", needsStack: true, as: "alex", mocks: [{ path: "^/v1/orgs/[^/]+/vault$", method: "GET", body: DEMO_VAULT_STUCK }], steps: [{ click: "[data-vault-unreachable] button:has-text('Reset vault')" }] },
	// The same org vault without a key yet: what an admin sees before any runner made it.
	{ id: "org-settings-vault-none", path: "/:org/settings/vault", waitFor: "[data-page='settings-vault'] button:has-text('Set up vault')", needsStack: true, as: "alex", mocks: [{ path: "^/v1/orgs/[^/]+/vault$", method: "GET", body: { vault: null, holders: [], pending: [], canManage: true } }] },
	// A file the agent made for the person to take away: the link to it is followed by a Download button.
	{
		id: "workspace-chat-file-download",
		path: "/:org/w/:workspace/everything",
		waitFor: "[data-sidebar='right'][data-chat-status='idle'] [data-chat-message='agent'] a[data-file-download]",
		needsStack: true,
		as: "alex",
		steps: [
			...SHEET_CHAT,
			{ fill: ["[data-sidebar='right'] textarea >> nth=-1", "@@write out/menu.pdf\n%PDF-1.4\n@@end\n@@say The menu is ready: [menu.pdf](out/menu.pdf), with the prices in `out/menu.pdf` as well."] },
			{ click: "[data-sidebar='right'] [data-composer-send] >> nth=-1", waitFor: "[data-sidebar='right'][data-chat-status='running']" },
		],
	},
	// The "…" menu of a file row on the Files page: Download sits above Copy path.
	{
		id: "workspace-files-row-menu",
		only: "desktop",
		path: "/:org/w/:workspace/files?editor",
		waitFor: "[role='menu'] [role='menuitem']:has-text('Download')",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-file-workbench] [data-file-row^='canvas/'] [role='treeitem']" },
			{ rightClick: "[data-file-workbench] [data-file-row^='canvas/'] [role='treeitem'] >> nth=0" },
		],
	},
	// ── A started project's tabs (docs/public/features/projects-and-specs.md) ──
	{ id: "container-tab-plan", path: "/:org/w/:workspace/c/:container?tab=plan", waitFor: "[data-plan-tab] [data-plan-steps]", needsStack: true, as: "alex" },
	{ id: "container-tab-context", path: "/:org/w/:workspace/c/:container?tab=context", waitFor: "[data-project-context-tab] [data-project-card='context']", needsStack: true, as: "alex" },
	// A project opens on its Plan now: Overview is the first of its tabs.
	{ id: "container-tab-overview-mobile", only: "mobile", path: "/:org/w/:workspace/c/:container?tab=overview", waitFor: "[data-project-tabs] [data-tab='overview'][data-tab-active]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-project-overview] [data-overview-card]" }] },
	{ id: "container-tab-changes-mobile", only: "mobile", path: "/:org/w/:workspace/c/:container?tab=changes", waitFor: "[data-view='container'] [data-changes-tab='git']", needsStack: true, as: "alex", steps: [{ clickIfPresent: "[data-spec-actions] button:text-is('Start work')" }, { waitFor: "[data-changes-tab] [data-diff-hunk]", long: true }] },
	{ id: "container-tab-files", path: "/:org/w/:workspace/c/:container?tab=files", waitFor: "[data-project-panel='files'] [data-file-workbench]", needsStack: true, as: "alex" },
	// Unticks a met criterion in the opened spec (the demo's agent meets them all), then skips it from the Plan tab.
	{
		id: "container-skip-criterion",
		// The spec is under the plan on the Plan tab now, not opened over it.
		path: "/:org/w/:workspace/c/:container?tab=plan",
		waitFor: "[data-skip-criterion] textarea",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-project-section='spec'] ul[data-type='taskList'] li[data-checked='true'] input[type='checkbox']" },
			{ click: "[data-project-section='spec'] ul[data-type='taskList'] li[data-checked='true'] input[type='checkbox'] >> nth=0" },
			{ clickIfVisible: "[data-plan-switch] button:has-text('Criteria')" },
			{ waitFor: "[data-plan-tab] [data-criterion-menu] button" },
			{ click: "[data-plan-tab] [data-criterion-menu] button >> nth=0" },
			{ click: "[role='menuitem'] >> text=Skip criterion…" },
			{ fill: ["[data-skip-criterion] textarea", "Touch comes in a later release"] },
		],
	},
	{
		id: "container-criterion-skipped",
		// Not reached on the current seed: the scripted agent meets every criterion, so none is open to skip. It needs a
		// seeded project with an open criterion (docs/roadmap.md, capture gaps).
		path: "/:org/w/:workspace/c/:container?tab=plan",
		waitFor: "[data-plan-tab] [data-criterion='skipped'] [data-criterion-restore]",
		needsStack: true,
		as: "alex",
		steps: [
			{ clickIfVisible: "[data-plan-switch] button:has-text('Criteria')" },
			{ waitFor: "[data-plan-tab] [data-criterion-menu] button" },
			{ click: "[data-plan-tab] [data-criterion-menu] button >> nth=0" },
			{ click: "[role='menuitem'] >> text=Skip criterion…" },
			{ click: "[data-skip-criterion] button:text-is('Skip criterion')" },
		],
	},
	{ id: "container-tab-plan-mobile", only: "mobile", path: "/:org/w/:workspace/c/:container?tab=plan", waitFor: "[data-plan-tab] [data-plan-switch]", needsStack: true, as: "alex" },
	// The one top bar's Settings menu, opening on the page's own scope; the runner pill's card with its load and the other runners.
	{ id: "org-settings-menu", only: "desktop", path: "/:org", waitFor: "[data-nav-panel='settings'] [data-settings-entries='org']", needsStack: true, as: "alex", steps: [{ waitFor: "[data-page='workspaces'] h1" }, { click: "[data-top-nav] [data-settings-menu]" }] },
	// A canvas tab's chat: a box floating at the bottom right, over the canvas, which keeps the whole row (an investigation's tab, as it opens).
	{
		id: "canvas-chat-floating",
		only: "desktop",
		path: "/:org/w/:workspace",
		waitFor: "[data-content-frame] > [data-chat-window='open'][data-chat-floating] [data-chat-composer-area]",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" },
			{ clickIfVisible: "[data-board-view='canvas'][aria-checked='false']" },
			{ click: "[data-canvas-layer] > [data-bid]:has(.paper-doc)" },
			{ clickIfVisible: "[data-request-open]" },
			{ fill: ["[data-board-request] [data-composer-text]", "/investigate"] },
			{ press: "Enter" },
			{ fill: ["[data-board-request] [data-composer-text]", "Why is sign-in slow for large teams?"] },
			{ click: "[data-board-request] [data-composer-submit]" },
			{ waitFor: "[data-view='canvas'][data-investigation] [data-investigation-bar='finished']" },
			{ gone: "[aria-live='polite'] > [role='status']" },
		],
	},
	// Actions: the API answers come from actions-demo.ts (the seed has no actions, and runs need a runner).
	{ id: "design-system-actions", path: "/design-system?section=actions", waitFor: "[data-section-index='actions']" },
	{ id: "actions", path: "/:org/w/:workspace/actions", waitFor: "[data-view='actions'] [data-actions-list] [data-action-row]", needsStack: true, as: "alex", mocks: DEMO_ACTIONS_MOCKS },
	{ id: "actions-menu", path: "/:org/w/:workspace/actions", waitFor: "[data-action-menu]", needsStack: true, as: "alex", mocks: DEMO_ACTIONS_MOCKS, steps: [{ waitFor: "[data-action-row='Vectorize menu']" }, { hover: "[data-action-row='Vectorize menu']" }, { click: "[data-action-row='Vectorize menu'] [data-action-more] button" }] },
	{ id: "actions-runs", path: "/:org/w/:workspace/actions?tab=runs", waitFor: "[data-view='actions'] [data-action-runs] [data-action-run-row]", needsStack: true, as: "alex", mocks: DEMO_ACTIONS_MOCKS },
	{ id: "action-form", path: "/:org/w/:workspace/actions/vectorize-menu", waitFor: "[data-view='action'] [data-action-form]", needsStack: true, as: "alex", mocks: DEMO_ACTIONS_MOCKS },
	{ id: "action-workflow", path: "/:org/w/:workspace/actions/publish-to-steam", waitFor: "[data-view='action'] [data-action-steps]", needsStack: true, as: "alex", mocks: DEMO_ACTIONS_MOCKS },
	{ id: "action-tool", path: "/:org/w/:workspace/actions/vectorize-menu?tab=tool", waitFor: "[data-view='action'] [data-action-tool]", needsStack: true, as: "alex", mocks: DEMO_ACTIONS_MOCKS },
	{ id: "action-versions", path: "/:org/w/:workspace/actions/publish-to-steam?tab=versions", waitFor: "[data-view='action'] [data-action-versions] [data-action-version]", needsStack: true, as: "alex", mocks: DEMO_ACTIONS_MOCKS },
	{ id: "action-run", path: "/:org/w/:workspace/actions/publish-to-steam/runs/run_14", waitFor: "[data-view='action-run'] [data-run-log] pre", needsStack: true, as: "alex", mocks: DEMO_ACTIONS_MOCKS },
	{ id: "settings-actions", path: "/:org/w/:workspace/actions?settings=actions", waitFor: "[data-dialog='workspace-settings'][data-settings-tab='actions']", needsStack: true, as: "alex", mocks: DEMO_ACTIONS_MOCKS },
	// Doc pages (round 38): a doc's page head, its context bar and Used by; a new sheet's head; a prototype's review head and cards.
	{ id: "docpages-doc", path: "/:org/w/:workspace", waitFor: "[data-doc-page] [data-doc-body] .paper-doc", needsStack: true, as: "alex", docs: true, steps: [{ waitFor: "[data-view]" }, { click: "a[href*='/docs/']:visible >> nth=0" }] },
	// As people open it now (`docs`): a sheet is a page of its own with its head, a phone's too (the old canvas has tabs there instead).
	{ id: "docpages-sheet", path: "/:org/w/:workspace/canvases", waitFor: "[data-canvas-head-row] [data-canvas-name]", needsStack: true, as: "alex", docs: true, steps: [{ waitFor: "[data-view]" }, { click: "button:has-text('New canvas') >> nth=0" }, { waitFor: "[data-canvas]" }] },
	{
		id: "docpages-prototype",
		path: "/:org/w/:workspace",
		waitFor: "[data-prototype-page] [data-screen-card]",
		needsStack: true,
		as: "alex",
		docs: true,
		steps: [...MAKE_PROTOTYPE, ...OPEN_PROTOTYPE],
	},
	// Workspace settings on Agents (round 38): who builds, the accounts as ticked text, the workspace's agents.
	// Search and run (round 38): ⌘K over the workspace, a query typed; results grouped, the selection a fill, ⌘↵ starts a project about it.
	{ id: "palette-search", path: "/:org/w/:workspace/files", waitFor: "[data-command-palette] [data-palette-item='action:start-about']", needsStack: true, as: "alex", steps: [{ waitFor: "[data-view]" }, { press: "Control+k" }, { waitFor: "[data-command-palette] input" }, { fill: ["[data-command-palette] input", "bulk"] }] },
	{ id: "workspace-settings-agents", path: "/:org/w/:workspace?settings=agents", waitFor: "[data-dialog='workspace-settings'] [data-settings-panel='agents'] [data-agent-accounts-summary]", needsStack: true, as: "alex", steps: [{ waitFor: "[data-dialog='workspace-settings'] :is([data-workspace-agents], [data-default-agent])" }] },
	// The project page (round 38): the header with Open app and the next step, the context row, the chat at the left and Changes at the right. Started first when it is a draft.
	{
		id: "project-page",
		path: "/:org/w/:workspace/c/:container?tab=changes",
		waitFor: "[data-view='container'][data-project-form='project'] [data-project-panel='changes'] [data-changes-tab]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-project-header]" }, { clickIfPresent: "[data-spec-actions] button:text-is('Start work')" }, { waitFor: "[data-view='container'][data-project-form='project']", long: true }],
	},
	// The same page with its chat opened from the header's Chat (a phone, or below 900px).
	{
		id: "project-page-chat",
		path: "/:org/w/:workspace/c/:container?tab=changes",
		waitFor: "[data-chat-side='left'] [data-chat-composer-area]",
		needsStack: true,
		as: "alex",
		only: "mobile",
		steps: [{ waitFor: "[data-project-header]" }, { clickIfPresent: "[data-spec-actions] button:text-is('Start work')" }, { waitFor: "[data-view='container'][data-project-form='project']", long: true }, { click: "[data-project-chat-toggle] button" }],
	},
	// The public pages (round 38): the landing page's phone Menu open; the docs' Menu (sidebar, site links, Sign in) on a
	// narrow window, and the docs search open on a word, its results grouped by section.
	{ id: "home-menu", path: "/", waitFor: "#hero", only: "mobile", steps: [{ click: "[data-site-menu]" }, { waitFor: "[data-site-menu-panel]" }] },
	{ id: "docs-menu", path: "/docs/mods/mods", waitFor: "article h1", only: "mobile", steps: [{ click: "[data-docs-menu]" }, { waitFor: "[data-docs-menu-panel]" }] },
	{ id: "docs-search", path: "/docs", waitFor: "#docs-hub", only: "desktop", steps: [{ click: "[data-docs-hub-search]" }, { fill: ["[role='dialog'] input", "computer"] }] },
	// Home (round 38): the one composer, Needs you and Recent files; the composer's + menu, its agent menu, its modes
	// and its Start options; a new, empty workspace (Start here). The projects are stand-ins.
	{ id: "home-r38", path: "/:org/w/:workspace", home: true, waitFor: "[data-home-section='needs-you'] [data-home-row]", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [{ waitFor: "[data-home-section='recent'] [data-home-row]" }] },
	// The sidebar's Resources with Docs unfolded, and Customize sidebar open from More in workspace.
	{ id: "sidebar-customize", path: "/:org/w/:workspace", home: true, waitFor: "[data-view='home'] h1", needsStack: true, as: "alex", only: "desktop", steps: [{ click: "[data-nav-section-fold='docs'][aria-expanded='false']" }, { click: "[data-sidebar-more]" }, { click: "[data-more-item='customize']" }, { waitFor: "[data-customize-row='docs']" }] },
	{ id: "home-r38-plus", path: "/:org/w/:workspace", home: true, waitFor: "[role='menu'][aria-label='Add']", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [{ waitFor: "[data-home-section='needs-you'] [data-home-row]" }, { fill: ["[data-overview-composer] [data-composer-text]", "Add bulk select to the asset grid, like the Bulk bar. Reuse the action bar from the users table."] }, { click: "[data-overview-composer] [data-composer-attach]" }] },
	{ id: "home-r38-agents", path: "/:org/w/:workspace", home: true, waitFor: "[data-agent-menu]", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [{ waitFor: "[data-home-section='needs-you'] [data-home-row]" }, { click: "[data-overview-composer] [data-composer-model]" }] },
	{ id: "home-r38-modes", path: "/:org/w/:workspace", home: true, waitFor: "[role='menu'][aria-label='What it starts']", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [{ waitFor: "[data-home-section='needs-you'] [data-home-row]" }, { click: "[data-overview-composer] [data-composer-modes]" }] },
	{ id: "home-r38-start", path: "/:org/w/:workspace", home: true, waitFor: "[role='menu'][aria-label='More ways to start']", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [{ waitFor: "[data-home-section='needs-you'] [data-home-row]" }, { fill: ["[data-overview-composer] [data-composer-text]", "Add bulk select to the asset grid"] }, { click: "[data-overview-composer] [data-composer-start-menu]" }] },
	{
		id: "home-r38-empty",
		path: "/:org/w/:workspace",
		home: true,
		waitFor: "[data-home-section='start'] [data-home-start='prototype']",
		needsStack: true,
		as: "alex",
		mocks: [
			{ path: "^/v1/workspaces/[^/]+/containers$", body: { containers: [] } },
			{ path: "^/v1/workspaces/[^/]+/library$", body: { docs: [], prototypes: [] } },
		],
	},
	// Lists (round 38): the Files page, every resource in one table, four picked with the bulk bar docked under them; the
	// Projects page grouped by state, two picked. The library, the uploads and the projects are stand-ins.
	// The one table is Everything now: /files opens it at Files, which leaves the docs out (here and in the targets below).
	{ id: "lists-files", path: "/:org/w/:workspace/everything", waitFor: "[data-files-list] [data-file-list-row='doc:doc_l2']", needsStack: true, as: "alex", mocks: LISTS_FILES_MOCKS() },
	{ id: "lists-files-selected", path: "/:org/w/:workspace/everything", waitFor: "[data-files-list] [data-file-list-row='doc:doc_l2']", needsStack: true, as: "alex", mocks: LISTS_FILES_MOCKS(), steps: [{ click: "[data-file-list-row='doc:doc_l1'] [data-list-check]" }, { click: "[data-file-list-row='prototype:blk_l1'] [data-list-check]" }, { click: "[data-file-list-row='doc:doc_l2'] [data-list-check]" }, { click: "[data-file-list-row='prototype:blk_l2'] [data-list-check]" }, { waitFor: "[data-files-selection]" }] },
	{ id: "lists-projects", path: "/:org/w/:workspace/projects", waitFor: "[data-view='projects'] [data-container-row='search-across-sheets']", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS },
	{ id: "lists-projects-selected", path: "/:org/w/:workspace/projects", waitFor: "[data-view='projects'] [data-container-row='search-across-sheets']", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [{ click: "[data-container-row='search-across-sheets'] [data-list-check]" }, { click: "[data-container-row='dark-mode-for-settings'] [data-list-check]" }, { waitFor: "[data-selection-bar]" }] },
	// Shell (round 38): the sidebar of places, Active, Pinned and Runs; Pinned unfolded; More in workspace; the phone's
	// and drawer; the organisation's home with Needs you and every workspace. The projects are Home's stand-ins.
	{ id: "shell-sidebar", path: "/:org/w/:workspace", only: "desktop", waitFor: "[data-sidebar='left'] [data-nav-kind-section='active'] [data-nav-doc]", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [SIDEBAR_OPEN] },
	{ id: "shell-sidebar-pinned", path: "/:org/w/:workspace", only: "desktop", waitFor: "[data-nav-kind-section='pinned']:not([data-folded])", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [SIDEBAR_OPEN, { waitFor: "[data-nav-section-fold='pinned']" }, { click: "[data-nav-section-fold='pinned']" }] },
	{ id: "shell-sidebar-more", path: "/:org/w/:workspace", only: "desktop", waitFor: "[role='menu'][aria-label='More'] [data-more-item='insights']", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [SIDEBAR_OPEN, { click: "[data-sidebar='left'] [data-sidebar-more]" }] },
	{ id: "shell-drawer", path: "/:org/w/:workspace", only: "mobile", waitFor: "[data-projects-drawer] [data-nav-kind-section='active'] [data-nav-doc]", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS, steps: [{ click: "[data-sidebar-open]" }] },
	{ id: "shell-org", path: "/:org", waitFor: "[data-page='workspaces'] [data-workspace-grid] [data-workspace]", needsStack: true, as: "alex", mocks: DEMO_HOME_MOCKS },
	// Home's parts on the design system (round 38): the start composer with context chips and while a doc is dragged
	// over it; the context chip (kind, open, unreadable); the agent menu with two agents ticked; Home's lists.
	{ id: "ds-start-composer-context", path: "/design-system?c=ComposerPicker&look=context", waitFor: "[data-story-composer] [data-composer-chip]" },
	{ id: "ds-start-composer-drag", path: "/design-system?c=ComposerPicker&look=dragging", waitFor: "[data-story-composer] [data-composer-dropping]" },
	{ id: "ds-context-chip", path: "/design-system?c=ComposerPicker&kind=ResourceChip", waitFor: "[data-chip-kind]" },
	{ id: "ds-agent-menu", path: "/design-system?c=AgentMenu", waitFor: "[data-agent-menu]", steps: [{ waitFor: "[data-story-agent-anchor]" }, { click: "button:text-is('Open')" }] },
	{ id: "ds-home-list", path: "/design-system?c=HomeList", waitFor: "[data-home-list-name]" },
	// Foundations (round 38): the states sheets one theme at a time, at full width (the prototype's states and
	// states-controls); the capture's --theme picks the copy.
	{ id: "ds-button-states", path: "/design-system?section=primitives&theme=light", waitFor: "[data-states='button']" },
	{ id: "ds-button-states-dark", path: "/design-system?section=primitives&theme=dark", waitFor: "[data-states='button']" },
	{ id: "ds-control-states", path: "/design-system?section=controls&theme=light", waitFor: "[data-states='controls']" },
	{ id: "ds-control-states-dark", path: "/design-system?section=controls&theme=dark", waitFor: "[data-states='controls']" },
	// Runs (round 38): a failing flow's page (the prototype's monitor-detail): its runs, the steps of the last one, the failing response, the recent runs.
	{ id: "monitor-detail", path: `/:org/w/:workspace/monitors/flows/${DEMO_FAILING_FLOW}`, waitFor: "[data-view='flow'] [data-flow-response]", needsStack: true, as: "alex", mocks: DEMO_MONITORS_MOCKS, steps: [{ waitFor: "[data-view='flow'] [data-flow-recent] [data-flow-run]" }] },
	// Shell fixes (round 38 audit): the sidebar's Docs folder with its "Archived N" unfolded and two docs picked with
	// Ctrl-click (the bulk bar); the Repos folder's ⋯ menu; the palette offering what Files' selection bar does with
	// two picked rows; the Files list's empty search with Clear the search.
	{ id: "shell-sidebar-resources", path: "/:org/w/:workspace", only: "desktop", waitFor: "[data-selection-rows] [data-selection-bar]", needsStack: true, as: "alex", mocks: SIDEBAR_RESOURCES_MOCKS(), steps: [SIDEBAR_OPEN, { clickIfPresent: "[data-nav-section-fold='docs'][aria-expanded='false']" }, { clickIfPresent: "[data-nav-section-fold='prototypes'][aria-expanded='false']" }, { click: "[data-nav-archived='docs']" }, { ctrlClick: "[data-nav-kind-section='docs'] [data-nav-doc='doc_l1'] a" }, { ctrlClick: "[data-nav-kind-section='docs'] [data-nav-doc='doc_l2'] a" }] },
	{ id: "shell-sidebar-repos-menu", path: "/:org/w/:workspace", only: "desktop", waitFor: "[data-nav-folder-menu-open='repos']", needsStack: true, as: "alex", steps: [SIDEBAR_OPEN, { clickIfPresent: "[data-nav-section-fold='repos'][aria-expanded='false']" }, { click: "[data-nav-folder-menu='repos'] button" }] },
	{ id: "palette-selection", path: "/:org/w/:workspace/everything", waitFor: "[data-command-palette] [data-palette-item='action:selection-project']", needsStack: true, as: "alex", mocks: LISTS_FILES_MOCKS(), steps: [{ waitFor: "[data-files-list] [data-file-list-row='doc:doc_l2']" }, { click: "[data-file-list-row='doc:doc_l1'] [data-list-check]" }, { click: "[data-file-list-row='doc:doc_l2'] [data-list-check]" }, { press: "Control+k" }, { waitFor: "[data-command-palette] input" }] },
	// One list for Search and Files: Search's rows in the Files table, with the row actions Files rows have.
	{ id: "search-results", path: "/:org/w/:workspace/search?q=asset", waitFor: "[data-search-list] [data-search-result], [data-search-empty='']", needsStack: true, as: "alex" },
	{ id: "search-row-menu", path: "/:org/w/:workspace/search?q=asset", waitFor: "[data-search-list] [data-search-result]", needsStack: true, as: "alex", only: "desktop", steps: [{ click: "[data-search-result] [data-list-menu] >> nth=0" }, { waitFor: "[data-result-action='copy-link']" }] },
	{ id: "files-found-inside", path: "/:org/w/:workspace/files", waitFor: "[data-files-list]", needsStack: true, as: "alex", steps: [{ fill: ["[data-files-find] input, input[data-files-find]", "asset"] }, { waitFor: "[data-files-content] [data-search-list], [data-files-content] [data-search-empty='']" }] },
	// Searching for files opens Everything at its Files (the list no longer says it is a search's).
	{ id: "search-files", path: "/:org/w/:workspace/search?kinds=files", waitFor: "[data-view='everything'] [data-files-list] [data-files-filter='files'][aria-pressed='true'] ~ [data-files-filter='message']", needsStack: true, as: "alex" },
	{ id: "files-messages", path: "/:org/w/:workspace/files", waitFor: "[data-files-filter='message']", needsStack: true, as: "alex", steps: [{ click: "[data-files-filter='message']" }, { waitFor: "[data-files-messages], [data-files-empty='messages']" }] },
	// Start a project from a doc selection, end to end: the dialog makes the project and its card lands under the selection.
	{
		id: "doc-start-project",
		path: "/:org/w/:workspace",
		waitFor: "[data-doc-body] [data-reference-card]",
		needsStack: true,
		as: "alex",
		docs: true,
		only: "desktop",
		theme: "light",
		steps: [
			...BOARD_OPEN,
			{ click: "[data-doc-body] .paper-doc" },
			{ press: "Control+End" },
			...[..."Bulk select assets"].map((key): Step => ({ press: key === " " ? "Space" : key })),
			{ press: "Shift+Home" },
			{ waitFor: "[data-selection-project]" },
			{ click: "[data-selection-project]" },
			{ waitFor: "[data-start-project-dialog]" },
			{ click: "[data-start-project-submit]" },
			{ gone: "[data-start-project-dialog]", long: true },
		],
	},
	// A channel is a tab of its own: what was written and not sent is still there when the person comes back to its tab.
	{
		id: "conversation-tab-draft",
		path: "/:org/w/:workspace/inbox",
		waitFor: "[data-tab-kind='conversation'][data-tab-active]",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "launch"] },
			{ click: "[data-new-conversation-start]" },
			{ waitFor: "[data-message-composer]" },
			{ fill: ["[data-message-composer]", "Draft: the launch checklist for Friday"] },
			{ click: "[data-sidebar-plan]" },
			{ gone: "[data-message-composer]" },
			{ click: "[data-tab-kind='conversation']" },
			{ waitFor: "[data-message-composer]" },
		],
	},
	// A conversation's tab, not on screen, with messages the person has not read: a dot after its name.
	{
		id: "conversation-tab-unread",
		path: "/:org/w/:workspace/inbox?c=cnv_capture2",
		waitFor: "[data-tab-kind='conversation'] [data-tab-unread]",
		needsStack: true,
		as: "alex",
		only: "desktop",
		mocks: [
			{ path: "^/v1/workspaces/[^/]+/conversations$", method: "GET", body: [
				{ id: "cnv_capture1", workspaceId: "ws", kind: "channel", name: "frontend", containerId: null, members: [], lastSeq: 4, lastReadSeq: 4, unread: 0, muted: false, lastMessageAt: null, createdAt: "2026-12-01T09:00:00Z" },
				{ id: "cnv_capture2", workspaceId: "ws", kind: "channel", name: "backend", containerId: null, members: [], lastSeq: 7, lastReadSeq: 4, unread: 3, muted: false, lastMessageAt: null, createdAt: "2026-12-01T09:00:00Z" },
			] },
			{ path: "^/v1/conversations/cnv_capture2$", method: "GET", body: { id: "cnv_capture2", workspaceId: "ws", kind: "channel", name: "backend", containerId: null, members: [], lastSeq: 7, lastReadSeq: 4, unread: 3, muted: false, lastMessageAt: null, createdAt: "2026-12-01T09:00:00Z" } },
			{ path: "^/v1/conversations/cnv_capture2/messages$", method: "GET", body: { messages: [], more: false } },
			{ path: "^/v1/conversations/cnv_capture2/read$", method: "POST", body: { ok: true } },
		],
		steps: [
			{ waitFor: "[data-tab-kind='conversation']" },
			// Pressed again while on screen: it stays, rather than being a preview the next place takes.
			{ click: "[data-tab-kind='conversation']" },
			{ click: "[data-sidebar-plan]" },
			{ gone: "[data-message-composer]" },
			// Loaded again: the list comes back with the 3 unread messages.
			{ store: ["yard:capture", "1"] },
		],
	},
	{
		// A reaction from the hover bar, then a reply in the thread's side panel that also goes to the channel.
		id: "message-thread",
		path: "/:org/w/:workspace/inbox",
		waitFor: "[data-side-panel='thread'] [data-thread-composer]",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "pricing"] },
			{ click: "[data-new-conversation-start]" },
			{ fill: ["[data-message-composer]", "The checkout page needs the new prices before Friday"] },
			{ press: "Enter" },
			{ hover: "[data-message]" },
			{ click: "[data-message] [data-action='react']" },
			{ click: "button[aria-label='React with 🎉']" },
			{ waitFor: "[data-reaction='🎉'][aria-pressed='true']" },
			{ hover: "[data-message]" },
			{ click: "[data-message] [data-action='reply']" },
			{ click: "[data-also-in-channel]" },
			{ fill: ["[data-thread-composer]", "On it, I will update them tomorrow"] },
			{ press: "Enter" },
			{ waitFor: "[data-side-panel='thread'] article ~ article" },
			{ hover: "[data-side-panel='thread'] article" },
		],
	},
	{
		// Make a task of a message, then its Comment: the side panel shows the task under "Links here", and a comment field.
		id: "message-comment",
		path: "/:org/w/:workspace/inbox",
		waitFor: "[data-side-panel='message'] [data-entity-linked]",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "backlog"] },
			{ click: "[data-new-conversation-start]" },
			{ fill: ["[data-message-composer]", "Export queue stalls when a file is over 2 GB"] },
			{ press: "Enter" },
			{ hover: "[data-message]" },
			{ click: "[data-message] [data-action='task']" },
			{ hover: "[data-message]" },
			{ click: "[data-message] [data-action='comment']" },
			{ waitFor: "[data-side-panel='message'] [data-entity-linked]" },
		],
	},
	// A message that references a task and a pull request: chips in its text (a hover card on the task's) and a live
	// card for each under it, read from the task and from GitHub (both answered here).
	{
		id: "message-cards",
		path: "/:org/w/:workspace/inbox",
		waitFor: "[data-message-cards] [data-reference-card='pr'] [data-reference-state]",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		mocks: [
			{ path: "^/v1/tasks/tsk_demo42$", method: "GET", body: { id: "tsk_demo42", ref: "T-42", number: 42, title: "Export queue stalls when a file is over 2 GB", status: "doing", assignee: { id: "usr_mia", name: "Mia Chen" }, dueOn: "2026-12-16" } },
			{ path: "^/v1/workspaces/[^/]+/repos$", method: "GET", body: { repos: [{ repo: { id: "repo_atlas", slug: "atlas", fullName: "northport/atlas" }, branch: "main", readOnly: false }] } },
			{ path: "^/v1/workspaces/[^/]+/repos/repo_atlas/pulls$", method: "GET", body: { pulls: [] } },
			{ path: "^/v1/workspaces/[^/]+/github/peek$", method: "GET", body: { kind: "pull", url: "https://github.com/northport/atlas/pull/445", fullName: "northport/atlas", number: 445, title: "Stream exports in chunks", state: "open", draft: false, author: "alex", headRef: "export-chunks", baseRef: "main", additions: 120, deletions: 30, comments: 3, updatedAt: "2026-12-03T10:00:00Z" } },
		],
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "exports"] },
			{ click: "[data-new-conversation-start]" },
			{ fill: ["[data-message-composer]", "Picking up [[task:tsk_demo42]](T-42 Export queue stalls) — the fix is in https://github.com/northport/atlas/pull/445"] },
			{ press: "Enter" },
			{ waitFor: "[data-message-cards] [data-reference-card='task'] [data-reference-state]" },
			{ hover: "[data-message-body] [data-mention]" },
			{ waitFor: "[data-mention-peek-heading], [data-mention-peek-loading], [data-mention-peek-error]" },
		],
	},
	// `@` in a message's composer: people, docs and their sections, tasks, projects, pull requests, files and dates in one
	// list; Enter writes the picked one into the text (a chip and a card once sent), Shift Enter attaches a file.
	{
		id: "message-at-list",
		path: "/:org/w/:workspace/inbox",
		waitFor: "[data-composer-suggest] [data-suggest-ref^='task:']",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		mocks: MESSAGE_AT_MOCKS,
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "exports"] },
			{ click: "[data-new-conversation-start]" },
			{ fill: ["[data-message-composer]", "Picking up @ex"] },
			{ waitFor: "[data-composer-suggest] [data-suggest-ref^='task:']" },
		],
	},
	{
		id: "message-at-attach",
		path: "/:org/w/:workspace/inbox",
		waitFor: "footer span:has-text('export-report.csv')",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		mocks: MESSAGE_AT_MOCKS,
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "exports"] },
			{ click: "[data-new-conversation-start]" },
			{ fill: ["[data-message-composer]", "Picking up @T-42"] },
			{ waitFor: "[data-composer-suggest] [data-suggest-ref^='task:']" },
			{ press: "Enter" },
			{ press: "Enter" },
			{ waitFor: "[data-message-cards] [data-reference-card='task'] [data-reference-state]" },
			{ fill: ["[data-message-composer]", "The report: @export-report"] },
			{ waitFor: "[data-composer-suggest-hint]" },
			{ press: "Shift+Enter" },
			{ waitFor: "footer span:has-text('export-report.csv')" },
		],
	},
	// Dropping on a conversation: a task and a workspace file dropped on the messages are sent at once (a chip, a card and a
	// copy of the file); a project dropped on the composer joins the draft; a drag held over the messages says what a drop does.
	{
		id: "message-drop",
		path: "/:org/w/:workspace/inbox",
		waitFor: "[data-drop-hint='send']",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		mocks: MESSAGE_AT_MOCKS,
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "exports"] },
			{ click: "[data-new-conversation-start]" },
			{ waitFor: "[data-message-composer]" },
			{ drop: ["[data-drop-pane]", [{ type: "task", id: "tsk_demo42", label: "T-42 Export queue stalls when a file is over 2 GB", source: {} }, { type: "file", id: "uploads/export-report.csv", label: "export-report.csv", source: { path: "uploads/export-report.csv" } }]] },
			{ waitFor: "[data-message-cards] [data-reference-card='task'] [data-reference-state]" },
			{ waitFor: "[data-message-file$='export-report.csv']" },
			{ drop: ["[data-drop-composer]", [{ type: "project", id: "ctr_demo", label: "Export to CSV", source: {} }]] },
			{ dragOver: ["[data-drop-pane]", [{ type: "doc", id: "doc_abc123", label: "Launch plan", source: { sheetId: null } }]] },
		],
	},
	// A message's file dragged onto a project's row in the sidebar: the row says what the drop does before it happens.
	{
		id: "message-file-to-project",
		path: "/:org/w/:workspace/inbox",
		waitFor: "span[role='status']:has-text('Drop to attach to')",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		mocks: MESSAGE_AT_MOCKS,
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "exports"] },
			{ click: "[data-new-conversation-start]" },
			{ waitFor: "[data-message-composer]" },
			{ drop: ["[data-drop-pane]", [{ type: "file", id: "uploads/export-report.csv", label: "export-report.csv", source: { path: "uploads/export-report.csv" } }]] },
			{ waitFor: "[data-message-file$='export-report.csv']" },
			{ dragHold: ["[data-message-file$='export-report.csv'] a", "[data-sidebar-section='active'] [data-nav-kind='project']"] },
		],
	},
	// A tab dragged out of its strip onto a project's composer: it is added as context and stays where it is.
	{
		id: "tab-to-composer",
		path: "/:org/w/:workspace/files?path=uploads/export-report.csv",
		waitFor: "text=Add as context. The tab stays where it is.",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		steps: [
			{ waitFor: "[data-tab-strip] [data-tab-kind='file']" },
			{ click: "[data-tab-strip] [data-tab-kind='file']" },
			{ click: "[data-sidebar-section='active'] [data-nav-kind='project']" },
			{ waitFor: "[data-chat-composer-area] [data-field='box']" },
			{ dragHold: ["[data-tab-strip] [data-tab-kind='file']", "[data-chat-composer-area] [data-field='box']"] },
		],
	},
	// A conversation's header: Messages, Files, Linked and Pinned. Files opens in the side panel (title and Close, no
	// tabs of its own) with kind filters, grid or list, bulk Use in / Attach / Send, and where the picked file is used.
	{
		id: "conversation-files",
		path: "/:org/w/:workspace/inbox",
		waitFor: "[data-file-preview] [data-file-shared]",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		mocks: MESSAGE_AT_MOCKS,
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "exports"] },
			{ click: "[data-new-conversation-start]" },
			{ fill: ["[data-message-composer]", "Notes for the export run are at https://docs.northport.dev/exports"] },
			{ press: "Enter" },
			{ drop: ["[data-drop-pane]", [{ type: "file", id: "uploads/export-report.csv", label: "export-report.csv", source: { path: "uploads/export-report.csv" } }]] },
			{ waitFor: "[data-message-file$='export-report.csv']" },
			{ click: "[data-conversation-tab='files']" },
			{ waitFor: "[data-side-panel='files'] [data-conversation-file='doc']" },
			{ click: "[data-conversation-file='doc'] [data-file-pick]" },
			{ click: "[data-conversation-file='doc'] button" },
		],
	},
	{
		id: "conversation-files-list",
		path: "/:org/w/:workspace/inbox",
		waitFor: "[data-conversation-files='list'] [data-conversation-file='link']",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		mocks: MESSAGE_AT_MOCKS,
		steps: [
			{ click: "[aria-label='New channel']" },
			{ fill: ["input[aria-label='Channel name']", "exports"] },
			{ click: "[data-new-conversation-start]" },
			{ fill: ["[data-message-composer]", "Notes for the export run are at https://docs.northport.dev/exports"] },
			{ press: "Enter" },
			{ drop: ["[data-drop-pane]", [{ type: "file", id: "uploads/export-report.csv", label: "export-report.csv", source: { path: "uploads/export-report.csv" } }]] },
			{ waitFor: "[data-message-file$='export-report.csv']" },
			{ click: "[data-conversation-tab='files']" },
			{ click: "[data-file-layout='list']" },
			{ click: "[data-file-filter='link']" },
		],
	},
	{ id: "files-empty-search", path: "/:org/w/:workspace/everything", waitFor: "[data-files-clear-search]", needsStack: true, as: "alex", mocks: LISTS_FILES_MOCKS(), steps: [{ waitFor: "[data-files-list] [data-file-list-row='doc:doc_l2']" }, { fill: ["[data-files-find] input, input[data-files-find]", "invoices"] }] },
	// Work fixes (round 38 audit): the project page once the scripted agent has finished its turn (no turn going on), so
	// the chat opens on its last whole message under "Show N earlier messages", with the tool row and the Changes tab's count;
	// then the same with the chat opened on a phone.
	{
		id: "project-page-idle",
		path: "/:org/w/:workspace/c/:container?tab=changes",
		waitFor: "[data-view='container'][data-project-form='project'] [data-project-panel='changes'] [data-changes-tab]",
		needsStack: true,
		as: "alex",
		only: "desktop",
		steps: [{ waitFor: "[data-project-header]" }, { clickIfPresent: "[data-spec-actions] button:text-is('Start work')" }, { waitFor: "[data-view='container'][data-project-form='project']", long: true }, { waitFor: "[data-chat-feed]:not(:has([data-chat-live])) [data-chat-activity]", long: true }],
	},
	{
		id: "project-page-chat-idle",
		path: "/:org/w/:workspace/c/:container?tab=changes",
		waitFor: "[data-chat-side='left'] [data-chat-composer-area]",
		needsStack: true,
		as: "alex",
		only: "mobile",
		steps: [{ waitFor: "[data-project-header]" }, { clickIfPresent: "[data-spec-actions] button:text-is('Start work')" }, { waitFor: "[data-view='container'][data-project-form='project']", long: true }, { click: "[data-project-chat-toggle] button" }, { waitFor: "[data-chat-feed]:not(:has([data-chat-live])) [data-chat-activity]", long: true }],
	},
	// Feedback: an entry deleted from its More menu, collapsed to a removed row with Undo in its place (the delete waits
	// for the Undo to run out, so nothing is sent while the shot is taken).
	{
		id: "workspace-feedback-removed",
		path: "/:org/w/:workspace/feedback",
		waitFor: "[data-feedback-removed='fbe_demo2'] [data-removed-undo]",
		needsStack: true,
		as: "alex",
		mocks: DEMO_FEEDBACK_MOCKS,
		steps: [{ waitFor: "[data-feedback-entry-id='fbe_demo2']" }, { click: "[data-feedback-states] [role='tab']:has-text('All')" }, { click: "[data-feedback-entry-id='fbe_demo2'] [data-feedback-more] button" }, { click: "[role='menu'] [role='menuitem']:has-text('Delete')" }, { gone: "[role='menu']" }],
	},
];

/** The sidebar's Resources with an archived doc and prototype beside the live ones. */
function SIDEBAR_RESOURCES_MOCKS(): Mocks {
	const doc = (id: string, title: string, archived = false) => ({ id, title, untitled: false, archived, excerpt: "", createdAt: "2026-11-06T10:00:00Z", sheetId: null });
	const prototype = (id: string, title: string, archived = false) => ({ id, title, archived, round: 2, image: null, sheetId: null });
	return [{ path: "^/v1/workspaces/[^/]+/library$", body: { docs: [doc("doc_l1", "Main spec"), doc("doc_l2", "UI rules"), doc("doc_l3", "Pricing notes"), doc("doc_old", "Old onboarding notes", true)], prototypes: [prototype("blk_p1", "Bulk bar"), prototype("blk_old", "First settings sketch", true)] } }];
}

/** A library of several docs and prototypes, and a few uploads: what the Files list shots show. */
function LISTS_FILES_MOCKS(): Mocks {
	const doc = (id: string, title: string, createdAt: string) => ({ id, title, untitled: false, archived: false, excerpt: "", createdAt, sheetId: null });
	const prototype = (id: string, title: string, round: number) => ({ id, title, archived: false, round, image: null, sheetId: null });
	return [
		{ path: "^/v1/workspaces/[^/]+/library$", body: { docs: [doc("doc_l1", "Main spec", "2026-11-07T09:58:00Z"), doc("doc_l2", "UI rules", "2026-11-06T10:00:00Z"), doc("doc_l3", "Pricing notes", "2026-11-04T10:00:00Z"), doc("doc_l4", "Security review", "2026-10-31T10:00:00Z")], prototypes: [prototype("blk_l1", "Bulk bar", 3), prototype("blk_l2", "Onboarding v2", 2), prototype("blk_l3", "Settings dialog", 1)] } },
		{ path: "^/v1/workspaces/[^/]+/fs/files$", query: "scope=workspace", body: { files: ["uploads/upload-flow.png", "uploads/brand-guide.pdf", "notes/plan.md"], truncated: false } },
	];
}

/** The workspace's Apps page, answered from the demo data: its own apps and previews, its settings, and the sidebar's count. */
function APPS_PAGE_MOCKS(view: unknown, settings: unknown, running: number): Mocks {
	return [
		{ path: "^/v1/workspaces/[^/]+/apps/view$", body: view },
		{ path: "^/v1/workspaces/[^/]+/apps/settings$", body: settings },
		{ path: "^/v1/workspaces/[^/]+/apps/running$", body: { running } },
		{ path: "^/v1/workspaces/[^/]+/apps/env$", body: DEMO_WORKSPACE_ENV },
		{ path: "^/v1/workspaces/[^/]+/apps/[^/]+/[^/]+/env$", body: DEMO_APP_ENV },
	];
}

/** The apps routes, answered from the demo data; `apps` is what the project's list says. */
/** A port published on the hosting runner (docs/previews.md, Publishing a port). */
function demoPublished(port: number, visibility: "team" | "public", until: "process" | "box" | "manual", command: string) {
	return {
		port,
		url: `https://bulk-select-${port}.preview.northport.dev`,
		host: `bulk-select-${port}.preview.northport.dev`,
		label: `bulk-select-${port}`,
		domain: "preview.northport.dev",
		edge: false,
		visibility,
		until,
		runner: { id: "rnr_preview01", name: "preview-01" },
		publishedBy: { id: "usr_alex", name: "Alex Kim" },
		publishedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
		command,
	};
}
/** What the publish dialog proposes for a port: under the runner's domain, and a free name on the edge. */
function demoProposals(port: number) {
	return [
		{ label: `bulk-select-${port}`, domain: "preview.northport.dev", edge: false },
		{ label: `bulk-select-${port}-k7m2qx9a`, domain: "yrd.sh", edge: true },
	];
}
/** The box's runner hosts: its domain, the edge's, and how many apps it serves. */
function demoPublishing() {
	return { possible: true, reason: null, message: null, runner: { id: "rnr_preview01", name: "preview-01", domains: ["preview.northport.dev"], edgeDomain: "yrd.sh", apps: 3, maxApps: 10 } };
}
function demoNoHosting() {
	return { possible: false, reason: "no_hosting_runner", message: "No computer of this workspace hosts apps yet. Publishing serves the port from the computer that holds the project's box, with hosting on. An admin turns hosting on in the computer's settings.", runner: null };
}

/** Ports of a box running a static server, a Vite dev server on 127.0.0.1 and an API; `published` ones have their own address. */
function demoPreviewPorts(published = false) {
	const vite = "node /home/yws/bulk-select/atlas/node_modules/.bin/vite dev --port 5173";
	return [
	{ port: 4173, address: "0.0.0.0", pid: 3120, ancestors: [3101], command: "python3 -m http.server 4173", url: "http://4173-bulk-select-0wsg66hvkezmc2nw90m9jjqj6w.preview.localhost:8787/", published: null, proposals: demoProposals(4173) },
	{ port: 5173, address: "127.0.0.1", pid: 4310, ancestors: [4302, 4290], command: vite, url: "http://5173-bulk-select-0wsg66hvkezmc2nw90m9jjqj6w.preview.localhost:8787/", published: published ? demoPublished(5173, "public", "process", vite) : null, proposals: demoProposals(5173) },
	{ port: 8787, address: "::", pid: 4402, ancestors: [4290], command: "bun --watch apps/api/src/index.ts", url: "http://8787-bulk-select-0wsg66hvkezmc2nw90m9jjqj6w.preview.localhost:8787/", published: published ? demoPublished(8787, "team", "box", "bun --watch apps/api/src/index.ts") : null, proposals: demoProposals(8787) },
	];
}

/** The previews routes, answered as for a box with these ports; "Show here" loads one of Yard's own pages in the frame. */
function PREVIEW_MOCKS(ports: unknown[], publishing: unknown = demoPublishing()): Mocks {
	return [
		{ path: "^/v1/containers/[^/]+/previews$", body: { enabled: true, running: true, ports, publishing, published: [] } },
		{ path: "^/v1/containers/[^/]+/previews/[0-9]+/open$", method: "POST", body: { url: "/design-system?section=primitives", redirect: "/design-system?section=primitives", expiresAt: "2026-10-12T12:05:00Z" } },
	];
}

function APPS_MOCKS(apps: unknown): Mocks {
	return [
		{ path: "^/v1/containers/[^/]+/apps$", body: apps },
		{ path: "^/v1/containers/[^/]+/apps/[^/]+/[^/]+/env$", body: DEMO_APP_ENV },
		{ path: "^/v1/containers/[^/]+/apps/env$", body: DEMO_ENV },
		{ path: "^/v1/containers/[^/]+/apps/[^/]+/[^/]+/logs$", body: DEMO_LOGS },
		{ path: "^/v1/containers/[^/]+/apps/[^/]+/[^/]+/db/tables$", body: DEMO_TABLES },
		{ path: "^/v1/containers/[^/]+/apps/[^/]+/[^/]+/db/rows$", body: DEMO_ROWS },
		{ path: "^/v1/workspaces/[^/]+/apps/env$", body: DEMO_WORKSPACE_ENV },
		{ path: "^/v1/workspaces/[^/]+/apps/settings$", body: { runnerId: null, runners: [{ id: "rnr_preview01", name: "preview-01", domain: "preview.northport.dev", edgeDomain: "yrd.sh", online: true, kind: "org" }], hostedOn: { id: "rnr_preview01", name: "preview-01" }, domain: "preview.northport.dev", domains: [{ domain: "preview.northport.dev", runnerId: "rnr_preview01", runnerName: "preview-01", reach: "direct", proxiedBy: null }], previewVisibility: "team" } },
		{ path: "^/v1/workspaces/[^/]+/apps$", body: { configs: DEMO_WORKSPACE_CONFIGS } },
		{ path: "^/v1/orgs/[^/]+/repos/[^/]+/apps$", body: { configs: DEMO_ORG_CONFIGS } },
];
}

/** A conversation's latest messages, for the range picker over a chat composer it is dropped on. */
const CONVERSATION_RANGE_MOCKS: Mocks = [
	{
		path: "^/v1/conversations/cnv_onboarding/messages$",
		method: "GET",
		body: {
			more: false,
			messages: [
				["Mia Chen", "Kicking off the onboarding redesign: the brief is in Docs", 2, "2026-12-02T10:04:00Z"],
				["Alex Kim", "First pass at the welcome screen, three options", 5, "2026-12-03T09:30:00Z"],
				["Sam Ruiz", "Option B reads best on a phone", 0, "2026-12-03T16:12:00Z"],
				["Mia Chen", "Going with B. The copy still needs a pass", 3, "2026-12-04T09:02:00Z"],
				["Alex Kim", "Copy pass done, see the doc", 0, "2026-12-04T11:40:00Z"],
				["Sam Ruiz", "Shipping behind the flag on Monday", 1, "2026-12-04T14:18:00Z"],
			].map(([name, body, replies, createdAt], at) => ({ id: `msg_onb${at}`, conversationId: "cnv_onboarding", seq: at * 3 + 1, author: { id: `usr_${at}`, name }, body, attachments: [], threadRootId: null, alsoInChannel: false, replies, reactions: [], byAgent: false, agent: null, proposal: null, pinnedAt: null, editedAt: null, deletedAt: null, createdAt })),
		},
	},
];

/** A conversation dropped on a project's chat composer: which of its messages go in, chosen above the box. */
const CONVERSATION_DROP: Step[] = [
	{ waitFor: "[data-sidebar-section='active'] [data-nav-kind='project']" },
	{ click: "[data-sidebar-section='active'] [data-nav-kind='project']" },
	{ waitFor: "[data-chat-composer-area] [data-field='box']" },
	{ drop: ["[data-chat-composer-area] [data-field='box']", [{ type: "conversation", id: "cnv_onboarding", label: "#onboarding", source: {} }]] },
	{ waitFor: "[data-conversation-range] [data-range-size]:not([data-range-size='0'])" },
];
CAPTURE_TARGETS.push(
	// Dropped: the picker is open with its six choices, on the last 50 (here, all six messages and their replies).
	{ id: "conversation-range", path: "/:org/w/:workspace", waitFor: "[data-conversation-range='recent']", needsStack: true, as: "alex", only: "desktop", theme: "light", mocks: CONVERSATION_RANGE_MOCKS, steps: CONVERSATION_DROP },
	// One thread chosen and added: the chip says the conversation and its size; clicking it opens the picker again.
	{
		id: "conversation-chip",
		path: "/:org/w/:workspace",
		waitFor: "[data-composer-chip='cnv_onboarding'][data-composer-chip-choose]",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		mocks: CONVERSATION_RANGE_MOCKS,
		steps: [...CONVERSATION_DROP, { click: "[data-range-choice='thread']" }, { click: "[data-range-add]" }, { gone: "[data-conversation-range]" }],
	},
	// The chip clicked: the picker opens again on what was chosen, its button now Update.
	{
		id: "conversation-chip-reopen",
		path: "/:org/w/:workspace",
		waitFor: "[data-conversation-range='thread'] [data-range-add]:text-is('Update')",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		mocks: CONVERSATION_RANGE_MOCKS,
		steps: [...CONVERSATION_DROP, { click: "[data-range-choice='thread']" }, { click: "[data-range-add]" }, { gone: "[data-conversation-range]" }, { click: "[data-composer-chip='cnv_onboarding'] [tabindex='0']" }],
	},
);

/** Plan, a project and Files opened and kept as tabs: what the split-pane targets start from. */
const SPLIT_TABS: Step[] = [
	{ waitFor: "[data-sidebar-nav='plan']" },
	{ click: "[data-sidebar-nav='plan']" },
	{ waitFor: "[data-tab-strip] [data-tab='page:plan']" },
	{ click: "[data-tab-strip] [data-tab='page:plan']" },
	{ click: "[data-sidebar-section='active'] [data-nav-kind='project']" },
	{ waitFor: "[data-tab-strip] [data-tab^='project:']" },
	{ click: "[data-tab-strip] [data-tab^='project:']" },
	{ click: "[data-sidebar-nav='files']" },
	{ waitFor: "[data-tab-strip] [data-tab='page:files']" },
	{ click: "[data-tab-strip] [data-tab='page:files']" },
];
/** The project's tab split off to the right: two panes, the project and its chat in the new one. */
const SPLIT_TWO: Step[] = [
	...SPLIT_TABS,
	{ rightClick: "[data-tab-strip] [data-tab^='project:']" },
	{ click: "[data-tab-menu] [role='menuitem']:has-text('Split right')" },
	{ waitFor: "[data-pane-grid] [data-pane-line]" },
];
CAPTURE_TARGETS.push(
	// A tab held near the right edge of the page: "Open … in a new column on the right" over the half it would take.
	{ id: "split-edge-drop", path: "/:org/w/:workspace", waitFor: "[data-pane-drop='edge']", needsStack: true, as: "alex", only: "desktop", theme: "light", steps: [...SPLIT_TABS, { dragHold: ["[data-tab-strip] [data-tab^='project:']", "[data-content-frame]", [0.97, 0.5]] }] },
	// Three panes: Files, the project with its chat on the right, and Plan below Files; lines between them resize.
	{
		id: "split-layout",
		path: "/:org/w/:workspace",
		waitFor: "iframe[name='yard-split']",
		needsStack: true,
		as: "alex",
		only: "desktop",
		theme: "light",
		steps: [
			...SPLIT_TWO,
			{ click: "[data-tab-strip] [data-tab='page:files']" },
			{ rightClick: "[data-tab-strip] [data-tab='page:plan']" },
			{ click: "[data-tab-menu] [role='menuitem']:has-text('Split down')" },
			{ waitFor: "[data-pane-split][data-axis='y']" },
			// The project's pane focused: it is the one drawn in this page, at the window's width, its chat beside its work.
			{ click: "[data-tab-strip] [data-tab^='project:']" },
			{ waitFor: "[data-pane-strip][data-pane-focused] [data-tab^='project:']" },
			{ waitFor: "[data-chat-composer-area]" },
		],
	},
	// A tab held on the line between two panes: a "+" and "Open … in a new pane here".
	{ id: "split-between", path: "/:org/w/:workspace", waitFor: "[data-pane-drop='between']", needsStack: true, as: "alex", only: "desktop", theme: "light", steps: [...SPLIT_TWO, { dragHold: ["[data-tab-strip] [data-tab='page:plan']", "[data-pane-line]"] }] },
	// On a phone a saved three-pane layout shows as one strip holding every pane's tabs.
	{
		id: "split-phone",
		path: "/:org/w/:workspace/plan",
		waitFor: "[data-tab-strip] [data-tab='page:inbox']",
		needsStack: true,
		as: "alex",
		only: "mobile",
		theme: "light",
		// The middle pane holds Everything: /files opens Everything now, which makes its tab another one (page:everything).
		steps: [
			{ store: ["yard:tabs:*", JSON.stringify({ tabs: [{ key: "page:plan", href: "/plan", label: "Plan" }, { key: "page:everything", href: "/everything", label: "Everything" }, { key: "page:inbox", href: "/inbox", label: "Inbox" }], active: "page:plan" })] },
			{ store: ["yard:layout:*", JSON.stringify({ focused: "p1", tree: { kind: "split", id: "s1", axis: "x", sizes: [0.5, 0.5], children: [{ kind: "pane", id: "p1", tabs: ["page:plan"], active: "page:plan" }, { kind: "split", id: "s2", axis: "y", sizes: [0.5, 0.5], children: [{ kind: "pane", id: "p2", tabs: ["page:everything"], active: "page:everything" }, { kind: "pane", id: "p3", tabs: ["page:inbox"], active: "page:inbox" }] }] } })] },
			{ waitFor: "[data-tab-strip] [data-tab='page:everything']" },
			// No pane grid; Everything, from the second pane, is a tab of the one strip with Plan and Inbox either side.
			{ gone: "[data-pane-grid]" },
			{ click: "[data-tab-strip] [data-tab='page:everything']" },
			{ waitFor: "[data-tab-strip] [data-tab='page:everything'][data-tab-active]" },
		],
	},
);

CAPTURE_TARGETS.push(
	// An agent's proposal cards: a project waiting for Start project, what a change in its thread did, a started one, and a suggested change with the owner's four Approve choices and Undo.
	{ id: "proposal-cards", path: "/design-system?c=ProposalCard", waitFor: "[data-proposal]", only: "desktop", theme: "light" },
);

CAPTURE_TARGETS.push(
	// Every proposal card state at once: changed in its thread, started, cancelled, the owner's Approve menu, applied by a rule with Undo.
	{ id: "proposal-card-states", path: "/design-system?c=ProposalCard", waitFor: "[data-proposal]", only: "desktop", theme: "light", steps: [{ click: "button:has-text('All states')" }, { waitFor: "[data-proposal-state='applied']" }] },
);

CAPTURE_TARGETS.push(
	// A project's Chat tab: the one conversation everyone on the project writes in, and the summaries people shared of their agent sessions.
	{ id: "project-chat-tab", path: "/:org/w/:workspace/c/:container?tab=talk", waitFor: "[data-project-conversation] [data-project-summaries]", needsStack: true, as: "alex", only: "desktop", theme: "light" },
	// The Crew tab's approval rules: whose suggested changes go through without asking, with Remove.
	{ id: "project-approval-rules", path: "/:org/w/:workspace/c/:container?tab=crew", waitFor: "[data-approval-rules]", needsStack: true, as: "alex", only: "desktop", theme: "light" },
);

/** Inbox rows from Hannah and Sam (the seeded stack has nobody writing to Alex), a few hours old whenever the shot is taken. */
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const INBOX_MOCKS: CaptureTarget["mocks"] = [
	{ path: "^/v1/workspaces/[^/]+/inbox$", method: "GET", body: { items: [
		{ kind: "mention", ref: "conversation-message:msg_inbox1", place: { key: "conversation:cnv_inbox1", title: "frontend" }, by: { id: "usr_hannah", name: "Hannah Lee", image: null }, text: "@Alex can you check the bulk select bar on a phone before Friday?", unread: true, at: hoursAgo(1) },
		{ kind: "message", ref: "conversation-message:msg_inbox2", place: { key: "conversation:cnv_inbox2", title: "Sam Ortiz" }, by: { id: "usr_sam", name: "Sam Ortiz", image: null }, text: "The support thread has three more people asking for Undo after a move", unread: true, at: hoursAgo(3) },
		{ kind: "comment", ref: "comment:cmt_inbox1", place: { key: "doc:doc_inbox1", title: "Launch plan" }, by: { id: "usr_hannah", name: "Hannah Lee", image: null }, text: "Moved the code freeze to the Thursday, it fits the release train better", unread: false, at: hoursAgo(26) },
	] } },
	{ path: "^/v1/workspaces/[^/]+/conversations$", method: "GET", body: [
		{ id: "cnv_inbox1", workspaceId: "ws", kind: "channel", name: "frontend", containerId: null, members: [], lastSeq: 4, lastReadSeq: 3, unread: 1, muted: false, lastMessageAt: null, createdAt: "2026-12-01T09:00:00Z" },
		{ id: "cnv_inbox3", workspaceId: "ws", kind: "channel", name: "releases", containerId: null, members: [], lastSeq: 2, lastReadSeq: 2, unread: 0, muted: false, lastMessageAt: null, createdAt: "2026-12-01T09:00:00Z" },
	] },
];

CAPTURE_TARGETS.push(
	// The workspace's own pages at both sizes: Inbox, Plan (a cycle with tasks, made once through the page) and Calendar (an entry, made the same way; the cycle's key dates show on it).
	{ id: "workspace-inbox", path: "/:org/w/:workspace/inbox", waitFor: "[data-view='inbox'] [data-inbox-item='mention']", needsStack: true, as: "alex", mocks: INBOX_MOCKS },
	{
		id: "workspace-plan",
		path: "/:org/w/:workspace/plan",
		waitFor: "[data-plan-weeks] [data-plan-task]",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-plan-page]" },
			{
				unless: ["[data-plan-dates]", [
					{ click: "[data-plan-new-cycle]" },
					{ fill: ["[data-plan-make='cycle'] input[placeholder='Cycle 12']", "Cycle 12"] },
					{ click: "[data-plan-make='cycle'] button[type='submit']" },
					{ waitFor: "[data-plan-weeks]" },
					{ fill: ["[data-plan-unplanned] input", "Undo after a move"] },
					{ press: "Enter" },
					{ waitFor: "[data-plan-unplanned] [data-plan-task]" },
					{ fill: ["[data-plan-week][data-current] input", "Bulk select bar on the asset grid"] },
					{ press: "Enter" },
					{ waitFor: "[data-plan-week][data-current] [data-plan-task]" },
					// Typing scrolled the weeks sideways: to the board and back draws them from the first week again.
					{ click: "[data-plan-page] button:has-text('Board')" },
					{ waitFor: "[data-plan-board]" },
					{ click: "[data-plan-page] button:has-text('Weeks')" },
				]],
			},
		],
	},
	{
		id: "workspace-calendar",
		path: "/:org/w/:workspace/calendar",
		waitFor: "[data-calendar-week] [data-calendar-entry]",
		needsStack: true,
		as: "alex",
		steps: [
			{ waitFor: "[data-calendar-week]" },
			{
				unless: ["[data-calendar-entry]", [
					{ click: "[data-calendar-new]" },
					{ fill: ["[data-calendar-form] input >> nth=0", "Design review: bulk select"] },
					{ click: "[data-calendar-form] button[type='submit']" },
					{ gone: "[data-calendar-form]" },
				]],
			},
		],
	},
);

// Each resource in a narrow split pane.
CAPTURE_TARGETS.push(...PANE_TARGETS);
