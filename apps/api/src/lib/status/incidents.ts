import { newId, RequestError } from "@yard/shared";
import type { CreateIncidentBody, CreateMaintenanceBody, Incident, MaintenanceWindow, PatchIncidentBody, PatchMaintenanceBody, Postmortem, PutPostmortemBody } from "@yard/shared/contract";
import { INCIDENT_STATUS } from "@yard/shared/status";
import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { incident, incidentPostmortem, incidentUpdate, maintenanceWindow, monitorAlert, statusComponent, statusPage } from "../../db/schema/index.ts";
import { renderPostmortemMarkdown } from "./postmortem-markdown.ts";
import { buildTimeline, contributingMonitorKeys, type TimelineEvent } from "./timeline.ts";

import { StatusPages } from "./pages.ts";
import { insertIncident, type IncidentRow, iso, type MaintenanceRow, type PageRow, type PostmortemRow, type UpdateRow } from "./rows.ts";

/** Incidents with their updates, postmortems and maintenance windows of a status page. */
export abstract class StatusIncidents extends StatusPages {
	/** Mails a published incident's new update to the page's subscribers (`Status`). */
	abstract queueIncidentUpdate(page: PageRow, row: IncidentRow, update: UpdateRow): Promise<void>;

	// -------------------------------------------------------------------------
	// Incidents
	// -------------------------------------------------------------------------

	async incident(id: string): Promise<IncidentRow | null> {
		const [row] = await this.deps.db.select().from(incident).where(eq(incident.id, id));
		return row ?? null;
	}

	protected async updatesFor(ids: string[]): Promise<Map<string, UpdateRow[]>> {
		const out = new Map<string, UpdateRow[]>();
		if (!ids.length) return out;
		const rows = await this.deps.db.select().from(incidentUpdate).where(inArray(incidentUpdate.incidentId, ids)).orderBy(desc(incidentUpdate.createdAt), desc(incidentUpdate.id));
		for (const r of rows) out.set(r.incidentId, [...(out.get(r.incidentId) ?? []), r]);
		return out;
	}

	async incidentDtos(rows: IncidentRow[]): Promise<Incident[]> {
		if (!rows.length) return [];
		const { db } = this.deps;
		const updates = await this.updatesFor(rows.map((r) => r.id));
		const pages = new Map((await db.select({ id: statusPage.id, slug: statusPage.slug, title: statusPage.title }).from(statusPage).where(inArray(statusPage.id, [...new Set(rows.map((r) => r.pageId))]))).map((p) => [p.id, p]));
		const withPm = new Set((await db.select({ id: incidentPostmortem.incidentId }).from(incidentPostmortem).where(inArray(incidentPostmortem.incidentId, rows.map((r) => r.id)))).map((r) => r.id));
		return rows.map((r) => ({
			id: r.id,
			pageId: r.pageId,
			pageSlug: pages.get(r.pageId)?.slug ?? "",
			pageTitle: pages.get(r.pageId)?.title ?? "",
			workspaceId: r.workspaceId,
			title: r.title,
			status: r.status,
			impact: r.impact,
			componentIds: r.componentIds,
			published: r.published,
			autoCreated: r.autoCreated,
			autoMonitorKeys: r.autoMonitorKeys,
			resolveProposedAt: iso(r.resolveProposedAt),
			internalNote: r.internalNote,
			startedAt: r.startedAt.toISOString(),
			resolvedAt: iso(r.resolvedAt),
			updates: (updates.get(r.id) ?? []).map((u) => ({ id: u.id, status: u.status, body: u.body, createdBy: u.createdBy, createdAt: u.createdAt.toISOString() })),
			hasPostmortem: withPm.has(r.id),
			createdAt: r.createdAt.toISOString(),
			updatedAt: r.updatedAt.toISOString(),
		}));
	}

	async incidentDto(row: IncidentRow): Promise<Incident> {
		return (await this.incidentDtos([row]))[0]!;
	}

	async listIncidents(where: { pageId: string } | { workspaceId: string }, limit = 200): Promise<Incident[]> {
		const cond = "pageId" in where ? eq(incident.pageId, where.pageId) : eq(incident.workspaceId, where.workspaceId);
		const rows = await this.deps.db.select().from(incident).where(cond).orderBy(desc(incident.startedAt)).limit(limit);
		return this.incidentDtos(rows);
	}

	/** Component ids must be the page's own. */
	private async checkComponents(pageId: string, ids: string[] | undefined): Promise<string[] | undefined> {
		if (!ids) return undefined;
		const uniq = [...new Set(ids)];
		if (!uniq.length) return [];
		const found = await this.deps.db.select({ id: statusComponent.id }).from(statusComponent).where(and(eq(statusComponent.pageId, pageId), inArray(statusComponent.id, uniq)));
		if (found.length !== uniq.length) throw new RequestError(400, "component_not_on_page", "A component named here is not on this status page.");
		return uniq;
	}

