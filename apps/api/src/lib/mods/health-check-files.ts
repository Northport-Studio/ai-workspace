/**
 * The health-checks mod's config as files (prototype `mod-config`): each flow of a workspace is
 * `checks/<name>.yaml`, read from the flow as it is now and written back when a draft of the mod that changes it is
 * approved (`drafts.ts` → file sources). The files carry the flow's id, so renaming one keeps its run history.
 *
 * ```yaml
 * id: flw_…            # left out in a new file: approving it makes the flow
 * name: Checkout works
 * schedule: 5m         # left out: only when run by hand
 * environment: staging # by name; its values and secrets stay in the environment, never in the file
 * active: true
 * steps:
 *   - name: Log in
 *     post: "{{env.HOST}}/api/login"   # or method: POST + url: …
 *     body: '{"user": "{{env.TEST_USER}}"}'
 *     retries: 1
 *     assertions: [{ type: status_code, expected: 200 }]
 * ```
 *
 * Only the workspace's own flows are files: a project's draft flows stay with their project until merged. Alerts are
 * kept on the flow and not in the file.
 */
import { scheduleProblem } from "@yard/monitors";
import { RequestError } from "@yard/shared";
import { FlowStep as FlowStepSchema, type FlowStep, type ModFiles, type ModProblem } from "@yard/shared/contract";
import { applyModChanges } from "@yard/shared/mod";
import { and, eq, isNull } from "drizzle-orm";
import type { AppDeps } from "../../deps.ts";
import { flow, monitorEnvironment } from "../../db/schema/index.ts";
import type { FlowRow } from "../monitors/flows.ts";
import type { ModFileSource } from "./drafts.ts";

export const HEALTH_CHECKS_MOD = "health-checks";
export const CHECKS_DIR = "checks/";
export const ownsCheckPath = (path: string): boolean => path.startsWith(CHECKS_DIR);

/** A check as its file says it. */
export interface CheckFile {
	id: string | null;
	name: string;
	schedule: string | null;
	timezone: string;
	environment: string | null;
	active: boolean;
	steps: FlowStep[];
}

const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"] as const;
const FILE_KEYS = new Set(["id", "name", "schedule", "timezone", "environment", "active", "draft", "steps"]);
const STEP_KEYS = new Set([...Object.keys(FlowStepSchema.shape), ...METHODS]);
const STEP_DEFAULTS = FlowStepSchema.parse({ id: "s", name: "s", method: "GET", url: "s" }) as Record<string, unknown>;

/** `checks/checkout-works.yaml`; two checks with one name are told apart by the end of their id. */
export function checkPath(name: string, id: string, taken: Set<string>): string {
	const slug =
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 60) || "check";
	let path = `${CHECKS_DIR}${slug}.yaml`;
	if (taken.has(path)) path = `${CHECKS_DIR}${slug}-${id.slice(-6).toLowerCase()}.yaml`;
	taken.add(path);
	return path;
}

function renderStep(step: FlowStep, index: number): Record<string, unknown> {
	const out: Record<string, unknown> = { name: step.name };
	if (step.id !== `s${index + 1}`) out.id = step.id;
	out[step.method.toLowerCase()] = step.url;
	for (const [key, value] of Object.entries(step)) {
		if (key === "id" || key === "name" || key === "method" || key === "url") continue;
		if (JSON.stringify(value) !== JSON.stringify(STEP_DEFAULTS[key])) out[key] = value;
	}
	return out;
}

