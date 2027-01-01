/**
 * Runs a mod's action or system: its steps in order, each a few lines of YAML (plan 03, "Running in step 1"; plan 04).
 * Steps that only touch Yard's own data run here at 0 tokens: `query`, `create`, `set`, `delete`, `kv`, `call`, `ask`,
 * `return`. `http` goes out from the workspace's computer, only to the hosts the mod lists, with its secrets filled
 * in there (`outside.ts`). `script` runs a Bun file of the mod in a sandboxed job of the workspace's box, and `ai` is
 * one turn of the person's agent (`steps.ts`); the tokens an `ai` step spends are counted on the run.
 *
 * An action runs when someone (or an agent) runs it; a system runs on a webhook, on a schedule, on Sync now, and an
 * action listed `on: [project.ready]` when a project gets there. Every run is a `mod.run` entity with its steps,
 * timing and outcome, shown on the mod's Runs tab.
 */
import { RequestError } from "@yard/shared";
import type { ModRunResult, ModStep } from "@yard/shared/contract";
import { bindArgs, bindValue, type Scope } from "@yard/shared/view";
import type { AppDeps } from "../../deps.ts";
import { createEntity, deleteEntity, entityRow, getEntity, listStoreEntities, setComponent } from "../entities/store.ts";
import { deliverOutbox } from "../entities/systems.ts";
import { mayRead } from "@yard/shared/mod";
import { listEntities } from "../entities/list.ts";
import { activeMods, getKv, kvChanged, setKv, type ModEntry, type ModPlace } from "./catalog.ts";
import { HttpStepError, runHttpStep } from "./outside.ts";
import { AiStepError, runAiStep, runScriptStep } from "./steps.ts";
import { checkCoreCaller, coreAction, isCoreAction, runCoreAction } from "./core-actions.ts";
import { upsertExternalItem } from "../items/external.ts";

/**
 * `create` with `kind: item` (W24): an item of the project kept in step with an outside thing, for a mod that lists
 * `core.item.upsert` under needs (an org admin allows it for mods that are not Yard's own). It needs `match: Link`.
 */
export const ITEM_KIND = "item";
export const ITEM_UPSERT_NEED = "core.item.upsert";

const MAX_DEPTH = 4;
const MAX_STEPS = 50;
/** Items one `create` with `each` makes or sets. */
const MAX_EACH = 1000;
/** Items one `call` with `each` runs for: each is a whole action. */
const MAX_CALLS = 200;
/** An `if` that binds to something true; an empty list is not. */
const holds = (value: unknown): boolean => !!value && !(Array.isArray(value) && value.length === 0);

/** Projects and chats are there where the API runs in full: core actions that start or answer projects need them. */
export type RunDeps = Pick<AppDeps, "db" | "broker" | "links" | "sealed" | "secrets" | "vaults" | "agents" | "env"> & Partial<Pick<AppDeps, "containers" | "chats">>;

/** Tokens the run's `ai` steps spent. */
interface Spent {
	input: number;
	output: number;
}

export interface RunInput {
	place: ModPlace;
	/** The person the run is for: a user id; agents run as the person whose chat they are in. */
	by: string;
	action: string;
	args: Record<string, unknown>;
	/**
	 * The person said yes to the `ask` steps (and, for an action that writes, to the action). Set by the server only:
	 * from an approval it issued and the run used (`approvals.ts`), or for its own runs (systems, project events).
	 */
	approved?: boolean;
	/** May the caller write in the workspace. */
	canWrite: boolean;
	/** More values the steps can read: `$event` (a webhook's body), `$project`, `$from`. */
	scope?: Record<string, unknown>;
	/** The mod whose view or frame asked (`core` for Yard's own pages): a core action checks that mod's needs. */
	caller?: string;
}

/** What runs: an action, or a system (which always may write: an admin turned the mod on). */
interface Unit {
	name: string;
	steps: ModStep[];
	write: boolean;
	params: Record<string, { required?: boolean }>;
}

class StepFailure extends Error {}

const stepNote = (step: ModStep): string | null => {
	switch (step.type) {
		case "query":
			return step.kind ?? null;
		case "create":
			return step.kind;
		case "call":
			return step.action;
		case "kv":
			return `${step.op} ${step.key}`;
		default:
			return null;
	}
};

