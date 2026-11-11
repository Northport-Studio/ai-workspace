/**
 * Demo checks for the Monitors page's screenshots: two health checks, a flow that fails at its third step, a flow
 * written from an OpenAPI file, a cron monitor, three drafts that wait for a secret, and two environments, as the
 * API answers them (the capture stack seeds no monitors and has no runner to run one). Plain data, so bun scripts
 * can import it.
 */
import type { CronMonitor, Flow, FlowListItem, FlowRunDetail, FlowRunSummary, FlowStep, MonitorEnvironment, MonitorSource, MonitorsWaiting, StepResult } from "@yard/shared/contract";

/** A fixed clock, so screenshots do not change from run to run. */
const T0 = Date.UTC(2026, 9, 9, 9, 42, 0);
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();
const WS = "ws_demo";
const PRODUCTION = "menv_demoproduction00000000";
const STAGING = "menv_demostaging0000000000";

const ALERTS = { enabled: true, failThreshold: 1, cooldownMinutes: 30, notifyRecovery: true, channelIds: [] as string[] } as unknown as Flow["alerts"];

const source = (id: string, path: string): MonitorSource => ({ id: `msrc_demo${id}`, repoId: "repo_demoatlas", repo: "atlas", repoFullName: "northport/atlas", path, linkedBlob: "b1", currentBlob: "b1", changed: false, gone: false, commit: null, checkedAt: at(-30) });

const step = (id: string, method: FlowStep["method"], url: string, over: Partial<FlowStep> = {}): FlowStep => ({
	id,
	name: `${method} ${url}`,
	method,
	url,
	headers: {},
	bodyType: "json",
	body: null,
	bodyWrapped: false,
	sensitiveBody: false,
	assertions: [{ type: "status_code", expected: method === "POST" ? 201 : 200 }],
	logs: [],
	timeoutMs: 15_000,
	retries: 0,
	retryDelayMs: 0,
	runIf: null,
	alwaysRun: false,
	captures: [],
	...over,
});

const run = (flowId: string, n: number, status: FlowRunSummary["status"], failedStep: number | null = null): FlowRunSummary => ({
	id: `frn_demo${flowId.slice(-6)}${n}`,
	flowId,
	status,
	triggeredBy: "schedule",
	environmentId: PRODUCTION,
	runnerId: "rnr_demo",
	reason: null,
	durationMs: status === "passed" ? 412 : 1890,
	responseTimeMs: status === "passed" ? 180 : 1104,
	failedStep,
	startedAt: at(-n),
	finishedAt: at(-n),
});

interface Demo {
	id: string;
	name: string;
	steps: FlowStep[];
	schedule: string;
	sources: MonitorSource[];
	failing?: boolean;
	draft?: boolean;
	missing?: string[];
}

function flow(demo: Demo): Flow {
	const last = demo.draft ? null : run(demo.id, 2, demo.failing ? "failed" : "passed", demo.failing ? 2 : null);
	return {
		id: demo.id,
		workspaceId: WS,
		name: demo.name,
		steps: demo.steps,
		schedule: demo.schedule,
		timezone: "UTC",
		active: !demo.draft,
		environmentId: null,
		webhookToken: null,
		alerts: ALERTS,
		health: demo.draft ? "paused" : demo.failing ? "failing" : "passing",
		nextRunAt: demo.draft ? null : at(3),
		lastRun: last,
		liveAt: demo.draft ? null : at(-60 * 24 * 12),
		containerId: null,
		docId: demo.draft ? "doc_demomonitors" : null,
		missing: demo.missing ?? [],
		ready: !(demo.missing ?? []).length,
		sources: demo.sources,
		changedCount: 0,
		createdAt: at(-60 * 24 * 14),
		updatedAt: at(-60 * 24 * 2),
	};
}

function listed(demo: Demo): FlowListItem {
	const { steps, ...rest } = flow(demo);
	const recent = demo.draft ? [] : Array.from({ length: 10 }, (_, i) => ({ status: (demo.failing && i > 6 ? "failed" : "passed") as FlowRunSummary["status"], responseTimeMs: 180 + i * 7, at: at(-(10 - i) * 15) }));
	return { ...rest, stepCount: steps.length, recent, failStreak: demo.failing ? 3 : 0, failingSince: demo.failing ? at(0) : null };
}