/** A flow as the text of its file. */
export function renderCheck(row: Pick<FlowRow, "id" | "name" | "schedule" | "timezone" | "active" | "liveAt" | "steps">, environment: string | null): string {
	const doc: Record<string, unknown> = { id: row.id, name: row.name };
	if (row.schedule) doc.schedule = row.schedule;
	if (row.timezone !== "UTC") doc.timezone = row.timezone;
	if (environment) doc.environment = environment;
	doc.active = row.active;
	// Said, not set: a draft is turned on on its own page.
	if (!row.liveAt) doc.draft = true;
	doc.steps = row.steps.map(renderStep);
	const text = Bun.YAML.stringify(doc, null, 2);
	return text.endsWith("\n") ? text : `${text}\n`;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function parseStep(raw: unknown, index: number): FlowStep {
	const where = `step ${index + 1}`;
	if (!isObject(raw)) throw new Error(`${where} is not a list of fields`);
	const unknown = Object.keys(raw).filter((key) => !STEP_KEYS.has(key));
	if (unknown.length) throw new Error(`${where}: unknown ${unknown.length === 1 ? "field" : "fields"} ${unknown.join(", ")}`);
	const given = METHODS.filter((m) => raw[m] !== undefined);
	if (given.length > 1 || (given.length === 1 && (raw.method !== undefined || raw.url !== undefined))) throw new Error(`${where}: give one of ${METHODS.join(", ")}, or method and url`);
	const { get: _g, post: _po, put: _pu, patch: _pa, delete: _d, head: _h, options: _o, ...rest } = raw;
	const method = given[0] ? given[0].toUpperCase() : typeof raw.method === "string" ? raw.method.toUpperCase() : raw.method;
	const url = given[0] ? raw[given[0]] : raw.url;
	const body = isObject(raw.body) || Array.isArray(raw.body) ? JSON.stringify(raw.body) : raw.body;
	const parsed = FlowStepSchema.safeParse({ ...rest, id: raw.id ?? `s${index + 1}`, name: raw.name ?? `Step ${index + 1}`, method, url, ...(body === undefined ? {} : { body }) });
	if (!parsed.success) {
		const issue = parsed.error.issues[0]!;
		throw new Error(`${where}: ${issue.path.join(".") || "step"}: ${issue.message}`);
	}
	return parsed.data;
}

/** A file's text as a check; throws an `Error` that says what is wrong, in words for the file's reader. */
export function parseCheck(text: string): CheckFile {
	let doc: unknown;
	try {
		doc = Bun.YAML.parse(text);
	} catch (err) {
		throw new Error(`not YAML: ${err instanceof Error ? err.message : String(err)}`);
	}
	if (!isObject(doc)) throw new Error("a check is a list of fields: name, schedule, environment, active, steps");
	const unknown = Object.keys(doc).filter((key) => !FILE_KEYS.has(key));
	if (unknown.length) throw new Error(`unknown ${unknown.length === 1 ? "field" : "fields"} ${unknown.join(", ")}`);
	const text_ = (key: string): string | null => {
		const value = doc[key];
		if (value === undefined || value === null) return null;
		if (typeof value !== "string" && typeof value !== "number") throw new Error(`${key} is a text`);
		return String(value);
	};
	const name = text_("name")?.trim();
	if (!name) throw new Error("name is missing");
	if (name.length > 200) throw new Error("name is longer than 200 characters");
	const active = doc.active ?? true;
	if (typeof active !== "boolean") throw new Error("active is true or false");
	const steps = doc.steps ?? [];
	if (!Array.isArray(steps)) throw new Error("steps is a list");
	if (steps.length > 50) throw new Error("a check has at most 50 steps");
	const schedule = text_("schedule");
	const timezone = text_("timezone") ?? "UTC";
	const problem = schedule ? scheduleProblem(schedule, timezone) : null;
	if (problem) throw new Error(`schedule: ${problem}`);
	return { id: text_("id"), name, schedule, timezone, environment: text_("environment"), active, steps: steps.map(parseStep) };
}

/** Problems of the check files among `files`, one per file, and an id given to two files. */
export function checkProblems(files: ModFiles): ModProblem[] {
	const problems: ModProblem[] = [];
	const ids = new Map<string, string>();
	for (const [path, text] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
		if (!ownsCheckPath(path)) continue;
		if (!/^checks\/[a-z0-9][a-z0-9._-]*\.ya?ml$/.test(path)) {
			problems.push({ path, message: "A check is a file checks/<name>.yaml (lowercase letters, digits, - and _)" });
			continue;
		}
		try {
			const check = parseCheck(text);
			if (check.id && ids.has(check.id)) problems.push({ path, message: `id ${check.id} is also in ${ids.get(check.id)}: give a copy no id` });
			else if (check.id) ids.set(check.id, path);
		} catch (err) {
			problems.push({ path, message: err instanceof Error ? err.message : String(err) });
		}
	}
	return problems;
}

/** The checks of a workspace and their files. */
async function readChecks(deps: Pick<AppDeps, "db">, workspaceId: string): Promise<{ files: ModFiles; byPath: Map<string, FlowRow> }> {
	const rows = await deps.db
		.select()
		.from(flow)
		.where(and(eq(flow.workspaceId, workspaceId), isNull(flow.containerId)))
		.orderBy(flow.createdAt);
	const envs = await deps.db.select({ id: monitorEnvironment.id, name: monitorEnvironment.name }).from(monitorEnvironment).where(eq(monitorEnvironment.workspaceId, workspaceId));
	const envName = new Map(envs.map((e) => [e.id, e.name]));
	const files: ModFiles = {};
	const byPath = new Map<string, FlowRow>();
	const taken = new Set<string>();
	for (const row of rows) {
		const path = checkPath(row.name, row.id, taken);
		files[path] = renderCheck(row, row.environmentId ? (envName.get(row.environmentId) ?? null) : null);
		byPath.set(path, row);
	}
	return { files, byPath };
}

/**
 * Writes changed check files to the flows: a file with a known id updates that flow, one without (or with an id no
 * longer there) makes a live flow, and a flow whose file is gone is deleted. Everything is checked before anything
 * is written; a flow changed since `since` (when the draft was made) refuses the whole change as stale.
 */
async function applyChecks(deps: Pick<AppDeps, "db" | "monitors">, ws: { orgId: string; workspaceId: string; userId: string }, changes: Record<string, string | null>, since: Date): Promise<void> {
	const { files: current, byPath } = await readChecks(deps, ws.workspaceId);
	const next = applyModChanges(current, Object.fromEntries(Object.entries(changes).filter(([path]) => ownsCheckPath(path))));
	const problems = checkProblems(next);
	if (problems.length) throw new RequestError(400, "mod_has_problems", problems.map((p) => `${p.path}: ${p.message}`).join("; "));

	const flows = new Map([...byPath.values()].map((row) => [row.id, row]));
	const envs = await deps.db.select({ id: monitorEnvironment.id, name: monitorEnvironment.name }).from(monitorEnvironment).where(eq(monitorEnvironment.workspaceId, ws.workspaceId));
	const envId = (name: string | null, path: string): string | null => {
		if (!name) return null;
		const env = envs.find((e) => e.name === name);
		if (!env) throw new RequestError(400, "unknown_environment", `${path}: no environment "${name}" in this workspace`);
		return env.id;
	};
	const stale = (row: FlowRow) => {
		if (row.updatedAt.getTime() > since.getTime()) throw new RequestError(409, "draft_stale", `Changed since this draft was made: ${row.name}`);
	};

	const kept = new Set<string>();
	const writes: (() => Promise<unknown>)[] = [];
	for (const [path, text] of Object.entries(next)) {
		if (!ownsCheckPath(path)) continue;
		const check = parseCheck(text);
		const row = check.id ? flows.get(check.id) : undefined;
		if (row) kept.add(row.id);
		if (current[path] === text && byPath.get(path)?.id === row?.id) continue;
		const environmentId = envId(check.environment, path);
		if (row) {
			stale(row);
			writes.push(() => deps.monitors.flows.update(row, { name: check.name, steps: check.steps, schedule: check.schedule, timezone: check.timezone, active: check.active, environmentId }));
		} else {
			writes.push(() => deps.monitors.flows.create({ id: ws.workspaceId, orgId: ws.orgId }, { name: check.name, steps: check.steps, schedule: check.schedule, timezone: check.timezone, active: check.active, environmentId }, ws.userId));
		}
	}
	for (const row of flows.values()) {
		if (kept.has(row.id)) continue;
		stale(row);
		writes.push(() => deps.monitors.flows.remove(row));
	}
	for (const write of writes) await write();
}

/** The health-checks mod's file source, for `registerModFileSource`. */
export function healthCheckSource(deps: Pick<AppDeps, "db" | "monitors">): ModFileSource {
	return {
		owns: ownsCheckPath,
		read: async (place) => (await readChecks(deps, place.workspaceId)).files,
		check: checkProblems,
		apply: (place, changes, opts) => applyChecks(deps, place, changes, opts.since),
	};
}
