/**
 * The `.flow` bundle (plan A, A54): an automation is a folder `.yard/automations/<name>.flow/` with `flow.yaml`
 * (`yard/flow@1`, this schema), `scripts/*` and `.meta/{state.json, runs/<run>.json}`. The database keeps only an index
 * of them (`automation`, `apps/api/src/db/schema/automations.ts`).
 *
 * One shape for what were three things: actions and workflows (`action.yaml`), health-check flows (HTTP steps) and
 * cron monitors (pings). Monitors and status pages are part of Automations: a health check is a `health` step in a flow
 * that turns the steps before it into a health status, a heartbeat is a flow with a `ping` trigger, and a status page
 * collects statuses (`statusPageHealth`). Insights stay a mod and are not here.
 *
 * Never in a `.flow` folder: a secret value (steps name secrets; values live in the vault) or a login's cookies or
 * password (`logins` are `lgn_…` ids of the login vault). Pure: no I/O, so the API, the runner and the web share it.
 */
import { z } from "zod";
import { ActionInput, ActionRepo, ActionWait, type ActionManifest, type ActionStep, type ActionTrigger } from "../contract/actions.ts";
import { registerObjectSchema } from "./schemas.ts";
import { Assertion, ComparisonOperator, FlowStep as HttpRequest, MonitorAlertSettings, type FlowStep as MonitorFlowStep, type MonitorAlertSettings as AlertSettings } from "../contract/monitors.ts";

export const FLOW_SCHEMA = "yard/flow@1" as const;
/** The bundle's folder suffix and its manifest's name. */
export const FLOW_SUFFIX = ".flow";
export const FLOW_FILE = "flow.yaml";
export const FLOW_SCRIPTS_DIR = "scripts";
export const FLOW_STATE_FILE = ".meta/state.json";
/** Where the bundles live in a project home. */
export const FLOW_DIR = ".yard/automations";
/** A flow's folder in the project home (`.yard/automations/<name>.flow`). */
export const flowBundleDir = (name: string): string => `${FLOW_DIR}/${name}${FLOW_SUFFIX}`;

/** A flow's name: its folder (`<name>.flow`). Lowercase letters, digits and dashes, starting with a letter. */
export const FlowName = z
	.string()
	.min(1)
	.max(64)
	.regex(/^[a-z][a-z0-9-]*$/, "use lowercase letters, digits and dashes, starting with a letter");
const StepId = z.string().min(1).max(64).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const SecretName = z.string().min(1).max(128).regex(/^[A-Z_][A-Z0-9_]*$/, "use uppercase letters, digits and underscores");
/** A login of the login vault, by id only (DM39). */
export const LoginId = z.string().regex(/^lgn_[A-Za-z0-9]{6,40}$/, "a login is named by its lgn_ id");

export const AutomationKind = z.enum(["workflow", "healthcheck", "heartbeat"]).meta({ id: "AutomationKind" });
export type AutomationKind = z.infer<typeof AutomationKind>;

// ---------------------------------------------------------------------------
// Triggers
// ---------------------------------------------------------------------------

export const FlowTrigger = z
	.discriminatedUnion("type", [
		z.object({ type: z.literal("manual") }),
		/** `every` (`30s`, `5m`, `1h`) or a 5-field `cron`, in `timezone`. */
		z.object({ type: z.literal("schedule"), every: z.string().max(16).optional(), cron: z.string().max(100).optional(), timezone: z.string().max(64).default("UTC") }),
		/** `POST /v1/hooks/flows/<token>`: the token is the index's (`automation.webhook_token`), never in the file. */
		z.object({ type: z.literal("webhook") }),
		/** A heartbeat: something outside pings `/v1/ping/<token>` on `schedule`; late by `graceSeconds` is down. */
		z.object({ type: z.literal("ping"), schedule: z.string().min(1).max(100), timezone: z.string().max(64).default("UTC"), graceSeconds: z.number().int().min(0).max(86_400).default(300), maxRuntimeSeconds: z.number().int().min(1).optional() }),
		/** Object and run events (`item.moved`, `run.finished`…). */
		z.object({ type: z.literal("event"), on: z.array(z.string().min(1).max(100)).min(1).max(20), filter: z.record(z.string(), z.string().max(500)).optional() }),
		/** A tag pushed to one of the project's repositories. */
		z.object({ type: z.literal("tag"), repo: z.string().min(1).max(200), pattern: z.string().min(1).max(100).default("v*") }),
		/** Files added to a folder start one run for the batch. */
		z.object({ type: z.literal("files"), folder: z.string().min(1).max(300), glob: z.string().max(100).default("*"), input: z.string().max(64).optional() }),
	])
	.meta({ id: "FlowBundleTrigger" });
