import type { DayState } from "@yard/shared/status";
import { incident, incidentPostmortem, incidentUpdate, maintenanceWindow, statusComponent, statusPage } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";

/** The row types, constants and helpers the status modules (pages.ts, incidents.ts, service.ts) share. */

export type PageRow = typeof statusPage.$inferSelect;
export type ComponentRow = typeof statusComponent.$inferSelect;
export type IncidentRow = typeof incident.$inferSelect;
export type UpdateRow = typeof incidentUpdate.$inferSelect;
export type MaintenanceRow = typeof maintenanceWindow.$inferSelect;
export type PostmortemRow = typeof incidentPostmortem.$inferSelect;

export const STATUS_TICK_MS = 30_000;
export const HISTORY_DAYS = 90;
export const RECENT_DAYS = 7;
/** Mails one tick sends at most; the rest go on the next tick, from the notification's cursor. */
export const MAILS_PER_TICK = 500;
export const CONFIRM_RESEND_MS = 10 * 60_000;
export const CONFIRM_TTL_MS = 7 * 24 * 3600_000;

export const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
export const DAY_MS = 24 * 3600_000;
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export interface ComponentHistory {
	days: { date: string; state: DayState }[];
	uptime30d: number | null;
	uptime90d: number | null;
}

type Executor = Pick<AppDeps["db"], "insert">;

/** Inserts an incident; `startedAt` may be earlier than now (an incident written up after the fact). */
export async function insertIncident(
	db: Executor,
	v: { id: string; pageId: string; workspaceId: string; title: string; status: IncidentRow["status"]; impact: IncidentRow["impact"]; componentIds: string[]; published: boolean; startedAt: Date; autoCreated?: boolean; autoMonitorKeys?: string[]; internalNote?: string | null; humanEdited?: boolean; resolvedAt?: Date | null; createdBy?: string | null },
): Promise<IncidentRow> {
	const [row] = await db
		.insert(incident)
		.values({ id: v.id, pageId: v.pageId, workspaceId: v.workspaceId, title: v.title, status: v.status, impact: v.impact, componentIds: v.componentIds, published: v.published, autoCreated: v.autoCreated ?? false, autoMonitorKeys: v.autoMonitorKeys ?? [], internalNote: v.internalNote ?? null, humanEdited: v.humanEdited ?? false, createdBy: v.createdBy ?? null, startedAt: v.startedAt, resolvedAt: v.resolvedAt ?? null })
		.returning();
	return row!;
}
