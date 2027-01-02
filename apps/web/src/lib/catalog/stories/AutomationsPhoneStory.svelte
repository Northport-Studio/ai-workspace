<script lang="ts">
	/*
	 * Automations on a phone (A66), 390 px wide: the list, the picked automation in a bottom sheet with its runs
	 * linking to their page, and a run's page (`RunDetail`) waiting for an approval, passed, or failed.
	 */
	import type { AutomationRun, AutomationSummary } from "@yard/shared/contract";
	import { BottomSheet } from "@yard/shared/ui";
	import AutomationInspector from "#lib/automations/AutomationInspector.svelte";
	import AutomationsList from "#lib/automations/AutomationsList.svelte";
	import { medianSeconds, runBars } from "#lib/automations/automations.svelte.ts";
	import RunDetail from "#lib/automations/RunDetail.svelte";
	import { runStepRows } from "#lib/automations/run-detail.svelte.ts";

	let { view = "list", state = "waiting" }: { view?: string; state?: string } = $props();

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
		lastRunAt: at(-42),
	});
	const LIST: AutomationSummary[] = [
		RELEASE,
		auto("nightly-playtest", "Nightly playtest", { triggers: [{ type: "schedule", cron: "0 3 * * *", timezone: "UTC" }], nextRunAt: at(60 * 15), lastRunAt: at(-60 * 9) }),
		auto("api-answers", "API answers", { kind: "healthcheck", health: "up", triggers: [{ type: "schedule", every: "5m", timezone: "UTC" }], nextRunAt: at(3), lastRunAt: at(-2) }),
		auto("checkout", "Checkout flow", { kind: "healthcheck", health: "down", triggers: [{ type: "schedule", every: "15m", timezone: "UTC" }], nextRunAt: at(6), lastRunAt: at(-9) }),
		auto("orders-import", "Orders import", { kind: "heartbeat", health: "up", triggers: [{ type: "ping", schedule: "every 1h", timezone: "UTC", graceSeconds: 300 }], lastRunAt: at(-12) }),
	];

	const STEPS: Record<string, AutomationRun["steps"]> = {
		waiting: [
			{ id: "s1", name: "Merged PRs", type: "script", status: "passed", durationMs: 2400, error: null },
			{ id: "s2", name: "Draft notes", type: "agent", status: "passed", durationMs: 48_000, error: null },
		],
		passed: [
			{ id: "s1", name: "Merged PRs", type: "script", status: "passed", durationMs: 2400, error: null },
			{ id: "s2", name: "Draft notes", type: "agent", status: "passed", durationMs: 48_000, error: null, health: "degraded" },
			{ id: "s3", name: "Approve", type: "approval", status: "passed", durationMs: 610_000, error: null },
			{ id: "s4", name: "Post to #releases", type: "notify", status: "passed", durationMs: 320, error: null },
		],
		failed: [
			{ id: "s1", name: "Merged PRs", type: "script", status: "passed", durationMs: 2100, error: null },
			{ id: "s2", name: "Draft notes", type: "agent", status: "passed", durationMs: 51_000, error: null },
			{ id: "s3", name: "Approve", type: "approval", status: "passed", durationMs: 90_000, error: null },
			{ id: "s4", name: "Post to #releases", type: "notify", status: "failed", durationMs: 410, error: "channel_not_found: #releases is archived" },
		],
	};
	const RUN = $derived<AutomationRun>({
		id: "arn_7f2c",
		automationId: RELEASE.id,
		status: state === "failed" ? "failed" : state === "passed" ? "passed" : "waiting",
		health: null,
		test: false,
		trigger: "tag v1.4.0",
		waitingFor: state === "waiting" ? "Henrik to approve the notes" : null,
		error: state === "failed" ? "Post to #releases failed" : null,
		steps: STEPS[state] ?? STEPS.waiting!,
		startedAt: at(-14),
		finishedAt: state === "waiting" ? null : at(-2),
	});
	const RUNS: AutomationRun[] = [runRow("arn_7f2c", "waiting", -14), runRow("arn_6e1b", "passed", -60 * 24), runRow("arn_5d0a", "failed", -60 * 48)];
	function runRow(id: string, status: AutomationRun["status"], min: number): AutomationRun {
		return { id, automationId: RELEASE.id, status, health: null, test: false, trigger: "tag v1.4.0", waitingFor: null, error: status === "failed" ? "Post to #releases failed" : null, steps: [], startedAt: at(min), finishedAt: status === "waiting" ? null : at(min + 2) };
	}
</script>

<div class="phone">
	{#if view === "run"}
		<div class="pad">
			<RunDetail run={RUN} title={RELEASE.title} steps={runStepRows(RUN, RELEASE.steps)} elapsed={state === "waiting" ? "14 min" : "12 min"} live={state === "waiting"} canResume={state === "waiting"} runnerName="box-eu-2" {now} onstop={noop} onresume={noop} />
		</div>
	{:else}
		<div class="pad">
			<AutomationsList groups={[{ project: null, automations: LIST }]} selected={view === "sheet" ? RELEASE.id : null} {now} compact onselect={noop} onrun={noop} ontoggle={noop} />
		</div>
		{#if view === "sheet"}
			<BottomSheet label={RELEASE.title} onclose={noop} inline autofocus={false} class="autos-sheet">
				<AutomationInspector automation={RELEASE} runs={RUNS} bars={runBars(RUNS)} median={medianSeconds(RUNS)} ownerName="Henrik" runnerName="box-eu-2" filesHref="#" {now} onrun={noop} ontest={noop} ontoggle={noop} onmove={noop} onclose={noop} runHref={(id) => `#${id}`} />
			</BottomSheet>
		{/if}
	{/if}
</div>

<style>
	.phone {
		position: relative;
		width: 390px;
		height: 844px;
		overflow: hidden;
		background: var(--bg);
	}
	.pad {
		padding: 12px;
		height: 100%;
		overflow: auto;
	}
	.phone :global(.autos-sheet .p-deploy) {
		background: transparent;
		width: auto;
		border: 0;
	}
</style>