export type FlowTrigger = z.infer<typeof FlowTrigger>;

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

const StepBase = {
	id: StepId,
	name: z.string().min(1).max(200),
	/** Runs the step only when this is true (`{{inputs.branch}} equals default`). */
	if: z.string().max(2000).optional(),
	/** Secret names given to the step as environment variables. */
	secrets: z.array(SecretName).max(20).default([]),
	/** Logins (`lgn_…`) whose session the step's script gets as a cookie jar; never the password. */
	logins: z.array(LoginId).max(10).default([]),
	timeoutMs: z.number().int().min(100).max(6 * 3_600_000).optional(),
	/** Runs it again this many times while it fails (not when it waits); the last try is its outcome. */
	retries: z.number().int().min(0).max(5).optional(),
	/** Cleanup step: runs even after an earlier step failed. */
	alwaysRun: z.boolean().default(false),
};

/** What health a `health` step reports. `down` beats `degraded` beats `up`; `unknown` when nothing ran. */
export const HealthStatus = z.enum(["up", "degraded", "down", "unknown"]).meta({ id: "HealthStatus" });
export type HealthStatus = z.infer<typeof HealthStatus>;

export const FlowBundleStep = z
	.discriminatedUnion("type", [
		/** A file under `scripts/` (run by its extension) or a command line, in the project's box. */
		z.object({
			...StepBase,
			type: z.literal("script"),
			run: z.string().min(1).max(4000),
			tools: z.array(z.string().max(64)).max(20).default([]),
			reads: z.array(z.string().max(500)).max(20).default([]),
			writes: z.array(z.string().max(500)).max(20).default([]),
			repo: z.string().max(300).optional(),
			wait: ActionWait.optional(),
		}),
		z.object({ ...StepBase, type: z.literal("agent"), prompt: z.string().min(1).max(8000), optional: z.boolean().default(false), optionalInput: z.string().max(64).optional(), agent: z.string().max(100).optional() }),
		z.object({ ...StepBase, type: z.literal("approval"), approvers: z.array(z.string().max(64)).max(20).default([]) }),
		z.object({ ...StepBase, type: z.literal("wait"), wait: ActionWait }),
		z.object({ ...StepBase, type: z.literal("notify"), message: z.string().min(1).max(8000), to: z.array(z.string().max(200)).max(20).default([]) }),
		/** Runs another automation (by name) with templated inputs. */
		z.object({ ...StepBase, type: z.literal("automation"), run: FlowName, with: z.record(z.string(), z.string().max(2000)).default({}) }),
		/** Goes on only while `if` holds (an action's `if` step). */
		z.object({ ...StepBase, type: z.literal("branch"), if: z.string().min(1).max(2000) }),
		/** One HTTP request with its assertions and captures (a health-check flow's step). */
		z.object({ ...StepBase, type: z.literal("http"), request: HttpRequest.omit({ id: true, name: true, runIf: true, alwaysRun: true }) }),
		/** A page in a headless browser in the box (a script driving it, or just a load). */
		z.object({ ...StepBase, type: z.literal("browser"), url: z.string().min(1).max(4000), script: z.string().max(4000).optional() }),
		z.object({ ...StepBase, type: z.literal("assert"), left: z.string().max(2000), operator: ComparisonOperator, right: z.string().max(2000).optional() }),
		/**
		 * The health check block: turns the steps before it (or those in `from`) into a health status. Any failed step is
		 * `down`; all passed but one slower than `degradedMs` is `degraded`; else `up`. A status page collects these.
		 */
		z.object({ ...StepBase, type: z.literal("health"), from: z.array(StepId).max(50).default([]), degradedMs: z.number().int().min(1).max(600_000).optional(), component: z.string().max(200).optional() }),
	])
	.meta({ id: "FlowBundleStep" });