/** The mod that owns an action, among those on at the place. */
export async function actionOwner(deps: Pick<AppDeps, "db">, place: ModPlace, action: string): Promise<ModEntry> {
	const modId = action.split(".")[0]!;
	const on = await activeMods(deps.db, place);
	const entry = on.find((m) => m.id === modId);
	if (!entry || !entry.checked.manifest?.actions[action]) throw new RequestError(404, "action_not_found", `No action "${action}" is on here`);
	return entry;
}

const actionUnit = (entry: ModEntry, action: string): Unit => {
	const def = entry.checked.manifest?.actions[action];
	if (!def) throw new StepFailure(`${entry.id} has no action ${action}`);
	return { name: action, steps: entry.checked.steps[def.steps] ?? [], write: def.write, params: def.params };
};

const systemUnit = (entry: ModEntry, system: string): Unit => {
	const def = entry.checked.manifest?.systems[system];
	if (!def) throw new RequestError(404, "system_not_found", `${entry.id} has no system ${system}`);
	return { name: system, steps: entry.checked.steps[def.steps] ?? [], write: true, params: {} };
};

function whereFilters(where: Record<string, unknown> | undefined, scope: Scope): { type: string; field: string; value: string; anyOf?: string[] }[] {
	const out: { type: string; field: string; value: string; anyOf?: string[] }[] = [];
	for (const [path, raw] of Object.entries(where ?? {})) {
		const value = bindValue(raw, scope);
		if (value === undefined || value === null || value === "") continue;
		const match = path.match(/^((?:[a-z][a-z0-9-]*\.)?[A-Z][A-Za-z0-9]*)\.([A-Za-z0-9_.]+)$/);
		if (!match) throw new StepFailure(`"${path}" is not Component.field`);
		// A list matches any of its values (`Review.state: [plan, work]`), as a view's query does.
		if (Array.isArray(value)) {
			const anyOf = value.filter((v) => v !== undefined && v !== null && v !== "").map(String);
			if (anyOf.length) out.push({ type: match[1]!, field: match[2]!, value: anyOf[0]!, anyOf });
			continue;
		}
		out.push({ type: match[1]!, field: match[2]!, value: String(value) });
	}
	return out;
}

/** May the mod write entities of this kind: its own, or any with `core.entity.set` under needs; items with `core.item.upsert`. */
function mayWriteKind(entry: ModEntry, kind: string): boolean {
	const needs = entry.checked.manifest?.needs ?? [];
	if (kind === ITEM_KIND) return needs.includes(ITEM_UPSERT_NEED);
	return kind.startsWith(`${entry.id}.`) || needs.includes("core.entity.set");
}

/** May the mod set these components on an entity of another kind: each must be listed under `writes`. */
function maySetOn(entry: ModEntry, kind: string, components: string[]): string | null {
	if (mayWriteKind(entry, kind)) return null;
	const writes = entry.checked.manifest?.writes ?? [];
	const not = components.filter((c) => !writes.includes(c));
	return not.length ? `${entry.id} may only change its own kinds, or the components it lists under writes; not ${not.join(", ")} on ${kind}` : null;
}

