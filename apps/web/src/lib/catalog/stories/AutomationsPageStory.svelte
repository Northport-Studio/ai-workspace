<script lang="ts">
	import type { AppDeployEntry, AppLogEntry, AutomationRun, AutomationSummary, HostedApp, RunnerTile } from "@yard/shared/contract";
	import AppPanel from "#lib/apps/AppPanel.svelte";
	import MoveDialog from "#lib/apps/MoveDialog.svelte";
	import type { AppLogView } from "#lib/apps/app-logs.svelte.ts";
	import AutomationInspector from "#lib/automations/AutomationInspector.svelte";
	import AutomationsList from "#lib/automations/AutomationsList.svelte";
	import { medianSeconds, runBars } from "#lib/automations/automations.svelte.ts";
	import MoveAutomationDialog from "#lib/automations/MoveAutomationDialog.svelte";
	import RunInputsForm from "#lib/automations/RunInputsForm.svelte";

	/* Fixtures for the Automations page (A57, A61) and a hosted app's panel, logs and move (A72). */
	let { kind = "AutomationsList", state = "mixed", view = "app" }: { kind?: string; state?: string; view?: string } = $props();

	const now = Date.parse("2026-12-30T12:00:00Z");
	const at = (min: number) => new Date(now + min * 60_000).toISOString();
	const noop = () => {};

	const auto = (slug: string, title: string, over: Partial<AutomationSummary>): AutomationSummary => ({
		id: `aut_${slug}`,
		indexed: true,
		problems: [],
		needs: [],
		lastError: null,
		madeBy: null,
		slug,
		title,
		kind: "workflow",
		enabled: true,
		triggers: [{ type: "manual" }],
		path: `.yard/automations/${slug}.flow`,
		bundleState: "written",
		legacy: {},
		health: null,
		nextRunAt: null,
		description: "",
		draft: false,
		steps: [],
		inputs: [],
		button: null,
		ownerId: "u1",
		runsOn: null,
		lastRunAt: at(-60 * 5),
		...over,
	});
	const RELEASE = auto("release-notes", "Release notes", {
		description: "Collects the merged PRs since the last tag, drafts the notes and asks before posting them to #releases.",
		triggers: [{ type: "tag", repo: "shed", pattern: "v*" }],
		steps: [
			{ id: "s1", name: "Merged PRs", type: "script" },
			{ id: "s2", name: "Draft notes", type: "agent" },
			{ id: "s3", name: "Approve", type: "approval" },
			{ id: "s4", name: "Post to #releases", type: "notify" },
		],
		inputs: [
			{ name: "since", label: "Since tag", type: "text", required: true, description: "Notes cover the PRs merged after this tag." },
			{ name: "tone", label: "Tone", type: "choice", required: false, options: ["plain", "playful"], default: "plain" },
			{ name: "dry", label: "Only draft", type: "bool", required: false },
		],
		button: { label: "Release notes", appliesTo: [], palette: true, agentTool: true },
		lastRunAt: at(-42),
	});
	const LIST: AutomationSummary[] = [
		RELEASE,
		auto("nightly-playtest", "Nightly playtest", { triggers: [{ type: "schedule", cron: "0 3 * * *", timezone: "UTC" }], nextRunAt: at(60 * 15), runsOn: "rnr_eu2", steps: [{ id: "a", name: "Build", type: "script" }, { id: "b", name: "Play", type: "agent" }], lastRunAt: at(-60 * 9) }),
		auto("api-answers", "API answers", { kind: "healthcheck", health: "up", triggers: [{ type: "schedule", every: "5m", timezone: "UTC" }], nextRunAt: at(3), lastRunAt: at(-2) }),
		auto("checkout", "Checkout flow", { kind: "healthcheck", health: "down", triggers: [{ type: "schedule", every: "15m", timezone: "UTC" }], nextRunAt: at(6), lastRunAt: at(-9) }),
		auto("orders-import", "Orders import", { kind: "heartbeat", health: "up", triggers: [{ type: "ping", schedule: "every 1h", timezone: "UTC", graceSeconds: 300 }], lastRunAt: at(-12) }),
		auto("triage", "Triage new issues", { triggers: [{ type: "event", on: ["item.created"] }], enabled: false, draft: true, lastRunAt: null }),
		auto("old-deploy", "Deploy staging", { legacy: { action: "deploy-staging" }, triggers: [{ type: "webhook" }], lastRunAt: at(-60 * 24 * 3) }),
	];
	const run = (i: number, status: AutomationRun["status"], secs: number): AutomationRun => ({
		id: `run_${i}`,
		automationId: RELEASE.id,
		status,
		health: null,
		test: i === 2,
		trigger: i % 3 === 0 ? "tag v1.4.0" : "manual",
		waitingFor: status === "waiting" ? "Approve" : null,
		error: status === "failed" ? "Post to #releases: channel not found" : null,
		steps: [],
		startedAt: at(-42 - i * 60 * 20),
		finishedAt: status === "running" || status === "waiting" ? null : at(-42 - i * 60 * 20 + secs / 60),
	});
	const RUNS: AutomationRun[] = [run(0, "waiting", 0), run(1, "passed", 74), run(2, "passed", 66), run(3, "failed", 31), run(4, "passed", 80), run(5, "passed", 71)];

	// Hosted app (A72)
	const RUNNERS: RunnerTile[] = [
		{ id: "mbp", name: "henrik-mbp", where: "local", online: true, hosting: true, apps: 1, cpuPercent: 64, diskPercent: 40, lastSeenAt: null },
		{ id: "eu2", name: "box-eu-2", where: "remote", online: true, hosting: true, apps: 3, cpuPercent: 38, diskPercent: 52, lastSeenAt: null },
		{ id: "us1", name: "box-us-1", where: "remote", online: true, hosting: true, apps: 1, cpuPercent: 22, diskPercent: 91, lastSeenAt: null },
		{ id: "gpu", name: "gpu-box", where: "remote", online: false, hosting: true, apps: 1, cpuPercent: null, diskPercent: null, lastSeenAt: "2026-12-30T08:14:00Z" },
	];
	const APP = $derived<HostedApp>({
		id: "hap_tide",
		projectId: "p1",
		projectKey: "SHED",
		projectName: "Shed",
		name: "tide",
		title: "Tide",
		subdomain: "tide",
		url: "https://tide.northport.run",
		access: "password",
		persistence: "keep",
		stopAfterDays: 7,
		runsOn: { id: "eu2", name: "box-eu-2", online: true },
		status: state === "crashing" ? "crashing" : "live",
		error: state === "crashing" ? "The app exited with code 1 three times in a minute." : null,
		uptime: { days: [], percent: 99.2 },
		updatedAt: at(-30),
	});
	const t = (min: number) => now + min * 60_000;
	const APP_LINES: AppLogEntry[] = [
		{ seq: 1, t: t(-31), stream: "system", text: "Fetching shed@4f2c1a9" },
		{ seq: 2, t: t(-31), stream: "build", text: "bun install --frozen-lockfile" },
		{ seq: 3, t: t(-30), stream: "build", text: "312 packages installed [2.41s]" },
		{ seq: 4, t: t(-30), stream: "system", text: "Starting tide on box-eu-2 (saves: /data/saves)" },
		{ seq: 5, t: t(-30), stream: "run", text: "Listening on http://0.0.0.0:3000" },
		{ seq: 6, t: t(-12), stream: "run", text: "GET /api/tides?port=bergen 200 41ms" },
		{ seq: 7, t: t(-3), stream: "run", text: "warn: cache miss for station 4021, fetching" },
	];
	const PROXY_LINES: AppLogEntry[] = [
		{ seq: 1, t: t(-14), stream: "proxy", text: "GET / → 200 · 12 ms" },
		{ seq: 2, t: t(-14), stream: "proxy", text: "GET /assets/app.js → 200 · 4 ms" },
		{ seq: 3, t: t(-12), stream: "proxy", text: "GET /api/tides → 200 · 43 ms" },
		{ seq: 4, t: t(-6), stream: "proxy", text: "POST /api/alerts → 401 · 3 ms" },
		{ seq: 5, t: t(-2), stream: "proxy", text: "GET /favicon.ico → 404 · 1 ms" },
	];
	const DEPLOYS: AppDeployEntry[] = [
		{ id: "adp_3", kind: "restart", status: "live", runnerName: "box-eu-2", sourceSha: "4f2c1a9", error: null, startedBy: "Henrik", startedAt: at(-31), finishedAt: at(-30) },
		{ id: "adp_2", kind: "move", status: "live", runnerName: "box-eu-2", sourceSha: "4f2c1a9", error: null, startedBy: "Henrik", startedAt: at(-60 * 26), finishedAt: at(-60 * 26 + 2) },
		{ id: "adp_1", kind: "deploy", status: "failed", runnerName: "henrik-mbp", sourceSha: "e01b7d2", error: "Port 3000 never answered", startedBy: "Ana", startedAt: at(-60 * 50), finishedAt: at(-60 * 50 + 3) },
	];
	const logView = $derived(view as AppLogView);
