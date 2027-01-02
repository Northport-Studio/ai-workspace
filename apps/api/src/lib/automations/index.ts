/**
 * The automation index (A54, DM20): one `automation` row per `.yard/automations/<slug>.flow` bundle. Indexing turns
 * what there was (actions, health-check flows, cron monitors) into flows; until cut-over the old rows stay the ones that
 * run (webhooks `/v1/hooks/flows/<token>` and pings `/v1/ping/<token>` still read `flow` and `cron_monitor`), and the
 * list reads both (dual read): indexed rows, then legacy rows not indexed yet. Folders on the computer nobody made in
 * the app are indexed as drafts by `disk.ts`.
 */
import { type AutomationSummary, FlowBundle, flowBundleDir, flowFromAction, flowFromCronMonitor, flowFromMonitorFlow, healthOfHeartbeat, type FlowBundle as Flow, type HealthStatus } from "@yard/shared/contract";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { action, actionSecret, actionVersion, automation, automationRun, automationVersion, cronMonitor, flow, object, project } from "../../db/schema/index.ts";
import { pick } from "../actions/secrets.ts";
import { makersOf } from "../agent-work.ts";
import { ensureObject } from "../objects.ts";

export type AutomationRow = typeof automation.$inferSelect;

/** The legacy row an automation was made from, and the flow made of it. */
interface Legacy {
	legacyId: string;
	flow: Flow;
	enabled: boolean;
	ownerId: string | null;
	webhookToken?: string | null;
	pingToken?: string | null;
	nextRunAt?: Date | null;
	runsOn?: string | null;
}

/** The actions, health-check flows and cron monitors of a project as flows, in a stable order. */
export async function legacyAutomationsOf(db: Db, projectId: string): Promise<Legacy[]> {
	const out: Legacy[] = [];
	const actions = await db
		.select({ a: action, manifest: actionVersion.manifest })
		.from(action)
		.leftJoin(actionVersion, eq(actionVersion.id, action.currentVersionId))
		.where(and(eq(action.workspaceId, projectId), isNull(action.archivedAt)))
		.orderBy(asc(action.createdAt), asc(action.id));
	for (const { a, manifest } of actions) {
		// An action that never had a valid manifest applied has nothing to run; it is listed as it is (dual read).
		if (!manifest) continue;
		const f = flowFromAction(manifest, { id: a.id, slug: a.slug, tool: { enabled: a.toolEnabled, name: a.toolName, description: a.toolDescription } });
		out.push({ legacyId: a.id, flow: f, enabled: !a.pausedAt, ownerId: a.createdBy, runsOn: a.runnerId });
	}
	for (const r of await db.select().from(flow).where(eq(flow.workspaceId, projectId)).orderBy(asc(flow.createdAt), asc(flow.id))) {
		out.push({ legacyId: r.id, flow: flowFromMonitorFlow(r), enabled: r.active, ownerId: r.createdBy, webhookToken: r.webhookToken, nextRunAt: r.nextRunAt });
	}
	for (const r of await db.select().from(cronMonitor).where(eq(cronMonitor.workspaceId, projectId)).orderBy(asc(cronMonitor.createdAt), asc(cronMonitor.id))) {
		out.push({ legacyId: r.id, flow: flowFromCronMonitor(r), enabled: r.active, ownerId: r.createdBy, pingToken: r.pingToken, nextRunAt: r.nextExpectedAt });
	}
	return out;
}

/** A slug not yet taken in the project (`site-up`, `site-up-2`…). */
export function freeSlug(want: string, taken: Set<string>): string {
	let slug = want;
	for (let n = 2; taken.has(slug); n++) slug = `${want.slice(0, 60)}-${n}`;
	taken.add(slug);
	return slug;
}

/**
 * Indexes one legacy row: its `object` (kind `automation`, ref the legacy id, as the object backfill made actions'),
 * its `automation` row (pending a bundle) and version 1. Nothing is written for a row indexed before.
 */
