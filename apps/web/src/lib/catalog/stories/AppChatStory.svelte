<script lang="ts">
	import {
		Button,
		ChatActivity,
		ChatMessage,
		ChatHead,
		CommandPalette,
		ComposerSuggest,
		TokenField,
		DictationButton,
		FilePeek,
		GithubPeek,
		Icon,
		MentionChip,
		MessageMentions,
		mentionChipHtml,
		mentionChipOf,
		personChip,
		type MentionChipGroup,
		IconButton,
		type ActivityStep,
		type CommandPaletteSection,
		type ComposerCommand,
	} from "@yard/shared/ui";

	let p: {
		kind?: string;
		variant?: string;
		tone?: string;
		streaming?: boolean;
		running?: boolean;
		open?: boolean;
		busy?: boolean;
		error?: boolean;
		status?: string;
		name?: string;
		state?: string;
		heading?: string;
		label?: string;
		emptyText?: string;
		active?: number;
		placement?: string;
		listening?: boolean;
		supported?: boolean;
		query?: string;
		scope?: string;
		side?: "workspace" | "place";
	} = $props();
	/** The room switch's side once it was pressed. */
	let roomSide = $state<"workspace" | "place" | null>(null);
	/** TokenField: what is typed in the demo field, as markup. */
	let tokenValue = $state<string | null>(null);
	const tokenStart = "Spend less on [[doc:doc_y16q05qdb15v8y6x8rc0b8t7g4]](AI usage: spending less on Opus) — see [[prototype:proto_bulkbar01]](Bulk bar) too";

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
{:else if p.kind === "ChatHead"}
	{@const scope = (p.scope ?? "project") as "project" | "doc" | "prototype" | "canvas"}
	{@const band = { project: { name: "Fix invite emails", path: ["useyard.app", "Work", "Fix invite emails"] }, doc: { name: "Pricing notes", path: ["useyard.app", "Docs", "Pricing notes"] }, prototype: { name: "Onboarding flow", path: ["useyard.app", "Dev canvas", "Onboarding flow"] }, canvas: { name: "Dev", path: ["useyard.app", "Canvases", "Dev"] } }[scope]}
	<div class="w-[380px] self-start overflow-hidden rounded-(--r-3) border border-line">
		<ChatHead kind={scope} name={band.name} path={band.path.map((label) => ({ label }))} onback={scope === "prototype" ? () => {} : undefined}>
			{#snippet actions()}<IconButton label="More chat actions" onclick={() => {}}><Icon name="ellipsis" size={20} /></IconButton><IconButton label="Collapse the chat" onclick={() => {}}><Icon name="panel-right" size={16} /></IconButton>{/snippet}
		</ChatHead>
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
