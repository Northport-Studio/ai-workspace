/**
 * A mod's run history for its page (Runs tab): the `mod.run` entities `runner.ts` keeps for every run of its actions
 * and systems, newest first, with who ran it and the steps as data. Nothing new is stored: the runs are read back.
 */
import type { ModRunEntry, ModRunList } from "@yard/shared/contract";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { entity, user } from "../../db/schema/index.ts";
import { componentsOf } from "../entities/store.ts";

type RunLogValue = { steps?: ModRunEntry["steps"]; error?: string | null; trigger?: string | null; tokens?: { input?: number; output?: number } };

/** How many runs of the workspace are read to find this mod's (runs of all mods share the kind). */
const SCAN = 600;
const KEEP = 100;

export async function modRuns(db: Db, workspaceId: string, modId: string, now = new Date()): Promise<ModRunList> {
	const rows = await db
		.select({ id: entity.id, createdAt: entity.createdAt, createdBy: entity.createdBy })
		.from(entity)
		.where(and(eq(entity.workspaceId, workspaceId), eq(entity.kind, "mod.run"), isNull(entity.deletedAt)))
		.orderBy(desc(entity.createdAt))
		.limit(SCAN);
	const comps = await componentsOf(
		db,
		rows.map((r) => r.id),
	);
	const runs: ModRunEntry[] = [];
	for (const row of rows) {
		const list = comps.get(row.id) ?? [];
		const data = (type: string) => list.find((c) => c.type === type)?.data as Record<string, unknown> | undefined;
		const tags = (data("Tags")?.tags as string[] | undefined) ?? [];
		if (tags[0] !== modId) continue;
		const log = (data("RunLog") ?? {}) as RunLogValue;
		const state = data("Status")?.state;
		const steps = log.steps ?? [];
		runs.push({
			id: row.id,
			name: tags[1] ?? modId,
			status: state === "done" || state === "waiting" ? state : "failed",
			trigger: log.trigger ?? null,
			by: row.createdBy,
			byName: null,
			createdAt: row.createdAt.toISOString(),
			ms: Math.round(steps.reduce((sum, s) => sum + (s.ms || 0), 0)),
			tokens: (log.tokens?.input ?? 0) + (log.tokens?.output ?? 0),
			error: log.error ?? null,
			steps,
		});
		if (runs.length >= KEEP) break;
	}
	const ids = [...new Set(runs.map((r) => r.by).filter((id): id is string => !!id))];
	if (ids.length) {
		const names = new Map((await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))).map((u) => [u.id, u.name]));
		for (const run of runs) run.byName = run.by ? (names.get(run.by) ?? null) : null;
	}
	const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
	const failedToday = runs.filter((r) => r.status === "failed" && Date.parse(r.createdAt) >= midnight).length;
	return { runs, failedToday };
}