async function runSteps(deps: RunDeps, input: RunInput, entry: ModEntry, unit: Unit, args: Record<string, unknown>, depth: number, log: ModRunResult["steps"], touched: string[], spent: Spent): Promise<{ status: ModRunResult["status"]; result: unknown; ask: string | null }> {
	const manifest = entry.checked.manifest!;
	for (const [name, param] of Object.entries(unit.params)) {
		if (param.required && (args[name] === undefined || args[name] === null || args[name] === "")) throw new StepFailure(`${name} is required`);
	}
	const { db } = deps;
	const { place } = input;
	const scope: Scope = { $project: place.projectId ? { id: place.projectId } : null, $workspace: { id: place.workspaceId }, ...input.scope, ...args, $args: args, $me: { id: input.by }, $now: new Date().toISOString() };
	for (const [key, value] of Object.entries(args)) scope[`$${key}`] = value;
	const writer = `mod:${entry.id}`;
	const needWrite = () => {
		if (!unit.write) throw new StepFailure(`${unit.name} is not marked write, so it cannot change data`);
		if (!input.canWrite) throw new StepFailure("You have view-only access to this workspace");
	};

	for (const step of unit.steps.slice(0, MAX_STEPS)) {
		const started = performance.now();
		const record = (ok: boolean, note: string | null) => log.push({ type: step.type, id: step.id ?? null, ms: Math.round(performance.now() - started), ok, note });
		let out: unknown;
		let note = stepNote(step);
		try {
			switch (step.type) {
				case "query": {
					const kind = step.kind ? String(bindValue(step.kind, scope)) : undefined;
					// Its own kinds, and Yard's that it lists as `read: <kind>` and an org admin allowed (as its views read).
					if (kind && !mayRead(entry.id, manifest.needs, kind)) throw new StepFailure(`${entry.id} does not list read: ${kind} under needs${entry.source !== "byyard" ? ", or an org admin has not allowed it" : ""}`);
					const limit = step.limit ?? 50;
					out = (await listEntities(db, { workspaceId: place.workspaceId, kind, where: whereFilters(step.where, scope), limit }, { userId: input.by })).slice(0, limit);
					break;
				}
				case "create": {
					needWrite();
					if (!mayWriteKind(entry, step.kind)) throw new StepFailure(`${entry.id} may only make its own kinds, not ${step.kind}`);
					if (step.updated && !step.match) throw new StepFailure("updated needs match: Link");
					const createOne = async (itemScope: Scope): Promise<{ id: string; kind: string; matched?: true; skipped?: true }> => {
						const components = bindArgs(step.components, itemScope);
						const link = step.match === "Link" ? (components.Link as { service?: unknown; externalId?: unknown; syncedAt?: unknown } | undefined) : undefined;
						if (step.match && (!link?.service || !link.externalId)) throw new StepFailure("match: Link needs a Link with service and externalId");
						// When the outside thing changed: kept on its Link, so an older update than the one kept is skipped.
						const raw = step.updated ? bindValue(step.updated, itemScope) : undefined;
						const changed = raw === undefined || raw === null || raw === "" ? null : Date.parse(String(raw));
						if (step.updated && changed !== null && Number.isNaN(changed)) throw new StepFailure(`updated: "${String(raw).slice(0, 60)}" is not a time`);
						if (link && changed !== null) components.Link = { ...link, syncedAt: new Date(changed).toISOString() };
						if (step.kind === ITEM_KIND) {
							if (!link) throw new StepFailure("kind: item needs match: Link");
							const text = (components.Title as { text?: unknown } | undefined)?.text;
							const status = components.Status as { state?: unknown; label?: unknown } | undefined;
							const linkUrl = (link as { url?: unknown }).url;
							const kept = await upsertExternalItem(
								deps,
								{ orgId: place.orgId, projectId: place.workspaceId, mod: entry.id, createdBy: input.by.startsWith("agent:") || input.by.startsWith("mod:") ? null : input.by },
								{
									service: String(link.service),
									externalId: String(link.externalId),
									url: typeof linkUrl === "string" ? linkUrl : null,
									title: typeof text === "string" ? text : String(link.externalId),
									changed,
									state: status?.state === undefined || status.state === null ? null : String(status.state),
									label: status?.label === undefined || status.label === null ? null : String(status.label),
								},
							);
							// Not in `touched`: that list is the entity store's outbox; items publish on the project topic themselves.
							return kept.skipped ? { id: kept.id, kind: ITEM_KIND, matched: true, skipped: true } : kept.made ? { id: kept.id, kind: ITEM_KIND } : { id: kept.id, kind: ITEM_KIND, matched: true };
						}
						if (link) {
							const where = [
								{ type: "Link", field: "service", value: String(link.service) },
								{ type: "Link", field: "externalId", value: String(link.externalId) },
							];
							const [found] = await listStoreEntities(db, { workspaceId: place.workspaceId, kind: step.kind, where, limit: 1 }, null);
							if (found) {
								const kept = (found.components.Link?.data as { syncedAt?: string } | undefined)?.syncedAt;
								if (changed !== null && kept && Date.parse(kept) >= changed) return { id: found.id, kind: found.kind, matched: true, skipped: true };
								for (const [type, data] of Object.entries(components)) await setComponent(db, place.workspaceId, found.id, { type, data, by: writer });
								touched.push(found.id);
								return { id: found.id, kind: found.kind, matched: true };
							}
						}
						const row = await createEntity(db, { orgId: place.orgId, workspaceId: place.workspaceId, kind: step.kind, components, by: writer, createdBy: input.by.startsWith("agent:") ? null : input.by });
						touched.push(row.id);
						return { id: row.id, kind: row.kind };
					};
					if (step.each === undefined) {
						out = await createOne(scope);
						break;
					}
					const items = bindValue(step.each, scope) ?? [];
					if (!Array.isArray(items)) throw new StepFailure(`each: ${step.each} is not a list`);
					if (items.length > MAX_EACH) throw new StepFailure(`each: ${items.length} items, more than ${MAX_EACH}`);
					const done = { made: 0, set: 0, skipped: 0, ids: [] as string[] };
					for (const item of items) {
						const one = await createOne({ ...scope, item, $item: item });
						done.ids.push(one.id);
						if (one.skipped) done.skipped++;
						else if (one.matched) done.set++;
						else done.made++;
					}
					out = done;
					note = `${step.kind} × ${items.length}: ${done.made} made, ${done.set} set, ${done.skipped} not newer`;
					break;
				}
				case "set": {
					needWrite();
					// `$current` is the entity as it was, so a step can add to a list (`union($current.Tags.tags, "x")`).
					const setOne = async (itemScope: Scope) => {
						const id = String(bindValue(step.entity, itemScope) ?? "");
						const row = await entityRow(db, id);
						if (!row || row.workspaceId !== place.workspaceId) throw new StepFailure(`No entity ${id}`);
						const current = await getEntity(db, place.workspaceId, id, { userId: input.by });
						const components = bindArgs(step.components, { ...itemScope, $current: current });
						const refused = maySetOn(entry, row.kind, Object.keys(components));
						if (refused) throw new StepFailure(refused);
						for (const [type, data] of Object.entries(components)) await setComponent(db, place.workspaceId, id, { type, data, by: writer });
						touched.push(id);
						return getEntity(db, place.workspaceId, id, { userId: input.by });
					};
					if (step.each === undefined) {
						out = await setOne(scope);
						break;
					}
					const items = bindValue(step.each, scope) ?? [];
					if (!Array.isArray(items)) throw new StepFailure(`each: ${step.each} is not a list`);
					if (items.length > MAX_EACH) throw new StepFailure(`each: ${items.length} items, more than ${MAX_EACH}`);
					for (const item of items) await setOne({ ...scope, item, $item: item });
					out = { set: items.length };
					note = `set × ${items.length}`;
					break;
				}
				case "delete": {
					needWrite();
					const id = String(bindValue(step.entity, scope) ?? "");
					const row = await entityRow(db, id);
					if (!row || row.workspaceId !== place.workspaceId) throw new StepFailure(`No entity ${id}`);
					if (!mayWriteKind(entry, row.kind)) throw new StepFailure(`${entry.id} may only delete its own kinds, not ${row.kind}`);
					await deleteEntity(db, place.workspaceId, id, writer);
					touched.push(id);
					out = { id };
					break;
				}
				case "kv": {
					const kvPlace = { orgId: place.orgId, modId: entry.id, scope: step.scope, userId: input.by, projectId: place.projectId };
					const key = String(bindValue(step.key, scope));
					if (step.op === "get") out = (await getKv(db, kvPlace, key))?.value ?? null;
					else {
						if (step.scope !== "member") needWrite();
						await setKv(db, kvPlace, key, step.op === "delete" ? null : bindArgs({ v: step.value }, scope).v, step.ttl);
						kvChanged(deps.broker, { ...kvPlace, workspaceId: place.workspaceId }, key);
						out = null;
					}
					break;
				}
				case "call": {
					if (depth >= MAX_DEPTH) throw new StepFailure("Actions call each other too deeply");
					const target = step.action;
					if (!target.startsWith(`${entry.id}.`) && !manifest.needs.includes(target)) throw new StepFailure(`${entry.id} does not list ${target} under needs${isCoreAction(target) && entry.source !== "byyard" ? ", or an org admin has not allowed it" : ""}`);
					let callOne: (itemScope: Scope) => Promise<{ status: ModRunResult["status"]; result: unknown; ask: string | null }>;
					if (isCoreAction(target)) {
						const core = coreAction(target);
						if (core.write && !unit.write) throw new StepFailure(`${unit.name} is not marked write, so it cannot call ${target}, which changes data`);
						callOne = async (itemScope) => ({ status: "done", result: await runCoreAction({ deps, place, by: input.by }, target, bindArgs(step.with, itemScope)), ask: null });
					} else {
						const owner = await actionOwner(deps, place, target);
						const called = actionUnit(owner, target);
						// A write action is approved where it starts: an action that reads cannot reach one, or an agent could change data with no person asked.
						if (called.write && !unit.write) throw new StepFailure(`${unit.name} is not marked write, so it cannot call ${target}, which changes data`);
						callOne = (itemScope) => runSteps(deps, input, owner, called, bindArgs(step.with, itemScope), depth + 1, log, touched, spent);
					}
					if (step.each === undefined) {
						if (step.if !== undefined && !holds(bindValue(step.if, scope))) {
							out = null;
							note = `${target}: skipped`;
							break;
						}
						const inner = await callOne(scope);
						if (inner.status !== "done") return inner;
						out = inner.result;
						break;
					}
					const items = bindValue(step.each, scope) ?? [];
					if (!Array.isArray(items)) throw new StepFailure(`each: ${step.each} is not a list`);
					if (items.length > MAX_CALLS) throw new StepFailure(`each: ${items.length} items, more than ${MAX_CALLS}`);
					const ran: unknown[] = [];
					const results: unknown[] = [];
					const failed: { item: unknown; error: string }[] = [];
					for (const item of items) {
						const itemScope: Scope = { ...scope, item, $item: item, $done: ran };
						if (step.if !== undefined && !holds(bindValue(step.if, itemScope))) continue;
						ran.push(item);
						try {
							const inner = await callOne(itemScope);
							if (inner.status === "done") results.push(inner.result);
							else failed.push({ item, error: inner.status === "waiting" ? "waits for a person's yes" : "failed" });
						} catch (err) {
							failed.push({ item, error: err instanceof Error ? err.message : String(err) });
						}
					}
					out = { ran: ran.length, results, failed };
					note = `${target} × ${ran.length}${failed.length ? `: ${failed.length} failed` : ""}`;
					break;
				}
				case "ask": {
					if (!input.approved) {
						record(true, "waiting for a yes");
						return { status: "waiting", result: null, ask: String(bindValue(step.text, scope)) };
					}
					out = true;
					break;
				}
				case "return": {
					const value = bindArgs({ v: step.value }, scope).v;
					record(true, null);
					return { status: "done", result: value, ask: null };
				}
				case "fail": {
					const hit = step.if === undefined ? true : bindValue(step.if, scope);
					if (hit && !(Array.isArray(hit) && hit.length === 0)) throw new StepFailure(String(bindValue(step.text, scope)));
					out = null;
					break;
				}
				case "http": {
					const done = await runHttpStep(deps, place, input.by, entry, step, scope);
					out = done.out;
					note = done.note;
					break;
				}
				case "script": {
					const done = await runScriptStep(deps, place, input.by, entry, step, scope);
					out = done.out;
					note = done.note;
					break;
				}
				case "ai": {
					const done = await runAiStep(deps, place, input.by, step, scope);
					spent.input += done.tokens?.input ?? 0;
					spent.output += done.tokens?.output ?? 0;
					out = done.out;
					note = done.note;
					break;
				}
			}
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			if (err instanceof AiStepError) {
				spent.input += err.tokens.input;
				spent.output += err.tokens.output;
			}
			record(false, err instanceof HttpStepError && err.note ? err.note : message);
			throw err instanceof StepFailure ? err : new StepFailure(message);
		}
		record(true, note);
		if (step.id) {
			scope[step.id] = out;
			scope[`$${step.id}`] = out;
		}
		scope.$last = out;
	}
	return { status: "done", result: scope.$last ?? null, ask: null };
}

