<script lang="ts">
	import { AgentAccountRow, Avatar, Drawer, Sheet, FeedbackDialog, FilePeek, ImageLightbox, type LightboxImage, GithubPeek, type FeedbackKind, AgentAddPanel, AgentLoginPanel, type AgentLoginView, CommandPalette, type CommandPaletteSection, NavMenu, type NavMenuAction, type NavMenuGroup, type NavMenuItem, TopNav, ContextSwitcher, PresenceStack, RunnerPicker, SidePanel, type PresencePerson, NotificationsPanel, type NotificationFilter, type NotificationRow, AccountPanel, type AccountTheme, AuthShell, AvatarStack, Button, ChatActivity, SubagentList, type SubagentRow, BackgroundWorkList, type BackgroundRow, type BackgroundTestRun, SubagentThread, ChatForkConfirm, ChatMessage, ChatList, ChatRail, type ChatTab, Composer, ComposerSuggest, DictationButton, type ComposerCommand, GitPanelRow, HealthCard, HistoryList, IconButton, Icon, MarketingNav, MemberRow, NotificationItem, OfflineBanner, PageHeader, Status, Tag, QuestionsCard, QuestionOption, RunnerDeviceChange, RunnerBusyList, RunnerVaultApproval, DnsRecordList, DomainStatus, RunnerRow, SavePanel, SidebarContainerRow, TextField, type UsageTotals, type UsageWindow, containerStatusInfo, type ContainerAgentState, type ActivityStep, type ComposerAttachment, type HealthTab, type ContainerStatus, type PickerAgent, type OptionPicture, type Question, type QuestionAnswer, type ViewTab, QueuedMessages, RunnerUpdateDialog } from "@yard/shared/ui";
	import "#lib/code/highlight.css";
	import Demo from "../Demo.svelte";

	const people = [
		{ id: "u1", name: "Hannah Lee" },
		{ id: "u2", name: "Sam Ortiz" },
		{ id: "u3", name: "Alex Kim" },
	];

	// SidebarToggle
	let leftOpen = $state(true);
	let feedbackOpen = $state(false);
	// ImageLightbox
	const lightboxImages: LightboxImage[] = [
		{ src: "/og.png", name: "today.png", location: "~/atlas-bulk/prototypes/bulk-select/round-1/shots", href: "#ImageLightbox" },
		{ src: "/marketing/board-light.png", name: "bulk-bar.png", location: "~/atlas-bulk/prototypes/bulk-select/round-1/shots", href: "#ImageLightbox", referenced: true },
		{ src: "/marketing/spec-light.png", name: "empty.png", location: "~/atlas-bulk/uploads" },
	];
	let lightboxAt = $state(-1);
	let lightboxComment = $state("");
	let lightboxNote = $state("");
	let feedbackDraft = $state<{ kind: FeedbackKind; title: string; body: string }>({ kind: "bug", title: "The canvas jumps when I paste", body: "" });
	let rightOpen = $state(true);
	// SidebarPin
	let leftPinned = $state(true);
	let rightPinned = $state(false);
	// ViewTabs
	let workspaceView = $state("board");
	let projectView = $state("spec");
	const WORKSPACE_VIEWS: ViewTab[] = [
		{ id: "board", label: "Board", icon: "board", key: "1" },
		{ id: "files", label: "Files", icon: "folder", key: "2" },
	];
	const PROJECT_VIEWS: ViewTab[] = [
		{ id: "spec", label: "Spec", icon: "file-text", key: "1" },
		{ id: "context", label: "Context", icon: "layers", key: "2" },
		{ id: "progress", label: "Progress", icon: "list", count: "4 of 9", key: "3" },
		{ id: "files", label: "Files", icon: "folder", key: "4" },
		{ id: "git", label: "Git", icon: "branch", count: "#214" },
		{ id: "apps", label: "Apps", icon: "server" },
	];
	// TopNav, NavMenu: one open menu at a time; only the light copy of a demo opens its panel (it portals to the page).
	let topMenu = $state<string | null>(null);
	let topQuery = $state<Record<string, string>>({});
	let topMobile = $state(false);
	let topEvent = $state("None");
	const topQueryOf = (id: string) => topQuery[id] ?? "";
	const setTopQuery = (id: string, query: string) => (topQuery = { ...topQuery, [id]: query });
	const toggleTop = (id: string, open: boolean) => (topMenu = open ? id : topMenu === id ? null : topMenu);
	const filterGroups = (groups: NavMenuGroup[], query: string): NavMenuGroup[] =>
		groups.map((group) => ({ ...group, items: group.items.filter((item) => item.name.toLowerCase().includes(query.trim().toLowerCase())) }));
	const ORG_GROUPS: NavMenuGroup[] = [
		{
			items: [
				{ id: "o1", name: "Northport", detail: "4 workspaces, 12 members", current: true },
				{ id: "o2", name: "Harbor Labs", detail: "1 workspace, 3 members" },
			],
		},
	];
	const ORG_ACTIONS: NavMenuAction[] = [
		{ id: "settings", label: "Organisation settings", icon: "gear" },
		{ id: "new", label: "New organisation", icon: "plus" },
	];
	const WORKSPACE_GROUPS: NavMenuGroup[] = [
		{
			heading: "Needs you",
			items: [{ id: "w1", name: "Asset library", detail: "3 projects, northport/atlas", status: { label: "Needs input", tone: "warn" }, current: true }],
		},
		{
			heading: "Running",
			items: [
				{ id: "w2", name: "Billing revamp", detail: "2 projects, northport/billing", status: { label: "Working", tone: "info" } },
				{ id: "w3", name: "Marketing site", detail: "1 project, northport/site", status: { label: "Computer offline", tone: "danger" }, icon: "lock" },
			],
		},
	];
	const WORKSPACE_ACTIONS: NavMenuAction[] = [
		{ id: "new", label: "New workspace", icon: "plus" },
		{ id: "all", label: "All workspaces", icon: "grid" },
	];
	const PROJECT_GROUPS: NavMenuGroup[] = [
		{
			heading: "Needs you",
			items: [{ id: "p1", name: "Upload retry with backoff", detail: "Answer 1 question", meta: "ctr/upload-retry", mono: true, status: { label: "Needs input", tone: "warn" } }],
		},
		{
			heading: "Running",
			items: [
				{ id: "p2", name: "Bulk select in the asset grid", detail: "Step 3 of 5: arrow keys move the focus ring", meta: "ctr/bulk-select, PR #12", mono: true, status: { label: "Working", tone: "info" } },
				{ id: "p3", name: "Undo for bulk delete", detail: "5 of 5 criteria met", meta: "ctr/undo-delete", mono: true, status: { label: "Done", tone: "ok" } },
			],
		},
	];
	const PROJECT_ACTIONS: NavMenuAction[] = [{ id: "new", label: "Write spec", icon: "plus" }];
	const RUNNER_GROUPS: NavMenuGroup[] = [
		{
			items: [
				{ id: "r1", name: "northport-gpu-01", detail: "2 workspaces, 41% CPU", status: { label: "Online", tone: "ok" } },
				{ id: "r2", name: "yard-server-01", detail: "Last seen 3h ago", status: { label: "Offline", tone: "danger" } },
			],
		},
	];
	// ContextSwitcher, PresenceStack, NotificationsPanel, AccountPanel: the new top bar's parts.
	const CONTEXT_ORGS = [
		{ id: "o1", name: "Northport Studio", href: "#ContextSwitcher", detail: "Admin · 6 workspaces", current: true },
		{ id: "o2", name: "Harbor Labs", href: "#ContextSwitcher", detail: "Member" },
		{ id: "o3", name: "Henrik's sandbox", href: "#ContextSwitcher", detail: "Owner" },
	];
	const CONTEXT_ACTIONS: NavMenuAction[] = [
		{ id: "new", label: "New workspace", icon: "plus" },
		{ id: "workspace-settings", label: "Workspace settings", short: "Settings", icon: "gear" },
		{ id: "repositories", label: "Repositories", icon: "repo" },
	];
	// Hovering another organisation shows its workspaces without going there.
	const PREVIEW_WORKSPACES: Record<string, NavMenuItem[]> = {
		o2: [
			{ id: "h1", name: "Sensor dashboard", href: "#ContextSwitcher", detail: "2 projects, 1 repository", meta: "Computer harbor-1", status: { label: "Ready", tone: "ok" } },
			{ id: "h2", name: "Field app", href: "#ContextSwitcher", detail: "0 projects, 2 repositories", meta: "No computer" },
		],
		o3: [],
	};
	let contextPreview = $state<string | null>(null);
	const contextWorkspaces = $derived((contextPreview ? (PREVIEW_WORKSPACES[contextPreview] ?? []) : WORKSPACE_GROUPS.flatMap((group) => group.items)).filter((item) => !topQueryOf("ctx").trim() || item.name.toLowerCase().includes(topQueryOf("ctx").trim().toLowerCase())));
	let presenceOpen = $state(false);
	const PRESENCE: PresencePerson[] = [
		{ id: "u2", name: "Maja Lindqvist", role: "Editor", where: "On the board", href: "#PresenceStack" },
		{ id: "u3", name: "Tomás Ortega", role: "Editor", where: "In project rethinking-the-board", href: "#PresenceStack" },
		{ id: "u4", name: "Aiko Mori", role: "Viewer", where: "On Home", href: "#PresenceStack" },
		{ id: "u5", name: "Sam Okafor", role: "Editor", where: "In Files", href: "#PresenceStack" },
		{ id: "u1", name: "Hannah Lee", you: true },
	];
	let notificationFilter = $state<NotificationFilter>("unread");
	let notificationEvent = $state("None");
	const NOTIFICATION_ROWS: NotificationRow[] = [
		{ id: "n1", kind: "needs_input", title: "Needs your input", where: "rethinking-the-board", text: "The agent asks which tab the docked chat should open on.", when: "2m ago", unread: true, today: true },
		{ id: "n2", kind: "error", title: "Stopped with an error", where: "merge-queue-api-rate-limits", text: "bun test failed: 3 tests in apps/api/merge.test.ts", when: "18m ago", unread: true, today: true },
		{ id: "n5", kind: "needs_input", title: "Conflict in plan.md", where: "atlas", text: "Hannah Lee and Claude both changed notes/plan.md.", when: "25m ago", unread: false, handled: true, today: true },
		{ id: "n3", kind: "done", title: "Done, ready to review", where: "projects-nav-item-should", text: "Show project count on projects nav item", when: "1h ago", unread: false, today: true },
		{ id: "n4", kind: "monitor", title: "Monitor failing", where: "Checkout API", text: "Health returned 502 three times in a row", when: "yesterday", unread: false, today: false },
	];
	let accountOpen = $state(false);
	let accountTheme = $state<AccountTheme>("system");
	let accountEvent = $state("None");
	const TOP_LINKS = [
		{ label: "Board", href: "#TopNav", current: true },
		{ label: "Projects", href: "#TopNav", count: 3 },
		{ label: "Files", href: "#TopNav" },
	];

	// CommandPalette
	let paletteOpen = $state(false);
	let paletteQuery = $state("");
	let paletteSelected = $state(0);
	let paletteEvent = $state("None");
	const PALETTE: CommandPaletteSection[] = [
		{
			section: "Projects",
			items: [
				{ id: "p2", title: "Bulk select for assets", hint: "Asks a question", icon: "layers" },
				{ id: "p4", title: "Billing banner copy", hint: "Closed", icon: "layers" },
			],
		},
		{
			section: "Files",
			items: [
				{ id: "f1", title: "Bulk bar", hint: "Prototype, round 3", icon: "monitor" },
				{ id: "f2", title: "Bulk actions spec", hint: "Doc", icon: "file" },
			],
		},
		{
			section: "Actions",
			items: [
				{ id: "spec", title: "Write spec", icon: "file-text", shortcut: "⌘⇧S" },
				{ id: "note", title: "Add a note", hint: "Board", icon: "note", shortcut: "N" },
				{ id: "search-everything", title: "Search everything for bulk", icon: "search", shortcut: "⌘↵" }, { id: "start", title: "Start a project about bulk", icon: "plus" },
			],
		},
	];
	const paletteSections = $derived(
		PALETTE.map((section) => ({ ...section, items: section.items.filter((item) => item.title.toLowerCase().includes(paletteQuery.trim().toLowerCase())) })).filter((section) => section.items.length > 0),
	);
	const paletteCount = $derived(paletteSections.reduce((n, section) => n + section.items.length, 0));

	// Sidebar
	let sidebarView = $state("ws");
	let closedOpen = $state(false);
	let closedAction = $state("None");
	let rowMenu = $state("None");
	const containers: { id: string; title: string; status: ContainerStatus; agent: ContainerAgentState; direct?: boolean; error?: string; add: number; del: number; progress?: { done: number; total: number; source?: "plan" | "criteria" }; criteria?: { done: number; total: number }; caption?: string }[] = [
		{ id: "c0", title: "Bulk select in the asset grid", status: "creating", agent: "running", add: 0, del: 0, caption: "writing spec.md" },
		{ id: "c1", title: "Billing banner copy", status: "draft", agent: "idle", add: 0, del: 0 },
		{ id: "c2", title: "Asset grid keyboard navigation and focus rings across every view", status: "ready", agent: "running", add: 184, del: 37, progress: { done: 3, total: 5 }, caption: "Arrow keys move the focus ring across rows" },
		{ id: "c3", title: "Upload retry with backoff", status: "ready", agent: "awaiting_input", add: 42, del: 6, progress: { done: 1, total: 4 } },
		{ id: "c5", title: "Thumbnail cache", status: "ready", agent: "idle", add: 12, del: 3, progress: { done: 2, total: 6 } },
		{ id: "c6", title: "Search index rebuild", status: "ready", agent: "error", error: "The computer went offline while the agent was working.", add: 31, del: 4, progress: { done: 1, total: 5 } },
		{ id: "c7", title: "Fix the footer links (no spec)", status: "creating", agent: "error", direct: true, error: "The repository could not be checked out.", add: 0, del: 0 },
		{ id: "c4", title: "Undo for bulk delete", status: "done", agent: "idle", add: 96, del: 12, progress: { done: 5, total: 5, source: "criteria" }, criteria: { done: 5, total: 5 } },
		{ id: "c8", title: "Share links that expire", status: "done", agent: "idle", add: 141, del: 20, progress: { done: 9, total: 10, source: "criteria" }, criteria: { done: 9, total: 10 } },
	];

	const statusCases: [ContainerStatus, ContainerAgentState, boolean, { done: number; total: number; accepted?: boolean }?][] = [
		["creating", "running", false],
		["creating", "running", true],
		["creating", "error", false],
		["draft", "idle", false],
		["draft", "running", false],
		["draft", "background", false],
		["ready", "running", false],
		["ready", "awaiting_input", false],
		["ready", "error", false],
		["ready", "idle", false],
		["done", "idle", false],
		["done", "idle", false, { done: 9, total: 10 }],
		["done", "idle", false, { done: 9, total: 10, accepted: true }],
	];

	// Chat
	const markdown = `<p>I added bulk select to <a href="#ChatMessage" data-file-link><code>AssetGrid.tsx</code></a> and wired it to <code>BulkActionBar</code>. Two things to check:</p><ul><li><strong>Undo</strong> restores the previous selection.</li><li>Shift-click selects a range; see the <a href="#ChatMessage">spec</a>.</li></ul><pre><code>pnpm test --filter atlas\n✓ 42 passed</code></pre>`;
	const table = `<p>Where each screen stands:</p><div class="md-table" role="region" aria-label="Table" tabindex="0"><table><thead><tr><th>Screen</th><th>Status</th><th>Owner</th><th>Last change</th><th>Notes</th><th>Branch</th></tr></thead><tbody><tr><td>Asset grid</td><td>Ready</td><td>Hannah Lee</td><td>2026-10-04</td><td>Bulk select and shift-click range</td><td><code>ctr/asset-grid-bulk-select</code></td></tr><tr><td>Billing banner</td><td>In review</td><td>Alex Kim</td><td>2026-10-05</td><td>Copy approved, waiting on the illustration</td><td><code>ctr/billing-banner</code></td></tr></tbody></table></div>`;
	const media = `<p>The first mockups are on the canvas:</p><p><a href="#ChatMessage" data-file-link class="chat-media"><img src="/og.png" alt="Three weather moods" loading="lazy"></a></p><p>Each screen is also saved on its own in <a href="#ChatMessage" data-file-link><code>uploads/</code></a>.</p>`;
	const gallery = `<p>Three screens of the bulk bar:</p><div class="chat-gallery"><a href="#ChatMessage" data-file-link class="chat-media" data-chat-image="today.png"><img src="/og.png" alt="Today" loading="lazy"></a><a href="#ChatMessage" data-file-link class="chat-media" data-chat-image="bulk-bar.png"><img src="/marketing/board-light.png" alt="Bulk bar" loading="lazy"></a><a href="#ChatMessage" data-file-link class="chat-media" data-chat-image="empty.png"><img src="/marketing/spec-light.png" alt="Empty" loading="lazy"></a></div><p class="chat-gallery-label">Image from this turn</p><div class="chat-gallery" data-chat-turn-images><a href="#ChatMessage" data-file-link class="chat-media" data-chat-image="phone.png"><img src="/marketing/git-light.png" alt="phone.png" loading="lazy"></a></div>`;
	const peekLines = [
		'<span class="hljs-keyword">export</span> <span class="hljs-keyword">function</span> <span class="hljs-title function_">BulkActionBar</span>(<span class="hljs-params">{ count, onclear }</span>) {',
		'\t<span class="hljs-keyword">if</span> (count === <span class="hljs-number">0</span>) <span class="hljs-keyword">return</span> <span class="hljs-literal">null</span>;',
		'\t<span class="hljs-keyword">return</span> (',
		'\t\t&lt;<span class="hljs-title class_">Bar</span>&gt;{count} selected · &lt;<span class="hljs-title class_">Button</span> onClick={onclear}&gt;Clear&lt;/<span class="hljs-title class_">Button</span>&gt;&lt;/<span class="hljs-title class_">Bar</span>&gt;',
		"\t);",
		"}",
	].map((html, i) => ({ n: 11 + i, html }));
	const steps: ActivityStep[] = [
		{ id: "s1", kind: "read", label: "Read spec.md", href: "#ChatActivity" },
		{ id: "s2", kind: "search", label: "Searched", detail: "useSelection in northport/atlas" },
		{ id: "s3", kind: "edit", label: "Edited AssetGrid.tsx", detail: "+48 −6" },
		{ id: "s4", kind: "edit", label: "Edited BulkActionBar.tsx", detail: "apps/web/src/components/assets/BulkActionBar.tsx", href: "#ChatActivity" },
		{ id: "s5", kind: "run", label: "Ran", detail: "pnpm test --filter atlas", input: '{\n  "command": "pnpm test --filter atlas",\n  "description": "Run the tests"\n}', output: "✓ 42 passed (1.8s)" },
		{
			id: "s6",
			kind: "run",
			label: "Ran",
			detail: "cd apps/web && bunx vitest run src/lib/components/assets/BulkActionBar.test.ts src/lib/components/assets/AssetGrid.test.ts --reporter=verbose",
			input: '{"command":"cd apps/web && bunx vitest run src/lib/components/assets/BulkActionBar.test.ts src/lib/components/assets/AssetGrid.test.ts --reporter=verbose","description":"Run the asset tests"}',
			output: "FAIL src/lib/components/assets/AssetGrid.test.ts > selects a range on shift-click\nAssertionError: expected [ 'a1', 'a2' ] to deeply equal [ 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'a11', 'a12' ]",
			ok: false,
		},
		{ id: "s7", kind: "read", label: "Read", detail: "uploads/mood-board.png", input: '{\n  "file_path": "/home/ws/workspace/uploads/mood-board.png"\n}', output: "[image]", href: "#ChatActivity", image: "/og.png" },
		{ id: "s8", kind: "other", label: "Updated the plan" },
		{ id: "s8b", kind: "edit", label: "Asked in the doc", detail: "Open questions · 2", asked: 2, input: '{\n  "file_path": "docs/rethinking-the-board.md",\n  "new_string": "```question\\nid: q-research\\n…"\n}' },
		{
			id: "s8c",
			kind: "edit",
			label: "Edited",
			detail: "apps/web/src/lib/chat/feed.ts",
			input: '{\n  "file_path": "apps/web/src/lib/chat/feed.ts",\n  "old_string": "const limit = 20;",\n  "new_string": "const limit = 50;\\nconst step = 10;"\n}',
			changes: [{ file: "apps/web/src/lib/chat/feed.ts", old: "const limit = 20;", new: "const limit = 50;\nconst step = 10;" }],
		},
		{
			id: "s8d",
			kind: "edit",
			label: "Edited 2 files",
			detail: "apps/api/src/v1/apps.ts",
			input: "yard edit <<'EOF'\n<<<<edit apps/api/src/v1/apps.ts\nreturn c.json(app);\n====edit\nreturn c.json(app, 201);\n>>>>edit\n<<<<edit --all apps/web/src/**/*.ts\ncreateApp(\n====edit\naddApp(\n>>>>edit\nEOF",
			changes: [
				{ file: "apps/api/src/v1/apps.ts", old: "return c.json(app);", new: "return c.json(app, 201);" },
				{ file: "apps/web/src/**/*.ts", old: "createApp(", new: "addApp(" },
			],
		},
		{ id: "s9", kind: "run", label: "Ran", detail: "bun run typecheck", folder: { name: "ai-workspace", path: "~/workspace/okay-users-reported-the/ai-workspace" }, commands: ["bun run typecheck"], command: "cd ~/workspace/okay-users-reported-the/ai-workspace && bun run typecheck", output: "0 errors" },
		{
			id: "s10",
			kind: "run",
			label: "Ran 2 commands",
			folder: { name: "ai-workspace", path: "~/workspace/okay-users-reported-the/ai-workspace" },
			commands: ["git add packages/shared/ui/canvas/Marquee.svelte", 'git commit -m "Marquee: see-through fill"'],
			command: 'cd ~/workspace/okay-users-reported-the/ai-workspace && git add packages/shared/ui/canvas/Marquee.svelte && git commit -m "Marquee: see-through fill"',
			output: "[main 3300fd9] Marquee: see-through fill",
		},
		{ id: "s11", kind: "other", label: "Sent a message to", detail: "Org settings as a dialog", message: "Reuse the Modal and TabRail the workspace settings use.", thread: "a1" },
	];
	let activityOpen = $state(true);

	// Subagents: times are fixed against `subagentNow`, so the demo looks the same at every capture.
	const subagentNow = Date.parse("2026-10-05T10:02:00Z");
	const subagentRows: SubagentRow[] = [
		{ id: "a1", description: "Find every caller of useSelection", agentType: "Explore", status: "running", startedAt: "2026-10-05T10:01:18Z", lastStep: "Running Searched useSelection in northport/atlas", canStop: true },
		{ id: "a2", description: "Run the asset tests", agentType: "general-purpose", status: "running", startedAt: "2026-10-05T09:58:51Z", canStop: true },
		{ id: "a3", description: "Count files", agentType: "general-purpose", status: "completed", startedAt: "2026-10-05T09:55:00Z", endedAt: "2026-10-05T09:55:09Z", canStop: false },
		{ id: "a4", description: "Slow count", agentType: "general-purpose", status: "stopped", startedAt: "2026-10-05T09:50:00Z", endedAt: "2026-10-05T09:50:41Z", canStop: false },
		{ id: "a5", description: "Migrate the fixtures", status: "failed", startedAt: "2026-10-05T09:40:00Z", endedAt: "2026-10-05T09:42:13Z", canStop: false },
	];
	let subagentStopping = $state<string[]>(["a2"]);
	const backgroundRows: BackgroundRow[] = [
		{ id: "evc_1:4211", command: "bun run e2e --reporter=dot > .yard/e2e.log 2>&1", state: "running", startedAt: "2026-10-05T09:50:00Z" },
		{ id: "evc_1:4302", command: "bunx vite dev --port 5173", state: "running", startedAt: "2026-10-05T10:01:20Z", ports: [5173] },
		{ id: "evc_1:4120", command: "bun test apps/api", state: "exited", startedAt: "2026-10-05T09:48:00Z", endedAt: "2026-10-05T09:51:10Z" },
		{ id: "evc_1:4125", command: "docker compose up postgres", state: "stopped", startedAt: "2026-10-05T09:48:30Z", endedAt: "2026-10-05T09:58:00Z", stoppedBy: "Hannah Lee" },
	];
	let backgroundStopping = $state<string[]>(["evc_1:4302"]);
	// Test runs: how far each is, read from its output (or its progress file), and how each ended.
	const testRun = (over: Partial<BackgroundTestRun>): BackgroundTestRun => ({
		command: "bun run e2e", label: "e2e", source: "output", unit: "tests", passed: 40, failed: 0, skipped: 0, total: 118, totalKind: "exact", current: null, failures: [], lastLine: null,
		startedAt: "2026-10-05T09:56:00Z", lastReportAt: "2026-10-05T10:01:55Z", state: "running", endedAt: null, exitCode: null,
		...over,
	});
	const testRows: BackgroundRow[] = [
		{ id: "evc_2:510", command: "bun run e2e", state: "running", startedAt: "2026-10-05T09:56:00Z", test: testRun({ failed: 2, current: "e2e/checkout.spec.ts > checkout > pays by card", failures: [{ file: "e2e/cart.spec.ts", name: "cart > empties the cart after an order" }, { file: "e2e/sign-in.spec.ts", name: "sign-in > sends a magic link to an address with a plus sign in it" }] }) },
		{ id: "evc_2:511", command: "bun test packages/shared", state: "running", startedAt: "2026-10-05T09:59:30Z", test: testRun({ command: "bun test packages/shared", label: "bun test", passed: 312, total: 870, totalKind: "estimate", current: "src/tests/progress.test.ts", startedAt: "2026-10-05T09:59:30Z" }) },
		{ id: "evc_2:512", command: "go test ./...", state: "running", startedAt: "2026-10-05T10:00:10Z", test: testRun({ command: "go test ./...", label: "go test", unit: "packages", passed: 7, total: null, totalKind: null, current: "example.com/atlas/billing", startedAt: "2026-10-05T10:00:10Z" }) },
		{ id: "evc_2:513", command: "./scripts/smoke.sh staging", state: "running", startedAt: "2026-10-05T09:58:00Z", test: testRun({ command: "./scripts/smoke.sh staging", label: "smoke.sh", source: "activity", passed: 0, total: null, totalKind: null, lastLine: "waiting for https://staging.northport.dev/health", lastReportAt: "2026-10-05T10:01:40Z", startedAt: "2026-10-05T09:58:00Z" }) },
		{ id: "evc_2:514", command: "pytest tests/integration", state: "running", startedAt: "2026-10-05T09:50:00Z", test: testRun({ command: "pytest tests/integration", label: "pytest", passed: 64, total: 210, lastReportAt: "2026-10-05T09:57:40Z", current: "tests/integration/test_export.py", startedAt: "2026-10-05T09:50:00Z" }) },
		{ id: "evc_2:515", command: "npx playwright test", state: "running", startedAt: "2026-10-05T09:54:00Z", test: testRun({ command: "npx playwright test", label: "playwright", source: "activity", passed: 0, total: null, totalKind: null, lastReportAt: null, startedAt: "2026-10-05T09:54:00Z" }) },
	];
	const testEnded = (id: string, command: string, state: BackgroundTestRun["state"], over: Partial<BackgroundTestRun> = {}): BackgroundRow => ({
		id, command, state: state === "stopped" ? "stopped" : "exited", startedAt: "2026-10-05T09:40:00Z", endedAt: "2026-10-05T09:54:00Z", stoppable: false,
		test: testRun({ command, state, startedAt: "2026-10-05T09:40:00Z", endedAt: "2026-10-05T09:54:00Z", ...over }),
	});
	const testEndedRows: BackgroundRow[] = [
		testEnded("test:1", "bun run e2e", "passed", { passed: 118, exitCode: 0 }),
		testEnded("test:2", "bun run e2e", "failed", { passed: 115, failed: 3, exitCode: 1, failures: [{ file: "e2e/cart.spec.ts", name: "cart > empties the cart after an order" }, { file: "e2e/export.spec.ts", name: "export > writes a CSV" }, { file: "e2e/sign-in.spec.ts", name: "sign-in > sends a magic link" }] }),
		testEnded("test:3", "bun run e2e", "stopped", { passed: 42 }),
		testEnded("test:4", "bun run e2e", "timed_out", { passed: 97 }),
		testEnded("test:5", "bun run e2e", "oom", { passed: 61, exitCode: 137 }),
		testEnded("test:6", "bun run e2e", "killed", { passed: 61, exitCode: 137, cause: "killed by a signal from inside the box (not memory, not Yard)" }),
	];
	let subagentOpened = $state("None");
	let subagentStepsOpen = $state(true);
	const subagentSteps: ActivityStep[] = [
		{ id: "t1", kind: "search", label: "Searched useSelection", detail: "northport/atlas" },
		{ id: "t2", kind: "read", label: "Read AssetGrid.tsx", detail: "apps/web/src/assets/AssetGrid.tsx", href: "#SubagentThread" },
		{ id: "t3", kind: "run", label: "Ran rg -n useSelection", input: '{\n  "command": "rg -n useSelection"\n}', output: "src/assets/AssetGrid.tsx:12\nsrc/assets/BulkActionBar.tsx:4" },
	];
	let activityDoneOpen = $state(false);

	let chips = $state([
		{ id: "b1", label: "Bulk select sketch" },
		{ id: "b2", label: "northport/atlas" },
		{ id: "b3", label: "BulkActionBar.tsx" },
	]);

	// Composer
	let draft = $state("");
	let working = $state(false);
	let attachments = $state<ComposerAttachment[]>([
		{ id: "a1", name: "bulk-select-sketch.png" },
		{ id: "a2", name: "support-thread-export-2026-03.csv", progress: 0.45 },
	]);
	let queued = $state([{ id: "q1", text: "Also keep Undo working after a bulk delete" }]);
	let sent = $state("None");
	let pickerOpen = $state(false);
	let nextId = 0;
	let listening = $state(false);
	let integrationKey = $state("");
	const demoFiles = ["apps/web/src/users/BulkActionBar.tsx", "apps/web/src/assets/AssetGrid.tsx", "apps/web/src/assets/useAssetSelection.ts", "docs/bulk-select.md"];
	const demoCommands: ComposerCommand[] = [
		{ name: "stop", summary: "Stop the agent's turn", run: () => (working = false) },
		{ name: "model", summary: "Choose the agent and model", run: () => (pickerOpen = true) },
		{ name: "spec", args: "<what it should do>", summary: "Start a project from this", run: () => (sent = "spec") },
		{ name: "clear", summary: "Empty the message", run: () => (draft = "") },
	];

	const agents: PickerAgent[] = [
		{
			id: "claude",
			label: "Claude Code",
			connected: true,
			models: [
				{ id: "opus", label: "Claude Opus", hint: "Default" },
				{ id: "sonnet", label: "Claude Sonnet", hint: "Fast" },
			],
		},
		{ id: "codex", label: "Codex", connected: true, models: [{ id: "gpt", label: "OpenAI GPT" }] },
		{ id: "cursor", label: "Cursor", connected: false, models: [{ id: "composer", label: "Cursor Composer" }] },
	];
	let agent = $state("claude");
	let model = $state("opus");
	let effort = $state("high");
	const modelLabel = $derived(
		`${agents.find((a) => a.id === agent)?.models.find((m) => m.id === model)?.label ?? "Model"}, ${effort}`,
	);

	function send() {
		if (working) queued = [...queued, { id: `q${++nextId}`, text: draft }];
		else sent = draft || `${attachments.length} attachment(s)`;
		draft = "";
	}

	function steer(id?: string) {
		const text = id ? queued.find((q) => q.id === id)?.text : draft;
		if (id) queued = queued.filter((q) => q.id !== id);
		else draft = "";
		sent = `steered: ${text ?? ""}`;
	}

	// Questions
	const questions: Question[] = [
		{ id: "scope", question: "Should bulk select also apply to the list view, or only the grid?", type: "choice", options: ["Grid only", "Grid and list", "Let me decide later"] },
		{ id: "actions", question: "Which bulk actions should ship first?", type: "multi", options: ["Move", "Tag", "Download", "Delete"] },
		{ id: "limit", question: "Is there a maximum number of assets a user can select at once?", type: "text" },
	];
	let answers = $state<Record<string, QuestionAnswer>>({ scope: "Grid and list", actions: ["Move", "Delete"] });
	// Options with pictures: two screenshots, an SVG and a small HTML page, and one option without a picture.
	const directionQuestions: Question[] = [
		{
			id: "direction",
			question: "Which direction should the homepage take?",
			type: "choice",
			options: ["Board first", "Spec first", "Bold type", "Logo-led", "Keep today's"],
			media: [
				{ option: "Board first", kind: "image", path: "uploads/board.png" },
				{ option: "Spec first", kind: "image", path: "uploads/spec.png" },
				{ option: "Bold type", kind: "html", path: "prototypes/home/round-1/bold.html" },
				{ option: "Logo-led", kind: "svg", path: "uploads/logo.svg" },
			],
		},
	];
	const directionPage = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>body{margin:0;font-family:system-ui,sans-serif;background:#111;color:#fff;display:grid;place-items:center;height:100vh}h1{font-size:120px;margin:0}p{font-size:28px;opacity:.7}</style></head><body><div><h1>Build together.</h1><p>One canvas, one spec, agents that ship.</p></div></body></html>`;
	const directionPictures: Record<string, OptionPicture> = {
		"uploads/board.png": { status: "image", src: "/marketing/board-light.png" },
		"uploads/spec.png": { status: "image", src: "/marketing/spec-light.png" },
		"prototypes/home/round-1/bold.html": { status: "page", html: directionPage },
		"uploads/logo.svg": { status: "image", src: "/favicon.svg" },
	};
	let directionAnswers = $state<Record<string, QuestionAnswer>>({ direction: "Spec first" });
	let note = $state("");
	let submitting = $state(false);
	let submitted = $state(false);
	// Chat action cards: a suggestion for the Yard team, and connecting what is missing.
	let suggestTitle = $state("Generate videos with Luma");
	let suggestBody = $state("I wanted a 10-second product teaser from the canvas sketches, rendered by Luma.");
	let suggestState = $state<"form" | "sent">("form");
	let suggestSending = $state(false);
	let actionEvent = $state("None");
	// ChatTabs / ChatForkConfirm
	const chatTabs: ChatTab[] = [
		{ id: "c1", label: "Bulk select for the asset grid", owner: "Hannah Lee", ownerId: "u1", mine: true, closable: true },
		{ id: "c4", label: "New chat", owner: "Hannah Lee", ownerId: "u1", mine: true, from: "Alex Kim", closable: true },
		{ id: "c2", label: "Alex Kim", owner: "Alex Kim", ownerId: "u3", mine: false, running: true },
		{ id: "c3", label: "Sam Ortiz", owner: "Sam Ortiz", ownerId: "u2", mine: false, title: "Why is the upload slow?" },
	];
	// ChatList / ChatRail: the same chats, with what each is doing and when it was last active.
	const chatRows: ChatTab[] = [
		{ ...chatTabs[0]!, running: true, when: "now" },
		{ ...chatTabs[1]!, attention: "waiting", when: "4m ago" },
		{ ...chatTabs[2]!, when: "12m ago", unread: 3 },
		{ ...chatTabs[3]!, attention: "error", when: "1h ago" },
	];
	let chatTab = $state("c1");
	let chatListing = $state(false);
	let chatTabEvent = $state("None");
	let forkEvent = $state("None");
	// UsagePopover
	const usageNow = Date.parse("2026-10-05T12:20:00Z");
	const usageTotals: UsageTotals = { inputTokens: 1840, outputTokens: 6210, cacheReadTokens: 3_920, cacheWriteTokens: 412, costUsd: 0.31, turns: 4 };
	const usageWindows = (five: number, week: number, rejected = false): UsageWindow[] => [
		{ kind: "five_hour", usedPercent: five, resetsAt: "2026-10-05T14:30:00Z", status: rejected ? "rejected" : "allowed" },
		{ kind: "weekly", usedPercent: week, resetsAt: "2026-10-09T18:00:00Z" },
	];
	let usageOpen = $state<string | null>(null);

	// Footer
	let histOpen = $state(false);
	let drawerOpen = $state(false);
	let healthTab = $state<HealthTab>("connection");
	let saveOpen = $state(false);
	let panel = $state<"git" | "term" | null>("git");
	let saveMessage = $state("");
	let reverted = $state("None");
	const commits = [
		{ sha: "a91f2c0d", short: "a91f2c", message: "Linked support thread", isHead: true, when: "2m ago" },
		{ sha: "7be4410a", short: "7be441", message: "Moved the bulk select sketch into the Asset grid context and renamed the frame", isHead: false, when: "1h ago" },
		{ sha: "01aa3f9e", short: "01aa3f", message: "Workspace created", isHead: false, when: "Mon" },
	];
	const changes = ["Edited note “Bulk select”", "Moved 2 blocks", "Added link block"];

	// Org
	const orgs = [
		{ id: "northport", name: "Northport", accent: true },
		{ id: "halcyon", name: "Halcyon Labs" },
	];
	let orgId = $state("northport");
	let orgOpen = $state(false);
	let roles = $state<Record<string, string>>({ u3: "Owner", u1: "Editor", u2: "Editor" });
	let notified = $state("None");

	// Connections: GitHub, repositories, agent accounts
	let connectionEvent = $state("None");
	let loginCode = $state("");
	let demoKey = $state("");
	const loginUrl = "https://claude.ai/oauth/authorize?code=true&client_id=9d1c250a";
	const loginStates: { note: string; state: AgentLoginView; stale?: boolean; runnersHref?: string }[] = [
		{ note: "starting", state: { phase: "starting", url: null, userCode: null, error: null } },
		{ note: "awaiting_code", state: { phase: "awaiting_code", url: loginUrl, userCode: null, error: null } },
		{ note: "verifying, stale", state: { phase: "verifying", url: loginUrl, userCode: null, error: null }, stale: true },
		{ note: "awaiting_device", state: { phase: "awaiting_device", url: "https://auth.openai.com/codex/device", userCode: "QK7M-2XWP", error: null } },
		{ note: "authorized", state: { phase: "authorized", url: null, userCode: null, error: null } },
		{ note: "expired", state: { phase: "expired", url: null, userCode: null, error: "The sign-in took too long. Start again." } },
		{
			note: "error, other computers",
			state: {
				phase: "error",
				url: null,
				userCode: null,
				error: "could not start box ws-ws_agentlogin: docker: Error response from daemon: not a directory",
				runner: { id: "rnr_laptop", name: "Laptop" },
				runners: [
					{ id: "rnr_laptop", name: "Laptop" },
					{ id: "rnr_hel", name: "debian-server-hel-1" },
				],
			},
		},
		{ note: "error, no computer", state: { phase: "error", url: null, userCode: null, error: "Signing in needs a computer, and none of yours is online." }, runnersHref: "#AgentLoginPanel" },
	];
	/** Which RunnerUpdateDialog demo is open. */
	let updateDialog = $state<"busy" | "old" | null>(null);
</script>









{#if paletteOpen}
	<CommandPalette
		query={paletteQuery}
		sections={paletteSections}
		selected={Math.min(paletteSelected, Math.max(0, paletteCount - 1))}
		shortcut="⌘K"
		oninput={(q) => ((paletteQuery = q), (paletteSelected = 0))}
		onmove={(delta) => (paletteSelected = Math.max(0, Math.min(paletteCount - 1, paletteSelected + delta)))}
		onpick={(index) => ((paletteEvent = paletteSections.flatMap((section) => section.items)[index]?.title ?? "None"), (paletteOpen = false))}
		onclose={() => (paletteOpen = false)}
		onact={() => ((paletteEvent = `Search everything for ${paletteQuery.trim()}`), (paletteOpen = false))}
	/>
{/if}













































{#if updateDialog === "busy"}
	<RunnerUpdateDialog
		runner="northport-gpu-01"
		rows={[
			{ title: "Bulk select in the asset library", what: "Agent turn", since: "for 4 min", href: "#RunnerUpdateDialog" },
			{ title: "Billing portal", what: "Terminal", since: "for 1 h 12 min" },
		]}
		hidden={1}
		turns
		onidle={() => (updateDialog = null)}
		onforce={() => (updateDialog = null)}
		oncancel={() => (updateDialog = null)}
	/>
{:else if updateDialog === "old"}
	<RunnerUpdateDialog runner="old-nuc" version="0.26.0" rows={[]} listed={false} whenIdle={false} onidle={() => (updateDialog = null)} onforce={() => (updateDialog = null)} oncancel={() => (updateDialog = null)} />
{/if}









{#if feedbackOpen}
	<FeedbackDialog {...feedbackDraft} page="/northport-studio/w/useyard-app/b/brd_v459bzjvmhzvqv2wjtmpy9adew/prototypes/blk_xg1bxvq5q2064274p3dwdbxfxc" onchange={(v) => (feedbackDraft = { ...feedbackDraft, ...v })} onsubmit={() => (feedbackOpen = false)} onclose={() => (feedbackOpen = false)} />
{/if}


{#if lightboxAt >= 0}
	<ImageLightbox
		images={lightboxImages}
		index={lightboxAt}
		comment={lightboxComment}
		note={lightboxNote}
		onindex={(i) => (lightboxAt = i)}
		onclose={() => (lightboxAt = -1)}
		onreference={() => (lightboxNote = "Attached to your message.")}
		oncommentinput={(value) => (lightboxComment = value)}
		oncomment={() => ((lightboxComment = ""), (lightboxNote = "Comment added to your message."))}
	/>
{/if}







