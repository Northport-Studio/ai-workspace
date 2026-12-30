<script lang="ts">
	import {
		Button,
		MemberRow,
		NotificationItem,
		NotificationsPanel,
		type NotificationFilter,
		type NotificationRow,
		type OptionPicture,
		type Question,
		type QuestionAnswer,
		QuestionOption,
		QuestionsCard,
		type UsageTotals,
		type UsageWindow,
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
		// UsagePopover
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
	const directionPage = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>body{margin:0;font-family:system-ui,sans-serif;background:#111;color:#fff;display:grid;place-items:center;height:100vh}h1{font-size:7.5rem;margin:0}p{font-size:1.75rem;opacity:.7}</style></head><body><div><h1>Build together.</h1><p>One canvas, one spec, agents that ship.</p></div></body></html>`;
	const directionPictures: Record<string, OptionPicture> = {
		"uploads/board.png": { status: "image", src: "/marketing/board-light.png" },
		"uploads/spec.png": { status: "image", src: "/marketing/spec-light.png" },
		"prototypes/home/round-1/bold.html": { status: "page", html: directionPage },
		"uploads/logo.svg": { status: "image", src: "/favicon.svg" },
	};
	const NOTIFICATION_ROWS: NotificationRow[] = [
		{ id: "n1", kind: "needs_input", title: "Needs your input", where: "ai-workspace › rethinking-the-board · Chat", text: "The agent asks which tab the docked chat should open on.\nOptions: Chat (default), Changes, or the last one used.", when: "2m ago", unread: true, today: true },
		{ id: "n2", kind: "error", title: "Stopped with an error", where: "ai-workspace › merge-queue-api-rate-limits", text: "bun test failed: 3 tests in apps/api/merge.test.ts\n✗ retries a 429 with backoff\n✗ gives up after five tries", when: "18m ago", unread: true, today: true },
		{ id: "n5", kind: "needs_input", title: "Conflict in plan.md", where: "atlas › onboarding · Changes", text: "Hannah Lee and Claude both changed notes/plan.md.", when: "25m ago", unread: false, handled: true, today: true },
		{ id: "n3", kind: "done", title: "Done, ready to review", where: "ai-workspace › projects-nav-item-should", text: "Show project count on projects nav item", when: "1h ago", unread: false, today: true },
		{ id: "n4", kind: "monitor", title: "Monitor failing", where: "ai-workspace › monitors", text: "Health returned 502 three times in a row", when: "yesterday", unread: false, today: false },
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
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Invited</span>
				{:else}
					<select aria-label="Role" bind:value={rows.role} class="rounded-(--r-2) border border-line-strong bg-bg px-[8px] py-[5px] text-(length:--text-sm)/(--lh) text-fg">
						<option>Owner</option>
						<option>Editor</option>
						<option>Viewer</option>
					</select>
				{/if}
			{/snippet}
		</MemberRow>
	</div>
{:else if kind === "NotificationItem"}
	<div class="flex w-[340px] max-w-full flex-col gap-[2px] rounded-(--r-3) border border-line-strong bg-(--panel) p-[5px] shadow-overlay">
		<NotificationItem kind={notificationKind as "needs_input"} {unread} {handled} title={notificationLine[0]} where={notificationLine[1]} text={handled ? "Answered from the CLI" : notificationLine[2]} when="2m ago" onselect={() => (event = notificationKind)} />
	</div>
	<span class="mt-2 block text-(length:--text-sm)/(--lh) text-(--text-2)">Selected: {event}</span>
{:else if kind === "NotificationsPanel"}
	<div class="flex h-[460px] w-[440px] max-w-full flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
		<NotificationsPanel items={visibleRows} unread={2} filter={panelFilter} onfilter={(f) => (panelFilter = f)} onselect={(id) => (event = id)} onmarkall={() => (event = "Mark all as read")} onclear={() => (event = "Clear all")} settingsHref="#NotificationsPanel" />
	</div>
	<span class="mt-2 block text-(length:--text-sm)/(--lh) text-(--text-2)">Event: {event}</span>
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
{/if}
