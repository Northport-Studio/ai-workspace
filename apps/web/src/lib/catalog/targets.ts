/**
 * Pages the screenshot capture knows about: the marketing shots, each design-system section, and one shot per page of
 * the app. In `path`, `:org` becomes the seeded org slug, `:workspace` the seeded workspace slug, `:container` the
 * seeded project and `:inviteToken` a valid invite token.
 * Plain data so bun scripts can import it.
 */
import { DEMO_HOME_MOCKS } from "./home-demo.ts";

/** One step of a shot. `unless`: these steps, only when nothing matches the selector (made by an earlier shot already). `long`: a `waitFor` for the scripted agent, which takes a while. */
export type Step = { store?: [key: string, value: string]; click?: string; clickIfPresent?: string; clickIfVisible?: string; clickThrough?: string; shiftClick?: string; ctrlClick?: string; rightClick?: string; rightClickAt?: [selector: string, x: number, y: number]; clickOr?: [selector: string, opener: string, item: string]; press?: string; hover?: string; dragOver?: [selector: string, items: unknown[]]; dragHold?: [from: string, to: string, at?: [x: number, y: number]]; drop?: [selector: string, items: unknown[]]; fill?: [selector: string, value: string]; waitFor?: string; gone?: string; unless?: [selector: string, steps: Step[]]; long?: boolean };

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
	["org-workspaces", "/:org", "[data-page='workspaces'] h1"],
	["org-runners", "/:org/runners", "[data-runner-list]"],
	["org-settings-general", "/:org/settings/general", "[data-page='settings-general'] h2"],
	["org-settings-members", "/:org/settings/members", "[data-page='settings-members'] ul li"],
	["org-settings-storage", "/:org/settings/storage", "[data-page='settings-storage'] [role='radiogroup']"],
	["org-settings-usage", "/:org/settings/usage", "[data-page='settings-usage'] [data-usage-table]"],
	["org-settings-api-keys", "/:org/settings/api-keys", "[data-api-keys='organization']"],
	["settings-models", "/:org/settings/models", "[data-page='settings-models'] [data-agent-catalog] li"],
	["account", "/account", "[data-page='account'] input[name='name']"],
	["account-email", "/account/email", "[data-account-section='email'] [data-email-category='security'] [role='switch']"],
	["account-api-keys", "/account/api-keys", "[data-api-keys='personal']"],
	["account-connections", "/account/agents", "[data-page='account'] [data-agent-list] li"],
	["account-github", "/account/github", "[data-account-section='github'] >> text=@alexkim"],
	["account-appearance", "/account/appearance", "[data-account-section='appearance'] input[type='radio']"],
	["workspace-home", "/:org/w/:workspace", "[data-view='home'] h1"],
	["workspace", "/:org/w/:workspace/canvases/main", "[data-bid]"],
	["everything", "/:org/w/:workspace/everything", "[data-view='everything']"],
	["mods", "/:org/w/:workspace/mods", "[data-view='mods']"],
	["mod-page", "/:org/w/:workspace/mods/checklist", "[data-view='mod'] h1"],
	["computers", "/:org/w/:workspace/computers", "[data-view='computers']"],
	["workspace-projects", "/:org/w/:workspace/projects", "[data-view='projects'] [data-projects-list]"],
	["workspace-insights", "/:org/w/:workspace/insights", "[data-view='insights'] h1"],
	["workspace-apps", "/:org/w/:workspace/apps", "[data-view='apps'] h1"],
	["studio-pipeline", "/:org/w/:workspace/studio", "[data-view='studio'] [data-studio-showcase]"],
	["studio-videos", "/:org/w/:workspace/studio?tab=videos", "[data-view='studio'] [data-studio-video-row]"],
	["studio-templates", "/:org/w/:workspace/studio?tab=templates", "[data-view='studio'] [data-studio-template]"],
	["studio-library", "/:org/w/:workspace/studio?tab=library", "[data-view='studio'] [data-studio-phrase]"],
	["studio-brief", "/:org/w/:workspace/studio?tab=brief", "[data-view='studio'] [data-studio-brief] [data-studio-swatch]"],
	["workspace-conflicts-empty", "/:org/w/:workspace/conflicts", "[data-view='conflicts'] [data-conflicts-empty]"],
	["workspace-feedback-empty", "/:org/w/:workspace/feedback", "[data-view='feedback'][data-feedback-loaded='true'] [data-feedback-settings]"],
	["monitors-empty", "/:org/w/:workspace/monitors", "[data-view='monitors'] [data-monitors-list] [data-monitors-state='empty']"],
	["workspace-files-repo", "/:org/w/:workspace/files?root=repo:atlas&path=README.md", "[data-repo-file='atlas/README.md'] [data-file-preview][data-preview-state='ready']"],
	["search-results", "/:org/w/:workspace/search?q=asset", "[data-search-list] [data-search-result], [data-search-empty='']"],
	["workspace-settings-runner", "/:org/w/:workspace?settings=runner", "[data-dialog='workspace-settings'] [data-settings-panel='runner'] [data-runner-card] [data-runner-item]"],
	["workspace-settings-resources", "/:org/w/:workspace?settings=resources", "[data-dialog='workspace-settings'] [data-storage] [data-legend]"],
	["workspace-settings-processes", "/:org/w/:workspace?settings=processes", "[data-dialog='workspace-settings'] :is([data-processes], [data-processes-unsupported], [data-processes-empty])"],
	["workspace-settings-projects", "/:org/w/:workspace?settings=projects", "[data-dialog='workspace-settings'] [data-closed-projects]"],
	["workspace-settings-access", "/:org/w/:workspace?settings=access", "[data-dialog='workspace-settings'] [data-access-members] [data-member]"],
	["workspace-settings-repositories", "/:org/w/:workspace/projects?settings=repositories", "[data-settings-panel='repositories'] [data-repositories], [data-settings-panel='repositories'] [data-repositories-empty]"],
	["container-draft", "/:org/w/:workspace/c/:container?tab=spec", "[data-spec-pane] [data-spec-editor] .paper-doc h1"],
	["container-tab-plan", "/:org/w/:workspace/c/:container?tab=plan", "[data-plan-tab] [data-plan-steps]"],
	["container-tab-context", "/:org/w/:workspace/c/:container?tab=context", "[data-project-context-tab] [data-project-card='context']"],
	["container-tab-files", "/:org/w/:workspace/c/:container?tab=files", "[data-project-panel='files'] [data-file-workbench]"],
	["container-git", "/:org/w/:workspace/c/:container?tab=changes", "[data-git-view] [data-worktree] [role='listbox']"],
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
	...PAGES.map(([id, path, waitFor]): CaptureTarget => ({ id, path, waitFor, needsStack: true, as: "alex", ...(id === "workspace-home" ? { home: true } : {}), ...(id === "container-git" ? { only: "desktop" as const } : {}) })),
	{ id: "studio-video", path: "/:org/w/:workspace/studio?tab=videos", waitFor: "[data-studio-outputs] [data-needs-look]", steps: [{ click: "[data-studio-video-row]:has-text('Devlog #12')" }], needsStack: true, as: "alex" },
	{ id: "studio-uses", path: "/:org/w/:workspace/c/:container?tab=mod:studio/uses", waitFor: "table >> text=Bulk select and Undo", needsStack: true, as: "alex", only: "desktop" },
	{ id: "studio-music", path: "/:org/w/:workspace/studio?tab=library", waitFor: "[data-view='studio'] [data-studio-clip-panel]", steps: [{ click: "[data-studio-filter='music']" }, { waitFor: "[data-studio-clip-panel]" }], needsStack: true, as: "alex", only: "desktop" },
	{ id: "studio-make", path: "/:org/w/:workspace/studio?tab=templates", waitFor: "[data-view='studio'] [data-studio-plan]", steps: [{ click: "[data-studio-make]" }], needsStack: true, as: "alex", only: "desktop" },
	{ id: "studio-suggestions", path: "/:org/w/:workspace/studio", waitFor: "[data-view='studio'] [data-studio-showcase]", steps: [{ click: "[data-studio-suggest]" }, { waitFor: "[data-studio-suggestions] [data-studio-suggestion]" }], needsStack: true, as: "alex" },
	// ── Wave 7: calendar, onboarding, connect a machine and the admin sections ──
	{ id: "calendar", path: "/:org/w/:workspace/calendar", waitFor: "[data-calendar]", needsStack: true, as: "alex" },
	{ id: "calendar-month", path: "/:org/w/:workspace/calendar", waitFor: "[data-calendar]", steps: [{ clickIfPresent: "button:text-is('Month')" }, { waitFor: "[data-calendar-month]" }], needsStack: true, as: "alex" },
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
	{ id: "admin-feedback", path: "/admin/feedback", waitFor: "[data-admin-feedback-workspace]", needsStack: true, as: "alex" },
	{ id: "admin-usage", path: "/admin/usage", waitFor: "[data-page='admin'] h1", needsStack: true, as: "alex" },
	// ── Wave 9: the mod editor in the new shell (O33) ──
	{ id: "mod-editor", path: "/:org/mods/checklist/edit", waitFor: "[data-view='mod-editor'] [data-mod-editor-chat], [data-view='mod-editor'] [data-mod-editor-phone]", needsStack: true, as: "alex" },
	// ── Wave 9: the org home (O3) and New project (O5) ──
	{ id: "org-home", path: "/:org/all", waitFor: "[data-page='org-home'] [data-project], [data-page='org-home'] [data-home-empty]", needsStack: true, as: "alex" },
	{ id: "new-project", path: "/:org/all?new=project", waitFor: "[data-dialog='new-project'] [data-create-project]", needsStack: true, as: "alex" },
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
			["w-project-home", "/:org/:project", "[data-project-head] ~ [data-page='project-home']"],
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
];