export type FlowBundleStep = z.infer<typeof FlowBundleStep>;
export type FlowBundleStepInput = z.input<typeof FlowBundleStep>;

/** Where an indexed flow came from, so old ids keep resolving (`automation.legacy_ids` holds the same). */
export const FlowLegacy = z.object({ action: z.string().max(64).optional(), flow: z.string().max(64).optional(), cron: z.string().max(64).optional() }).meta({ id: "FlowBundleLegacy" });

/** A button for the automation: in the palette (⌘K), on objects of some kinds, and as an agent tool. */
export const FlowButton = z
	.object({ label: z.string().min(1).max(100), appliesTo: z.array(z.string().max(64)).max(20).default([]), palette: z.boolean().default(true), agentTool: z.boolean().default(false), toolName: z.string().regex(/^[a-z][a-z0-9_]*$/).max(64).optional(), toolDescription: z.string().max(2000).optional() })
	.meta({ id: "FlowBundleButton" });

export const FlowBundle = z
	.object({
		schema: z.literal(FLOW_SCHEMA),
		name: FlowName,
		title: z.string().min(1).max(200),
		description: z.string().max(4000).default(""),
		kind: AutomationKind.default("workflow"),
		triggers: z.array(FlowTrigger).max(10).default([]),
		inputs: z.array(ActionInput).max(30).default([]),
		steps: z.array(FlowBundleStep).min(1).max(50),
		/** Templated paths of what a run makes. */
		outputs: z.array(z.string().max(500)).max(20).default([]),
		repos: z.array(ActionRepo).max(10).default([]),
		/** The monitor environment its `{{env.X}}` come from, by id (values in the vault). */
		environment: z.string().max(64).optional(),
		alerts: MonitorAlertSettings.optional(),
		button: FlowButton.optional(),
		legacy: FlowLegacy.optional(),
	})
	.superRefine((f, ctx) => {
		const ids = new Set<string>();
		f.steps.forEach((s, i) => {
			if (ids.has(s.id)) ctx.addIssue({ code: "custom", path: ["steps", i, "id"], message: `step id "${s.id}" is used twice` });
			if (s.type === "health") for (const from of s.from) if (!ids.has(from)) ctx.addIssue({ code: "custom", path: ["steps", i, "from"], message: `"${from}" is not a step before this one` });
			ids.add(s.id);
		});
		if (f.kind === "heartbeat" && !f.triggers.some((t) => t.type === "ping")) ctx.addIssue({ code: "custom", path: ["triggers"], message: "a heartbeat needs a ping trigger" });
	})
	.meta({ id: "FlowBundle" });
export type FlowBundle = z.infer<typeof FlowBundle>;
export type FlowBundleInput = z.input<typeof FlowBundle>;

/** JSON Schema of `flow.yaml`, for Raw validation and Monaco. */
export const flowJsonSchema = (): Record<string, unknown> => z.toJSONSchema(FlowBundle, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;

/** `flow.yaml` read (already parsed from YAML) and checked: the flow, or what is wrong (each problem names its field). */
export function parseFlow(raw: unknown): { flow: FlowBundle; problems: [] } | { flow: null; problems: string[] } {
	const r = FlowBundle.safeParse(raw);
	if (r.success) return { flow: r.data, problems: [] };
	// An empty list in plain words: people read these on the automation's row.
	const said = (i: (typeof r.error.issues)[number]) => (i.code === "too_small" && i.origin === "array" ? `needs at least ${Number(i.minimum) === 1 ? "one" : i.minimum}` : i.message);
	return { flow: null, problems: r.error.issues.map((i) => `${i.path.length ? `${i.path.join(".")}: ` : ""}${said(i)}`) };
}

/** Every secret name and login the flow's steps use (what `automation_secret_use` and `login_vault_use` index). */
export function flowUses(f: Pick<FlowBundle, "steps">): { secrets: string[]; logins: string[] } {
	return { secrets: [...new Set(f.steps.flatMap((s) => s.secrets))].sort(), logins: [...new Set(f.steps.flatMap((s) => s.logins))].sort() };
}

/** A folder name for a title (`Nightly build` → `nightly-build`), never empty, at most 64. */
export function flowNameOf(text: string): string {
	const slug = text
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^[^a-z]+/, "")
		.replace(/-+$/, "")
		.slice(0, 64)
		.replace(/-+$/, "");
	return slug || "automation";
}

