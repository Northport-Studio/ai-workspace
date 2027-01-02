/**
 * Which browser journeys a changed file can break, for `bun run e2e:changed`
 * (scripts/e2e-changed.ts, logic in scripts/lib/e2e-select.ts).
 *
 * The journeys drive a browser, so their real dependencies cannot be read off
 * their imports. Instead each changed file is matched against RULES, top to
 * bottom; the first rule that matches decides:
 *
 *   run: ["docs", "files"]     those e2e files (names without `.test.ts`)
 *   run: "all"                 every e2e file (shared infrastructure)
 *   run: "none"                no e2e file (docs, unit tests, build tooling)
 *
 * Before the rules, two things are automatic: a changed e2e file runs itself,
 * and a changed file that an e2e file imports (directly or through other
 * files) runs that e2e file. A changed file no rule matches runs everything
 * and is printed as "unmapped": add it here. Put specific paths above the
 * folder they sit in.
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

/** Everything that happens inside a workspace. */
const WORKSPACE = ["workspace", "docs", "files", "chat", "settings", "spec-flow", "project-page", "smoke", "walkthrough"] as const;
/** A project (a "container" in code) and its pages. */
const PROJECT = ["project-page", "spec-flow", "merge-queue", "workspace"] as const;
/** The agent answering, in a chat or a project. */
const AGENT = ["chat", "spec-flow", "project-page", "docs"] as const;
/** Pages with no journey of their own: the walkthrough opens them, the smoke journey proves the app loads. */
const PAGES = ["walkthrough", "smoke"] as const;

