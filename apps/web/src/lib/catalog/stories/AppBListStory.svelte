<script lang="ts">
	import {
		Button,
		IntegrationCard,
		MemberRow,
		ModelPicker,
		NotificationItem,
		NotificationsPanel,
		type NotificationFilter,
		type NotificationRow,
		type OptionPicture,
		type PickerAgent,
		type Question,
		type QuestionAnswer,
		QuestionOption,
		QuestionsCard,
		RepoRow,
		type UsageTotals,
		type UsageWindow,
		UsageMeter,
	} from "@yard/shared/ui";

	let {
		kind = "MemberRow",
		// MemberRow
		role = "Editor",
		longEmail = false,
		// RepoRow
		isPrivate = true,
		branch = "main",
		action = "Disconnect",
		// IntegrationCard
		connection = "not connected",
		problem = "",
		// NotificationItem
		notificationKind = "needs_input",
		unread = true,
		handled = false,
		// NotificationsPanel
		filter = "unread",
		// QuestionOption
		framed = false,
		checked = false,
		disabled = false,
		label = "Grid and list",
		// QuestionsCard
		pictures = false,
		answered = false,
		busy = false,
		// ModelPicker
		agent = "claude",
		model = "opus",
		effort = "high",
		// UsageMeter
		usage = "claude 42%",
		open = false,
	}: {
		kind?: string;
		role?: string;
		longEmail?: boolean;
		isPrivate?: boolean;
		branch?: string;
		action?: string;
		connection?: string;
		problem?: string;
		notificationKind?: string;
		unread?: boolean;
		handled?: boolean;
		filter?: string;
		framed?: boolean;
		checked?: boolean;
		disabled?: boolean;
		label?: string;
		pictures?: boolean;
		answered?: boolean;
		busy?: boolean;
		agent?: string;
		model?: string;
		effort?: string;
		usage?: string;
		open?: boolean;
	} = $props();

	let shown = $state(false);
	let event = $state("None");
	let key = $state("");
	let panelFilter = $state<NotificationFilter>("unread");
	let rows = $state({ role: "Editor" });
	let pickAgent = $state("claude");
	let pickModel = $state("opus");
	let pickEffort = $state("high");
	let isChecked = $state(false);
	let answers = $state<Record<string, QuestionAnswer>>({ scope: "Grid and list", actions: ["Move", "Delete"] });
	let directionAnswers = $state<Record<string, QuestionAnswer>>({ direction: "Spec first" });
	let note = $state("");
	let done = $state(false);
	let working = $state(false);
	$effect(() => {
		shown = open;
	});
	$effect(() => {
		rows.role = role;
	});
	$effect(() => {
		panelFilter = filter as NotificationFilter;
	});
	$effect(() => {
		pickAgent = agent;
		pickModel = model;
		pickEffort = effort;
	});
	$effect(() => {
		isChecked = checked;
	});
	$effect(() => {
		done = answered;
	});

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
	const questions: Question[] = [
		{ id: "scope", question: "Should bulk select also apply to the list view, or only the grid?", type: "choice", options: ["Grid only", "Grid and list", "Let me decide later"] },
		{ id: "actions", question: "Which bulk actions should ship first?", type: "multi", options: ["Move", "Tag", "Download", "Delete"] },
		{ id: "limit", question: "Is there a maximum number of assets a user can select at once?", type: "text" },
	];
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
	const NOTIFICATION_ROWS: NotificationRow[] = [
		{ id: "n1", kind: "needs_input", title: "Needs your input", where: "rethinking-the-board", text: "The agent asks which tab the docked chat should open on.", when: "2m ago", unread: true, today: true },
		{ id: "n2", kind: "error", title: "Stopped with an error", where: "merge-queue-api-rate-limits", text: "bun test failed: 3 tests in apps/api/merge.test.ts", when: "18m ago", unread: true, today: true },
		{ id: "n5", kind: "needs_input", title: "Conflict in plan.md", where: "atlas", text: "Hannah Lee and Claude both changed notes/plan.md.", when: "25m ago", unread: false, handled: true, today: true },
		{ id: "n3", kind: "done", title: "Done, ready to review", where: "projects-nav-item-should", text: "Show project count on projects nav item", when: "1h ago", unread: false, today: true },
		{ id: "n4", kind: "monitor", title: "Monitor failing", where: "Checkout API", text: "Health returned 502 three times in a row", when: "yesterday", unread: false, today: false },
	];
	const visibleRows = $derived(
		panelFilter === "all" ? NOTIFICATION_ROWS : panelFilter === "unread" ? NOTIFICATION_ROWS.filter((r) => r.unread) : NOTIFICATION_ROWS.filter((r) => r.kind === "needs_input"),
	);
	const notificationText: Record<string, [string, string, string]> = {
		needs_input: ["Needs your input", "upload-retry-with-backoff", "2 questions about retry limits"],
		done: ["Done, ready to review", "undo-for-bulk-delete", "2 PRs ready to open"],
		error: ["Stopped with an error", "northport/atlas", "pnpm test failed"],
		monitor: ["Monitor failing", "Checkout API", "Health returned 502 three times in a row"],
	};
	const notificationLine = $derived(notificationText[notificationKind] ?? notificationText.needs_input!);

	const usageNow = Date.parse("2026-10-05T12:20:00Z");
	const usageTotals: UsageTotals = { inputTokens: 1840, outputTokens: 6210, cacheReadTokens: 3_920, cacheWriteTokens: 412, costUsd: 0.31, turns: 4 };
	const usageWindows = (five: number, week: number, rejected = false): UsageWindow[] => [
		{ kind: "five_hour", usedPercent: five, resetsAt: "2026-10-05T14:30:00Z", status: rejected ? "rejected" : "allowed" },
		{ kind: "weekly", usedPercent: week, resetsAt: "2026-10-09T18:00:00Z" },
	];
	const windows = $derived(usage === "tokens only" ? [] : usage === "above 80%" ? usageWindows(86, 61) : usage === "used up" ? usageWindows(100, 74, true) : usageWindows(42, 18));
	const repoNames: Record<string, [string, string]> = { Disconnect: ["northport/atlas", "The Northport web app"], Connect: ["northport/billing-api", "Invoices and plans"], Connected: ["northport/design-system", "Components and tokens"] };
	const repo = $derived(repoNames[action] ?? repoNames.Disconnect!);
