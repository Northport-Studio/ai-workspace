import { newId, randomToken, RequestError, slugify } from "@yard/shared";
import type { CreateStatusComponentBody, CreateStatusPageBody, PatchStatusComponentBody, PatchStatusPageBody, StatusComponent, StatusPage } from "@yard/shared/contract";
import { type ComponentState, dayStateFromCounts, isValidStatusSlug, statusIncidentUrl, statusPageUrl } from "@yard/shared/status";
import { and, asc, count, desc, eq, gt, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { automation, automationRun, cronExecution, cronMonitor, flow, flowRun, incident, maintenanceWindow, statusComponent, statusPage, statusSubscriber } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { deriveAutomationState, deriveComponentState, deriveCronState, deriveFlowState, type MemberState, pageHealth, stalenessMsForSchedule } from "./member-state.ts";

import { type ComponentHistory, type ComponentRow, DAY_MS, dayKey, HISTORY_DAYS, type PageRow } from "./rows.ts";

/** Status pages and their components, and each component's state now and over the last days. `Status` (service.ts) builds on it. */
export abstract class StatusPages {
	constructor(protected readonly deps: AppDeps) {}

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
}
