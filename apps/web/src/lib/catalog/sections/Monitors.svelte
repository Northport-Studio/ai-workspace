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
		Button,
		ChangedFilesNotice,
		DraftFooter,
		DraftMonitorsForm,
		DraftsLine,
		LinkedFiles,
		MonitorOutputs,
		MonitorRow,
		CheckRow,
		NeedsYou,
		type DraftKind,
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
	let checkOpen = $state(true);
	let panelVars = $state<EnvVarItem[]>([
		{ name: "HOST", secret: false, value: "https://api.northport.dev" },
		{ name: "EMAIL", secret: false, value: "monitor@northport.dev" },
		{ name: "PASSWORD", secret: true, value: null },
		{ name: "API_KEY", secret: true, value: null, set: false },
	]);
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

	// Drafts, the workspace merge and linked files.
	let draftNote = $state("nothing yet");
	let draftRepos = $state.raw<ReadonlySet<string>>(new Set(["atlas", "infra"]));
	let draftKinds = $state.raw<ReadonlySet<DraftKind>>(new Set(["flow", "cron", "environment"]));
	let draftTab = $state("monitors");
	let draftLine = $state("");
	let needValues = $state<Record<string, string>>({});
	let needSecret = $state<Record<string, boolean>>({});
	let outputsPicked = $state.raw<ReadonlySet<string>>(new Set(["o1", "o2"]));
	let outputsTab = $state("monitors");
	const TABS = [
		{ value: "monitors", label: "Dev, tab Monitors" },
		{ value: "context", label: "Dev, tab Context" },
		{ value: "stats", label: "Stats, tab Overview" },
	];
	const CHANGED = [
		{ id: "c1", path: "apps/api/src/routes/status.ts", repo: "northport/atlas", author: "Sam", when: "2 days ago", sha: "4f2a91c", commitUrl: "https://github.com/northport/atlas/commit/4f2a91c" },
		{ id: "c2", path: "apps/api/openapi.json", repo: "northport/atlas", author: "Sam", when: "2 days ago", sha: "4f2a91c", commitUrl: "https://github.com/northport/atlas/commit/4f2a91c" },
	];
	const LINKED = [
		{ id: "l1", path: "apps/api/src/routes/status.ts", repo: "northport/atlas", changed: true, by: "by Sam in 4f2a91c", when: "2 days ago", commitUrl: "https://github.com/northport/atlas/commit/4f2a91c" },
		{ id: "l2", path: "apps/api/openapi.json", repo: "northport/atlas", changed: true, by: "by Sam in 4f2a91c", when: "2 days ago", commitUrl: "https://github.com/northport/atlas/commit/4f2a91c" },
		{ id: "l3", path: "deploy/production.env.example", repo: "northport/atlas-infra", changed: false },
		{ id: "l4", path: "jobs/cleanup.ts", repo: "northport/atlas", changed: true, gone: true, by: "by Hannah in 91be03d", when: "yesterday" },
	];
	const OUTPUTS = [
		{ id: "o1", kind: "Flow", name: "API health", files: "From health.ts in atlas", missing: 0 },
		{ id: "o2", kind: "Cron", name: "Nightly asset cleanup", files: "From cleanup.ts in atlas", missing: 0 },
		{ id: "o3", kind: "Flow", name: "Sign in and list assets", files: "From openapi.json and 2 more files in 2 repositories", missing: 2 },
		{ id: "o4", kind: "Environment", name: "production", files: "From production.env.example in atlas-infra", missing: 2 },
	];
</script>

