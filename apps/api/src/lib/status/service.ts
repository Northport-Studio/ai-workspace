import { newId, randomToken, RequestError, sha256Hex, slugify } from "@yard/shared";
import type {
	CreateIncidentBody,
	CreateMaintenanceBody,
	CreateStatusComponentBody,
	CreateStatusPageBody,
	Incident,
	MaintenanceWindow,
	PatchIncidentBody,
	PatchMaintenanceBody,
	PatchStatusComponentBody,
	PatchStatusPageBody,
	Postmortem,
	PublicIncident,
	PublicMaintenance,
	PublicStatusHistory,
	PublicStatusPage,
	PutPostmortemBody,
	StatusComponent,
	StatusPage,
	StatusSubscriptionAnswer,
} from "@yard/shared/contract";
import { type ComponentState, type DayState, dayStateFromCounts, INCIDENT_STATUS, isValidStatusSlug, overallState, statusIncidentUrl, statusPageUrl } from "@yard/shared/status";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import {
	automation,
	automationRun,
	cronExecution,
	cronMonitor,
	flow,
	flowRun,
	incident,
	incidentPostmortem,
	incidentUpdate,
	maintenanceWindow,
	monitorAlert,
	statusComponent,
	statusNotification,
	statusPage,
	statusSubscriber,
} from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { AlertInput } from "../monitors/alerts.ts";
import { alertKind, autoBody, autoTitle, mergeUpdateBody, monitorKey, monitorNote, planFailure, planRecovery, recoveryUpdateBody } from "./auto-incidents.ts";
import { IncidentDrafts } from "./drafts.ts";
import { deriveAutomationState, deriveComponentState, deriveCronState, deriveFlowState, type MemberState, pageHealth, stalenessMsForSchedule } from "./member-state.ts";
import { confirmEmail, unsubscribeToken, updateEmail } from "./notify.ts";
import { renderPostmortemMarkdown } from "./postmortem-markdown.ts";
import { buildTimeline, contributingMonitorKeys, type TimelineEvent } from "./timeline.ts";

/**
 * Status pages, incidents, maintenance and subscribers (docs/public/features/status-pages.md), ported from
 * Internalize's status-pages and incidents modules. A page belongs to a workspace and shows components made of that
 * workspace's flows and cron monitors. A worker under `cluster.leader("status")` starts and ends maintenance and
 * mails confirmed subscribers.
 */

export type PageRow = typeof statusPage.$inferSelect;
export type ComponentRow = typeof statusComponent.$inferSelect;
export type IncidentRow = typeof incident.$inferSelect;
export type UpdateRow = typeof incidentUpdate.$inferSelect;
export type MaintenanceRow = typeof maintenanceWindow.$inferSelect;
type PostmortemRow = typeof incidentPostmortem.$inferSelect;

export const STATUS_TICK_MS = 30_000;
export const HISTORY_DAYS = 90;
const RECENT_DAYS = 7;
/** Mails one tick sends at most; the rest go on the next tick, from the notification's cursor. */
const MAILS_PER_TICK = 500;
const CONFIRM_RESEND_MS = 10 * 60_000;
const CONFIRM_TTL_MS = 7 * 24 * 3600_000;

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const DAY_MS = 24 * 3600_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

interface ComponentHistory {
	days: { date: string; state: DayState }[];
	uptime30d: number | null;
	uptime90d: number | null;
}

type Executor = Pick<AppDeps["db"], "insert">;

/** Inserts an incident; `startedAt` may be earlier than now (an incident written up after the fact). */
async function insertIncident(
	db: Executor,
	v: { id: string; pageId: string; workspaceId: string; title: string; status: IncidentRow["status"]; impact: IncidentRow["impact"]; componentIds: string[]; published: boolean; startedAt: Date; autoCreated?: boolean; autoMonitorKeys?: string[]; internalNote?: string | null; humanEdited?: boolean; resolvedAt?: Date | null; createdBy?: string | null },
): Promise<IncidentRow> {
	const [row] = await db
		.insert(incident)
		.values({ id: v.id, pageId: v.pageId, workspaceId: v.workspaceId, title: v.title, status: v.status, impact: v.impact, componentIds: v.componentIds, published: v.published, autoCreated: v.autoCreated ?? false, autoMonitorKeys: v.autoMonitorKeys ?? [], internalNote: v.internalNote ?? null, humanEdited: v.humanEdited ?? false, createdBy: v.createdBy ?? null, startedAt: v.startedAt, resolvedAt: v.resolvedAt ?? null })
		.returning();
	return row!;
}

export class Status {
	readonly drafts: IncidentDrafts;
	private timer: (() => void) | null = null;

	constructor(private readonly deps: AppDeps) {
		this.drafts = new IncidentDrafts(deps, this);
	}

	/** Auto-incidents listen to monitor alerts. */
	install(): void {
		this.deps.monitors.alerts.onAlert((input) => this.onAlert(input));
	}

	start(): void {
		if (this.timer) return;
		this.timer = this.deps.scheduler.every("status", STATUS_TICK_MS, () => this.tick());
	}

	stop(): void {
		this.timer?.();
		this.timer = null;
	}

	/** `<PUBLIC_API_URL>/status/<slug>`: the page's one public address. */
	pageUrl(slug: string): string {
		return statusPageUrl(this.deps.env.PUBLIC_API_URL, slug);
	}

	incidentUrl(slug: string, id: string): string {
		return statusIncidentUrl(this.deps.env.PUBLIC_API_URL, slug, id);
	}

