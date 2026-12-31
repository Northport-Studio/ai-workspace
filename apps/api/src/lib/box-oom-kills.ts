/** The day's memory kills of a workspace's boxes, merged into what its runner measured. */
import { and, desc, eq, gte } from "drizzle-orm";
import { boxOomKill } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

/**
 * Memory kills of the last day per box (`box_oom_kill`), to merge into what the runner measured: the count, and the
 * newest one's command. Keyed by project slug, `""` for the workspace's own box.
 */
export async function recentOomKills(db: AppDeps["db"], workspaceId: string, projects: { id: string; slug: string }[], now = Date.now()): Promise<Map<string, { count: number; last: { command: string | null; at: string } }>> {
	const rows = await db
		.select({ containerId: boxOomKill.containerId, command: boxOomKill.command, at: boxOomKill.at })
		.from(boxOomKill)
		.where(and(eq(boxOomKill.workspaceId, workspaceId), gte(boxOomKill.at, new Date(now - 24 * 3600_000))))
		.orderBy(desc(boxOomKill.at));
	const slugOf = new Map(projects.map((p) => [p.id, p.slug]));
	const out = new Map<string, { count: number; last: { command: string | null; at: string } }>();
	for (const row of rows) {
		const key = row.containerId ? slugOf.get(row.containerId) : "";
		if (key === undefined) continue;
		const seen = out.get(key);
		if (seen) seen.count++;
		else out.set(key, { count: 1, last: { command: row.command, at: row.at.toISOString() } });
	}
	return out;
}

/** The runner's boxes with the day's memory kills merged in. */
export function withOomKills<B extends { container: string | null }>(boxes: B[], kills: Map<string, { count: number; last: { command: string | null; at: string } }>) {
	return boxes.map((box) => {
		const k = kills.get(box.container ?? "");
		return { ...box, oomKills24h: k?.count ?? 0, lastOomKill: k?.last ?? null };
	});
}