</script>

{#if kind === "AutomationsList"}
	<AutomationsList groups={[{ project: null, automations: LIST }]} selected={RELEASE.id} {now} loading={state === "loading"} onselect={noop} onrun={noop} ontoggle={noop} />
{:else if kind === "AutomationInspector"}
	<div style="width: 400px; height: 860px; display: flex">
		<AutomationInspector automation={RELEASE} runs={state === "no runs" ? [] : RUNS} bars={state === "no runs" ? [] : runBars(RUNS)} median={state === "no runs" ? null : medianSeconds(RUNS)} ownerName="Henrik" runnerName="the project's computer" filesHref="#" {now} onrun={noop} ontest={noop} ontoggle={noop} onmove={noop} onclose={noop} />
	</div>
{:else if kind === "RunInputsForm"}
	<RunInputsForm automation={RELEASE} values={{ since: state === "missing" ? "" : "v1.3.0", tone: "plain", dry: false }} test={true} error={state === "missing" ? "Fill in Since tag." : null} onvalue={noop} ontest={noop} onsubmit={noop} onclose={noop} />
{:else if kind === "MoveAutomationDialog"}
	<MoveAutomationDialog automation={RELEASE} runners={RUNNERS.map((r) => ({ id: r.id, name: r.name, online: r.online }))} value="eu2" onpick={noop} onmove={noop} onclose={noop} />
{:else if kind === "AppPanel"}
	<div style="width: 440px; height: 860px; display: flex">
		<AppPanel app={APP} view={logView} lines={logView === "proxy" ? PROXY_LINES : APP_LINES} deploys={DEPLOYS} online follow query="" canMove onview={noop} onfollow={noop} onquery={noop} ondownload={noop} onrestart={noop} onwake={noop} onstop={noop} onredeploy={noop} onmove={noop} onclose={noop} />
	</div>
{:else if kind === "AppMoveDialog"}
	<MoveDialog app={APP} runners={RUNNERS.filter((r) => r.id !== "eu2")} value="us1" onpick={noop} onmove={noop} onclose={noop} />
{/if}