	// -------------------------------------------------------------------------
	// Pages and components
	// -------------------------------------------------------------------------

	async page(id: string): Promise<PageRow | null> {
		const [row] = await this.deps.db.select().from(statusPage).where(eq(statusPage.id, id));
		return row ?? null;
	}

	async components(pageId: string): Promise<ComponentRow[]> {
		return this.deps.db.select().from(statusComponent).where(eq(statusComponent.pageId, pageId)).orderBy(asc(statusComponent.position), asc(statusComponent.createdAt));
	}

	componentDto(row: ComponentRow, state: ComponentState): StatusComponent {
		return { id: row.id, pageId: row.pageId, name: row.name, description: row.description, position: row.position, flowIds: row.flowIds, cronIds: row.cronIds, automationIds: row.automationIds, state, createdAt: row.createdAt.toISOString() };
	}

	async pageDto(row: PageRow, now = new Date()): Promise<StatusPage> {
		const { db } = this.deps;
		const components = await this.components(row.id);
		const states = await this.componentStates(row, components, now);
		const [subs] = await db.select({ n: count() }).from(statusSubscriber).where(and(eq(statusSubscriber.pageId, row.id), sql`${statusSubscriber.confirmedAt} is not null`));
		const [open] = await db.select({ n: count() }).from(incident).where(and(eq(incident.pageId, row.id), ne(incident.status, "resolved")));
		const dtos = components.map((c) => this.componentDto(c, states.get(c.id) ?? "unknown"));
		return {
			id: row.id,
			workspaceId: row.workspaceId,
			slug: row.slug,
			title: row.title,
			description: row.description,
			published: row.published,
			subscriptionsEnabled: row.subscriptionsEnabled,
			autoIncidentMode: row.autoIncidentMode,
			publicUrl: this.pageUrl(row.slug),
			components: dtos,
			...pageHealth(dtos),
			subscribers: subs?.n ?? 0,
			openIncidents: open?.n ?? 0,
			createdAt: row.createdAt.toISOString(),
			updatedAt: row.updatedAt.toISOString(),
		};
	}

	async listPages(workspaceId: string): Promise<StatusPage[]> {
		const rows = await this.deps.db.select().from(statusPage).where(eq(statusPage.workspaceId, workspaceId)).orderBy(asc(statusPage.title));
		return Promise.all(rows.map((r) => this.pageDto(r)));
	}

	private async checkSlug(slug: string, exceptId?: string): Promise<void> {
		if (!isValidStatusSlug(slug)) throw new RequestError(400, "invalid_slug", "Use lowercase letters, digits and dashes; this one is reserved or malformed.");
		const [taken] = await this.deps.db.select({ id: statusPage.id }).from(statusPage).where(eq(statusPage.slug, slug));
		if (taken && taken.id !== exceptId) throw new RequestError(409, "slug_taken", "Another status page already uses this address.");
	}