/** Runs a unit and keeps the run as a `mod.run` entity. */
async function runAndRecord(deps: RunDeps, input: RunInput, entry: ModEntry, unit: Unit, trigger: string | null): Promise<ModRunResult> {
	const log: ModRunResult["steps"] = [];
	const touched: string[] = [];
	const spent: Spent = { input: 0, output: 0 };
	const started = Date.now();
	let outcome: { status: ModRunResult["status"]; result: unknown; ask: string | null };
	let error: string | null = null;
	try {
		outcome = await runSteps(deps, input, entry, unit, input.args, 0, log, touched, spent);
	} catch (err) {
		error = err instanceof Error ? err.message : String(err);
		outcome = { status: "failed", result: null, ask: null };
	}
	const lines = log.map((s, i) => `| ${i + 1} | ${s.type}${s.id ? ` (${s.id})` : ""} | ${s.ok ? "ok" : "failed"} | ${s.ms} ms | ${(s.note ?? "").replace(/\|/g, "\\|").slice(0, 200)} |`);
	const total = spent.input + spent.output;
	const tokenNote = total ? `${total} tokens (${spent.input} in, ${spent.output} out)` : "0 tokens";
	const markdown = [`${unit.name}${trigger ? ` on ${trigger}` : ""} by ${input.by}, ${Date.now() - started} ms, ${tokenNote}.`, "", "| # | Step | | Time | Note |", "| --- | --- | --- | --- | --- |", ...lines, ...(error ? ["", `Failed: ${error}`] : [])].join("\n");
	const run = await createEntity(deps.db, {
		orgId: input.place.orgId,
		workspaceId: input.place.workspaceId,
		kind: "mod.run",
		components: {
			Title: { text: `${unit.name}: ${outcome.status}` },
			Status: { state: outcome.status, label: outcome.status === "done" ? "Done" : outcome.status === "waiting" ? "Waiting" : "Failed", tone: outcome.status === "done" ? "success" : outcome.status === "waiting" ? "info" : "danger" },
			Text: { markdown },
			Tags: { tags: [entry.id, unit.name, ...(trigger ? [trigger] : [])] },
			// The steps as data too, for Report broken.
			RunLog: { steps: log.slice(0, 400).map((s) => ({ ...s, note: s.note?.slice(0, 2000) ?? null })), error: error?.slice(0, 4000) ?? null, trigger, tokens: spent },
			Context: { contextual: false, keptAs: ["link"] },
		},
		by: `mod:${entry.id}`,
		createdBy: input.by.startsWith("agent:") ? null : input.by,
	});
	await deliverOutbox(deps, { entityIds: [run.id, ...touched] });
	return { runId: run.id, status: outcome.status, result: outcome.result ?? null, error, steps: log, tokens: total, inputTokens: spent.input, outputTokens: spent.output, ask: outcome.ask };
}

