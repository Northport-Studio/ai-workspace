<script lang="ts">
	import {
		AgentAccountRow,
		FeedbackDialog,
		FilePeek,
		GithubPeek,
		GithubPill,
		type FeedbackKind,
		AgentAddPanel,
		AgentLoginPanel,
		ConnectionCard,
		RepoRow,
		type AgentLoginView,
		AppHeader,
		AuthShell,
		AvatarStack,
		BottomPanel,
		Button,
		CardRow,
		ChatActionCard,
		ChatActivity,
		SubagentList,
		type SubagentRow,
		BackgroundWorkList,
		type BackgroundRow,
		SubagentThread,
		ChatForkConfirm,
		ChatMessage,
		ChatTabs,
		type ChatTab,
		Composer,
		ComposerSuggest,
		DictationButton,
		type ComposerCommand,
		ContextChips,
		FeatureCard,
		FooterBar,
		FooterButton,
		GitPanelRow,
		HealthCard,
		HistoryList,
		IconButton,
		Icon,
		MarketingNav,
		MemberRow,
		ModelPicker,
		ModeSwitch,
		NavSwitcher,
		NotificationItem,
		OfflineBanner,
		OrgSwitcher,
		PageHeader,
		Pill,
		QuestionsCard,
		RunnerDeviceChange,
		HosterRow,
		IntegrationCard,
		McpServerCard,
		McpServerForm,
		RunnerRow,
		SavePanel,
		SidebarClosedRow,
		SidebarContainerRow,
		SidebarPin,
		SidebarSectionLabel,
		SidebarToggle,
		SidebarWorkspaceRow,
		TextField,
		UsageMeter,
		type UsageTotals,
		type UsageWindow,
		UserBadge,
		ViewTabs,
		WorkspaceCard,
		containerStatusInfo,
		type ContainerAgentState,
		type ActivityStep,
		type ComposerAttachment,
		type HealthTab,
		type ContainerStatus,
		type NavSwitcherItem,
		type PickerAgent,
		type Question,
		type QuestionAnswer,
		type ViewTab,
	} from "@yard/shared/ui";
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
	let feedbackDraft = $state<{ kind: FeedbackKind; title: string; body: string }>({ kind: "bug", title: "The canvas jumps when I paste", body: "" });
	let rightOpen = $state(true);
	// SidebarPin
	let leftPinned = $state(true);
	let rightPinned = $state(false);
	// ViewTabs
	let workspaceView = $state("canvas");
	let projectView = $state("spec");
	const WORKSPACE_VIEWS: ViewTab[] = [
		{ id: "canvas", label: "Canvas", key: "1" },
		{ id: "files", label: "Files", key: "2" },
		{ id: "git", label: "Git", key: "3" },
	];
	const PROJECT_VIEWS: ViewTab[] = [
		{ id: "canvas", label: "Canvas", key: "1" },
		{ id: "spec", label: "Spec", key: "2" },
		{ id: "files", label: "Files", key: "3" },
		{ id: "git", label: "Git", key: "4" },
	];
	// AppHeader
	let headerEvent = $state("—");

	// NavSwitcher
	let navOpen = $state<string | null>(null);
	let navOrg = $state("o1");
	let navWorkspace = $state("w1");
	let navEvent = $state("—");
	const navOrgs: NavSwitcherItem[] = [
		{ id: "o1", name: "Northport" },
		{ id: "o2", name: "Harbor Labs" },
		{ id: "o3", name: "Alex Kim's organization" },
	];
	const navWorkspaces: NavSwitcherItem[] = [
		{ id: "w1", name: "Asset library", online: true, working: true, logo: "/icon-192.png" },
		{ id: "w2", name: "Billing revamp", online: true },
		{ id: "w3", name: "Marketing site with a very long workspace name that is cut short", online: false },
		{ id: "w4", name: "Mobile onboarding", online: true, note: "setting up" },
	];
	const navMany: NavSwitcherItem[] = ["Asset library", "Billing revamp", "Checkout", "Design tokens", "Docs", "Growth experiments", "Infra", "Marketing site", "Mobile onboarding", "Notifications", "Search", "Support tools"].map((name, i) => ({
		id: `m${i}`,
		name,
		online: i % 4 !== 3,
		working: i === 2 || i === 8,
	}));
	let navManyId = $state("m0");

	// Sidebar
	let sidebarView = $state("ws");
	let closedOpen = $state(false);
	let closedAction = $state("—");
	let rowMenu = $state("—");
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
	const table = `<p>Where each screen stands:</p><div class="md-table"><table><thead><tr><th>Screen</th><th>Status</th><th>Owner</th><th>Last change</th><th>Notes</th><th>Branch</th></tr></thead><tbody><tr><td>Asset grid</td><td>Ready</td><td>Hannah Lee</td><td>2026-10-04</td><td>Bulk select and shift-click range</td><td><code>ctr/asset-grid-bulk-select</code></td></tr><tr><td>Billing banner</td><td>In review</td><td>Alex Kim</td><td>2026-10-05</td><td>Copy approved, waiting on the illustration</td><td><code>ctr/billing-banner</code></td></tr></tbody></table></div>`;
	const media = `<p>The first mockups are on the canvas:</p><p><a href="#ChatMessage" data-file-link class="chat-media"><img src="/og.png" alt="Three weather moods" loading="lazy"></a></p><p>Each screen is also saved on its own in <a href="#ChatMessage" data-file-link><code>uploads/</code></a>.</p>`;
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
		{ id: "evc_1:4302", command: "bunx vite dev --port 5173", state: "running", startedAt: "2026-10-05T10:01:20Z" },
		{ id: "evc_1:4120", command: "bun test apps/api", state: "exited", startedAt: "2026-10-05T09:48:00Z", endedAt: "2026-10-05T09:51:10Z" },
		{ id: "evc_1:4125", command: "docker compose up postgres", state: "stopped", startedAt: "2026-10-05T09:48:30Z", endedAt: "2026-10-05T09:58:00Z", stoppedBy: "Hannah Lee" },
	];
	let backgroundStopping = $state<string[]>(["evc_1:4302"]);
	let subagentOpened = $state("—");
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
	let sent = $state("—");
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
		`${agents.find((a) => a.id === agent)?.models.find((m) => m.id === model)?.label ?? "Model"} · ${effort[0]!.toUpperCase()}${effort.slice(1)}`,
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
	let note = $state("");
	let submitting = $state(false);
	let submitted = $state(false);
	// Chat action cards: a suggestion for the Yard team, and connecting what is missing.
	let suggestTitle = $state("Generate videos with Luma");
	let suggestBody = $state("I wanted a 10-second product teaser from the canvas sketches, rendered by Luma.");
	let suggestState = $state<"form" | "sent">("form");
	let suggestSending = $state(false);
	let actionEvent = $state("—");
	// ChatTabs / ChatForkConfirm
	const chatTabs: ChatTab[] = [
		{ id: "c1", label: "Bulk select for the asset grid", owner: "Hannah Lee", ownerId: "u1", mine: true, closable: true },
		{ id: "c4", label: "New chat", owner: "Hannah Lee", ownerId: "u1", mine: true, from: "Alex Kim", closable: true },
		{ id: "c2", label: "Alex Kim", owner: "Alex Kim", ownerId: "u3", mine: false, running: true },
		{ id: "c3", label: "Sam Ortiz", owner: "Sam Ortiz", ownerId: "u2", mine: false, title: "Why is the upload slow?" },
	];
	let chatTab = $state("c1");
	let chatTabEvent = $state("—");
	let forkEvent = $state("—");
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
	let healthTab = $state<HealthTab>("connection");
	let saveOpen = $state(false);
	let panel = $state<"git" | "term" | null>("git");
	let saveMessage = $state("");
	let reverted = $state("—");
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
	let notified = $state("—");

	// Connections: GitHub, repositories, agent accounts
	let connectionEvent = $state("—");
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
</script>