<Demo name="StepRow" note="one step of a flow in the editor's list: its number, method and address, one quiet line, and how it went last time; the current one filled" column>
	<div class="flex w-full max-w-[320px] flex-col gap-2">
		<StepRow number={1} method="POST" target="/auth/login" summary="2 checks, captures token" status={{ label: "Passed", tone: "ok" }} selected={selectedStep === 1} onselect={() => (selectedStep = 1)} />
		<StepRow number={2} method="GET" target="/cart" summary="1 check" status={{ label: "Passed", tone: "ok" }} selected={selectedStep === 2} onselect={() => (selectedStep = 2)} />
		<StepRow number={3} method="POST" target="/checkout" summary="3 checks, retries twice" status={{ label: "Failed", tone: "danger" }} time="1.1 s" selected={selectedStep === 3} onselect={() => (selectedStep = 3)} />
		<StepRow number={4} method="DELETE" target={"/orders/{{captures.order_id}}"} summary="Cleanup, always runs" selected={selectedStep === 4} onselect={() => (selectedStep = 4)} />
	</div>
	<!-- As lines: what each step of the last run answered, under a failing check on the Monitors page. -->
	<div role="list" class="flex w-full max-w-[560px] flex-col rounded-control bg-bg-subtle px-4 py-3" data-capture="step-lines">
		<StepRow variant="line" number={1} method="POST" target={"{{env.HOST}}/auth/login"} status={{ label: "200", tone: "ok" }} />
		<StepRow variant="line" number={2} method="GET" target={"{{env.HOST}}/me"} status={{ label: "200", tone: "ok" }} />
		<StepRow variant="line" number={3} method="POST" target={"{{env.HOST}}/workspaces"} status={{ label: "Expected 201, got 500", tone: "danger" }} />
		<StepRow variant="line" number={4} method="DELETE" target={"{{env.HOST}}/workspaces/{{steps.2.body.id}}"} status={{ label: "Not run", tone: "neutral" }} />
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
	<!-- The environment editor's column: a set secret, one a draft still needs, and "Add a variable". -->
	<div class="w-full max-w-[348px]" data-capture="env-panel">
		<EnvVarList
			vars={panelVars}
			panel
			editable
			label="production"
			needs={{ API_KEY: "Needs you: 3 drafts read it" }}
			onset={(name, value, secret) => {
				const next = { name, secret, value: secret ? null : value };
				panelVars = panelVars.some((v) => v.name === name) ? panelVars.map((v) => (v.name === name ? next : v)) : [...panelVars, next];
			}}
			ondelete={(name) => (panelVars = panelVars.filter((v) => v.name !== name))}
		/>
	</div>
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

<Demo name="FlowBlock" note="a flow on the board: its steps as a pipeline with the last run's result per step, the failure in a sentence, the environment it runs in, Run now and Open; while loading; when its flow is gone; a draft (dashed, the word Draft, where it came from, Needs 2 values with Open, or Ready with Turn on); a running one whose linked files changed" surface="canvas" column>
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
		<div class="w-[300px] max-w-full" data-capture="draft-flow-needs"><FlowBlock name="Sign in and list assets" draft={{ summary: "3 steps, every 5 min. From openapi.json and 2 more files in 2 repositories.", missing: 2 }} canEdit ondraft={() => (draftNote = "open the draft")} /></div>
		<div class="flex w-[300px] max-w-full flex-col gap-4">
			<FlowBlock name="API health" draft={{ summary: "1 step, every 1 min. From health.ts in atlas.", missing: 0 }} canEdit onturnon={() => (draftNote = "turn on")} />
			<FlowBlock name="Public status endpoint" schedule="Every 5 min" status={{ label: "Passing", tone: "ok" }} steps={[{ method: "GET", target: "/v1/status", time: "212 ms", status: { label: "Passed", tone: "ok" } }]} changed={2} canEdit onreview={() => (draftNote = "review")} />
		</div>
	</div>
</Demo>

<Demo name="DraftFooter" note="the foot of a draft monitor on a board: Ready with Turn on, or what it still needs with Open; turning on; for someone who may only read" surface="canvas">
	<div class="w-[260px] rounded-panel border border-dashed border-line-strong bg-surface p-3"><DraftFooter missing={0} canEdit onturnon={() => (draftNote = "turn on")} /></div>
	<div class="w-[260px] rounded-panel border border-dashed border-line-strong bg-surface p-3"><DraftFooter missing={2} canEdit onopen={() => (draftNote = "open the draft")} /></div>
	<div class="w-[260px] rounded-panel border border-dashed border-line-strong bg-surface p-3"><DraftFooter missing={0} canEdit busy /></div>
	<div class="w-[260px] rounded-panel border border-dashed border-line-strong bg-surface p-3"><DraftFooter missing={0} onopen={() => (draftNote = "open the draft")} /></div>
