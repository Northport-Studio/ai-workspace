<script lang="ts">
	// W11, W42, W43, W44: a run's parts over demo data: the run card in a conversation, a tool call, the tests, why it
	// failed and its fixes, the step timeline, a move, the log, a Running row. What a host keeps is kept here.
	import {
		Button,
		DiagnosisAlert,
		RunLog,
		RunMoveLine,
		RunMenu,
		RunningRow,
		RunStepTimeline,
		TestSummary,
		ToolCallRow,
		TurnRunCard,
		agentMarkFor,
		type DiagnosisFix,
		type RunTimelineStep,
		type ToolCallKind,
		type TurnRunStatus,
		type TurnRunTool,
	} from "@yard/shared/ui";

	interface Props {
		kind: "TurnRunCard" | "RunMenu" | "ToolCallRow" | "TestSummary" | "DiagnosisAlert" | "RunStepTimeline" | "RunMoveLine" | "RunLog" | "RunningRow";
		status?: TurnRunStatus;
		tool?: ToolCallKind;
		failing?: boolean;
		cause?: "machine_offline" | "box_oom" | "usage_limit" | "fails_on_base" | "timeout";
		idle?: boolean;
		selected?: boolean;
		follow?: boolean;
	}

	let { kind, status = "done", tool = "edit", failing = false, cause = "machine_offline", idle = false, selected = false, follow = true }: Props = $props();

	let open = $state<string | null>(null); // ui-state: catalog demo, the step whose log is open
	let busy = $state<DiagnosisFix["kind"] | null>(null); // ui-state: catalog demo, the fix being applied
	let picked = $state(false); // ui-state: catalog demo, the Running row picked

	const agent = agentMarkFor("claude");

	const tools: TurnRunTool[] = [
		{ id: "t1", kind: "read", arg: "src/timetable/parse.ts", status: "done" },
		{ id: "t2", kind: "search", arg: "departureTime", status: "done" },
		{ id: "t3", kind: "edit", arg: "src/timetable/parse.ts", status: "done", added: 18, removed: 3 },
		{ id: "t4", kind: "fetch", arg: "https://ferries.example/timetable.csv", status: "done" },
		{ id: "t5", kind: "run", arg: "bun test src/timetable", status: "done" },
	];
	const cardTools = $derived<TurnRunTool[]>(status === "running" ? [...tools.slice(0, 4), { id: "t5", kind: "run", arg: "bun test src/timetable", status: "running" }] : status === "failed" ? [...tools.slice(0, 4), { id: "t5", kind: "run", arg: "bun test src/timetable", status: "failed" }] : tools);
	const cardTests = $derived(status === "running" ? null : status === "failed" ? { passed: 40, failed: 2, skipped: 1, command: "bun test src/timetable" } : { passed: 42, failed: 0, skipped: 1, command: "bun test src/timetable" });

	const steps: RunTimelineStep[] = [
		{ id: "s1", label: "Clone FERRY at main", kind: "step", status: "done", time: "4s" },
		{ id: "s2", label: "src/timetable/parse.ts", kind: "read", status: "done", time: "1s" },
		{ id: "s3", label: "src/timetable/parse.ts", kind: "edit", status: "done", time: "2s", added: 18, removed: 3 },
		{ id: "s4", label: "bun test src/timetable", kind: "run", status: "failed", time: "11s", detail: "40 passed · 2 failed", log: ["✓ parses a row", "✗ keeps the ferry's own time zone", "✗ skips a cancelled sailing", "40 pass, 2 fail"] },
		{ id: "s5", label: "Open a pull request", kind: "other", status: "skipped" },
	];

	const LOG = Array.from({ length: 400 }, (_, i) => (i % 37 === 0 ? `[${String(i).padStart(4, "0")}] warn: slow query (412 ms)` : `[${String(i).padStart(4, "0")}] GET /api/timetable 200 ${8 + (i % 13)} ms`));

	const TEXT: Record<NonNullable<Props["cause"]>, string> = {
		machine_offline: "gpu-box stopped answering 2 minutes into the run. Wake it, or run this again on alex-mbp.",
		box_oom: "The box hit its 4 GB memory limit while the tests ran. Retry on a machine with more memory.",
		usage_limit: "The agent's account reached its usage limit. It resets at 14:00.",
		fails_on_base: "The same 2 tests fail on main, so this change did not break them.",
		timeout: "The run passed its 30 minute limit while installing packages.",
	};
	const FIXES: Record<NonNullable<Props["cause"]>, DiagnosisFix[]> = {
		machine_offline: [{ kind: "wake", machineId: "m1" }, { kind: "retry_on", machineId: "m2" }],
		box_oom: [{ kind: "retry_on", machineId: "m2" }, { kind: "retry" }],
		usage_limit: [],
		fails_on_base: [],
		timeout: [{ kind: "retry" }],
	};
	const NAMES: Record<string, string> = { m1: "gpu-box", m2: "alex-mbp" };
