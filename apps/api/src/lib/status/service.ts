import { newId, randomToken, RequestError, sha256Hex } from "@yard/shared";
import type { PublicIncident, PublicMaintenance, PublicStatusHistory, PublicStatusPage, StatusSubscriptionAnswer } from "@yard/shared/contract";
import { INCIDENT_STATUS, overallState } from "@yard/shared/status";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { incident, incidentPostmortem, incidentUpdate, maintenanceWindow, statusComponent, statusNotification, statusPage, statusSubscriber } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { AlertInput } from "../monitors/alerts.ts";
import { alertKind, autoBody, autoTitle, mergeUpdateBody, monitorKey, monitorNote, planFailure, planRecovery, recoveryUpdateBody } from "./auto-incidents.ts";
import { IncidentDrafts } from "./drafts.ts";
import { pageHealth } from "./member-state.ts";
import { confirmEmail, unsubscribeToken, updateEmail } from "./notify.ts";
import { StatusIncidents } from "./incidents.ts";
import { CONFIRM_RESEND_MS, CONFIRM_TTL_MS, type ComponentRow, DAY_MS, type IncidentRow, insertIncident, iso, MAILS_PER_TICK, type MaintenanceRow, type PageRow, RECENT_DAYS, STATUS_TICK_MS, type UpdateRow } from "./rows.ts";

/**
 * Status pages, incidents, maintenance and subscribers (docs/public/features/status-pages.md), ported from
 * Internalize's status-pages and incidents modules. A page belongs to a workspace and shows components made of that
 * workspace's flows and cron monitors. A worker under `cluster.leader("status")` starts and ends maintenance and
 * mails confirmed subscribers.
 */

export { type ComponentRow, HISTORY_DAYS, type IncidentRow, type MaintenanceRow, type PageRow, STATUS_TICK_MS, type UpdateRow } from "./rows.ts";

/** The status service: pages and components (pages.ts), incidents and maintenance (incidents.ts), and here the public answers, subscribers, the worker and auto-incidents. */
export class Status extends StatusIncidents {
	readonly drafts: IncidentDrafts;
	private timer: (() => void) | null = null;

	constructor(deps: AppDeps) {
		super(deps);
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