export const RULES: readonly Rule[] = [
	{ why: "inserting Files and Chat references into persisted docs", paths: ["apps/web/src/lib/library/{insert-into-doc.svelte.ts,InsertIntoDoc.svelte,DocPicker.svelte}", "apps/web/src/lib/prototypes/doc-insert*", "apps/web/src/lib/chat-web/**", "apps/web/src/lib/files/**"], run: ["insert-doc"] },
	{
		why: "the phone (O54, O55): its shell, tab bar, More sheet and install prompt, the manifest and the service worker that keeps the static shell offline",
		paths: ["apps/web/src/lib/shell/phone/**", "apps/web/src/service-worker/**", "apps/web/static/{manifest.webmanifest,install.js,theme.js}"],
		run: ["phone", "shell", "inbox", "automations"],
	},
	{ why: "phone layouts (wave 21): an item page's head and criteria, the items toolbar and rows, the settings shell, Pane's phone sizes", paths: ["apps/web/src/lib/items/{ItemView,ItemNextStep,ItemRow}.svelte", "apps/web/src/routes/(app)/*/*/items/+page.svelte", "apps/web/src/lib/settings/SettingsPage.svelte", "packages/pane/web/css/layout/phone.css"], run: ["phone-layout", "phone", "items", "composer", "shell", "project-page", "merge-queue", "spec-flow", "settings", "auth"] },
	// --- documentation the web app renders --------------------------------------------------------------------
	{ why: "the public docs and legal pages' text (rendered at build time)", paths: ["docs/legal/*.md", "docs/public/**"], run: ["smoke"] },
	{ why: "a view's frame: its shell page, its message protocol and its renderer", paths: ["apps/web/static/view-frame.html", "packages/shared/src/view/frame.ts", "packages/shared/ui/view/ViewFrame.svelte"], run: ["view-frame"] },
	// --- no browser journey depends on these -------------------------------------------------------------------
	{ why: "documentation and repository settings", paths: ["**/*.md", "docs/**", "LICENSE*", ".editorconfig", ".git*", ".dockerignore", "**/.env.example", ".yard/**", "knip.json", "apps/*/bunfig.toml"], run: "none" },
	{
		why: "unit and integration tests and their fixtures (`bun run test` runs them)",
		paths: ["apps/**/*.test.ts", "packages/**/*.test.ts", "scripts/**/*.test.ts", "**/__fixtures__/**", "**/testing/**", "apps/web/scripts/contrast.ts"],
		run: "none",
	},
	{ why: "the CI job that runs the browser tests", paths: [".github/workflows/checks.yml"], run: "all" },
	{ why: "choosing which browser tests to run (its unit test covers it)", paths: ["e2e/coverage.ts", "scripts/e2e-changed.ts", "scripts/lib/e2e-select.ts"], run: "none" },
	{
		why: "deployment, images, build tooling and runner parts the test stack does not use (the stack starts the runner in-process; full-stack tests cover hosting, clusters, desktop and setup)",
		paths: [
			".github/**",
			"deploy/**",
			"compose.yml",
			"**/Dockerfile*",
			"docker/box/yard-dockerd.sh",
			"apps/api/drizzle.config.ts",
			"apps/api/src/db/migrate-cli.ts",
			"scripts/**",
			"VERSION",
			"{packages/shared,apps/api}/scripts/**",
			"apps/web/scripts/{capture,demo,brand}.ts",
			"apps/runner/src/{cli,service,update,instance-lock,version,setup-steps,docker-install,orgs,org-sessions,data-dir-owner,desktop-update}.ts",
			"apps/runner/src/{cli,deps,desktop,hosting,hoster,control}/**",
			"apps/desktop/**",
			"apps/api/src/lib/cluster/**",
			"packages/shared/src/{runner-errors,release-signing}.ts",
		],
		run: "none",
	},

	// --- shared infrastructure: every journey goes through it ------------------------------------------------------
	{
		why: "dependencies, build and TypeScript setup",
		paths: ["package.json", "**/package.json", "bun.lock", "bunfig.toml", "tsconfig.base.json", "**/tsconfig.json", "apps/web/vite.config.ts", "apps/web/svelte.config.*"],
		run: "all",
	},
	{ why: "the vault construction the browser seals with (its unit test covers Bun)", paths: ["packages/shared/src/vault/**"], run: ["vault-vector"] },
	{ why: "the e2e harness and the test stack", paths: ["e2e/harness.ts", "e2e/helpers.ts", "e2e/tsconfig.json", "apps/web/scripts/{stack,seed,serve}.ts"], run: "all" },
	{
		why: "the wire contract, protocol and client every page uses",
		paths: ["packages/shared/src/{contract,protocol,generated,client,realtime}/**", "packages/shared/src/*.ts"],
		run: "all",
	},
	{
		why: "the API's core: app, auth, middleware, database, sockets, the runner link",
		paths: [
			"apps/api/src/*.ts",
			"apps/api/src/auth/{password,session}.ts",
			"apps/api/src/{middleware,db,ws}/**",
			"apps/api/drizzle/**",
			"apps/api/src/v1/{index,auth,health,test-support,workspaces,workspace-content}.ts",
			"apps/api/src/lib/{link-registry,dto,scope,workspace-scope,workspaces,one-time,rate-limit,redact,secretbox,master-key,openapi}.ts",
		],
		run: "all",
	},
	{
		why: "the runner's core: link, calls, config, state, boxes and the file jail",
		paths: ["apps/runner/src/{runner,link,rpc,config,state,persist,exec,log,capabilities}.ts", "apps/runner/src/{box,fs,posix,runner}/**"],
		run: "all",
	},
	{
		why: "the web app's shell: root layouts, API client, sign-in state, navigation, realtime",
		paths: [
			"apps/web/src/*",
			"apps/web/src/routes/+layout.*",
			"apps/web/src/routes/(app)/+layout.*",

			"apps/web/src/lib/{api,env,no-page-zoom}.ts",
			"apps/web/src/lib/realtime/**",
			"apps/web/src/lib/format/nav.ts",
			"apps/web/src/lib/state/{auth,layout,toasts,orgs,workspace,workspaces}.svelte.ts",
		],
		run: "all",
	},
	{ why: "design tokens, base styles and the components every page is made of", paths: ["packages/pane/web/css/**", "packages/shared/ui/*.css", "packages/shared/ui/*.svelte", "packages/shared/ui/*.ts", "packages/shared/ui/controls/**"], run: "all" },

	// --- pages outside a workspace ---------------------------------------------------------------------------------
	{
		why: "the public pages",
		paths: ["apps/web/src/routes/{+page.*,pricing/**,(legal)/**,(docs)/**,(status)/**,app/**,design-system/**}", "packages/shared/ui/sizing/**", "apps/web/src/lib/{docs,marketing,catalog}/**", "apps/web/static/**"],
		run: ["smoke", "auth"],
	},
	{
		why: "sign-up, sign-in, invites, the first steps of a new account and the account's settings",
		paths: [
			"apps/web/src/routes/(auth)/**",
			"apps/web/src/routes/(app)/{onboarding,account,setup,cli,connect,open-app}/**",

			"apps/web/src/lib/{onboarding,account,accounts,auth}/**",
			"apps/web/src/lib/state/{invite,security,webauthn,api-keys,email-preferences}*",
			"apps/web/src/lib/format/default-context.ts",
			"packages/shared/ui/app/AuthShell.svelte",
			"apps/api/src/auth/**",
			"apps/api/src/v1/{invites,two-factor,api-keys,cli-login,early-access}.ts",
			"apps/api/src/lib/{email,email-layout,email-preferences,emails,early-access,api-keys}.ts",
		],
		run: ["auth", "first-run", "settings", "workspace"],
	},
	{
		why: "the organization: its settings, runners, members, storage and the instance admin",
		paths: [
			"apps/web/src/routes/(app)/*/{settings,runners,hosters}/**",
			"apps/web/src/routes/(app)/*/{+layout,+page}.svelte",
			"apps/web/src/routes/(app)/admin/**",
			"apps/web/src/lib/{org-settings,runners,admin,archived,computers}/**",
			"apps/web/src/lib/state/{runners,runner-connect,runner-hosting,storage,buckets,history,github,setup,repos}.svelte.ts",
			"apps/api/src/v1/runners/**",
			"apps/api/src/v1/{orgs,storage,buckets,runners,runner-connect,runner-promotions,runner-releases,admin,github,github-signin,repos}.ts",
			"apps/api/src/lib/{storage,retention,s3-presign,runner-promotion,admin,history-remote,repos}.ts",
			"apps/api/src/lib/github/**",
			"apps/runner/src/{load,host-stats}.ts",
		],
		run: ["settings", "workspace", "walkthrough", "spec-flow", "first-run"],
	},

	// --- inside a workspace ----------------------------------------------------------------------------------------
	{
		why: "Apps: the list, a hosted app's page and its tabs, the phone sheet, and the hosting mod folded into them (A71, A73)",
		paths: [
			"apps/web/src/routes/(app)/*/*/apps/**",
			"apps/web/src/lib/apps/**",
			"apps/api/src/v1/hosted-apps.ts",
			"packages/shared/src/objects/app.ts",
		],
		run: ["apps", "mods", ...PAGES],
	},
	{
		why: "Photos: the library, albums, sharing with a client and Recently deleted (A39, A42)",
		paths: ["apps/web/src/routes/(app)/*/*/photos/**", "apps/web/src/lib/photos/**", "apps/api/src/v1/photos.ts", "apps/api/src/lib/photo-purge.ts", "packages/shared/src/contract/photos.ts"],
		run: ["photos", ...PAGES],
	},
	{
		why: "Automations: the list, the inspector (a bottom sheet on a phone), a run's page, the flow editor, and the actions and health-checks mods folded into them (A57-A66)",
		paths: [
			"apps/web/src/routes/(app)/*/*/automations/**",
			"apps/web/src/lib/automations/**",
			"apps/api/src/v1/automations.ts",
			"apps/api/src/lib/automations/**",
			"packages/shared/src/contract/automations.ts",
		],
		run: ["automations", "agent-chats", ...PAGES],
	},
	{
		why: "a prototype's page: its viewer, comments on a point or an area of a screen, Rounds, Refine and Implement, comments to items (A45–A47)",
		paths: ["apps/web/src/routes/(app)/*/*/prototypes/**", "apps/web/src/lib/prototypes/**", "apps/api/src/v1/prototypes.ts", "packages/shared/src/contract/prototypes.ts"],
		run: ["prototype-page", "prototype-project", "comments", ...PAGES],
	},
	{
		why: "the research library (wave 17): a project's and the org's library, sharing and moving to the org, a research doc's reader and Research tab, the example viewer",
		paths: [
			"apps/web/src/routes/(app)/*/*/docs/research/**",
			"apps/web/src/lib/research/**",
			"apps/api/src/v1/research.ts",
			"apps/api/src/lib/research/**",
		],
		run: ["research", "docs"],
	},
	{ why: "the Docs app in the new shell (folded from the Docs mod, A36): its list, a doc's page, its comments and agent changes", paths: ["apps/web/src/routes/(app)/*/*/docs/**", "apps/api/src/v1/docs.ts"], run: ["docs"] },

	{
		why: "the mod editor in the new shell (O33): Make a mod with AI, its three panes, drafts",
		paths: ["apps/web/src/routes/(app)/*/(shell)/mods/**", "apps/web/src/routes/(app)/*/*/mods/**", "apps/web/src/lib/mods/editor/**", "apps/web/src/lib/mods/{ModEditor.svelte,mod-editor.svelte.ts,AskModAi.svelte,MakeModDialog.svelte,make-mod.ts,make-mod-dialog.svelte.ts}"],
		run: ["mod-editor", "mods"],
	},
	{
		why: "the Inbox (W30–W32): mail sources and their hook, threads, folders, rules, the bell",
		paths: ["apps/web/src/lib/inbox/**", "apps/web/src/routes/(app)/*/(shell)/inbox/**", "packages/shared/ui/inbox/**", "apps/api/src/v1/{inbox,inbox-sources,inbound-mail}.ts", "apps/api/src/lib/inbox/**", "apps/web/src/lib/shell/{Bell.svelte,notify/**}"],
		run: ["inbox", "ask"],
	},
	{
		why: "Ask (W39): the right panel's Ask tab, what pages register as \"Looking at\", the question and Open in Chat",
		paths: ["apps/web/src/lib/ask/**", "apps/web/src/lib/shell/panel/{Ask,RightPanel}.svelte", "packages/shared/ui/ask/**", "apps/api/src/v1/ask.ts", "apps/web/src/lib/runs/ask-chips.ts"],
		run: ["ask", "shell"],
	},
	{
		why: "the org home and New project (O3, O5): cards, their order, archive, templates",
		paths: ["apps/web/src/lib/{org-home,project-new}/**", "apps/web/src/routes/(app)/*/*/+page.svelte", "apps/api/src/v1/{org-home,project-templates}.ts"],
		run: ["org-home", "first-run", "shell"],
	},
	{
		why: "the new shell (F53): the org layout, rail, sidebar, scope, top bar, right panel, commands and the palette, the phone tabs",
		paths: ["apps/web/src/routes/(app)/*/+layout.svelte", "apps/web/src/routes/(app)/*/(shell)/+layout.svelte", "apps/web/src/routes/(app)/*/*/+layout.svelte", "apps/web/src/lib/{shell,commands,palette}/**", "apps/web/src/lib/views/slots/**"],
		run: ["shell", "org-home", ...PAGES],
	},
	{
		why: "Items (W1–W12, the Tickets mod folded in): the list, board, an item's page and its tabs, All items, cycles, an item's conversation and Plan it",
		paths: [
			"apps/web/src/routes/(app)/*/*/items/**",
			"apps/web/src/lib/items/**",
			"packages/shared/ui/items/**",
			"apps/api/src/v1/{items,items-import,item-relations,item-work,cycles}.ts",
			"apps/api/src/lib/items/**",
			"packages/shared/src/contract/items.ts",
			"apps/web/src/lib/views/{FrameTicketLayer.svelte,frame-ticket.svelte.ts}",
		],
		run: ["items", "composer", "shell", "project-page", "merge-queue", "spec-flow"],
	},
	{
		why: "Runs (W40–W45): the overview, Running, Tests, the merge queue and a run's page, and chat turns reported as runs",
		paths: ["apps/web/src/routes/(app)/*/*/runs/**", "apps/web/src/lib/runs/**", "packages/shared/ui/runs/**", "apps/api/src/v1/{runs,run-moves,remote-runs}.ts", "apps/api/src/lib/runs/**"],
		run: ["runs", "merge-queue", "ask"],
	},
	{
		why: "Chat in the new shell (W33–W38): the chat list, a chat's page and the composer it sends with",
		paths: ["apps/web/src/routes/(app)/*/(shell)/chat/**", "apps/web/src/lib/chat-web/**"],
		run: ["chat", "composer"],
	},
	{
		why: "the org's People page and its section: members, roles, invites and Remove (O12)",
		paths: ["apps/web/src/routes/(app)/*/(shell)/people/**", "apps/web/src/lib/settings/sections/people/**", "apps/api/src/v1/people.ts"],
		run: ["people", "shell"],
	},
	{
		why: "the org's Agents page and its section: the default agent and the roster (O14)",
		paths: ["apps/web/src/routes/(app)/*/(shell)/agents/**", "apps/web/src/lib/settings/sections/org-agents/**", "apps/api/src/v1/agent-roster.ts"],
		run: ["agents", "shell"],
	},
	{ why: "the org's repositories and its GitHub link (Settings → Repos, GitHub)", paths: ["apps/web/src/lib/settings/sections/{repos,org-github}/**"], run: ["repos", "settings"] },
	{ why: "the org's machines (Settings → Machines): the list, a machine's detail, adding one", paths: ["apps/web/src/lib/settings/sections/machines/**"], run: ["machines", "settings"] },
	{
		why: "Settings › Features (D5): insights, feedback, preview, research and photos switched for the org or a project, and what off hides",
		paths: ["apps/web/src/lib/settings/sections/features/**", "apps/web/src/lib/features/**", "apps/api/src/v1/features.ts", "apps/api/src/lib/{features,feature-switch}.ts", "packages/shared/src/mod/features.ts"],
		run: ["settings", "shell", "mods", "photos"],
	},
	{
		why: "the pinned page, history and the object links every app shares",
		paths: [
			"apps/web/src/routes/(app)/*/(shell)/pinned/**",
			"apps/web/src/routes/(app)/*/*/history/**",
			"apps/web/src/lib/{history,pins,objects,patterns,projects,incidents}/**",
			"apps/api/src/v1/{people,agent-roster,history,objects,object-search,projects,incidents}.ts",
		],
		run: ["shell", "items", ...PAGES],
	},
	{ why: "Files in the new shell (A1–A8)", paths: ["apps/web/src/routes/(app)/*/*/files/**"], run: ["files", ...PAGES] },
	{ why: "Code (A20–A28): the code browser, a repository and its worktrees", paths: ["apps/web/src/routes/(app)/*/*/code/**"], run: ["project-page", ...PAGES] },
	{
		why: "the Mods page, Make a mod, a mod's copy and its editor",
		paths: ["apps/web/src/lib/mods/**", "packages/shared/src/mod/**", "mods/**", "apps/api/src/v1/{mods*,mod-*}.ts", "apps/api/src/lib/mods/**"],
		run: ["mods", ...PAGES, "settings"],
	},
	{
		why: "features with no journey of their own (actions, insights, monitors, prototypes, apps, mods, the suite pages, feedback, crew, hosting)",
		paths: [
			"apps/web/src/lib/{actions,insights,monitors,prototypes,apps,mods,views,plan,messages,crew,feedback,inspect,integrations,running,everything,search}/**",
			"packages/shared/ui/{actions,monitors,board,draft}/**",
			"packages/shared/src/{mod,status,review}/**",
			"packages/monitors/**",
			"mods/**",
			"apps/runner/src/review/**",
			"apps/api/src/v1/{actions,insights,monitors*,mods*,mod-*,apps,app-*,feedback*,cycles,tasks,crew,screens,previews,public-hosting,incidents,status-*,investigations,integrations,subscriptions,admin-insights,conversation-agents}.ts",
			"apps/api/src/lib/{actions,apps,monitors,mods,goals,status,entities}/**",
			"apps/runner/src/{actions,remote,windows,tests}/**",
			"apps/runner/src/{monitors,prototypes,mods-*,previews,preview}.ts",
		],
		run: [...PAGES, "settings", "prototype-page", "prototype-project"],
	},
	{ why: "comments on blocks, in the spec and on a project's objects", paths: ["apps/web/src/lib/comments/**", "packages/shared/ui/comments/**", "apps/api/src/v1/comments.ts"], run: ["spec-flow", "comments"] },
	{
		why: "agent chats: what a chat is attached to, its cards, the Chats tab of Runs, an automation's chat, an item's Details and Plan",
		paths: ["apps/web/src/lib/chat/{attached*,stage*,AttachedCard.svelte}", "apps/web/src/lib/runs/{agent-chats*,AgentChatsList.svelte}", "apps/web/src/routes/(app)/*/*/runs/chats/**", "apps/web/src/lib/items/{DetailsTab,PlanTab}.svelte", "apps/web/src/lib/items/plan.svelte.ts", "apps/api/src/v1/{agent-chats,automation-drafts}.ts", "apps/api/src/lib/chat/attach.ts", "apps/api/src/lib/automations/draft.ts", "packages/shared/src/contract/agent-chats.ts"],
		run: ["agent-chats", "chat", "composer", "items", "automations"],
	},
	{ why: "the project home", paths: ["apps/web/src/lib/project-home/**", "apps/api/src/v1/project-home.ts"], run: ["project-page"] },
	{ why: "the composer, the chat it sends in, an item's conversation and Plan it", paths: ["apps/web/src/lib/composer/**", "apps/web/src/lib/chat-web/**", "apps/web/src/lib/items/{conversation*,item-work*,ItemConversation.svelte,work-api.ts}"], run: ["composer"] },
	{ why: "two people changing the same file: merging and the conflict review", paths: ["apps/web/src/lib/conflicts/**", "packages/shared/ui/conflicts/**", "packages/shared/ui/conflicts.ts", "packages/shared/src/merge/**", "apps/api/src/{v1,lib}/conflicts.ts", "apps/runner/src/conflicts/**"], run: ["files", "docs"] },
	{ why: "link blocks and the pages they show", paths: ["apps/web/src/lib/canvas/blocks/Link.svelte", "packages/shared/ui/canvas/LinkBlock.svelte", "apps/web/scripts/preview-fixture.ts"], run: ["docs"] },
	{ why: "the merge queue: queuing from the sidebar's selection, and the server merging one project at a time", paths: ["apps/web/src/lib/workspace/selection.svelte.ts", "packages/shared/ui/work/QueueMergeDialog.svelte", "apps/web/src/lib/container/merge-queue.ts", "apps/api/src/lib/merge-queue/**", "apps/api/src/{v1,lib}/merge-queue.ts"], run: ["merge-queue", "spec-flow"] },
	{ why: "acceptance criteria: how they are read, counted, shown and what holds the merge", paths: ["packages/shared/src/criteria.ts", "apps/api/src/lib/criteria.ts", "apps/web/src/lib/container/{CriteriaCard,CriteriaTiles,CriterionMarks,PlanTab}.svelte"], run: ["spec-flow", "merge-queue", "project-page"] },
	{
		why: "projects: the spec page, the project page with its chat column and Changes, the Projects page",
		paths: [

			"apps/web/src/lib/{container,project,code,terminal,repos}/**",
			"apps/web/src/lib/state/containers.svelte.ts",
			"apps/web/src/lib/workspace/{chat-pin.ts,ContextDialog.svelte,ContextBlocksPane.svelte,context-dialog.svelte.ts}",
			"packages/shared/ui/work/**",
			"packages/shared/ui/work.ts",
			"apps/api/src/v1/{containers,container-*,fs,sub-projects,tests,direct}.ts",
			"apps/api/src/lib/{containers,containers/**,container-attachments,naming,sub-projects,test-runs,terminals,direct-tickets,diff-reviewer,plan,project-plan}*",
			"apps/runner/src/{container,git,pty,direct}/**",
		],
		run: PROJECT,
	},
	{
		why: "files and their previews",
		paths: ["apps/web/src/lib/files/**", "apps/web/src/lib/uploads.ts", "packages/shared/ui/files/**", "packages/shared/ui/files.ts", "packages/shared/ui/canvas/File*.svelte", "apps/api/src/lib/{files,file-stream}.ts"],
		run: ["files", "docs"],
	},
	{
		why: "the chat and the agent",
		paths: [

			"apps/web/src/lib/chat/**",
			"apps/web/src/lib/canvas/blocks/ChatLog.svelte",
			"packages/shared/ui/canvas/ChatLogBlock.svelte",
			"packages/shared/ui/app/{Chat*,Composer,QuestionsCard,Subagent*,Agent*}.svelte",
			"packages/shared/ui/app/composer/**",
			"packages/shared/src/chat/**",
			"apps/api/src/lib/chat/**",
			"apps/api/src/v1/{chats,conversations,agent-accounts,agent-usage,workspace-agents,notifications}.ts",
			"apps/api/src/lib/{agents,conversations,conversation-agents,notify}.ts",
			"apps/runner/src/agent/**",
			"apps/runner/src/agents.ts",
			"docker/box/**",
		],
		run: AGENT,
	},
	{
		why: "the workspace's docs: the doc page, its chats and questions, the blocks placed in a doc",
		paths: ["apps/web/src/lib/library/**", "apps/api/src/lib/{docs-merge,doc-edits,doc-links}.ts", "apps/api/src/lib/doc-share/**", "apps/api/src/v1/{doc-edits,doc-shares}.ts", "packages/shared/ui/canvas/{DocEmbed,DocQuestion,DocAnswered}.svelte", "packages/shared/src/canvas/docs.ts", "packages/shared/src/doc/question.ts"],
		run: ["docs", "workspace"],
	},
	{
		why: "notes and the block editor",
		paths: ["apps/web/src/lib/editor/**", "apps/web/src/lib/canvas/blocks/Note.svelte", "packages/shared/ui/canvas/{Note*,Reference*,Highlight*}.svelte", "packages/shared/src/doc/**"],
		run: ["docs", "spec-flow"],
	},
	{ why: "the canvas document: the blocks docs, prototypes and stats are kept in", paths: ["apps/web/src/lib/canvas/**", "packages/shared/ui/canvas/**", "packages/shared/ui/canvas.ts", "packages/shared/src/canvas/**", "apps/web/src/lib/state/offline-edits.ts"], run: ["docs", "workspace", "spec-flow", "project-page"] },
	{
		why: "workspace settings",
		paths: ["apps/web/src/lib/settings/**", "packages/shared/ui/settings/**", "packages/shared/ui/settings.ts", "apps/runner/src/usage.ts", "apps/web/src/lib/state/{preferences,appearance}.svelte.ts"],
		run: ["settings", "auth"],
	},
	{ why: "the vault: secrets the runner keeps and the browser seals", paths: ["apps/api/src/{lib,v1}/vault*.ts", "apps/runner/src/vault/**", "apps/web/src/lib/vault.ts"], run: ["vault-vector", "settings", "chat"] },
	{ why: "the runner's workspace homes, sync and transfer", paths: ["apps/runner/src/{workspace,sync,doc}/**"], run: ["workspace", "files", "docs"] },
	{
		why: "the old workspace addresses (redirects only), the workspace state, the palette, links and what is left of the API and runner",
		paths: [
			"apps/web/src/routes/(app)/*/w/*/**",
			"apps/web/src/lib/{workspace,palette,state,format,github,links}/**",
			"apps/web/src/lib/*.ts",
			"packages/shared/ui/**",
			"packages/shared/src/**",
			"apps/api/src/{lib,v1}/**",
			"apps/runner/src/**",
		],
		run: [...WORKSPACE, "auth"],
	},
];
