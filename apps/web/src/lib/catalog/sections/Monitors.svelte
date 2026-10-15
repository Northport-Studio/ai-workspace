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


