// ---------------------------------------------------------------------------
// From what there was (DM20): actions, health-check flows, cron monitors
// ---------------------------------------------------------------------------

function triggerOfAction(t: ActionTrigger): FlowTrigger {
	switch (t.kind) {
		case "manual":
			return { type: "manual" };
		case "schedule":
			return { type: "schedule", cron: t.cron, timezone: t.timezone };
		case "tag":
			return { type: "tag", repo: t.repo, pattern: t.pattern };
		case "files":
			return { type: "files", folder: t.folder, glob: t.glob, ...(t.input ? { input: t.input } : {}) };
	}
}

function stepOfAction(s: ActionStep): FlowBundleStep {
	const base = { id: s.id, name: s.name, secrets: s.secrets, logins: [], timeoutMs: s.timeoutMs, alwaysRun: false, ...(s.if ? { if: s.if } : {}) };
	switch (s.kind) {
		case "script":
			return { ...base, type: "script", run: s.run ?? "", tools: s.tools, reads: s.reads, writes: s.writes, ...(s.repo ? { repo: s.repo } : {}), ...(s.wait ? { wait: s.wait } : {}) };
		case "action":
			return { ...base, type: "automation", run: s.run ?? "", with: s.with ?? {} };
		case "approval":
			return { ...base, type: "approval", approvers: s.approvers };
		case "wait":
			return { ...base, type: "wait", wait: s.wait! };
		case "agent":
			return { ...base, type: "agent", prompt: s.prompt ?? "", optional: s.optional, ...(s.optionalInput ? { optionalInput: s.optionalInput } : {}) };
		case "if":
			return { ...base, type: "branch", if: s.if ?? "true" };
		case "notify":
			return { ...base, type: "notify", message: s.prompt ?? "", to: [] };
	}
}

/** An action's manifest (its applied version's `action.yaml`) as a flow. Script paths stay as they were: its files go to `scripts/`. */
export function flowFromAction(m: ActionManifest, at: { id: string; slug: string; tool?: { enabled: boolean; name: string; description: string } }): FlowBundle {
	const triggers = m.triggers.map(triggerOfAction);
	const toolName = at.tool?.name || m.tool?.name;
	return {
		schema: FLOW_SCHEMA,
		name: flowNameOf(at.slug),
		title: m.title,
		description: m.description,
		kind: "workflow",
		triggers: triggers.length ? triggers : [{ type: "manual" }],
		inputs: m.inputs,
		steps: m.steps.map(stepOfAction),
		outputs: m.outputs,
		repos: m.repos,
		...(at.tool?.enabled ? { button: { label: m.title.slice(0, 100), appliesTo: [], palette: true, agentTool: true, ...(toolName ? { toolName } : {}), ...((at.tool.description || m.tool?.description) ? { toolDescription: at.tool.description || m.tool?.description } : {}) } } : {}),
		legacy: { action: at.id },
	};
}

/** A step id a health-check step may keep (monitor step ids are free text). */
const stepIdOf = (raw: string, i: number, taken: Set<string>): string => {
	let id = raw.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "").slice(0, 60) || `step-${i + 1}`;
	while (taken.has(id)) id = `${id.slice(0, 56)}-${i + 1}`;
	taken.add(id);
	return id;
};

