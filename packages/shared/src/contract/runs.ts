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

/** What a run works for: an item (its `key`), or the doc its chat was started from. */
export const RunAbout = z.object({ kind: z.enum(["item", "doc"]), id: z.string(), key: z.string().nullable(), title: z.string() }).meta({ id: "RunAbout" });
export type RunAbout = z.infer<typeof RunAbout>;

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
		/** The chat an agent's run is a turn of; null for the other kinds. */
		chatId: z.string().nullable(),
		/** What it is attached to, besides its project; null for nothing. */
		about: RunAbout.nullable(),
		title: z.string(),
		status: RunStatus,
		agentAccountId: z.string().nullable(),
		/** Whose agent ran it (`claude`, `codex`, …): its mark in a list. Null for the other kinds, or an account since removed. */
		agentProvider: z.string().nullable(),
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
		/** Where the runs ran: a machine's id, or `web` for the web runners. */
		machine: z.string().optional(),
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

const RunSeries = z.array(z.object({ day: z.string(), runs: z.number().int(), failed: z.number().int() }));

/** One kind's part of `RunKpis`. */
export const RunKindKpis = z.object({ kind: RunKind, current: RunTotals, previous: RunTotals, series: RunSeries }).meta({ id: "RunKindKpis" });
export type RunKindKpis = z.infer<typeof RunKindKpis>;

/** The KPIs of a period and of the period of the same length just before it, together and for each kind with runs in them. */
export const RunKpis = z
	.object({
		since: z.string(),
		until: z.string(),
		current: RunTotals,
		previous: RunTotals,
		/** One point per day of the period: runs, failures. */
		series: RunSeries,
		/** The same for each kind that ran in either period. */
		kinds: z.array(RunKindKpis),
	})
	.meta({ id: "RunKpis" });
export type RunKpis = z.infer<typeof RunKpis>;

/** One step of a run's timeline (W43): a tool call of an agent turn, a step of an automation, a test command. */
export const RunStep = z
	.object({
		id: z.string(),
		label: z.string(),
		kind: z.enum(["read", "edit", "run", "search", "fetch", "agent", "step", "command", "move", "other"]),
		status: z.enum(["done", "failed", "running", "pending", "skipped"]),
		startedAt: z.string().nullable(),
		durationMs: z.number().int().nullable(),
		/** What it did or said, in a line (a command's summary, a tool call's detail). */
		detail: z.string().nullable(),
		/** Lines added and removed, for an edit. */
		added: z.number().int().nullable(),
		removed: z.number().int().nullable(),
		/** The step's own log lines (an automation step's events). */
		log: z.array(z.string()),
	})
	.meta({ id: "RunStep" });
export type RunStep = z.infer<typeof RunStep>;

export const RunArtifact = z.object({ path: z.string(), size: z.number().int().nullable(), kind: z.enum(["file", "screenshot", "recording"]) }).meta({ id: "RunArtifact" });
export type RunArtifact = z.infer<typeof RunArtifact>;

/** A run with what its source keeps of it: steps, log, artifacts, failing tests, moves (W43). */
export const RunDetail = z
	.object({
		run: Run,
		/** The chat of an agent turn; the container (project slug's row) it ran in. */
		chatId: z.string().nullable(),
		containerId: z.string().nullable(),
		/** The run's object, for its comments (`/v1/objects/{id}/comments`); null for a run of no project. */
		objectId: z.string().nullable(),
		machineName: z.string().nullable(),
		/** The command it ran (remote runs, tests). */
		command: z.string().nullable(),
		steps: z.array(RunStep),
		/** Its log (a remote run's kept lines; an automation's step events): the last lines, and how many there are. */
		log: z.object({ lines: z.array(z.string()), total: z.number().int() }),
		artifacts: z.array(RunArtifact),
		failures: z.array(z.object({ file: z.string(), name: z.string() })),
		moves: z.array(z.object({ id: z.string(), fromName: z.string(), toName: z.string(), state: z.string(), reason: z.string(), at: z.string() })),
	})
	.meta({ id: "RunDetail" });
export type RunDetail = z.infer<typeof RunDetail>;

export const RunFixBody = z.object({ kind: z.enum(["wake", "retry_on", "retry"]), machineId: z.string().nullable().optional() }).meta({ id: "RunFixBody" });
export type RunFixBody = z.infer<typeof RunFixBody>;

/** What a fix started: a turn sent again, a run moved, a remote run started (its id), a box woken. */
export const RunFixResult = z.object({ kind: RunFixBody.shape.kind, message: z.string(), chatId: z.string().nullable(), remoteRunId: z.string().nullable() }).meta({ id: "RunFixResult" });
export type RunFixResult = z.infer<typeof RunFixResult>;