</script>

{#if kind === "MemberRow"}
	<div class="w-[480px] max-w-full">
		<MemberRow name={longEmail ? "Priya Nair" : "Hannah Lee"} email={longEmail ? "priya.nair.with.a.very.long.address@northport-international-holdings.dev" : "hannah@northport.dev"} seed="u1">
			{#snippet trailing()}
				{#if role === "Invited"}
					<span class="text-small text-fg-muted">Invited</span>
				{:else}
					<select aria-label="Role" bind:value={rows.role} class="rounded-control border border-line-strong bg-bg px-[8px] py-[5px] text-small text-fg">
						<option>Owner</option>
						<option>Editor</option>
						<option>Viewer</option>
					</select>
				{/if}
			{/snippet}
		</MemberRow>
	</div>
{:else if kind === "RepoRow"}
	<div class="flex max-w-[640px] flex-col rounded-panel border border-line bg-surface px-[13px] py-[4px]">
		<RepoRow fullName={repo[0]} description={repo[1]} private={isPrivate} defaultBranch={branch}>
			{#snippet trailing()}
				{#if action === "Connected"}
					<span class="text-small text-fg-muted">Connected</span>
				{:else}
					<Button variant={action === "Connect" ? "secondary" : "ghost"} size="sm" onclick={() => (event = action)}>{action}</Button>
				{/if}
			{/snippet}
		</RepoRow>
	</div>
	<span class="mt-2 block text-small text-fg-muted">Last action: {event}</span>
{:else if kind === "IntegrationCard"}
	<div class="flex max-w-[620px] flex-col gap-[10px]">
		{#if connection === "not connected"}
			<IntegrationCard name="Mistral" description="Speech to text with Voxtral: dictation in the chat and in Create spec, in every browser." uses={["dictation"]} connected={false} draft={key} keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key from La Plateforme" {problem} oninput={(v) => (key = v)} onconnect={() => {}} ondisconnect={() => {}} />
		{:else if connection === "connected"}
			<IntegrationCard name="Mistral" description="Speech to text with Voxtral." uses={["dictation"]} connected hint="…a1b2" connectedLabel="3 days ago" draft="" keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key" oninput={() => {}} onconnect={() => {}} ondisconnect={() => {}} />
		{:else if connection === "unreadable"}
			<IntegrationCard name="Mistral" description="Speech to text with Voxtral." uses={["dictation"]} connected unreadable draft="" keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key" problem={problem || "Mistral refused that key. Check it and try again."} oninput={() => {}} onconnect={() => {}} ondisconnect={() => {}} />
		{:else}
			<IntegrationCard name="Mistral" description="Speech to text with Voxtral." uses={["dictation"]} connected hint="…9876" draft="" keyUrl="https://console.mistral.ai/api-keys" keyHint="An API key" editable={false} readOnlyText="Only org admins can connect or change it." oninput={() => {}} onconnect={() => {}} ondisconnect={() => {}} />
		{/if}
	</div>
{:else if kind === "NotificationItem"}
	<div class="flex w-[340px] max-w-full flex-col gap-[2px] rounded-panel border border-line-strong bg-surface p-[5px] shadow-overlay">
		<NotificationItem kind={notificationKind as "needs_input"} {unread} {handled} title={notificationLine[0]} where={notificationLine[1]} text={handled ? "Answered from the CLI" : notificationLine[2]} when="2m ago" onselect={() => (event = notificationKind)} />
	</div>
	<span class="mt-2 block text-small text-fg-muted">Selected: {event}</span>
{:else if kind === "NotificationsPanel"}
	<div class="flex h-[460px] w-[440px] max-w-full flex-col overflow-hidden rounded-panel border border-line bg-surface">
		<NotificationsPanel items={visibleRows} unread={2} filter={panelFilter} onfilter={(f) => (panelFilter = f)} onselect={(id) => (event = id)} onmarkall={() => (event = "Mark all as read")} onclear={() => (event = "Clear all")} settingsHref="#NotificationsPanel" />
	</div>
	<span class="mt-2 block text-small text-fg-muted">Event: {event}</span>
{:else if kind === "QuestionOption"}
	<div class="flex w-[420px] max-w-full flex-col gap-1.5" role="radiogroup" aria-label="Options">
		<QuestionOption {framed} {label} hint={framed ? "screens.md does this today" : undefined} checked={isChecked} {disabled} onclick={() => (isChecked = !isChecked)} />
	</div>
{:else if kind === "QuestionsCard"}
	{#if pictures}
		<div class="w-[440px] max-w-full self-start" data-catalog-question-pictures>
			<QuestionsCard
				questions={directionQuestions}
				answers={directionAnswers}
				answered={done}
				{busy}
				onanswer={(id, value) => (directionAnswers = { ...directionAnswers, [id]: value })}
				onsubmit={() => (done = true)}
				picture={(media) => directionPictures[media.path] ?? { status: "unavailable", reason: "No preview" }}
			/>
		</div>
	{:else}
		<div class="flex w-[340px] max-w-full flex-col gap-[8px] self-start">
			<QuestionsCard
				{questions}
				{answers}
				{note}
				answered={done}
				busy={busy || working}
				onanswer={(id, value) => (answers = { ...answers, [id]: value })}
				onnote={(value) => (note = value)}
				onsubmit={() => {
					working = true;
					setTimeout(() => {
						working = false;
						done = true;
					}, 900);
				}}
			/>
			{#if done}<Button size="sm" variant="secondary" onclick={() => (done = false)}>Reset</Button>{/if}
		</div>
	{/if}
{:else if kind === "ModelPicker"}
	<div class="w-[280px] self-start rounded-panel border border-line-strong bg-surface shadow-overlay">
		<ModelPicker
			{agents}
			agent={pickAgent}
			model={pickModel}
			effort={pickEffort}
			efforts={["low", "medium", "high"]}
			onselect={(a, m) => {
				pickAgent = a;
				pickModel = m;
			}}
			oneffort={(e) => (pickEffort = e)}
			onconnect={(a) => (event = `connect ${a}`)}
		/>
	</div>
	<span class="mt-2 block text-small text-fg-muted">Last event: {event}</span>
{:else}
	<UsageMeter totals={usageTotals} {windows} observedAt="2026-10-05T12:17:00Z" now={usageNow} open={shown} ontoggle={(v) => (shown = v)} />
{/if}