/** Runs an action of a mod that is on at the place, and records the run. */
export async function runModAction(deps: RunDeps, input: RunInput, trigger: string | null = null): Promise<ModRunResult> {
	if (isCoreAction(input.action)) return runCore(deps, input);
	const entry = await actionOwner(deps, input.place, input.action);
	const def = entry.checked.manifest!.actions[input.action]!;
	if (def.write && !input.canWrite) throw new RequestError(403, "forbidden", "You have view-only access to this workspace.");
	/** A By Yard action that keeps to the store may write without asking (`asks: false`; checkModFiles holds it to that). */
	const unasked = def.asks === false && entry.source === "byyard";
	if (unasked) input = { ...input, approved: true };
	if (def.write && !input.approved) throw new RequestError(409, "needs_approval", `${def.label ?? input.action} changes data; a person confirms it first (an approval from POST …/mod-actions/${input.action}/approvals, sent as approval)`);
	return runAndRecord(deps, input, entry, actionUnit(entry, input.action), trigger);
}

/**
 * Yard's own action (`core-actions.ts`) run for a person: by a mod's view or frame (its `caller`, whose needs are
 * checked), or Yard's own page. One that writes needs the person's approval, like a mod's.
 */
async function runCore(deps: RunDeps, input: RunInput): Promise<ModRunResult> {
	const def = coreAction(input.action);
	if (input.caller) await checkCoreCaller(deps, input.place, input.caller, input.action);
	if (def.write && !input.canWrite) throw new RequestError(403, "forbidden", "You have view-only access to this workspace.");
	if (def.write && !input.approved) throw new RequestError(409, "needs_approval", `${def.label} changes data; a person confirms it first (an approval from POST …/mod-actions/${input.action}/approvals, sent as approval)`);
	const started = Date.now();
	const result = await runCoreAction({ deps, place: input.place, by: input.by }, input.action, input.args);
	return { runId: "", status: "done", result: result ?? null, error: null, steps: [{ type: "call", id: null, ms: Date.now() - started, ok: true, note: input.action }], tokens: 0, ask: null };
}

/** Runs a system of a mod (a webhook's event, a schedule, Sync now) as `by`, and records the run. */
export async function runModSystem(deps: RunDeps, input: Omit<RunInput, "action" | "approved" | "canWrite"> & { entry: ModEntry; system: string; trigger: string }): Promise<ModRunResult> {
	const unit = systemUnit(input.entry, input.system);
	return runAndRecord(deps, { ...input, action: input.system, approved: true, canWrite: true }, input.entry, unit, input.trigger);
}