const HEALTH: Demo = { id: "flw_demohealth000000000001", name: "API is up", steps: [step("s1", "GET", "{{env.HOST}}/health")], schedule: "1m", sources: [source("1", "apps/api/src/v1/health.ts")] };
const SITE: Demo = { id: "flw_demosite00000000000002", name: "Public site loads", steps: [step("s1", "GET", "https://useyard.app")], schedule: "5m", sources: [] };
const SIGN_IN: Demo = {
	id: "flw_demosignin000000000003",
	name: "Sign in and create a workspace",
	steps: [
		step("s1", "POST", "{{env.HOST}}/auth/login", { assertions: [{ type: "status_code", expected: 200 }], captures: [{ name: "token", path: "body.token" }] }),
		step("s2", "GET", "{{env.HOST}}/me"),
		step("s3", "POST", "{{env.HOST}}/workspaces"),
		step("s4", "DELETE", "{{env.HOST}}/workspaces/{{steps.2.body.id}}", { alwaysRun: false }),
	],
	schedule: "15m",
	sources: [source("3", "apps/api/src/v1/auth.ts"), source("4", "apps/api/src/v1/workspaces.ts")],
	failing: true,
};
const INVOICE: Demo = {
	id: "flw_demoinvoice00000000004",
	name: "Create and refund an invoice",
	steps: [step("s1", "POST", "{{env.HOST}}/invoices"), step("s2", "GET", "{{env.HOST}}/invoices/{{steps.0.body.id}}"), step("s3", "POST", "{{env.HOST}}/invoices/{{steps.0.body.id}}/pay"), step("s4", "POST", "{{env.HOST}}/invoices/{{steps.0.body.id}}/refund"), step("s5", "GET", "{{env.HOST}}/invoices/{{steps.0.body.id}}")],
	schedule: "1h",
	sources: [source("5", "docs/openapi.json")],
};
const DRAFTS: Demo[] = ["List the plans", "Read a plan", "Change the plan"].map((name, i) => ({
	id: `flw_demodraft00000000000${i + 5}`,
	name,
	steps: [step("s1", "GET", "{{env.HOST}}/plans", { headers: { authorization: "Bearer {{env.API_KEY}}" } })],
	schedule: "15m",
	sources: [source("5", "docs/openapi.json")],
	draft: true,
	missing: ["API_KEY"],
}));

const result = (index: number, s: FlowStep, status: StepResult["status"], statusCode: number | null, over: Partial<StepResult> = {}): StepResult => ({
	index,
	stepId: s.id,
	name: s.name,
	method: s.method,
	url: s.url.replace("{{env.HOST}}", "https://api.northport.dev"),
	status,
	statusCode,
	responseTimeMs: statusCode ? 120 + index * 40 : null,
	responseBody: null,
	responseHeaders: null,
	responseContentType: statusCode ? "application/json" : null,
	assertionResults: statusCode ? [{ type: "status_code", expected: (s.assertions[0] as { expected: number }).expected, actual: statusCode, passed: status === "passed" }] : [],
	logOutput: [],
	error: null,
	...over,
});

const SIGN_IN_RUN: FlowRunDetail = {
	...run(SIGN_IN.id, 2, "failed", 2),
	stepCount: 4,
	steps: [result(0, SIGN_IN.steps[0]!, "passed", 200), result(1, SIGN_IN.steps[1]!, "passed", 200), result(2, SIGN_IN.steps[2]!, "failed", 500, { responseBody: '{ "error": "workspace_quota", "code": "quota_exceeded" }' }), result(3, SIGN_IN.steps[3]!, "skipped", null, { skipReason: "previous_failure" })],
};

/** The flow page's strip: 27 runs every 15 minutes, newest first as the API answers; one failed midway, the last 5 in a row. The newest is SIGN_IN_RUN. */
const SIGN_IN_RUNS: FlowRunSummary[] = Array.from({ length: 27 }, (_, k) => run(SIGN_IN.id, 2 + k * 15, k < 5 || k === 12 ? "failed" : "passed", k < 5 || k === 12 ? 2 : null));

