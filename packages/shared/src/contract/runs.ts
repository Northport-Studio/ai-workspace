/**
 * The run index (sub-plan W 3.2, step W40): one row per run of any kind (agent turns, tests, deploys, automations,
 * checks, remote runs, merges), numbered per org. The Runs app lists and charts these; each row points back at the
 * row of its own source.
 */
import { z } from "zod";

export const RunKind = z.enum(["agent", "test", "deploy", "automation", "check", "remote", "merge"]).meta({ id: "RunKind" });
export type RunKind = z.infer<typeof RunKind>;

export const RunStatus = z.enum(["queued", "running", "succeeded", "failed", "warning", "cancelled", "moved"]).meta({ id: "RunStatus" });
export type RunStatus = z.infer<typeof RunStatus>;

export const RunDiagnosis = z
	.object({
		cause: z.string(),
		text: z.string(),
		fixes: z.array(z.object({ kind: z.enum(["wake", "retry_on", "retry"]), machineId: z.string().nullable().optional() })),
	})
	.meta({ id: "RunDiagnosis" });
export type RunDiagnosis = z.infer<typeof RunDiagnosis>;

export const Run = z
	.object({
		id: z.string(),
		/** "Run #1201": per org. */
		number: z.number().int(),
		kind: RunKind,
		/** The source row: `chat_turn`, `test_run`, `remote_run`, … and its id. */
		sourceTable: z.string(),
		sourceId: z.string(),
		projectId: z.string().nullable(),
		itemId: z.string().nullable(),
		title: z.string(),
		status: RunStatus,
		agentAccountId: z.string().nullable(),
		startedBy: z.string().nullable(),
		machineId: z.string().nullable(),
		location: z.enum(["local", "remote", "web"]).nullable(),
		queuedAt: z.string().nullable(),
		startedAt: z.string().nullable(),
		endedAt: z.string().nullable(),
		durationMs: z.number().int().nullable(),
		testsPassed: z.number().int().nullable(),
		testsFailed: z.number().int().nullable(),
		costCents: z.number().int().nullable(),
		tokensIn: z.number().int().nullable(),
		tokensOut: z.number().int().nullable(),
		diagnosis: RunDiagnosis.nullable(),
	})
	.meta({ id: "Run" });
export type Run = z.infer<typeof Run>;

export const RunQuery = z
	.object({
		project: z.string().optional(),
		kind: RunKind.optional(),
		status: RunStatus.optional(),
		item: z.string().optional(),
		/** ISO times: runs started (or queued) in `[since, until)`. */
		since: z.string().datetime({ offset: true }).optional(),
		until: z.string().datetime({ offset: true }).optional(),
		/** The `number` of the last run of the previous page: older runs come next. */
		before: z.coerce.number().int().optional(),
		limit: z.coerce.number().int().min(1).max(500).optional(),
	})
	.meta({ id: "RunQuery" });
export type RunQuery = z.infer<typeof RunQuery>;

export const RunList = z.object({ runs: z.array(Run), nextBefore: z.number().int().nullable() }).meta({ id: "RunList" });
export type RunList = z.infer<typeof RunList>;

export const RunTotals = z
	.object({
		total: z.number().int(),
		succeeded: z.number().int(),
		failed: z.number().int(),
		/** Of the ended runs; null with none ended. */
		successRate: z.number().nullable(),
		medianDurationMs: z.number().nullable(),
		costCents: z.number().int(),
	})
	.meta({ id: "RunTotals" });
export type RunTotals = z.infer<typeof RunTotals>;

/** The KPIs of a period and of the period of the same length just before it. */
export const RunKpis = z
	.object({
		since: z.string(),
		until: z.string(),
		current: RunTotals,
		previous: RunTotals,
		/** One point per day of the period: runs, failures. */
		series: z.array(z.object({ day: z.string(), runs: z.number().int(), failed: z.number().int() })),
	})
	.meta({ id: "RunKpis" });
export type RunKpis = z.infer<typeof RunKpis>;