</Demo>

<Demo name="DraftsLine" note="the line above a board tab that has draft monitors: how many, how many are ready, and the one button that turns those on; none ready; all ready; for a viewer" column>
	<div class="flex w-full flex-col gap-3">
		<DraftsLine count={4} ready={2} canEdit onturnon={() => (draftNote = "turn on 2 ready")} />
		<DraftsLine count={2} ready={0} canEdit />
		<DraftsLine count={1} ready={1} canEdit busy />
		<DraftsLine count={3} ready={3} />
	</div>
</Demo>

<Demo name="NeedsYou" note="beside an opened draft: the values the agent found (shown) and the ones it could not (one field each; a secret is a password field, sealed and never shown again), and Save and run once; nothing missing; with an error; for a viewer" column>
	<div class="grid w-full gap-4 lg:grid-cols-3" data-capture="needs-you">
		<NeedsYou
			known={[{ name: "HOST", value: "https://api.northport.dev", from: "deploy/production.env.example" }]}
			missing={[
				{ name: "CHECK_USER_EMAIL", secret: needSecret.CHECK_USER_EMAIL ?? false, placeholder: "A test user's email" },
				{ name: "CHECK_USER_PASSWORD", secret: needSecret.CHECK_USER_PASSWORD ?? true },
			]}
			values={needValues}
			after="After a run you can turn it on."
			oninput={(name, value) => (needValues = { ...needValues, [name]: value })}
			onsecret={(name, on) => (needSecret = { ...needSecret, [name]: on })}
			onsave={() => (draftNote = "save and run once")}
		/>
		<NeedsYou missing={[]} values={{}} oninput={() => {}} onsave={() => {}} />
		<div class="flex flex-col gap-4">
			<NeedsYou missing={[{ name: "API_TOKEN", secret: true, fixed: true }]} values={{ API_TOKEN: "x" }} actionLabel="Save" error="The value could not be saved: the runner is offline." oninput={() => {}} onsave={() => {}} />
			<NeedsYou missing={[{ name: "API_TOKEN", secret: true, fixed: true }]} values={{}} readonly oninput={() => {}} onsave={() => {}} />
		</div>
	</div>
</Demo>

<Demo name="DraftMonitorsForm" note="the body of Set up monitors: which repositories (one says what was already written from it), what to look for, the tab the drafts go on, one optional line; while the repositories load; a workspace without a repository" column>
	<div class="grid w-full gap-6 lg:grid-cols-3" data-capture="draft-monitors-form">
		<div class="rounded-panel border border-line bg-surface p-4">
			<DraftMonitorsForm repos={[{ id: "atlas", label: "northport/atlas", has: "2 flows, 1 cron monitor" }, { id: "infra", label: "northport/atlas-infra" }]} picked={draftRepos} kinds={draftKinds} tabs={TABS} tab={draftTab} note={draftLine} onrepos={(next) => (draftRepos = next)} onkinds={(next) => (draftKinds = next)} ontab={(value) => (draftTab = value)} onnote={(value) => (draftLine = value)} />
		</div>
		<div class="rounded-panel border border-line bg-surface p-4"><DraftMonitorsForm repos={[]} loading picked={new Set()} kinds={draftKinds} tabs={TABS} tab="monitors" note="" onrepos={() => {}} onkinds={() => {}} ontab={() => {}} onnote={() => {}} /></div>
		<div class="rounded-panel border border-line bg-surface p-4"><DraftMonitorsForm repos={[]} picked={new Set()} kinds={draftKinds} tabs={TABS} tab="monitors" note="" disabled onrepos={() => {}} onkinds={() => {}} ontab={() => {}} onnote={() => {}} /></div>
	</div>
</Demo>