/** A health-check flow (HTTP steps, `flow` row) as a flow: its steps, then a `health` step over all of them. */
export function flowFromMonitorFlow(row: { id: string; name: string; steps: MonitorFlowStep[]; schedule: string | null; timezone: string; environmentId: string | null; alerts: AlertSettings }): FlowBundle {
	const taken = new Set<string>();
	const steps: FlowBundleStep[] = row.steps.map((s, i) => {
		const { id, name, runIf, alwaysRun, ...request } = s;
		return { id: stepIdOf(id || name, i, taken), name: name || `${request.method} ${request.url}`.slice(0, 200), type: "http", secrets: [], logins: [], alwaysRun, ...(runIf ? { if: runIf } : {}), request };
	});
	const healthId = stepIdOf("health", steps.length, taken);
	steps.push({ id: healthId, name: "Health", type: "health", from: [], secrets: [], logins: [], alwaysRun: true });
	const schedule = row.schedule?.trim();
	const triggers: FlowTrigger[] = [{ type: "webhook" }, { type: "manual" }];
	if (schedule) triggers.unshift(/^\d+[smhd]$/.test(schedule) ? { type: "schedule", every: schedule, timezone: row.timezone } : { type: "schedule", cron: schedule, timezone: row.timezone });
	return {
		schema: FLOW_SCHEMA,
		name: flowNameOf(row.name),
		title: row.name.slice(0, 200) || "Health check",
		description: "",
		kind: "healthcheck",
		triggers,
		inputs: [],
		steps,
		outputs: [],
		repos: [],
		...(row.environmentId ? { environment: row.environmentId } : {}),
		alerts: row.alerts,
		legacy: { flow: row.id },
	};
}

/** A cron monitor as a heartbeat: a ping trigger on its schedule, and a `health` step that reads the ping. */
export function flowFromCronMonitor(row: { id: string; name: string; schedule: string; timezone: string; graceSeconds: number; maxRuntimeSeconds: number | null; alerts: AlertSettings }): FlowBundle {
	return {
		schema: FLOW_SCHEMA,
		name: flowNameOf(row.name),
		title: row.name.slice(0, 200) || "Heartbeat",
		description: "",
		kind: "heartbeat",
		triggers: [{ type: "ping", schedule: row.schedule, timezone: row.timezone, graceSeconds: row.graceSeconds, ...(row.maxRuntimeSeconds ? { maxRuntimeSeconds: row.maxRuntimeSeconds } : {}) }],
		inputs: [],
		steps: [{ id: "health", name: "Health", type: "health", from: [], secrets: [], logins: [], alwaysRun: true }],
		outputs: [],
		repos: [],
		alerts: row.alerts,
		legacy: { cron: row.id },
	};
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

/** One step's outcome as the health step reads it. */
export interface StepOutcome {
	id: string;
	status: "passed" | "failed" | "timeout" | "error" | "skipped";
	durationMs?: number | null;
}

/** What a `health` step reports for the outcomes of the steps before it. */
export function healthOfSteps(step: Extract<FlowBundleStep, { type: "health" }>, before: readonly StepOutcome[]): HealthStatus {
	const read = step.from.length ? before.filter((o) => step.from.includes(o.id)) : before;
	const ran = read.filter((o) => o.status !== "skipped");
	if (ran.length === 0) return "unknown";
	if (ran.some((o) => o.status !== "passed")) return "down";
	if (step.degradedMs !== undefined && ran.some((o) => (o.durationMs ?? 0) > step.degradedMs!)) return "degraded";
	return "up";
}

/** A heartbeat's health from its monitor status (`cron_monitor.status`). */
export function healthOfHeartbeat(status: "new" | "healthy" | "late" | "stuck" | "failed" | "paused"): HealthStatus {
	return status === "healthy" ? "up" : status === "late" ? "degraded" : status === "stuck" || status === "failed" ? "down" : "unknown";
}

const RANK: Record<HealthStatus, number> = { unknown: 0, up: 1, degraded: 2, down: 3 };

/** What a status page (or one of its components) shows for the statuses it collects: the worst; `unknown` for none. */
export function statusPageHealth(statuses: readonly HealthStatus[]): HealthStatus {
	const known = statuses.filter((s) => s !== "unknown");
	if (known.length === 0) return "unknown";
	return known.reduce((worst, s) => (RANK[s] > RANK[worst] ? s : worst), "up" as HealthStatus);
}

export { Assertion as FlowAssertion };

registerObjectSchema(FLOW_SCHEMA, FlowBundle, { kind: "flow", file: FLOW_FILE, format: "yaml" });
