<script lang="ts">
	import { AgentAccountRow, Avatar, Drawer, Sheet, FeedbackDialog, FilePeek, ImageLightbox, type LightboxImage, GithubPeek, GithubPill, type FeedbackKind, AgentAddPanel, AgentLoginPanel, ConnectionCard, RepoRow, type AgentLoginView, CommandPalette, type CommandPaletteSection, NavMenu, type NavMenuAction, type NavMenuGroup, type NavMenuItem, TopNav, ContextSwitcher, RunnerChip, type RunnerChipKind, PresenceStack, type PresencePerson, NotificationsPanel, type NotificationFilter, type NotificationRow, AccountPanel, type AccountTheme, AuthShell, AvatarStack, BottomPanel, Button, CardRow, ChatActionCard, ChatActivity, SubagentList, type SubagentRow, BackgroundWorkList, type BackgroundRow, type BackgroundTestRun, SubagentThread, ChatForkConfirm, ChatMessage, ChatList, ChatRail, ChatTabs, type ChatTab, Composer, ComposerSuggest, DictationButton, type ComposerCommand, ContextChips, FeatureCard, FooterBar, FooterButton, GitPanelRow, HealthCard, HistoryList, IconButton, Icon, MarketingNav, MemberRow, ModelPicker, ModeSwitch, NotificationItem, OfflineBanner, PageHeader, Status, Tag, QuestionsCard, QuestionOption, RunnerDeviceChange, RunnerBusyList, RunnerVaultApproval, DnsRecordList, DomainStatus, IntegrationCard, RunnerRow, SavePanel, SidebarClosedRow, SidebarContainerRow, SidebarSectionLabel, TextField, UsageMeter, type UsageTotals, type UsageWindow, UserBadge, ViewTabs, containerStatusInfo, type ContainerAgentState, type ActivityStep, type ComposerAttachment, type HealthTab, type ContainerStatus, type PickerAgent, type OptionPicture, type Question, type QuestionAnswer, type ViewTab, QueuedMessages, RunnerUpdateDialog } from "@yard/shared/ui";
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
				{ id: "w3", name: "Marketing site", detail: "1 project, northport/site", status: { label: "Runner offline", tone: "danger" }, icon: "lock" },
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
	// ContextSwitcher, RunnerChip, PresenceStack, NotificationsPanel, AccountPanel: the new top bar's parts.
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
			{ id: "h1", name: "Sensor dashboard", href: "#ContextSwitcher", detail: "2 projects, 1 repository", meta: "Runner harbor-1", status: { label: "Ready", tone: "ok" } },
			{ id: "h2", name: "Field app", href: "#ContextSwitcher", detail: "0 projects, 2 repositories", meta: "No runner" },
		],
		o3: [],
	};
	let contextPreview = $state<string | null>(null);
	const contextWorkspaces = $derived((contextPreview ? (PREVIEW_WORKSPACES[contextPreview] ?? []) : WORKSPACE_GROUPS.flatMap((group) => group.items)).filter((item) => !topQueryOf("ctx").trim() || item.name.toLowerCase().includes(topQueryOf("ctx").trim().toLowerCase())));
	let runnerOpen = $state<RunnerChipKind | null>(null);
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
				{ id: "p2", title: "Bulk select in the asset grid", hint: "Working" },
				{ id: "p4", title: "Billing banner copy", hint: "Closed" },
			],
		},
		{
			section: "Actions",
			items: [
				{ id: "spec", title: "Write spec", shortcut: "⌘⇧S" },
				{ id: "note", title: "Add a note", hint: "Board", shortcut: "N" },
				{ id: "theme", title: "Switch to dark theme" },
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
		{ id: "c6", title: "Search index rebuild", status: "ready", agent: "error", error: "The runner went offline while the agent was working.", add: 31, del: 4, progress: { done: 1, total: 5 } },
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
	// UsageMeter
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
			note: "error, other runners",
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
		{ note: "error, no runner", state: { phase: "error", url: null, userCode: null, error: "Signing in needs a runner, and none of yours is online." }, runnersHref: "#AgentLoginPanel" },
	];
	/** Which RunnerUpdateDialog demo is open. */
	let updateDialog = $state<"busy" | "old" | null>(null);
</script>

<Demo name="TopNav" note="the one top bar: the logo, one organisation / workspace switcher, the runner only when it matters, Search in the middle, then who is here, Invite, notifications and the account; an organisation's pages add their menus, which fold into a Menu panel on a narrow bar ({topEvent})" column>
	{#snippet children(theme)}
		<div class="relative flex flex-col gap-3 overflow-visible">
			<div class="rounded-panel border border-line">
				<TopNav homeHref="#TopNav" onsearch={() => (paletteOpen = true)}>
					{#snippet switchers()}
						<ContextSwitcher org={{ id: "o1", name: "Northport Studio" }} workspace="Asset library" open={topMenu === "top-ctx" && theme === "light"} ontoggle={(open) => ((contextPreview = null), toggleTop("top-ctx", open))} orgs={CONTEXT_ORGS} workspaces={contextWorkspaces} preview={contextPreview} onpreview={(o) => (contextPreview = o.current ? null : o.id)} allHref="#TopNav" actions={CONTEXT_ACTIONS} query={topQueryOf("ctx")} onquery={(q) => setTopQuery("ctx", q)} onaction={(action) => (topEvent = action.label)} class="max-w-[440px]" />
					{/snippet}
					{#snippet search()}
						<button type="button" class="inline-flex h-10 w-[300px] min-w-10 shrink items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-body text-fg-muted" onclick={() => (paletteOpen = true)}><Icon name="search" size={16} /><span class="min-w-0 flex-1 truncate text-left">Search or jump to…</span><kbd class="rounded-control border border-line px-1.5 text-small">⌘K</kbd></button>
					{/snippet}
					{#snippet actions()}
						<PresenceStack people={PRESENCE} open={false} ontoggle={() => (topEvent = "Here now")} />
						<Button variant="secondary" size="md"><Icon name="users" size={16} />Invite</Button>
						<IconButton label="Notifications" size={40}><Icon name="bell" size={20} /></IconButton>
						<span class="grid size-10 place-items-center"><Avatar name="Hannah Lee" seed="u1" size={28} /></span>
					{/snippet}
				</TopNav>
			</div>
			<div class="rounded-panel border border-line">
				<TopNav homeHref="#TopNav" links={TOP_LINKS} menuOpen={topMobile && theme === "light"} onmenu={(open) => (topMobile = open)} onsearch={() => (paletteOpen = true)}>
					{#snippet switchers()}
						<ContextSwitcher org={{ id: "o1", name: "Northport Studio" }} workspace="All workspaces" current open={false} ontoggle={() => (topEvent = "Switcher")} orgs={CONTEXT_ORGS} workspaces={[]} allHref="#TopNav" query="" onquery={() => {}} class="max-w-[440px]" />
					{/snippet}
					{#snippet menus()}
						<NavMenu id="demo-top-runners" label="Runners" count={2} countLabel="runners" open={topMenu === "top-runners" && theme === "light"} ontoggle={(open) => toggleTop("top-runners", open)} groups={filterGroups(RUNNER_GROUPS, topQueryOf("top-runners"))} description="Runners are the machines that host workspaces." searchLabel="Find a runner" query={topQueryOf("top-runners")} onquery={(q) => setTopQuery("top-runners", q)} />
						<NavMenu id="demo-top-settings" label="Settings" open={false} ontoggle={() => (topEvent = "Settings")} groups={[]} query="" onquery={() => {}} />
					{/snippet}
					{#snippet actions()}
						<IconButton label="Search" shortcut="⌘K" variant="outline" size={40} onclick={() => (paletteOpen = true)}><Icon name="search" size={16} /></IconButton>
						<IconButton label="Notifications" size={40}><Icon name="bell" size={20} /></IconButton>
						<span class="grid size-10 place-items-center"><Avatar name="Hannah Lee" seed="u1" size={28} /></span>
					{/snippet}
				</TopNav>
			</div>
		</div>
	{/snippet}
</Demo>

<Demo name="ContextSwitcher" note="one button for the organisation and the workspace; its panel has the organisations at the left and the chosen one's workspaces at the right, each with its status and runner, a search over both, and New workspace, Settings and Repositories; on a phone the button has two lines and the panel is a sheet ({topEvent})" surface="deep">
	{#snippet children(theme)}
		<ContextSwitcher org={{ id: "o1", name: "Northport Studio" }} workspace="Asset library" open={topMenu === "ctx" && theme === "light"} ontoggle={(open) => toggleTop("ctx", open)} orgs={CONTEXT_ORGS} workspaces={contextWorkspaces} allHref="#ContextSwitcher" actions={CONTEXT_ACTIONS} orgActions={[{ id: "new-org", label: "New organisation", icon: "plus" }]} query={topQueryOf("ctx")} onquery={(q) => setTopQuery("ctx", q)} onaction={(action) => (topEvent = action.label)} />
		<ContextSwitcher org={{ id: "o1", name: "Northport Studio" }} workspace="Asset library" phone open={false} ontoggle={() => (topEvent = "Phone switcher")} orgs={CONTEXT_ORGS} workspaces={[]} allHref="#ContextSwitcher" query="" onquery={() => {}} />
	{/snippet}
</Demo>

<Demo name="RunnerChip" note="the runner in the top bar only when it matters: offline (red, read-only), the connection lagging (yellow, read-only), near a limit (yellow), or not the organisation's default (blue); the chip opens a card with what it means and what to do; a phone shows a strip under the bar that opens a sheet" surface="deep" column>
	{#snippet children(theme)}
		<div class="flex flex-wrap items-center gap-2">
			<RunnerChip kind="offline" name="debian-runner-hel-1" detail="4 min" since="Offline since 10:42, 4m ago" explanation="This workspace is read-only until it is back: agents, apps and saving wait for it. Your changes are kept." facts={[{ label: "Last seen", value: "10:42" }, { label: "Storage", value: "Synced 6m ago" }]} onretry={() => {}} onmove={() => {}} settingsHref="#RunnerChip" open={runnerOpen === "offline" && theme === "light"} ontoggle={(open) => (runnerOpen = open ? "offline" : null)} />
			<RunnerChip kind="lagging" name="debian-runner-hel-1" detail="no reply for 18 s" since="No reply from the server" explanation="The server has not answered for a while, so what you see may be out of date. The workspace is read-only until it recovers, so nothing typed is lost on the way. It usually clears by itself within seconds." facts={[{ label: "Last reply", value: "18 s ago" }]} onretry={() => {}} open={runnerOpen === "lagging" && theme === "light"} ontoggle={(open) => (runnerOpen = open ? "lagging" : null)} />
			<RunnerChip kind="busy" name="debian-runner-hel-1" detail="CPU" since="Under load" explanation="CPU is over 90%. Everything keeps working, but agents and apps may be slow." open={runnerOpen === "busy" && theme === "light"} ontoggle={(open) => (runnerOpen = open ? "busy" : null)} />
			<RunnerChip kind="elsewhere" name="gpu-box-2" detail="not the default" open={false} ontoggle={() => {}} />
		</div>
		<div class="w-[390px] max-w-full overflow-hidden rounded-panel border border-line">
			<RunnerChip kind="offline" name="debian-runner-hel-1" detail="4 min" phone open={false} ontoggle={() => {}} />
		</div>
		<div class="w-[390px] max-w-full overflow-hidden rounded-panel border border-line">
			<RunnerChip kind="lagging" name="debian-runner-hel-1" detail="reconnecting" phone open={false} ontoggle={() => {}} />
		</div>
	{/snippet}
</Demo>

<Demo name="PresenceStack" note="who is here: 28px faces with an online dot; resting on one opens who they are and where they are, with Go to; +N lists everyone; on a phone one face and the count in a pill that opens Here now, with Invite people at its foot" surface="deep">
	{#snippet children(theme)}
		<PresenceStack people={PRESENCE} max={3} open={presenceOpen && theme === "light"} ontoggle={(open) => (presenceOpen = open)} />
		<PresenceStack people={PRESENCE} phone open={false} ontoggle={() => {}} oninvite={() => {}} />
	{/snippet}
</Demo>

<Demo name="NotificationsPanel" note="the bell's panel: Unread, All and Needs you; Today and Earlier; each with what happened, where and one line of it; one that no longer needs anyone reads as Handled; Mark all as read and the settings gear; on a phone it fills a sheet ({notificationEvent})" surface="deep">
	<div class="flex h-[460px] w-[440px] max-w-full flex-col overflow-hidden rounded-panel border border-line bg-surface">
		<NotificationsPanel items={NOTIFICATION_ROWS} unread={2} filter={notificationFilter} onfilter={(f) => (notificationFilter = f)} onselect={(id) => (notificationEvent = id)} onmarkall={() => (notificationEvent = "Mark all as read")} onclear={() => (notificationEvent = "Clear all")} settingsHref="#NotificationsPanel" />
	</div>
</Demo>

<Demo name="AccountPanel" note="the account, last in the bar: your face with your organisation's tile; the panel has you, your organisation with its role, plan and seats and its four links, your own settings, the theme in place, Docs, shortcuts, feedback and Sign out ({accountEvent}, theme {accountTheme})" surface="deep">
	{#snippet children(theme)}
		<AccountPanel
			user={{ id: "u1", name: "Hannah Lee", email: "hannah@northport.dev" }}
			org={{ id: "o1", name: "Northport Studio", detail: "Admin · Team plan", seats: { used: 7, included: 10 } }}
			onswitch={() => (accountEvent = "Switch")}
			orgLinks={[
				{ id: "members", label: "Members", icon: "users", href: "#AccountPanel" },
				{ id: "runners", label: "Runners · 2", icon: "server", href: "#AccountPanel" },
				{ id: "billing", label: "Billing", icon: "key", href: "#AccountPanel" },
				{ id: "settings", label: "Settings", icon: "gear", href: "#AccountPanel" },
			]}
			links={[
				{ id: "profile", label: "Profile and account", icon: "user", href: "#AccountPanel" },
				{ id: "email", label: "Notification settings", icon: "bell", href: "#AccountPanel" },
				{ id: "docs", label: "Docs", icon: "help", href: "#AccountPanel", external: true, divider: true },
				{ id: "feedback", label: "Send feedback", icon: "megaphone" },
			]}
			theme={accountTheme}
			ontheme={(t) => (accountTheme = t)}
			onselect={(id) => (accountEvent = id)}
			onsignout={() => (accountEvent = "Sign out")}
			open={accountOpen && theme === "light"}
			ontoggle={(open) => (accountOpen = open)}
		/>
	{/snippet}
</Demo>

<Demo name="NavMenu" note="a top bar menu: a switcher (organisation, workspace) or a level's menu (Projects, Runners); opens on click, Enter or Space; search, groups of cards with a status, actions in the side column; loading and empty" surface="deep">
	{#snippet children(theme)}
		<NavMenu id="demo-ws" kind="switcher" label="Asset library" open={topMenu === "ws" && theme === "light"} ontoggle={(open) => toggleTop("ws", open)} groups={filterGroups(WORKSPACE_GROUPS, topQueryOf("ws"))} actions={WORKSPACE_ACTIONS} description="A workspace is one board, its repositories and the projects agents work on." searchLabel="Find a workspace" query={topQueryOf("ws")} onquery={(q) => setTopQuery("ws", q)} onselect={(item) => (topEvent = item.name)} onaction={(action) => (topEvent = action.label)} />
		<NavMenu id="demo-projects" label="Projects" count={3} countLabel="open projects" current open={topMenu === "projects" && theme === "light"} ontoggle={(open) => toggleTop("projects", open)} groups={filterGroups(PROJECT_GROUPS, topQueryOf("projects"))} actions={PROJECT_ACTIONS} description="Each project is one task: a spec, its branches and the agent working on it." searchLabel="Find a project" query={topQueryOf("projects")} onquery={(q) => setTopQuery("projects", q)} onselect={(item) => (topEvent = item.name)} onaction={(action) => (topEvent = action.label)} />
		<NavMenu id="demo-runners" label="Runners" count={2} countLabel="runners" open={topMenu === "runners" && theme === "light"} ontoggle={(open) => toggleTop("runners", open)} groups={filterGroups(RUNNER_GROUPS, topQueryOf("runners"))} description="Runners are the machines that host workspaces." searchLabel="Find a runner" query={topQueryOf("runners")} onquery={(q) => setTopQuery("runners", q)} />
		<NavMenu id="demo-loading" label="Projects" open={topMenu === "loading" && theme === "light"} ontoggle={(open) => toggleTop("loading", open)} groups={[]} loading query="" onquery={() => {}} />
		<NavMenu id="demo-empty" label="Settings" open={topMenu === "empty" && theme === "light"} ontoggle={(open) => toggleTop("empty", open)} groups={[]} empty="No settings match." query="" onquery={() => {}} />
	{/snippet}
</Demo>

<Demo name="CommandPalette" note="Search in the top bar, ⌘K or Ctrl K: sections of results, arrows move, Enter picks, Escape closes ({paletteEvent})">
	<Button variant="secondary" onclick={() => (paletteOpen = true)}>Open the command palette</Button>
</Demo>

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
	/>
{/if}

<Demo name="ViewTabs" note="one tab bar for every view, first in the toolbar row at the top left of the canvas area, before the cursor picker: the workspace has Board and Files, a project Spec, Context, Progress, Files, Git and Apps; keys 1–4 in the tooltips. On a phone only the icons (compact), each named in its tooltip; on a crowded row (a project's board) the current one keeps its label" column>
	<div class="canvas-dots flex flex-wrap items-center gap-[8px] rounded-panel bg-bg p-[12px]">
		<ViewTabs tabs={WORKSPACE_VIEWS} value={workspaceView} label="Workspace views" onselect={(id) => (workspaceView = id)} />
		<ModeSwitch mode="select" onchange={() => {}} />
	</div>
	<div class="canvas-dots flex flex-wrap items-center gap-[8px] rounded-panel bg-bg p-[12px]">
		<ViewTabs tabs={PROJECT_VIEWS} value={projectView} label="Project views" onselect={(id) => (projectView = id)} />
	</div>
	<div class="canvas-dots flex flex-wrap items-center gap-[8px] rounded-panel bg-bg p-[12px]">
		<ViewTabs tabs={PROJECT_VIEWS} value={projectView} label="Project views, crowded row" compact="others" onselect={(id) => (projectView = id)} />
		<ModeSwitch mode="select" onchange={() => {}} />
	</div>
	<div class="canvas-dots flex flex-wrap items-center gap-[8px] rounded-panel bg-bg p-[12px]">
		<ViewTabs tabs={WORKSPACE_VIEWS} value={workspaceView} label="Workspace views, phone" compact onselect={(id) => (workspaceView = id)} />
		<ModeSwitch mode="select" compact onchange={() => {}} />
	</div>
	<span class="text-small text-fg-muted">Workspace: {workspaceView}, project: {projectView}</span>
</Demo>

<Demo name="OfflineBanner" note="runner offline: the workspace is read-only" column>
	<OfflineBanner runnerName="yard-server-01" lastSynced="4 min ago" />
	<OfflineBanner runnerName="northport-gpu-01" />
	<OfflineBanner runnerName="yard-server-01" lastSynced="4 min ago" storage />
	<OfflineBanner runnerName="alex-macbook" storage={false} />
</Demo>

<Demo name="SidebarSectionLabel" surface="deep">
	<div class="flex w-[230px] flex-col">
		<SidebarSectionLabel label="Projects (2)" />
		<SidebarSectionLabel label="Projects (5)">
			{#snippet trailing()}<button type="button" class="inline-flex min-h-6 items-center gap-1 rounded-control border-none bg-transparent px-1 text-small text-accent-text hover:bg-surface-hover"><Icon name="plus" size={16} />New project</button>{/snippet}
		</SidebarSectionLabel>
		<SidebarSectionLabel label="Closed (3)" expanded={closedOpen} ontoggle={() => (closedOpen = !closedOpen)} />
	</div>
</Demo>

<Demo name="SidebarClosedRow" note="closed projects under the folded section: reopen or delete; busy while reopening; for a viewer; last action: {closedAction}" surface="deep">
	<div class="flex w-[230px] flex-col gap-[2px]">
		<SidebarClosedRow title="Undo for bulk delete" closed="2 days ago" onselect={() => (closedAction = "open")} onreopen={() => (closedAction = "reopen")} ondelete={() => (closedAction = "delete")} />
		<SidebarClosedRow title="Asset grid keyboard navigation and focus rings across every view" closed="yesterday" active onselect={() => (closedAction = "open")} onreopen={() => (closedAction = "reopen")} ondelete={() => (closedAction = "delete")} />
		<SidebarClosedRow title="Bulk select in the asset grid" closed="3 days ago" merged onselect={() => {}} onreopen={() => {}} ondelete={() => {}} />
		<SidebarClosedRow title="Billing banner copy" closed="just now" busy onselect={() => {}} onreopen={() => {}} ondelete={() => {}} />
		<SidebarClosedRow title="Research notes" closed="Mar 3, 2026" onselect={() => (closedAction = "open")} />
	</div>
</Demo>

<Demo
	name="SidebarContainerRow"
	note="creating, draft, working in the background (Working in background, the command and how long it has run under it), working (the agent's progress file, else its task list: one bar with what is done in green, what is in progress in blue and the rest left, the same numbers on a line under the status, then what the agent is on, several steps at once named in one line with the full text on hover; no commands), blocked (bar and caption in yellow), needs input, stopped short (Stopped), stopped with an error (Error, the reason on hover), setup failed, done (criteria counted), done reading where its branches stand (Ready to push, Ready for PR, PR conflicts, Ready to merge, Merged), done with a criterion open (2/3, 1 open, yellow bar); quick actions on hover or focus (always on touch): Stop while the agent runs, Start/Resume when that is next, Close, and ⋯ for the menu; the last row is one a block is dragged over; selected (⌘/Ctrl- or Shift-click) and the merge queue's states: queued #n, merging, resolving conflicts, waiting for CI, merge failed ({rowMenu})"
	surface="deep"
>
	<div class="flex w-[230px] flex-col gap-[6px]">
		{#each containers as c (c.id)}
			<SidebarContainerRow
				title={c.title}
				status={c.status}
				direct={c.direct}
				agentState={c.agent}
				criteria={c.criteria}
				statusTitle={c.error}
				additions={c.add}
				deletions={c.del}
				active={sidebarView === c.id}
				progress={c.progress}
				caption={c.caption}
				dropId={c.id}
				onselect={() => (sidebarView = c.id)}
				onstop={c.status === "ready" && c.agent === "running" ? () => (rowMenu = `stop ${c.title}`) : undefined}
				onstart={c.status === "draft" || (c.status === "ready" && (c.agent === "idle" || c.agent === "error")) ? () => (rowMenu = `start ${c.title}`) : undefined}
				startLabel={c.status === "draft" ? "Work" : "Resume"}
				onclose={() => (rowMenu = `close ${c.title}`)}
				onmenu={() => (rowMenu = `menu of ${c.title}`)}
			/>
		{/each}
		<SidebarContainerRow title="Drop target" status="draft" agentState="idle" additions={0} deletions={0} active={false} dropActive onselect={() => {}} />
		<SidebarContainerRow title="Fix the header typo (no spec)" status="creating" direct agentState="running" additions={0} deletions={0} active={false} caption="setting up" onselect={() => {}} />
		<SidebarContainerRow title="Being renamed" status="draft" agentState="idle" additions={0} deletions={0} active={false} renaming renameHint="The folder and branch keep the name being-renamed" onrename={() => {}} onselect={() => {}} />
		<div class="h-[26px]"></div>
		<SidebarContainerRow title="Slow suite, in the background" status="ready" agentState="background" additions={96} deletions={7} active={false} progress={{ done: 5, total: 5, source: "plan" }} caption="e2e: 42 of 118, 6 min, +1 more" onselect={() => {}} onstop={() => (rowMenu = "stop Slow suite")} />
		<SidebarContainerRow title="Slow suite, a test failed" status="ready" agentState="background" additions={96} deletions={7} active={false} progress={{ done: 5, total: 5, source: "plan" }} caption="e2e: 42 of 118, 2 failed, 6 min" failing onselect={() => {}} onstop={() => (rowMenu = "stop Slow suite")} />
		<SidebarContainerRow title="Done, and the agent is at it again" status="done" agentState="running" additions={212} deletions={38} active={false} progress={{ done: 6, total: 6, source: "criteria" }} caption="Editing done-bar.ts" onselect={() => {}} />
		<SidebarContainerRow title="Progress file, three steps at once" status="ready" agentState="running" additions={148} deletions={12} active={false} progress={{ done: 5, active: 3, total: 12, source: "file" }} caption="Stored width, per browser, Journeys for the docked panel, Update the design docs" onselect={() => {}} />
		<SidebarContainerRow title="Blocked on a question" status="ready" agentState="awaiting_input" additions={64} deletions={3} active={false} progress={{ done: 4, active: 1, total: 9, source: "file" }} blocked caption="Migration: which column type?" onselect={() => {}} />
		<div class="h-[26px]"></div>
		<!-- A done project reads where its branches stand (shipState), not plain "Done". -->
		{#each [["needs_push", "Done: needs push"], ["needs_pr", "Done: needs PR"], ["conflicts", "Done: PR conflicts"], ["mergeable", "Done: mergeable"], ["merged", "Done: merged"]] as const as [ship, title] (ship)}
			<SidebarContainerRow {title} status="done" agentState="idle" {ship} additions={40} deletions={6} active={false} progress={{ done: 6, total: 6, source: "criteria" }} onselect={() => {}} />
		{/each}
		<div class="h-[26px]"></div>
		<!-- Selected with ⌘/Ctrl- or Shift-click, and the merge queue's states. -->
		<SidebarContainerRow title="Selected (⌘-click)" status="done" agentState="idle" additions={40} deletions={6} active={false} selected onselect={() => {}} />
		<SidebarContainerRow title="Merge queue: queued" status="done" agentState="idle" additions={40} deletions={6} active={false} queue={{ label: "Queued, #2", tone: "accent" }} onselect={() => {}} />
		<SidebarContainerRow title="Merge queue: merging" status="done" agentState="idle" additions={88} deletions={12} active={false} queue={{ label: "Merging", tone: "accent" }} onselect={() => {}} />
		<SidebarContainerRow title="Merge queue: resolving conflicts" status="done" agentState="running" additions={88} deletions={12} active={false} queue={{ label: "Resolving conflicts", tone: "amber" }} caption="Merging origin/main into ctr/search" onselect={() => {}} />
		<SidebarContainerRow title="Merge queue: waiting for CI" status="done" agentState="idle" additions={12} deletions={3} active={false} queue={{ label: "Waiting for CI", tone: "accent" }} onselect={() => {}} />
		<SidebarContainerRow title="Merge queue: failed" status="done" agentState="idle" additions={12} deletions={3} active={false} queue={{ label: "Merge failed", tone: "red" }} onselect={() => {}} />
		<!-- Every worktree pull request merged: "Merged"; one still open keeps "Done". -->
		<SidebarContainerRow title="Pull requests merged" status="done" agentState="idle" additions={40} deletions={6} active={false} prs={[{ state: "merged" }, { state: "merged" }]} onselect={() => {}} />
		<SidebarContainerRow title="One merged, one open" status="done" agentState="idle" additions={40} deletions={6} active={false} prs={[{ state: "merged" }, { state: "open" }]} onselect={() => {}} />
	</div>
	<div class="flex flex-col gap-[6px] self-start">
		<span class="font-mono text-small text-fg-muted">containerStatusInfo()</span>
		{#each statusCases as [status, agentState, direct, criteria] (`${status} ${agentState} ${direct} ${JSON.stringify(criteria)}`)}
			{@const info = containerStatusInfo(status, { direct, agentState, criteria })}
			<span class="flex items-center gap-[8px] font-mono text-small text-fg-muted">{status} + {agentState}{direct ? " (direct)" : ""}{criteria ? ` ${criteria.done}/${criteria.total}${criteria.accepted ? " accepted" : ""}` : ""}: <Status tone={info.tone} label={info.label} /> stage {info.stageIndex}</span>
		{/each}
	</div>
</Demo>

<Demo name="SidebarContainerRow" note="compact (the sidebar tree's project rows): a status dot and the title, the dot in the status tone (blue while the agent works), yellow when blocked, red when a test failed; quick actions on hover as on the full row; the active one and a selected one; the card a compact row shows beside the sidebar on hover or keyboard focus, drawn here under the last row (`peek`)" surface="deep">
	<div class="flex w-[230px] flex-col gap-px">
		{#each containers as c (c.id)}
			<SidebarContainerRow compact title={c.title} status={c.status} direct={c.direct} agentState={c.agent} criteria={c.criteria} statusTitle={c.error} additions={c.add} deletions={c.del} active={sidebarView === c.id} progress={c.progress} caption={c.caption} onselect={() => (sidebarView = c.id)} onclose={() => (rowMenu = `close ${c.title}`)} onmenu={() => (rowMenu = `menu of ${c.title}`)} />
		{/each}
		<SidebarContainerRow compact title="Blocked on a question" status="ready" agentState="awaiting_input" additions={64} deletions={3} active={false} progress={{ done: 4, active: 1, total: 9, source: "file" }} blocked caption="Migration: which column type?" onselect={() => {}} />
		<SidebarContainerRow compact title="Selected (⌘-click)" status="done" agentState="idle" additions={40} deletions={6} active={false} selected onselect={() => {}} />
		<SidebarContainerRow compact peek title="Merge queue: resolving conflicts" status="done" agentState="running" additions={88} deletions={12} active={false} progress={{ done: 9, total: 10, source: "criteria" }} queue={{ label: "Resolving conflicts", tone: "warn" }} caption="Merging origin/main into ctr/search" onselect={() => {}} />
	</div>
</Demo>

<Demo name="ChatMessage" note="user, other author (with their avatar, in their colour), assistant text, markdown (a file name that opens the file), an image from the workspace, a gallery of pictures in a row and of those the turn made, a wide table that scrolls in its own box, streaming, log tones, a git line with a pull request link, a memory kill with the link to the limit">
	<div class="flex w-[340px] flex-col gap-[11px] rounded-panel bg-surface p-[14px]">
		<ChatMessage role="assistant" text="Workspace agent. I can edit workspace files, arrange the canvas, or research the repos. Each project has its own agent and chat." />
		<ChatMessage role="user" text="Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo." />
		<ChatMessage role="user" author="Hannah Lee" authorId="usr_hannah" text="And make sure shift-click selects a range." />
		<ChatMessage role="log" time="09:10" text="spec.md locked, 2 worktrees created" tone="accent" />
		<ChatMessage role="assistant" html={markdown} />
		<ChatMessage role="assistant" html={media} />
		<ChatMessage role="assistant" html={gallery} />
		<ChatMessage role="assistant" html={table} />
		<ChatMessage role="log" time="09:12" text="Billing banner copy done" tone="green" />
		<ChatMessage role="log" time="09:14" text="pnpm test failed in northport/atlas" tone="red" />
		<ChatMessage role="log" time="09:15" text="Agent stopped" />
		<ChatMessage role="log" time="09:20" text="Alex Kim merged PR #12 in atlas" tone="green" href="https://github.com/northport/atlas/pull/12" linkLabel="#12" />
		<div class="flex flex-wrap items-baseline gap-x-[10px] gap-y-[3px]">
			<ChatMessage role="log" time="09:22" text="`bun run check` was killed: the box hit its 4 GB memory limit (peak 4.0 GB)." tone="red" />
			<a class="font-mono text-small text-fg-muted underline underline-offset-2 hover:text-fg" href="?settings=resources">Raise memory limit</a>
		</div>
		<ChatMessage role="assistant" text="Looking at how AssetGrid.tsx tracks selection" streaming />
		<ChatMessage role="assistant" html="<p>Range selection needs the last clicked index, so I am adding <code>anchorIndex</code></p>" streaming />
	</div>
</Demo>

<Demo name="FilePeek" note="the preview a file link shows while the pointer rests on it: an excerpt around the linked line, loading, an image, an error">
	<div class="flex min-w-0 flex-wrap items-start gap-[14px] [&>*]:max-w-full">
		<FilePeek inline anchor={null} name="BulkActionBar.tsx" location="~/atlas-bulk/atlas/apps/web/src/components/assets" meta="tsx, 48 lines, 1.6 KB" status="ready" lines={peekLines} mark={13} />
		<FilePeek inline anchor={null} name="AssetGrid.tsx" location="~/atlas-bulk/atlas/apps/web/src/components/assets" status="loading" />
		<FilePeek inline anchor={null} name="mood-board.png" location="~/uploads" meta="182 KB" status="binary" image="/og.png" />
		<FilePeek inline anchor={null} name="release.md" location="~/notes" status="error" error="The runner is offline." />
	</div>
</Demo>

<Demo name="GithubPill" note="a GitHub link of a repository the workspace has, as a chip in text: a file and its lines, a pull request by state, an issue, a commit, the repository">
	<p class="m-0 max-w-[560px] text-small text-fg">
		The agent stopped in <GithubPill kind="file" label="containers.ts:997–1005" href="https://github.com/northport/atlas/blob/main/apps/api/src/lib/containers.ts#L997-L1005" />, fixed in
		<GithubPill kind="pull" state="open" label="#12 Keep long fetches open" href="https://github.com/northport/atlas/pull/12" />, after
		<GithubPill kind="pull" state="merged" label="#9" href="https://github.com/northport/atlas/pull/9" /> and
		<GithubPill kind="pull" state="draft" label="#14" href="https://github.com/northport/atlas/pull/14" />; reported in
		<GithubPill kind="issue" state="closed" label="#31" href="https://github.com/northport/atlas/issues/31" />, introduced by
		<GithubPill kind="commit" label="4cbb481" href="https://github.com/northport/atlas/commit/4cbb481" /> in
		<GithubPill kind="repo" label="northport/atlas" href="https://github.com/northport/atlas" />.
	</p>
</Demo>

<Demo name="GithubPeek" note="the card a GitHub link shows while the pointer rests on it: a pull request, an issue, a commit, a file excerpt, loading and an error">
	<div class="flex min-w-0 flex-wrap items-start gap-[14px] [&>*]:max-w-full">
		<GithubPeek inline anchor={null} kind="pull" state="open" heading="Keep long git requests open instead of ending in 502" context="northport/atlas #12" details={["alexkim", "ctr/fetch into main", "+38 −3", "4 comments", "updated 2h ago"]} status="ready" hint="Click to open on GitHub" />
		<GithubPeek inline anchor={null} kind="issue" state="closed" heading="Could not fetch main: Failed to fetch" context="northport/atlas #31" details={["sam", "bug", "2 comments"]} status="ready" hint="Click to open on GitHub" />
		<GithubPeek inline anchor={null} kind="commit" heading="fix(canvas): re-subscribe document after a refused subscription" context="northport/atlas 36cdd39" details={["alexkim", "Oct 3"]} status="ready" hint="Click to open on GitHub" />
		<GithubPeek inline anchor={null} kind="file" heading="BulkActionBar.tsx" context="northport/atlas, apps/web/src/components/assets" details={["main", "lines 12–14"]} lines={peekLines} mark={13} status="ready" hint="Click to open in Yard, ⌘-click for GitHub" />
		<GithubPeek inline anchor={null} kind="pull" heading="" context="northport/atlas #15" status="loading" />
		<GithubPeek inline anchor={null} kind="issue" heading="#40" context="northport/atlas" status="error" error="GitHub did not answer. Connect GitHub under Account to see private repositories." />
	</div>
</Demo>

<Demo name="ChatActivity" note="running (open; steps about a file link to it; a read of an image shows it; a command says what ran, with its folder as a tag, and opens to its commands one by one; a sent message opens to what it says; an edit that asked in a doc reads Asked in the doc · section · N), finished (collapsed), empty">
	<div class="flex w-[340px] flex-col gap-[11px] rounded-panel bg-surface p-[14px]">
		<ChatActivity {steps} running open={activityOpen} ontoggle={() => (activityOpen = !activityOpen)} onopen={(id) => (subagentOpened = id)} />
		<ChatActivity {steps} running={false} summary="Edited 2 files and ran the tests" open={activityDoneOpen} ontoggle={() => (activityDoneOpen = !activityDoneOpen)} />
		<ChatActivity steps={[]} running open ontoggle={() => {}} />
	</div>
</Demo>

<Demo name="SubagentList" note="the turn's subagents above its steps: running ones count their time up and can be stopped one by one (one is stopping), finished ones open read-only; in a chat only the running ones are listed, with the ended ones behind one row; that row opens them as a list of their own; without onstop (a finished turn) there are no Stop buttons">
	<div class="flex w-[360px] max-w-full flex-col gap-[14px] rounded-panel bg-surface p-[14px]">
		<SubagentList subagents={subagentRows} now={subagentNow} title="Running agents (2)" stopping={subagentStopping} onopen={(id) => (subagentOpened = id)} onstop={(id) => (subagentStopping = [...subagentStopping, id])} />
		<SubagentList subagents={subagentRows.slice(0, 2)} now={subagentNow} title="Running agents (2)" completed={{ label: "View 3 completed agents", tally: "1 done, 1 failed, 1 stopped" }} oncompleted={() => (subagentOpened = "the completed agents")} onopen={(id) => (subagentOpened = id)} />
		<SubagentList subagents={subagentRows.slice(2)} now={subagentNow} title="Completed in this chat (3)" onopen={(id) => (subagentOpened = id)} />
		<span class="text-small text-fg-muted">Opened: {subagentOpened}</span>
	</div>
</Demo>

<Demo name="BackgroundWorkList" note="what the agent left running in the box, under its last reply: each command on one line, how long it has run (counting up), Open on one that listens on a port (a private preview), Stop on a running one (one is stopping); a port no row holds is listed under the rows with its own Open; ended and stopped ones stay until the agent picks up the result; without onstop (read only) there are no Stop buttons">
	<div class="flex w-[360px] max-w-full flex-col gap-[14px] rounded-panel bg-surface p-[14px]">
		<BackgroundWorkList processes={backgroundRows} now={subagentNow} title="In background (2)" note="The agent picks up the result once these end." stopping={backgroundStopping} onstop={(id) => (backgroundStopping = [...backgroundStopping, id])} onopen={() => {}} listening={[{ port: 4173, command: "python3 -m http.server 4173" }]} />
		<BackgroundWorkList processes={backgroundRows.slice(2)} now={subagentNow} title="Background work (ended)" />
	</div>
	<!-- Test runs: a bar only with a total (exact, or "about" from the last run), failures that open to their names, a run gone quiet, output nobody can count, and each way a run ends. -->
	<div class="flex w-[360px] max-w-full flex-col gap-[14px] rounded-panel bg-surface p-[14px]" data-demo="test-runs">
		<BackgroundWorkList processes={testRows} now={subagentNow} title="In background (6)" note="The agent picks up the result once these end." open={["evc_2:510"]} onstop={() => {}} />
		<BackgroundWorkList processes={testEndedRows} now={subagentNow} title="Test runs" />
	</div>
</Demo>

<Demo name="SubagentThread" note="one subagent's own thread, in place of the feed: what it was asked (collapsed), its steps, its reply; running with Stop, and finished (read-only)">
	<div class="flex flex-wrap gap-[14px]">
		<div class="flex h-[420px] w-[360px] max-w-full flex-col overflow-hidden rounded-panel bg-surface">
			<SubagentThread subagent={{ ...subagentRows[0]!, prompt: "Find every place that calls useSelection in northport/atlas and list the files with line numbers.", background: true }} steps={subagentSteps} now={subagentNow} stepsOpen={subagentStepsOpen} onsteps={() => (subagentStepsOpen = !subagentStepsOpen)} onback={() => {}} onstop={() => {}} />
		</div>
		<div class="flex h-[420px] w-[360px] max-w-full flex-col overflow-hidden rounded-panel bg-surface">
			<SubagentThread subagent={{ ...subagentRows[2]!, prompt: "Run `ls /etc | wc -l` and report the number.", summary: "104" }} steps={[{ id: "u1", kind: "run", label: "Ran ls /etc | wc -l", output: "104" }]} now={subagentNow} stepsOpen={false} onsteps={() => {}} onback={() => {}}>
				{#snippet reply()}<ChatMessage role="assistant" html={"<p>There are <strong>104</strong> entries in <code>/etc</code>.</p>"} />{/snippet}
			</SubagentThread>
		</div>
	</div>
</Demo>

<Demo name="ComposerSuggest" note="what a composer offers while typing: /commands at the start, @files after a space; the highlighted row is picked with Enter or Tab">
	<div class="flex w-[340px] flex-col gap-[12px]">
		<div class="relative mt-[150px] h-[1px]"><ComposerSuggest id="demo-commands" items={demoCommands.map((command) => ({ kind: "command" as const, command }))} active={1} onpick={() => {}} onhover={() => {}} /></div>
		<div class="relative h-[1px]"><ComposerSuggest id="demo-files" placement="below" items={demoFiles.map((path) => ({ kind: "file" as const, path }))} active={0} onpick={() => {}} onhover={() => {}} /></div>
		<div class="h-[130px]"></div>
	</div>
</Demo>

<Demo name="IntegrationCard" note="not connected with the key field; connected (key shown only by its end); a key that can no longer be read; read-only for an org member" column>
	<div class="flex max-w-[620px] flex-col gap-[10px]">
		<IntegrationCard name="Mistral" description="Speech to text with Voxtral: dictation in the chat and in Create spec, in every browser." uses={["dictation"]} connected={false} draft={integrationKey} keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key from La Plateforme" oninput={(v) => (integrationKey = v)} onconnect={() => {}} ondisconnect={() => {}} />
		<IntegrationCard name="Mistral" description="Speech to text with Voxtral." uses={["dictation"]} connected hint="…a1b2" connectedLabel="3 days ago" draft="" keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key" oninput={() => {}} onconnect={() => {}} ondisconnect={() => {}} />
		<IntegrationCard name="Mistral" description="Speech to text with Voxtral." uses={["dictation"]} connected unreadable draft="" keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key" problem="Mistral refused that key. Check it and try again." oninput={() => {}} onconnect={() => {}} ondisconnect={() => {}} />
		<IntegrationCard name="Mistral" description="Speech to text with Voxtral." uses={["dictation"]} connected hint="…9876" draft="" keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key" editable={false} readOnlyText="Only org admins can connect or change it." oninput={() => {}} onconnect={() => {}} ondisconnect={() => {}} />
	</div>
</Demo>

<Demo name="DictationButton" note="off, listening (pulsing dot), transcribing a recording; renders nothing where the browser has no speech recognition">
	<div class="flex items-center gap-[8px]">
		<DictationButton listening={false} supported onclick={() => {}} />
		<DictationButton listening supported onclick={() => {}} />
		<DictationButton listening={false} supported busy onclick={() => {}} />
		<DictationButton listening={false} supported={false} onclick={() => {}} />
	</div>
</Demo>

<Demo name="ContextChips" note="selected blocks, or the empty pill; with pinned blocks (always in the context) counted">
	<div class="flex w-[340px] flex-col gap-[12px] rounded-panel bg-surface p-[12px]">
		<ContextChips {chips} emptyText="Nothing selected. Select blocks to give context." onremove={(id) => (chips = chips.filter((c) => c.id !== id))} />
		<ContextChips chips={[]} emptyText="Whole project. Select cards to focus." onremove={() => {}} />
		<ContextChips chips={[]} emptyText="2 pinned. Select blocks to add." pinned={2} onremove={() => {}} />
		<ContextChips chips={chips.slice(0, 1)} emptyText="Nothing selected. Select blocks to give context." pinned={2} onremove={() => {}} />
	</div>
</Demo>

<Demo name="Composer" note="Enter sends, Shift+Enter newline; paste or drop files; / for commands, @ for files, the mic dictates; the usage ring (first one) before the send buttons, when the caller passes usage; Queue, Steer (⌘/Ctrl+Enter) and Stop while working, shortened to icons when the box is narrow; Steer on a queued message pushes it into the running turn, Edit puts its words in the box (Editing queued message · Cancel, and Send becomes Save; second one); Clear all with two or more queued; the paperclip opens a menu (this device, a file in the workspace with @, a screenshot) when there is more to attach from than this device; disabled">
	<div class="flex w-[340px] flex-col gap-[8px] self-start rounded-panel bg-surface p-[12px]">
		<Composer
			value={draft}
			placeholder="Ask about the workspace or the open project…"
			{working}
			{modelLabel}
			{attachments}
			queued={working ? queued : []}
			oninput={(v) => (draft = v)}
			onsend={send}
			onstop={() => (working = false)}
			onattach={(files) => (attachments = [...attachments, ...files.map((f) => ({ id: `f${++nextId}`, name: f.name }))])}
			attachFrom={[{ id: "screenshot", label: "A screenshot", icon: "monitor", run: () => (attachments = [...attachments, { id: `f${++nextId}`, name: "Screenshot 21.40.12.png" }]) }]}
			onremoveattachment={(id) => (attachments = attachments.filter((a) => a.id !== id))}
			onpickmodel={() => (pickerOpen = !pickerOpen)}
			onremovequeued={(id) => (queued = queued.filter((q) => q.id !== id))}
			onclearqueued={() => (queued = [])}
			onsteerqueued={(id) => steer(id)}
			oneditqueued={(id) => (draft = queued.find((q) => q.id === id)?.text ?? draft)}
			onsteer={() => steer()}
			commands={demoCommands}
			files={demoFiles}
			onmention={(path) => (attachments = [...attachments, { id: `f${++nextId}`, name: path.split("/").pop()! }])}
			dictation={{ listening, supported: true, ontoggle: () => (listening = !listening) }}
			usage={{ totals: usageTotals, windows: usageWindows(42, 18), observedAt: "2026-10-05T12:17:00Z", now: usageNow, open: usageOpen === "composer", ontoggle: (open) => (usageOpen = open ? "composer" : null) }}
		/>
		<div class="flex items-center gap-[8px]">
			<Button size="sm" variant="secondary" onclick={() => (working = !working)}>{working ? "Agent: working" : "Agent: idle"}</Button>
			<span class="min-w-0 truncate text-small text-fg-muted">Sent: {sent}</span>
		</div>
		{#if pickerOpen}
			<div class="rounded-panel border border-line-strong bg-surface shadow-overlay">
				<ModelPicker
					{agents}
					{agent}
					{model}
					{effort}
					efforts={["low", "medium", "high"]}
					onselect={(a, m) => {
						agent = a;
						model = m;
						pickerOpen = false;
					}}
					oneffort={(e) => (effort = e)}
					onconnect={() => {}}
				/>
			</div>
		{/if}
	</div>
	<div class="w-[340px] self-start rounded-panel bg-surface p-[12px]">
		<Composer
			value="Add a test for selecting across pages and tabs"
			placeholder="Ask about the workspace or the open project…"
			working
			modelLabel="Claude Opus, high"
			attachments={[]}
			queued={[
				{ id: "s1", text: "Also keep Undo working after a bulk delete", steering: true },
				{ id: "s2", text: "Add a test for selecting across pages", editing: true },
				{ id: "s3", text: "Hannah: Check the empty state too", removable: false, steerable: false },
			]}
			editing
			oneditqueued={() => {}}
			oncanceledit={() => {}}
			oninput={() => {}}
			onsend={() => {}}
			onstop={() => {}}
			onattach={() => {}}
			onremoveattachment={() => {}}
			onpickmodel={() => {}}
			onremovequeued={() => {}}
			onclearqueued={() => {}}
			onsteerqueued={() => {}}
			onsteer={() => {}}
		/>
	</div>
	<div class="w-[340px] self-start rounded-panel bg-surface p-[12px]">
		<Composer
			value=""
			placeholder="Runner offline: chat is read-only"
			working={false}
			disabled
			modelLabel="Claude Opus, high"
			attachments={[]}
			oninput={() => {}}
			onsend={() => {}}
			onstop={() => {}}
			onattach={() => {}}
			onremoveattachment={() => {}}
			onpickmodel={() => {}}
		/>
	</div>
	<div class="w-[340px] self-start rounded-panel bg-surface p-[12px]">
		<Composer
			value=""
			placeholder="Ask about the workspace or the open project…"
			working
			busy="Runner busy"
			modelLabel="Claude Opus, high"
			attachments={[]}
			queued={[{ id: "q1", text: "Waiting for AI usage: add bulk select to the asset grid" }]}
			oninput={() => {}}
			onsend={() => {}}
			onstop={() => {}}
			onattach={() => {}}
			onremoveattachment={() => {}}
			onpickmodel={() => {}}
		/>
	</div>
</Demo>

<Demo name="QueuedMessages" note="messages waiting for the agent's turn, over a composer (the chat panel's and a doc's): Edit, Steer, × to take one back, Clear all with two or more; someone else's shows their name and has no buttons; one being edited says so">
	{#snippet children()}
		<div class="w-[420px] max-w-full">
			<QueuedMessages
				queued={[
					{ id: "a", text: "Also keep Undo working after a bulk delete", steerable: true, editable: true },
					{ id: "b", text: "Then run the tests", editing: true },
					{ id: "c", text: "Sam: and the empty state", removable: false, editable: false, steerable: false },
				]}
				onremovequeued={() => {}}
				onclearqueued={() => {}}
				onsteerqueued={() => {}}
				oneditqueued={() => {}}
			/>
		</div>
	{/snippet}
</Demo>

<Demo name="ModelPicker" note="panel content only; the page positions it above the model pill">
	<div class="w-[280px] self-start rounded-panel border border-line-strong bg-surface shadow-overlay">
		<ModelPicker
			{agents}
			{agent}
			{model}
			{effort}
			efforts={["low", "medium", "high"]}
			onselect={(a, m) => {
				agent = a;
				model = m;
			}}
			oneffort={(e) => (effort = e)}
			onconnect={(a) => (sent = `connect ${a}`)}
		/>
	</div>
</Demo>

<Demo name="QuestionsCard" note="choice, multi and text, then an optional note (⌘/Ctrl+Enter sends); busy; answered summary with the note; options with pictures (PNG, an HTML page in a sandboxed frame, SVG) as a card grid, ⤢ enlarges">
	<div class="flex w-[340px] flex-col gap-[8px] self-start">
		<QuestionsCard
			{questions}
			{answers}
			{note}
			answered={submitted}
			busy={submitting}
			onanswer={(id, value) => (answers = { ...answers, [id]: value })}
			onnote={(value) => (note = value)}
			onsubmit={() => {
				submitting = true;
				setTimeout(() => {
					submitting = false;
					submitted = true;
				}, 900);
			}}
		/>
		{#if submitted}<Button size="sm" variant="secondary" onclick={() => (submitted = false)}>Reset</Button>{/if}
	</div>
	<div class="w-[340px] self-start">
		<QuestionsCard {questions} answers={{ scope: "Grid only", actions: ["Move", "Tag", "Delete"], limit: "500, then show “Select all 1,204”" }} note="Keep the toolbar where it is today." answered onanswer={() => {}} onsubmit={() => {}} />
	</div>
	<div class="w-[440px] self-start" data-catalog-question-pictures>
		<QuestionsCard
			questions={directionQuestions}
			answers={directionAnswers}
			answered={false}
			onanswer={(id, value) => (directionAnswers = { ...directionAnswers, [id]: value })}
			onsubmit={() => {}}
			picture={(media) => directionPictures[media.path] ?? { status: "unavailable", reason: "No preview" }}
		/>
	</div>
</Demo>

<Demo name="QuestionOption" note="one option of an agent's question, as a radio: plain in the chat's card, picked; framed with a hint as in a doc, picked, disabled">
	<div class="flex w-[420px] flex-col gap-1.5" role="radiogroup" aria-label="Options">
		<QuestionOption label="Grid only" onclick={() => {}} />
		<QuestionOption label="Grid and list" checked onclick={() => {}} />
		<QuestionOption framed label="Under the board, next to projects" hint="screens.md does this today" onclick={() => {}} />
		<QuestionOption framed label="Under the doc that started it" checked onclick={() => {}} />
		<QuestionOption framed label="Both" disabled onclick={() => {}} />
	</div>
</Demo>

<Demo name="ChatTabs" note="above the chat: your own chats first, named by how they started, each with a × to close it, then everyone else's by name; + starts another of your own; a dot while the agent works; ↳ started from someone else's. Selected: {chatTab}. Last: {chatTabEvent}">
	<div class="w-[340px] self-start overflow-hidden rounded-panel border border-line bg-surface">
		<ChatTabs tabs={chatTabs} selected={chatTab} onselect={(id) => (chatTab = id)} onclose={(id) => (chatTabEvent = `close ${id}`)} onnew={() => (chatTabEvent = "new")} onlist={() => (chatListing = !chatListing)} listing={chatListing} />
	</div>
</Demo>

<Demo name="ChatList" note="every chat as a list in place of the feed, opened with the list button at the end of the tabs: whose it is, when it was last active, and a status while its agent works, waits for you or failed. Selected: {chatTab}. Last: {chatTabEvent}">
	<div class="flex h-[340px] w-[340px] self-start overflow-hidden rounded-panel border border-line bg-surface">
		<ChatList tabs={chatRows} selected={chatTab} onselect={(id) => (chatTab = id)} onclose={(id) => (chatTabEvent = `close ${id}`)} onnew={() => (chatTabEvent = "new")} />
	</div>
</Demo>

<Demo name="ChatRail" note="the chat column collapsed, as the left sidebar collapses: the button that opens it again, + for a new chat, and one avatar per chat with a dot while its agent works (blue), needs you (amber) or failed (red). Selected: {chatTab}. Last: {chatTabEvent}">
	<div class="flex h-[300px] self-start overflow-hidden rounded-panel border border-line">
		<ChatRail tabs={chatRows} selected={chatTab} onexpand={() => (chatTabEvent = "expand")} onselect={(id) => (chatTab = id)} onnew={() => (chatTabEvent = "new")} shortcut="⌘." />
	</div>
</Demo>

<Demo name="UsageMeter" note="a ring in the chat's composer: it fills with the most constrained window of the owner's agent account (5-hour, weekly) when it reports them (Claude subscriptions), and stays an empty track with tokens and cost only. Yellow above 80%, red once a window is used up. Press one for the details: the windows, their reset times and what the conversation used.">
	{#snippet children(theme)}
		<div class="flex min-w-0 max-w-full flex-col gap-[10px] self-start">
			{#each [{ id: "tokens", label: "API key, Codex, Cursor: tokens and cost only", windows: [] }, { id: "ok", label: "Claude subscription", windows: usageWindows(42, 18) }, { id: "high", label: "above 80%", windows: usageWindows(86, 61) }, { id: "rejected", label: "window used up", windows: usageWindows(100, 74, true) }] as entry (entry.id)}
				<div class="flex min-w-0 flex-wrap items-center gap-x-[12px] gap-y-[4px]">
					<span class="w-[230px] max-w-full text-small text-fg-muted">{entry.label}</span>
					<UsageMeter totals={usageTotals} windows={entry.windows} observedAt="2026-10-05T12:17:00Z" now={usageNow} open={usageOpen === entry.id && theme === "light"} ontoggle={(open) => (usageOpen = open ? entry.id : null)} />
				</div>
			{/each}
		</div>
	{/snippet}
</Demo>

<Demo name="ChatForkConfirm" note="“Start my own chat” on someone else's chat: the message starts a chat of your own that quotes theirs as text. Last: {forkEvent}">
	<div class="flex w-[340px] flex-col gap-[12px] self-start">
		<ChatForkConfirm owner="Alex Kim" oncancel={() => (forkEvent = "cancel")} onconfirm={() => (forkEvent = "start")} />
		<ChatForkConfirm owner="Alex Kim" answering busy oncancel={() => {}} onconfirm={() => {}} />
	</div>
</Demo>

<Demo name="ChatActionCard" note="under an agent reply: the suggestion form, then sent; a connect offer, and connected; an integration Yard does not have yet; a setting to change (with the button, and without it for someone who cannot); something missing in the environment; a project to create (Create spec, filled in, with the blocks it names), and created (open it, or create again); the refused-send card. Last action: {actionEvent}">
	<div class="flex w-[340px] flex-col gap-[8px] self-start">
		<ChatActionCard
			state={suggestState}
			eyebrow={suggestState === "sent" ? "Suggested to the Yard team" : "Feedback"}
			title={suggestState === "sent" ? suggestTitle : "Suggest this to the Yard team"}
			text="It goes to the people who build Yard, with your name and email. Add anything that helps."
			formTitle={suggestTitle}
			formBody={suggestBody}
			sending={suggestSending}
			onformtitle={(value) => (suggestTitle = value)}
			onformbody={(value) => (suggestBody = value)}
			onsend={() => {
				suggestSending = true;
				setTimeout(() => {
					suggestSending = false;
					suggestState = "sent";
				}, 800);
			}}
		/>
		<ChatActionCard state="form" eyebrow="Feedback" title="Suggest this to the Yard team" formTitle="Connect Luma to Yard" formBody="" error="You are sending too much feedback. Try again in a while." oncancel={() => (actionEvent = "back")} />
		<ChatActionCard state="sent" eyebrow="Suggested to the Yard team" title="Generate videos with Luma" />
	</div>
	<div class="flex w-[340px] flex-col gap-[8px] self-start">
		<ChatActionCard state="offer" eyebrow="Connect" title="Set up storage" text="The organization's bucket keeps workspaces backed up, and readable while a runner is offline." actions={[{ id: "go", label: "Set up storage", primary: true }]} onaction={(id) => (actionEvent = id)} />
		<ChatActionCard state="connected" eyebrow="Connect" title="Connect GitHub" />
		<ChatActionCard state="offer" eyebrow="Change a setting" title="Turn on the GPU" text="This workspace's runner has a GPU: switch on “Use the runner's GPU” in the Runner settings." actions={[{ id: "open", label: "Open settings", primary: true }]} onaction={(id) => (actionEvent = id)} />
		<ChatActionCard state="offer" eyebrow="Change a setting" title="Move to a runner with a GPU" text={"This runner has no GPU: move the workspace to one that has.\nA workspace owner or admin can change this."} />
		<ChatActionCard state="form" eyebrow="Missing in the environment" title="Tell the Yard team what is missing" text="It goes to the people who build Yard, with your name, your email and the details of this workspace's runner, so they can add it. Add anything that helps." formTitle="ffmpeg is missing in the box" formBody={"ffmpeg -i in.mov out.mp4 failed: ffmpeg: command not found"} onsend={() => (actionEvent = "send")} />
		<ChatActionCard state="offer" eyebrow="Not available yet" title="Luma cannot be connected yet" text="Yard has no Luma integration so far. Suggest it, and the Yard team hears that you need it." actions={[{ id: "suggest", label: "Suggest it", primary: true }]} onaction={(id) => (actionEvent = id)} />
		<ChatActionCard
			state="offer"
			eyebrow="Write spec"
			title="Add the Yard logo to assets/"
			text={"Create assets/ at the repository root and add yard-logo.png, yard-mark.png and yard-mark.svg from the attachments.\n2 blocks, ai-workspace, 3 files"}
			items={[
				{ id: "b1", label: "Brand guide" },
				{ id: "b2", label: "logo-sketch.png" },
			]}
			onitem={(id) => (actionEvent = `show ${id}`)}
			actions={[{ id: "create", label: "Write spec…", primary: true }]}
			onaction={(id) => (actionEvent = id)}
		/>
		<ChatActionCard
			state="offer"
			eyebrow="Write spec"
			title="Add the Yard logo to assets/"
			text="Put the logo under assets/.\n2 blocks, ai-workspace"
			items={[
				{ id: "b1", label: "Brand guide" },
				{ id: "b3", label: "missing", missing: true },
			]}
			onitem={(id) => (actionEvent = `show ${id}`)}
			error="1 named block is not on the workspace canvas, so the dialog leaves it out."
			actions={[{ id: "create", label: "Write spec…", primary: true }]}
			onaction={(id) => (actionEvent = id)}
		/>
		<ChatActionCard
			state="created"
			eyebrow="Spec created"
			title="Add the Yard logo to assets/"
			text="Put the logo under assets/.\n1 block, ai-workspace"
			items={[{ id: "b1", label: "Brand guide" }]}
			onitem={(id) => (actionEvent = `show ${id}`)}
			createdText={'Project "Add the Yard logo" created, 2 projects created'}
			actions={[
				{ id: "open", label: "Open project", primary: true },
				{ id: "create", label: "Create again…" },
			]}
			onaction={(id) => (actionEvent = id)}
		/>
	</div>
	<div class="flex w-[340px] flex-col gap-[8px] self-start">
		<ChatActionCard
			state="offer"
			eyebrow="No agent connected"
			title="Connect an agent to chat"
			text="Messages are answered by your own agent account. Sign in to one, or use an API key. Your message stays in the composer."
			actions={[
				{ id: "claude", label: "Claude Code", primary: true },
				{ id: "codex", label: "Codex" },
				{ id: "cursor", label: "Cursor" },
				{ id: "key", label: "Use an API key", menu: true },
			]}
			busy={actionEvent === "codex" ? "codex" : null}
			onaction={(id) => (actionEvent = id)}
		/>
		<ChatActionCard
			state="connected"
			eyebrow="Agent connected"
			title="Send your message now?"
			text="“Make a teaser video of the canvas” is still in the composer."
			connectedText="Claude Code is connected ✓"
			actions={[
				{ id: "dismiss", label: "Not now" },
				{ id: "send", label: "Send it now", primary: true },
			]}
			onaction={(id) => (actionEvent = id)}
		/>
		<ChatActionCard
			state="connected"
			eyebrow="Agent connected"
			title="Send your message now?"
			text="“Make a teaser video of the canvas” is still in the composer."
			connectedText="Claude Code is connected ✓"
			error="Sign in to that agent first, under Account, Agents."
			actions={[
				{ id: "dismiss", label: "Not now" },
				{ id: "send", label: "Send it now", primary: true },
			]}
			onaction={(id) => (actionEvent = id)}
		/>
	</div>
</Demo>

<Demo name="FooterBar" note="the footer; popovers anchor to it" column>
	<div class="pt-[150px]">
		<FooterBar>
			{#snippet left()}
				<FooterButton
					label="a91f2c on main"
					dot="accent"
					active={histOpen}
					onclick={() => {
						histOpen = !histOpen;
						saveOpen = false;
					}}
				/>
				<FooterButton
					label="3 unsaved changes"
					tone="amber"
					onclick={() => {
						saveOpen = !saveOpen;
						histOpen = false;
					}}
				/>
				<FooterButton label="Git" active={panel === "git"} onclick={() => (panel = panel === "git" ? null : "git")} />
				<FooterButton label="Terminal" active={panel === "term"} onclick={() => (panel = panel === "term" ? null : "term")} />
				{#if histOpen}
					<div class="absolute bottom-[38px] left-[8px] z-[25] max-h-[320px] w-[380px] overflow-auto rounded-panel border border-line-strong bg-surface p-[8px] shadow-overlay">
						<HistoryList {commits} onrevert={(sha) => (reverted = sha)} />
					</div>
				{/if}
				{#if saveOpen}
					<div class="absolute bottom-[38px] left-[120px] z-[26] w-[340px] rounded-panel border border-line-strong bg-surface p-[12px] shadow-overlay">
						<SavePanel {changes} message={saveMessage} oninput={(v) => (saveMessage = v)} onsave={() => (saveOpen = false)} />
					</div>
				{/if}
			{/snippet}
			{#snippet right()}
				<FooterButton label="northport-gpu-01" icon="server" mono onclick={() => {}} />
				<FooterButton label="Healthy" dot="green" onclick={() => {}} />
			{/snippet}
		</FooterBar>
	</div>
</Demo>

<Demo name="Drawer" note="a phone's navigation panel from the left over a scrim: closes on the scrim, Escape, a swipe to the left or a pick, and keeps the focus inside" column>
	<div>
		<Button variant="secondary" size="sm" onclick={() => (drawerOpen = true)}>Open the drawer</Button>
		{#if drawerOpen}
			<Drawer label="Projects" onclose={() => (drawerOpen = false)}>
				<div class="flex flex-col gap-1 p-3">
					<h2 class="m-0 px-2 pb-2 text-h3 font-bold">Projects</h2>
					{#each ["Bulk select for assets", "Faster thumbnails", "Undo in the editor"] as name (name)}
						<button type="button" class="flex min-h-11 items-center rounded-control border-none bg-transparent px-2 text-left text-body text-fg hover:bg-surface-hover" onclick={() => (drawerOpen = false)}>{name}</button>
					{/each}
				</div>
			</Drawer>
		{/if}
	</div>
</Demo>

<Demo name="Sheet" note="a phone's full-screen sheet with a header and a close button (the chat, the terminal, git); it ends above the on-screen keyboard" column>
	<div class="h-[320px] w-[390px] max-w-full overflow-hidden rounded-panel border border-line">
		<Sheet title="Workspace agent" inline onclose={() => {}}>
			<p class="m-0 p-4 text-body text-fg-muted">The conversation, and the composer at the bottom.</p>
		</Sheet>
	</div>
</Demo>

<Demo name="HealthCard" note="what the footer's health status opens: Connection (round trips, last reply, recent round trips), Runner (with the machine's CPU, memory and disk when it reports them), Storage. Healthy (tabs switch), lagging with a stale last reply, runner offline, not synced yet, a busy machine whose new agent turns wait, a workspace at its own CPU limit (with its used / limit meters and the link to Settings → Resources), a machine below the minimum size">
	<div class="w-[300px] rounded-panel border border-line-strong bg-surface shadow-overlay">
		<HealthCard tab={healthTab} ontab={(tab) => (healthTab = tab)} apiMs={24} runnerMs={61} lastReply="2 s ago" trips={[22, 31, 24, 28, 90, 26, 23, 41, 25, 24, 27, 24]} runner="online" host={{ cpuPercent: 12.4, load1: 0.82, memUsedBytes: 5.1 * 1024 ** 3, memTotalBytes: 16 * 1024 ** 3, diskUsedBytes: 212 * 1024 ** 3, diskTotalBytes: 500 * 1024 ** 3 }} persisted lastSync="3m ago" />
	</div>
	<div class="w-[300px] rounded-panel border border-line-strong bg-surface shadow-overlay">
		<HealthCard tab="connection" ontab={() => {}} apiMs={920} runnerMs={null} lastReply="14 s ago" replyAge="late" trips={[24, 26, 180, 420, 920]} runner="online" readOnly lag="no reply from the API" persisted lastSync="3m ago" />
	</div>
	<div class="w-[300px] rounded-panel border border-line-strong bg-surface shadow-overlay">
		<HealthCard tab="runner" ontab={() => {}} apiMs={24} runnerMs={null} lastReply="1 s ago" runner="offline" readOnly persisted lastSync="yesterday" />
	</div>
	<div class="w-[300px] rounded-panel border border-line-strong bg-surface shadow-overlay">
		<HealthCard tab="storage" ontab={() => {}} apiMs={24} runnerMs={40} lastReply="1 s ago" runner="online" persisted={false} />
	</div>
	<div class="w-[300px] rounded-panel border border-line-strong bg-surface shadow-overlay" data-demo-size-warning>
		<HealthCard tab="runner" ontab={() => {}} apiMs={24} runnerMs={40} lastReply="1 s ago" runner="online" host={{ cpuPercent: 31, load1: 0.9, memUsedBytes: 1.4 * 1024 ** 3, memTotalBytes: 2 * 1024 ** 3, diskUsedBytes: 12 * 1024 ** 3, diskTotalBytes: 40 * 1024 ** 3 }} sizeWarning="This runner has 2 GB of memory; agents need at least 4 GB." persisted lastSync="1m ago" />
	</div>
	<div class="w-[300px] rounded-panel border border-line-strong bg-surface shadow-overlay">
		<HealthCard tab="runner" ontab={() => {}} apiMs={31} runnerMs={58} lastReply="1 s ago" runner="online" host={{ cpuPercent: 94, load1: 7.4, memUsedBytes: 14.9 * 1024 ** 3, memTotalBytes: 16 * 1024 ** 3, diskUsedBytes: 96 * 1024 ** 3, diskTotalBytes: 500 * 1024 ** 3, load: "pressured", queueLength: 12, runningTurns: 4 }} load={{ level: "high", reasons: ["cpu", "memory"] }} persisted lastSync="1m ago" />
	</div>
	<div class="w-[300px] rounded-panel border border-line-strong bg-surface shadow-overlay" data-demo-limits>
		<HealthCard
			tab="runner"
			ontab={() => {}}
			apiMs={28}
			runnerMs={44}
			lastReply="1 s ago"
			runner="online"
			host={{ cpuPercent: 31, load1: 2.1, memUsedBytes: 6.2 * 1024 ** 3, memTotalBytes: 16 * 1024 ** 3, diskUsedBytes: 96 * 1024 ** 3, diskTotalBytes: 500 * 1024 ** 3 }}
			load={{ level: "critical", reasons: ["cpu-limit"], box: null }}
			boxes={[{ container: null, cpuPercent: 195, cpuLimit: 2, memBytes: 1.1 * 1024 ** 3, memLimitBytes: 2 * 1024 ** 3 }]}
			onlimits={() => {}}
			persisted
			lastSync="1m ago"
		/>
	</div>
</Demo>

<Demo name="FooterButton" note="default, active, dots (the health status: healthy, runner offline, lagging, not set up), yellow unsaved chip" surface="deep">
	<FooterButton label="a91f2c on main" dot="accent" onclick={() => {}} />
	<FooterButton label="Git" onclick={() => {}} />
	<FooterButton label="Terminal" active onclick={() => {}} />
	<FooterButton label="3 unsaved changes" tone="amber" onclick={() => {}} />
	<FooterButton label="Healthy" dot="green" onclick={() => {}} />
	<FooterButton label="Runner offline" dot="red" onclick={() => {}} />
	<FooterButton label="Lagging" dot="amber" onclick={() => {}} />
	<FooterButton label="Not set up" dot="muted" onclick={() => {}} />
</Demo>

<Demo name="HistoryList" note="head row tinted; a row opens its diff; Revert on older commits; a viewer (no Revert); loading; empty">
	<div class="w-[380px] self-start rounded-panel border border-line-strong bg-surface p-[8px] shadow-overlay">
		<HistoryList {commits} onrevert={(sha) => (reverted = sha)} onopen={(sha) => (reverted = `open ${sha}`)} />
	</div>
	<div class="flex w-[300px] flex-col gap-[10px] self-start">
		<div class="rounded-panel border border-line-strong bg-surface p-[8px]">
			<HistoryList {commits} canRevert={false} onrevert={() => {}} />
		</div>
		<div class="rounded-panel border border-line-strong bg-surface p-[8px]">
			<HistoryList commits={[]} loading onrevert={() => {}} />
		</div>
		<div class="rounded-panel border border-line-strong bg-surface p-[8px]">
			<HistoryList commits={[]} title="Project history" empty="No commits yet. The first save creates one." onrevert={() => {}} />
		</div>
		<span class="text-small text-fg-muted">Reverted: {reverted}</span>
	</div>
</Demo>

<Demo name="SavePanel" note="save popover content; busy; the runner is offline (Save disabled, the reason said)">
	<div class="w-[340px] self-start rounded-panel border border-line-strong bg-surface p-[12px] shadow-overlay">
		<SavePanel {changes} message={saveMessage} oninput={(v) => (saveMessage = v)} onsave={() => (saveMessage = "")} />
	</div>
	<div class="w-[340px] self-start rounded-panel border border-line-strong bg-surface p-[12px] shadow-overlay">
		<SavePanel changes={["Edited note “Bulk select”"]} message="Tighten the bulk select note" busy oninput={() => {}} onsave={() => {}} />
	</div>
	<div class="w-[340px] self-start rounded-panel border border-line-strong bg-surface p-[12px] shadow-overlay">
		<SavePanel changes={["Moved 2 blocks", "Edited note “Bulk select”"]} message="" blocked="The runner is offline. These changes are kept and can be saved once it is back." oninput={() => {}} onsave={() => {}} />
	</div>
</Demo>

<Demo name="BottomPanel" note="230px shell: tabs, close, body" column>
	{#if panel}
		<BottomPanel onclose={() => (panel = null)}>
			{#snippet tabs()}
				{#each [["git", "Git"], ["term", "Terminal"]] as const as [id, label] (id)}
					<button
						type="button"
						onclick={() => (panel = id)}
						class="whitespace-nowrap rounded-control border-none px-[10px] py-[4px] font-mono text-small {panel === id ? 'bg-surface-hover text-fg' : 'bg-transparent text-fg-muted'}"
					>
						{label}
					</button>
				{/each}
			{/snippet}
			{#if panel === "git"}
				<div class="flex flex-col gap-[6px] px-[12px] py-[8px]">
					<GitPanelRow repo="northport/atlas" container="Undo for bulk delete" branch="ctr/undo-for-bulk-delete" additions={96} deletions={12} actionLabel="Open PR" onaction={() => {}} />
					<GitPanelRow repo="northport/design-system" container="Asset grid keyboard navigation" branch="ctr/asset-grid-keyboard-navigation" additions={184} deletions={37} actionLabel="View diff" onaction={() => {}} />
				</div>
			{:else}
				<div class="px-[12px] py-[8px] font-mono text-small text-fg-muted">Workspace shell on northport-gpu-01</div>
			{/if}
		</BottomPanel>
	{:else}
		<Button size="sm" variant="secondary" class="self-start" onclick={() => (panel = "git")}>Open panel</Button>
	{/if}
</Demo>

<Demo name="GitPanelRow" note="worktree rows; long names; disabled action" surface="deep" column>
	<GitPanelRow repo="northport/atlas" container="Undo for bulk delete" branch="ctr/undo-for-bulk-delete" additions={96} deletions={12} actionLabel="Open PR" onaction={() => {}} />
	<GitPanelRow repo="northport/atlas" container="Billing banner copy" branch="ctr/billing-banner-copy" additions={0} deletions={0} actionLabel="View diff" actionDisabled onaction={() => {}} />
	<div class="max-w-[460px]">
		<GitPanelRow
			repo="northport/design-system"
			container="Asset grid keyboard navigation and focus rings across every view"
			branch="ctr/asset-grid-keyboard-navigation-and-focus-rings"
			additions={184}
			deletions={37}
			actionLabel="View diff"
			onaction={() => {}}
		/>
	</div>
</Demo>

<Demo name="NotificationItem" note="what happened, where (mono) and one line of it; needs input, done, error, monitor; one settled by itself reads Handled; unread is a bar at the left and a bold title, not a fill">
	<div class="flex w-[340px] flex-col gap-[2px] rounded-panel border border-line-strong bg-surface p-[5px] shadow-overlay">
		<NotificationItem kind="needs_input" unread title="Needs your input" where="upload-retry-with-backoff" text="2 questions about retry limits" when="2m ago" onselect={() => (notified = "needs_input")} />
		<NotificationItem kind="done" unread title="Done, ready to review" where="undo-for-bulk-delete" text="2 PRs ready to open" when="18m ago" onselect={() => (notified = "done")} />
		<NotificationItem kind="error" unread={false} title="Stopped with an error" where="northport/atlas" text="pnpm test failed" when="1h ago" onselect={() => (notified = "error")} />
		<NotificationItem kind="monitor" unread={false} title="Monitor failing" where="Checkout API" text="Health returned 502 three times in a row" when="Yesterday" onselect={() => (notified = "monitor")} />
		<NotificationItem kind="needs_input" unread={false} handled title="Needs your input" where="bulk-select" text="Answered from the CLI" when="Yesterday" onselect={() => (notified = "handled")} />
	</div>
	<span class="text-small text-fg-muted">Selected: {notified}</span>
</Demo>

<Demo name="UserBadge" note="static, or a button when onclick is set" surface="deep">
	<UserBadge name="Alex Kim" role="Admin" seed="u3" />
	<div class="w-[220px]"><UserBadge name="Hannah Lee" role="Member" seed="u1" onclick={() => {}} /></div>
</Demo>

<Demo name="PageHeader" note="title, description, trailing action" column>
	<PageHeader title="Workspaces" description="One per product or team. The canvas persists like a design file; projects come and go for each task.">
		{#snippet action()}<Button variant="primary">New workspace</Button>{/snippet}
	</PageHeader>
	<PageHeader title="Settings" />
</Demo>

<Demo name="CardRow" note="archived workspace with actions; agent card with model chips" column>
	<div class="flex w-full max-w-[680px] flex-col gap-[10px]">
		<CardRow title="Asset library" description="Archived 3 days ago. A read-only copy is kept for the retention period.">
			{#snippet trailing()}
				<Button variant="secondary" size="sm">View</Button>
				<Button variant="secondary" size="sm">Recover</Button>
				<Button variant="danger" size="sm">Delete</Button>
			{/snippet}
		</CardRow>
		<CardRow title="Claude Code" description="Sign in with your Claude account">
			<span class="flex flex-wrap gap-[5px]">
				<Tag>Opus</Tag>
				<Tag>Sonnet</Tag>
			</span>
			{#snippet trailing()}<Button variant="secondary" size="sm">Connect</Button>{/snippet}
		</CardRow>
	</div>
</Demo>

<Demo name="RunnerBusyList" note="what a runner update stops, in its confirmation: each thing with its project (or workspace), what it is and for how long; what the person cannot see is only counted" column>
	<div class="w-[420px] self-start rounded-panel bg-surface p-[12px]">
		<RunnerBusyList
			rows={[
				{ title: "Bulk select in the asset library", what: "Agent turn", since: "for 4 min" },
				{ title: "Asset library, workspace chat", what: "Agent turn", since: "just started" },
				{ title: "Billing portal", what: "Terminal", since: "for 1 h 12 min" },
				{ title: "Bulk select in the asset library", what: "Background work", since: "for 20 min" },
			]}
			hidden={2}
		/>
	</div>
</Demo>

<Demo name="RunnerUpdateDialog" note="updating a busy runner: what runs, with links to its chat, and Update when idle (the default), Stop and update or Cancel; a runner too old to list its work offers only Stop and update">
	<Button variant="secondary" size="sm" onclick={() => (updateDialog = "busy")}>Busy runner</Button>
	<Button variant="secondary" size="sm" onclick={() => (updateDialog = "old")}>Older runner</Button>
</Demo>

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

<Demo name="RunnerRow" note="official, pro, org, personal; below the minimum size; offline; a data directory problem; deployed from an older compose file; trailing actions; hosting on a domain, hosting-only, a free subdomain, the public edge" column>
	<RunnerRow name="yard-standard" kind="official" spec="4 vCPU, 16 GB, included in plan" workspaces={1} online />
	<RunnerRow name="yard-gpu" kind="official-pro" spec="16 vCPU, 64 GB, A10G GPU, metered" workspaces={1} online />
	<RunnerRow name="old-nuc" kind="org" spec="Linux, 2 CPU, 2 GB, v0.22.0" workspaces={1} online warning="This runner has 2 GB of memory; agents need at least 4 GB." />
	<RunnerRow name="northport-01" kind="org" spec="Linux, 16 CPU, 64 GB, v0.26.0" workspaces={3} online vault="holder" />
	<RunnerRow name="northport-02" kind="org" spec="Linux, 8 CPU, 32 GB, v0.26.0" workspaces={0} online vault="pending" />
	<RunnerRow name="northport-mac-02" kind="org" spec="macOS, 10 CPU, 32 GB, v0.1.0" workspaces={3} online notice="Update available: 0.2.0 (you have 0.1.0)">
		{#snippet trailing()}<Button variant="primary" size="sm">Update</Button><Button variant="ghost" size="sm">Settings</Button>{/snippet}
	</RunnerRow>
	<RunnerRow name="alex-desktop" kind="personal" owner="Alex" spec="Windows, 16 CPU, 64 GB, RTX 4080" workspaces={1} online />
	<RunnerRow name="northport-gpu-01" kind="org" spec="Linux, 32 CPU, 128 GB, RTX 4090" workspaces={2} online>
		{#snippet trailing()}<IconButton label="Runner actions" variant="bare"><Icon name="dots" size={15} /></IconButton>{/snippet}
	</RunnerRow>
	<RunnerRow name="yard-coolify-02" kind="org" spec="Linux, 8 CPU, 32 GB" workspaces={0} online problem="RUNNER_DATA_DIR is /var/lib/yard-2, but this container only shares /var/lib/yard with the host, so Docker cannot see this runner's files and no workspace can start. Remove RUNNER_DATA_DIR to use /var/lib/yard, or set it to a folder inside it such as /var/lib/yard/runner-2." />
	<RunnerRow
		name="yard-coolify-01"
		kind="org"
		spec="Linux, 8 CPU, 32 GB, v0.29.0"
		workspaces={2}
		online
		compose={{ text: "New Docker Compose file: version 2, this runner was deployed from version 1. Redeploy it with the new runner-compose.yml (Update only replaces the runner inside the container)", href: "https://api.example.com/runner-compose.yml" }}
	/>
	<RunnerRow name="yard-server-01" kind="org" spec="Linux, 16 CPU, 64 GB" workspaces={0} online={false} lastSeen="3h ago">
		{#snippet trailing()}<Button size="sm" variant="secondary">Remove</Button>{/snippet}
	</RunnerRow>
	<RunnerRow name="preview-01" kind="org" spec="Linux, 8 CPU, 32 GB, v0.31.0" workspaces={0} online hosting="apps.northport.dev" hostingOnly />
	<RunnerRow name="alex-laptop" kind="personal" owner="Alex" spec="macOS, 10 CPU, 32 GB" workspaces={2} online hosting="yrd.sh" />
	<RunnerRow name="yard-edge" kind="official" spec="Linux, 4 vCPU, 8 GB" workspaces={0} online edge />
</Demo>

<Demo name="DnsRecordList" note="the records a runner's hosting domain needs: the TXT record with its token, the domain and the wildcard" column>
	<div class="flex max-w-[560px] flex-col gap-[12px]">
		<DnsRecordList
			records={[
				{ type: "TXT", name: "_yard-verify.apps.northport.dev", value: "yard-verify=9f2c41b07a3e4d58b1c6e0f2a7d3b915", purpose: "Proves this runner may serve the domain." },
				{ type: "A", name: "apps.northport.dev", value: null, purpose: "The domain itself → the runner's machine (A/AAAA, or a CNAME to it)." },
				{ type: "A", name: "*.apps.northport.dev", value: null, purpose: "Every app under it → the same machine." },
			]}
			oncopy={() => {}}
		/>
	</div>
</Demo>

<Demo name="DomainStatus" note="pending with what the last check found; verified; lapsed inside its grace period; failed" column>
	<div class="flex max-w-[560px] flex-col gap-[14px]">
		<DomainStatus domain="apps.northport.dev" status="pending" lastError="_yard-verify.apps.northport.dev has no TXT record." checked="2m ago" />
		<DomainStatus domain="apps.northport.dev" status="verified" method="txt" checked="3h ago" />
		<DomainStatus domain="preview.northport.dev" status="pending" graceUntil="16 Oct" lastError="_yard-verify.preview.northport.dev has no TXT record." />
		<DomainStatus domain="old.northport.dev" status="failed" lastError="_yard-verify.old.northport.dev has TXT records, but none says yard-verify=…" />
	</div>
</Demo>

<Demo name="RunnerDeviceChange" note="a runner's token used from another machine: waiting now, and one not connected" column>
	<div class="flex max-w-[620px] flex-col gap-[12px]">
		<RunnerDeviceChange runner="northport-gpu-01" pinned={{ hostname: "gpu-box", os: "linux" }} incoming={{ hostname: "unknown-laptop", os: "darwin", ip: "203.0.113.7", since: "4m ago" }} waiting onapprove={() => {}} onreject={() => {}} />
		<RunnerDeviceChange runner="northport-mac-02" pinned={null} incoming={{ hostname: "mac-mini-2", os: "darwin", ip: null, since: "2d ago" }} waiting={false} busy="approve" onapprove={() => {}} onreject={() => {}} />
	</div>
</Demo>

<Demo name="RunnerVaultApproval" note="an org runner without vault access: online, and offline while approving" column>
	<div class="flex max-w-[620px] flex-col gap-[12px]">
		<RunnerVaultApproval runner="northport-02" hostname="build-box" fingerprint="k3f9-2mdx-q8vt-0hra-p5nc" online onapprove={() => {}} />
		<RunnerVaultApproval runner="sam-laptop" hostname="sams-mbp" fingerprint="7wq1-a0zd-mm4e-t2kc-9fbx" online={false} busy onapprove={() => {}} />
	</div>
</Demo>

<Demo name="MemberRow" note="Share dialog rows; trailing role control" column>
	<div class="max-w-[480px]">
		{#each [{ id: "u3", name: "Alex Kim", email: "alex@northport.dev" }, { id: "u1", name: "Hannah Lee", email: "hannah@northport.dev" }, { id: "u2", name: "Sam Ortiz", email: "sam@northport.dev" }] as m (m.id)}
			<MemberRow name={m.name} email={m.email} seed={m.id}>
				{#snippet trailing()}
					<select
						aria-label="Role for {m.name}"
						value={roles[m.id]}
						onchange={(e) => (roles = { ...roles, [m.id]: e.currentTarget.value })}
						class="rounded-control border border-line-strong bg-bg px-[8px] py-[5px] text-small text-fg"
					>
						<option>Owner</option>
						<option>Editor</option>
						<option>Viewer</option>
					</select>
				{/snippet}
			</MemberRow>
		{/each}
		<MemberRow name="Priya Nair" email="priya.nair.with.a.very.long.address@northport-international-holdings.dev">
			{#snippet trailing()}<span class="text-small text-fg-muted">Invited</span>{/snippet}
		</MemberRow>
	</div>
</Demo>

<Demo name="MarketingNav" note="signed out, then signed in with the page scrolled under it (page background, bottom border); sticks to the top of the public pages; links hide on narrow screens" surface="deep" column>
	<MarketingNav
		links={[
			{ label: "Product", href: "#product" },
			{ label: "How it works", href: "#how" },
			{ label: "Pricing", href: "#pricing" },
			{ label: "Docs", href: "#docs" },
		]}
		signInHref="#MarketingNav"
		startHref="#MarketingNav"
		homeHref="#MarketingNav"
	/>
	<MarketingNav links={[{ label: "Product", href: "#product" }, { label: "Docs", href: "#docs" }]} signInHref="#MarketingNav" startHref="#MarketingNav" homeHref="#MarketingNav" signedIn scrolled />
</Demo>

<Demo name="FeedbackDialog" note="the header's Feedback button: kind, title, details, the page it is sent from">
	<Button variant="secondary" onclick={() => (feedbackOpen = true)}>Open feedback</Button>
</Demo>

{#if feedbackOpen}
	<FeedbackDialog {...feedbackDraft} page="/northport-studio/w/useyard-app/b/brd_v459bzjvmhzvqv2wjtmpy9adew/prototypes/blk_xg1bxvq5q2064274p3dwdbxfxc" onchange={(v) => (feedbackDraft = { ...feedbackDraft, ...v })} onsubmit={() => (feedbackOpen = false)} onclose={() => (feedbackOpen = false)} />
{/if}

<Demo name="ImageLightbox" note="the pictures of a chat reply, one at a time: ← and → step through them, Escape closes; Open in Files, reference the picture in the next message, or comment on it">
	<Button variant="secondary" onclick={() => ((lightboxAt = 0), (lightboxNote = ""))}>Open lightbox</Button>
</Demo>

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

<Demo name="FeatureCard" note="a how-it-works card" surface="deep" column>
	<div class="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-[14px]">
		<FeatureCard eyebrow="Board" title="Dump context, unstructured" body="Block notes, uploads, links, and live repos you can highlight down to the line. Chat with an agent that can generate assets or try code." />
		<FeatureCard eyebrow="Spec" title="Approve every change" body="spec.md is written from a canvas commit. AI edits arrive as added and removed blocks that you approve before anything is committed." />
		<FeatureCard eyebrow="Work" title="Worktrees per spec" body="Approval locks the spec and creates fresh worktrees across every repo. Watch tasks progress, queue instructions, or stop and redirect." />
	</div>
</Demo>

<Demo name="AuthShell" note="380px column; wide = 980px wizard with aside; steps = 560px column from the top, with who is signed in" column>
	<div class="overflow-hidden rounded-panel border border-line">
		<AuthShell embedded homeHref="#AuthShell">
			<div class="flex flex-col gap-[8px]">
				<span class="text-h2 font-semibold">Sign in to Yard</span>
				<span class="text-small text-fg-muted">New here? Signing in creates your account.</span>
			</div>
			<TextField size="lg" inset={false} type="email" placeholder="you@company.com" value="" />
			<Button variant="primary" size="lg" full>Continue</Button>
		</AuthShell>
	</div>
	<div class="overflow-hidden rounded-panel border border-line">
		<AuthShell embedded wide homeHref="#AuthShell">
			{#snippet aside()}
				<div class="flex flex-col gap-[4px] pt-[8px] text-small">
					<span class="rounded-panel bg-surface-hover px-[10px] py-[8px] text-fg">Organization</span>
					<span class="px-[10px] py-[8px] text-fg-muted">GitHub</span>
					<span class="px-[10px] py-[8px] text-fg-muted">Storage &amp; history</span>
				</div>
			{/snippet}
			<div class="flex flex-col gap-[14px] rounded-panel border border-line bg-surface p-[24px]">
				<span class="text-h3 font-semibold">Set up your organization</span>
				<TextField label="Organization name" value="Northport" />
				<TextField label="URL" prefix="useyard.app/" mono value="northport" />
			</div>
		</AuthShell>
	</div>
	<div class="overflow-hidden rounded-panel border border-line">
		<AuthShell embedded steps homeHref="#AuthShell">
			{#snippet trailing()}Signed in as alex@northport.dev{/snippet}
			<div class="flex flex-col gap-2">
				<span class="text-small text-fg-muted">Step 1 of 2</span>
				<span class="text-h1 font-bold">Choose how Yard looks</span>
				<span class="text-body text-fg-muted">Kept in this browser. Change it any time in Account settings, under Appearance.</span>
			</div>
			<div class="flex items-center gap-2 border-t border-line pt-4">
				<span class="flex-1"></span>
				<Button variant="ghost" size="lg">Skip setup</Button>
				<Button variant="primary" size="lg">Continue</Button>
			</div>
		</AuthShell>
	</div>
</Demo>

<Demo name="ConnectionCard" note="connected through the App, with a token, not connected (with an inline field), loading" column>
	<div class="flex max-w-[640px] flex-col gap-[10px]">
		<ConnectionCard service="GitHub" connected name="Alex Kim" login="alexkim" kind="GitHub App">
			{#snippet actions()}<Button variant="ghost" size="sm" onclick={() => (connectionEvent = "disconnect")}>Disconnect</Button>{/snippet}
		</ConnectionCard>
		<ConnectionCard service="GitHub" connected name="Alex Kim" login="alexkim" kind="GitHub App" warning="Your GitHub connection needs to be renewed. Yard can no longer use it: connect again to keep pushing and opening pull requests as you.">
			{#snippet actions()}<Button variant="primary" size="sm" onclick={() => (connectionEvent = "reconnect")}>Reconnect</Button><Button variant="ghost" size="sm" onclick={() => (connectionEvent = "disconnect")}>Disconnect</Button>{/snippet}
		</ConnectionCard>
		<ConnectionCard service="GitHub" connected login="hannah-lee-with-a-long-github-handle" kind="Token">
			{#snippet actions()}<Button variant="ghost" size="sm" onclick={() => (connectionEvent = "disconnect")}>Disconnect</Button>{/snippet}
		</ConnectionCard>
		<ConnectionCard service="GitHub" connected={false} hint="Commits, pushes and pull requests are made as you.">
			{#snippet actions()}
				<Button variant="primary" size="sm" onclick={() => (connectionEvent = "connect")}>Connect GitHub</Button>
				<Button variant="secondary" size="sm" onclick={() => (connectionEvent = "token")}>Use a token instead</Button>
			{/snippet}
		</ConnectionCard>
		<ConnectionCard service="GitHub" connected={false} hint="Commits, pushes and pull requests are made as you.">
			<div class="flex items-start gap-[8px] border-t border-line pt-[14px]">
				<TextField class="min-w-0 flex-1" size="sm" mono type="password" placeholder="github_pat_…" value="" />
				<Button variant="primary" size="sm" onclick={() => (connectionEvent = "save token")}>Save token</Button>
			</div>
		</ConnectionCard>
		<ConnectionCard service="GitHub" connected={false} loading />
		<span class="text-small text-fg-muted">Last event: {connectionEvent}</span>
	</div>
</Demo>

<Demo name="RepoRow" note="private and public; long names truncate; trailing action or note" column>
	<div class="flex max-w-[640px] flex-col rounded-panel border border-line bg-surface px-[13px] py-[4px]">
		<RepoRow fullName="northport/atlas" description="The Northport web app" private defaultBranch="main">
			{#snippet trailing()}<Button variant="ghost" size="sm" onclick={() => (connectionEvent = "disconnect atlas")}>Disconnect</Button>{/snippet}
		</RepoRow>
		<div class="border-t border-line">
			<RepoRow fullName="northport/design-system" description="Components and tokens" private={false} defaultBranch="main">
				{#snippet trailing()}<span class="text-small text-fg-muted">Connected</span>{/snippet}
			</RepoRow>
		</div>
		<div class="border-t border-line">
			<RepoRow fullName="northport/billing-api" description="Invoices and plans" private defaultBranch="develop">
				{#snippet trailing()}<Button variant="secondary" size="sm" onclick={() => (connectionEvent = "connect billing-api")}>Connect</Button>{/snippet}
			</RepoRow>
		</div>
		<div class="border-t border-line">
			<RepoRow
				fullName="northport-international-holdings/customer-data-platform-ingestion-workers"
				description="Ingestion workers for the customer data platform, including the nightly reconciliation jobs and the replay tooling"
				private
				defaultBranch="release/2026-03"
			/>
		</div>
		<div class="border-t border-line"><RepoRow fullName="northport/empty" private={false} /></div>
	</div>
</Demo>

<Demo name="AgentAccountRow" note="signed in and active, signed in (second account), pinned to a workspace, not signed in, expired; busy; on an API key, and a key the provider rejected" column>
	<div class="flex max-w-[640px] flex-col rounded-panel border border-line bg-surface px-[13px] py-[2px]">
		<AgentAccountRow agentName="Claude Code" label="Claude Code" status="active" active onsignin={() => (connectionEvent = "sign in again")} onremove={() => (connectionEvent = "remove")} />
		<div class="border-t border-line">
			<AgentAccountRow agentName="Claude Code" label="Work account" status="active" onsignin={() => (connectionEvent = "sign in again")} onuse={() => (connectionEvent = "use this")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line">
			<AgentAccountRow agentName="Claude Code" label="Client account" status="active" pinnedTo={["Asset library, Northport"]} onsignin={() => (connectionEvent = "sign in again")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line">
			<AgentAccountRow agentName="Codex" status="pending" onsignin={() => (connectionEvent = "sign in")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line">
			<AgentAccountRow agentName="Cursor" label="hannah@northport.dev" status="expired" active onsignin={() => (connectionEvent = "sign in again")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line">
			<AgentAccountRow agentName="Codex" label="Removing…" status="active" busy onsignin={() => {}} onuse={() => {}} onremove={() => {}} />
		</div>
		<div class="border-t border-line">
			<AgentAccountRow agentName="Claude Code" label="Claude API key" status="active" auth="api_key" onreplace={() => (connectionEvent = "replace key")} onuse={() => (connectionEvent = "use this")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line">
			<AgentAccountRow agentName="Codex" label="Codex API key" status="expired" auth="api_key" active onreplace={() => (connectionEvent = "replace key")} onremove={() => (connectionEvent = "remove")} />
		</div>
	</div>
</Demo>

<Demo name="AgentAddPanel" note="add-an-agent dialog body: sign in or paste an API key; with an error; the key half alone when a key is replaced" column>
	<div class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-[14px]">
		<div class="flex min-w-0 flex-col gap-[10px] rounded-panel border border-line-strong bg-surface p-[16px] [grid-column:span_2] max-[700px]:[grid-column:auto]">
			<span class="text-small font-medium text-fg-muted">Two ways</span>
			<AgentAddPanel
				agentName="Claude Code"
				keyHint="An Anthropic API key (sk-ant-…). Usage is billed to that key's account."
				apiKey={demoKey}
				oninput={(v) => (demoKey = v)}
				onsubmit={() => ((connectionEvent = `add a key of ${demoKey.length} characters`), (demoKey = ""))}
				onsignin={() => (connectionEvent = "sign in instead")}
				oncancel={() => (connectionEvent = "cancel")}
			/>
		</div>
		<div class="flex min-w-0 flex-col gap-[10px] rounded-panel border border-line-strong bg-surface p-[16px]">
			<span class="text-small font-medium text-fg-muted">Replace, with an error</span>
			<AgentAddPanel agentName="Codex" keyHint="An OpenAI API key." apiKey="" error="That is too short to be a key." oninput={() => {}} onsubmit={() => {}} oncancel={() => (connectionEvent = "cancel")} />
		</div>
	</div>
</Demo>

<Demo name="AgentLoginPanel" note="sign-in dialog body: every phase of the paste-the-code and device flows" column>
	<div class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-[14px]">
		{#each loginStates as item (item.note)}
			<div class="flex min-w-0 flex-col gap-[10px] rounded-panel border border-line-strong bg-surface p-[16px]">
				<span class="text-small font-medium text-fg-muted">{item.note.replaceAll("_", " ")}</span>
				<AgentLoginPanel
					agentName={item.state.phase === "awaiting_device" ? "Codex" : "Claude Code"}
					state={item.state}
					code={loginCode}
					stale={item.stale}
					runnersHref={item.runnersHref}
					oncodechange={(v) => (loginCode = v)}
					onsubmit={() => (connectionEvent = `submit ${loginCode}`)}
					onrestart={(runnerId) => (connectionEvent = runnerId ? `restart on ${runnerId}` : "restart")}
					oncancel={() => (connectionEvent = "cancel")}
					oncopy={(text) => (connectionEvent = `copy ${text}`)}
				/>
			</div>
		{/each}
	</div>
</Demo>