async function indexOne(db: Db, orgId: string, projectId: string, l: Legacy, taken: Set<string>): Promise<boolean> {
	const [had] = await db.select({ id: automation.objectId }).from(automation).where(sql`${automation.legacyIds} @> array[${l.legacyId}]::text[]`);
	if (had) return false;
	const slug = freeSlug(l.flow.name, taken);
	const spec = FlowBundle.parse({ ...l.flow, name: slug });
	const objectId = await ensureObject(db, { kind: "automation", refId: l.legacyId, orgId, projectId, title: spec.title, path: flowBundleDir(slug) });
	const inserted = await db
		.insert(automation)
		.values({
			objectId,
			orgId,
			projectId,
			slug,
			kind: spec.kind,
			enabled: l.enabled,
			trigger: spec.triggers,
			spec,
			nextRunAt: l.nextRunAt ?? null,
			runsOn: l.runsOn ?? null,
			ownerId: l.ownerId,
			webhookToken: l.webhookToken ?? null,
			pingToken: l.pingToken ?? null,
			button: spec.button ?? null,
			legacyIds: [l.legacyId],
			path: flowBundleDir(slug),
		})
		.onConflictDoNothing()
		.returning({ id: automation.objectId });
	if (!inserted.length) return false;
	await db.insert(automationVersion).values({ objectId, number: 1, spec, createdBy: l.ownerId }).onConflictDoNothing();
	return true;
}

/** Indexes every not-yet-indexed action, flow and cron monitor of a project; how many it added. Idempotent. */
export async function indexLegacyAutomations(db: Db, projectId: string, onEach?: (done: number, total: number) => Promise<void>): Promise<number> {
	const [p] = await db.select({ orgId: project.orgId }).from(project).where(eq(project.id, projectId));
	if (!p) return 0;
	const legacy = await legacyAutomationsOf(db, projectId);
	const taken = new Set((await db.select({ slug: automation.slug }).from(automation).where(eq(automation.projectId, projectId))).map((r) => r.slug));
	let added = 0;
	for (const [i, l] of legacy.entries()) {
		if (await indexOne(db, p.orgId, projectId, l, taken)) added++;
		await onEach?.(i + 1, legacy.length);
	}
	return added;
}

const legacyOf = (ids: readonly string[]): AutomationSummary["legacy"] => {
	const out: AutomationSummary["legacy"] = {};
	for (const id of ids) {
		if (id.startsWith("act_")) out.action = id;
		else if (id.startsWith("flw_")) out.flow = id;
		else if (id.startsWith("cmon_")) out.cron = id;
	}
	return out;
};

/** What a list row says besides the row itself: read for a whole list at once (`extrasOf`). */
type Extras = Pick<AutomationSummary, "needs" | "lastError" | "madeBy">;
const NO_EXTRAS: Extras = { needs: [], lastError: null, madeBy: null };

/** The secrets each automation still needs, why its last run failed, and the item it was made in. */
export async function extrasOf(db: Db, projectId: string, rows: readonly AutomationRow[]): Promise<Map<string, Extras>> {
	const ids = rows.map((r) => r.objectId);
	if (!ids.length) return new Map();
	const secrets = await db.select().from(actionSecret).where(eq(actionSecret.workspaceId, projectId));
	const last = await db
		.selectDistinctOn([automationRun.objectId], { id: automationRun.objectId, status: automationRun.status, error: automationRun.error, outcomes: automationRun.outcomes })
		.from(automationRun)
		.where(and(inArray(automationRun.objectId, ids), eq(automationRun.test, false)))
		.orderBy(automationRun.objectId, desc(automationRun.startedAt));
	const errors = new Map(
		last.flatMap((r) => {
			if (r.status !== "failed" && r.status !== "error") return [];
			const step = (r.outcomes as { name?: string; status?: string; error?: string | null }[]).find((o) => o.status !== "passed" && o.status !== "skipped");
			return [[r.id, r.error ?? (step ? `${step.name}: ${step.error ?? step.status}` : "It failed")] as const];
		}),
	);
	const makers = await makersOf(db, projectId, ids);
	return new Map(
		rows.map((r) => {
			const owner = { id: r.legacyIds.find((id) => id.startsWith("act_")) ?? r.objectId, slug: r.slug };
			const needs = new Set<string>();
			for (const step of r.spec.steps) for (const name of step.secrets) if (pick(secrets, name, owner, step.id)?.empty !== false) needs.add(name);
			return [r.objectId, { needs: [...needs].sort(), lastError: errors.get(r.objectId) ?? null, madeBy: makers.get(r.objectId) ?? null }];
		}),
	);
}

/** One automation as the list shows it. */
export async function summaryOf(db: Db, row: AutomationRow): Promise<AutomationSummary> {
	const extras = row.projectId ? await extrasOf(db, row.projectId, [row]) : null;
	return automationSummary(row, row.lastHealth ?? null, extras?.get(row.objectId));
}