	async createIncident(page: PageRow, body: CreateIncidentBody, userId: string): Promise<IncidentRow> {
		const componentIds = (await this.checkComponents(page.id, body.componentIds)) ?? [];
		const status = body.status ?? "investigating";
		const startedAt = body.startedAt ? new Date(body.startedAt) : new Date();
		const { row, update } = await this.deps.db.transaction(async (tx) => {
			const row = await insertIncident(tx, { id: newId("inc"), pageId: page.id, workspaceId: page.workspaceId, title: body.title, status, impact: body.impact ?? "minor", componentIds, published: body.published ?? true, humanEdited: true, startedAt, resolvedAt: status === "resolved" ? new Date() : null, createdBy: userId });
			const [update] = await tx.insert(incidentUpdate).values({ id: newId("incu"), incidentId: row!.id, status, body: body.body, createdBy: userId }).returning();
			return { row: row!, update: update! };
		});
		if (row.published) await this.queueIncidentUpdate(page, row, update);
		return row;
	}

	async patchIncident(row: IncidentRow, page: PageRow, body: PatchIncidentBody): Promise<IncidentRow> {
		const componentIds = await this.checkComponents(page.id, body.componentIds);
		const status = body.status ?? row.status;
		const resolving = status === "resolved" && row.status !== "resolved";
		const [updated] = await this.deps.db
			.update(incident)
			.set({
				title: body.title ?? row.title,
				status,
				impact: body.impact ?? row.impact,
				componentIds: componentIds ?? row.componentIds,
				published: body.published ?? row.published,
				internalNote: body.internalNote === undefined ? row.internalNote : body.internalNote,
				startedAt: body.startedAt ? new Date(body.startedAt) : row.startedAt,
				resolvedAt: status === "resolved" ? (row.resolvedAt ?? new Date()) : null,
				resolveProposedAt: resolving || body.dismissResolveProposal ? null : row.resolveProposedAt,
				humanEdited: true,
				updatedAt: new Date(),
			})
			.where(eq(incident.id, row.id))
			.returning();
		// Publishing a draft tells subscribers what it says now.
		if (updated!.published && !row.published) {
			const [latest] = await this.deps.db.select().from(incidentUpdate).where(eq(incidentUpdate.incidentId, row.id)).orderBy(desc(incidentUpdate.createdAt)).limit(1);
			if (latest) await this.queueIncidentUpdate(page, updated!, latest);
		}
		return updated!;
	}

	async deleteIncident(row: IncidentRow): Promise<void> {
		await this.deps.db.delete(incident).where(eq(incident.id, row.id));
	}

	/** A person's update: it sets the incident's status, and a resolved one closes it. */
	async addUpdate(row: IncidentRow, page: PageRow, input: { status: IncidentRow["status"]; body: string }, userId: string | null): Promise<UpdateRow> {
		const [update] = await this.deps.db.insert(incidentUpdate).values({ id: newId("incu"), incidentId: row.id, status: input.status, body: input.body, createdBy: userId }).returning();
		const resolved = input.status === "resolved";
		const [updated] = await this.deps.db
			.update(incident)
			.set({
				status: input.status,
				resolvedAt: resolved ? (row.resolvedAt ?? new Date()) : null,
				resolveProposedAt: resolved ? null : row.resolveProposedAt,
				humanEdited: userId ? true : row.humanEdited,
				updatedAt: new Date(),
			})
			.where(eq(incident.id, row.id))
			.returning();
		if (updated!.published) await this.queueIncidentUpdate(page, updated!, update!);
		return update!;
	}

	// -------------------------------------------------------------------------
	// Postmortems
	// -------------------------------------------------------------------------

	async postmortemRow(incidentId: string): Promise<PostmortemRow | null> {
		const [row] = await this.deps.db.select().from(incidentPostmortem).where(eq(incidentPostmortem.incidentId, incidentId));
		return row ?? null;
	}

	/** The team's timeline: updates, alerts of its monitors while it was open, and the resolution. */
	async timeline(row: IncidentRow): Promise<TimelineEvent[]> {
		const { db } = this.deps;
		const events: TimelineEvent[] = [];
		for (const u of (await this.updatesFor([row.id])).get(row.id) ?? []) events.push({ at: u.createdAt.toISOString(), source: "incident_update", title: `${INCIDENT_STATUS[u.status].label}: ${u.body.split("\n")[0]!.slice(0, 200)}`, detail: u.body, monitorKey: null });
		const ids = contributingMonitorKeys(row).map((k) => k.split(":")[1]!);
		if (ids.length) {
			const end = row.resolvedAt ?? new Date();
			const alerts = await db
				.select()
				.from(monitorAlert)
				.where(and(eq(monitorAlert.workspaceId, row.workspaceId), inArray(monitorAlert.monitorId, ids), gte(monitorAlert.createdAt, new Date(row.startedAt.getTime() - 30 * 60_000)), lte(monitorAlert.createdAt, end)))
				.orderBy(asc(monitorAlert.createdAt))
				.limit(200);
			for (const a of alerts) events.push({ at: a.createdAt.toISOString(), source: a.event === "recovered" ? "recovery" : "alert", title: `${a.monitorName}: ${a.event}`, detail: a.message, monitorKey: `${a.monitorKind}:${a.monitorId}` });
		}
		if (row.resolvedAt) events.push({ at: row.resolvedAt.toISOString(), source: "recovery", title: "Resolved", detail: null, monitorKey: null });
		return buildTimeline(events);
	}

