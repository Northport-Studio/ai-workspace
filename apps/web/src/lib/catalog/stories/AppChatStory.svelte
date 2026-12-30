<script lang="ts">
	import {
		BackgroundWorkList,
		Button,
		PortNotice,
		ChatActivity,
		ChatForkConfirm,
		ChatOwnerNote,
		ChatTerminalBanner,
		ChatList,
		ChatMessage,
		ChatRail,
		ChatTurnRail,
		ChatHead,
		CommandPalette,
		ComposerSuggest,
		TokenField,
		DictationButton,
		FilePeek,
		GithubPeek,
		Icon,
		MentionChip,
		MentionPeek,
		MessageMentions,
		mentionChipHtml,
		mentionChipOf,
		personChip,
		type MentionChipGroup,
		IconButton,
		type ActivityStep,
		type BackgroundRow,
		type BackgroundTestRun,
		type ChatTab,
		type CommandPaletteSection,
		type ComposerCommand,
	} from "@yard/shared/ui";

	let p: {
		kind?: string;
		variant?: string;
		/** BackgroundWorkList: the first row's port is published ("public", "team") or not ("none"). PortNotice: its port, and whether Publish… shows. */
		published?: string;
		port?: number;
		canPublish?: boolean;
		tone?: string;
		streaming?: boolean;
		running?: boolean;
		open?: boolean;
		owner?: string;
		answering?: boolean;
		busy?: boolean;
		ending?: boolean;
		error?: boolean;
		listing?: boolean;
		selected?: string;
		shortcut?: string;
		earlier?: boolean;
		status?: string;
		name?: string;
		state?: string;
		heading?: string;
		label?: string;
		count?: number;
		emptyText?: string;
		active?: number;
		placement?: string;
		listening?: boolean;
		supported?: boolean;
		stoppable?: boolean;
		withPort?: boolean;
		query?: string;
		scope?: string;
		side?: "workspace" | "place";
	} = $props();
	/** The room switch's side once it was pressed. */
	let roomSide = $state<"workspace" | "place" | null>(null);
	/** TokenField: what is typed in the demo field, as markup. */
	let tokenValue = $state<string | null>(null);
	const tokenStart = "Spend less on [[doc:doc_y16q05qdb15v8y6x8rc0b8t7g4]](AI usage: spending less on Opus) — see [[prototype:proto_bulkbar01]](Bulk bar) too";

	const now = Date.parse("2026-10-05T10:02:00Z");
	// Mentions: a person's message with an @file and an @Person, what it was sent with, and an agent reply's references.
	const fileChip = mentionChipOf({ kind: "file", id: "apps/web/src/AssetGrid.tsx", label: "AssetGrid.tsx" }, { href: "#MentionChip", file: true });
	const hannah = personChip({ id: "usr_hannah", name: "Hannah Lee" });
	const mentionParts = [{ text: "Use " }, { chip: fileChip }, { text: " for the grid and ask " }, { chip: hannah }, { text: " about shift-click." }];
	const chipOf = (kind: "doc" | "block" | "repo" | "monitor" | "file", id: string, label: string, blockType?: string) => mentionChipOf({ kind, id, label, ...(blockType ? { blockType } : {}) }, kind === "file" ? { href: "#MentionChip", file: true } : {});
	const mentionGroups: MentionChipGroup[] = [
		{ id: "docs", label: "Docs", chips: [chipOf("doc", "doc_1", "Bulk select spec")] },
		{ id: "blocks", label: "Blocks", chips: [chipOf("block", "blk_1", "Launch plan", "note"), chipOf("block", "blk_2", "Asset grid", "prototype"), chipOf("block", "blk_3", "AssetGrid.tsx:12–40", "code")] },
		{ id: "repos", label: "Repositories", chips: [chipOf("repo", "repo_1", "atlas")] },
		{ id: "monitors", label: "Monitors", chips: [chipOf("monitor", "flw_1", "Sign in", "flow")] },
		{ id: "files", label: "Files", chips: [chipOf("file", "uploads/sketch.png", "sketch.png"), chipOf("file", "notes.txt", "notes.txt")] },
	];
	const mentionSamples = [fileChip, hannah, chipOf("doc", "doc_1", "Bulk select spec"), chipOf("block", "blk_1", "Launch plan", "note"), chipOf("repo", "repo_1", "atlas"), chipOf("monitor", "flw_1", "Sign in", "flow"), mentionChipOf({ kind: "block", id: "blk_9", label: "Old sketch" }, { missing: true })];
	const references = `<p>I put the plan in ${mentionChipHtml(chipOf("block", "blk_1", "Launch plan", "note"))}, read ${mentionChipHtml(fileChip)} and the ${mentionChipHtml(mentionChipOf({ kind: "url", id: "https://example.com", label: "design notes" }, { href: "https://example.com", external: true }))}. The old ${mentionChipHtml(mentionChipOf({ kind: "block", id: "blk_9", label: "sketch" }, { missing: true }))} is gone.</p>`;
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
		{ id: "s7", kind: "read", label: "Read", detail: "uploads/mood-board.png", input: '{\n  "file_path": "/home/ws/workspace/uploads/mood-board.png"\n}', output: "[image]", href: "#ChatActivity", image: "/og.png" },
		{ id: "s8", kind: "other", label: "Updated the plan" },
		{ id: "s8b", kind: "edit", label: "Asked in the doc", detail: "Open questions · 2", asked: 2, input: '{\n  "file_path": "docs/rethinking-the-board.md"\n}' },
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
	let activityShown = $state(true);
	$effect(() => {
		activityShown = p.open ?? true;
	});

	// Chat action cards.
	const cards: Record<string, Record<string, unknown>> = {
		"Suggestion form": { state: "form", eyebrow: "Feedback", title: "Suggest this to the Yard team", text: "It goes to the people who build Yard, with your name and email. Add anything that helps.", formTitle: "Generate videos with Luma", formBody: "I wanted a 10-second product teaser from the canvas sketches, rendered by Luma." },
		"Suggestion sent": { state: "sent", eyebrow: "Suggested to the Yard team", title: "Generate videos with Luma" },
		"Connect offer": { state: "offer", eyebrow: "Connect", title: "Set up storage", text: "The organization's bucket keeps workspaces backed up, and readable while a computer is offline.", actions: [{ id: "go", label: "Set up storage", primary: true }] },
		Connected: { state: "connected", eyebrow: "Connect", title: "Connect GitHub" },
		"Setting to change": { state: "offer", eyebrow: "Change a setting", title: "Turn on the GPU", text: "This workspace's computer has a GPU: switch on “Use the computer's GPU” in the Computer settings.", actions: [{ id: "open", label: "Open settings", primary: true }] },
		"Setting, no permission": { state: "offer", eyebrow: "Change a setting", title: "Move to a computer with a GPU", text: "This computer has no GPU: move the workspace to one that has.\nA workspace owner or admin can change this." },
		"Missing in environment": { state: "form", eyebrow: "Missing in the environment", title: "Tell the Yard team what is missing", text: "It goes to the people who build Yard, with your name, your email and the details of this workspace's computer, so they can add it. Add anything that helps.", formTitle: "ffmpeg is missing in the box", formBody: "ffmpeg -i in.mov out.mp4 failed: ffmpeg: command not found" },
		"Not available yet": { state: "offer", eyebrow: "Not available yet", title: "Luma cannot be connected yet", text: "Yard has no Luma integration so far. Suggest it, and the Yard team hears that you need it.", actions: [{ id: "suggest", label: "Suggest it", primary: true }] },
		"Write spec": { state: "offer", eyebrow: "Write spec", title: "Add the Yard logo to assets/", text: "Create assets/ at the repository root and add yard-logo.png, yard-mark.png and yard-mark.svg from the attachments.\n2 blocks, ai-workspace, 3 files", items: [{ id: "b1", label: "Brand guide" }, { id: "b2", label: "logo-sketch.png" }], actions: [{ id: "create", label: "Write spec…", primary: true }] },
		"Spec created": { state: "created", eyebrow: "Spec created", title: "Add the Yard logo to assets/", text: "Put the logo under assets/.\n1 block, ai-workspace", items: [{ id: "b1", label: "Brand guide" }], createdText: 'Project "Add the Yard logo" created, 2 projects created', actions: [{ id: "open", label: "Open project", primary: true }, { id: "create", label: "Create again…" }] },
		"No agent connected": { state: "offer", eyebrow: "No agent connected", title: "Connect an agent to chat", text: "Messages are answered by your own agent account. Sign in to one, or use an API key. Your message stays in the composer.", actions: [{ id: "claude", label: "Claude Code", primary: true }, { id: "codex", label: "Codex" }, { id: "cursor", label: "Cursor" }, { id: "key", label: "Use an API key", menu: true }] },
		"Send now": { state: "connected", eyebrow: "Agent connected", title: "Send your message now?", text: "“Make a teaser video of the canvas” is still in the composer.", connectedText: "Claude Code is connected ✓", actions: [{ id: "dismiss", label: "Not now" }, { id: "send", label: "Send it now", primary: true }] },
	};
	const card = $derived(cards[p.variant ?? "Suggestion form"] ?? cards["Suggestion form"]!);

	// Tabs and rails.
	const chatTabs: ChatTab[] = [
		{ id: "c1", label: "Bulk select for the asset grid", owner: "Hannah Lee", ownerId: "u1", mine: true, closable: true },
		{ id: "c4", label: "New chat", owner: "Hannah Lee", ownerId: "u1", mine: true, from: "Alex Kim", terminal: true },
		{ id: "c2", label: "Alex Kim", owner: "Alex Kim", ownerId: "u3", mine: false, running: true },
		{ id: "c3", label: "Sam Ortiz", owner: "Sam Ortiz", ownerId: "u2", mine: false, title: "Why is the upload slow?" },
	];
	let turnSelected = $state<string | null>(null);
	const chatRows: ChatTab[] = [
		{ ...chatTabs[0]!, running: true, when: "now" },
		{ ...chatTabs[1]!, attention: "waiting", when: "4m ago" },
		{ ...chatTabs[2]!, when: "12m ago", unread: 3 },
		{ ...chatTabs[3]!, attention: "error", when: "1h ago" },
	];
	let tabSelected = $state("c1");
	$effect(() => {
		tabSelected = p.selected ?? "c1";
	});
	let tabListing = $state(false);
	$effect(() => {
		tabListing = p.listing ?? false;
	});

	// Background work.
	const processes: BackgroundRow[] = [
		{ id: "evc_1:4211", command: "bun run e2e --reporter=dot > .yard/e2e.log 2>&1", state: "running", startedAt: "2026-10-05T09:50:00Z" },
		{ id: "evc_1:4302", command: "bunx vite dev --port 5173", state: "running", startedAt: "2026-10-05T10:01:20Z", ports: [5173] },
		{ id: "evc_1:4120", command: "bun test apps/api", state: "exited", startedAt: "2026-10-05T09:48:00Z", endedAt: "2026-10-05T09:51:10Z" },
		{ id: "evc_1:4125", command: "docker compose up postgres", state: "stopped", startedAt: "2026-10-05T09:48:30Z", endedAt: "2026-10-05T09:58:00Z", stoppedBy: "Hannah Lee" },
	];
	const testRun = (over: Partial<BackgroundTestRun>): BackgroundTestRun => ({
		command: "bun run e2e", label: "e2e", source: "output", unit: "tests", passed: 40, failed: 0, skipped: 0, total: 118, totalKind: "exact", current: null, failures: [], lastLine: null,
		startedAt: "2026-10-05T09:56:00Z", lastReportAt: "2026-10-05T10:01:55Z", state: "running", endedAt: null, exitCode: null,
		...over,
	});
	const testRows: BackgroundRow[] = [
		{ id: "evc_2:510", command: "bun run e2e", state: "running", startedAt: "2026-10-05T09:56:00Z", test: testRun({ failed: 2, current: "e2e/checkout.spec.ts > checkout > pays by card", failures: [{ file: "e2e/cart.spec.ts", name: "cart > empties the cart after an order" }, { file: "e2e/sign-in.spec.ts", name: "sign-in > sends a magic link to an address with a plus sign in it" }] }) },
		{ id: "evc_2:511", command: "bun test packages/shared", state: "running", startedAt: "2026-10-05T09:59:30Z", test: testRun({ command: "bun test packages/shared", label: "bun test", passed: 312, total: 870, totalKind: "estimate", current: "src/tests/progress.test.ts", startedAt: "2026-10-05T09:59:30Z" }) },
		{ id: "evc_2:512", command: "go test ./...", state: "running", startedAt: "2026-10-05T10:00:10Z", test: testRun({ command: "go test ./...", label: "go test", unit: "packages", passed: 7, total: null, totalKind: null, current: "example.com/atlas/billing", startedAt: "2026-10-05T10:00:10Z" }) },
	];
	const testEnded = (id: string, state: BackgroundTestRun["state"], over: Partial<BackgroundTestRun> = {}): BackgroundRow => ({
		id, command: "bun run e2e", state: state === "stopped" ? "stopped" : "exited", startedAt: "2026-10-05T09:40:00Z", endedAt: "2026-10-05T09:54:00Z", stoppable: false,
		test: testRun({ state, startedAt: "2026-10-05T09:40:00Z", endedAt: "2026-10-05T09:54:00Z", ...over }),
	});
	const testEndedRows: BackgroundRow[] = [
		testEnded("test:1", "passed", { passed: 118, exitCode: 0 }),
		testEnded("test:2", "failed", { passed: 115, failed: 3, exitCode: 1, failures: [{ file: "e2e/cart.spec.ts", name: "cart > empties the cart after an order" }] }),
		testEnded("test:3", "stopped", { passed: 42 }),
		testEnded("test:4", "timed_out", { passed: 97 }),
		testEnded("test:5", "oom", { passed: 61, exitCode: 137 }),
		testEnded("test:6", "killed", { passed: 61, exitCode: 137, cause: "killed by a signal from inside the box (not memory, not Yard)" }),
	];
	// Failed runs checked on the base branch (`yard tests base`): all there before, one new, still checking, no result, not checked.
	// The last two offer "Check on main" (again, after no result).
	const runnerFailures = [{ file: "src/box/docker.test.ts", name: "docker > copies the tools" }, { file: "src/merge-queue.test.ts", name: "merge queue > rebases the second" }];
	const onMain = (state: "checking" | "checked" | "no_result", alsoOnBase = runnerFailures, fresh: typeof runnerFailures = [], why: string | null = null) => ({ branch: "main", sha: "a1b2c3d4e5f6", state, alsoOnBase, new: fresh, why });
	const runnerRun = { command: "bun test", label: "bun test", passed: 401, failed: 2, exitCode: 1, failures: runnerFailures };
	const testBaseRows: BackgroundRow[] = [
		{ ...testEnded("base:1", "failed", { ...runnerRun, base: onMain("checked") }), command: "bun test" },
		{ ...testEnded("base:2", "failed", { ...runnerRun, base: onMain("checked", runnerFailures.slice(1), runnerFailures.slice(0, 1)) }), command: "bun test" },
		{ ...testEnded("base:3", "failed", { command: "bun test ./e2e/home.test.ts", label: "bun test", passed: 0, failed: 1, exitCode: 1, failures: [{ file: "e2e/home.test.ts", name: "home > shows the projects" }], base: onMain("checking", []) }), command: "bun test ./e2e/home.test.ts" },
		{ ...testEnded("base:4", "failed", { command: "bun test ./e2e/merge-queue.test.ts", label: "bun test", passed: 3, failed: 1, exitCode: 1, failures: [{ file: "e2e/merge-queue.test.ts", name: "merge queue > pushes" }], base: onMain("no_result", [], [], "setup: setup exited with code 1") }), command: "bun test ./e2e/merge-queue.test.ts" },
		{ ...testEnded("base:5", "failed", { passed: 115, failed: 1, exitCode: 1, failures: [{ file: "e2e/cart.spec.ts", name: "cart > empties the cart after an order" }] }) },
	].map((row) => ({ ...row, baseBranch: "main", test: row.test && { ...row.test, id: `run_${row.id}`, origin: "agent" as const } }));
	const rowsBase = $derived(
		{ running: processes.slice(0, 2), ended: processes.slice(2), "test runs": testRows, "test results": testEndedRows, "on the base branch": testBaseRows }[p.variant ?? "running"] ?? processes.slice(0, 2),
	);
	/** "Published": the first row with a port shows its address on the hosting runner. */
	const rowsFor = $derived(
		p.published && p.published !== "none" ? rowsBase.map((row) => (row === rowsBase.find((r) => r.ports?.length) ? { ...row, published: [{ host: `landing-${row.ports![0]}.northport.yrd.sh`, visibility: p.published as "public" | "team" }] } : row)) : rowsBase,
	);

	// Composer suggest.
	const commands: ComposerCommand[] = [
		{ name: "stop", summary: "Stop the agent's turn", run: () => {} },
		{ name: "model", summary: "Choose the agent and model", run: () => {} },
		{ name: "spec", args: "<what it should do>", summary: "Start a project from this", run: () => {} },
		{ name: "clear", summary: "Empty the message", run: () => {} },
	];
	const files = ["apps/web/src/users/BulkActionBar.tsx", "apps/web/src/assets/AssetGrid.tsx", "apps/web/src/assets/useAssetSelection.ts", "docs/bulk-select.md"];


	// Command palette.
	let paletteShown = $state(false);
	$effect(() => {
		paletteShown = p.open ?? false;
	});
	let paletteQuery = $state("");
	let paletteSelected = $state(0);
	let paletteEvent = $state("None");
	const PALETTE: CommandPaletteSection[] = [
		{ section: "Projects", items: [{ id: "p2", title: "Bulk select in the asset grid", hint: "Working" }, { id: "p4", title: "Billing banner copy", hint: "Closed" }] },
		{ section: "Actions", items: [{ id: "spec", title: "Write spec", shortcut: "⌘⇧S" }, { id: "note", title: "Add a note", hint: "Board", shortcut: "N" }, { id: "theme", title: "Switch to dark theme" }] },
	];
	const paletteSections = $derived(
		PALETTE.map((s) => ({ ...s, items: s.items.filter((i) => i.title.toLowerCase().includes(paletteQuery.trim().toLowerCase())) })).filter((s) => s.items.length > 0),
	);
	const paletteCount = $derived(paletteSections.reduce((n, s) => n + s.items.length, 0));