<Demo name="ChangedFilesNotice" note="code a monitor was written from changed, always in the information colour and never a status: a chip on a row, one line with Review on a block, and on the monitor's page the sentence, the files with who changed them and the commit, and the two actions; one file; saving Still correct; for a viewer" column>
	<div class="flex w-full flex-col gap-4" data-capture="changed-files">
		<div class="flex flex-wrap items-center gap-3"><ChangedFilesNotice count={2} /><ChangedFilesNotice count={1} /><div class="w-[280px]"><ChangedFilesNotice count={2} variant="block" onreview={() => (draftNote = "review")} /></div></div>
		<ChangedFilesNotice count={2} variant="page" files={CHANGED} still="It still passes, so it may need no change." canEdit onask={() => (draftNote = "ask the agent to check")} onconfirm={() => (draftNote = "still correct")} />
		<div class="grid gap-4 lg:grid-cols-2">
			<ChangedFilesNotice count={1} variant="page" files={[{ id: "g", path: "jobs/cleanup.ts", repo: "northport/atlas", author: "Hannah", when: "yesterday", sha: "91be03d", gone: true }]} canEdit busy />
			<ChangedFilesNotice count={1} variant="page" files={CHANGED.slice(0, 1)} />
		</div>
	</div>
</Demo>

<Demo name="LinkedFiles" note="the repository files a monitor was written from, across repositories: changed ones link to the commit, a deleted one says so, Unlink per row and Link a file; none linked; loading; an error; when the files could not be checked; read only" column>
	<div class="grid w-full gap-4 lg:grid-cols-2">
		<LinkedFiles files={LINKED} summary="4 in 2 repositories" canEdit onlink={() => (draftNote = "link a file")} onunlink={(id) => (draftNote = `unlink ${id}`)} />
		<div class="flex flex-col gap-4">
			<LinkedFiles files={[]} canEdit onlink={() => (draftNote = "link a file")} />
			<LinkedFiles files={[]} loading />
			<LinkedFiles files={[]} error="the runner is offline" />
			<LinkedFiles files={LINKED.slice(2, 3)} summary="1 in 1 repository" note="The files could not be checked just now: the runner is offline." />
		</div>
	</div>
</Demo>

<Demo name="MonitorOutputs" note="Made by this project: the monitors a project's agent made, each with its kind, the files it came from and Ready or what it needs; ticked ready ones are merged onto the board tab the button names (another can be picked); with the merge as a secondary button, as on the project page; loading; nothing made; an error; for a viewer" column>
	<div class="grid w-full gap-4 lg:grid-cols-2" data-capture="monitor-outputs">
		<div class="overflow-hidden rounded-panel border border-line bg-surface">
			<MonitorOutputs items={OUTPUTS} picked={outputsPicked} canEdit target="Dev, tab Monitors" tabs={TABS} tab={outputsTab} onpick={(next) => (outputsPicked = next)} onopen={(id) => (draftNote = `open ${id}`)} onmerge={() => (draftNote = "merge into the workspace")} ontab={(value) => (outputsTab = value)} />
		</div>
		<div class="flex flex-col gap-4">
			<div class="overflow-hidden rounded-panel border border-line bg-surface"><MonitorOutputs items={OUTPUTS.slice(0, 1)} picked={new Set(["o1"])} canEdit variant="secondary" target="Dev, tab Monitors" onpick={() => {}} onmerge={() => {}} /></div>
			<div class="overflow-hidden rounded-panel border border-line bg-surface"><MonitorOutputs items={[]} picked={new Set()} loading onpick={() => {}} /></div>
			<div class="overflow-hidden rounded-panel border border-line bg-surface"><MonitorOutputs items={[]} picked={new Set()} onpick={() => {}} /></div>
			<div class="overflow-hidden rounded-panel border border-line bg-surface"><MonitorOutputs items={[]} picked={new Set()} error="the project could not be reached" onpick={() => {}} onretry={() => (draftNote = "try again")} /></div>
			<div class="overflow-hidden rounded-panel border border-line bg-surface"><MonitorOutputs items={OUTPUTS.slice(1, 3)} picked={new Set()} onpick={() => {}} onopen={() => {}} /></div>
		</div>
	</div>
