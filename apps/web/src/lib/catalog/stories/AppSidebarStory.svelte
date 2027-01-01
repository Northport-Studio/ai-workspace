<script lang="ts">
	import {
		Button,
		Icon,
		PageHeader,
		QueuedMessages,
		Sheet,
		SubagentList,
		type SubagentRow,
	} from "@yard/shared/ui";

	let {
		kind = "SubagentList",
		title = "Undo for bulk delete",
		closed = "2 days ago",
		active = false,
		merged = false,
		busy = false,
		viewer = false,
		label = "Projects (5)",
		withAction = false,
		expandable = false,
		status = "ready",
		agentState = "running",
		additions = 184,
		deletions = 37,
		progressDone = 3,
		progressTotal = 5,
		caption = "Arrow keys move the focus ring across rows",
		blocked = false,
		selected = false,
		peek = false,
		settingUp = false,
		queue = false,
		subagentMode = "mixed",
		queued = "three",
		changes = "three",
		message = "",
		blockedReason = "",
		sheetTitle = "Workspace agent",
		description = "One per product or team. The canvas persists like a design file; projects come and go for each task.",
		pageTitle = "Workspaces",
		hasAction = true,
	}: {
		kind?: string;
		title?: string;
		closed?: string;
		active?: boolean;
		merged?: boolean;
		busy?: boolean;
		viewer?: boolean;
		label?: string;
		withAction?: boolean;
		expandable?: boolean;
		status?: string;
		agentState?: string;
		additions?: number;
		deletions?: number;
		progressDone?: number;
		progressTotal?: number;
		caption?: string;
		blocked?: boolean;
		selected?: boolean;
		peek?: boolean;
		settingUp?: boolean;
		queue?: boolean;
		subagentMode?: string;
		queued?: string;
		changes?: string;
		message?: string;
		blockedReason?: string;
		sheetTitle?: string;
		description?: string;
		pageTitle?: string;
		hasAction?: boolean;
	} = $props();

	let event = $state("None");
	let expanded = $state(false);
	let stopping = $state<string[]>(["a2"]);
	$effect(() => {
		expanded = expandable;
	});

	const now = Date.parse("2026-10-05T10:02:00Z");
	const rows: SubagentRow[] = [
		{ id: "a1", description: "Find every caller of useSelection", agentType: "Explore", status: "running", startedAt: "2026-10-05T10:01:18Z", lastStep: "Running Searched useSelection in northport/atlas", canStop: true },
		{ id: "a2", description: "Run the asset tests", agentType: "general-purpose", status: "running", startedAt: "2026-10-05T09:58:51Z", canStop: true },
		{ id: "a3", description: "Count files", agentType: "general-purpose", status: "completed", startedAt: "2026-10-05T09:55:00Z", endedAt: "2026-10-05T09:55:09Z", canStop: false },
		{ id: "a4", description: "Slow count", agentType: "general-purpose", status: "stopped", startedAt: "2026-10-05T09:50:00Z", endedAt: "2026-10-05T09:50:41Z", canStop: false },
		{ id: "a5", description: "Migrate the fixtures", status: "failed", startedAt: "2026-10-05T09:40:00Z", endedAt: "2026-10-05T09:42:13Z", canStop: false },
	];
	const queuedAll = [
		{ id: "a", text: "Also keep Undo working after a bulk delete", steerable: true, editable: true },
		{ id: "b", text: "Then run the tests", editing: true },
		{ id: "c", text: "Sam: and the empty state", removable: false, editable: false, steerable: false },
	];
	const queuedShown = $derived(queued === "one" ? queuedAll.slice(0, 1) : queued === "editing" ? queuedAll.slice(0, 2) : queuedAll);
</script>

{#if kind === "SubagentList"}
	<div class="flex w-[360px] max-w-full flex-col gap-[14px] rounded-(--r-3) bg-(--panel) p-[14px]">
		{#if subagentMode === "mixed"}
			<SubagentList subagents={rows} {now} title="Running agents (2)" {stopping} onopen={(id) => (event = id)} onstop={(id) => (stopping = [...stopping, id])} />
		{:else if subagentMode === "running with completed row"}
			<SubagentList subagents={rows.slice(0, 2)} {now} title="Running agents (2)" completed={{ label: "View 3 completed agents", tally: "1 done, 1 failed, 1 stopped" }} oncompleted={() => (event = "the completed agents")} onopen={(id) => (event = id)} />
		{:else}
			<SubagentList subagents={rows.slice(2)} {now} title="Completed in this chat (3)" onopen={(id) => (event = id)} />
		{/if}
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Opened: {event}</span>
	</div>
{:else if kind === "QueuedMessages"}
	<div class="w-[420px] max-w-full">
		<QueuedMessages queued={queuedShown} onremovequeued={() => {}} onclearqueued={() => {}} onsteerqueued={() => {}} oneditqueued={() => {}} />
	</div>
{:else if kind === "Sheet"}
	<div class="h-[320px] w-[390px] max-w-full overflow-hidden rounded-(--r-3) border border-line">
		<Sheet title={sheetTitle} inline onclose={() => {}}>
			<p class="m-0 p-4 text-(length:--text-md)/(--lh) text-(--text-2)">The conversation, and the composer at the bottom.</p>
		</Sheet>
	</div>
{:else}
	<div class="w-full">
		<PageHeader title={pageTitle} description={description || undefined}>
			{#snippet action()}
				{#if hasAction}<Button variant="primary">New workspace</Button>{/if}
			{/snippet}
		</PageHeader>
	</div>
{/if}