</script>

{#if p.kind === "ChatMessage"}
	{@const v = p.variant ?? "assistant"}
	<div class="flex w-[340px] flex-col gap-[11px] rounded-(--r-3) bg-(--panel) p-[14px]">
		{#if v === "assistant"}
			<ChatMessage role="assistant" text="Workspace agent. I can edit workspace files, arrange the canvas, or research the repos. Each project has its own agent and chat." streaming={p.streaming} />
		{:else if v === "user"}
			<ChatMessage role="user" text="Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo." />
		{:else if v === "mentions"}
			<div class="flex flex-col items-end gap-1">
				<ChatMessage role="user" text="" parts={mentionParts} />
				<MessageMentions groups={mentionGroups.slice(0, 2)} />
			</div>
		{:else if v === "references"}
			<ChatMessage role="assistant" html={references} />
		{:else if v === "other author"}
			<ChatMessage role="user" author="Hannah Lee" authorId="usr_hannah" text="And make sure shift-click selects a range." />
		{:else if v === "markdown"}
			<ChatMessage role="assistant" html={markdown} streaming={p.streaming} />
		{:else if v === "image"}
			<ChatMessage role="assistant" html={media} />
		{:else if v === "gallery"}
			<ChatMessage role="assistant" html={gallery} />
		{:else if v === "table"}
			<ChatMessage role="assistant" html={table} />
		{:else if v === "log"}
			<ChatMessage role="log" time="09:10" text="spec.md locked, 2 worktrees created" tone={(p.tone || "accent") as "accent"} />
		{:else if v === "via terminal"}
			<ChatMessage role="user" text="Rename the BulkActionBar props to match the grid" via="terminal" />
			<ChatMessage role="log" time="09:31" text="Terminal session ended. The next message carries on from here." via="terminal" />
		{:else if v === "git line"}
			<ChatMessage role="log" time="09:20" text="Alex Kim merged PR #12 in atlas" tone="green" href="https://github.com/northport/atlas/pull/12" linkLabel="#12" />
		{:else}
			<div class="flex flex-wrap items-baseline gap-x-[10px] gap-y-[3px]">
				<ChatMessage role="log" time="09:22" text="`bun run check` was killed: the box hit its 4 GB memory limit (peak 4.0 GB)." tone="red" />
				<a class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2) underline underline-offset-2 hover:text-fg" href="?settings=resources">Raise memory limit</a>
			</div>
		{/if}
	</div>
{:else if p.kind === "ChatActivity"}
	<div class="flex w-[340px] flex-col gap-[11px] rounded-(--r-3) bg-(--panel) p-[14px]">
		<ChatActivity steps={p.variant === "empty" ? [] : steps} running={p.running ?? true} summary={p.running === false ? "Edited 2 files and ran the tests" : undefined} open={activityShown} ontoggle={() => (activityShown = !activityShown)} onopen={() => {}} />
	</div>
{:else if p.kind === "ChatForkConfirm"}
	<div class="flex w-[340px] flex-col gap-[12px] self-start">
		<ChatForkConfirm owner={p.owner ?? "Alex Kim"} answering={p.answering} busy={p.busy} oncancel={() => {}} onconfirm={() => {}} />
	</div>
{:else if p.kind === "ChatOwnerNote"}
	<div class="flex w-[340px] flex-col gap-[12px] self-start rounded-(--r-3) border border-line bg-(--panel) p-[12px]">
		<ChatOwnerNote owner={p.variant === "owner gone" ? null : (p.owner ?? "Alex Kim")} busy={p.busy} oncontinue={p.variant === "viewer" || p.variant === "owner gone" ? undefined : () => {}} />
	</div>
{:else if p.kind === "ChatTerminalBanner"}
	<div class="flex w-[340px] flex-col gap-[12px] self-start">
		<ChatTerminalBanner onshow={() => {}} onend={p.variant === "watcher" ? undefined : () => {}} ending={p.ending} pending={p.variant === "pending"} />
	</div>
{:else if p.kind === "ChatList"}
	<div class="flex h-[340px] w-[340px] self-start overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
		<ChatList tabs={chatRows} selected={tabSelected} onselect={(id) => (tabSelected = id)} onclose={() => {}} onnew={() => {}} />
	</div>
{:else if p.kind === "ChatRail"}
	<div class="flex h-[300px] self-start overflow-hidden rounded-(--r-3) border border-line">
		<ChatRail tabs={chatRows} selected={tabSelected} onexpand={() => {}} onselect={(id) => (tabSelected = id)} onnew={() => {}} shortcut={p.shortcut} />
	</div>
{:else if p.kind === "ChatTurnRail"}
	{@const count = p.count ?? 6}
	{@const turns = Array.from({ length: count }, (_, i) => ({ id: `t${i + 1}`, label: `Message ${i + 1} of the conversation`, time: `09:${String(10 + (i % 50)).padStart(2, "0")}` }))}
	<div class="flex h-[300px] w-[340px] self-start overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
		<ChatTurnRail {turns} active={turnSelected ?? "t2"} onjump={(id) => (turnSelected = id)} onearlier={p.earlier ? () => {} : undefined} />
		<p class="m-0 p-3 text-(length:--text-sm)/(--lh) text-(--text-2)">The feed, reading {turnSelected ?? "t2"}</p>
	</div>
{:else if p.kind === "ChatHead"}
	{@const scope = (p.scope ?? "project") as "project" | "doc" | "prototype" | "canvas"}
	{@const band = { project: { name: "Fix invite emails", path: ["useyard.app", "Work", "Fix invite emails"] }, doc: { name: "Pricing notes", path: ["useyard.app", "Docs", "Pricing notes"] }, prototype: { name: "Onboarding flow", path: ["useyard.app", "Dev canvas", "Onboarding flow"] }, canvas: { name: "Dev", path: ["useyard.app", "Canvases", "Dev"] } }[scope]}
	<div class="w-[380px] self-start overflow-hidden rounded-(--r-3) border border-line">
		<ChatHead kind={scope} name={band.name} path={band.path.map((label) => ({ label }))} onback={scope === "prototype" ? () => {} : undefined}>
			{#snippet actions()}<IconButton label="More chat actions" onclick={() => {}}><Icon name="ellipsis" size={20} /></IconButton><IconButton label="Collapse the chat" onclick={() => {}}><Icon name="panel-right" size={16} /></IconButton>{/snippet}
		</ChatHead>
	</div>
{:else if p.kind === "BackgroundWorkList"}
	<div class="flex w-[360px] max-w-full flex-col gap-[14px] rounded-(--r-3) bg-(--panel) p-[14px]">
		<BackgroundWorkList
			processes={rowsFor}
			{now}
			title={`Background work (${rowsFor.length})`}
			note={p.variant === "running" ? "The agent picks up the result once these end." : undefined}
			stopping={p.variant === "running" ? ["evc_1:4302"] : []}
			onstop={p.stoppable === false ? undefined : () => {}}
			onopen={() => {}}
			listening={p.withPort && p.variant === "running" ? [{ port: 4173, command: "python3 -m http.server 4173" }] : []}
			open={p.variant === "test runs" ? ["evc_2:510"] : p.variant === "on the base branch" ? ["base:2"] : []}
			oncheckbase={p.stoppable === false ? undefined : () => {}}
		/>
	</div>
{:else if p.kind === "PortNotice"}
	<div class="flex w-[360px] max-w-full flex-col gap-[14px] rounded-(--r-3) bg-(--panel) p-[14px]">
		<PortNotice port={Number(p.port ?? 5173)} onpublish={p.canPublish === false ? undefined : () => {}} onopen={() => {}} ondismiss={() => {}} onquiet={() => {}} />
	</div>
{:else if p.kind === "FilePeek"}
	{@const s = (p.status ?? "ready") as "ready"}
	<div class="flex min-w-0 flex-wrap items-start gap-[14px] [&>*]:max-w-full">
		{#if s === "ready"}
			<FilePeek inline anchor={null} name={p.name ?? "BulkActionBar.tsx"} location="~/atlas-bulk/atlas/apps/web/src/components/assets" meta="tsx, 48 lines, 1.6 KB" status="ready" lines={peekLines} mark={13} />
		{:else if s === "binary"}
			<FilePeek inline anchor={null} name={p.name ?? "mood-board.png"} location="~/uploads" meta="182 KB" status="binary" image="/og.png" />
		{:else if s === "error"}
			<FilePeek inline anchor={null} name={p.name ?? "release.md"} location="~/notes" status="error" error="The computer is offline." />
		{:else}
			<FilePeek inline anchor={null} name={p.name ?? "AssetGrid.tsx"} location="~/atlas-bulk/atlas/apps/web/src/components/assets" status="loading" />
		{/if}
	</div>
{:else if p.kind === "MentionChip"}
	<p class="m-0 flex max-w-[420px] flex-wrap items-center gap-[6px] text-(length:--text-md)/(--lh) text-fg">
		{#each mentionSamples as chip (chip.key)}<MentionChip {chip} />{/each}
	</p>
{:else if p.kind === "MessageMentions"}
	<div class="flex w-[340px] flex-col gap-[6px] rounded-(--r-3) bg-(--panel) p-[14px]">
		<MessageMentions groups={p.variant === "one group" ? mentionGroups.slice(4) : mentionGroups} max={p.variant === "many" ? 6 : 99} />
	</div>
{:else if p.kind === "MentionPeek"}
	<div class="flex min-w-0 flex-wrap items-start gap-[14px] [&>*]:max-w-full">
		{#if p.status === "loading"}
			<MentionPeek inline anchor={null} kindLabel="Note" icon="sticky-note" heading="" state="loading" />
		{:else if p.status === "missing"}
			<MentionPeek inline anchor={null} kindLabel="Note" icon="sticky-note" heading="Launch plan" location="Workspace canvas" state="missing" />
		{:else if p.variant === "monitor"}
			<MentionPeek inline anchor={null} kindLabel="Flow" icon="activity" heading="Sign in" location="Monitors" status={{ tone: "danger", label: "Failing" }} details={["4 steps"]} state="ready" onopen={() => {}} />
		{:else}
			<MentionPeek inline anchor={null} kindLabel="Doc" icon="file-text" heading="Bulk select in the asset library" location="Docs" preview={"Select many assets at once with shift-click, then act on them from a bar above the grid. Undo stays."} details={["Created 3/11/2026"]} state="ready" onopen={() => {}} />
		{/if}
	</div>
{:else if p.kind === "GithubPeek"}
	{@const k = (p.variant ?? "pull") as "pull" | "file"}
	<div class="flex min-w-0 flex-wrap items-start gap-[14px] [&>*]:max-w-full">
		{#if p.status === "loading"}
			<GithubPeek inline anchor={null} kind={k} heading="" context="northport/atlas #15" status="loading" />
		{:else if p.status === "error"}
			<GithubPeek inline anchor={null} kind={k} heading="#40" context="northport/atlas" status="error" error="GitHub did not answer. Connect GitHub under Account to see private repositories." />
		{:else if k === "file"}
			<GithubPeek inline anchor={null} kind="file" heading={p.heading ?? "BulkActionBar.tsx"} context="northport/atlas, apps/web/src/components/assets" details={["main", "lines 12–14"]} lines={peekLines} mark={13} status="ready" hint="Click to open in Yard, ⌘-click for GitHub" />
		{:else}
			<GithubPeek inline anchor={null} kind={k} state={(p.state && p.state !== "none" ? p.state : undefined) as "open"} heading={p.heading ?? "Keep long git requests open instead of ending in 502"} context="northport/atlas #12" details={["alexkim", "ctr/fetch into main", "+38 −3", "4 comments", "updated 2h ago"]} status="ready" hint="Click to open on GitHub" />
		{/if}
	</div>
{:else if p.kind === "ComposerSuggest"}
	<div class="flex w-[340px] flex-col gap-[12px]">
		{#if p.variant === "resources"}
			<div class="relative h-[1px]"><ComposerSuggest id="demo-resources" placement={(p.placement ?? "below") as "below"} items={[{ kind: "ref" as const, ref: { id: "doc:1", label: "Product roadmap", group: "Docs", icon: "file-text" as const } }, { kind: "ref" as const, ref: { id: "prototype:2", label: "Bulk bar in the asset library", group: "Prototypes", icon: "monitor" as const } }, { kind: "ref" as const, ref: { id: "canvas:3", label: "Launch board", group: "Sheets", icon: "layout-grid" as const } }, { kind: "ref" as const, ref: { id: "repo:4", label: "atlas", group: "Repos", icon: "book-marked" as const } }, { kind: "ref" as const, ref: { id: "research:5", label: "Competitors' onboarding", group: "Research", icon: "search" as const } }, ...files.slice(0, 2).map((path) => ({ kind: "file" as const, path }))]} active={p.active ?? 0} onpick={() => {}} onhover={() => {}} /></div>
			<div class="h-[250px]"></div>
		{:else if p.variant === "files"}
			<div class="relative h-[1px]"><ComposerSuggest id="demo-files" placement={(p.placement ?? "below") as "below"} items={files.map((path) => ({ kind: "file" as const, path }))} active={p.active ?? 0} onpick={() => {}} onhover={() => {}} /></div>
			<div class="h-[170px]"></div>
		{:else}
			<div class="relative mt-[150px] h-[1px]"><ComposerSuggest id="demo-commands" items={commands.map((command) => ({ kind: "command" as const, command }))} active={p.active ?? 1} onpick={() => {}} onhover={() => {}} /></div>
		{/if}
	</div>
{:else if p.kind === "TokenField"}
	<div class="flex w-full max-w-[420px] min-w-0 flex-col gap-[8px]">
		<TokenField
			value={tokenValue ?? (p.variant === "plain" ? "No references, just text" : tokenStart)}
			rows={3}
			aria-label="Message"
			class="box-border block w-full resize-none rounded-(--r-2) border border-line bg-(--panel) px-3 py-2 text-(length:--text-md)/(--lh) text-fg outline-none focus:border-accent"
			oninput={(next) => (tokenValue = next)}
		/>
		<p class="text-(length:--text-sm)/(--lh) text-(--text-2) break-words">Sent as: <code class="break-all">{tokenValue ?? (p.variant === "plain" ? "No references, just text" : tokenStart)}</code></p>
	</div>
{:else if p.kind === "DictationButton"}
	<div class="flex items-center gap-[8px]">
		<DictationButton listening={p.listening ?? false} supported={p.supported ?? true} busy={p.busy ?? false} onclick={() => {}} />
	</div>
{:else if p.kind === "CommandPalette"}
	<Button variant="secondary" onclick={() => (paletteShown = true)}>Open the command palette</Button>
	<span class="ml-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Picked: {paletteEvent}</span>
	{#if paletteShown}
		<CommandPalette
			query={paletteQuery}
			sections={paletteSections}
			selected={Math.min(paletteSelected, Math.max(0, paletteCount - 1))}
			shortcut="⌘K"
			oninput={(q) => ((paletteQuery = q), (paletteSelected = 0))}
			onmove={(delta) => (paletteSelected = Math.max(0, Math.min(paletteCount - 1, paletteSelected + delta)))}
			onpick={(index) => ((paletteEvent = paletteSections.flatMap((s) => s.items)[index]?.title ?? "None"), (paletteShown = false))}
			onclose={() => (paletteShown = false)}
		/>
	{/if}
{/if}
