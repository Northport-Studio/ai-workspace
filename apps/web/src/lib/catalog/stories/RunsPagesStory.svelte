<script lang="ts">
	// The Runs pages on fake data (W42, W43, W44): the overview with a failed run's diagnosis and its fix, a run's page,
	// and Runs › Running. The demo systems are made here from fakes, as each page makes them from the API.
	import type { components } from "@yard/shared/client";
	import type { MachineRow, Project, Run, RunDetail, RunKpis, RunStatus, WorkspaceApps } from "@yard/shared/contract";
	import { insertIntoDoc } from "#lib/library/insert-into-doc.svelte.ts";
	import RunDetailView from "#lib/runs/RunDetailView.svelte";
	import RunningPanel from "#lib/runs/RunningPanel.svelte";
	import RunsOverviewView from "#lib/runs/RunsOverviewView.svelte";
	import type { RunApi, RunsApi } from "#lib/runs/runs-api.ts";
	import type { RunningApi } from "#lib/runs/running-api.ts";
	import { RunningView } from "#lib/runs/running.svelte.ts";
	import { RunPage } from "#lib/runs/run.svelte.ts";
	import { RunsOverview } from "#lib/runs/runs.svelte.ts";

	interface Props {
		view?: "overview" | "detail" | "running";
		phone?: boolean;
		/** The run page's tab (`artifacts` shows Download). */
		runTab?: "steps" | "log" | "artifacts";
		/** The run page's "Insert into a doc" with its picker of the project's docs open. */
		docPicker?: boolean;
	}
	let { view = "overview", phone = false, runTab = "steps", docPicker = false }: Props = $props();

	// "Insert into a doc" on fake docs: no doc opened last, so it offers the project's docs.
	const insert = insertIntoDoc({
		target: () => ({ projectId: "p1", ref: { kind: "object", target: "obj_run1207", title: "FERRY Run #1207: Keep the ferry's own time zone" } }),
		open: () => {},
		toast: () => {},
		io: {
			docs: async () => [
				{ id: "doc_1", title: "Ferry release notes" },
				{ id: "doc_2", title: "Incident log" },
				{ id: "doc_3", title: "Time zones spec" },
			],
			lastDoc: () => null,
			place: async () => "placed",
		},
	});
	$effect(() => {
		if (docPicker) void insert.start();
	});

	const NOW = new Date("2026-12-30T12:00:00Z");
	const ago = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();
	const base = { sourceTable: "chat_turn", sourceId: "trn_1", itemId: null, chatId: null, about: null, agentAccountId: "agt_1", agentProvider: "claude", startedBy: "Mia Lund", machineId: "m_1", location: "remote", queuedAt: null, costCents: 42, tokensIn: 120_000, tokensOut: 9_000, endedAt: null, testsPassed: null, testsFailed: null, diagnosis: null } as const;
	const run = (id: string, number: number, title: string, over: Partial<Run> = {}): Run => ({ ...base, id, number, kind: "agent", projectId: "p1", title, status: "succeeded", startedAt: ago(number), durationMs: 184_000, ...over }) as Run;
	const RUNS: Run[] = [
		run("r1", 1207, "Keep the ferry's own time zone", { status: "failed", testsPassed: 40, testsFailed: 2, diagnosis: { cause: "box_oom", text: "The box ran out of memory during `bun test` (exit 137). The tests themselves did not fail.", fixes: [{ kind: "retry_on", machineId: "m_2" }, { kind: "retry" }] } }),
		run("r2", 1206, "Bulk select in the users table", { testsPassed: 18, testsFailed: 0 }),
		run("r3", 1205, "Deploy docs", { kind: "deploy", durationMs: 61_000 }),
		run("r4", 1204, "Nightly tests", { kind: "test", testsPassed: 512, testsFailed: 0, durationMs: 402_000 }),
		run("r5", 1203, "Fix the login redirect", { status: "running", durationMs: null }),
	];
	// Three quiet days (24–26) for the chart's "No runs" note.
	const quiet = (i: number) => i >= 24 && i <= 26;
	const series = Array.from({ length: 30 }, (_, i) => ({ day: new Date(NOW.getTime() - (29 - i) * 86_400_000).toISOString().slice(0, 10), runs: quiet(i) ? 0 : 6 + ((i * 7) % 9), failed: quiet(i) ? 0 : i % 6 === 0 ? 2 : i % 4 === 0 ? 1 : 0 }));
	const machine = (id: string, name: string, kind: MachineRow["kind"], online: boolean, region: string | null): MachineRow =>
		({ id, name, kind, scope: kind === "computer" ? "personal" : "org", owner: kind === "computer" ? { id: "u1", name: "Mia Lund" } : null, online, status: online ? "online" : "offline", primary: false, mode: "full", disk: { totalBytes: 100, freeBytes: 40 }, keepProjectIds: [], region, version: null, lastSeenAt: null, canManage: true }) as unknown as MachineRow;
	const MACHINES = [machine("m_0", "mia-mbp", "computer", true, null), machine("m_1", "box-eu-1", "box", true, "Frankfurt"), machine("m_2", "gpu-box", "box", false, "Oslo")];
	let where = $state<string | null>(null); // ui-state: the story's Runs on
	let status = $state<RunStatus | null>(null); // ui-state: the story's + Filter
	const kpis: RunKpis = {
		since: series[0]!.day,
		until: series.at(-1)!.day,
		current: { total: 241, succeeded: 222, failed: 19, successRate: 0.92, medianDurationMs: 171_000, costCents: 4_210 },
		previous: { total: 214, succeeded: 190, failed: 24, successRate: 0.89, medianDurationMs: 190_000, costCents: 3_980 },
		series,
		kinds: (["agent", "deploy", "test"] as const).map((kind, i) => ({
			kind,
			current: { total: [180, 21, 40][i]!, succeeded: [166, 20, 36][i]!, failed: [14, 1, 4][i]!, successRate: [0.92, 0.95, 0.9][i]!, medianDurationMs: 171_000, costCents: 0 },
			previous: { total: [160, 19, 35][i]!, succeeded: [140, 18, 32][i]!, failed: [20, 1, 3][i]!, successRate: [0.88, 0.95, 0.91][i]!, medianDurationMs: 190_000, costCents: 0 },
			series: series.map((d) => ({ ...d, runs: Math.round(d.runs * [0.75, 0.1, 0.15][i]!), failed: i === 0 ? d.failed : 0 })),
		})),
	};
	const runsApi: RunsApi = {
		runs: async () => ({ runs: RUNS, nextBefore: null }),
		kpis: async () => kpis,
		machines: async () => MACHINES,
		views: async () => [],
		saveView: async (_org, body) => ({ id: "v1", ...body }) as never,
		exportUrl: () => "#",
		load: async (_org, m) => (m.id === "m_0" ? { cpu: 64, mem: 71 } : { cpu: 38, mem: 52 }),
		minutes: async () => ({ period: "2026-12", minutes: 212, boxMinutes: 0, included: 600 }),
	};
	const detail: RunDetail = {
		run: RUNS[0]!,
		chatId: "cht_1",
		containerId: "ctr_1",
		objectId: null,
		machineName: "box-eu-1",
		command: null,
		steps: [
			{ id: "s1", label: "Clone FERRY at main", kind: "step", status: "done", startedAt: ago(9), durationMs: 4_000, detail: null, added: null, removed: null, log: [] },
			{ id: "s2", label: "Read parse.ts", kind: "read", status: "done", startedAt: ago(8), durationMs: 900, detail: "src/timetable/parse.ts", added: null, removed: null, log: [] },
			{ id: "s3", label: "Edited parse.ts", kind: "edit", status: "done", startedAt: ago(8), durationMs: 2_100, detail: "src/timetable/parse.ts", added: 18, removed: 3, log: [] },
			{ id: "s4", label: "Ran bun test src/timetable", kind: "run", status: "failed", startedAt: ago(7), durationMs: 11_000, detail: "exit 137 · out of memory", added: null, removed: null, log: ["✓ parses a row", "✓ keeps the ferry's own time zone", "Killed (out of memory)"] },
			{ id: "s5", label: "Open a pull request", kind: "other", status: "skipped", startedAt: null, durationMs: null, detail: null, added: null, removed: null, log: [] },
		],
		log: { lines: ["$ bun test src/timetable", " 40 pass", "Killed", "exit 137"], total: 4 },
		artifacts: [{ path: ".yard/screenshots/timetable-after.png", size: 182_000, kind: "screenshot" }, { path: "recordings/timetable.webm", size: 2_400_000, kind: "recording" }, { path: "reports/junit.xml", size: 14_200, kind: "file" }],
		failures: [],
		moves: [{ id: "mv1", fromName: "box-eu-1", toName: "box-eu-2", state: "proposed", reason: "box-eu-1 has 4 GB; the tests need 6", at: ago(5) }],
	};
	const runApi: RunApi = { artifactUrl: (id, path, download) => `#/v1/runs/${id}/artifact?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`, detail: async () => detail, fix: async (_id, body) => ({ kind: body.kind, message: "Sent again on box-eu-2.", chatId: "cht_1", remoteRunId: null }) };

	type Container = components["schemas"]["Container"];
	const proj = (id: string, name: string): Project => ({ id, orgId: "org_1", slug: id, name, key: name.toUpperCase().slice(0, 4), colour: "blue", itemSeq: 1, migrationState: "live", createdAt: ago(1000) }) as Project;
	const container = (id: string, title: string, port: number, minutes: number): Container =>
		({ id, slug: id, title, chatId: `cht_${id}`, closedAt: null, activity: null, background: [{ id: `bg_${id}`, pid: 1, command: port === 5173 ? "bun run dev" : "bun run start", startedAt: ago(minutes), state: "running", turnId: "t", ports: [port] }] }) as unknown as Container;
	const apps = (name: string): WorkspaceApps =>
		({ apps: [{ repo: "web", name, spec: { kind: "web" }, instance: { id: `h_${name}`, state: "running", urls: [{ port: "web", url: `https://${name}.yrd.sh`, visibility: "team", kind: "edge" }], sourceSha: null, runnerId: null, startedBy: "Sam", error: null, updatedAt: ago(30) } }], previews: [], runsOn: { name: "box-eu-1" } }) as unknown as WorkspaceApps;
	const runningApi: RunningApi = {
		containers: async (p) => (p === "p1" ? [container("c1", "Keep the ferry's time zone", 5173, 12), container("c2", "Bulk select", 3000, 300)] : [container("c3", "Docs search", 4321, 45)]),
		apps: async (p) => apps(p === "p1" ? "ferry" : "docs"),
		machines: async () => [],
		logs: async () => [{ seq: 1, t: NOW.getTime(), stream: "run", text: "listening on :5173" }] as never,
		stop: async () => {},
		restart: async () => {},
		signedUrl: async (id, port) => `https://preview/${id}/${port}`,
	};

	const overview = new RunsOverview(runsApi, () => ({ org: "org_1", project: null, days: 30, kinds: [], where, status, admin: true }), () => NOW);
	const page = new RunPage(runApi, () => "r1");
	const running = new RunningView(runningApi, () => ({ org: "org_1", projects: [proj("p1", "Ferry"), proj("p2", "Docs")], canEdit: true }));
	void overview.load();
	void page.load();
	$effect(() => page.show(runTab));
	void running.load();
	const projects = new Map([["p1", "FERRY"]]);
</script>

<div class="frame" class:phone data-runs-pages-story={view}>
	{#if view === "overview"}
		<RunsOverviewView
			{overview}
			days={30}
			kinds={[]}
			mode="chart"
			{projects}
			pins={[]}
			machinesHref="#"
			{phone}
			now={NOW}
			onrange={() => {}}
			onkinds={() => {}}
			{where}
			onwhere={(w) => (where = w)}
			{status}
			onstatus={(s) => (status = s)}
			onmode={() => {}}
			onview={() => {}}
			runHref={() => "#"}
			onfix={() => {}}
			fixBusy={() => null}
			onexplain={() => {}}
			onsummarise={() => {}}
		/>
	{:else if view === "detail"}
		<RunDetailView {page} label="FERRY Run #1207" {phone} chatHref="#" projectHref="#" backHref="#" onfix={() => {}} onask={() => {}} {insert} />
	{:else}
		<RunningPanel view={running} {phone} machinesHref="#" onopen={() => {}} onask={() => {}} />
	{/if}
</div>

<style>
	.frame {
		min-height: 100%;
	}
	.frame.phone {
		max-width: 390px;
	}
</style>