</Demo>

<Demo name="CheckRow" note="one check of the Monitors list: its kind, its name over the request it makes, where it came from and how it does; a failing flow unfolds to what each step answered" column>
	<div class="flex w-full flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface" data-capture="check-rows">
		<CheckRow kind="Health check" name="API is up" href="#" line={"GET {{env.HOST}}/health, every minute"} source={{ icon: "repo", label: "atlas" }} status={{ label: "Passing", tone: "ok" }} />
		<CheckRow kind="API flow" name="Sign in and create a workspace" href="#" line="4 steps, every 15 minutes" source={{ icon: "repo", label: "atlas" }} status={{ label: "Failing at step 3", tone: "danger" }} statusKey="Failing" open={checkOpen} ontoggle={() => (checkOpen = !checkOpen)}>
			{#snippet details()}
				<div role="list" class="flex flex-col">
					<StepRow variant="line" number={1} method="POST" target={"{{env.HOST}}/auth/login"} status={{ label: "200", tone: "ok" }} />
					<StepRow variant="line" number={2} method="POST" target={"{{env.HOST}}/workspaces"} status={{ label: "Expected 201, got 500", tone: "danger" }} />
					<StepRow variant="line" number={3} method="DELETE" target={"{{env.HOST}}/workspaces/{{steps.1.body.id}}"} status={{ label: "Not run", tone: "neutral" }} />
				</div>
				<div class="flex flex-wrap items-center gap-2"><p class="m-0 min-w-0 flex-1 basis-[12rem] text-small text-fg-muted">Failing since 09:42, 3 runs.</p><Button variant="secondary" size="sm">Open last run</Button><Button variant="secondary" size="sm">Investigate</Button></div>
			{/snippet}
		</CheckRow>
		<CheckRow kind="API flow" name="Create and refund an invoice" href="#" line="5 steps, every hour" source={{ icon: "file-text", label: "openapi.json", mono: true }} changed={1} status={{ label: "Passing", tone: "ok" }} />
		<CheckRow kind="Cron" name="Nightly backup" href="#" line="Expects a ping every day at 03:00" source={{ icon: "pencil", label: "Written by hand" }} status={{ label: "Healthy", tone: "ok" }} />
	</div>
</Demo>

<Demo name="MonitorRow" note="one row of the Monitors list: a tab with drafts and a project with unmerged monitors (a place, a sentence, its actions); a failing flow with its last runs; a flow whose linked files changed; a cron monitor with when its job last ran" column>
	<div class="flex w-full flex-col divide-y divide-line overflow-hidden rounded-panel border border-line bg-surface" data-capture="monitor-rows">
		<MonitorRow icon="grid" name="Dev, tab Monitors" detail="2 flows, 1 cron monitor, 1 environment. 2 ready, 2 need values.">
			{#snippet actions()}<Button variant="secondary" size="sm">Open board</Button><Button variant="secondary" size="sm" onclick={() => (draftNote = "turn on 2")}>Turn on 2</Button>{/snippet}
		</MonitorRow>
		<MonitorRow icon="branch" name="Monitors for atlas" detail="2 flows, 2 cron monitors, 2 environments. 4 ready, 2 need values.">
			{#snippet actions()}<Button variant="secondary" size="sm">Open project</Button><Button variant="secondary" size="sm" onclick={() => (draftNote = "merge 4")}>Merge 4</Button>{/snippet}
		</MonitorRow>
		<MonitorRow kind="Flow" name="Webhook delivery" href="#" detail="Every 5 min, production, last run 2m ago, 1.4 s" bars={bars("ooooooooxx")} status={{ label: "Failing", tone: "danger" }}>
			{#snippet actions()}<Button variant="secondary" size="sm">Run now</Button>{/snippet}
		</MonitorRow>
		<MonitorRow kind="Flow" name="Public status endpoint" href="#" detail="Every 5 min, production, last run 3m ago, 212 ms" changed={2} bars={bars("oooooooooo")} status={{ label: "Passing", tone: "ok" }}>
			{#snippet actions()}<Button variant="secondary" size="sm">Run now</Button>{/snippet}
		</MonitorRow>
		<MonitorRow kind="Cron" name="Weekly digest" href="#" detail="0 8 * * 1, grace 10 min" note="Last ran Monday 08:00, 2 min" status={{ label: "Healthy", tone: "ok" }} />
		<MonitorRow kind="Cron" name="Invoice export" href="#" detail="Every hour, grace 5 min" note="Has not run yet" status={{ label: "Waiting for a ping", tone: "neutral" }} />
	</div>
	<span class="text-small text-fg-muted">Last action: {draftNote}</span>
</Demo>

<Demo name="EnvironmentBlock" note="an environment on the board: variables edited in place, secrets as set or not; a connector from it to a flow block sets that flow's environment; a draft that needs two values" surface="canvas">
	<div class="w-[330px]"><EnvironmentBlock name="production" isDefault detail="Used by 3 flows" {vars} canEdit onset={setVar} /></div>
	<div class="w-[330px]"><EnvironmentBlock name="staging" vars={vars.slice(0, 2)} /></div>
	<div class="w-[330px]"><EnvironmentBlock name="Environment" missing /></div>
	<div class="w-[300px]"><EnvironmentBlock name="production" draft={{ summary: "4 variables. From production.env.example in atlas-infra.", missing: 2 }} canEdit ondraft={() => (draftNote = "open the draft")} /></div>
</Demo>

<Demo name="CronBlock" note="a cron monitor on the board: status, schedule and grace, when its job last ran and how long it took, the recent executions; one that has not run yet; a draft (which shows neither); one whose linked file changed" surface="canvas">
	<div class="w-[300px]"><CronBlock name="Nightly database backup" status={{ label: "Healthy", tone: "ok" }} schedule="0 3 * * * Europe/Berlin, grace 15 min" lastRun="Last ran Monday 03:00, 4 min 12 s" history={bars("oooooooooooo?o")} summary="14 runs: 13 on time, 1 late" /></div>
	<div class="w-[300px]"><CronBlock name="Invoice export" status={{ label: "Late", tone: "warn" }} schedule="Every hour, grace 5 min" lastRun="Last ran today 09:00" history={bars("ooooox")} /></div>
	<div class="w-[300px]"><CronBlock name="Weekly digest" status={{ label: "Waiting for a ping", tone: "neutral" }} schedule="0 8 * * 1, grace 10 min" /></div>
	<div class="w-[300px]"><CronBlock name="Nightly asset cleanup" draft={{ summary: "0 3 * * *, grace 10 min. From cleanup.ts in atlas.", missing: 0 }} canEdit onturnon={() => (draftNote = "turn on")} /></div>
	<div class="w-[300px]"><CronBlock name="Invoice export" status={{ label: "Healthy", tone: "ok" }} schedule="Every hour, grace 5 min" lastRun="Last ran today 09:00, 41 s" changed={1} onreview={() => (draftNote = "review")} /></div>
</Demo>

<Demo name="InsightBlock" note="an insight board on the board: its first card; empty; gone; moved to a tab of the board Stats" surface="canvas">
	<div class="w-[300px]">
		<InsightBlock name="Shop health" detail="Refreshes hourly, 5 cards">
			<InsightCard title="Orders per day" viz="stat" mapping={{ value: "orders", label: "note" }} result={{ columns: ["orders", "note"], rows: [{ orders: 1284, note: "today, 9% below last week" }], truncated: false, durationMs: 30 }} trend={[1190, 1320, 1402, 1250, 1388, 1410, 1284]} compact />
		</InsightBlock>
	</div>
	<div class="w-[300px]"><InsightBlock name="Signups" detail="Refreshes daily" /></div>
	<div class="w-[300px]"><InsightBlock name="Sales" moved="Sales" onopen={() => {}} /></div>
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