{#snippet headerOrg()}
	<NavSwitcher
		label={navOrgs.find((o) => o.id === navOrg)?.name ?? ""}
		title="Switch organization"
		tone="muted"
		tiles
		class="max-w-[160px] max-[699px]:max-w-[74px]"
		items={navOrgs}
		currentId={navOrg}
		actions={[{ id: "settings", label: "Organization settings" }]}
		open={navOpen === "header-org"}
		ontoggle={(open) => (navOpen = open ? "header-org" : null)}
		onselect={(id) => (navOrg = id)}
		onaction={(id) => (headerEvent = id)}
	/>
{/snippet}
{#snippet headerWorkspace()}
	<NavSwitcher
		label={navWorkspaces.find((w) => w.id === navWorkspace)?.name ?? ""}
		logo={navWorkspaces.find((w) => w.id === navWorkspace)?.logo}
		title="Switch workspace"
		class="max-w-[260px]"
		items={navWorkspaces}
		currentId={navWorkspace}
		actions={[
			{ id: "new", label: "New workspace…" },
			{ id: "all", label: "All workspaces" },
		]}
		open={navOpen === "header-ws"}
		ontoggle={(open) => (navOpen = open ? "header-ws" : null)}
		onselect={(id) => (navWorkspace = id)}
		onaction={(id) => (headerEvent = id)}
	/>
{/snippet}

<Demo name="AppHeader" note="50px; the logo goes home; organization and workspace are menu buttons (NavSwitcher) that stay, cut short, on a phone; the runner pill hides under 700px; plain crumbs without the switchers" column>
	<div class="overflow-hidden rounded-[9px] border border-line">
		<AppHeader
			homeHref="#AppHeader"
			orgName="Northport"
			orgHref="#AppHeader"
			workspaceName="Asset library"
			runnerName="northport-gpu-01"
			runnerOnline
			orgSwitcher={headerOrg}
			workspaceSwitcher={headerWorkspace}
			onshare={() => (headerEvent = "share")}
			onsettings={() => (headerEvent = "settings")}
		>
			{#snippet center()}<span class="text-[11.5px] text-fg-4">Explore — Draft — Working — Done</span>{/snippet}
			{#snippet presence()}<AvatarStack {people} />{/snippet}
		</AppHeader>
	</div>
	<div class="overflow-hidden rounded-[9px] border border-line">
		<AppHeader
			orgName="Northport"
			orgHref="#AppHeader"
			workspaceName="Asset library"
			runnerName="yard-server-01"
			runnerOnline={false}
			containerTitle="Asset grid keyboard navigation and focus rings across every view"
			onshare={() => (headerEvent = "share")}
			onsettings={() => (headerEvent = "settings")}
		>
			{#snippet center()}<span class="text-[11.5px] text-fg-4">Explore — Draft — Working — Done</span>{/snippet}
			{#snippet presence()}<AvatarStack {people} />{/snippet}
			{#snippet actions()}<IconButton label="Notifications" onclick={() => (headerEvent = "notifications")}><Icon name="bell" size={15} /></IconButton>{/snippet}
		</AppHeader>
	</div>
	<div class="max-w-[420px] overflow-hidden rounded-[9px] border border-line">
		<AppHeader
			orgName="Northport"
			orgHref="#AppHeader"
			workspaceName="Asset library with a very long workspace name"
			runnerName="northport-gpu-01"
			runnerOnline
			onshare={() => (headerEvent = "share")}
			onsettings={() => (headerEvent = "settings")}
		/>
	</div>
	<span class="font-mono text-[11px] text-fg-5">last: {headerEvent}</span>
</Demo>

<Demo name="NavSwitcher" note="a crumb that is a menu: current row checked, runner dot, 'working' marker, actions under the list; arrows, Enter, Esc and type-ahead; a search field once there are more than 8 ({navEvent})">
	<div class="flex items-center gap-[14px] rounded-[9px] bg-header px-[14px] py-[10px]">
		<NavSwitcher
			label={navOrgs.find((o) => o.id === navOrg)?.name ?? ""}
			title="Switch organization"
			tone="muted"
			tiles
			items={navOrgs}
			currentId={navOrg}
			actions={[{ id: "settings", label: "Organization settings" }]}
			open={navOpen === "org"}
			ontoggle={(open) => (navOpen = open ? "org" : null)}
			onselect={(id) => (navOrg = id)}
			onaction={(id) => (navEvent = id)}
		/>
		<span class="font-mono text-[11.5px] text-fg-7">/</span>
		<NavSwitcher
			label={navWorkspaces.find((w) => w.id === navWorkspace)?.name ?? ""}
			title="Switch workspace"
			class="max-w-[220px]"
			items={navWorkspaces}
			currentId={navWorkspace}
			actions={[
				{ id: "new", label: "New workspace…" },
				{ id: "all", label: "All workspaces" },
			]}
			open={navOpen === "ws"}
			ontoggle={(open) => (navOpen = open ? "ws" : null)}
			onselect={(id) => (navWorkspace = id)}
			onaction={(id) => (navEvent = id)}
		/>
	</div>
	<div class="flex items-center gap-[14px] rounded-[9px] bg-header px-[14px] py-[10px]" data-demo="nav-many">
		<NavSwitcher
			label={navMany.find((w) => w.id === navManyId)?.name ?? ""}
			title="Switch workspace (searchable)"
			items={navMany}
			currentId={navManyId}
			actions={[{ id: "all", label: "All workspaces" }]}
			open={navOpen === "many"}
			ontoggle={(open) => (navOpen = open ? "many" : null)}
			onselect={(id) => (navManyId = id)}
			onaction={(id) => (navEvent = id)}
		/>
	</div>
	<div class="flex items-center gap-[14px] rounded-[9px] bg-header px-[14px] py-[10px]">
		<NavSwitcher label="Asset library" title="Switch workspace (loading)" items={[]} currentId="" loading open={navOpen === "loading"} ontoggle={(open) => (navOpen = open ? "loading" : null)} onselect={() => {}} />
	</div>
</Demo>

<Demo name="SidebarToggle" note="in a sidebar's top row (hides it); floating at the content's edge (brings it back), with the agent's activity; on Show sidebar a small count of the open projects, tinted while an agent runs (pulsing) or waits for an answer">
	<div class="flex items-center gap-[10px] rounded-[9px] bg-bg-deep p-[10px]">
		<SidebarToggle side="left" label={leftOpen ? "Hide sidebar" : "Show sidebar"} open={leftOpen} onclick={() => (leftOpen = !leftOpen)} />
		<SidebarToggle side="right" label={rightOpen ? "Hide chat" : "Show chat"} open={rightOpen} onclick={() => (rightOpen = !rightOpen)} />
	</div>
	<div class="canvas-dots flex items-center gap-[12px] rounded-[9px] bg-bg p-[12px]">
		<SidebarToggle side="left" label="Show sidebar" open={false} floating onclick={() => (leftOpen = !leftOpen)} />
		<SidebarToggle side="left" label="Show sidebar" open={false} floating count={3} countLabel="3 open projects" onclick={() => (leftOpen = !leftOpen)} />
		<SidebarToggle side="left" label="Show sidebar" open={false} floating count={2} countLabel="2 open projects" activity="running" onclick={() => (leftOpen = !leftOpen)} />
		<SidebarToggle side="left" label="Show sidebar" open={false} floating count={12} countLabel="12 open projects" activity="waiting" onclick={() => (leftOpen = !leftOpen)} />
		<SidebarToggle side="right" label="Show chat" open={false} floating onclick={() => (rightOpen = !rightOpen)} />
		<SidebarToggle side="right" label="Show chat" open={false} floating activity="running" onclick={() => (rightOpen = !rightOpen)} />
		<SidebarToggle side="right" label="Show chat" open={false} floating activity="waiting" onclick={() => (rightOpen = !rightOpen)} />
	</div>
	<span class="self-center font-mono text-[11px] text-fg-5">left {leftOpen ? "open" : "closed"} · right {rightOpen ? "open" : "closed"}</span>
</Demo>

<Demo name="SidebarPin" note="beside each sidebar's hide button: pinned, the sidebar is docked beside the canvas; unpinned (tinted), it floats over the canvas and hides when the pointer leaves">
	<div class="flex items-center gap-[8px] rounded-[9px] bg-bg-deep p-[10px]">
		<SidebarToggle side="left" label="Hide sidebar" open onclick={() => {}} />
		<span class="flex-1 font-mono text-[10px] font-medium tracking-[.06em] text-fg-4">WORKSPACE</span>
		<SidebarPin side="left" pinned={leftPinned} onclick={() => (leftPinned = !leftPinned)} />
	</div>
	<div class="flex items-center gap-[8px] rounded-[9px] bg-surface p-[10px]">
		<span class="flex-1 text-[12.5px] font-semibold">Chat</span>
		<SidebarPin side="right" name="chat" pinned={rightPinned} onclick={() => (rightPinned = !rightPinned)} />
		<SidebarToggle side="right" label="Hide chat" open onclick={() => {}} />
	</div>
	<span class="self-center font-mono text-[11px] text-fg-5">left {leftPinned ? "docked" : "floating"} · chat {rightPinned ? "docked" : "floating"}</span>
</Demo>

<Demo name="ViewTabs" note="one tab bar for every view, top left of the canvas area beside the cursor picker: a workspace has Canvas · Files · Git, a project Canvas · Spec · Files · Git; keys 1–4 in the tooltips" column>
	<div class="canvas-dots flex flex-wrap items-center gap-[8px] rounded-[9px] bg-bg p-[12px]">
		<ViewTabs tabs={WORKSPACE_VIEWS} value={workspaceView} label="Workspace views" onselect={(id) => (workspaceView = id)} />
		<ModeSwitch mode="select" onchange={() => {}} />
	</div>
	<div class="canvas-dots flex flex-wrap items-center gap-[8px] rounded-[9px] bg-bg p-[12px]">
		<ViewTabs tabs={PROJECT_VIEWS} value={projectView} label="Project views" onselect={(id) => (projectView = id)} />
		<ModeSwitch mode="select" onchange={() => {}} />
	</div>
	<span class="font-mono text-[11px] text-fg-5">workspace: {workspaceView} · project: {projectView}</span>
</Demo>

<Demo name="OfflineBanner" note="runner offline: the workspace is read-only" column>
	<OfflineBanner runnerName="yard-server-01" lastSynced="4 min ago" />
	<OfflineBanner runnerName="northport-gpu-01" />
	<OfflineBanner runnerName="yard-server-01" lastSynced="4 min ago" storage />
	<OfflineBanner runnerName="alex-macbook" storage={false} />
</Demo>

<Demo name="SidebarWorkspaceRow" surface="deep">
	<div class="flex w-[230px] flex-col gap-[6px]">
		<SidebarWorkspaceRow name="Asset library" blockCount={14} active={sidebarView === "ws"} onselect={() => (sidebarView = "ws")} />
		<SidebarWorkspaceRow name="Marketing site redesign and launch plan" blockCount={1} active={false} onselect={() => (sidebarView = "ws")} />
		<SidebarWorkspaceRow name="Asset library" blockCount={14} active={false} running={1} activity="Reading canvas/brand-notes.md" onselect={() => (sidebarView = "ws")} />
		<SidebarWorkspaceRow name="Asset library" blockCount={14} active={false} running={2} onselect={() => (sidebarView = "ws")} />
	</div>
</Demo>

<Demo name="SidebarSectionLabel" surface="deep">
	<div class="flex w-[230px] flex-col">
		<SidebarSectionLabel label="Projects · 2" />
		<SidebarSectionLabel label="Projects · 5">
			{#snippet trailing()}<button type="button" class="border-none bg-transparent p-0 font-mono text-[10px] text-accent-text">+ NEW</button>{/snippet}
		</SidebarSectionLabel>
		<SidebarSectionLabel label="Closed · 3" expanded={closedOpen} ontoggle={() => (closedOpen = !closedOpen)} />
	</div>
</Demo>

<Demo name="SidebarClosedRow" note="closed projects under the folded section: reopen or delete; busy while reopening; for a viewer; last action: {closedAction}" surface="deep">
	<div class="flex w-[230px] flex-col gap-[2px]">
		<SidebarClosedRow title="Undo for bulk delete" closed="2 days ago" onselect={() => (closedAction = "open")} onreopen={() => (closedAction = "reopen")} ondelete={() => (closedAction = "delete")} />
		<SidebarClosedRow title="Asset grid keyboard navigation and focus rings across every view" closed="yesterday" active onselect={() => (closedAction = "open")} onreopen={() => (closedAction = "reopen")} ondelete={() => (closedAction = "delete")} />
		<SidebarClosedRow title="Billing banner copy" closed="just now" busy onselect={() => {}} onreopen={() => {}} ondelete={() => {}} />
		<SidebarClosedRow title="Research notes" closed="Mar 3, 2026" onselect={() => (closedAction = "open")} />
	</div>
</Demo>

<Demo
	name="SidebarContainerRow"
	note="creating, draft, working in the background (WORKING · IN BACKGROUND, the command and how long it has run under it), working (the agent's progress file, else its task list, as done/total · %, the step it is on under it, with the phase when the file has phases, one line with the full text on hover; no commands), blocked (bar and caption in amber), needs input, stopped short (STOPPED), stopped with an error (ERROR, red dot, the reason on hover), setup failed, done (criteria counted), done with a criterion open (2/3 · 1 OPEN, amber bar); quick actions on hover or focus (always on touch): Stop while the agent runs, Start/Resume when that is next, Close, and ⋯ for the menu; the last row is one a block is dragged over; selected (⌘/Ctrl- or Shift-click) and the merge queue's states: queued #n, merging, resolving conflicts, waiting for CI, merge failed ({rowMenu})"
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
		<SidebarContainerRow title="Slow suite, in the background" status="ready" agentState="background" additions={96} deletions={7} active={false} progress={{ done: 5, total: 5, source: "plan" }} caption="In background: bun run e2e · 12 min · +1 more" onselect={() => {}} onstop={() => (rowMenu = "stop Slow suite")} />
		<SidebarContainerRow title="Done, and the agent is at it again" status="done" agentState="running" additions={212} deletions={38} active={false} progress={{ done: 6, total: 6, source: "criteria" }} caption="Editing done-bar.ts" onselect={() => {}} />
		<SidebarContainerRow title="Progress file, in phases" status="ready" agentState="running" additions={148} deletions={12} active={false} progress={{ done: 3, total: 9, source: "file" }} phase={{ current: 2, total: 4, title: "Runner and API" }} caption="Runner reads .yard/progress.md" onselect={() => {}} />
		<SidebarContainerRow title="Blocked on a question" status="ready" agentState="awaiting_input" additions={64} deletions={3} active={false} progress={{ done: 4, total: 9, source: "file" }} phase={{ current: 2, total: 3 }} blocked caption="Migration: which column type?" onselect={() => {}} />
		<div class="h-[26px]"></div>
		<!-- Selected with ⌘/Ctrl- or Shift-click, and the merge queue's states. -->
		<SidebarContainerRow title="Selected (⌘-click)" status="done" agentState="idle" additions={40} deletions={6} active={false} selected onselect={() => {}} />
		<SidebarContainerRow title="Merge queue · queued" status="done" agentState="idle" additions={40} deletions={6} active={false} queue={{ label: "queued #2", tone: "accent" }} onselect={() => {}} />
		<SidebarContainerRow title="Merge queue · merging" status="done" agentState="idle" additions={88} deletions={12} active={false} queue={{ label: "merging", tone: "accent" }} onselect={() => {}} />
		<SidebarContainerRow title="Merge queue · resolving" status="done" agentState="running" additions={88} deletions={12} active={false} queue={{ label: "resolving conflicts", tone: "amber" }} caption="Merging origin/main into ctr/search" onselect={() => {}} />
		<SidebarContainerRow title="Merge queue · waiting for CI" status="done" agentState="idle" additions={12} deletions={3} active={false} queue={{ label: "waiting for CI", tone: "accent" }} onselect={() => {}} />
		<SidebarContainerRow title="Merge queue · failed" status="done" agentState="idle" additions={12} deletions={3} active={false} queue={{ label: "merge failed", tone: "red" }} onselect={() => {}} />
	</div>
	<div class="flex flex-col gap-[6px] self-start">
		<span class="font-mono text-[10px] text-fg-5">containerStatusInfo()</span>
		{#each statusCases as [status, agentState, direct, criteria] (`${status} ${agentState} ${direct} ${JSON.stringify(criteria)}`)}
			{@const info = containerStatusInfo(status, { direct, agentState, criteria })}
			<span class="flex items-center gap-[8px] font-mono text-[11px] text-fg-4">{status} + {agentState}{direct ? " (direct)" : ""}{criteria ? ` ${criteria.done}/${criteria.total}${criteria.accepted ? " accepted" : ""}` : ""} → <Pill tone={info.tone} round>{info.label}</Pill> stage {info.stageIndex}</span>
		{/each}
	</div>
</Demo>

<Demo name="ChatMessage" note="user, other author (with their avatar, in their colour), assistant text, markdown (a file name that opens the file), an image from the workspace, a wide table that scrolls in its own box, streaming, log tones, a git line with a pull request link, a memory kill with the link to the limit">
	<div class="flex w-[340px] flex-col gap-[11px] rounded-[9px] bg-surface p-[14px]">
		<ChatMessage role="assistant" text="Workspace agent. I can edit workspace files, arrange the canvas, or research the repos. Each project has its own agent and chat." />
		<ChatMessage role="user" text="Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo." />
		<ChatMessage role="user" author="Hannah Lee" authorId="usr_hannah" text="And make sure shift-click selects a range." />
		<ChatMessage role="log" time="09:10" text="spec.md locked · 2 worktrees created" tone="accent" />
		<ChatMessage role="assistant" html={markdown} />
		<ChatMessage role="assistant" html={media} />
		<ChatMessage role="assistant" html={table} />
		<ChatMessage role="log" time="09:12" text="✓ Billing banner copy done" tone="green" />
		<ChatMessage role="log" time="09:14" text="pnpm test failed in northport/atlas" tone="red" />
		<ChatMessage role="log" time="09:15" text="agent stopped" />
		<ChatMessage role="log" time="09:20" text="Alex Kim merged PR #12 in atlas" tone="green" href="https://github.com/northport/atlas/pull/12" linkLabel="#12" />
		<div class="flex flex-wrap items-baseline gap-x-[10px] gap-y-[3px]">
			<ChatMessage role="log" time="09:22" text="`bun run check` was killed: the box hit its 4 GB memory limit (peak 4.0 GB)." tone="red" />
			<a class="font-mono text-[11px] text-fg-3 underline underline-offset-2 hover:text-fg" href="?settings=resources">Raise memory limit</a>
		</div>
		<ChatMessage role="assistant" text="Looking at how AssetGrid.tsx tracks selection" streaming />
		<ChatMessage role="assistant" html="<p>Range selection needs the last clicked index, so I am adding <code>anchorIndex</code></p>" streaming />
	</div>
</Demo>

<Demo name="FilePeek" note="the preview a file link shows while the pointer rests on it: an excerpt around the linked line, loading, an image, an error">
	<div class="flex flex-wrap items-start gap-[14px]">
		<FilePeek inline anchor={null} name="BulkActionBar.tsx" location="~/atlas-bulk/atlas/apps/web/src/components/assets" meta="tsx · 48 lines · 1.6 KB" status="ready" lines={peekLines} mark={13} />
		<FilePeek inline anchor={null} name="AssetGrid.tsx" location="~/atlas-bulk/atlas/apps/web/src/components/assets" status="loading" />
		<FilePeek inline anchor={null} name="mood-board.png" location="~/uploads" meta="182 KB" status="binary" image="/og.png" />
		<FilePeek inline anchor={null} name="release.md" location="~/notes" status="error" error="The runner is offline." />
	</div>
</Demo>

<Demo name="GithubPill" note="a GitHub link of a repository the workspace has, as a chip in text: a file and its lines, a pull request by state, an issue, a commit, the repository">
	<p class="m-0 max-w-[560px] text-[13px] leading-[22px] text-fg-2">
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
	<div class="flex flex-wrap items-start gap-[14px]">
		<GithubPeek inline anchor={null} kind="pull" state="open" heading="Keep long git requests open instead of ending in 502" context="northport/atlas · #12" details={["alexkim", "ctr/fetch → main", "+38 −3", "4 comments", "updated 2h ago"]} status="ready" hint="Click to open on GitHub" />
		<GithubPeek inline anchor={null} kind="issue" state="closed" heading="Could not fetch main: Failed to fetch" context="northport/atlas · #31" details={["sam", "bug", "2 comments"]} status="ready" hint="Click to open on GitHub" />
		<GithubPeek inline anchor={null} kind="commit" heading="fix(canvas): re-subscribe document after a refused subscription" context="northport/atlas · 36cdd39" details={["alexkim", "Oct 3"]} status="ready" hint="Click to open on GitHub" />
		<GithubPeek inline anchor={null} kind="file" heading="BulkActionBar.tsx" context="northport/atlas · apps/web/src/components/assets" details={["main", "lines 12–14"]} lines={peekLines} mark={13} status="ready" hint="Click to open in Yard · ⌘-click for GitHub" />
		<GithubPeek inline anchor={null} kind="pull" heading="" context="northport/atlas · #15" status="loading" />
		<GithubPeek inline anchor={null} kind="issue" heading="#40" context="northport/atlas" status="error" error="GitHub did not answer. Connect GitHub under Account to see private repositories." />
	</div>
</Demo>

<Demo name="ChatActivity" note="running (open; steps about a file link to it; a read of an image shows it), finished (collapsed), empty">
	<div class="flex w-[340px] flex-col gap-[11px] rounded-[9px] bg-surface p-[14px]">
		<ChatActivity {steps} running open={activityOpen} ontoggle={() => (activityOpen = !activityOpen)} />
		<ChatActivity {steps} running={false} summary="Edited 2 files and ran the tests" open={activityDoneOpen} ontoggle={() => (activityDoneOpen = !activityDoneOpen)} />
		<ChatActivity steps={[]} running open ontoggle={() => {}} />
	</div>
</Demo>

<Demo name="SubagentList" note="the turn's subagents above its steps: running ones count their time up and can be stopped one by one (one is stopping), finished ones open read-only; without onstop (a finished turn) there are no Stop buttons">
	<div class="flex w-[360px] max-w-full flex-col gap-[14px] rounded-[9px] bg-surface p-[14px]">
		<SubagentList subagents={subagentRows} now={subagentNow} title="Running agents (2)" stopping={subagentStopping} onopen={(id) => (subagentOpened = id)} onstop={(id) => (subagentStopping = [...subagentStopping, id])} />
		<SubagentList subagents={subagentRows.slice(2)} now={subagentNow} title="Agents (3)" onopen={(id) => (subagentOpened = id)} />
		<span class="font-mono text-[11px] text-fg-5">opened: {subagentOpened}</span>
	</div>
</Demo>

<Demo name="BackgroundWorkList" note="what the agent left running in the box, under its last reply: each command on one line, how long it has run (counting up), Stop on a running one (one is stopping); ended and stopped ones stay until the agent picks up the result; without onstop (read only) there are no Stop buttons">
	<div class="flex w-[360px] max-w-full flex-col gap-[14px] rounded-[9px] bg-surface p-[14px]">
		<BackgroundWorkList processes={backgroundRows} now={subagentNow} title="In background (2)" note="The agent picks up the result once these end." stopping={backgroundStopping} onstop={(id) => (backgroundStopping = [...backgroundStopping, id])} />
		<BackgroundWorkList processes={backgroundRows.slice(2)} now={subagentNow} title="Background work (ended)" />
	</div>
</Demo>

<Demo name="SubagentThread" note="one subagent's own thread, in place of the feed: what it was asked (collapsed), its steps, its reply; running with Stop, and finished (read-only)">
	<div class="flex flex-wrap gap-[14px]">
		<div class="flex h-[420px] w-[360px] max-w-full flex-col overflow-hidden rounded-[9px] bg-surface">
			<SubagentThread subagent={{ ...subagentRows[0]!, prompt: "Find every place that calls useSelection in northport/atlas and list the files with line numbers.", background: true }} steps={subagentSteps} now={subagentNow} stepsOpen={subagentStepsOpen} onsteps={() => (subagentStepsOpen = !subagentStepsOpen)} onback={() => {}} onstop={() => {}} />
		</div>
		<div class="flex h-[420px] w-[360px] max-w-full flex-col overflow-hidden rounded-[9px] bg-surface">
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

<Demo name="IntegrationCard" note="not connected with the key field; connected (key shown only by its end) with a warning from the service; a key that can no longer be read; read-only for an org member; a service coming soon" column>
	<div class="flex max-w-[620px] flex-col gap-[10px]">
		<IntegrationCard name="Mistral" description="Speech to text with Voxtral: dictation in the chat and in Create spec, in every browser." capabilities={["dictation"]} docsUrl="https://docs.mistral.ai" connected={false} draft={integrationKey} keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key from La Plateforme" oninput={(v) => (integrationKey = v)} onconnect={() => {}} ondisconnect={() => {}} />
		<IntegrationCard name="Luma" description="Images and video with Luma's agents API." capabilities={["images", "image edits", "video", "agent tools"]} connected hint="…a1b2" connectedLabel="3 days ago" warning="Luma accepted the key, but the account has no balance left." draft="" keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key" oninput={() => {}} onconnect={() => {}} ondisconnect={() => {}} />
		<IntegrationCard name="Mistral" description="Speech to text with Voxtral." capabilities={["dictation"]} connected unreadable draft="" keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key" problem="Mistral refused that key. Check it and try again." oninput={() => {}} onconnect={() => {}} ondisconnect={() => {}} />
		<IntegrationCard name="Mistral" description="Speech to text with Voxtral." capabilities={["dictation"]} connected hint="…9876" draft="" keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key" editable={false} readOnlyText="Only org admins can connect or change it." oninput={() => {}} onconnect={() => {}} ondisconnect={() => {}} />
		<IntegrationCard name="Figma" description="Frame links as live previews on the canvas, exported for agents." capabilities={[]} soon />
	</div>
</Demo>

<Demo name="McpServerCard" note="an HTTP server with a secret header after a Test; a stdio server turned off; one whose Test failed; read-only for an org member" column>
	<div class="flex max-w-[620px] flex-col gap-[10px]">
		<McpServerCard name="team-docs" transport="http" target="https://mcp.northport.dev/mcp" secrets={["Authorization …a1b2"]} enabled canTest test={{ ok: true, tools: ["lookup", "search"], error: null }} ontoggle={() => {}} ontest={() => {}} onremove={() => {}} />
		<McpServerCard name="context7" transport="stdio" target="npx -y @upstash/context7-mcp" secrets={["CONTEXT7_API_KEY …9f0c"]} enabled={false} canTest ontoggle={() => {}} ontest={() => {}} onremove={() => {}} />
		<McpServerCard name="sentry" transport="http" target="https://mcp.sentry.dev/mcp" secrets={[]} enabled canTest test={{ ok: false, tools: [], error: "HTTPError: HTTP Error 401: Unauthorized" }} ontoggle={() => {}} ontest={() => {}} onremove={() => {}} />
		<McpServerCard name="team-docs" transport="http" target="https://mcp.northport.dev/mcp" secrets={["Authorization …a1b2"]} enabled editable={false} canTest ontest={() => {}} />
	</div>
</Demo>

<Demo name="McpServerForm" note="adding an HTTP server with a secret header; a stdio command with an error" column>
	<div class="flex max-w-[620px] flex-col gap-[10px]">
		<McpServerForm name="team-docs" transport="http" url="https://mcp.northport.dev/mcp" command="" args="" secrets={[{ name: "Authorization", value: "Bearer abc" }]} onchange={() => {}} onsubmit={() => {}} oncancel={() => {}} />
		<McpServerForm name="yard" transport="stdio" url="" command="npx" args="-y @upstash/context7-mcp" secrets={[{ name: "CONTEXT7_API_KEY", value: "" }]} error="yard is taken by Yard; choose another name." onchange={() => {}} onsubmit={() => {}} oncancel={() => {}} />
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
	<div class="flex w-[340px] flex-col gap-[12px] rounded-[9px] bg-surface p-[12px]">
		<ContextChips {chips} emptyText="nothing selected · select blocks to give context" onremove={(id) => (chips = chips.filter((c) => c.id !== id))} />
		<ContextChips chips={[]} emptyText="whole project · select cards to focus" onremove={() => {}} />
		<ContextChips chips={[]} emptyText="2 pinned · select blocks to add" pinned={2} onremove={() => {}} />
		<ContextChips chips={chips.slice(0, 1)} emptyText="nothing selected · select blocks to give context" pinned={2} onremove={() => {}} />
	</div>
</Demo>

<Demo name="Composer" note="Enter sends, Shift+Enter newline; paste or drop files; / for commands, @ for files, the mic dictates; Queue, Steer (⌘/Ctrl+Enter) and Stop while working; Steer on a queued message pushes it into the running turn; Clear all with two or more queued; disabled">
	<div class="flex w-[340px] flex-col gap-[8px] self-start rounded-[9px] bg-surface p-[12px]">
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
			onremoveattachment={(id) => (attachments = attachments.filter((a) => a.id !== id))}
			onpickmodel={() => (pickerOpen = !pickerOpen)}
			onremovequeued={(id) => (queued = queued.filter((q) => q.id !== id))}
			onclearqueued={() => (queued = [])}
			onsteerqueued={(id) => steer(id)}
			onsteer={() => steer()}
			commands={demoCommands}
			files={demoFiles}
			onmention={(path) => (attachments = [...attachments, { id: `f${++nextId}`, name: path.split("/").pop()! }])}
			dictation={{ listening, supported: true, ontoggle: () => (listening = !listening) }}
		/>
		<div class="flex items-center gap-[8px]">
			<Button size="xs" variant="outline" onclick={() => (working = !working)}>{working ? "Agent: working" : "Agent: idle"}</Button>
			<span class="min-w-0 truncate font-mono text-[11px] text-fg-5">sent: {sent}</span>
		</div>
		{#if pickerOpen}
			<div class="rounded-[10px] border border-line-3 bg-surface-4 shadow-menu">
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
	<div class="w-[340px] self-start rounded-[9px] bg-surface p-[12px]">
		<Composer
			value="Then run the e2e suite"
			placeholder="Ask about the workspace or the open project…"
			working
			modelLabel="Claude Opus · High"
			attachments={[]}
			queued={[
				{ id: "s1", text: "Also keep Undo working after a bulk delete", steering: true },
				{ id: "s2", text: "Add a test for selecting across pages" },
				{ id: "s3", text: "Hannah: Check the empty state too", removable: false, steerable: false },
			]}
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
	<div class="w-[340px] self-start rounded-[9px] bg-surface p-[12px]">
		<Composer
			value=""
			placeholder="Runner offline — chat is read-only"
			working={false}
			disabled
			modelLabel="Claude Opus · High"
			attachments={[]}
			oninput={() => {}}
			onsend={() => {}}
			onstop={() => {}}
			onattach={() => {}}
			onremoveattachment={() => {}}
			onpickmodel={() => {}}
		/>
	</div>
	<div class="w-[340px] self-start rounded-[9px] bg-surface p-[12px]">
		<Composer
			value=""
			placeholder="Ask about the workspace or the open project…"
			working
			busy="Runner busy"
			modelLabel="Claude Opus · High"
			attachments={[]}
			queued={[{ id: "q1", text: "Waiting for AI usage · Add bulk select to the asset grid" }]}
			oninput={() => {}}
			onsend={() => {}}
			onstop={() => {}}
			onattach={() => {}}
			onremoveattachment={() => {}}
			onpickmodel={() => {}}
		/>
	</div>
</Demo>

<Demo name="ModelPicker" note="panel content only; the page positions it above the model pill">
	<div class="w-[280px] self-start rounded-[10px] border border-line-3 bg-surface-4 shadow-menu">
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

<Demo name="QuestionsCard" note="choice, multi and text, then an optional note (⌘/Ctrl+Enter sends); busy; answered summary with the note">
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
		{#if submitted}<Button size="xs" variant="outline" onclick={() => (submitted = false)}>Reset</Button>{/if}
	</div>
	<div class="w-[340px] self-start">
		<QuestionsCard {questions} answers={{ scope: "Grid only", actions: ["Move", "Tag", "Delete"], limit: "500, then show “Select all 1,204”" }} note="Keep the toolbar where it is today." answered onanswer={() => {}} onsubmit={() => {}} />
	</div>
</Demo>

<Demo name="ChatTabs" note="above the chat: your own chats first, named by how they started, each with a × to close it, then everyone else's by name; + starts another of your own; a dot while the agent works; ↳ started from someone else's. Selected: {chatTab}. Last: {chatTabEvent}">
	<div class="w-[340px] self-start overflow-hidden rounded-[10px] border border-line bg-surface">
		<ChatTabs tabs={chatTabs} selected={chatTab} onselect={(id) => (chatTab = id)} onclose={(id) => (chatTabEvent = `close ${id}`)} onnew={() => (chatTabEvent = "new")} />
	</div>
</Demo>

<Demo name="UsageMeter" note="in the chat header: what the conversation used, and the 5-hour and weekly windows of the owner's agent account when it reports them (Claude subscriptions). Accent above 80%, red once a window is used up. Press one for the details.">
	<div class="flex min-w-0 max-w-full flex-col gap-[10px] self-start">
		{#each [{ id: "tokens", label: "API key, Codex, Cursor: tokens and cost only", windows: [] }, { id: "ok", label: "Claude subscription", windows: usageWindows(42, 18) }, { id: "high", label: "above 80%", windows: usageWindows(86, 61) }, { id: "rejected", label: "window used up", windows: usageWindows(100, 74, true) }] as entry (entry.id)}
			<div class="flex min-w-0 flex-wrap items-center gap-x-[12px] gap-y-[4px]">
				<span class="w-[230px] max-w-full font-mono text-[11px] text-fg-5">{entry.label}</span>
				<UsageMeter totals={usageTotals} windows={entry.windows} observedAt="2026-10-05T12:17:00Z" now={usageNow} open={usageOpen === entry.id} ontoggle={(open) => (usageOpen = open ? entry.id : null)} />
			</div>
		{/each}
	</div>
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
			eyebrow={suggestState === "sent" ? "SUGGESTED TO THE YARD TEAM" : "FEEDBACK"}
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
		<ChatActionCard state="form" eyebrow="FEEDBACK" title="Suggest this to the Yard team" formTitle="Connect Luma to Yard" formBody="" error="You are sending too much feedback. Try again in a while." oncancel={() => (actionEvent = "back")} />
		<ChatActionCard state="sent" eyebrow="SUGGESTED TO THE YARD TEAM" title="Generate videos with Luma" />
	</div>
	<div class="flex w-[340px] flex-col gap-[8px] self-start">
		<ChatActionCard state="offer" eyebrow="CONNECT" title="Set up storage" text="The organization's bucket keeps workspaces backed up, and readable while a runner is offline." actions={[{ id: "go", label: "Set up storage →", primary: true }]} onaction={(id) => (actionEvent = id)} />
		<ChatActionCard state="connected" eyebrow="CONNECT" title="Connect GitHub" />
		<ChatActionCard state="offer" eyebrow="CHANGE A SETTING" title="Turn on the GPU" text="This workspace's runner has a GPU: switch on “Use the runner's GPU” in the Runner settings." actions={[{ id: "open", label: "Open settings →", primary: true }]} onaction={(id) => (actionEvent = id)} />
		<ChatActionCard state="offer" eyebrow="CHANGE A SETTING" title="Move to a runner with a GPU" text={"This runner has no GPU: move the workspace to one that has.\nA workspace owner or admin can change this."} />
		<ChatActionCard state="form" eyebrow="MISSING IN THE ENVIRONMENT" title="Tell the Yard team what is missing" text="It goes to the people who build Yard, with your name, your email and the details of this workspace's runner, so they can add it. Add anything that helps." formTitle="ffmpeg is missing in the box" formBody={"ffmpeg -i in.mov out.mp4 → ffmpeg: command not found"} onsend={() => (actionEvent = "send")} />
		<ChatActionCard state="offer" eyebrow="NOT AVAILABLE YET" title="Luma cannot be connected yet" text="Yard has no Luma integration so far. Suggest it, and the Yard team hears that you need it." actions={[{ id: "suggest", label: "Suggest it", primary: true }]} onaction={(id) => (actionEvent = id)} />
		<ChatActionCard
			state="offer"
			eyebrow="CREATE SPEC"
			title="Add the Yard logo to assets/"
			text={"Create assets/ at the repository root and add yard-logo.png, yard-mark.png and yard-mark.svg from the attachments.\n2 blocks · ai-workspace · 3 files"}
			items={[
				{ id: "b1", label: "Brand guide" },
				{ id: "b2", label: "logo-sketch.png" },
			]}
			onitem={(id) => (actionEvent = `show ${id}`)}
			actions={[{ id: "create", label: "Create spec…", primary: true }]}
			onaction={(id) => (actionEvent = id)}
		/>
		<ChatActionCard
			state="offer"
			eyebrow="CREATE SPEC"
			title="Add the Yard logo to assets/"
			text="Put the logo under assets/.\n2 blocks · ai-workspace"
			items={[
				{ id: "b1", label: "Brand guide" },
				{ id: "b3", label: "missing", missing: true },
			]}
			onitem={(id) => (actionEvent = `show ${id}`)}
			error="1 named block is not on the workspace canvas, so the dialog leaves it out."
			actions={[{ id: "create", label: "Create spec…", primary: true }]}
			onaction={(id) => (actionEvent = id)}
		/>
		<ChatActionCard
			state="created"
			eyebrow="SPEC CREATED"
			title="Add the Yard logo to assets/"
			text="Put the logo under assets/.\n1 block · ai-workspace"
			items={[{ id: "b1", label: "Brand guide" }]}
			onitem={(id) => (actionEvent = `show ${id}`)}
			createdText={'Project "Add the Yard logo" created · 2 projects created'}
			actions={[
				{ id: "open", label: "Open project →", primary: true },
				{ id: "create", label: "Create again…" },
			]}
			onaction={(id) => (actionEvent = id)}
		/>
	</div>
	<div class="flex w-[340px] flex-col gap-[8px] self-start">
		<ChatActionCard
			state="offer"
			eyebrow="NO AGENT CONNECTED"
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
			eyebrow="AGENT CONNECTED"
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
			eyebrow="AGENT CONNECTED"
			title="Send your message now?"
			text="“Make a teaser video of the canvas” is still in the composer."
			connectedText="Claude Code is connected ✓"
			error="Sign in to that agent first (Account → Agents)."
			actions={[
				{ id: "dismiss", label: "Not now" },
				{ id: "send", label: "Send it now", primary: true },
			]}
			onaction={(id) => (actionEvent = id)}
		/>
	</div>
</Demo>

<Demo name="FooterBar" note="32px mono footer; popovers anchor to it" column>
	<div class="pt-[150px]">
		<FooterBar>
			{#snippet left()}
				<FooterButton
					label="a91f2c · main ▾"
					dot="accent"
					active={histOpen}
					onclick={() => {
						histOpen = !histOpen;
						saveOpen = false;
					}}
				/>
				<FooterButton
					label="● 3 unsaved"
					tone="amber"
					onclick={() => {
						saveOpen = !saveOpen;
						histOpen = false;
					}}
				/>
				<FooterButton label="Git" active={panel === "git"} onclick={() => (panel = panel === "git" ? null : "git")} />
				<FooterButton label="Terminal" active={panel === "term"} onclick={() => (panel = panel === "term" ? null : "term")} />
				{#if histOpen}
					<div class="absolute bottom-[38px] left-[8px] z-[25] max-h-[320px] w-[380px] overflow-auto rounded-[12px] border border-line-2 bg-surface-3 p-[8px] shadow-popover">
						<HistoryList {commits} onrevert={(sha) => (reverted = sha)} />
					</div>
				{/if}
				{#if saveOpen}
					<div class="absolute bottom-[38px] left-[120px] z-[26] w-[340px] rounded-[12px] border border-line-2 bg-surface-3 p-[12px] shadow-popover">
						<SavePanel {changes} message={saveMessage} oninput={(v) => (saveMessage = v)} onsave={() => (saveOpen = false)} />
					</div>
				{/if}
			{/snippet}
			{#snippet right()}
				<FooterButton label="Healthy" dot="green" onclick={() => {}} />
			{/snippet}
		</FooterBar>
	</div>
</Demo>

<Demo name="HealthCard" note="what the footer's health status opens: Connection (round trips, last reply, recent round trips), Runner (with the machine's CPU, memory and disk when it reports them), Storage. Healthy (tabs switch), lagging with a stale last reply, runner offline, not synced yet, a busy machine whose new agent turns wait, a workspace at its own CPU limit (with its used / limit meters and the link to Settings → Resources)">
	<div class="w-[300px] rounded-[12px] border border-line-2 bg-surface-3 shadow-popover">
		<HealthCard tab={healthTab} ontab={(tab) => (healthTab = tab)} apiMs={24} runnerMs={61} lastReply="2 s ago" trips={[22, 31, 24, 28, 90, 26, 23, 41, 25, 24, 27, 24]} runner="online" host={{ cpuPercent: 12.4, load1: 0.82, memUsedBytes: 5.1 * 1024 ** 3, memTotalBytes: 16 * 1024 ** 3, diskUsedBytes: 212 * 1024 ** 3, diskTotalBytes: 500 * 1024 ** 3 }} persisted lastSync="3m ago" />
	</div>
	<div class="w-[300px] rounded-[12px] border border-line-2 bg-surface-3 shadow-popover">
		<HealthCard tab="connection" ontab={() => {}} apiMs={920} runnerMs={null} lastReply="14 s ago" replyAge="late" trips={[24, 26, 180, 420, 920]} runner="online" readOnly lag="no reply from the API" persisted lastSync="3m ago" />
	</div>
	<div class="w-[300px] rounded-[12px] border border-line-2 bg-surface-3 shadow-popover">
		<HealthCard tab="runner" ontab={() => {}} apiMs={24} runnerMs={null} lastReply="1 s ago" runner="offline" readOnly persisted lastSync="yesterday" />
	</div>
	<div class="w-[300px] rounded-[12px] border border-line-2 bg-surface-3 shadow-popover">
		<HealthCard tab="storage" ontab={() => {}} apiMs={24} runnerMs={40} lastReply="1 s ago" runner="online" persisted={false} />
	</div>
	<div class="w-[300px] rounded-[12px] border border-line-2 bg-surface-3 shadow-popover">
		<HealthCard tab="runner" ontab={() => {}} apiMs={31} runnerMs={58} lastReply="1 s ago" runner="online" host={{ cpuPercent: 94, load1: 7.4, memUsedBytes: 14.9 * 1024 ** 3, memTotalBytes: 16 * 1024 ** 3, diskUsedBytes: 96 * 1024 ** 3, diskTotalBytes: 500 * 1024 ** 3, load: "pressured", queueLength: 12, runningTurns: 4 }} load={{ level: "high", reasons: ["cpu", "memory"] }} persisted lastSync="1m ago" />
	</div>
	<div class="w-[300px] rounded-[12px] border border-line-2 bg-surface-3 shadow-popover" data-demo-limits>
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

<Demo name="FooterButton" note="default, active, dots (the health status: healthy, runner offline, lagging, not set up), amber unsaved chip" surface="deep">
	<FooterButton label="a91f2c · main ▾" dot="accent" onclick={() => {}} />
	<FooterButton label="Git" onclick={() => {}} />
	<FooterButton label="Terminal" active onclick={() => {}} />
	<FooterButton label="● 3 unsaved" tone="amber" onclick={() => {}} />
	<FooterButton label="Healthy" dot="green" onclick={() => {}} />
	<FooterButton label="Runner offline" dot="red" onclick={() => {}} />
	<FooterButton label="Lagging" dot="amber" onclick={() => {}} />
	<FooterButton label="Not set up" dot="muted" onclick={() => {}} />
</Demo>

<Demo name="HistoryList" note="head row tinted; a row opens its diff; Revert on older commits; a viewer (no Revert); loading; empty">
	<div class="w-[380px] self-start rounded-[12px] border border-line-2 bg-surface-3 p-[8px] shadow-popover">
		<HistoryList {commits} onrevert={(sha) => (reverted = sha)} onopen={(sha) => (reverted = `open ${sha}`)} />
	</div>
	<div class="flex w-[300px] flex-col gap-[10px] self-start">
		<div class="rounded-[12px] border border-line-2 bg-surface-3 p-[8px]">
			<HistoryList {commits} canRevert={false} onrevert={() => {}} />
		</div>
		<div class="rounded-[12px] border border-line-2 bg-surface-3 p-[8px]">
			<HistoryList commits={[]} loading onrevert={() => {}} />
		</div>
		<div class="rounded-[12px] border border-line-2 bg-surface-3 p-[8px]">
			<HistoryList commits={[]} title="PROJECT HISTORY" empty="No commits yet. The first save creates one." onrevert={() => {}} />
		</div>
		<span class="font-mono text-[11px] text-fg-5">reverted: {reverted}</span>
	</div>
</Demo>

<Demo name="SavePanel" note="save popover content; busy; the runner is offline (Save disabled, the reason said)">
	<div class="w-[340px] self-start rounded-[12px] border border-line-2 bg-surface-3 p-[12px] shadow-popover">
		<SavePanel {changes} message={saveMessage} oninput={(v) => (saveMessage = v)} onsave={() => (saveMessage = "")} />
	</div>
	<div class="w-[340px] self-start rounded-[12px] border border-line-2 bg-surface-3 p-[12px] shadow-popover">
		<SavePanel changes={["Edited note “Bulk select”"]} message="Tighten the bulk select note" busy oninput={() => {}} onsave={() => {}} />
	</div>
	<div class="w-[340px] self-start rounded-[12px] border border-line-2 bg-surface-3 p-[12px] shadow-popover">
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
						class="whitespace-nowrap rounded-[6px] border-none px-[10px] py-[4px] font-mono text-[11.5px] {panel === id ? 'bg-hover-2 text-fg' : 'bg-transparent text-fg-4'}"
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
				<div class="px-[12px] py-[8px] font-mono text-[12px] leading-[1.6] text-fg-6">Workspace shell on northport-gpu-01</div>
			{/if}
		</BottomPanel>
	{:else}
		<Button size="sm" variant="outline" class="self-start" onclick={() => (panel = "git")}>Open panel</Button>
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

<Demo name="NotificationItem" note="needs input, done, error; unread and read">
	<div class="flex w-[340px] flex-col gap-[2px] rounded-[10px] border border-line-3 bg-surface-4 p-[5px] shadow-menu">
		<NotificationItem kind="needs_input" unread text="Upload retry with backoff needs your input: 2 questions about retry limits" when="2m ago" onselect={() => (notified = "needs_input")} />
		<NotificationItem kind="done" unread text="Undo for bulk delete is done · 2 PRs ready to open" when="18m ago" onselect={() => (notified = "done")} />
		<NotificationItem kind="error" unread={false} text="pnpm test failed in northport/atlas" when="1h ago" onselect={() => (notified = "error")} />
		<NotificationItem kind="done" unread={false} text="Billing banner copy is done" when="Yesterday" onselect={() => (notified = "done")} />
	</div>
	<span class="font-mono text-[11px] text-fg-5">selected: {notified}</span>
</Demo>

<Demo name="OrgSwitcher" note="button + inline dropdown; arrows and Escape" surface="deep">
	<div class="h-[170px] w-[220px] self-start">
		<OrgSwitcher
			{orgs}
			currentId={orgId}
			open={orgOpen}
			ontoggle={() => (orgOpen = !orgOpen)}
			onselect={(id) => {
				orgId = id;
				orgOpen = false;
			}}
			oncreate={() => (orgOpen = false)}
		/>
	</div>
	<div class="w-[220px] self-start">
		<OrgSwitcher orgs={[{ id: "long", name: "Northport International Holdings" }]} currentId="long" open={false} ontoggle={() => {}} onselect={() => {}} oncreate={() => {}} />
	</div>
</Demo>

<Demo name="UserBadge" note="static, or a button when onclick is set" surface="deep">
	<UserBadge name="Alex Kim" role="Admin" seed="u3" />
	<div class="w-[220px]"><UserBadge name="Hannah Lee" role="Member" seed="u1" onclick={() => {}} /></div>
</Demo>

<Demo name="PageHeader" note="title, description, trailing action" column>
	<PageHeader title="Workspaces" description="One per product or team. The canvas persists like a design file; projects come and go for each task.">
		{#snippet action()}<Button>+ New workspace</Button>{/snippet}
	</PageHeader>
	<PageHeader title="Settings" />
</Demo>

<Demo name="WorkspaceCard" note="online, agent working, busy (under high load), read-only (75%), long title, being set up, setup failed" column>
	<div class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-[14px]">
		<WorkspaceCard href="#WorkspaceCard" title="Asset library" runner="northport-gpu-01" runnerOnline blocks={14} repos={3} containers={2} agentWorking updated="Edited 2m ago" logo="/icon-192.png" />
		<WorkspaceCard href="#WorkspaceCard" title="Data pipeline" runner="northport-gpu-01" runnerOnline runnerLoad="high" blocks={11} repos={2} containers={3} agentWorking updated="Edited just now" />
		<WorkspaceCard href="#WorkspaceCard" title="Billing" runner="yard-standard" runnerOnline blocks={9} repos={2} containers={1} agentWorking={false} updated="Edited 1h ago" />
		<WorkspaceCard href="#WorkspaceCard" title="Marketing site" runner="yard-server-01" runnerOnline={false} blocks={6} repos={1} containers={0} agentWorking={false} updated="Last week" />
		<WorkspaceCard
			href="#WorkspaceCard"
			title="ML evals for the retrieval ranking experiments, second half"
			runner="yard-gpu"
			runnerOnline
			blocks={1}
			repos={1}
			containers={1}
			agentWorking
			updated="Yesterday"
		/>
		<WorkspaceCard href="#WorkspaceCard" title="Billing portal" runner="northport-gpu-01" runnerOnline blocks={0} repos={0} containers={0} agentWorking={false} state="provisioning" updated="Setting up on northport-gpu-01…" />
		<WorkspaceCard href="#WorkspaceCard" title="Mobile app" runner="yard-server-01" runnerOnline={false} blocks={0} repos={0} containers={0} agentWorking={false} state="error" updated="Setup failed: the runner could not create the workspace user" />
	</div>
</Demo>

<Demo name="CardRow" note="archived workspace with actions; agent card with model chips" column>
	<div class="flex w-full max-w-[680px] flex-col gap-[10px]">
		<CardRow title="Asset library" description="Archived 3 days ago · a read-only copy is kept for the retention period">
			{#snippet trailing()}
				<Button variant="outline" size="xs">View</Button>
				<Button variant="soft" size="xs">Recover</Button>
				<Button variant="danger-outline" size="xs">Delete</Button>
			{/snippet}
		</CardRow>
		<CardRow title="Claude Code" description="Sign in with your Claude account">
			<span class="flex flex-wrap gap-[5px]">
				<span class="rounded-[6px] bg-input px-[8px] py-[4px] font-mono text-[11.5px] text-fg-2">Opus</span>
				<span class="rounded-[6px] bg-input px-[8px] py-[4px] font-mono text-[11.5px] text-fg-2">Sonnet</span>
			</span>
			{#snippet trailing()}<Button variant="soft" size="xs">Connect</Button>{/snippet}
		</CardRow>
	</div>
</Demo>

<Demo name="RunnerRow" note="official, pro, org, personal; offline; a data directory problem; trailing actions" column>
	<RunnerRow name="yard-standard" kind="official" spec="4 vCPU · 16 GB · included in plan" workspaces={1} online />
	<RunnerRow name="yard-gpu" kind="official-pro" spec="16 vCPU · 64 GB · A10G GPU · metered" workspaces={1} online />
	<RunnerRow name="northport-mac-02" kind="org" spec="macOS · 10 CPU · 32 GB · v0.1.0" workspaces={3} online notice="Update available: 0.1.0 → 0.2.0">
		{#snippet trailing()}<Button size="xs">Update</Button><Button variant="ghost" size="xs">Settings</Button>{/snippet}
	</RunnerRow>
	<RunnerRow name="alex-desktop" kind="personal" owner="Alex" spec="Windows · 16 CPU · 64 GB · RTX 4080" workspaces={1} online />
	<RunnerRow name="northport-gpu-01" kind="org" spec="Linux · 32 CPU · 128 GB · RTX 4090" workspaces={2} online>
		{#snippet trailing()}<IconButton label="Runner actions" variant="bare"><Icon name="dots" size={15} /></IconButton>{/snippet}
	</RunnerRow>
	<RunnerRow name="yard-coolify-02" kind="org" spec="Linux · 8 CPU · 32 GB" workspaces={0} online problem="RUNNER_DATA_DIR is /var/lib/yard-2, but this container only shares /var/lib/yard with the host, so Docker cannot see this runner's files and no workspace can start. Remove RUNNER_DATA_DIR to use /var/lib/yard, or set it to a folder inside it such as /var/lib/yard/runner-2." />
	<RunnerRow name="yard-server-01" kind="org" spec="Linux · 16 CPU · 64 GB" workspaces={0} online={false} lastSeen="3h ago">
		{#snippet trailing()}<Button size="xs" variant="outline">Remove</Button>{/snippet}
	</RunnerRow>
</Demo>

<Demo name="HosterRow" note="online with its domain; offline; registered but never connected" column>
	<HosterRow name="preview-01" domain="preview.northport.dev" detail="tls manual · v0.7.0 · box-a" online device="pinned" />
	<HosterRow name="preview-02" domain="apps.northport.dev" detail="tls off · v0.7.0 · edge-02" online={false} lastSeen="2h ago" device="pinned" />
	<HosterRow name="preview-03" domain={null} detail="registered" online={false} device="unpinned">
		{#snippet trailing()}<Button size="xs" variant="outline">Settings</Button>{/snippet}
	</HosterRow>
</Demo>

<Demo name="RunnerDeviceChange" note="a runner's token used from another machine: waiting now, and one not connected" column>
	<div class="flex max-w-[620px] flex-col gap-[12px]">
		<RunnerDeviceChange runner="northport-gpu-01" pinned={{ hostname: "gpu-box", os: "linux" }} incoming={{ hostname: "unknown-laptop", os: "darwin", ip: "203.0.113.7", since: "4m ago" }} waiting onapprove={() => {}} onreject={() => {}} />
		<RunnerDeviceChange runner="northport-mac-02" pinned={null} incoming={{ hostname: "mac-mini-2", os: "darwin", ip: null, since: "2d ago" }} waiting={false} busy="approve" onapprove={() => {}} onreject={() => {}} />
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
						class="rounded-[6px] border border-line-2 bg-input px-[8px] py-[5px] text-[12px] text-fg-2"
					>
						<option>Owner</option>
						<option>Editor</option>
						<option>Viewer</option>
					</select>
				{/snippet}
			</MemberRow>
		{/each}
		<MemberRow name="Priya Nair" email="priya.nair.with.a.very.long.address@northport-international-holdings.dev">
			{#snippet trailing()}<span class="text-[12px] text-fg-4">Invited</span>{/snippet}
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
	<Button variant="outline" onclick={() => (feedbackOpen = true)}>Open feedback</Button>
	{#if feedbackOpen}
		<FeedbackDialog {...feedbackDraft} page="/northport/w/asset-library" onchange={(v) => (feedbackDraft = { ...feedbackDraft, ...v })} onsubmit={() => (feedbackOpen = false)} onclose={() => (feedbackOpen = false)} />
	{/if}
</Demo>

<Demo name="FeatureCard" note="numbered “how it works” card" surface="deep" column>
	<div class="grid grid-cols-[repeat(auto-fit,minmax(230px,1fr))] gap-[14px]">
		<FeatureCard eyebrow="01 · CANVAS" title="Dump context, unstructured" body="Block notes, uploads, links, and live repos you can highlight down to the line. Chat with an agent that can generate assets or try code." />
		<FeatureCard eyebrow="02 · SPEC" title="Approve every change" body="spec.md is written from a canvas commit. AI edits arrive as added and removed blocks that you approve before anything is committed." />
		<FeatureCard eyebrow="03 · WORK" title="Worktrees per spec" body="Approval locks the spec and creates fresh worktrees across every repo. Watch tasks progress, queue instructions, or stop and redirect." />
	</div>
</Demo>

<Demo name="AuthShell" note="380px column; wide = 980px wizard with aside" column>
	<div class="overflow-hidden rounded-[9px] border border-line">
		<AuthShell embedded homeHref="#AuthShell">
			<div class="flex flex-col gap-[8px]">
				<span class="text-[28px] font-semibold tracking-[-.02em]">Sign in to Yard</span>
				<span class="text-[14px] text-fg-3">New here? Signing in creates your account.</span>
			</div>
			<TextField size="lg" inset={false} type="email" placeholder="you@company.com" value="" />
			<Button size="lg" full>Continue</Button>
		</AuthShell>
	</div>
	<div class="overflow-hidden rounded-[9px] border border-line">
		<AuthShell embedded wide homeHref="#AuthShell">
			{#snippet aside()}
				<div class="flex flex-col gap-[4px] pt-[8px] text-[13.5px]">
					<span class="rounded-[8px] bg-hover px-[10px] py-[8px] text-fg">1 · Organization</span>
					<span class="px-[10px] py-[8px] text-fg-4">2 · GitHub</span>
					<span class="px-[10px] py-[8px] text-fg-4">3 · Storage &amp; history</span>
				</div>
			{/snippet}
			<div class="flex flex-col gap-[14px] rounded-[16px] border border-line bg-surface p-[24px]">
				<span class="text-[22px] font-semibold">Set up your org</span>
				<TextField label="Organization name" value="Northport" />
				<TextField label="URL" prefix="useyard.app/" mono value="northport" />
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
			{#snippet actions()}<Button size="sm" onclick={() => (connectionEvent = "reconnect")}>Reconnect</Button><Button variant="ghost" size="sm" onclick={() => (connectionEvent = "disconnect")}>Disconnect</Button>{/snippet}
		</ConnectionCard>
		<ConnectionCard service="GitHub" connected login="hannah-lee-with-a-long-github-handle" kind="Token">
			{#snippet actions()}<Button variant="ghost" size="sm" onclick={() => (connectionEvent = "disconnect")}>Disconnect</Button>{/snippet}
		</ConnectionCard>
		<ConnectionCard service="GitHub" connected={false} hint="Commits, pushes and pull requests are made as you.">
			{#snippet actions()}
				<Button size="sm" onclick={() => (connectionEvent = "connect")}>Connect GitHub</Button>
				<Button variant="outline" size="sm" onclick={() => (connectionEvent = "token")}>Use a token instead</Button>
			{/snippet}
		</ConnectionCard>
		<ConnectionCard service="GitHub" connected={false} hint="Commits, pushes and pull requests are made as you.">
			<div class="flex items-start gap-[8px] border-t border-line pt-[14px]">
				<TextField class="min-w-0 flex-1" size="sm" mono type="password" placeholder="github_pat_…" value="" />
				<Button size="sm" onclick={() => (connectionEvent = "save token")}>Save token</Button>
			</div>
		</ConnectionCard>
		<ConnectionCard service="GitHub" connected={false} loading />
		<span class="font-mono text-[11px] text-fg-4">last event: {connectionEvent}</span>
	</div>
</Demo>

<Demo name="RepoRow" note="private and public; long names truncate; trailing action or note" column>
	<div class="flex max-w-[640px] flex-col rounded-[12px] border border-line bg-surface-2 px-[13px] py-[4px]">
		<RepoRow fullName="northport/atlas" description="The Northport web app" private defaultBranch="main">
			{#snippet trailing()}<Button variant="ghost" size="xs" onclick={() => (connectionEvent = "disconnect atlas")}>Disconnect</Button>{/snippet}
		</RepoRow>
		<div class="border-t border-line-dim">
			<RepoRow fullName="northport/design-system" description="Components and tokens" private={false} defaultBranch="main">
				{#snippet trailing()}<span class="text-[12px] text-fg-4">Connected</span>{/snippet}
			</RepoRow>
		</div>
		<div class="border-t border-line-dim">
			<RepoRow fullName="northport/billing-api" description="Invoices and plans" private defaultBranch="develop">
				{#snippet trailing()}<Button variant="soft" size="xs" onclick={() => (connectionEvent = "connect billing-api")}>Connect</Button>{/snippet}
			</RepoRow>
		</div>
		<div class="border-t border-line-dim">
			<RepoRow
				fullName="northport-international-holdings/customer-data-platform-ingestion-workers"
				description="Ingestion workers for the customer data platform, including the nightly reconciliation jobs and the replay tooling"
				private
				defaultBranch="release/2026-03"
			/>
		</div>
		<div class="border-t border-line-dim"><RepoRow fullName="northport/empty" private={false} /></div>
	</div>
</Demo>

<Demo name="AgentAccountRow" note="signed in and active, signed in (second account), pinned to a workspace, not signed in, expired; busy; on an API key, and a key the provider rejected" column>
	<div class="flex max-w-[640px] flex-col rounded-[12px] border border-line bg-surface-2 px-[13px] py-[2px]">
		<AgentAccountRow agentName="Claude Code" label="Claude Code" status="active" active onsignin={() => (connectionEvent = "sign in again")} onremove={() => (connectionEvent = "remove")} />
		<div class="border-t border-line-dim">
			<AgentAccountRow agentName="Claude Code" label="Work account" status="active" onsignin={() => (connectionEvent = "sign in again")} onuse={() => (connectionEvent = "use this")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line-dim">
			<AgentAccountRow agentName="Claude Code" label="Client account" status="active" pinnedTo={["Asset library · Northport"]} onsignin={() => (connectionEvent = "sign in again")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line-dim">
			<AgentAccountRow agentName="Codex" status="pending" onsignin={() => (connectionEvent = "sign in")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line-dim">
			<AgentAccountRow agentName="Cursor" label="hannah@northport.dev" status="expired" active onsignin={() => (connectionEvent = "sign in again")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line-dim">
			<AgentAccountRow agentName="Codex" label="Removing…" status="active" busy onsignin={() => {}} onuse={() => {}} onremove={() => {}} />
		</div>
		<div class="border-t border-line-dim">
			<AgentAccountRow agentName="Claude Code" label="Claude API key" status="active" auth="api_key" onreplace={() => (connectionEvent = "replace key")} onuse={() => (connectionEvent = "use this")} onremove={() => (connectionEvent = "remove")} />
		</div>
		<div class="border-t border-line-dim">
			<AgentAccountRow agentName="Codex" label="Codex API key" status="expired" auth="api_key" active onreplace={() => (connectionEvent = "replace key")} onremove={() => (connectionEvent = "remove")} />
		</div>
	</div>
</Demo>

<Demo name="AgentAddPanel" note="add-an-agent dialog body: sign in or paste an API key; with an error; the key half alone when a key is replaced" column>
	<div class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-[14px]">
		<div class="flex min-w-0 flex-col gap-[10px] rounded-[12px] border border-line-2 bg-surface-2 p-[16px] [grid-column:span_2] max-[700px]:[grid-column:auto]">
			<span class="font-mono text-[10.5px] tracking-[.05em] text-fg-4">TWO WAYS</span>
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
		<div class="flex min-w-0 flex-col gap-[10px] rounded-[12px] border border-line-2 bg-surface-2 p-[16px]">
			<span class="font-mono text-[10.5px] tracking-[.05em] text-fg-4">REPLACE, WITH AN ERROR</span>
			<AgentAddPanel agentName="Codex" keyHint="An OpenAI API key." apiKey="" error="That is too short to be a key." oninput={() => {}} onsubmit={() => {}} oncancel={() => (connectionEvent = "cancel")} />
		</div>
	</div>
</Demo>

<Demo name="AgentLoginPanel" note="sign-in dialog body: every phase of the paste-the-code and device flows" column>
	<div class="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-[14px]">
		{#each loginStates as item (item.note)}
			<div class="flex min-w-0 flex-col gap-[10px] rounded-[12px] border border-line-2 bg-surface-2 p-[16px]">
				<span class="font-mono text-[10.5px] tracking-[.05em] text-fg-4">{item.note.toUpperCase()}</span>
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
