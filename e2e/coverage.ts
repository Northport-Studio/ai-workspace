/**
 * Which browser journeys a changed file can break, for `bun run e2e:changed`
 * (scripts/e2e-changed.ts, logic in scripts/lib/e2e-select.ts).
 *
 * The journeys drive a browser, so their real dependencies cannot be read off
 * their imports. Instead each changed file is matched against RULES, top to
 * bottom; the first rule that matches decides:
 *
 *   run: ["canvas", "notes"]   those e2e files (names without `.test.ts`)
 *   run: "all"                 every e2e file (shared infrastructure)
 *   run: "none"                no e2e file (docs, unit tests, build tooling)
 *
 * Before the rules, two things are automatic: a changed e2e file runs itself,
 * and a changed file that an e2e file imports (directly or through other
 * files, e.g. `e2e/harness.ts` → `apps/web/scripts/stack.ts`) runs that e2e
 * file. A changed file no rule matches runs everything and is printed as
 * "unmapped": add it here. Put specific paths above the folder they sit in.
 *
 * Globs are Bun globs, relative to the repository root. `[` and `]` are
 * character classes in a glob: match route folders like `[org]` with `*`.
 */
export type Run = "all" | "none" | readonly string[];

export interface Rule {
	paths: readonly string[];
	run: Run;
	/** Why these files map there, printed next to the selection. */
	why: string;
}

/** Everything that happens inside a workspace: the canvas page and what hangs off it. */
const WORKSPACE = ["mobile", "workspace-setup", "canvas", "canvas-tools", "chat", "chat-people", "code", "conflicts", "files", "frame", "groups", "notes", "offline-edits", "screenshot", "settings", "sheets", "smoke", "spec-flow", "webview", "workspace", "keyboard"] as const;
/** Everything that draws or edits blocks on a canvas. */
const CANVAS = ["mobile", "canvas", "canvas-gather", "canvas-view", "canvas-tools", "notes", "groups", "offline-edits", "files", "sheets", "workspace", "spec-flow", "code", "webview", "spec-blocks"] as const;
/** A project (a "container" in code) and its page. */
const PROJECT = ["project-work", "review-digest", "spec-flow", "groups", "settings", "frame", "files", "screenshot", "workspace", "merge-queue", "criteria-ticks", "criteria-priorities", "keyboard", "spec-blocks", "redesign-criteria", "project-page"] as const;
/** The agent answering, in a chat or a project. */
const AGENT = ["chat", "chat-rooms", "chat-people", "spec-flow", "frame", "groups", "runner-load", "runner-settings", "background", "test-progress", "agent-terminal", "publish-port"] as const;

