<script lang="ts">
	import type { Assertion, StepResult } from "@yard/shared/contract";
	import {
		AssertionEditor,
		BarChart,
		CronBlock,
		EnvironmentBlock,
		EnvVarList,
		FlowBlock,
		HistoryBars,
		InsightBlock,
		InsightCard,
		LineChart,
		PingUrl,
		RunTimeline,
		StepRow,
		TemplatedField,
		IncidentTimeline,
		PostmortemEditor,
		DraftReview,
		type DraftReviewData,
		type EnvVarItem,
		type HistoryBar,
		type PostmortemValue,
	} from "@yard/shared/ui";
	import type { DraftField, EvidenceItem } from "@yard/shared/contract";
	import Demo from "../Demo.svelte";

	const SUGGEST = [
		{ name: "env.HOST", hint: "shop.northport.dev" },
		{ name: "env.API_VERSION", hint: "v2" },
		{ name: "env.TEST_USER", hint: "monitor@northport.dev" },
		{ name: "env.TEST_PASSWORD", hint: "Secret" },
		{ name: "captures.token", hint: "from step 1" },
	];
	let url = $state("{{env.HOST}}/api/{{env.API_VERSION}}/checkout");
	let body = $state('{\n  "cartId": "{{captures.cart_id}}",\n  "payment": { "method": "test-card" }\n}');
	let assertions = $state<Assertion[]>([
		{ type: "status_code", expected: 200 },
		{ type: "response_time", maxMs: 2000 },
		{ type: "field_exists", path: "order.id" },
		{ type: "condition", left: "{{steps.1.body.items.length}}", operator: "gt", right: "0" },
	]);
	let selectedStep = $state(2);
	let vars = $state<EnvVarItem[]>([
		{ name: "HOST", secret: false, value: "shop.northport.dev" },
		{ name: "API_VERSION", secret: false, value: "v2" },
		{ name: "TEST_PASSWORD", secret: true, value: null },
	]);
	const setVar = (name: string, value: string | null, secret: boolean) => {
		const next = { name, secret, value: secret ? null : value };
		vars = vars.some((v) => v.name === name) ? vars.map((v) => (v.name === name ? next : v)) : [...vars, next];
	};

	const bars = (pattern: string): HistoryBar[] => [...pattern].map((c, i) => ({ tone: c === "x" ? "danger" : c === "?" ? "warn" : c === "-" ? "neutral" : "ok", label: `Run ${i + 1}` }));

	const RESULTS: StepResult[] = [
		{ index: 0, stepId: "s1", name: "Sign in", method: "POST", url: "https://shop.northport.dev/auth/login", status: "passed", statusCode: 200, responseTimeMs: 212, responseBody: null, responseHeaders: null, responseContentType: "application/json", assertionResults: [{ type: "status_code", expected: 200, actual: 200, passed: true }, { type: "field_exists", target: "token", actual: true, passed: true }], logOutput: [], error: null },
		{ index: 1, stepId: "s2", name: "Cart", method: "GET", url: "https://shop.northport.dev/cart", status: "passed", statusCode: 200, responseTimeMs: 98, responseBody: null, responseHeaders: null, responseContentType: "application/json", assertionResults: [{ type: "status_code", expected: 200, actual: 200, passed: true }], logOutput: [], error: null },
		{ index: 2, stepId: "s3", name: "Checkout", method: "POST", url: "https://shop.northport.dev/checkout", status: "failed", statusCode: 502, responseTimeMs: 1104, responseBody: null, responseHeaders: null, responseContentType: "application/json", assertionResults: [{ type: "status_code", expected: 200, actual: 502, passed: false }, { type: "response_time", expected: 2000, actual: 1104, passed: true }, { type: "field_exists", target: "order.id", actual: false, passed: false }], logOutput: [], error: null, attempts: 3 },
		{ index: 3, stepId: "s4", name: "Delete the order", method: "DELETE", url: "https://shop.northport.dev/orders/", status: "skipped", statusCode: null, responseTimeMs: null, responseBody: null, responseHeaders: null, responseContentType: null, assertionResults: [], logOutput: [], error: null, skipReason: "previous_failure", isCleanup: true },
	];
	const DAYS = ["26 Sep", "27 Sep", "28 Sep", "29 Sep", "30 Sep", "1 Oct", "2 Oct", "3 Oct", "4 Oct", "5 Oct", "6 Oct", "7 Oct", "8 Oct", "9 Oct"];
	const REVENUE = [8200, 8900, 8600, 9900, 9500, 10400, 9800, 11200, 10600, 11900, 11300, 12400, 10200, 9100];
	const HOURS = Array.from({ length: 16 }, (_, i) => `${String(i).padStart(2, "0")}:00`);
	const FAILED = [3, 2, 2, 1, 2, 3, 2, 4, 3, 2, 3, 2, 3, 41, 52, 47];
	const envs = [
		{ value: "menv_production", label: "production" },
		{ value: "menv_staging", label: "staging" },
	];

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
	let draftSelected = $state<DraftField[]>(["summary"]);
