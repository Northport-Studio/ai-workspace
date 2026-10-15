<script lang="ts">
	import {
		Button,
		ChatMessage,
		Icon,
		PageHeader,
		QueuedMessages,
		SavePanel,
		Sheet,
		SidebarClosedRow,
		SidebarContainerRow,
		SidebarSectionLabel,
		SubagentList,
		type SubagentRow,
		SubagentThread,
		type ActivityStep,
		type ContainerAgentState,
		type ContainerStatus,
	} from "@yard/shared/ui";

	let {
		kind = "SidebarClosedRow",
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
		queue = false,
		subagentMode = "mixed",
		threadState = "running",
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
		queue?: boolean;
		subagentMode?: string;
		threadState?: string;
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
	let stepsOpen = $state(true);
	let saveMessage = $state("");
	$effect(() => {
		saveMessage = message;
	});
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
	const steps: ActivityStep[] = [
		{ id: "t1", kind: "search", label: "Searched useSelection", detail: "northport/atlas" },
		{ id: "t2", kind: "read", label: "Read AssetGrid.tsx", detail: "apps/web/src/assets/AssetGrid.tsx", href: "#SubagentThread" },
		{ id: "t3", kind: "run", label: "Ran rg -n useSelection", input: '{\n  "command": "rg -n useSelection"\n}', output: "src/assets/AssetGrid.tsx:12\nsrc/assets/BulkActionBar.tsx:4" },
	];
	const queuedAll = [
		{ id: "a", text: "Also keep Undo working after a bulk delete", steerable: true, editable: true },
		{ id: "b", text: "Then run the tests", editing: true },
		{ id: "c", text: "Sam: and the empty state", removable: false, editable: false, steerable: false },
	];
	const queuedShown = $derived(queued === "one" ? queuedAll.slice(0, 1) : queued === "editing" ? queuedAll.slice(0, 2) : queuedAll);
	const changeList = $derived(
		changes === "one" ? ["Edited note “Bulk select”"] : changes === "two" ? ["Moved 2 blocks", "Edited note “Bulk select”"] : ["Edited note “Bulk select”", "Moved 2 blocks", "Added link block"],
	);
	const progress = $derived(progressTotal > 0 ? { done: progressDone, total: progressTotal } : undefined);
</script>

{#if kind === "SidebarClosedRow"}
	<div class="flex w-[230px] flex-col gap-[2px]">
		<SidebarClosedRow
			{title}
			{closed}
			{active}
			{merged}
			{busy}
			onselect={() => (event = "open")}
			onreopen={viewer ? undefined : () => (event = "reopen")}
			ondelete={viewer ? undefined : () => (event = "delete")}
		/>
	</div>
	<span class="mt-2 block text-small text-fg-muted">Last action: {event}</span>
{:else if kind === "SidebarContainerRow"}
	<div class="flex w-[230px] flex-col gap-px">
		<SidebarContainerRow
			compact
			{title}
			status={status as ContainerStatus}
			agentState={agentState as ContainerAgentState}
			{additions}
			{deletions}
			{active}
			{selected}
			{blocked}
			{peek}
			{progress}
			caption={caption || undefined}
			queue={queue ? { label: "Resolving conflicts", tone: "warn" } : undefined}
			onselect={() => (event = "select")}
			onclose={() => (event = "close")}
			onmenu={() => (event = "menu")}
		/>
	</div>
	<span class="mt-2 block text-small text-fg-muted">Last action: {event}</span>
{:else if kind === "SidebarSectionLabel"}
	<div class="flex w-[230px] flex-col">
		<SidebarSectionLabel {label} expanded={expandable ? expanded : undefined} ontoggle={expandable ? () => (expanded = !expanded) : undefined}>
			{#snippet trailing()}
				{#if withAction}
					<button type="button" class="inline-flex min-h-6 items-center gap-1 rounded-control border-none bg-transparent px-1 text-small text-accent-text hover:bg-surface-hover"><Icon name="plus" size={16} />New project</button>
				{/if}
			{/snippet}
		</SidebarSectionLabel>
	</div>
{:else if kind === "SubagentList"}
	<div class="flex w-[360px] max-w-full flex-col gap-[14px] rounded-panel bg-surface p-[14px]">
		{#if subagentMode === "mixed"}
			<SubagentList subagents={rows} {now} title="Running agents (2)" {stopping} onopen={(id) => (event = id)} onstop={(id) => (stopping = [...stopping, id])} />
		{:else if subagentMode === "running with completed row"}
			<SubagentList subagents={rows.slice(0, 2)} {now} title="Running agents (2)" completed={{ label: "View 3 completed agents", tally: "1 done, 1 failed, 1 stopped" }} oncompleted={() => (event = "the completed agents")} onopen={(id) => (event = id)} />
		{:else}
			<SubagentList subagents={rows.slice(2)} {now} title="Completed in this chat (3)" onopen={(id) => (event = id)} />
		{/if}
		<span class="text-small text-fg-muted">Opened: {event}</span>
	</div>
{:else if kind === "SubagentThread"}
	<div class="flex h-[420px] w-[360px] max-w-full flex-col overflow-hidden rounded-panel bg-surface">
		{#if threadState === "running"}
			<SubagentThread subagent={{ ...rows[0]!, prompt: "Find every place that calls useSelection in northport/atlas and list the files with line numbers.", background: true }} {steps} {now} {stepsOpen} onsteps={() => (stepsOpen = !stepsOpen)} onback={() => (event = "back")} onstop={() => (event = "stop")} />
		{:else}
			<SubagentThread subagent={{ ...rows[2]!, prompt: "Run `ls /etc | wc -l` and report the number.", summary: "104" }} steps={[{ id: "u1", kind: "run", label: "Ran ls /etc | wc -l", output: "104" }]} {now} stepsOpen={false} onsteps={() => {}} onback={() => (event = "back")}>
				{#snippet reply()}<ChatMessage role="assistant" html={"<p>There are <strong>104</strong> entries in <code>/etc</code>.</p>"} />{/snippet}
			</SubagentThread>
		{/if}
	</div>
{:else if kind === "QueuedMessages"}
	<div class="w-[420px] max-w-full">
		<QueuedMessages queued={queuedShown} onremovequeued={() => {}} onclearqueued={() => {}} onsteerqueued={() => {}} oneditqueued={() => {}} />
	</div>
{:else if kind === "SavePanel"}
	<div class="w-[340px] max-w-full self-start rounded-panel border border-line-strong bg-surface p-[12px] shadow-overlay">
		<SavePanel changes={changeList} message={saveMessage} {busy} blocked={blockedReason || undefined} oninput={(v) => (saveMessage = v)} onsave={() => (saveMessage = "")} />
	</div>
{:else if kind === "Sheet"}
	<div class="h-[320px] w-[390px] max-w-full overflow-hidden rounded-panel border border-line">
		<Sheet title={sheetTitle} inline onclose={() => {}}>
			<p class="m-0 p-4 text-body text-fg-muted">The conversation, and the composer at the bottom.</p>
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