export const RULES: readonly Rule[] = [
	// --- documentation the web app renders: before the documentation rule, so it is not skipped ------------------
	{ why: "the legal pages' text (rendered from docs/legal at build time)", paths: ["docs/legal/*.md"], run: ["smoke"] },
	{ why: "the desktop install page, whose Download section the desktop-download journey reads", paths: ["docs/public/install/desktop.md"], run: ["smoke", "desktop-download"] },
	{ why: "the example mod that mod-runtime installs in a project's .yard/mods and runs", paths: ["docs/public/mods/examples/**"], run: ["mod-runtime"] },
	{
		why: "mods at run time: a project's .yard/mods, the steps (script on the computer, ai through the agent, kv, call, create), the run log's tokens, the box's yard mod run, and a mod's view in a project's Mods tab",
		paths: ["apps/api/src/lib/mods/{runner,steps,project-mods,box-ops,catalog}.ts", "apps/runner/src/mods-*.ts", "apps/web/src/lib/views/{ViewSlot.svelte,data.svelte.ts,mods.svelte.ts}"],
		run: ["mod-runtime"],
	},
	{ why: "a view's frame: its shell page, its message protocol and its renderer", paths: ["apps/web/static/view-frame.html", "packages/shared/src/view/frame.ts", "packages/shared/ui/view/ViewFrame.svelte"], run: ["view-frame", "mod-runtime"] },
	{ why: "the docs pages' text (rendered from docs/public at build time)", paths: ["docs/public/**"], run: ["smoke"] },
	// --- no browser journey depends on these -------------------------------------------------------------------
	{
		why: "documentation",
		paths: ["**/*.md", "docs/**", "LICENSE*", ".editorconfig", ".gitignore", ".dockerignore", "**/.env.example"],
		run: "none",
	},
	{
		why: "unit and integration tests and their fixtures (`bun run test` runs them)",
		paths: ["apps/**/*.test.ts", "packages/**/*.test.ts", "scripts/**/*.test.ts", "**/__fixtures__/**", "apps/api/src/testing/**", "apps/runner/src/testing/**"],
		run: "none",
	},
	{ why: "the CI job that runs the browser tests", paths: [".github/workflows/checks.yml"], run: "all" },
	{ why: "choosing which browser tests to run (its unit test covers it)", paths: ["e2e/coverage.ts", "scripts/e2e-changed.ts", "scripts/lib/e2e-select.ts"], run: "none" },
	{
		why: "deployment, images and build tooling the test stack does not use",
		paths: [
			".github/**",
			"deploy/**",
			"docker-compose*.yml",
			"**/Dockerfile*",
			// The Docker sidecar's entrypoint: the test stack runs no sidecar (no Sysbox).
			"docker/box/yard-dockerd.sh",
			"apps/api/drizzle.config.ts",
			"apps/api/src/db/migrate-cli.ts",
			"scripts/build-runner.ts",
			"scripts/check-docs.ts",
			"scripts/check-catalog.ts",
			"scripts/check-tokens.ts",
			"scripts/dev.ts",
			"scripts/lib/archive.ts",
			"packages/shared/scripts/**",
			"apps/web/scripts/capture.ts",
			"apps/web/scripts/demo.ts",
			"apps/web/scripts/brand.ts",
		],
		run: "none",
	},
	{
		why: "the runner's command line, service and self-update (the test stack starts the runner in-process)",
		paths: ["apps/runner/src/cli.ts", "apps/runner/src/cli/**", "apps/runner/src/service.ts", "apps/runner/src/update.ts", "apps/runner/src/instance-lock.ts", "apps/runner/src/version.ts"],
		run: "none",
	},
	{
		why: "Yard for desktop (its own window, backend and shell; covered by desktop.test.ts and its fixture screenshots, not by the web app's journeys)",
		paths: ["apps/desktop/**", "apps/runner/src/desktop/**", "apps/runner/src/desktop-update.ts"],
		run: "none",
	},
	{
		why: "the setup's checks, installs, error catalog and JSON lines (covered by deps.test.ts, setup-json.test.ts and runner-errors.test.ts)",
		paths: ["apps/runner/src/deps/**", "apps/runner/src/setup-steps.ts", "apps/runner/src/docker-install.ts", "packages/shared/src/runner-errors.ts", "packages/shared/src/release-signing.ts"],
		run: "none",
	},
	{
		why: "local control on a runner's machine: approvals, Pause, the activity log and its socket (control.test.ts runs a runner with it); refused calls reach the terminal and chat journeys",
		paths: ["apps/runner/src/control/**", "packages/shared/src/protocol/control.ts", "apps/api/src/lib/requested-by.ts"],
		run: ["runner-settings", "chat", "agent-terminal"],
	},
	{
		why: "several orgs in one runner process: add-org, org sessions and who owns a data directory (covered by orgs.test.ts, org-sessions.test.ts and the stack test data-safety.test.ts)",
		paths: ["apps/runner/src/orgs.ts", "apps/runner/src/org-sessions.ts", "apps/runner/src/data-dir-owner.ts"],
		run: "none",
	},
	{ why: "the design-system catalog (checked by `bun run check:catalog` and `bun run capture`)", paths: ["apps/web/src/lib/catalog/**", "apps/web/src/routes/design-system/**"], run: "none" },

	// --- shared infrastructure: every journey goes through it ------------------------------------------------------
	{
		why: "dependencies, build and TypeScript setup",
		paths: ["package.json", "**/package.json", "bun.lock", "bunfig.toml", "tsconfig.base.json", "**/tsconfig.json", "apps/web/vite.config.ts", "apps/web/svelte.config.*"],
		run: "all",
	},
	{ why: "the vault construction the browser seals with (its unit test covers Bun)", paths: ["packages/shared/src/vault/**"], run: ["vault-vector"] },
	{ why: "the e2e harness and the test stack", paths: ["e2e/harness.ts", "e2e/helpers.ts", "e2e/tsconfig.json", "apps/web/scripts/stack.ts", "apps/web/scripts/seed.ts", "apps/web/scripts/serve.ts"], run: "all" },
	{
		why: "the wire contract, protocol and client every page uses",
		paths: ["packages/shared/src/contract/**", "packages/shared/src/protocol/**", "packages/shared/src/generated/**", "packages/shared/src/client/**", "packages/shared/src/realtime/**", "packages/shared/src/*.ts"],
		run: "all",
	},
	{
		why: "the API's core: app, auth, middleware, database, sockets, the runner link",
		paths: [
			"apps/api/src/*.ts",
			"apps/api/src/auth/password.ts",
			"apps/api/src/auth/session.ts",
			"apps/api/src/middleware/**",
			"apps/api/src/db/**",
			"apps/api/drizzle/**",
			"apps/api/src/ws/**",
			"apps/api/src/v1/index.ts",
			"apps/api/src/v1/auth.ts",
			"apps/api/src/v1/health.ts",
			"apps/api/src/v1/test-support.ts",
			"apps/api/src/v1/workspaces.ts",
			"apps/api/src/v1/workspace-content.ts",
			"apps/api/src/lib/link-registry.ts",
			"apps/api/src/lib/dto.ts",
			"apps/api/src/lib/scope.ts",
			"apps/api/src/lib/workspace-scope.ts",
			"apps/api/src/lib/workspaces.ts",
			"apps/api/src/lib/one-time.ts",
			"apps/api/src/lib/rate-limit.ts",
			"apps/api/src/lib/redact.ts",
			"apps/api/src/lib/secretbox.ts",
			"apps/api/src/lib/master-key.ts",
			"apps/api/src/lib/openapi.ts",
		],
		run: "all",
	},
	{
		why: "the runner's core: link, calls, config, state, boxes and the file jail",
		paths: [
			"apps/runner/src/runner.ts",
			"apps/runner/src/link.ts",
			"apps/runner/src/rpc.ts",
			"apps/runner/src/config.ts",
			"apps/runner/src/state.ts",
			"apps/runner/src/persist.ts",
			"apps/runner/src/exec.ts",
			"apps/runner/src/log.ts",
			"apps/runner/src/capabilities.ts",
			"apps/runner/src/box/**",
			"apps/runner/src/fs/**",
			"apps/runner/src/posix/**",
		],
		run: "all",
	},
	{
		why: "the sidebar stays put across pages; the uniform tabs and their card",
		paths: ["apps/web/src/lib/workspace/tab-card.ts", "packages/shared/ui/resource/TabCard.svelte", "packages/shared/ui/resource/Tabs.svelte", "apps/web/src/lib/workspace/sidebar.svelte.ts"],
		run: ["sidebar-steady", "frame", "mobile"],
	},
	{
		why: "split panes: the layout, the line between panes, drops on a pane's edge or strip, Reset layout",
		paths: ["apps/web/src/lib/workspace/layout.{ts,svelte.ts}", "packages/shared/ui/app/{PaneGrid,PaneTabs,PaneDropZone}.svelte"],
		run: ["panes", "mobile", "pane-sizes"],
	},
	{
		why: "sub-projects: a report's follow-ups made into sub-projects, nested under their parent",
		paths: ["apps/web/src/lib/container/{ReportCard.svelte,project-report.svelte.ts}", "apps/web/src/lib/project/ProjectMenu.svelte"],
		run: ["sub-projects", "project-page"],
	},
	{
		why: "Resources, a repository's file in a tab, what a selection offers, and the one drag behaviour",
		paths: ["apps/web/src/lib/workspace/drag.svelte.ts", "apps/web/src/lib/workspace/DragLayer.svelte", "apps/web/src/lib/workspace/context-tray.svelte.ts", "apps/web/src/lib/code/repo-file.svelte.ts", "apps/web/src/lib/code/RepoFilePage.svelte", "apps/web/src/routes/(app)/*/w/*/repos/*/file/**", "packages/shared/ui/resource/**", "packages/shared/ui/dnd/**"],
		run: ["drag", "frame", "home"],
	},
	{
		why: "the layout at phone and narrow widths: the reactive viewport, the breakpoints, the frame's drawer and sheets",
		paths: ["apps/web/src/lib/state/viewport.svelte.ts", "apps/web/src/lib/state/layout.svelte.ts", "packages/shared/ui/breakpoints.ts", "packages/shared/ui/app/Drawer.svelte", "packages/shared/ui/app/Sheet.svelte"],
		run: ["mobile", "workspace", "canvas-tools", "frame", "smoke"],
	},
	{
		why: "the web app's shell: root layouts, API client, sign-in state, navigation, realtime",
		paths: [
			"apps/web/src/*",
			"apps/web/src/routes/+layout.*",
			"apps/web/src/routes/(app)/+layout.*",
			"apps/web/src/routes/(app)/*/w/*/+layout.svelte",
			"apps/web/src/lib/api.ts",
			"apps/web/src/lib/env.ts",
			"apps/web/src/lib/no-page-zoom.ts",
			"apps/web/src/lib/realtime/**",
			"apps/web/src/lib/state/auth.svelte.ts",
			"apps/web/src/lib/format/nav.ts",
			"apps/web/src/lib/state/layout.svelte.ts",
			"apps/web/src/lib/state/toasts.svelte.ts",
			"apps/web/src/lib/state/orgs.svelte.ts",
			"apps/web/src/lib/state/workspace.svelte.ts",
			"apps/web/src/lib/state/workspaces.svelte.ts",
		],
		run: "all",
	},
	{
		why: "design tokens, base styles and the components every page is made of",
		paths: ["packages/shared/ui/*.css", "packages/shared/ui/*.svelte", "packages/shared/ui/*.ts", "packages/shared/ui/controls/**"],
		run: "all",
	},

	// --- the top bar of organisation and workspace pages, its menus and the command palette -------------------------
	{
		why: "the top bar (switchers, rich menus, search, account) and the project grouping its menus and the home page use",
		paths: ["packages/shared/ui/app/TopNav.svelte", "packages/shared/ui/app/NavMenu.svelte", "packages/shared/ui/app/CommandPalette.svelte", "apps/web/src/lib/workspace/AppTopBar.svelte", "packages/shared/ui/app/ContextSwitcher.svelte", "packages/shared/ui/app/AccountPanel.svelte", "packages/shared/ui/app/PresenceStack.svelte", "apps/web/src/lib/workspace/top-bar.ts", "apps/web/src/lib/workspace/nav.svelte.ts", "apps/web/src/lib/workspace/project-groups.ts"],
		run: ["org", "workspace", "frame", "walkthrough", "smoke", "keyboard"],
	},

	// --- the marketing site and signing in ---------------------------------------------------------------------
	{ why: "the public pages", paths: ["apps/web/src/routes/+page.*", "apps/web/src/routes/pricing/**", "packages/shared/ui/sizing/**", "apps/web/src/routes/(legal)/**", "apps/web/src/routes/(docs)/**", "apps/web/src/lib/docs/**", "apps/web/src/lib/marketing/**", "apps/web/static/**", "packages/shared/ui/app/MarketingNav.svelte", "packages/shared/ui/app/FeatureCard.svelte"], run: ["smoke", "desktop-download"] },
	{ why: "app redirect", paths: ["apps/web/src/routes/app/**"], run: ["smoke", "auth"] },
	{
		why: "two-step sign-in",
		paths: ["apps/web/src/routes/(app)/account/security/**", "apps/web/src/lib/state/security.svelte.ts", "apps/web/src/lib/state/webauthn.ts", "apps/api/src/v1/two-factor.ts", "apps/api/src/auth/totp.ts", "packages/shared/ui/settings/QrCode.svelte", "packages/shared/ui/settings/RecoveryCodes.svelte"],
		run: ["security"],
	},
	{
		why: "email preferences, the unsubscribe page and the email templates",
		paths: ["apps/web/src/routes/(app)/account/email/**", "apps/web/src/routes/(auth)/email/**", "apps/web/src/lib/state/email-preferences.svelte.ts", "apps/api/src/lib/email-layout.ts", "apps/api/src/lib/email-preferences.ts", "apps/api/src/lib/emails.ts", "apps/api/scripts/email-preview.ts"],
		run: ["email"],
	},
	{
		why: "the first steps of a new account (how Yard looks, what the agent reads when nothing is selected), and the account settings dialog with the same choices",
		paths: [
			"apps/web/src/routes/(app)/onboarding/**",
			"apps/web/src/routes/(app)/account/context/**",
			"apps/web/src/lib/onboarding/**",
			"apps/web/src/lib/format/default-context.ts",
			"apps/web/src/lib/account/AccountSettingsDialog.svelte",
			"apps/web/src/lib/account/AppearanceFields.svelte",
			"apps/web/src/lib/account/AppearanceTab.svelte",
			"apps/web/src/lib/account/ChoiceLegend.svelte",
			"apps/web/src/lib/account/ContextTab.svelte",
			"apps/web/src/lib/account/DefaultContextFields.svelte",
			"packages/shared/ui/controls/RadioCard.svelte",
		],
		run: ["onboarding", "auth", "early-access", "settings", "org", "workspace"],
	},
	{ why: "sign-up, sign-in and invites", paths: ["apps/web/src/routes/(auth)/**", "apps/web/src/lib/state/invite.svelte.ts", "packages/shared/ui/app/AuthShell.svelte", "apps/api/src/v1/invites.ts", "apps/api/src/lib/email.ts"], run: ["auth", "security", "smoke", "org", "early-access", "onboarding"] },
	{
		why: "early access: approval gate, waiting screen, approving under People",
		paths: ["apps/web/src/routes/(auth)/early-access/**", "apps/web/src/routes/(app)/+layout.ts", "apps/web/src/routes/(app)/admin/users/**", "apps/web/src/routes/(app)/admin/system/**", "apps/web/src/lib/admin/**", "apps/api/src/lib/early-access.ts", "apps/api/src/middleware/auth.ts", "apps/api/src/v1/admin.ts", "apps/api/src/v1/admin-insights.ts"],
		run: ["early-access", "smoke"],
	},

	// --- account, organization, runners ----------------------------------------------------------------------------
	{
		why: "agent sign-in and credentials",
		paths: [
			"apps/web/src/routes/(app)/account/agents/**",
			"apps/web/src/lib/state/agent-accounts.svelte.ts",
			"apps/web/src/lib/state/agent-defaults.ts",
			"apps/web/src/lib/chat/AgentConnectDialogs.svelte",
			"apps/web/src/lib/chat/AgentLoginTerminal.svelte",
			"apps/web/src/lib/chat/ConnectAgentCard.svelte",
			"apps/web/src/lib/chat/agent-choice.svelte.ts",
			"packages/shared/ui/app/Agent*.svelte",
			"apps/api/src/v1/agent-accounts.ts",
			"apps/api/src/lib/agents.ts",
			"apps/runner/src/agent/login/**",
			"apps/runner/src/agent/creds.ts",
			"docker/box/fake-login.ts",
		],
		run: ["connections", "chat", "chat-people", "spec-flow", "agent-terminal"],
	},
	{
		why: "a workspace's app environments: their section on the Apps page, its row, and their API",
		paths: ["apps/web/src/lib/apps/environments.svelte.ts", "packages/shared/ui/app/EnvironmentRow.svelte", "apps/api/src/v1/app-environments.ts", "apps/api/src/lib/apps/environments.ts", "e2e/stand-in-runner.ts"],
		run: ["app-environments", "apps-page"],
	},
	{
		why: "apps: a project's Apps tab, the workspace's Apps page (its apps, domain, environments and project previews), the team-app sign-in page, and their API",
		paths: [
			"apps/web/src/lib/apps/**",
			"apps/web/src/routes/(app)/*/w/*/apps/**",
			"packages/shared/ui/app/DomainOptionRow.svelte",
			"apps/web/src/routes/(app)/open-app/**",
			"packages/shared/ui/app/AppRow.svelte",
			"packages/shared/ui/app/LogView.svelte",
			"packages/shared/ui/app/DbTableView.svelte",
			"packages/shared/ui/app/EnvEditor.svelte",
			"apps/api/src/v1/apps.ts",
			"apps/api/src/v1/app-config.ts",
			"apps/api/src/v1/app-env.ts",
			"apps/api/src/lib/apps/**",
		],
		run: ["apps", "apps-page", "app-environments", "settings"],
	},
	{
		why: "private previews of ports in a project's box (docs/previews.md): the Ports view, the chat's Open buttons and their API; the path itself is covered by apps/runner/src/previews-stack.test.ts",
		paths: ["apps/web/src/lib/container/previews.svelte.ts", "apps/web/src/lib/container/PortsPanel.svelte", "apps/api/src/v1/previews.ts", "apps/api/src/lib/previews.ts"],
		run: ["project-page", "background", "publish-port"],
	},
	{
		why: "publishing a port of a box on the hosting runner (docs/previews.md, Publishing a port): the chat's notice, the publish dialog and their API; the routes, relay and sign-in are covered by apps/api/src/lib/published-ports.test.ts and apps/runner/src/hosting/published.test.ts",
		paths: ["apps/web/src/lib/container/PublishPortDialog.svelte", "packages/shared/ui/app/PortNotice.svelte", "apps/api/src/lib/published-ports.ts", "apps/runner/src/hosting/published.ts"],
		run: ["publish-port", "background"],
	},
	{
		why: "setting up apps with the agent: the app cards in the chat, their confirm route, and the scripted agent's proposals",
		paths: ["apps/web/src/lib/chat/app-proposals.svelte.ts", "apps/web/src/lib/chat/AppProposalsDialog.svelte", "apps/web/src/lib/apps/setup.ts", "packages/shared/ui/app/AppProposalCard.svelte", "apps/api/src/v1/app-proposals.ts", "docker/box/fake-agent.ts", "apps/web/src/lib/workspace/view-tabs.ts"],
		run: ["apps", "chat"],
	},
	{
		why: "GitHub, repositories and pull requests",
		paths: [
			"apps/web/src/routes/(app)/account/github/**",
			"apps/web/src/lib/repos/**",
			"apps/web/src/routes/(app)/setup/**",
			"apps/web/src/routes/(app)/*/settings/repositories/**",
			"apps/web/src/lib/org-settings/RepositoriesSection.svelte",
			"apps/web/src/lib/state/github.svelte.ts",
			"apps/web/src/lib/state/setup.svelte.ts",
			"apps/web/src/lib/state/repos.svelte.ts",
			"packages/shared/ui/resource/ResourceRow.svelte",
			"apps/api/src/v1/github.ts",
			"apps/api/src/v1/github-signin.ts",
			"apps/api/src/v1/repos.ts",
			"apps/api/src/lib/github/**",
			"apps/api/src/lib/repos.ts",
		],
		run: ["connections", "spec-flow", "groups", "code", "repo-status"],
	},
	{
		why: "API keys and the CLI sign-in page (their settings frames are what the org and security journeys open)",
		paths: ["apps/web/src/routes/(app)/account/api-keys/**", "apps/web/src/routes/(app)/*/settings/api-keys/**", "apps/web/src/routes/(app)/cli/**", "apps/web/src/lib/state/api-keys.svelte.ts", "apps/web/src/lib/state/cli-login.svelte.ts", "apps/web/src/lib/settings/ApiKeysPanel.svelte", "packages/shared/ui/settings/ApiKeySecret.svelte", "apps/api/src/v1/api-keys.ts", "apps/api/src/v1/cli-login.ts", "apps/api/src/lib/api-keys.ts"],
		run: ["org", "security"],
	},
	{
		why: "a runner's Hosting settings (a tab of its settings, its domain's records) and the old Hosters links that redirect to it",
		paths: ["apps/web/src/lib/state/runner-hosting.svelte.ts", "apps/web/src/lib/runners/RunnerHostingSettings.svelte", "packages/shared/ui/app/DnsRecordList.svelte", "packages/shared/ui/app/DomainStatus.svelte", "apps/web/src/routes/(app)/*/hosters/**", "apps/api/src/lib/hosting-domains.ts", "apps/api/src/lib/hosting.ts"],
		run: ["apps", "apps-page", "org"],
	},
	{ why: "Admin → Public hosting (no journey of its own: the smoke journey proves the app still loads; hosting-edge.test.ts covers the API)", paths: ["apps/web/src/routes/(app)/admin/public-hosting/**", "apps/web/src/routes/(app)/admin/hosters/**", "apps/web/src/lib/admin/public-hosting.svelte.ts", "apps/api/src/v1/public-hosting.ts"], run: ["smoke"] },
	{ why: "hosting on the runner: apps, the proxy, the tunnel and the edge (full-stack tests cover them)", paths: ["apps/runner/src/hosting/**", "apps/runner/src/cli/hosting.ts", "apps/runner/src/cli/hoster.ts"], run: "none" },
	{
		why: "removed when hosting became part of runners: the old daemon, its link, routes and page state (nothing imports them any more)",
		paths: ["apps/runner/src/hoster/**", "apps/api/src/v1/hosters.ts", "apps/api/src/ws/hoster-link.ts", "apps/api/src/lib/hoster-domain.ts", "apps/web/src/lib/state/hosters.svelte.ts", "packages/shared/ui/app/HosterRow.svelte"],
		run: "none",
	},
	{ why: "several API processes (full-stack tests cover them; CLUSTER is off in the browser stack)", paths: ["apps/api/src/lib/cluster/**"], run: "none" },
	{ why: "comments on blocks and in the spec pane", paths: ["apps/web/src/lib/comments/**", "packages/shared/ui/comments/**", "apps/api/src/v1/comments.ts"], run: ["canvas", "spec-flow"] },
	{ why: "the Feedback button in the headers", paths: ["apps/web/src/lib/feedback/**", "packages/shared/ui/app/FeedbackDialog.svelte"], run: ["smoke", "workspace", "feedback"] },
	{
		why: "a workspace's Feedback page, its hosted form, what is made from an entry or from several selected ones in the Make dialog (Prototype, Write spec, New project, one or one per entry, and the links they keep), and Admin, Feedback, where Yard's in-app feedback is sent to a workspace",
		paths: ["apps/web/src/routes/(app)/*/w/*/feedback/**", "apps/web/src/routes/(app)/admin/feedback/**", "apps/web/src/lib/feedback/{inbox.svelte.ts,made.ts,make-dialog.svelte.ts,MakeFeedbackDialog.svelte}", "apps/web/src/lib/library/make-prototype.svelte.ts","apps/api/src/v1/feedback-inbox.ts", "apps/api/src/lib/feedback-inbox.ts", "apps/api/src/lib/feedback-form-page.ts", "apps/api/src/db/schema/feedback.ts"],
		run: ["feedback"],
	},
	{
		why: "storage buckets: the settings page and the bucket choice when a workspace is made",
		paths: ["apps/web/src/lib/state/buckets.svelte.ts", "apps/web/src/lib/settings/BucketsPanel.svelte", "apps/api/src/v1/buckets.ts", "apps/api/src/lib/storage-migration.ts"],
		run: ["settings", "org"],
	},
	{
		why: "the instance admin panel (no journey of its own yet: the smoke journey proves the app still loads)",
		paths: ["apps/web/src/routes/(app)/admin/**", "apps/web/src/lib/admin/**", "apps/api/src/v1/admin.ts", "apps/api/src/lib/admin.ts"],
		run: ["smoke"],
	},
	{ why: "account pages", paths: ["apps/web/src/routes/(app)/account/*", "apps/web/src/routes/(app)/OneTimeLink.svelte"], run: ["org", "security", "connections"] },
	{ why: "a runner's vault approval card: the Runners panel outlines it for the chat's Approve vault access link", paths: ["packages/shared/ui/app/RunnerVaultApproval.svelte"], run: ["vault-approval", "org"] },
	{
		why: "Yard for desktop's downloads: the workspace footer's Desktop app button and popover, the buttons the Connect dialog shares, the docs' live Download section",
		paths: ["apps/web/src/lib/runners/{DesktopDownloadButtons,DesktopDownloadsLive}.svelte", "apps/web/src/lib/workspace/{WorkspaceFooter.svelte,workspace-footer.svelte.ts}"],
		run: ["desktop-download", "runners", ...WORKSPACE],
	},
	{
		why: "the Runners pill and panel over every page, Connect a machine and its /connect confirmation, a workspace's allowed runners (its Runners settings, the runner pickers) and a project's Needs card with the remote runs behind it",
		paths: [
			"apps/web/src/lib/runners/{RunnersPanel.svelte,runners-panel.svelte.ts,ConnectMachineDialog.svelte,ConnectMachineSteps.svelte,connect-machine.svelte.ts,workspace-runners.svelte.ts,settings-param.ts}",
			"apps/web/src/routes/(app)/connect/**",
			"apps/web/src/lib/state/runner-connect.svelte.ts",
			"apps/web/src/lib/settings/RunnerTab.svelte",
			"packages/shared/ui/app/{RunnersPill,RunnerPicker,SidePanel}.svelte",
			"packages/shared/ui/container/NeedsCard.svelte",
			"apps/api/src/v1/runner-connect.ts",
			"apps/api/src/v1/remote-runs.ts",
			"apps/api/src/lib/remote-runs.ts",
		],
		run: ["runners", "org", "workspace", "frame", "walkthrough", "vault-approval", "settings", "apps"],
	},
	{
		why: "runners",
		paths: ["apps/web/src/routes/(app)/*/runners/**", "apps/web/src/lib/state/runners.svelte.ts", "packages/shared/ui/app/RunnerRow.svelte", "apps/api/src/v1/runners.ts", "apps/api/src/v1/runner-promotions.ts", "apps/api/src/lib/runner-promotion.ts", "apps/api/src/lib/official-runners.ts", "apps/api/src/lib/runner-devices.ts", "apps/api/src/v1/runner-releases.ts", "apps/api/src/lib/runner-dist.ts", "apps/api/src/lib/install-scripts.ts", "apps/api/src/lib/local-runner.ts"],
		run: ["org", "runners", "settings", "runner-load", "runner-settings", "runner-promotion", "vault-approval"],
	},
	{
		why: "the runner's load gate: its settings, the queue view, and what the chat says while a turn waits for load",
		paths: ["apps/web/src/lib/runners/**", "apps/web/src/lib/format/runners.ts", "apps/web/src/routes/(app)/admin/runners/**", "apps/runner/src/load.ts", "apps/runner/src/host-stats.ts", "apps/runner/src/box/manager.ts"],
		run: ["runner-load", "runner-settings", "settings", "org", "runners", "runner-promotion", "vault-approval"],
	},
	{ why: "archived workspaces and recovering them", paths: ["apps/web/src/lib/archived/**", "apps/web/src/lib/workspace/RecoverDialog.svelte", "apps/web/src/lib/workspace/recover.svelte.ts"], run: ["org", "workspace"] },
	{ why: "history (the workspace's own remote)", paths: ["apps/web/src/lib/state/history.svelte.ts", "packages/shared/ui/app/HistoryList.svelte", "apps/api/src/lib/history-remote.ts"], run: ["org", "workspace"] },
	{
		why: "organization settings",
		paths: [
			"apps/web/src/routes/(app)/*/settings/**",
			"apps/web/src/lib/org-settings/**",
			"apps/web/src/routes/(app)/*/+layout.svelte",
			"apps/web/src/routes/(app)/*/+page.svelte",
			"apps/web/src/lib/settings/org-usage.svelte.ts",
			"apps/web/src/lib/state/storage.svelte.ts",
			"apps/web/src/lib/format/retention.ts",
			"apps/web/src/lib/format/settings-sections.ts",
			"packages/shared/ui/app/MemberRow.svelte",
			"packages/shared/ui/app/PageHeader.svelte",
			"apps/api/src/v1/orgs.ts",
			"apps/api/src/v1/storage.ts",
			"apps/api/src/lib/storage.ts",
			"apps/api/src/lib/retention.ts",
			"apps/api/src/lib/s3-presign.ts",
		],
		run: ["pane-sizes", "org", "auth", "frame", "workspace", "connections", "chat"],
	},

	// --- inside a workspace ------------------------------------------------------------------------------------
	{
		why: "two people changing the same file: merging and the conflict review",
		paths: ["apps/web/src/routes/(app)/*/w/*/conflicts/**", "apps/web/src/lib/conflicts/**", "packages/shared/ui/conflicts/**", "packages/shared/ui/conflicts.ts", "packages/shared/src/merge/**", "apps/api/src/v1/conflicts.ts", "apps/api/src/lib/conflicts.ts", "apps/runner/src/conflicts/**"],
		run: ["conflicts", "files", "notes", "offline-edits"],
	},
	{
		why: "link blocks and the pages they show",
		paths: ["apps/web/src/lib/canvas/blocks/Link.svelte", "apps/web/src/lib/canvas/LinkDialog.svelte", "packages/shared/ui/canvas/LinkBlock.svelte", "apps/web/scripts/preview-fixture.ts"],
		run: ["webview", "canvas"],
	},
	{
		why: "screenshots in a project",
		paths: ["apps/web/src/lib/container/ScreenshotPopover.svelte", "apps/web/src/lib/container/screenshot.svelte.ts", "apps/api/src/v1/screens.ts", "docker/box/yard-shot.ts", "docker/box/yard-display.sh", "docker/box/free"],
		run: ["screenshot"],
	},
	{ why: "taking files into a project", paths: ["apps/web/src/lib/container/TakeFilesDialog.svelte", "apps/web/src/lib/container/take-files.svelte.ts", "apps/web/src/lib/files/take-blocks.ts"], run: ["files", "spec-flow", "groups"] },
	{ why: "what opens in place over a pane", paths: ["apps/web/src/lib/workspace/pane.svelte.ts", "apps/web/src/lib/workspace/pane-ref.ts", "apps/web/src/lib/workspace/PaneHost.svelte", "apps/web/src/lib/workspace/PaneContent.svelte", "packages/shared/ui/resource/PaneOverlay.svelte", "apps/web/src/lib/state/commit-diff.svelte.ts"], run: ["pane-overlay", "project-work"] },
	{ why: "a project's page: its system, tabs, next step and Changes", paths: ["apps/web/src/lib/project/**", "packages/shared/ui/container/{NextStepBar,RepoCard,RepoCards,BranchesPanel,ProofChecks,ProjectHeader,CommitPicker,CommitBox}.svelte", "apps/web/src/routes/(app)/[org]/w/[workspace]/c/[container]/**", "apps/web/src/lib/code/git.svelte.ts"], run: ["pane-sizes", "project-work", "project-page", "spec-flow", "code", "merge-queue", "conflicts", "spec-pictures", "screens-review"] },
	{
		why: "reviewing a project's diff: comments on lines, Send to the agent, Revert this change",
		paths: ["apps/web/src/lib/project/{ProjectChanges.svelte,diff-review.svelte.ts}", "apps/web/src/lib/code/{DiffFile.svelte,diff.ts,git.svelte.ts}", "packages/shared/ui/container/DiffLines.svelte", "packages/shared/ui/comments/DiffThread.svelte", "apps/api/src/v1/{comments,fs}.ts", "apps/runner/src/git/{hunk,ops}.ts"],
		run: ["diff-review", "project-work"],
	},
	{ why: "the spec", paths: ["apps/web/src/lib/container/SpecPane.svelte", "apps/web/src/lib/container/spec-refs.svelte.ts", "packages/shared/ui/container/Spec*.svelte", "packages/shared/ui/container/PlanCard.svelte", "packages/shared/ui/container/CriteriaProgress.svelte", "packages/shared/ui/container/OpenCriteriaCard.svelte", "apps/web/src/lib/container/progress.ts"], run: ["spec-flow", "frame", "background", "spec-pictures"] },
	{
		why: "terminals",
		paths: ["apps/web/src/lib/terminal/**", "packages/shared/ui/container/TerminalFrame.svelte", "apps/api/src/lib/terminals.ts", "apps/runner/src/pty/**", "apps/runner/src/direct/**", "apps/api/src/lib/direct-tickets.ts", "docker/box/yard-pty.py", "apps/api/src/lib/box-cli.ts", "docker/box/yard.ts"],
		run: ["frame", "workspace", "code", "connections", "agent-terminal"],
	},
	{
		why: "code views and git",
		paths: ["apps/web/src/routes/(app)/*/w/*/git/**", "apps/web/src/lib/code/**", "apps/web/src/lib/canvas/blocks/Code.svelte", "packages/shared/ui/canvas/{CodeLines,FileBlock,JsonTree}.svelte", "packages/shared/ui/container/{CodeView,CommitBox,CommitList,Diff*,GitCard,GitActionBar,GitOperationDialog,FilePathBar,PaperFileTree,PaperPane,WorktreeChecklist}.svelte", "packages/shared/ui/app/GitPanelRow.svelte", "apps/runner/src/git/**", "docker/box/askpass.sh"],
		run: ["pane-sizes", "code", "files", "spec-flow", "groups", "workspace"],
	},
	{
		why: "the review digest of a project in Review: the runner's analysis, its API and read ticks, the brief, the ledger and the plain diff",
		paths: ["apps/runner/src/review/**", "apps/api/src/lib/review.ts", "apps/api/src/lib/review-explain.ts", "apps/api/src/lib/review-context.ts", "apps/api/src/v1/review.ts", "apps/web/src/lib/review/**", "packages/shared/ui/review/**", "packages/shared/ui/review.ts", "packages/shared/src/review/**", "packages/shared/src/contract/review.ts"],
		run: ["review-digest", "project-page"],
	},
	{
		why: "several rows of a sidebar section selected at once (docs, prototypes, canvases, pinned, repositories) and the selection bar's actions",
		paths: ["apps/web/src/lib/workspace/nav-bulk.svelte.ts", "packages/shared/ui/controls/SelectionBar.svelte", "apps/web/src/lib/workspace/selection.svelte.ts", "apps/web/src/lib/workspace/WorkspaceNavHost.svelte", "packages/shared/ui/app/WorkspaceNav.svelte"],
		run: ["drops", "sidebar-select", "merge-queue"],
	},
	{
		why: "Undo after a delete: the toast's 10 s window, or the removed row in a list's place (Feedback), ⌘Z, held-back deletes committed when it ends (the Files list, the sidebar's selection, a sheet's Remove from sheet)",
		paths: ["apps/web/src/lib/state/undo-delete.svelte.ts", "apps/web/src/lib/state/countdown.ts", "apps/web/src/lib/state/sheets.svelte.ts"],
		run: ["files", "sidebar-select", "canvas", "feedback"],
	},
	{
		why: "the merge queue: queuing from the sidebar's selection, and the server merging one project at a time",
		paths: ["apps/web/src/lib/workspace/selection.svelte.ts", "packages/shared/ui/container/QueueMergeDialog.svelte", "apps/web/src/lib/container/merge-queue.ts", "apps/api/src/lib/merge-queue.ts", "apps/api/src/v1/merge-queue.ts"],
		run: ["merge-queue", "spec-flow"],
	},
	{ why: "the workspace's sidebar: the rail of places with its badges and the list of the place on screen (Home, Work, the Library, a canvas's outline, Live, Chats, Files, Feedback), the rows' ⋯ menus", paths: ["apps/web/src/lib/workspace/WorkspaceNavHost.svelte", "packages/shared/ui/app/WorkspaceNav.svelte", "packages/shared/ui/app/PlaceRail.svelte", "apps/web/src/lib/workspace/{rail,place-lists}.ts", "packages/shared/ui/app/NavItemMenu.svelte", "apps/web/src/lib/workspace/nav-items.svelte.ts", "apps/web/src/lib/workspace/places.ts", "apps/web/src/lib/workspace/nav-tree.svelte.ts", "packages/shared/ui/app/ProjectStateCard.svelte"], run: [...WORKSPACE, "merge-queue", "redesign-criteria", "home", "docs", "work-dock", "doc-page", "prototypes", "prototype-project", "apps-page", "insights", "monitor-drafts", "doc-chats"] },
	{
		why: "the project a prototype is in: the strip over its head, Link to a project, the breadcrumb through Work, the sidebar's marks, and the rows under the Work place",
		paths: ["apps/web/src/lib/prototypes/{projects.ts,PrototypePage.svelte,prototype-page.svelte.ts}", "packages/shared/ui/canvas/{PrototypeProjectStrip,PrototypeHeader}.svelte", "apps/web/src/lib/workspace/WorkspaceNavHost.svelte", "packages/shared/ui/app/WorkspaceNav.svelte", "apps/web/src/lib/workspace/nav-items.svelte.ts"],
		run: ["prototype-project"],
	},
	{
		why: "spec blocks on a canvas, their panel, the thin lines and the one Add menu",
		paths: ["packages/shared/ui/canvas/{SpecBlock,SpecPanel,AddMenu}.svelte", "packages/shared/src/canvas/spec.ts", "apps/web/src/lib/canvas/{spec-blocks.svelte.ts,BoardSpecPanel.svelte}", "apps/web/src/lib/canvas/blocks/Spec.svelte"],
		run: ["spec-blocks", "canvas-tools", "spec-flow", "redesign-criteria"],
	},
	{
		why: "starting work: the one work composer (Home, a canvas's bar, the ⌘J dock and its Start work button), its draft, where it starts from on a doc's page, and its context selector",
		paths: [
			"apps/web/src/lib/workspace/{StartBox.svelte,StartPopovers.svelte,start-composer.svelte.ts,work-draft.svelte.ts,context-ref.ts,request-repos.ts,ContextDialog.svelte,context-dialog.svelte.ts}",
			"apps/web/src/lib/library/work-place.ts",
			"packages/shared/ui/app/{WorkDockHead,StartWorkButton}.svelte",
			"packages/shared/ui/app/composer/**",
		],
		run: ["work-dock", "doc-page", "composer", "home", "investigations", "stats", "canvas-tools", "prototypes", "prototype-page", "keyboard", "mobile", "workspace", "redesign-criteria", "spec-flow"],
	},
	{
		why: "the block picker (a project's Add blocks and its chat's Attach › Blocks, the spec dialog, Insights): the library's items, canvases, whole things",
		paths: ["apps/web/src/lib/workspace/{ContextDialog.svelte,ContextBlocksPane.svelte,context-dialog.svelte.ts}"],
		run: ["project-page", "spec-flow", "insights"],
	},
	{
		why: "Home, its work composer and the getting-started guide",
		paths: [
			"apps/web/src/routes/(app)/*/w/*/+page.svelte",
			"apps/web/src/routes/(app)/*/w/*/start/**",
			"apps/web/src/lib/workspace/home.svelte.ts",
			"apps/web/src/lib/workspace/{home-lists,start-hint,intent}.ts",
			"apps/web/src/routes/(app)/*/w/*/pinned/**",
			"packages/shared/ui/app/{FirstRun,HomeList}.svelte",
			"apps/api/src/lib/quick-start.ts",
		],
		run: ["home", "investigations", "stats", "canvas-tools", "prototypes", "keyboard", "mobile", "workspace", "redesign-criteria"],
	},
	{
		why: "what is left of goals (removed): the nav rows and the removed goal block a canvas still shows",
		paths: [
			"apps/api/src/lib/goals/**",
			"apps/web/src/lib/goals/**",
			"apps/web/src/lib/state/goals.svelte.ts",
			"apps/web/src/lib/workspace/nav-items.svelte.ts",
			"apps/web/src/lib/workspace/nav-bulk.svelte.ts",
			"packages/shared/ui/app/NavItemMenu.svelte",
			"apps/web/src/routes/(app)/*/w/*/g/**",
			"apps/web/src/lib/canvas/goal-placement.svelte.ts",
			"apps/web/src/lib/canvas/blocks/Goal.svelte",
			"packages/shared/ui/app/{PlanChangeCard,AppConfigDiff}.svelte",
			"packages/shared/ui/board/**",
			"packages/shared/ui/canvas/{GoalBlock,DecisionsBlock}.svelte",
		],
		run: ["home", "docs"],
	},
	{
		why: "investigations: the question, its tab and its own chat, the bar over the tab, going on from one, and a failing check's Investigate",
		paths: [
			"apps/api/src/v1/investigations.ts",
			"apps/api/src/lib/chat/investigations.ts",
			"apps/web/src/lib/workspace/{investigation.svelte.ts,investigations.ts}",
			"packages/shared/ui/app/InvestigationBar.svelte",
		],
		run: ["investigations", "home", "monitors"],
	},
	{
		why: "Actions: the sidebar entry, the Actions page (list, runs, tools & files, secrets), an action's page and form, a run, the editor, Settings › Actions, and the API and runner behind them",
		paths: [
			"apps/web/src/routes/(app)/*/w/*/actions/**",
			"apps/web/src/lib/actions/**",
			"apps/web/src/lib/settings/{ActionsTab.svelte,actions.svelte.ts}",
			"packages/shared/ui/actions/**",
			"packages/shared/ui/actions.ts",
			"packages/shared/src/contract/actions.ts",
			"apps/api/src/v1/actions.ts",
			"apps/api/src/lib/actions/**",
			"apps/runner/src/actions/**",
		],
		run: ["actions"],
	},
	{
		why: "Insights: the page of stats with its chat, field access (a stat's own and the tables'), the sources, and what a turn is given of the stats",
		paths: [
			"apps/web/src/routes/(app)/*/w/*/insights/**",
			"apps/web/src/lib/insights/**",
			"apps/web/src/lib/settings/FieldAccessTab.svelte",
			"apps/web/src/lib/monitors/DatabasesSection.svelte",
			"packages/shared/ui/monitors/{InsightCard,ColumnAccessList,StatMenu}.svelte",
			"apps/api/src/v1/insights.ts",
			"apps/api/src/lib/monitors/{insights,context}.ts",
		],
		run: ["insights", "stats", "monitors", "redesign-criteria"],
	},
	{
		why: "stats (the block, the form, its log in the chat panel) and Quick start",
		paths: [
			"packages/shared/ui/canvas/{StatBlock,StatForm}.svelte",
			
			
			"apps/web/src/lib/workspace/home-lists.ts",
			"apps/web/src/lib/canvas/{stat-blocks.svelte.ts,block-chats.svelte.ts,StatDialogs.svelte}",
			"apps/web/src/lib/canvas/blocks/Stat.svelte",
			"apps/web/src/routes/(app)/*/w/*/start/**",
			"apps/web/src/routes/(app)/*/w/*/monitors/insights/**",
			"apps/web/src/routes/(app)/*/w/*/insights/**",
			"apps/web/src/lib/insights/**",
			"apps/web/src/lib/settings/FieldAccessTab.svelte",
			"packages/shared/ui/monitors/{InsightCard,ColumnAccessList,StatMenu}.svelte",
			"apps/api/src/lib/quick-start.ts",
			"apps/api/src/lib/chat/block-chats.ts",
			"apps/api/src/v1/insights.ts",
			"apps/api/src/lib/monitors/insights.ts",
		],
		run: ["stats", "redesign-criteria"],
	},
	{
		why: "prototypes: the gallery block, the review, comments, Refine, and what a spec or a project takes from one",
		paths: [
			"packages/shared/ui/canvas/{PrototypeBlock,PrototypeChangeLog,PrototypePreview,PrototypeRoundRail,ZoomImage}.svelte",
			"packages/shared/ui/canvas/screen-change.ts",
			"packages/shared/ui/canvas/zoom-view.ts",
			"packages/shared/src/canvas/prototype.ts",
			"apps/web/src/lib/canvas/{prototype-blocks.svelte.ts,BoardPrototypes.svelte,ProjectPrototypes.svelte}",
			"apps/web/src/lib/canvas/blocks/Prototype.svelte",
			"apps/runner/src/prototypes.test.ts",
		],
		run: ["prototypes", "redesign-criteria"],
	},
	{
		why: "the workspace suite: Use in… on a message's file, Start a project from a doc's selection, a cycle's weeks on Plan, the calendar",
		paths: [
			"apps/web/src/routes/(app)/*/w/*/{plan,calendar,inbox}/**",
			"apps/web/src/lib/{plan,calendar,messages}/**",
			"apps/web/src/lib/library/StartProjectDialog.svelte",
			"apps/web/src/lib/editor/selection-actions.ts",
			"packages/shared/ui/controls/UseInMenu.svelte",
			"apps/api/src/v1/{cycles,tasks}.ts",
			"packages/shared/src/contract/plan.ts",
		],
		run: ["pane-sizes", "suite-journeys", "sidebar-panes"],
	},
	{
		why: "a conversation docked beside a page: Dock beside, Quote in chat and the doc's discussed passages, a chat's range chosen in the conversation, the sheet at 390px",
		paths: [
			"apps/web/src/lib/messages/{dock.svelte.ts,DockedConversation.svelte,doc-discussions.svelte.ts}",
			"apps/web/src/lib/editor/discussed-passages.ts",
			"apps/web/src/lib/chat/conversation-pick.svelte.ts",
			"packages/shared/ui/app/composer/ConversationRange.svelte",
			"apps/web/src/lib/library/{DocShell,DocPage}.svelte",
		],
		run: ["chat-dock"],
	},
	// --- the workspace's docs ---------------------------------------------------------------------------------------
	{ why: "the uploads/ folder (the Uploads page redirects there), Move to… and the filing rules", paths: ["packages/shared/ui/app/{UploadsTable,FilingRulesDialog,FiledCard}.svelte", "apps/web/src/routes/(app)/*/w/*/uploads/**"], run: ["uploads", "sidebar-panes"] },
	{ why: "a prototype as a page of its own", paths: ["apps/web/src/lib/prototypes/**", "packages/shared/ui/canvas/{PrototypeHeader,PrototypeProgress,PrototypeScreenCard,PrototypeScreenView,ScreenComments}.svelte", "apps/web/src/routes/(app)/*/w/*/prototypes/**"], run: ["prototype-page", "prototypes"] },
	{ why: "an old board address (`/b/<board>/…`), redirected to the workspace's page", paths: ["apps/web/src/routes/(app)/*/w/*/b/**"], run: ["docs", "prototype-page"] },
	{ why: "what can be referred to, pinned to the sidebar and dragged: entity refs, sidebar pins, drag and drop", paths: ["packages/shared/src/entity/**", "packages/shared/ui/dnd/**", "apps/web/src/lib/state/pins.ts", "apps/web/src/lib/state/pins.svelte.ts"], run: ["drops", "home", "pins-agree", "chat", "doc-chats", "canvas-tools", "frame", "docs"] },
	{ why: "the canvases of a workspace and the monitors proposed onto them", paths: ["apps/api/src/lib/canvases.ts", "apps/api/src/v1/monitor-proposals.ts"], run: ["sheets", "canvas", "monitor-drafts"] },
	{ why: "the repositories page and a repository's page (its overview, lists, files)", paths: ["apps/web/src/routes/(app)/*/w/*/repos/**"], run: ["pane-sizes", "connections", "groups", "repo-overview"] },
	{ why: "unread state and subscriptions: bold rows with a dot and an @ count in the sidebar and on tabs, Subscribe in a Linked panel, read on open", paths: ["apps/web/src/lib/workspace/{unread.svelte,unread-section}.ts", "apps/api/src/v1/subscriptions.ts", "apps/api/src/lib/subscriptions.ts", "packages/shared/src/contract/subscription.ts", "packages/shared/ui/links/LinkedPanel.svelte"], run: ["unread", "sidebar-panes"] },
	{ why: "the sidebar's panes and rows, what is dragged from them and every chat's list", paths: ["packages/shared/ui/app/Sidebar.svelte", "apps/web/src/lib/workspace/sidebar.svelte.ts"], run: ["sidebar-rail", "sidebar-panes", "sidebar-select", "files-drag", "chat-list", "context-box"] },
	{ why: "copy and paste of things (a row's Ctrl C, its menu's Copy, the phone's action sheet) and every paste target that takes them as their drop", paths: ["packages/shared/ui/dnd/clipboard.ts", "packages/shared/ui/app/ActionSheet.svelte", "apps/web/src/lib/workspace/hold-sheet.svelte.ts", "apps/web/src/lib/workspace/nav-items.svelte.ts", "packages/shared/ui/app/NavItemMenu.svelte", "packages/shared/ui/app/Sidebar.svelte", "packages/shared/ui/app/Composer.svelte", "packages/shared/ui/app/composer/CommentField.svelte"], run: ["copy-paste", "sidebar-select", "drops"] },
	{ why: "the context box above New project: gathering, its menu, its grip and the group it makes in a doc", paths: ["packages/shared/ui/app/ContextTray.svelte", "apps/web/src/lib/workspace/context-tray.svelte.ts", "apps/web/src/lib/editor/RefGroupView.svelte"], run: ["context-box", "sidebar-panes"] },
	{ why: "the workspace overview (Home): its counts, Pinned and the resource cards", paths: ["apps/web/src/lib/workspace/overview.svelte.ts", "packages/shared/ui/app/{PinnedGrid,OverviewTiles,ResourceCards}.svelte"], run: ["home", "context-box", "repo-overview", "pins-agree"] },
	{ why: "adding to the context from a project's Context tab and an edit proposal", paths: ["packages/shared/ui/draft/**", "apps/web/src/lib/project/{ProjectContext.svelte,attachment-rows.ts}"], run: ["drafts", "context-box"] },
	{ why: "a doc's header and the edits agents make or propose to it: their cards, Accept all, the doc's choice and its list of changes, cards of replies in a doc's chat", paths: ["apps/web/src/lib/chat/doc-edits.svelte.ts", "packages/shared/ui/draft/EditProposalCard.svelte", "apps/web/src/lib/library/{DocPage,DocShell,DocAgentChangesDialog}.svelte", "apps/web/src/lib/chat/{MessageActions,NextStepCards}.svelte", "apps/api/src/lib/doc-edits.ts"], run: ["pane-sizes", "doc-edits", "doc-share"] },
	{ why: "the Screens tab: one screen or all, pins, areas, words, Refine and Implement", paths: ["apps/web/src/lib/project/ProjectScreens.svelte", "apps/web/src/lib/prototypes/**", "packages/shared/ui/canvas/{PrototypeScreenView,ZoomImage}.svelte", "packages/shared/ui/draft/ImplementDialog.svelte"], run: ["screens-review", "spec-pictures"] },
	{ why: "agents, accounts and rules: the Agents settings tab, a project's Crew tab, the prompt to bind an account", paths: ["apps/web/src/lib/crew/**", "apps/web/src/lib/settings/AgentsSettingsTab.svelte", "apps/web/src/lib/project/ProjectCrew.svelte", "packages/shared/ui/resource/RuleCard.svelte"], run: ["crew", "agents-review"] },
	{
		why: "the workspace's Ask before and Who reviews (Agents settings), what agents are told and what merges, and the reviewer's line comments on a project's diff",
		paths: ["apps/web/src/lib/crew/reviewer.ts", "packages/shared/ui/app/composer/AskBeforeField.svelte", "packages/shared/ui/container/ReviewerStatus.svelte", "apps/api/src/lib/diff-reviewer.ts", "apps/api/src/v1/crew.ts"],
		run: ["agents-review", "crew", "diff-review", "merge-queue"],
	},
	{ why: "cards of agents working together: messages, second opinions, steps and findings", paths: ["apps/web/src/lib/chat/{AgentMessageCard,SecondOpinionCard,StepsCard,FindingsTable}*", "packages/shared/ui/app/{AgentMessageCard,SecondOpinionCard,RemoteSessionCard,StepsCard,FindingsTable}.svelte", "apps/web/src/lib/chat/together.svelte.ts"], run: ["crew"] },
	{ why: "the chats of the docs, per doc: the chat column beside a doc (⌘. hides it), its tabs and history", paths: ["apps/web/src/lib/library/{doc-chats.svelte.ts,DocChatsHead.svelte}"], run: ["doc-chats", "composer", "work-dock", "doc-page"] },
	{
		why: "a doc's header and what hangs under it: Add repo, the linked work of projects started from the doc, the agent's questions in the doc",
		paths: [
			"apps/web/src/lib/library/{DocPage.svelte,doc-repos.ts}",
			"packages/shared/ui/app/{LinkedWorkBand,QuestionOption}.svelte",
			"packages/shared/ui/canvas/{DocQuestion,DocAnswered}.svelte",
			"packages/shared/src/doc/question.ts",
		],
		run: ["docs", "doc-chats", "work-dock", "composer", "doc-page"],
	},
	{ why: "a canvas gathering into the workspace: \"From the workspace\" and the items it links", paths: ["apps/web/src/lib/canvas/{gather.ts,GatherDialog.svelte}"], run: ["canvas-gather"] },
	{
		why: "a canvas placed in a doc: its row, quick view and full screen, drawn from the canvas's document or its stored copy",
		paths: ["apps/web/src/lib/canvas/{canvas-preview.svelte.ts,CanvasPreview.svelte}", "apps/web/src/lib/editor/CanvasEmbedView.svelte", "apps/web/src/lib/library/canvas-embed.ts"],
		run: ["canvas-embed", "doc-page"],
	},
	{
		why: "New doc (the Docs page's button and the sidebar's +): the doc is made and opened, the workspace's address does not go on to Home",
		paths: ["apps/web/src/lib/workspace/{new-doc.ts,SectionOverviewPage.svelte,WorkspaceNavHost.svelte}", "apps/web/src/routes/(app)/*/w/*/+page.svelte", "packages/shared/ui/app/SectionOverview.svelte"],
		run: ["new-doc"],
	},
	{
		why: "the workspace's docs: their overview, the doc page and the blocks placed in a doc",
		paths: ["apps/web/src/lib/library/**", "apps/api/src/lib/docs-merge.ts", "apps/web/src/lib/editor/{page-views.svelte.ts,EmbedView.svelte,CardsView.svelte}", "packages/shared/ui/canvas/DocEmbed.svelte", "packages/shared/src/canvas/docs.ts", "apps/runner/src/doc/{docs-files.ts,migrate-docs.ts}"],
		run: ["pane-sizes", "docs", "composer", "doc-chats", "uploads", "prototype-page", "work-dock", "doc-page", "canvas-embed", "doc-code-picker"],
	},
	{
		why: "sharing a doc with a view-only public link (docs/public/features/sharing-and-roles.md): Share… in the doc's menu, its dialog, the Public link chip and the globe on its row, and the page the link opens",
		paths: ["apps/web/src/lib/library/{doc-share.svelte.ts,DocShareDialog.svelte}", "apps/api/src/v1/doc-shares.ts", "apps/api/src/lib/doc-share/**"],
		run: ["doc-share"],
	},
	{ why: "the list view of a tab", paths: ["packages/shared/ui/canvas/{BoardList,ListRow,ListSection}.svelte", "packages/shared/src/canvas/board-outline.ts", "apps/web/src/lib/canvas/{list-rows.ts,board-view.svelte.ts}", "apps/web/src/lib/state/block-index.svelte.ts"], run: ["sheets", "mobile", "canvas-tools", "frame", "redesign-criteria"] },
	{
		why: "the spec page and the project page with their chat column, the Projects page, and files attached to a project",
		paths: [
			"apps/web/src/lib/workspace/{PageWithChat.svelte,chat-pin.ts,ProjectsList.svelte}",
			"apps/web/src/routes/(app)/*/w/*/projects/**",
			"apps/api/src/lib/container-attachments.ts",
		],
		run: ["project-page", "spec-flow", "merge-queue", "investigations"],
	},
	{
		why: "acceptance criteria with areas, priorities and tags: how they are read, counted, shown and what holds the merge",
		paths: [
			"packages/shared/src/criteria.ts",
			"apps/api/src/lib/criteria.ts",
			"apps/api/src/lib/github/pulls.ts",
			"packages/shared/ui/app/container-status.ts",
			"apps/web/src/lib/container/{CriteriaCard,CriteriaTiles,CriterionMarks,PlanTab}.svelte",
			"apps/web/src/lib/container/{project-page,done-bar}.ts",
			"docker/box/fake-agent.ts",
		],
		run: ["criteria-priorities", "criteria-ticks", "merge-queue"],
	},
	{
		why: "projects",
		paths: [
			"apps/web/src/routes/(app)/*/w/*/c/**",
			"apps/web/src/lib/container/**",
			"apps/web/src/lib/state/containers.svelte.ts",
			"packages/shared/ui/container/**",
			"packages/shared/ui/container.ts",
			"packages/shared/ui/app/SidebarContainerRow.svelte",
			"packages/shared/ui/resource/ResourceRow.svelte",
			"apps/api/src/v1/containers.ts",
			"apps/api/src/lib/containers.ts",
			"apps/api/src/lib/naming.ts",
			"apps/runner/src/container/**",
		],
		run: [...PROJECT, "pane-sizes"],
	},
	{
		why: "the Files panel beside the sidebar (the bare /files too), the hover preview and the file dialog",
		paths: [
			"apps/web/src/routes/(app)/*/w/*/files/**",
			"apps/web/src/lib/files/{FilesPanelHost.svelte,files-panel.svelte.ts,FileDialogHost.svelte,file-dialog.svelte.ts}",
			"packages/shared/ui/files/FilesPanel.svelte",
			"packages/shared/ui/app/{FileDialog,FilePeek}.svelte",
		],
		run: ["pane-sizes", "files", "docs", "doc-chats", "uploads", "mobile", "prototype-page"],
	},
	{
		why: "files beside the canvas and their previews",
		paths: ["apps/web/src/routes/(app)/*/w/*/files/**", "apps/web/src/lib/files/**", "apps/web/src/lib/uploads.ts", "packages/shared/ui/files/**", "packages/shared/ui/files.ts", "packages/shared/ui/canvas/File*.svelte", "apps/api/src/v1/fs.ts", "apps/api/src/lib/files.ts", "apps/runner/src/trash.ts", "apps/runner/src/preview.ts"],
		run: ["files", "notes", "canvas", "code", "webview"],
	},
	{
		why: "monitors: the Monitors list, a flow's page and editor, the monitor blocks of the canvas, drafts in the workspace, the workspace merge, linked files, and the API and engine behind them",
		paths: [
			"apps/web/src/routes/(app)/*/w/*/monitors/**",
			"apps/web/src/lib/monitors/**",
			"apps/web/src/lib/canvas/monitor-blocks.svelte.ts",
			"apps/web/src/lib/canvas/blocks/{Flow,Cron,Insight,Environment}.svelte",
			"packages/shared/ui/monitors/**",
			"packages/shared/ui/monitors.ts",
			"packages/shared/ui/canvas/{FlowBlock,CronBlock,InsightBlock,EnvironmentBlock}.svelte",
			"apps/api/src/v1/monitors*.ts",
			"apps/api/src/v1/insights*.ts",
			"apps/api/src/lib/monitors/**",
			"apps/runner/src/monitors.ts",
			"packages/monitors/**",
			"docker/box/yard-check.{ts,js}",
			"packages/shared/src/contract/monitors.ts",
			"apps/web/src/lib/canvas/blocks/{Flow,Cron,Environment}.svelte",
			"apps/api/src/lib/chat/prompt.ts",
			"docker/box/fake-agent.ts",
		],
		run: ["monitors", "monitor-drafts", "redesign-criteria"],
	},
	{
		why: "notifications",
		paths: ["apps/web/src/lib/workspace/NotificationsMenu.svelte", "apps/web/src/lib/state/notifications.svelte.ts", "packages/shared/ui/app/NotificationItem.svelte", "packages/shared/ui/app/NotificationsPanel.svelte", "apps/api/src/v1/notifications.ts", "apps/api/src/lib/notify.ts"],
		run: ["chat", "chat-people", "frame"],
	},
	{
		why: "a test run's progress: yard run, the runner following it, and how the project and its chat show it",
		paths: [
			"packages/shared/src/tests/progress*.ts",
			"packages/shared/src/contract/test-runs.ts",
			"apps/runner/src/tests/progress.ts",
			"apps/api/src/lib/test-runs.ts",
			"apps/web/src/lib/container/progress.ts",
			"packages/shared/ui/app/BackgroundWorkList.svelte",
		],
		run: ["test-progress", "background"],
	},
	{
		why: "the one composer (its chat and work variants) and the chat tabs, in every chat and wherever work is started",
		paths: ["packages/shared/ui/app/Composer.svelte", "apps/web/src/lib/chat/ChatTabStrip.svelte", "packages/shared/ui/resource/Tabs.svelte"],
		run: [...AGENT, "doc-chats", "composer", "work-dock", "doc-page", "home", "canvas-tools"],
	},
	{
		why: "chat rooms: the band and room switch of every chat, the one place composer with its attach menu and linked chips, drops on a chat or a project's block, Workspace chat and All chats",
		paths: [
			"apps/web/src/lib/chat/{chat-room.ts,attachables.ts,all-chats.svelte.ts,drop-context.ts}",
			"packages/shared/ui/app/{ChatHead}.svelte",
			"packages/shared/ui/app/composer/{ComposerAttachMenu,ComposerChips}.svelte",
			"apps/web/src/routes/(app)/*/w/*/chats/**",
		],
		run: [...AGENT, "doc-chats", "project-page", "insights", "stats", "canvas-tools"],
	},
	{
		why: "the chat feed: its messages, and the window of a long chat it draws",
		paths: ["apps/web/src/lib/chat/{ChatFeed,FeedMessage,FeedBackground,LiveTurn}.svelte", "apps/web/src/lib/chat/{feed-window,feed-links}.ts"],
		run: [...AGENT, "vault-approval", "chat-long"],
	},
	{
		why: "the chat and the agent",
		paths: [
			"apps/web/src/lib/chat/**",
			"apps/web/src/lib/chat/{ChatPanel.svelte,compaction.svelte.ts,usage.ts}",
			"apps/web/src/lib/canvas/blocks/ChatLog.svelte",
			"packages/shared/ui/canvas/ChatLogBlock.svelte",
			"packages/shared/ui/app/{Chat*,Composer,QuestionsCard,Subagent*,BackgroundWorkList}.svelte",
			"packages/shared/src/chat/**",
			"apps/api/src/lib/chat/**",
			"apps/api/src/v1/chats.ts",
			"apps/api/src/v1/feedback.ts",
			"apps/api/src/lib/feedback.ts",
			"apps/runner/src/agent/**",
			"apps/runner/src/agents.ts",
			"docker/box/fake-agent.ts",
			// Names a memory kill in an agent's command output; the test runners' bash commands source it.
			"docker/box/yard-oom.sh",
			// Agents put things on the canvas with it.
			"docker/box/yard-canvas.ts",
		],
		run: [...AGENT, "vault-approval"],
	},
	{ why: "sharing a workspace", paths: ["apps/web/src/lib/workspace/ShareDialog.svelte", "apps/web/src/lib/state/share.svelte.ts", "packages/shared/ui/container/ShareAccessRow.svelte"], run: ["workspace"] },
	{
		why: "workspace settings",
		paths: ["apps/web/src/lib/workspace/SettingsDialog.svelte", "apps/web/src/lib/settings/**", "packages/shared/ui/settings/**", "packages/shared/ui/settings.ts", "apps/runner/src/usage.ts"],
		run: ["settings", "org", "security"],
	},
	{ why: "the runner's workspace homes, sync and transfer", paths: ["apps/runner/src/workspace/**", "apps/runner/src/sync/**", "apps/runner/src/doc/**"], run: ["workspace", "org", "files", "settings", "groups", "offline-edits", "canvas", "notes"] },
	{ why: "the canvas going read-only and local edits", paths: ["apps/web/src/lib/state/offline-edits.ts", "packages/shared/ui/canvas/LocalEditsBar.svelte", "packages/shared/ui/canvas/CanvasOfflinePill.svelte", "packages/shared/ui/app/OfflineBanner.svelte"], run: ["offline-edits", "groups", "frame", "workspace"] },
	{ why: "repositories and groups on the canvas", paths: ["apps/web/src/lib/canvas/repo-*.svelte.ts", "apps/web/src/lib/canvas/board-repos.ts", "apps/web/src/lib/canvas/blocks/{Repo,Context,Setup}.svelte", "apps/web/src/lib/canvas/setup.svelte.ts", "packages/shared/ui/canvas/{ContextBox,RepoBlock}.svelte"], run: ["groups", "code", "canvas", "connections", "repo-status"] },
	{
		why: "notes and the block editor",
		paths: ["apps/web/src/lib/editor/**", "apps/web/src/lib/canvas/blocks/Note.svelte", "apps/web/src/lib/canvas/note-dnd.ts", "packages/shared/ui/canvas/{Note*,Reference*,Highlight*}.svelte", "packages/shared/src/doc/**"],
		run: ["drops", "notes", "canvas-tools", "spec-flow", "canvas", "doc-code-picker", "spec-pictures"],
	},
	{
		why: "sheets of the workspace: the canvases as tabs, who may open one, and blocks shown on another",
		paths: ["apps/web/src/lib/canvas/SheetTabs.svelte", "apps/web/src/lib/canvas/mirrors.svelte.ts", "apps/web/src/lib/canvas/blocks/Mirror.svelte", "apps/web/src/lib/state/sheets.svelte.ts", "apps/api/src/v1/sheets.ts", "apps/api/src/lib/sheets.ts", "packages/shared/src/contract/sheet.ts"],
		run: ["sheets", "canvas", "canvas-gather", "redesign-criteria"],
	},
	{
		why: "the hotkey table (canvas tools, view tabs) and the account's appearance settings (sidebars, files view, canvas)",
		paths: ["apps/web/src/lib/hotkeys.svelte.ts", "apps/web/src/lib/hotkey-match.ts", "apps/web/src/lib/state/preferences.svelte.ts", "apps/web/src/lib/state/appearance.svelte.ts"],
		run: ["themes", ...WORKSPACE],
	},
	{ why: "where a canvas opens: the view it was left at, or fitted", paths: ["apps/web/src/lib/canvas/viewport-memory.ts"], run: ["canvas-view"] },
	{ why: "the canvas", paths: ["apps/web/src/lib/canvas/**", "packages/shared/ui/canvas/**", "packages/shared/ui/canvas.ts"], run: ["drops", ...CANVAS] },
	{ why: "keyboard shortcuts (the hotkey registry) and the workspace's command palette", paths: ["apps/web/src/lib/hotkey-match.ts", "apps/web/src/lib/hotkeys.svelte.ts", "apps/web/src/lib/palette/**"], run: ["workspace", "canvas", "canvas-tools", "notes"] },
	{
		why: "the workspace frame: header, sidebars, footer",
		paths: ["apps/web/src/routes/(app)/*/w/*/+page.svelte", "apps/web/src/lib/workspace/**", "packages/shared/ui/app/**", "packages/shared/ui/app.ts"],
		run: ["drops", ...WORKSPACE],
	},
];
