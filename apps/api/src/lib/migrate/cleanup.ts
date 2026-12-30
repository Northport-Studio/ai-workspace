/**
 * The cleanup after the soak (plan D, DM44): each removal of the old model is its own prepared step, in this order.
 * Nothing here runs by itself. A step runs only through `runCleanupStep`, which refuses unless
 *
 *   - the soak gate is open (`soak.ts`: 30 days, zero rollbacks, every project on layout v2 or archived, every
 *     machine on the minimum CLI version, every data job done),
 *   - an instance admin confirms it by typing the step's id,
 *   - the release running it no longer reads what it removes (`CLEANUP_CODE_READY`, empty today),
 *   - the steps before it were applied, and its own preflight finds nothing that would be lost.
 *
 * `sql` steps are files in `apps/api/drizzle/cleanup/`, which is outside drizzle's journal, so the normal migration
 * run never applies them. `code` steps are done by a release (the step records that it shipped); `runner` steps are
 * done on each machine. Every applied step is written to `migration_event` (kind `cleanup`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RequestError } from "@yard/shared";
import type { CleanupStep, MigrationSoak } from "@yard/shared/contract";
import { and, eq, notExists, sql } from "drizzle-orm";
import { MIGRATIONS_DIR } from "../../db/client.ts";
import { container, githubConnection, githubIdentity, item, task } from "../../db/schema/index.ts";
import type { MigrationDeps } from "./registry.ts";
import { recordEvent } from "./rollout.ts";
import { appliedCleanups, SOAK_DAYS, soakGate } from "./soak.ts";

export const CLEANUP_DIR = join(MIGRATIONS_DIR, "cleanup");

export interface CleanupDef {
	id: string;
	title: string;
	kind: CleanupStep["kind"];
	/** The file in `drizzle/cleanup/` (sql steps). */
	file?: string;
	how: string;
	/** What would be lost if it ran now, in words; empty when nothing. */
	preflight?(deps: MigrationDeps): Promise<string[]>;
}

export const CLEANUP_STEPS: readonly CleanupDef[] = [
	{
		id: "item-legacy-links",
		title: "Drop item.container_id and item.task_id",
		kind: "sql",
		file: "01_item_legacy_links.sql",
		how: "The gated job runs the file.",
		async preflight({ db }) {
			const tasks = await db.$count(task, notExists(db.select({ one: sql`1` }).from(item).where(eq(item.taskId, task.id))));
			const lone = await db.$count(
				container,
				and(notExists(db.select({ one: sql`1` }).from(item).where(eq(item.containerId, container.id))), notExists(db.select({ one: sql`1` }).from(task).where(eq(task.containerId, container.id)))),
			);
			return [...(tasks ? [`${tasks} tasks have no item.`] : []), ...(lone ? [`${lone} containers have no item.`] : [])];
		},
	},
	{ id: "task", title: "Drop the task table", kind: "sql", file: "02_task.sql", how: "The gated job runs the file." },
	{ id: "container", title: "Drop the container table", kind: "sql", file: "03_container.sql", how: "The gated job runs the file (its foreign keys first, one by one)." },
	{ id: "entity-link", title: "Drop the entity_link table", kind: "sql", file: "04_entity_link.sql", how: "The gated job runs the file." },
	{
		id: "github-identity",
		title: "Drop the github_identity table",
		kind: "sql",
		file: "05_github_identity.sql",
		how: "The gated job runs the file.",
		async preflight({ db }) {
			const n = await db.$count(githubIdentity, notExists(db.select({ one: sql`1` }).from(githubConnection).where(eq(githubConnection.userId, githubIdentity.userId))));
			return n ? [`${n} people have a github_identity and no github_connection.`] : [];
		},
	},
	{ id: "old-event-names", title: "Stop the old event names (container.*, workspace.*, plan.changed)", kind: "code", how: "A release stops publishing them beside the new names (apps/api broker.publish calls) and lists this step in CLEANUP_CODE_READY." },
	{ id: "workspaces-alias", title: "Remove the /v1/workspaces alias", kind: "code", how: "A release serves the routes under /v1/projects only (apps/api/src/v1), once every CLI is on CLEANUP_MIN_CLI_VERSION." },
	{ id: "v1-path-helpers", title: "Remove the layout v1 path helpers", kind: "code", how: "A release removes the layout_version switch (API lib/workspace-scope.ts, runner fs/layout.ts) and reads only v2 paths." },
	{ id: "layout-backups", title: "Remove backup-layout-v2/", kind: "runner", how: "On every machine: `yard runner layout prune-backups --confirm` (it keeps backups younger than 30 days and of projects not on v2)." },
];

