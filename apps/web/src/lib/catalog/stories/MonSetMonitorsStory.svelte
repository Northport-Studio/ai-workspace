<script lang="ts">
	import {
		BarChart,
		Button,
		ChangedFilesNotice,
		CronBlock,
		DraftFooter,
		DraftReview,
		EnvironmentBlock,
		EnvVarList,
		FlowBlock,
		HistoryBars,
		IncidentTimeline,
		InsightBlock,
		InsightCard,
		LineChart,
		MonitorRow,
		PostmortemEditor,
		StepRow,
		TemplatedField,
		type DraftReviewData,
		type EnvVarItem,
		type HistoryBar,
		type PostmortemValue,
	} from "@yard/shared/ui";
	import type { DraftField, EvidenceItem } from "@yard/shared/contract";

	// One wrapper for the monitors section: `kind` picks the component, the other args are its props.
	let { kind = "StepRow", ...a }: { kind?: string; [key: string]: any } = $props();

	const SUGGEST = [
		{ name: "env.HOST", hint: "shop.northport.dev" },
		{ name: "env.API_VERSION", hint: "v2" },
		{ name: "env.TEST_USER", hint: "monitor@northport.dev" },
		{ name: "env.TEST_PASSWORD", hint: "Secret" },
		{ name: "captures.token", hint: "from step 1" },
	];
	const tone = (t: string) => t as "ok" | "danger" | "warn" | "neutral";
	const bars = (pattern: string): HistoryBar[] => [...pattern].map((c, i) => ({ tone: c === "x" ? "danger" : c === "?" ? "warn" : c === "-" ? "neutral" : "ok", label: `Run ${i + 1}` }));

	let field = $state<string | null>(null);
	const fieldValue = $derived(field ?? (a.multiline ? '{\n  "cartId": "{{captures.cart_id}}",\n  "payment": { "method": "test-card" }\n}' : a.value));

	const DAYS = ["26 Sep", "27 Sep", "28 Sep", "29 Sep", "30 Sep", "1 Oct", "2 Oct", "3 Oct", "4 Oct", "5 Oct", "6 Oct", "7 Oct", "8 Oct", "9 Oct"];
	const REVENUE = [8200, 8900, 8600, 9900, 9500, 10400, 9800, 11200, 10600, 11900, 11300, 12400, 10200, 9100];
	const HOURS = Array.from({ length: 16 }, (_, i) => `${String(i).padStart(2, "0")}:00`);
	const FAILED = [3, 2, 2, 1, 2, 3, 2, 4, 3, 2, 3, 2, 3, 41, 52, 47];
	const envs = [
		{ value: "menv_production", label: "production" },
		{ value: "menv_staging", label: "staging" },
	];

	let vars = $state<EnvVarItem[]>([
		{ name: "HOST", secret: false, value: "shop.northport.dev" },
		{ name: "API_VERSION", secret: false, value: "v2" },
		{ name: "TEST_PASSWORD", secret: true, value: null },
		{ name: "API_KEY", secret: true, value: null, set: false },
	]);
	const setVar = (name: string, value: string | null, secret: boolean) => {
		const next = { name, secret, value: secret ? null : value };
		vars = vars.some((v) => v.name === name) ? vars.map((v) => (v.name === name ? next : v)) : [...vars, next];
	};
	const delVar = (name: string) => (vars = vars.filter((v) => v.name !== name));

	const UPDATES = [
		{ id: "u3", status: "resolved" as const, body: "Payments go through again. We are watching the error rate for the next hour.", createdAt: "2026-10-09T14:52:00Z" },
		{ id: "u2", status: "identified" as const, body: "The payment provider's proxy answers 502 for about one request in three.\n\nWe moved checkout to the fallback route.", createdAt: "2026-10-09T14:21:00Z" },
		{ id: "u1", status: "investigating" as const, body: "Checkout fails for some customers. We are looking into it.", createdAt: "2026-10-09T14:05:00Z" },
	];
	let postmortem = $state<PostmortemValue>({
		summary: "For 47 minutes about a third of checkouts failed with a gateway error.",
		impact: null,
		rootCause: "The payment proxy ran out of connections after a deploy halved its pool.",
		contributingFactors: null,
		resolution: null,
		lessons: null,
		actionItems: [
			{ title: "Alert on the proxy's connection pool", owner: "Mira", dueDate: "2026-10-20", done: false },
			{ title: "Roll back pool size", owner: "Jon", dueDate: null, done: true },
		],
	});
	const EVIDENCE: EvidenceItem[] = [
		{ id: "ev1", sourceType: "incident", sourceId: "inc_1", occurredAt: "2026-10-09T14:05:00Z", title: "Incident opened: Checkout failures", detail: { status: "investigating", impact: "major" } },
		{ id: "ev2", sourceType: "flow_run", sourceId: "frun_1", occurredAt: "2026-10-09T14:03:12Z", title: "Checkout journey run failed", detail: { status: "failed", failedStep: 2, responseTimeMs: 1104 } },
		{ id: "ev3", sourceType: "alert", sourceId: "malr_1", occurredAt: "2026-10-09T14:04:00Z", title: "Alert: Checkout journey failing", detail: { event: "failing", message: "Expected status 200, got 502" } },
		{ id: "ev4", sourceType: "recovery", sourceId: "inc_1", occurredAt: "2026-10-09T14:52:00Z", title: "Incident resolved", detail: {} },
	];
	const DRAFT: DraftReviewData = {
		id: "idrf_demo",
		kind: "postmortem",
		status: "ready",
		dropped: 1,
		error: null,
		agent: "claude",
		model: "sonnet",
		createdAt: "2026-10-09T15:10:00Z",
		draft: {
			observations: [
				{ text: "The checkout journey started failing at 14:03 with a 502 from the checkout step.", citations: ["ev2", "ev3"] },
				{ text: "It recovered at 14:52.", citations: ["ev4"] },
			],
			hypotheses: [{ text: "The payment proxy rejected connections.", citations: ["ev3"] }],
			summary: "Checkout failed for 49 minutes because the payment proxy answered 502.",
			rootCause: "Not established by the evidence; the proxy's errors point at its connection pool.",
			actionItems: [{ title: "Alert on proxy 5xx rate", owner: null, dueDate: null, done: false }],
		},
	};
	const draft = $derived<DraftReviewData>(
		a.status === "pending"
			? { ...DRAFT, id: "idrf_pending", kind: "brief", status: "pending", draft: null, dropped: 0, agent: null, model: null }
			: a.status === "error"
				? { ...DRAFT, id: "idrf_error", status: "error", draft: null, dropped: 0, error: "Connect an agent account (Claude Code) under Account → Agents to ask questions." }
				: DRAFT,
	);
	let draftSelected = $state<DraftField[]>(["summary"]);

	let stripPicked = $state<number | undefined>(undefined);
	const CHANGED = [
		{ id: "c1", path: "apps/api/src/routes/status.ts", repo: "northport/atlas", author: "Sam", when: "2 days ago", sha: "4f2a91c", commitUrl: "https://github.com/northport/atlas/commit/4f2a91c" },
		{ id: "c2", path: "apps/api/openapi.json", repo: "northport/atlas", author: "Sam", when: "2 days ago", sha: "4f2a91c", commitUrl: "https://github.com/northport/atlas/commit/4f2a91c" },
	];
	const noop = () => {};
	const insightSql = "select p.method, count(*) filter (where p.status = 'failed') as failed\nfrom payments p where p.created_at > now() - interval '7 days'\ngroup by 1 order by 2 desc";
	const stepStatus = $derived(a.result === "none" ? undefined : { label: a.result === "failed" ? "Failed" : a.result === "skipped" ? "Not run" : "Passed", tone: tone(a.result === "failed" ? "danger" : a.result === "skipped" ? "neutral" : "ok") });
	const lineStatus = $derived({ label: a.result === "failed" ? "Expected 201, got 500" : a.result === "skipped" ? "Not run" : "200", tone: tone(a.result === "failed" ? "danger" : a.result === "skipped" ? "neutral" : "ok") });
