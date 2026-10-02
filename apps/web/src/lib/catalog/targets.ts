/**
 * Pages the screenshot capture knows about. In `path`, `:org` becomes the
 * seeded org slug, `:workspace` the seeded workspace slug and `:inviteToken`
 * a valid invite token.
 * Plain data so bun scripts can import it.
 */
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
	/** In a `fill` value, `{viewport}` becomes the viewport id so repeated runs stay unique. */
	steps?: { click?: string; fill?: [selector: string, value: string]; waitFor?: string }[];
}

export const VIEWPORTS = [
	{ id: "desktop", width: 1440, height: 900 },
	{ id: "mobile", width: 390, height: 844 },
] as const;

export const CAPTURE_TARGETS: CaptureTarget[] = [
	{ id: "design-system", path: "/design-system", waitFor: "[data-component='Button']" },
	{ id: "design-system-primitives", path: "/design-system?section=primitives", waitFor: "[data-component='Button']" },
	{ id: "design-system-controls", path: "/design-system?section=controls", waitFor: "main" },
	{ id: "design-system-app", path: "/design-system?section=app", waitFor: "main" },
	{ id: "design-system-canvas", path: "/design-system?section=canvas", waitFor: "main" },
	{ id: "design-system-container", path: "/design-system?section=container", waitFor: "main" },

	// Marketing and auth: static pages that need no API.
	{ id: "home", path: "/", waitFor: "[data-bid='scene-container']" },
	{ id: "signin", path: "/signin", waitFor: "form[data-page='signin'] button[type='submit']" },
	{ id: "signup", path: "/signup", waitFor: "form[data-page='signup'] button[type='submit']" },

	// Accounts: need the API and the seeded Northport org.
	{ id: "verify", path: "/verify", waitFor: "form[data-page='verify'] [role='group'] input", needsStack: true, as: "alex" },
	{ id: "setup", path: "/setup", waitFor: "form[data-setup-step='1'] input[name='slug']", needsStack: true, as: "alex" },
	{ id: "org-workspaces", path: "/:org", waitFor: "[data-page='workspaces'] h1", needsStack: true, as: "alex" },
	{ id: "org-runners", path: "/:org/runners", waitFor: "[data-runner-list]", needsStack: true, as: "alex" },
	{
		id: "org-runners-register",
		path: "/:org/runners",
		waitFor: "[data-runner-list]",
		needsStack: true,
		as: "alex",
		steps: [{ click: "text=+ Register runner" }, { fill: ["[role='dialog'] input", "my-pc-{viewport}"] }, { click: "text=Create runner" }, { waitFor: "[data-runner-command]" }],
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
	{ id: "invite", path: "/invite/:inviteToken", waitFor: "[data-page='invite'] h1", needsStack: true },

	// The workspace canvas: needs the seeded "Asset library" workspace on a live runner.
	{ id: "workspace-canvas", path: "/:org/w/:workspace", waitFor: "[data-bid]", needsStack: true, as: "alex" },
	{
		id: "workspace-canvas-selected",
		path: "/:org/w/:workspace",
		waitFor: "[data-bid] [aria-label='Block actions']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[data-canvas-layer] > [data-bid]:has(.paper-doc)" }],
	},
	{
		id: "workspace-canvas-expand",
		path: "/:org/w/:workspace",
		waitFor: "[role='dialog'] .paper-doc",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid] .paper-doc" }, { click: "[data-canvas-layer] > [data-bid]:has(.paper-doc)" }, { click: "[aria-label='Block actions'] >> text=Expand" }],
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
	{ id: "account-connections", path: "/account", waitFor: "[data-page='account'] [data-agent-list] li", needsStack: true, as: "alex", steps: [{ waitFor: "[data-page='account'] #github" }] },
	{
		id: "account-agent-login",
		path: "/account",
		waitFor: "[role='dialog'] [data-login-phase='awaiting_code']",
		needsStack: true,
		as: "sam",
		steps: [{ waitFor: "[data-page='account'] [data-agent-list]" }, { click: "text=Add agent" }, { click: "[role='menu'] >> text=Scripted agent" }],
	},
	// The wizard creates a throwaway org to get past step 1; `{viewport}` keeps its URL unique per shot.
	{
		id: "setup-github",
		path: "/setup",
		waitFor: "form[data-setup-step='2'] [data-setup-github]",
		needsStack: true,
		as: "sam",
		steps: [{ fill: ["input[name='organization']", "Lumen {viewport}"] }, { click: "form[data-setup-step='1'] button[type='submit']" }],
	},
	{
		id: "setup-models",
		path: "/setup",
		waitFor: "form[data-setup-step='4'] [data-login-phase='awaiting_code']",
		needsStack: true,
		as: "sam",
		steps: [
			{ fill: ["input[name='organization']", "Orbit {viewport}"] },
			{ click: "form[data-setup-step='1'] button[type='submit']", waitFor: "form[data-setup-step='2'] [data-setup-github]" },
			{ click: "form[data-setup-step='2'] button[type='submit']", waitFor: "form[data-setup-step='3'] [role='radiogroup']" },
			{ click: "form[data-setup-step='3'] button[type='submit']", waitFor: "form[data-setup-step='4'] [data-setup-agents]" },
			{ click: "[data-setup-agents] >> text=Scripted agent" },
		],
	},

	// The workspace frame around the canvas: header, sidebars, footer popovers, bottom panel, dialogs.
	{ id: "workspace", path: "/:org/w/:workspace", waitFor: "[data-bid]", needsStack: true, as: "alex" },
	{
		id: "workspace-history",
		path: "/:org/w/:workspace",
		waitFor: "[role='dialog'][aria-label='Workspace history'] li",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-bid]" }, { click: "[data-footer-history] button" }],
	},
	{
		id: "workspace-terminal",
		path: "/:org/w/:workspace",
		waitFor: ".xterm",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-bid]" }, { click: "footer >> text=Terminal" }, { waitFor: "[data-panel='terminal'] .xterm-rows" }],
	},
	{
		id: "workspace-share",
		path: "/:org/w/:workspace",
		waitFor: "[data-dialog='share'] [data-share-org-access]",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-bid]" }, { click: "header >> text=Share" }],
	},
	{
		id: "workspace-settings",
		path: "/:org/w/:workspace",
		waitFor: "[data-dialog='workspace-settings'] input[name='workspace-name']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-bid]" }, { click: "[aria-label='Workspace settings']" }],
	},
	{
		id: "org-workspaces-new",
		path: "/:org",
		waitFor: "[data-dialog='new-workspace'] [role='radio']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-page='workspaces'] h1" }, { click: "text=+ New workspace" }],
	},

	// Reading and editing code: the repository explorer in the Expand overlay, the file workbench and the git view.
	{
		id: "workspace-repo-explorer",
		path: "/:org/w/:workspace",
		waitFor: "[data-repo-explorer] [data-explorer-code] [aria-label='Line 1']",
		needsStack: true,
		as: "alex",
		steps: [{ waitFor: "[data-canvas][data-sync='synced'] [data-bid]" }, { click: "[data-bid] >> text=Explore & extract files" }],
	},
	{ id: "workspace-files", path: "/:org/w/:workspace/files", waitFor: "[data-file-workbench] [data-code-editor][data-ready='true'] .view-line", needsStack: true, as: "alex" },
	{ id: "workspace-git", path: "/:org/w/:workspace/git", waitFor: "[data-git-view] [data-worktree] [role='listbox']", needsStack: true, as: "alex" },
];