	async createPage(ws: { id: string; orgId: string }, body: CreateStatusPageBody, userId: string): Promise<PageRow> {
		let slug = body.slug;
		if (slug) await this.checkSlug(slug);
		else {
			const base = slugify(body.title, 40) || "status";
			slug = isValidStatusSlug(base) ? base : `${base}-page`;
			const [taken] = await this.deps.db.select({ id: statusPage.id }).from(statusPage).where(eq(statusPage.slug, slug));
			if (taken) slug = `${slug.slice(0, 40)}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
		}
		const [row] = await this.deps.db
			.insert(statusPage)
			.values({
				id: newId("stp"),
				orgId: ws.orgId,
				workspaceId: ws.id,
				slug,
				title: body.title,
				description: body.description ?? null,
				published: body.published ?? false,
				subscriptionsEnabled: body.subscriptionsEnabled ?? false,
				autoIncidentMode: body.autoIncidentMode ?? "draft",
				createdBy: userId,
			})
			.returning();
		return row!;
	}

	async updatePage(row: PageRow, body: PatchStatusPageBody): Promise<PageRow> {
		if (body.slug && body.slug !== row.slug) await this.checkSlug(body.slug, row.id);
		const [updated] = await this.deps.db
			.update(statusPage)
			.set({
				title: body.title ?? row.title,
				slug: body.slug ?? row.slug,
				description: body.description === undefined ? row.description : body.description,
				published: body.published ?? row.published,
				subscriptionsEnabled: body.subscriptionsEnabled ?? row.subscriptionsEnabled,
				autoIncidentMode: body.autoIncidentMode ?? row.autoIncidentMode,
				updatedAt: new Date(),
			})
			.where(eq(statusPage.id, row.id))
			.returning();
		return updated!;
	}

	async deletePage(row: PageRow): Promise<void> {
		await this.deps.db.delete(statusPage).where(eq(statusPage.id, row.id));
	}

	/** Components show the page's own workspace's monitors only: an id from anywhere else is refused. */
	private async checkMonitors(workspaceId: string, flowIds: string[], cronIds: string[], automationIds: string[] = []): Promise<void> {
		const { db } = this.deps;
		const uniq = (ids: string[]) => [...new Set(ids)];
		if (automationIds.length) {
			const found = await db.select({ id: automation.objectId }).from(automation).where(and(eq(automation.projectId, workspaceId), inArray(automation.objectId, uniq(automationIds))));
			if (found.length !== uniq(automationIds).length) throw new RequestError(400, "monitor_not_found", "An automation of this component is not in the page's project.");
		}
		if (flowIds.length) {
			const found = await db.select({ id: flow.id }).from(flow).where(and(eq(flow.workspaceId, workspaceId), inArray(flow.id, uniq(flowIds))));
			if (found.length !== uniq(flowIds).length) throw new RequestError(400, "monitor_not_found", "A flow of this component is not in the page's workspace.");
		}
		if (cronIds.length) {
			const found = await db.select({ id: cronMonitor.id }).from(cronMonitor).where(and(eq(cronMonitor.workspaceId, workspaceId), inArray(cronMonitor.id, uniq(cronIds))));
			if (found.length !== uniq(cronIds).length) throw new RequestError(400, "monitor_not_found", "A cron monitor of this component is not in the page's workspace.");
		}
	}

	async createComponent(page: PageRow, body: CreateStatusComponentBody): Promise<ComponentRow> {
		const flowIds = [...new Set(body.flowIds ?? [])];
		const cronIds = [...new Set(body.cronIds ?? [])];
		const automationIds = [...new Set(body.automationIds ?? [])];
		await this.checkMonitors(page.workspaceId, flowIds, cronIds, automationIds);
		const position = body.position ?? (await this.components(page.id)).length;
		const [row] = await this.deps.db.insert(statusComponent).values({ id: newId("stc"), pageId: page.id, name: body.name, description: body.description ?? null, position, flowIds, cronIds, automationIds }).returning();
		await this.touch(page.id);
		return row!;
	}

	async updateComponent(row: ComponentRow, page: PageRow, body: PatchStatusComponentBody): Promise<ComponentRow> {
		const flowIds = body.flowIds ? [...new Set(body.flowIds)] : row.flowIds;
		const cronIds = body.cronIds ? [...new Set(body.cronIds)] : row.cronIds;
		const automationIds = body.automationIds ? [...new Set(body.automationIds)] : row.automationIds;
		if (body.flowIds || body.cronIds || body.automationIds) await this.checkMonitors(page.workspaceId, body.flowIds ? flowIds : [], body.cronIds ? cronIds : [], body.automationIds ? automationIds : []);
		const [updated] = await this.deps.db
			.update(statusComponent)
			.set({ name: body.name ?? row.name, description: body.description === undefined ? row.description : body.description, position: body.position ?? row.position, flowIds, cronIds, automationIds })
			.where(eq(statusComponent.id, row.id))
			.returning();
		await this.touch(page.id);
		return updated!;
	}

	async deleteComponent(row: ComponentRow): Promise<void> {
		await this.deps.db.delete(statusComponent).where(eq(statusComponent.id, row.id));
		await this.touch(row.pageId);
	}

	private async touch(pageId: string): Promise<void> {
		await this.deps.db.update(statusPage).set({ updatedAt: new Date() }).where(eq(statusPage.id, pageId));
	}

	// -------------------------------------------------------------------------
	// Component state and history
	// -------------------------------------------------------------------------

	/** Each component's state now: its monitors (member-state.ts), or maintenance while a window covers it. */
	async componentStates(page: PageRow, components: ComponentRow[], now = new Date()): Promise<Map<string, ComponentState>> {
		const { db } = this.deps;
		const flowIds = [...new Set(components.flatMap((c) => c.flowIds))];
		const cronIds = [...new Set(components.flatMap((c) => c.cronIds))];
		const flowState = new Map<string, MemberState>();
		if (flowIds.length) {
			// Only the page's own workspace: a component can never show someone else's monitor.
			const flows = await db.select({ id: flow.id, schedule: flow.schedule, timezone: flow.timezone, active: flow.active }).from(flow).where(and(eq(flow.workspaceId, page.workspaceId), inArray(flow.id, flowIds)));
			const last = flows.length
				? await db
						.selectDistinctOn([flowRun.flowId], { flowId: flowRun.flowId, status: flowRun.status, startedAt: flowRun.startedAt })
						.from(flowRun)
						.where(and(inArray(flowRun.flowId, flows.map((f) => f.id)), ne(flowRun.status, "running")))
						.orderBy(flowRun.flowId, desc(flowRun.startedAt))
				: [];
			const lastBy = new Map(last.map((r) => [r.flowId, r]));
			for (const f of flows) flowState.set(f.id, deriveFlowState(lastBy.get(f.id) ?? null, now.getTime(), stalenessMsForSchedule(f.active ? f.schedule : null, f.timezone)));
		}
		const cronState = new Map<string, MemberState>();
		if (cronIds.length) {
			const crons = await db.select({ id: cronMonitor.id, status: cronMonitor.status, active: cronMonitor.active }).from(cronMonitor).where(and(eq(cronMonitor.workspaceId, page.workspaceId), inArray(cronMonitor.id, cronIds)));
			for (const c of crons) cronState.set(c.id, deriveCronState(c));
		}
		const automationIds = [...new Set(components.flatMap((c) => c.automationIds))];
		const autoState = new Map<string, MemberState>();
		if (automationIds.length) {
			// The page's own project only, as for flows: what each health block said on its last run.
			const rows = await db.select({ id: automation.objectId, lastHealth: automation.lastHealth, enabled: automation.enabled }).from(automation).where(and(eq(automation.projectId, page.workspaceId), inArray(automation.objectId, automationIds)));
			for (const a of rows) autoState.set(a.id, deriveAutomationState(a));
		}
		const active = await db.select().from(maintenanceWindow).where(and(eq(maintenanceWindow.pageId, page.id), lte(maintenanceWindow.startsAt, now), gt(maintenanceWindow.endsAt, now)));
		const out = new Map<string, ComponentState>();
		for (const c of components) {
			const members = [...c.flowIds.map((id) => flowState.get(id) ?? "unknown"), ...c.cronIds.map((id) => cronState.get(id) ?? "unknown"), ...c.automationIds.map((id) => autoState.get(id) ?? "unknown")] as MemberState[];
			const inMaintenance = active.some((m) => m.componentIds.length === 0 || m.componentIds.includes(c.id));
			out.set(c.id, deriveComponentState(members, inMaintenance));
		}
		return out;
	}

	/**
	 * 90 days per component, oldest first: each day from the checks that ran (flow runs by start, cron executions by
	 * creation). Runs are kept per the workspace's retention (30 days by default): older days are "no data".
	 */
	async history(page: PageRow, components: ComponentRow[], now = new Date()): Promise<Map<string, ComponentHistory>> {
		const { db } = this.deps;
		const today = new Date(`${dayKey(now)}T00:00:00Z`);
		const since = new Date(today.getTime() - (HISTORY_DAYS - 1) * DAY_MS);
		const flowIds = [...new Set(components.flatMap((c) => c.flowIds))];
		const cronIds = [...new Set(components.flatMap((c) => c.cronIds))];
		const counts = new Map<string, Map<string, { passed: number; failed: number }>>();
		const add = (key: string, day: string, passed: number, failed: number) => {
			const days = counts.get(key) ?? new Map<string, { passed: number; failed: number }>();
			const c = days.get(day) ?? { passed: 0, failed: 0 };
			c.passed += Number(passed);
			c.failed += Number(failed);
			days.set(day, c);
			counts.set(key, days);
		};
		if (flowIds.length) {
			const day = sql<string>`to_char(${flowRun.startedAt} at time zone 'UTC', 'YYYY-MM-DD')`;
			const rows = await db
				.select({ id: flowRun.flowId, day, passed: sql<number>`count(*) filter (where ${flowRun.status} = 'passed')`, failed: sql<number>`count(*) filter (where ${flowRun.status} in ('failed', 'timeout', 'error'))` })
				.from(flowRun)
				.innerJoin(flow, eq(flow.id, flowRun.flowId))
				.where(and(eq(flow.workspaceId, page.workspaceId), inArray(flowRun.flowId, flowIds), gte(flowRun.startedAt, since)))
				.groupBy(flowRun.flowId, day);
			for (const r of rows) add(`flow:${r.id}`, r.day, r.passed, r.failed);
		}
		if (cronIds.length) {
			const day = sql<string>`to_char(${cronExecution.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
			const rows = await db
				.select({ id: cronExecution.monitorId, day, passed: sql<number>`count(*) filter (where ${cronExecution.status} = 'succeeded')`, failed: sql<number>`count(*) filter (where ${cronExecution.status} in ('failed', 'stuck'))` })
				.from(cronExecution)
				.innerJoin(cronMonitor, eq(cronMonitor.id, cronExecution.monitorId))
				.where(and(eq(cronMonitor.workspaceId, page.workspaceId), inArray(cronExecution.monitorId, cronIds), gte(cronExecution.createdAt, since)))
				.groupBy(cronExecution.monitorId, day);
			for (const r of rows) add(`cron:${r.id}`, r.day, r.passed, r.failed);
		}
		const automationIds = [...new Set(components.flatMap((c) => c.automationIds))];
		if (automationIds.length) {
			// Health block runs: up passes, degraded and down fail; test runs and runs without a health say are left out.
			const day = sql<string>`to_char(${automationRun.startedAt} at time zone 'UTC', 'YYYY-MM-DD')`;
			const rows = await db
				.select({ id: automationRun.objectId, day, passed: sql<number>`count(*) filter (where ${automationRun.health} = 'up')`, failed: sql<number>`count(*) filter (where ${automationRun.health} in ('degraded', 'down'))` })
				.from(automationRun)
				.where(and(eq(automationRun.projectId, page.workspaceId), inArray(automationRun.objectId, automationIds), eq(automationRun.test, false), gte(automationRun.startedAt, since)))
				.groupBy(automationRun.objectId, day);
			for (const r of rows) add(`automation:${r.id}`, r.day, r.passed, r.failed);
		}
		const dates = Array.from({ length: HISTORY_DAYS }, (_, i) => dayKey(new Date(since.getTime() + i * DAY_MS)));
		const out = new Map<string, ComponentHistory>();
		for (const c of components) {
			const keys = [...c.flowIds.map((id) => `flow:${id}`), ...c.cronIds.map((id) => `cron:${id}`), ...c.automationIds.map((id) => `automation:${id}`)];
			const perDay = dates.map((date) => {
				let passed = 0;
				let failed = 0;
				for (const k of keys) {
					const v = counts.get(k)?.get(date);
					if (v) {
						passed += v.passed;
						failed += v.failed;
					}
				}
				return { date, passed, failed };
			});
			const uptime = (slice: typeof perDay) => {
				const p = slice.reduce((s, d) => s + d.passed, 0);
				const f = slice.reduce((s, d) => s + d.failed, 0);
				return p + f === 0 ? null : (p / (p + f)) * 100;
			};
			out.set(c.id, { days: perDay.map((d) => ({ date: d.date, state: dayStateFromCounts(d.passed, d.failed) })), uptime30d: uptime(perDay.slice(-30)), uptime90d: uptime(perDay) });
		}
		return out;
	}

	// -------------------------------------------------------------------------
	// Incidents
	// -------------------------------------------------------------------------

	async incident(id: string): Promise<IncidentRow | null> {
		const [row] = await this.deps.db.select().from(incident).where(eq(incident.id, id));
		return row ?? null;
	}

	private async updatesFor(ids: string[]): Promise<Map<string, UpdateRow[]>> {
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

	// -------------------------------------------------------------------------
	// Public answers
	// -------------------------------------------------------------------------

	/** A published page by slug; anything else (unknown, unpublished) is the same 404. */
	async publishedPage(slug: string): Promise<PageRow> {
		const [row] = await this.deps.db.select().from(statusPage).where(and(eq(statusPage.slug, slug), eq(statusPage.published, true)));
		if (!row) throw new RequestError(404, "status_page_not_found", "No status page here.");
		return row;
	}

	private pageInfo(page: PageRow) {
		return { slug: page.slug, title: page.title, description: page.description, url: this.pageUrl(page.slug), subscriptionsEnabled: page.subscriptionsEnabled };
	}

	/** Public incidents: published only, updates newest first, the postmortem only once a person published it. */
	async publicIncidents(rows: IncidentRow[]): Promise<PublicIncident[]> {
		const published = rows.filter((r) => r.published);
		if (!published.length) return [];
		const updates = await this.updatesFor(published.map((r) => r.id));
		const pms = new Map((await this.deps.db.select().from(incidentPostmortem).where(and(inArray(incidentPostmortem.incidentId, published.map((r) => r.id)), eq(incidentPostmortem.published, true)))).map((p) => [p.incidentId, p]));
		return published.map((r) => {
			const pm = pms.get(r.id);
			return {
				id: r.id,
				title: r.title,
				status: r.status,
				impact: r.impact,
				componentIds: r.componentIds,
				startedAt: r.startedAt.toISOString(),
				resolvedAt: iso(r.resolvedAt),
				updates: (updates.get(r.id) ?? []).map((u) => ({ id: u.id, status: u.status, body: u.body, createdAt: u.createdAt.toISOString() })),
				postmortem: pm
					? { summary: pm.summary, impact: pm.impact, rootCause: pm.rootCause, contributingFactors: pm.contributingFactors, resolution: pm.resolution, lessons: pm.lessons, actionItems: pm.actionItems.map((a) => ({ title: a.title, done: a.done })), updatedAt: iso(pm.updatedAt) }
					: null,
			};
		});
	}

	publicMaintenance(rows: MaintenanceRow[], now: Date): PublicMaintenance[] {
		return rows.map((m) => ({ id: m.id, title: m.title, body: m.body, componentIds: m.componentIds, startsAt: m.startsAt.toISOString(), endsAt: m.endsAt.toISOString(), active: m.startsAt <= now && m.endsAt > now }));
	}

	async publicPage(slug: string, now = new Date()): Promise<PublicStatusPage> {
		const { db } = this.deps;
		const page = await this.publishedPage(slug);
		const components = await this.components(page.id);
		const [states, history] = await Promise.all([this.componentStates(page, components, now), this.history(page, components, now)]);
		const open = await db.select().from(incident).where(and(eq(incident.pageId, page.id), eq(incident.published, true), ne(incident.status, "resolved"))).orderBy(desc(incident.startedAt)).limit(50);
		const recent = await db
			.select()
			.from(incident)
			.where(and(eq(incident.pageId, page.id), eq(incident.published, true), eq(incident.status, "resolved"), gte(incident.resolvedAt, new Date(now.getTime() - RECENT_DAYS * DAY_MS))))
			.orderBy(desc(incident.startedAt))
			.limit(20);
		const windows = await db.select().from(maintenanceWindow).where(and(eq(maintenanceWindow.pageId, page.id), gt(maintenanceWindow.endsAt, now))).orderBy(asc(maintenanceWindow.startsAt)).limit(20);
		const publicComponents = components.map((c) => {
			const h = history.get(c.id)!;
			return { id: c.id, name: c.name, description: c.description, state: states.get(c.id) ?? "unknown", uptime30d: h.uptime30d, uptime90d: h.uptime90d, days: h.days };
		});
		return {
			page: this.pageInfo(page),
			state: overallState(publicComponents),
			message: pageHealth(publicComponents).message,
			updatedAt: now.toISOString(),
			components: publicComponents,
			incidents: await this.publicIncidents(open),
			recent: await this.publicIncidents(recent),
			maintenance: this.publicMaintenance(windows, now),
		};
	}

	async publicHistory(slug: string, now = new Date()): Promise<PublicStatusHistory> {
		const { db } = this.deps;
		const page = await this.publishedPage(slug);
		const components = await this.components(page.id);
		const rows = await db.select().from(incident).where(and(eq(incident.pageId, page.id), eq(incident.published, true))).orderBy(desc(incident.startedAt)).limit(100);
		const windows = await db
			.select()
			.from(maintenanceWindow)
			.where(and(eq(maintenanceWindow.pageId, page.id), lte(maintenanceWindow.endsAt, now)))
			.orderBy(desc(maintenanceWindow.startsAt))
			.limit(50);
		return { page: this.pageInfo(page), components: components.map((c) => ({ id: c.id, name: c.name })), incidents: await this.publicIncidents(rows), maintenance: this.publicMaintenance(windows, now) };
	}

	async publicIncident(slug: string, id: string) {
		const page = await this.publishedPage(slug);
		const [row] = await this.deps.db.select().from(incident).where(and(eq(incident.id, id), eq(incident.pageId, page.id), eq(incident.published, true)));
		if (!row) throw new RequestError(404, "incident_not_found", "No such incident on this page.");
		const components = await this.components(page.id);
		return { page: this.pageInfo(page), components: components.map((c) => ({ id: c.id, name: c.name })), incident: (await this.publicIncidents([row]))[0]! };
	}

	/** For the Atom feed: the newest published incidents. */
	async feedIncidents(slug: string): Promise<{ page: PageRow; incidents: PublicIncident[] }> {
		const page = await this.publishedPage(slug);
		const rows = await this.deps.db.select().from(incident).where(and(eq(incident.pageId, page.id), eq(incident.published, true))).orderBy(desc(incident.startedAt)).limit(30);
		return { page, incidents: await this.publicIncidents(rows) };
	}

	// -------------------------------------------------------------------------
	// Subscribers (double opt-in)
	// -------------------------------------------------------------------------

	/**
	 * Subscribing sends a confirmation; nothing else is sent until it is confirmed. The answer is the same whether the
	 * address was new, waiting or already confirmed, so it says nothing about who subscribed.
	 */
	async subscribe(slug: string, rawEmail: string, ip: string): Promise<StatusSubscriptionAnswer> {
		const { db, limiter } = this.deps;
		const page = await this.publishedPage(slug);
		if (!page.subscriptionsEnabled) throw new RequestError(409, "subscriptions_off", "This page does not take subscriptions.");
		await limiter.hit(`status-subscribe-ip:${ip}`, { max: 10, windowMs: 60 * 60_000 });
		await limiter.hit(`status-subscribe-page:${page.id}`, { max: 200, windowMs: 60 * 60_000 });
		const email = rawEmail.trim().toLowerCase();
		const answer: StatusSubscriptionAnswer = { ok: true, page: { slug: page.slug, title: page.title, url: this.pageUrl(page.slug) }, message: `Check ${email} for a link to confirm your subscription.` };
		const [existing] = await db.select().from(statusSubscriber).where(and(eq(statusSubscriber.pageId, page.id), eq(statusSubscriber.email, email)));
		if (existing?.confirmedAt) return answer;
		if (existing?.confirmSentAt && Date.now() - existing.confirmSentAt.getTime() < CONFIRM_RESEND_MS) return answer;
		const token = randomToken(32);
		const confirmTokenHash = await sha256Hex(token);
		if (existing) {
			await db.update(statusSubscriber).set({ confirmTokenHash, confirmSentAt: new Date() }).where(eq(statusSubscriber.id, existing.id));
		} else {
			const id = newId("ssub");
			await db.insert(statusSubscriber).values({ id, pageId: page.id, email, confirmTokenHash, unsubscribeTokenHash: await sha256Hex(unsubscribeToken(this.deps.emailKey, id)), confirmSentAt: new Date() });
		}
		const mail = confirmEmail({ webUrl: this.deps.env.PUBLIC_WEB_URL, pageTitle: page.title, pageUrl: this.pageUrl(page.slug), confirmUrl: `${this.deps.env.PUBLIC_API_URL}/status/confirm/${token}` });
		await this.deps.mailer.send({ to: email, kind: "notify", ...mail });
		return answer;
	}

	async confirm(token: string): Promise<StatusSubscriptionAnswer> {
		const { db } = this.deps;
		const [row] = await db
			.select({ sub: statusSubscriber, page: statusPage })
			.from(statusSubscriber)
			.innerJoin(statusPage, eq(statusPage.id, statusSubscriber.pageId))
			.where(eq(statusSubscriber.confirmTokenHash, await sha256Hex(token)));
		if (!row || (row.sub.confirmSentAt && Date.now() - row.sub.confirmSentAt.getTime() > CONFIRM_TTL_MS)) throw new RequestError(404, "subscription_not_found", "This confirmation link is not valid any more. Subscribe again from the status page.");
		await db.update(statusSubscriber).set({ confirmedAt: new Date(), confirmTokenHash: null }).where(eq(statusSubscriber.id, row.sub.id));
		return { ok: true, page: { slug: row.page.slug, title: row.page.title, url: this.pageUrl(row.page.slug) }, message: `You will get an email when ${row.page.title} posts an incident update or maintenance.` };
	}

	async unsubscribe(token: string): Promise<StatusSubscriptionAnswer> {
		const { db } = this.deps;
		const [row] = await db
			.select({ sub: statusSubscriber, page: statusPage })
			.from(statusSubscriber)
			.innerJoin(statusPage, eq(statusPage.id, statusSubscriber.pageId))
			.where(eq(statusSubscriber.unsubscribeTokenHash, await sha256Hex(token)));
		if (!row) throw new RequestError(404, "subscription_not_found", "This address is not subscribed (any more).");
		await db.delete(statusSubscriber).where(eq(statusSubscriber.id, row.sub.id));
		return { ok: true, page: { slug: row.page.slug, title: row.page.title, url: this.pageUrl(row.page.slug) }, message: `You will not get any more emails from ${row.page.title}.` };
	}

	// -------------------------------------------------------------------------
	// Notifications and the worker
	// -------------------------------------------------------------------------

	/** Queues one email to subscribers; the source key makes it happen once. */
	private async queue(pageId: string, input: { sourceKey: string; kind: "incident" | "maintenance"; subject: string; title: string; body: string; href: string }): Promise<void> {
		await this.deps.db
			.insert(statusNotification)
			.values({ id: newId("snev"), pageId, ...input })
			.onConflictDoNothing();
	}

	async queueIncidentUpdate(page: PageRow, row: IncidentRow, update: UpdateRow): Promise<void> {
		const label = INCIDENT_STATUS[update.status].label;
		await this.queue(page.id, { sourceKey: `incident-update:${update.id}`, kind: "incident", subject: `[${page.title}] ${label}: ${row.title}`, title: `${label}: ${row.title}`, body: update.body, href: this.incidentUrl(page.slug, row.id) });
	}

	/** Starts and ends maintenance windows: subscribers hear once of each (maintenance-ticker.ts in Internalize). */
	async tickMaintenance(now = new Date()): Promise<{ started: number; ended: number }> {
		const { db } = this.deps;
		let started = 0;
		let ended = 0;
		const due = await db
			.select({ m: maintenanceWindow, page: statusPage })
			.from(maintenanceWindow)
			.innerJoin(statusPage, eq(statusPage.id, maintenanceWindow.pageId))
			.where(or(and(lte(maintenanceWindow.startsAt, now), isNull(maintenanceWindow.notifiedStartAt)), and(lte(maintenanceWindow.endsAt, now), isNull(maintenanceWindow.notifiedEndAt))));
		for (const { m, page } of due) {
			const range = `${m.startsAt.toISOString().slice(0, 16).replace("T", " ")} to ${m.endsAt.toISOString().slice(0, 16).replace("T", " ")} UTC`;
			if (!m.notifiedStartAt) {
				// Stamped before queueing, and only by the one process that wins the stamp.
				const [claimed] = await db.update(maintenanceWindow).set({ notifiedStartAt: now }).where(and(eq(maintenanceWindow.id, m.id), isNull(maintenanceWindow.notifiedStartAt))).returning();
				// A window created after it began, or already over, is not announced as starting.
				if (claimed && m.endsAt > now && m.startsAt.getTime() >= m.createdAt.getTime() - 60_000) {
					started++;
					await this.queue(page.id, { sourceKey: `maintenance-start:${m.id}`, kind: "maintenance", subject: `[${page.title}] Maintenance started: ${m.title}`, title: `Maintenance started: ${m.title}`, body: `${m.body ? `${m.body}\n\n` : ""}Scheduled for ${range}.`, href: this.pageUrl(page.slug) });
				}
			}
			if (m.endsAt <= now && !m.notifiedEndAt) {
				const [claimed] = await db.update(maintenanceWindow).set({ notifiedEndAt: now }).where(and(eq(maintenanceWindow.id, m.id), isNull(maintenanceWindow.notifiedEndAt))).returning();
				// Only a window whose start was announced gets an end email.
				const [announced] = await db.select({ id: statusNotification.id }).from(statusNotification).where(and(eq(statusNotification.pageId, page.id), eq(statusNotification.sourceKey, `maintenance-start:${m.id}`)));
				if (claimed && announced) {
					ended++;
					await this.queue(page.id, { sourceKey: `maintenance-end:${m.id}`, kind: "maintenance", subject: `[${page.title}] Maintenance completed: ${m.title}`, title: `Maintenance completed: ${m.title}`, body: `The maintenance scheduled for ${range} is over.`, href: this.pageUrl(page.slug) });
				}
			}
		}
		return { started, ended };
	}

	/**
	 * Mails queued notifications to the page's subscribers confirmed by the time it was queued (nobody gets old news
	 * on signing up), in id order from the notification's cursor, so
	 * a worker that stopped half way goes on without mailing anyone twice. A page that is unpublished or takes no
	 * subscriptions any more sends nothing.
	 */
	async sendNotifications(budget = MAILS_PER_TICK): Promise<{ sent: number }> {
		const { db, env } = this.deps;
		let sent = 0;
		const queued = await db
			.select({ n: statusNotification, page: statusPage })
			.from(statusNotification)
			.innerJoin(statusPage, eq(statusPage.id, statusNotification.pageId))
			.where(inArray(statusNotification.state, ["queued", "sending"]))
			.orderBy(asc(statusNotification.createdAt))
			.limit(50);
		for (const { n, page } of queued) {
			if (!page.published || !page.subscriptionsEnabled) {
				await db.update(statusNotification).set({ state: "done", doneAt: new Date() }).where(eq(statusNotification.id, n.id));
				continue;
			}
			if (n.state === "queued") await db.update(statusNotification).set({ state: "sending" }).where(eq(statusNotification.id, n.id));
			let cursor = n.cursor;
			let done = false;
			while (!done) {
				if (sent >= budget) return { sent };
				const subs = await db
					.select()
					.from(statusSubscriber)
					.where(and(eq(statusSubscriber.pageId, page.id), lte(statusSubscriber.confirmedAt, n.createdAt), cursor ? gt(statusSubscriber.id, cursor) : sql`true`))
					.orderBy(asc(statusSubscriber.id))
					.limit(Math.min(50, budget - sent));
				for (const s of subs) {
					const token = unsubscribeToken(this.deps.emailKey, s.id);
					const mail = updateEmail({
						webUrl: env.PUBLIC_WEB_URL,
						pageTitle: page.title,
						kind: n.kind,
						subject: n.subject,
						title: n.title,
						body: n.body,
						href: n.href,
						unsubscribeUrl: `${env.PUBLIC_API_URL}/status/unsubscribe/${token}`,
						oneClickUrl: `${env.PUBLIC_API_URL}/v1/status/unsubscribe/${token}`,
					});
					await this.deps.mailer.send({ to: s.email, kind: "notify", ...mail });
					sent++;
					cursor = s.id;
					await db.update(statusNotification).set({ cursor, sent: sql`${statusNotification.sent} + 1` }).where(eq(statusNotification.id, n.id));
				}
				if (subs.length < 50 && sent < budget) done = true;
			}
			await db.update(statusNotification).set({ state: "done", doneAt: new Date() }).where(eq(statusNotification.id, n.id));
		}
		return { sent };
	}

	/** One worker pass; tests call it directly. */
	async tick(now = new Date()): Promise<{ started: number; ended: number; sent: number }> {
		const m = await this.tickMaintenance(now);
		const { sent } = await this.sendNotifications();
		return { ...m, sent };
	}

	// -------------------------------------------------------------------------
	// Auto-incidents
	// -------------------------------------------------------------------------

	/** A monitor alert: opens, extends or proposes resolving the auto-incident of each page the monitor is on. Never throws. */
	async onAlert(input: AlertInput, now = new Date()): Promise<void> {
		try {
			const kind = alertKind(input.event);
			if (!kind || (input.monitorKind !== "flow" && input.monitorKind !== "cron")) return;
			const { db } = this.deps;
			const column = input.monitorKind === "flow" ? statusComponent.flowIds : statusComponent.cronIds;
			const rows = await db
				.select({ component: statusComponent, page: statusPage })
				.from(statusComponent)
				.innerJoin(statusPage, eq(statusPage.id, statusComponent.pageId))
				.where(and(eq(statusPage.workspaceId, input.workspaceId), ne(statusPage.autoIncidentMode, "off"), sql`${column} @> ${JSON.stringify([input.monitorId])}::jsonb`));
			const byPage = new Map<string, { page: PageRow; components: ComponentRow[] }>();
			for (const r of rows) {
				const entry = byPage.get(r.page.id) ?? { page: r.page, components: [] };
				entry.components.push(r.component);
				byPage.set(r.page.id, entry);
			}
			const key = monitorKey(input.monitorKind, input.monitorId);
			for (const { page, components } of byPage.values()) {
				if (kind === "down") await this.autoFailure(page, components, key, input, now);
				else await this.autoRecovery(page, components, key, now);
			}
		} catch (err) {
			console.error(JSON.stringify({ tag: "status_auto_incident_failed", monitor: `${input.monitorKind}:${input.monitorId}`, error: String(err) }));
		}
	}

	private async openAuto(pageId: string): Promise<IncidentRow[]> {
		return this.deps.db.select().from(incident).where(and(eq(incident.pageId, pageId), eq(incident.autoCreated, true), ne(incident.status, "resolved")));
	}

	private async autoFailure(page: PageRow, components: ComponentRow[], key: string, input: AlertInput, now: Date): Promise<void> {
		const { db } = this.deps;
		const open = await this.openAuto(page.id);
		const plan = planFailure(open, key, now);
		if (plan.action === "skip") return;
		const names = components.map((c) => c.name);
		const note = monitorNote(input.monitorKind as "flow" | "cron", input.monitorId, input.monitorName);
		if (plan.action === "merge") {
			const target = open.find((i) => i.id === plan.incidentId)!;
			const [updated] = await db
				.update(incident)
				.set({
					componentIds: [...new Set([...target.componentIds, ...components.map((c) => c.id)])],
					autoMonitorKeys: [...new Set([...target.autoMonitorKeys, key])],
					internalNote: target.internalNote ? `${target.internalNote}\n${note}` : note,
					impact: target.humanEdited ? target.impact : "major",
					resolveProposedAt: null,
					updatedAt: now,
				})
				.where(eq(incident.id, target.id))
				.returning();
			// The incident keeps the status a person may have set.
			await this.addUpdate(updated!, page, { status: updated!.status, body: mergeUpdateBody(names) }, null);
			return;
		}
		const published = page.autoIncidentMode === "publish";
		const row = await insertIncident(db, { id: newId("inc"), pageId: page.id, workspaceId: page.workspaceId, title: autoTitle(names), status: "investigating", impact: names.length > 1 ? "major" : "minor", componentIds: components.map((c) => c.id), published, autoCreated: true, autoMonitorKeys: [key], internalNote: note, startedAt: now });
		const [update] = await db.insert(incidentUpdate).values({ id: newId("incu"), incidentId: row!.id, status: "investigating", body: autoBody(names), createdAt: now }).returning();
		if (published) await this.queueIncidentUpdate(page, row!, update!);
	}

	private async autoRecovery(page: PageRow, components: ComponentRow[], key: string, now: Date): Promise<void> {
		const open = await this.openAuto(page.id);
		const plan = planRecovery(open, key);
		if (!plan) return;
		const target = open.find((i) => i.id === plan.incidentId)!;
		const [updated] = await this.deps.db
			.update(incident)
			.set({ autoMonitorKeys: plan.remaining, resolveProposedAt: plan.allRecovered ? now : null, updatedAt: now })
			.where(eq(incident.id, target.id))
			.returning();
		await this.addUpdate(updated!, page, { status: updated!.status, body: recoveryUpdateBody(components.map((c) => c.name), plan.allRecovered) }, null);
	}
}