const CRON: CronMonitor[] = [
	{
		id: "cmon_demobackup00000000001",
		workspaceId: WS,
		name: "Nightly backup",
		schedule: "0 3 * * *",
		timezone: "UTC",
		graceSeconds: 600,
		active: true,
		status: "healthy",
		lastPingAt: at(-402),
		lastDurationMs: 128_000,
		recent: Array.from({ length: 10 }, (_, i) => ({ id: `cex_demo${i}`, status: "succeeded", startedAt: at(-402 - (9 - i) * 60 * 24), finishedAt: at(-400 - (9 - i) * 60 * 24), durationMs: 128_000, slow: false })),
		liveAt: at(-60 * 24 * 20),
		containerId: null,
		docId: null,
		missing: [],
		ready: true,
		sources: [],
		changedCount: 0,
	} as unknown as CronMonitor,
];

const variable = (name: string, value: string | null, secret = false, set = true) => ({ name, secret, value, set, updatedAt: at(-60 * 24 * 3) });
const ENVIRONMENTS: MonitorEnvironment[] = [
	{
		id: PRODUCTION,
		workspaceId: WS,
		name: "production",
		isDefault: true,
		vars: [variable("HOST", "https://api.northport.dev"), variable("WEB", "https://app.northport.dev"), variable("EMAIL", "monitor@northport.dev"), variable("PASSWORD", null, true), variable("API_KEY", null, true, false)],
		liveAt: at(-60 * 24 * 20),
		containerId: null,
		docId: null,
		missing: [],
		ready: true,
		sources: [],
		changedCount: 0,
		createdAt: at(-60 * 24 * 20),
		updatedAt: at(-60 * 24 * 3),
	},
	{
		id: STAGING,
		workspaceId: WS,
		name: "staging",
		isDefault: false,
		vars: [variable("HOST", "https://api.staging.northport.dev"), variable("PASSWORD", null, true)],
		liveAt: at(-60 * 24 * 10),
		containerId: null,
		docId: null,
		missing: [],
		ready: true,
		sources: [],
		changedCount: 0,
		createdAt: at(-60 * 24 * 10),
		updatedAt: at(-60 * 24 * 3),
	},
];

const WAITING: MonitorsWaiting = { sheets: [{ sheetId: null, docId: "doc_demomonitors", name: "Docs", count: 3, ready: 0 }], projects: [], count: 3 };

const LIVE = [HEALTH, SITE, SIGN_IN, INVOICE];

/** The Monitors page with checks, drafts and environments: what its lists, the flows it reads whole and the failing flow's last run answer. */
export const DEMO_MONITORS_MOCKS: { path: string; method: "GET" | "POST"; body: unknown }[] = [
	{ path: "^/v1/workspaces/[^/]+/monitors/flows$", method: "GET", body: { flows: [...LIVE, ...DRAFTS].map(listed) } },
	{ path: "^/v1/workspaces/[^/]+/monitors/cron$", method: "GET", body: { monitors: CRON } },
	{ path: "^/v1/workspaces/[^/]+/monitors/environments$", method: "GET", body: { environments: ENVIRONMENTS } },
	{ path: "^/v1/workspaces/[^/]+/monitors/waiting$", method: "GET", body: WAITING },
	...LIVE.map((demo) => ({ path: `^/v1/monitors/flows/${demo.id}$`, method: "GET" as const, body: flow(demo) })),
	{ path: `^/v1/monitors/runs/${SIGN_IN_RUN.id}$`, method: "GET", body: SIGN_IN_RUN },
	// The other flows' last runs (read with each flow), and the fetch of the repository their files are linked from.
	{ path: `^/v1/monitors/runs/(?!${SIGN_IN_RUN.id}$)[^/]+$`, method: "GET", body: { ...run(HEALTH.id, 2, "passed"), stepCount: 1, steps: [] } },
	{ path: "^/v1/workspaces/[^/]+/repos/repo_demoatlas/fetch$", method: "POST", body: { ok: true } },
	// Playwright tries the last route first: the catch-all comes before the one flow with runs.
	{ path: "^/v1/monitors/flows/[^/]+/runs$", method: "GET", body: { runs: [], nextCursor: null } },
	{ path: `^/v1/monitors/flows/${SIGN_IN.id}/runs$`, method: "GET", body: { runs: SIGN_IN_RUNS, nextCursor: null } },
];

/** The address of the failing demo flow's page. */
export const DEMO_FAILING_FLOW = SIGN_IN.id;
