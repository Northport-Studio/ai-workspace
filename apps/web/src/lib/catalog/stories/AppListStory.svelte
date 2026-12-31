<script lang="ts">
	import {
		Button,
		type OptionPicture,
		type Question,
		type QuestionAnswer,
		QuestionOption,
		QuestionsCard,
		type UsageTotals,
		type UsageWindow,
	} from "@yard/shared/ui";

	let {
		kind = "QuestionOption",
		// RepoRow
		isPrivate = true,
		branch = "main",
		action = "Disconnect",
		// IntegrationCard
		connection = "not connected",
		problem = "",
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
		isPrivate?: boolean;
		branch?: string;
		action?: string;
		connection?: string;
		problem?: string;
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
	let key = $state("");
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

{#if kind === "QuestionOption"}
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