export function automationSummary(r: AutomationRow, health: HealthStatus | null = null, extras: Extras = NO_EXTRAS): AutomationSummary {
	return {
		id: r.objectId,
		indexed: true,
		slug: r.slug,
		title: r.spec.title,
		kind: r.kind,
		enabled: r.enabled,
		triggers: r.trigger,
		path: r.path,
		bundleState: r.bundleState,
		legacy: legacyOf(r.legacyIds),
		health,
		nextRunAt: r.nextRunAt?.toISOString() ?? null,
		...flowFacts(r.spec),
		draft: r.draft,
		button: r.button ?? r.spec.button ?? null,
		ownerId: r.ownerId,
		runsOn: r.runsOn,
		lastRunAt: r.lastRunAt?.toISOString() ?? null,
		problems: r.bundleError ? r.bundleError.split("\n") : [],
		...extras,
	};
}

/** What a summary shows of the flow itself. */
const flowFacts = (f: Flow): Pick<AutomationSummary, "description" | "steps" | "inputs"> => ({
	description: f.description,
	steps: f.steps.map((s) => ({ id: s.id, name: s.name, type: s.type })),
	inputs: f.inputs,
});

/** Heartbeat health from the cron monitors (the old rows keep running until cut-over). */
async function heartbeatHealth(db: Db, projectId: string): Promise<Map<string, HealthStatus>> {
	const rows = await db.select({ id: cronMonitor.id, status: cronMonitor.status }).from(cronMonitor).where(eq(cronMonitor.workspaceId, projectId));
	return new Map(rows.map((r) => [r.id, healthOfHeartbeat(r.status)]));
}

/** A project's automations: the index, then what is not indexed yet (dual read). One whose bundle is in the trash is left out. */
export async function listAutomations(db: Db, projectId: string): Promise<AutomationSummary[]> {
	const all = await db.select({ row: automation, trashed: sql<boolean>`${object.deletedAt} is not null` }).from(automation).leftJoin(object, eq(object.id, automation.objectId)).where(eq(automation.projectId, projectId)).orderBy(asc(automation.slug));
	const rows = all.flatMap((r) => (r.trashed ? [] : [r.row]));
	const hb = await heartbeatHealth(db, projectId);
	// A trashed automation's old rows stay hidden too: they were indexed.
	const indexedIds = new Set(all.flatMap((r) => r.row.legacyIds));
	const extras = await extrasOf(db, projectId, rows);
	const out = rows.map((r) => automationSummary(r, r.legacyIds.map((id) => hb.get(id)).find(Boolean) ?? r.lastHealth ?? null, extras.get(r.objectId)));
	for (const l of await legacyAutomationsOf(db, projectId)) {
		if (indexedIds.has(l.legacyId)) continue;
		out.push({
			id: l.legacyId,
			indexed: false,
			slug: l.flow.name,
			title: l.flow.title,
			kind: l.flow.kind,
			enabled: l.enabled,
			triggers: l.flow.triggers,
			path: flowBundleDir(l.flow.name),
			bundleState: null,
			legacy: l.flow.legacy ?? {},
			health: hb.get(l.legacyId) ?? null,
			nextRunAt: l.nextRunAt?.toISOString() ?? null,
			...flowFacts(l.flow),
			draft: false,
			button: l.flow.button ?? null,
			ownerId: l.ownerId,
			runsOn: l.runsOn ?? null,
			lastRunAt: null,
			problems: [],
			...NO_EXTRAS,
		});
	}
	return out;
}

/** An automation by its object id, or by a legacy id (`act_…`, `flw_…`, `cmon_…`) it was made from. */
export async function automationById(db: Db, id: string): Promise<AutomationRow | null> {
	const [row] = await db
		.select()
		.from(automation)
		.where(id.startsWith("obj_") ? eq(automation.objectId, id) : sql`${automation.legacyIds} @> array[${id}]::text[]`);
	return row ?? null;
}

/** Index rows whose bundle the runner has not written yet. */
export async function pendingBundles(db: Db, projectId: string): Promise<AutomationRow[]> {
	return db.select().from(automation).where(and(eq(automation.projectId, projectId), eq(automation.bundleState, "pending"))).orderBy(asc(automation.slug));
}

/** Records what the runner did with a bundle. */
export async function markBundle(db: Db, objectId: string, outcome: { ok: true } | { ok: false; error: string }): Promise<void> {
	await db
		.update(automation)
		.set(outcome.ok ? { bundleState: "written", bundleError: null, bundleWrittenAt: new Date() } : { bundleState: "failed", bundleError: outcome.error.slice(0, 500) })
		.where(eq(automation.objectId, objectId));
}