	async postmortemDto(row: IncidentRow, pm: PostmortemRow | null): Promise<Postmortem> {
		const timeline = await this.timeline(row);
		const markdown = renderPostmortemMarkdown({
			incident: { title: row.title, status: row.status, impact: row.impact, startedAt: row.startedAt.toISOString(), resolvedAt: iso(row.resolvedAt) },
			postmortem: pm,
			timeline,
		});
		return {
			incidentId: row.id,
			summary: pm?.summary ?? null,
			impact: pm?.impact ?? null,
			rootCause: pm?.rootCause ?? null,
			contributingFactors: pm?.contributingFactors ?? null,
			resolution: pm?.resolution ?? null,
			lessons: pm?.lessons ?? null,
			actionItems: pm?.actionItems ?? [],
			published: pm?.published ?? false,
			updatedBy: pm?.updatedBy ?? null,
			updatedAt: iso(pm?.updatedAt),
			markdown,
		};
	}

	async putPostmortem(row: IncidentRow, body: PutPostmortemBody, userId: string): Promise<PostmortemRow> {
		const values = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as Partial<PostmortemRow>;
		const [saved] = await this.deps.db
			.insert(incidentPostmortem)
			.values({ id: newId("ipm"), incidentId: row.id, ...values, updatedBy: userId })
			.onConflictDoUpdate({ target: incidentPostmortem.incidentId, set: { ...values, updatedBy: userId, updatedAt: new Date() } })
			.returning();
		return saved!;
	}

	// -------------------------------------------------------------------------
	// Maintenance
	// -------------------------------------------------------------------------

	maintenanceDto(row: MaintenanceRow, now = new Date()): MaintenanceWindow {
		const state = row.endsAt <= now ? "completed" : row.startsAt <= now ? "in_progress" : "scheduled";
		return { id: row.id, pageId: row.pageId, componentIds: row.componentIds, title: row.title, body: row.body, startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(), state, createdAt: row.createdAt.toISOString() };
	}

	async listMaintenance(pageId: string): Promise<MaintenanceWindow[]> {
		const rows = await this.deps.db.select().from(maintenanceWindow).where(eq(maintenanceWindow.pageId, pageId)).orderBy(desc(maintenanceWindow.startsAt)).limit(200);
		return rows.map((r) => this.maintenanceDto(r));
	}

	private checkWindow(startsAt: Date, endsAt: Date): void {
		if (!(endsAt > startsAt)) throw new RequestError(400, "invalid_window", "The window must end after it starts.");
	}

	async createMaintenance(page: PageRow, body: CreateMaintenanceBody, userId: string): Promise<MaintenanceRow> {
		const componentIds = (await this.checkComponents(page.id, body.componentIds)) ?? [];
		const startsAt = new Date(body.startsAt);
		const endsAt = new Date(body.endsAt);
		this.checkWindow(startsAt, endsAt);
		const [row] = await this.deps.db.insert(maintenanceWindow).values({ id: newId("mnt"), pageId: page.id, componentIds, title: body.title, body: body.body ?? null, startsAt, endsAt, createdBy: userId }).returning();
		return row!;
	}

	async updateMaintenance(row: MaintenanceRow, page: PageRow, body: PatchMaintenanceBody): Promise<MaintenanceRow> {
		const componentIds = await this.checkComponents(page.id, body.componentIds);
		const startsAt = body.startsAt ? new Date(body.startsAt) : row.startsAt;
		const endsAt = body.endsAt ? new Date(body.endsAt) : row.endsAt;
		this.checkWindow(startsAt, endsAt);
		const [updated] = await this.deps.db
			.update(maintenanceWindow)
			.set({
				title: body.title ?? row.title,
				body: body.body === undefined ? row.body : body.body,
				componentIds: componentIds ?? row.componentIds,
				startsAt,
				endsAt,
				// Moved to later: subscribers are told again when it really starts or ends.
				notifiedStartAt: startsAt.getTime() !== row.startsAt.getTime() && startsAt > new Date() ? null : row.notifiedStartAt,
				notifiedEndAt: endsAt.getTime() !== row.endsAt.getTime() && endsAt > new Date() ? null : row.notifiedEndAt,
				updatedAt: new Date(),
			})
			.where(eq(maintenanceWindow.id, row.id))
			.returning();
		return updated!;
	}

	async deleteMaintenance(row: MaintenanceRow): Promise<void> {
		await this.deps.db.delete(maintenanceWindow).where(eq(maintenanceWindow.id, row.id));
	}
}