</script>

{#if kind === "TurnRunCard"}
	<div class="w-[560px] max-w-full">
		<TurnRunCard {agent} title="Add the ferry timetable import" {status} sub={status === "running" ? "5 tool calls · +18 −3" : "5 tool calls · +18 −3 · 1 subagent"} tools={cardTools} tests={cardTests} subagents={status === "running" ? [] : [{ id: "a1", label: "Check the CSV columns", status: "done", time: "6 tools · 41 s" }]} error={status === "failed" ? "2 tests failed" : null} href="#" menu={{ onretry: () => {}, onchanges: () => {}, onlogs: () => {}, onelsewhere: () => {}, oncancel: () => {} }}>
			{#snippet actions()}
				<Button size="sm" variant="primary" icon="check">Approve diff</Button>
				<Button size="sm" variant="ghost" icon="message-square">Request changes</Button>
			{/snippet}
		</TurnRunCard>
	</div>
{:else if kind === "RunMenu"}
	<div class="flex items-center gap-2" data-story="run-menu">
		<span class="p-c2 p-sm">Add the ferry timetable import</span>
		<RunMenu {status} title="Add the ferry timetable import" open onretry={() => {}} onchanges={() => {}} onlogs={() => {}} onelsewhere={() => {}} onlocal={() => {}} oncancel={() => {}} />
	</div>
{:else if kind === "ToolCallRow"}
	<div class="w-[480px] max-w-full">
		<ToolCallRow kind={tool} arg={tool === "fetch" ? "https://ferries.example/timetable.csv" : tool === "run" ? "bun test src/timetable" : "src/timetable/parse.ts"} status={failing ? "failed" : "done"} added={tool === "edit" ? 18 : null} removed={tool === "edit" ? 3 : null} />
	</div>
{:else if kind === "TestSummary"}
	<div class="w-[480px] max-w-full">
		<TestSummary passed={failing ? 212 : 215} failed={failing ? 3 : 0} skipped={4} command="bun test" failures={failing ? [{ name: "keeps the ferry's own time zone", file: "src/timetable/parse.test.ts" }, { name: "skips a cancelled sailing", file: "src/timetable/parse.test.ts" }, { name: "rounds to the minute", file: "src/clock.test.ts" }] : []} />
	</div>
{:else if kind === "DiagnosisAlert"}
	<div class="w-[640px] max-w-full">
		<DiagnosisAlert run="FERRY Run #1204" {cause} text={TEXT[cause]} fixes={FIXES[cause]} machineName={(id) => (id ? (NAMES[id] ?? null) : null)} ranOn="m1" {busy} onfix={(f) => (busy = busy === f.kind ? null : f.kind)} onexplain={() => {}} ondismiss={() => {}} href="#" />
	</div>
{:else if kind === "RunStepTimeline"}
	<div class="w-[640px] max-w-full">
		<RunStepTimeline {steps} {open} onopen={(id) => (open = id)} />
	</div>
{:else if kind === "RunMoveLine"}
	<div class="w-[480px] max-w-full">
		<RunMoveLine from="gpu-box" to="alex-mbp" state={failing ? "failed" : "done"} reason="machine offline" at="11:04" />
	</div>
{:else if kind === "RunLog"}
	<div class="w-[640px] max-w-full">
		<RunLog lines={LOG} total={1200} height="280px" {follow} label="Run #1204 log" />
	</div>
{:else}
	<div class="w-[480px] max-w-full">
		<RunningRow kind="server" title="bun run dev :5173" detail="Landing page · Studio Mac · up 12 min" project="SHED" {idle} selected={selected || picked} onselect={() => (picked = !picked)} onopen={() => {}} onstop={() => {}} />
		<RunningRow kind="database" title="postgres :5432" detail="Landing page · Studio Mac · up 2 h" project="SHED" idle onselect={() => {}} onstop={() => {}} />
	</div>
{/if}