</script>

<Demo name="StepRow" note="one step of a flow in the editor's list: its number, method and address, one quiet line, and how it went last time; the current one filled" column>
	<div class="flex w-full max-w-[320px] flex-col gap-2">
		<StepRow number={1} method="POST" target="/auth/login" summary="2 checks, captures token" status={{ label: "Passed", tone: "ok" }} selected={selectedStep === 1} onselect={() => (selectedStep = 1)} />
		<StepRow number={2} method="GET" target="/cart" summary="1 check" status={{ label: "Passed", tone: "ok" }} selected={selectedStep === 2} onselect={() => (selectedStep = 2)} />
		<StepRow number={3} method="POST" target="/checkout" summary="3 checks, retries twice" status={{ label: "Failed", tone: "danger" }} time="1.1 s" selected={selectedStep === 3} onselect={() => (selectedStep = 3)} />
		<StepRow number={4} method="DELETE" target={"/orders/{{captures.order_id}}"} summary="Cleanup, always runs" selected={selectedStep === 4} onselect={() => (selectedStep = 4)} />
	</div>
</Demo>

<Demo name="TemplatedField" note="a step's address or body; typing two opening braces offers the environment's variables (a secret says so, never its value) and earlier captures" column>
	{#snippet children(theme)}
		<div class="flex w-full max-w-[560px] flex-col gap-3">
			<TemplatedField label="URL" value={url} suggestions={theme === "light" ? SUGGEST : []} oninput={(v) => (url = v)} />
			<TemplatedField label="Body" value={body} multiline rows={5} suggestions={theme === "light" ? SUGGEST : []} oninput={(v) => (body = v)} />
			<TemplatedField label="With an error" value={"{{env.HOTS}}/health"} error="HOTS is not a variable of production." />
		</div>
	{/snippet}
</Demo>

<Demo name="AssertionEditor" note="a step's checks: status code, response time, a field, a condition with its operator, a JSON schema; Add check, remove per row" column>
	<div class="w-full max-w-[680px]"><AssertionEditor {assertions} onchange={(next) => (assertions = next)} /></div>
	<div class="w-full max-w-[680px]"><AssertionEditor assertions={[]} onchange={() => {}} /></div>
</Demo>

<Demo name="RunTimeline" note="a run's steps in order: the status word, the request, code and time, the failed checks in words; a skipped cleanup step; steps still waiting while a run is under way" column>
	<div class="w-full max-w-[640px]"><RunTimeline steps={RESULTS} selected={2} /></div>
	<div class="w-full max-w-[640px]"><RunTimeline steps={RESULTS.slice(0, 1)} waiting={["Cart", "Checkout"]} /></div>
</Demo>

<Demo name="HistoryBars" note="the last runs or executions as bars in their status colour, each with its word in a tooltip; empty slots keep strips in a table aligned">
	<HistoryBars bars={bars("ooooooooooxxx")} label="Last runs" slots={16} />
	<HistoryBars bars={bars("ooo?oooo-ooo")} label="Last runs" slots={16} />
	<HistoryBars bars={[]} label="Last runs" slots={16} />
</Demo>

<Demo name="PingUrl" note="a cron monitor's ping URL with Copy, and snippets for curl, crontab, Node and Python; viewers see why there is none" column>
	<div class="w-full max-w-[480px]"><PingUrl url="https://api.useyard.app/v1/ping/k7Qx2mP9fT2" command="pg_dump shop | gzip > /backups/shop.gz" /></div>
	<div class="w-full max-w-[480px]"><PingUrl url={null} /></div>
</Demo>

<Demo name="EnvVarList" note="an environment's variables: values edited in place, secrets shown as set (Replace to change one), the add row" column>
	<div class="w-full max-w-[680px]"><EnvVarList {vars} editable label="production" onset={setVar} ondelete={(name) => (vars = vars.filter((v) => v.name !== name))} /></div>
	<div class="w-full max-w-[320px]"><EnvVarList {vars} label="production, read only" /></div>
</Demo>

<Demo name="LineChart" note="one line in the chart colour (several take the person colours in order, with a legend); a crosshair and the value under the pointer; a flagged point" column>
	<div class="w-full max-w-[560px]"><LineChart labels={DAYS} series={[{ name: "Revenue", values: REVENUE }]} label="Daily revenue, last 14 days" format={(v) => `€${v.toLocaleString()}`} marked={[12]} markedLabel="below the week before" /></div>
	<div class="w-full max-w-[560px]"><LineChart labels={DAYS} series={[{ name: "p50", values: REVENUE.map((v) => v / 40) }, { name: "p95", values: REVENUE.map((v) => v / 18) }]} label="Response time" format={(v) => `${Math.round(v)} ms`} /></div>
</Demo>

<Demo name="BarChart" note="a bar per hour or name, rounded at the data end; the bars the card is about in the chart colour, the rest grey; the value under the pointer" column>
	<div class="w-full max-w-[560px]"><BarChart labels={HOURS} values={FAILED} label="Failed checkouts by hour" highlight={[13, 14, 15]} /></div>
</Demo>

<Demo name="InsightCard" note="an answered question: a single number with its trend, a line, bars or a table; the query under a disclosure; the last refresh's error" column>
	<div class="grid w-full gap-4 md:grid-cols-2">
		<div class="rounded-panel border border-line p-4"><InsightCard title="Orders today" question="How many orders were placed today?" viz="stat" mapping={{ value: "orders" }} result={{ columns: ["orders"], rows: [{ orders: 1284 }], truncated: false, durationMs: 41 }} trend={[1190, 1320, 1402, 1250, 1388, 1410, 1284]} when="6 min ago" /></div>
		<div class="rounded-panel border border-line p-4"><InsightCard title="Revenue, last 14 days" question="Daily revenue in euros" viz="line" mapping={{ x: "day", y: ["revenue"] }} result={{ columns: ["day", "revenue"], rows: DAYS.map((day, i) => ({ day, revenue: REVENUE[i] })), truncated: false, durationMs: 88 }} /></div>
		<div class="rounded-panel border border-line p-4"><InsightCard title="Failed payments by method" question="Which payment methods failed most this week?" viz="table" mapping={{}} tag="New answer" sql={"select p.method, count(*) filter (where p.status = 'failed') as failed\nfrom payments p where p.created_at > now() - interval '7 days'\ngroup by 1 order by 2 desc"} result={{ columns: ["method", "failed", "share"], rows: [{ method: "Card", failed: 412, share: "6.8%" }, { method: "PayPal", failed: 38, share: "1.2%" }, { method: "SEPA debit", failed: 9, share: "0.4%" }], truncated: false, durationMs: 120 }} /></div>
		<div class="rounded-panel border border-line p-4"><InsightCard title="Slowest endpoints" viz="bar" mapping={{ x: "path", y: ["p95"] }} result={null} error="relation &quot;request_log&quot; does not exist" /></div>
	</div>
</Demo>

<Demo name="FlowBlock" note="a flow on the board: its steps as a pipeline with the last run's result per step, the failure in a sentence, the environment it runs in, Run now and Open editor; while loading; when its flow is gone" surface="canvas" column>
	<div class="grid w-full gap-4 lg:grid-cols-2">
		<div class="w-[460px] max-w-full">
			<FlowBlock
				name="Checkout journey"
				schedule="Every 5 min"
				status={{ label: "Failing", tone: "danger" }}
				lastRun="2 min ago, 1.4 s"
				environments={envs}
				environmentId="menv_production"
				canEdit
				steps={[
					{ method: "POST", target: "/auth/login", time: "212 ms", status: { label: "Passed", tone: "ok" } },
					{ method: "GET", target: "/cart", time: "98 ms", status: { label: "Passed", tone: "ok" } },
					{ method: "POST", target: "/checkout", time: "1.1 s", status: { label: "Failed", tone: "danger" } },
				]}
				failure="Expected status 200, got 502"
				history={bars("oooooooooooxxx")}
			/>
		</div>
		<div class="flex w-[460px] max-w-full flex-col gap-4">
			<FlowBlock name="Public API: list products" loading />
			<FlowBlock name="Flow" missing />
		</div>
	</div>
</Demo>

<Demo name="EnvironmentBlock" note="an environment on the board: variables edited in place, secrets as set or not; a connector from it to a flow block sets that flow's environment" surface="canvas">
	<div class="w-[330px]"><EnvironmentBlock name="production" isDefault detail="Used by 3 flows" {vars} canEdit onset={setVar} /></div>
	<div class="w-[330px]"><EnvironmentBlock name="staging" vars={vars.slice(0, 2)} /></div>
	<div class="w-[330px]"><EnvironmentBlock name="Environment" missing /></div>
</Demo>

<Demo name="CronBlock" note="a cron monitor on the board: status, schedule and grace, the last ping, the recent executions" surface="canvas">
	<div class="w-[300px]"><CronBlock name="Nightly database backup" status={{ label: "Healthy", tone: "ok" }} schedule="0 3 * * * Europe/Berlin, grace 15 min" lastPing="Last ping 2 h ago, took 4 min 12 s" history={bars("oooooooooooo?o")} summary="14 runs: 13 on time, 1 late" /></div>
	<div class="w-[300px]"><CronBlock name="Invoice export" status={{ label: "Late", tone: "warn" }} schedule="Every hour, grace 5 min" lastPing="Last ping 1 h 12 min ago" history={bars("ooooox")} /></div>
</Demo>

<Demo name="InsightBlock" note="an insight board on the board: its first card; empty; gone" surface="canvas">
	<div class="w-[300px]">
		<InsightBlock name="Shop health" detail="Refreshes hourly, 5 cards">
			<InsightCard title="Orders per day" viz="stat" mapping={{ value: "orders", label: "note" }} result={{ columns: ["orders", "note"], rows: [{ orders: 1284, note: "today, 9% below last week" }], truncated: false, durationMs: 30 }} trend={[1190, 1320, 1402, 1250, 1388, 1410, 1284]} compact />
		</InsightBlock>
	</div>
	<div class="w-[300px]"><InsightBlock name="Signups" detail="Refreshes daily" /></div>
	<div class="w-[300px]"><InsightBlock name="Insight" missing /></div>
</Demo>

<Demo name="IncidentTimeline" note="an incident's updates, newest first: the status word and time beside each update; none yet" column>
	<div class="w-full max-w-[720px]"><IncidentTimeline updates={UPDATES} /></div>
	<div class="w-full max-w-[720px]"><IncidentTimeline updates={[]} /></div>
</Demo>

<Demo name="PostmortemEditor" note="a postmortem's sections as text areas and its action items with owner, due date and done; read only for viewers" column>
	<div class="w-full max-w-[720px]"><PostmortemEditor value={postmortem} onchange={(next) => (postmortem = next)} /></div>
	<div class="w-full max-w-[720px]"><PostmortemEditor value={postmortem} disabled /></div>
</Demo>

<Demo name="DraftReview" note="an AI draft next to the evidence it was written from: each claim's numbers jump to its evidence, hypotheses apart, fields chosen to apply; writing; failed" column>
	<DraftReview draft={DRAFT} evidence={EVIDENCE} selected={draftSelected} canEdit onselect={(f) => (draftSelected = f)} />
	<DraftReview draft={{ ...DRAFT, id: "idrf_pending", kind: "brief", status: "pending", draft: null, dropped: 0, agent: null, model: null }} evidence={EVIDENCE.slice(0, 2)} selected={[]} />
	<DraftReview draft={{ ...DRAFT, id: "idrf_error", status: "error", draft: null, dropped: 0, error: "Connect an agent account (Claude Code) under Account → Agents to ask questions." }} evidence={[]} selected={[]} />
</Demo>