</script>

{#if kind === "StepRow"}
	{#if a.variant === "result"}
		<div role="list" class="flex w-full max-w-[720px] flex-col rounded-(--r-3) border border-line bg-(--panel)">
			<StepRow variant="result" number={a.number} method={a.method} target={a.target} status={lineStatus} time={a.time || undefined} />
		</div>
	{:else if a.variant === "line"}
		<div role="list" class="flex w-full max-w-[560px] flex-col rounded-(--r-2) bg-bg-subtle px-4 py-3">
			<StepRow variant="line" number={a.number} method={a.method} target={a.target} status={lineStatus} />
		</div>
	{:else}
		<div class="flex w-full max-w-[320px] flex-col gap-2">
			<StepRow number={a.number} method={a.method} target={a.target} summary={a.summary} status={stepStatus} time={a.time || undefined} selected={a.selected} onselect={noop} />
		</div>
	{/if}
{:else if kind === "TemplatedField"}
	<div class="w-full max-w-[560px]">
		<TemplatedField
			label={a.label}
			value={fieldValue}
			multiline={a.multiline}
			rows={a.multiline ? 5 : undefined}
			suggestions={a.suggestions ? SUGGEST : []}
			error={a.error || undefined}
			oninput={(v) => (field = v)}
		/>
	</div>
{:else if kind === "HistoryBars"}
	<div class="w-full max-w-[720px]"><HistoryBars variant={a.variant} bars={bars(a.pattern)} label={a.label} slots={a.slots} selected={a.variant === "strip" ? stripPicked : undefined} onselect={(i) => (stripPicked = i)} /></div>
{:else if kind === "EnvVarList"}
	<div class={a.panel ? "w-full max-w-[348px]" : "w-full max-w-[680px]"}>
		<EnvVarList {vars} panel={a.panel} editable={a.editable} label={a.label} needs={a.needs ? { API_KEY: "Needs you: 3 drafts read it" } : undefined} onset={setVar} ondelete={delVar} />
	</div>
{:else if kind === "LineChart"}
	<div class="w-full max-w-[560px]">
		{#if a.series === "two"}
			<LineChart labels={DAYS} series={[{ name: "p50", values: REVENUE.map((v) => v / 40) }, { name: "p95", values: REVENUE.map((v) => v / 18) }]} label={a.label} format={(v) => `${Math.round(v)} ms`} />
		{:else}
			<LineChart labels={DAYS} series={[{ name: "Revenue", values: REVENUE }]} label={a.label} format={(v) => `€${v.toLocaleString()}`} marked={a.marked ? [12] : undefined} markedLabel="below the week before" />
		{/if}
	</div>
{:else if kind === "BarChart"}
	<div class="w-full max-w-[560px]"><BarChart labels={HOURS} values={FAILED} label={a.label} highlight={a.highlight ? [13, 14, 15] : undefined} /></div>
{:else if kind === "InsightCard"}
	<div class="w-full max-w-[420px] rounded-(--r-3) border border-line p-4">
		{#if a.viz === "stat"}
			<InsightCard title={a.title} question="How many orders were placed today?" viz="stat" mapping={{ value: "orders" }} result={{ columns: ["orders"], rows: [{ orders: 1284 }], truncated: false, durationMs: 41 }} trend={[1190, 1320, 1402, 1250, 1388, 1410, 1284]} when="6 min ago" compact={a.compact} />
		{:else if a.viz === "line"}
			<InsightCard title={a.title} question="Daily revenue in euros" viz="line" mapping={{ x: "day", y: ["revenue"] }} result={{ columns: ["day", "revenue"], rows: DAYS.map((day, i) => ({ day, revenue: REVENUE[i] })), truncated: false, durationMs: 88 }} compact={a.compact} />
		{:else if a.viz === "table"}
			<InsightCard title={a.title} question="Which payment methods failed most this week?" viz="table" mapping={{}} tag={a.tag || undefined} sql={insightSql} result={{ columns: ["method", "failed", "share"], rows: [{ method: "Card", failed: 412, share: "6.8%" }, { method: "PayPal", failed: 38, share: "1.2%" }, { method: "SEPA debit", failed: 9, share: "0.4%" }], truncated: false, durationMs: 120 }} compact={a.compact} />
		{:else}
			<InsightCard title={a.title} viz="bar" mapping={{ x: "path", y: ["p95"] }} result={null} error={a.error || undefined} compact={a.compact} />
		{/if}
	</div>
{:else if kind === "FlowBlock"}
	{@const base = a.state}
	<div class={base === "draft needs values" || base === "draft ready" || base === "changed" ? "w-[300px] max-w-full" : "w-[460px] max-w-full"}>
		{#if base === "loading"}
			<FlowBlock name={a.name} loading />
		{:else if base === "missing"}
			<FlowBlock name={a.name} missing />
		{:else if base === "draft needs values"}
			<FlowBlock name={a.name} draft={{ summary: "3 steps, every 5 min. From openapi.json and 2 more files in 2 repositories.", missing: 2 }} canEdit={a.canEdit} ondraft={noop} />
		{:else if base === "draft ready"}
			<FlowBlock name={a.name} draft={{ summary: "1 step, every 1 min. From health.ts in atlas.", missing: 0 }} canEdit={a.canEdit} onturnon={noop} />
		{:else if base === "changed"}
			<FlowBlock name={a.name} schedule="Every 5 min" status={{ label: "Passing", tone: "ok" }} steps={[{ method: "GET", target: "/v1/status", time: "212 ms", status: { label: "Passed", tone: "ok" } }]} changed={2} canEdit={a.canEdit} onreview={noop} />
		{:else}
			<FlowBlock
				name={a.name}
				schedule="Every 5 min"
				status={{ label: "Failing", tone: "danger" }}
				lastRun="2 min ago, 1.4 s"
				environments={envs}
				environmentId="menv_production"
				canEdit={a.canEdit}
				steps={[
					{ method: "POST", target: "/auth/login", time: "212 ms", status: { label: "Passed", tone: "ok" } },
					{ method: "GET", target: "/cart", time: "98 ms", status: { label: "Passed", tone: "ok" } },
					{ method: "POST", target: "/checkout", time: "1.1 s", status: { label: "Failed", tone: "danger" } },
				]}
				failure="Expected status 200, got 502"
				history={bars("oooooooooooxxx")}
			/>
		{/if}
	</div>
{:else if kind === "DraftFooter"}
	<div class="w-[260px] rounded-(--r-3) border border-dashed border-line-strong bg-(--panel) p-3">
		<DraftFooter missing={a.missing} canEdit={a.canEdit} busy={a.busy} onturnon={noop} onopen={noop} />
	</div>
{:else if kind === "ChangedFilesNotice"}
	{#if a.variant === "page"}
		<div class="w-full max-w-[720px]">
			<ChangedFilesNotice count={a.count} variant="page" files={CHANGED.slice(0, a.count)} still={a.still ? "It still passes, so it may need no change." : undefined} canEdit={a.canEdit} busy={a.busy} onask={noop} onconfirm={noop} />
		</div>
	{:else if a.variant === "block"}
		<div class="w-[280px]"><ChangedFilesNotice count={a.count} variant="block" onreview={noop} /></div>
	{:else}
		<ChangedFilesNotice count={a.count} />
	{/if}
{:else if kind === "MonitorRow"}
	<div class="flex w-full max-w-[720px] flex-col divide-y divide-line overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
		{#if a.row === "tab"}
			<MonitorRow icon="layout-grid" name="Dev, tab Monitors" detail="2 flows, 1 cron monitor, 1 environment. 2 ready, 2 need values.">
				{#snippet actions()}<Button variant="secondary" size="sm">Open board</Button><Button variant="secondary" size="sm">Turn on 2</Button>{/snippet}
			</MonitorRow>
		{:else if a.row === "project"}
			<MonitorRow icon="git-branch" name="Monitors for atlas" detail="2 flows, 2 cron monitors, 2 environments. 4 ready, 2 need values.">
				{#snippet actions()}<Button variant="secondary" size="sm">Open project</Button><Button variant="secondary" size="sm">Merge 4</Button>{/snippet}
			</MonitorRow>
		{:else if a.row === "flow failing"}
			<MonitorRow kind="Flow" name="Webhook delivery" href="#" detail="Every 5 min, production, last run 2m ago, 1.4 s" bars={bars("ooooooooxx")} status={{ label: "Failing", tone: "danger" }}>
				{#snippet actions()}<Button variant="secondary" size="sm">Run now</Button>{/snippet}
			</MonitorRow>
		{:else if a.row === "flow changed"}
			<MonitorRow kind="Flow" name="Public status endpoint" href="#" detail="Every 5 min, production, last run 3m ago, 212 ms" changed={2} bars={bars("oooooooooo")} status={{ label: "Passing", tone: "ok" }}>
				{#snippet actions()}<Button variant="secondary" size="sm">Run now</Button>{/snippet}
			</MonitorRow>
		{:else if a.row === "cron waiting"}
			<MonitorRow kind="Cron" name="Invoice export" href="#" detail="Every hour, grace 5 min" note="Has not run yet" status={{ label: "Waiting for a ping", tone: "neutral" }} />
		{:else}
			<MonitorRow kind="Cron" name="Weekly digest" href="#" detail="0 8 * * 1, grace 10 min" note="Last ran Monday 08:00, 2 min" status={{ label: "Healthy", tone: "ok" }} />
		{/if}
	</div>
{:else if kind === "EnvironmentBlock"}
	<div class={a.state === "draft" ? "w-[300px]" : "w-[330px]"}>
		{#if a.state === "missing"}
			<EnvironmentBlock name="Environment" missing />
		{:else if a.state === "draft"}
			<EnvironmentBlock name={a.name} draft={{ summary: "4 variables. From production.env.example in atlas-infra.", missing: 2 }} canEdit={a.canEdit} ondraft={noop} />
		{:else if a.state === "read only"}
			<EnvironmentBlock name="staging" vars={vars.slice(0, 2)} />
		{:else}
			<EnvironmentBlock name={a.name} isDefault detail="Used by 3 flows" {vars} canEdit={a.canEdit} onset={setVar} />
		{/if}
	</div>
{:else if kind === "CronBlock"}
	<div class="w-[300px]">
		{#if a.state === "late"}
			<CronBlock name="Invoice export" status={{ label: "Late", tone: "warn" }} schedule="Every hour, grace 5 min" lastRun="Last ran today 09:00" history={bars("ooooox")} />
		{:else if a.state === "waiting"}
			<CronBlock name="Weekly digest" status={{ label: "Waiting for a ping", tone: "neutral" }} schedule="0 8 * * 1, grace 10 min" />
		{:else if a.state === "draft"}
			<CronBlock name="Nightly asset cleanup" draft={{ summary: "0 3 * * *, grace 10 min. From cleanup.ts in atlas.", missing: 0 }} canEdit={a.canEdit} onturnon={noop} />
		{:else if a.state === "changed"}
			<CronBlock name="Invoice export" status={{ label: "Healthy", tone: "ok" }} schedule="Every hour, grace 5 min" lastRun="Last ran today 09:00, 41 s" changed={1} onreview={noop} />
		{:else}
			<CronBlock name={a.name} status={{ label: "Healthy", tone: "ok" }} schedule="0 3 * * * Europe/Berlin, grace 15 min" lastRun="Last ran Monday 03:00, 4 min 12 s" history={bars("oooooooooooo?o")} summary="14 runs: 13 on time, 1 late" />
		{/if}
	</div>
{:else if kind === "InsightBlock"}
	<div class="w-[300px]">
		{#if a.state === "empty"}
			<InsightBlock name="Signups" detail="Refreshes daily" />
		{:else if a.state === "moved"}
			<InsightBlock name="Sales" moved="Sales" onopen={noop} />
		{:else if a.state === "gone"}
			<InsightBlock name="Insight" missing />
		{:else}
			<InsightBlock name={a.name} detail="Refreshes hourly, 5 cards">
				<InsightCard title="Orders per day" viz="stat" mapping={{ value: "orders", label: "note" }} result={{ columns: ["orders", "note"], rows: [{ orders: 1284, note: "today, 9% below last week" }], truncated: false, durationMs: 30 }} trend={[1190, 1320, 1402, 1250, 1388, 1410, 1284]} compact />
			</InsightBlock>
		{/if}
	</div>
{:else if kind === "IncidentTimeline"}
	<div class="w-full max-w-[720px]"><IncidentTimeline updates={a.empty ? [] : UPDATES} /></div>
{:else if kind === "PostmortemEditor"}
	<div class="w-full max-w-[720px]"><PostmortemEditor value={postmortem} disabled={a.disabled} onchange={(next) => (postmortem = next)} /></div>
{:else if kind === "DraftReview"}
	<DraftReview {draft} evidence={a.status === "error" ? [] : EVIDENCE} selected={a.status === "ready" ? draftSelected : []} canEdit={a.canEdit} onselect={(f) => (draftSelected = f)} />
{/if}