/**
 * The steps the code of this release no longer depends on. Empty today: every table above is still read. A release
 * that removes the last read of one adds its id here; until then its step refuses.
 */
export const CLEANUP_CODE_READY: ReadonlySet<string> = new Set<string>();

/** The statements of a cleanup file, as drizzle writes them (split on `--> statement-breakpoint`). */
export function cleanupStatements(file: string, dir = CLEANUP_DIR): string[] {
	return readFileSync(join(dir, file), "utf8")
		.split("--> statement-breakpoint")
		.map((s) => s.trim())
		.filter((s) => s.replace(/^--.*$/gm, "").trim().length > 0);
}

/** Runs one sql step's file in a transaction: all of it or none. No gate here; `runCleanupStep` is the only caller outside tests. */
export async function applyCleanupSql(deps: MigrationDeps, def: CleanupDef): Promise<void> {
	if (def.kind !== "sql" || !def.file) throw new Error(`${def.id} is not a sql step`);
	const statements = cleanupStatements(def.file);
	await deps.db.transaction(async (tx) => {
		for (const statement of statements) await tx.execute(sql.raw(statement));
	});
}

export interface CleanupOptions {
	codeReady?: ReadonlySet<string>;
	now?: Date;
}

/** Every step with whether it ran and why it would be refused now. */
export async function cleanupSteps(deps: MigrationDeps, gate: { allowed: boolean; checks: { id: string; ok: boolean }[] }, options: CleanupOptions = {}): Promise<CleanupStep[]> {
	const applied = await appliedCleanups(deps);
	const ready = options.codeReady ?? CLEANUP_CODE_READY;
	const out: CleanupStep[] = [];
	for (const [i, def] of CLEANUP_STEPS.entries()) {
		const at = applied.get(def.id) ?? null;
		const refusals: string[] = [];
		if (at) refusals.push("Applied already.");
		else {
			if (!gate.allowed) refusals.push(`The soak gate is closed (${gate.checks.filter((c) => !c.ok).map((c) => c.id).join(", ")}).`);
			if (!ready.has(def.id)) refusals.push("This release still reads what it removes.");
			const before = CLEANUP_STEPS.slice(0, i).filter((d) => !applied.has(d.id));
			if (before.length) refusals.push(`Apply ${before[0]!.id} first.`);
			if (def.preflight && !before.length) refusals.push(...(await def.preflight(deps)));
		}
		out.push({ id: def.id, title: def.title, kind: def.kind, file: def.file ? `apps/api/drizzle/cleanup/${def.file}` : null, how: def.how, applied: !!at, appliedAt: at?.toISOString() ?? null, refusals });
	}
	return out;
}

/** The soak and the cleanup in one answer, for the admin page and the CLI. */
export async function migrationSoak(deps: MigrationDeps, options: CleanupOptions = {}): Promise<MigrationSoak> {
	const gate = await soakGate(deps, options.now);
	return {
		soakDays: SOAK_DAYS,
		since: gate.since?.toISOString() ?? null,
		daysSinceLastRollback: gate.daysSinceLastRollback,
		lastRollbackAt: gate.lastRollbackAt?.toISOString() ?? null,
		rollbacks: gate.rollbacks,
		cleanupAllowed: gate.allowed,
		checks: gate.checks,
		steps: await cleanupSteps(deps, gate, options),
		events: gate.events,
	};
}

/**
 * The gated job: runs one step if, and only if, nothing refuses it. A refusal is a 409 `cleanup_refused` with every
 * reason; nothing is changed.
 */
export async function runCleanupStep(deps: MigrationDeps, id: string, input: { confirm: string; actor: string | null }, options: CleanupOptions = {}): Promise<CleanupStep> {
	const def = CLEANUP_STEPS.find((d) => d.id === id);
	if (!def) throw new RequestError(404, "not_found", `No cleanup step ${id}.`);
	const step = (await cleanupSteps(deps, await soakGate(deps, options.now), options)).find((s) => s.id === id)!;
	const refusals = [...(input.confirm === id ? [] : [`Type ${id} to confirm.`]), ...step.refusals];
	if (refusals.length) throw new RequestError(409, "cleanup_refused", refusals.join(" "));
	if (def.kind === "sql") await applyCleanupSql(deps, def);
	await recordEvent(deps, { kind: "cleanup", actor: input.actor, detail: def.id });
	console.log(JSON.stringify({ tag: "migration_cleanup", step: def.id }));
	return { ...step, applied: true, appliedAt: new Date().toISOString(), refusals: [] };
}

