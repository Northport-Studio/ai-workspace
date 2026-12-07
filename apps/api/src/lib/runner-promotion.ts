import { ADMIN_RUNNERS_HREF, orgRunnersHref, RequestError } from "@yard/shared";
import type { ConfirmRunnerPromotionBody, RunnerPromotion, RunnerPromotionResult, SubmitRunnerPromotionBody } from "@yard/shared/contract";
import { and, count, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { hostedInstance, org, orgMember, publicHost, publishedPort, runner, runnerPromotion, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { LIVE_STATES } from "./hosting.ts";
import { notify } from "./notify.ts";

type RunnerRow = typeof runner.$inferSelect;
type PromotionRow = typeof runnerPromotion.$inferSelect;

/**
 * Making an org or personal runner official (docs/runner.md, Promoting a runner). An instance admin submits it from
 * the runner's settings; any instance admin, the submitter included, confirms or declines it in Admin → Runners. On
 * confirm the same row becomes official: token, device pin, workspaces and (unless asked otherwise) its hosting stay.
 */
export class RunnerPromotions {
	constructor(private readonly deps: AppDeps) {}

	/** The open request of a runner, if any. */
	async openFor(runnerId: string): Promise<PromotionRow | null> {
		const [row] = await this.deps.db.select().from(runnerPromotion).where(and(eq(runnerPromotion.runnerId, runnerId), isNull(runnerPromotion.decision)));
		return row ?? null;
	}

	/** What `Runner.promotion` shows for a runner. */
	async summary(runnerId: string): Promise<{ id: string; state: "open"; requestedBy: { id: string; name: string }; createdAt: string } | null> {
		const p = await this.openFor(runnerId);
		if (!p) return null;
		return { id: p.id, state: "open", requestedBy: await this.person(p.requestedBy), createdAt: p.createdAt.toISOString() };
	}

	async submit(row: RunnerRow, actorId: string, body: SubmitRunnerPromotionBody): Promise<PromotionRow> {
		const { db, devices } = this.deps;
		if (row.scope === "official") throw new RequestError(409, "already_official", `${row.name} is an official computer already.`);
		if (await this.openFor(row.id)) throw new RequestError(409, "promotion_open", `${row.name} already waits for confirmation in Admin → Computers.`);
		if (await devices.pendingChange(row.id)) throw new RequestError(409, "device_change_pending", `${row.name} connected from another machine. Approve or reject that first.`);
		await this.assertDomains(row, body.releaseDomains);
		try {
			const [created] = await db
				.insert(runnerPromotion)
				.values({ runnerId: row.id, requestedBy: actorId, fromScope: row.scope, fromOrgId: row.orgId, fromOwnerId: row.ownerId, tier: body.tier, hosting: body.hosting, releaseDomains: body.releaseDomains, note: body.note || null })
				.returning();
			return created!;
		} catch {
			// Two submits at once: the partial unique index lets one through.
			throw new RequestError(409, "promotion_open", `${row.name} already waits for confirmation in Admin → Computers.`);
		}
	}

	/** Closes an open request without changing the runner. */
	async close(p: PromotionRow, actorId: string, decision: "declined" | "withdrawn"): Promise<void> {
		const done = await this.deps.db
			.update(runnerPromotion)
			.set({ decision, decidedBy: actorId, decidedAt: new Date() })
			.where(and(eq(runnerPromotion.id, p.id), isNull(runnerPromotion.decision)))
			.returning({ id: runnerPromotion.id });
		if (!done.length) throw new RequestError(409, "promotion_closed", "This request was already decided.");
	}

	async byId(id: string): Promise<PromotionRow> {
		const [row] = await this.deps.db.select().from(runnerPromotion).where(eq(runnerPromotion.id, id));
		if (!row) throw new RequestError(404, "promotion_not_found");
		return row;
	}

	/** Every open request, oldest first, with what confirming it would change. */
	async listOpen(): Promise<RunnerPromotion[]> {
		const rows = await this.deps.db.select().from(runnerPromotion).where(isNull(runnerPromotion.decision)).orderBy(desc(runnerPromotion.createdAt));
		return Promise.all(rows.map((p) => this.dto(p)));
	}

	async dto(p: PromotionRow): Promise<RunnerPromotion> {
		const { db, links } = this.deps;
		const [r] = await db.select().from(runner).where(eq(runner.id, p.runnerId));
		const [o] = p.fromOrgId ? await db.select({ id: org.id, name: org.name }).from(org).where(eq(org.id, p.fromOrgId)) : [];
		return {
			id: p.id,
			runner: { id: p.runnerId, name: r?.name ?? "", online: links.isOnline(p.runnerId), hostingEnabled: r?.hostingEnabled ?? false },
			from: { scope: p.fromScope, org: o ?? null, owner: p.fromOwnerId ? await this.person(p.fromOwnerId) : null },
			requestedBy: await this.person(p.requestedBy),
			tier: p.tier,
			hosting: p.hosting,
			releaseDomains: p.releaseDomains,
			note: p.note,
			createdAt: p.createdAt.toISOString(),
			preview: await this.preview(r!),
		};
	}

	/** What confirming would change: who runs on it, what runs there, and what holds its name or the edge. */
	async preview(r: RunnerRow): Promise<RunnerPromotion["preview"]> {
		const { db, hosting } = this.deps;
		const byOrg = await db.select({ id: org.id, name: org.name, n: count() }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(and(eq(workspace.runnerId, r.id), ne(workspace.status, "archived"))).groupBy(org.id, org.name);
		const instances = await db.select().from(hostedInstance).where(and(eq(hostedInstance.runnerId, r.id), inArray(hostedInstance.state, [...LIVE_STATES, "sleeping"])));
		const domains = (await hosting.domainRows(r.id)).map((d) => ({ domain: d.domain, status: d.status }));
		const [ports] = await db.select({ n: count() }).from(publishedPort).where(eq(publishedPort.runnerId, r.id));
		const labels = await this.edgeLabels(r.id);
		const [clash] = await db.select({ id: runner.id }).from(runner).where(and(eq(runner.scope, "official"), eq(runner.name, r.name), ne(runner.id, r.id)));
		const edge = await hosting.edgeRow();
		return {
			orgs: byOrg.map((x) => ({ id: x.id, name: x.name, workspaces: x.n })),
			workspaces: byOrg.reduce((n, x) => n + x.n, 0),
			runningApps: instances.length,
			domains,
			publishedPorts: ports?.n ?? 0,
			edgeLabels: labels,
			nameTaken: !!clash,
			edgeTaken: !!edge && edge.id !== r.id,
		};
	}

	/**
	 * Confirms a request: the runner becomes official in one transaction, then it is dropped so it reconnects with
	 * its new scope, its hosting is configured again, and the people concerned are told.
	 */
	async confirm(p: PromotionRow, actorId: string, body: ConfirmRunnerPromotionBody): Promise<RunnerPromotionResult> {
		const { db, hosting, links, apps } = this.deps;
		if (p.decision) throw new RequestError(409, "promotion_closed", "This request was already decided.");
		const [r] = await db.select().from(runner).where(eq(runner.id, p.runnerId));
		if (!r) throw new RequestError(404, "runner_not_found");
		if (r.scope === "official") throw new RequestError(409, "already_official", `${r.name} is an official computer already.`);
		const name = body.name ?? r.name;
		const [clash] = await db.select({ id: runner.id }).from(runner).where(and(eq(runner.scope, "official"), eq(runner.name, name), ne(runner.id, r.id)));
		if (clash) throw new RequestError(409, "name_taken", `An official computer is called ${name} already. Give this one another name.`);
		await this.assertDomains(r, body.releaseDomains);
		const live = (await db.select({ id: hostedInstance.id }).from(hostedInstance).where(and(eq(hostedInstance.runnerId, r.id), inArray(hostedInstance.state, [...LIVE_STATES, "sleeping"])))).length;
		if (body.hosting === "edge") {
			const edge = await hosting.edgeRow();
			if (edge && edge.id !== r.id) throw new RequestError(409, "edge_taken", `${edge.name} is the public edge already. One edge per instance.`);
			if (live > 0) throw new RequestError(409, "edge_has_apps", `${r.name} runs ${live} app${live === 1 ? "" : "s"}. The edge runs none: confirm with hosting kept or off, or stop them first.`);
		}

		// Apps stop on the machine before the row changes: once official with hosting off, nothing would stop them.
		const stoppedApps = body.hosting === "off" ? await apps.stopOnRunner(r.id) : 0;
		const all = await hosting.domainRows(r.id);
		const release = new Set(body.hosting === "keep" || body.hosting === "edge" ? body.releaseDomains : all.map((d) => d.domain));
		const kept = all.filter((d) => !release.has(d.domain));
		const released = all.filter((d) => release.has(d.domain));
		// The default domain goes to the next kept one that serves, else the next kept, else none.
		const nextDefault = r.hostingDomain && !release.has(r.hostingDomain) ? r.hostingDomain : (kept.find((d) => d.status === "verified") ?? kept[0])?.domain ?? null;

		await db.transaction(async (tx) => {
			const won = await tx
				.update(runnerPromotion)
				.set({ decision: "confirmed", decidedBy: actorId, decidedAt: new Date(), tier: body.tier, hosting: body.hosting, releaseDomains: body.releaseDomains })
				.where(and(eq(runnerPromotion.id, p.id), isNull(runnerPromotion.decision)))
				.returning({ id: runnerPromotion.id });
			if (!won.length) throw new RequestError(409, "promotion_closed", "This request was already decided.");
			const hostingSet =
				body.hosting === "off"
					? { hostingEnabled: false, hostingPublicSubdomains: false, hostingDomain: null, hostingEdge: false }
					: body.hosting === "edge"
						? { hostingEnabled: true, hostingEdge: true, hostingPublicSubdomains: false, acceptsWorkspaces: false, hostingDomain: nextDefault }
						: { hostingDomain: nextDefault };
			await tx.update(runner).set({ scope: "official", orgId: null, ownerId: null, othersCanEdit: false, tier: body.tier, name, ...hostingSet }).where(eq(runner.id, r.id));
			if (body.hosting !== "keep") {
				// Pointers at a runner that no longer runs apps for them: the next start picks the runner that hosts for each workspace.
				await tx.update(workspace).set({ appsRunnerId: null }).where(eq(workspace.appsRunnerId, r.id));
				await tx.delete(publishedPort).where(eq(publishedPort.runnerId, r.id));
			}
		});
		// Released domains go back: removed here, so the former org (or owner) can claim them on another runner.
		for (const d of released) await hosting.domains.remove(d);

		// A close it reconnects on (not `disconnect`: that says the token is rejected, and the runner stops): the welcome then says official.
		links.drop(r.id, "runner promoted");
		await hosting.configure(r.id).catch(() => null);
		hosting.scheduleEdgeSync();
		const result: RunnerPromotionResult = { runner: { id: r.id, name, tier: body.tier }, hosting: body.hosting, stoppedApps, releasedDomains: released.map((d) => d.domain), keptDomains: kept.map((d) => d.domain) };
		await this.tell(p, r, result);
		return result;
	}

	/** Every domain to give back must be one of the runner's. */
	private async assertDomains(r: RunnerRow, domains: string[]): Promise<void> {
		if (!domains.length) return;
		const own = new Set((await this.deps.hosting.domainRows(r.id)).map((d) => d.domain));
		const unknown = domains.filter((d) => !own.has(d));
		if (unknown.length) throw new RequestError(400, "invalid_request", `${r.name} has no domain ${unknown.join(", ")}.`);
	}

	/** Names on the public edge of apps and published ports that run on this runner. */
	private async edgeLabels(runnerId: string): Promise<number> {
		const { db } = this.deps;
		const insts = await db.select().from(hostedInstance).where(eq(hostedInstance.runnerId, runnerId));
		const ports = await db.select({ id: publishedPort.id }).from(publishedPort).where(eq(publishedPort.runnerId, runnerId));
		if (!insts.length && !ports.length) return 0;
		const portIds = new Set(ports.map((x) => x.id));
		const labels = await db.select().from(publicHost);
		return labels.filter(
			(l) =>
				(l.publishedPortId && portIds.has(l.publishedPortId)) ||
				insts.some((i) => i.repoId === l.repoId && i.appName === l.appName && (i.containerId ? i.containerId === l.containerId : i.environmentId ? i.environmentId === l.environmentId : i.workspaceId === l.workspaceId && !l.containerId && !l.environmentId)),
		).length;
	}

	private async person(id: string): Promise<{ id: string; name: string }> {
		const [u] = await this.deps.db.select({ name: user.name }).from(user).where(eq(user.id, id));
		return { id, name: u?.name ?? "" };
	}

	/** The submitter and the former org's admins (or the owner) learn what happened to the runner, its apps and domains. */
	private async tell(p: PromotionRow, r: RunnerRow, result: RunnerPromotionResult): Promise<void> {
		const { db } = this.deps;
		const former =
			p.fromScope === "personal"
				? p.fromOwnerId
					? [p.fromOwnerId]
					: []
				: p.fromOrgId
					? (await db.select({ id: orgMember.userId, role: orgMember.role }).from(orgMember).where(eq(orgMember.orgId, p.fromOrgId))).filter((m) => m.role === "owner" || m.role === "admin").map((m) => m.id)
					: [];
		const [o] = p.fromOrgId ? await db.select({ slug: org.slug }).from(org).where(eq(org.id, p.fromOrgId)) : [];
		const apps =
			result.hosting === "keep"
				? "Its apps keep running there."
				: result.hosting === "off"
					? `Its hosting is off: ${result.stoppedApps} app${result.stoppedApps === 1 ? " was" : "s were"} stopped with their data kept and start on another computer next time.`
					: "It is now the public edge: it forwards free subdomains and runs no apps.";
		const domains = result.releasedDomains.length ? ` Given back: ${result.releasedDomains.join(", ")}; they can be added to another computer.` : "";
		const body = `${r.name} is now an official computer${result.runner.name !== r.name ? ` (${result.runner.name})` : ""}, shared with every organization its tier allows. Its workspaces stay on it. ${apps}${domains}`;
		for (const userId of new Set([p.requestedBy, ...former])) {
			const href = userId === p.requestedBy ? ADMIN_RUNNERS_HREF : o ? orgRunnersHref(o.slug) : ADMIN_RUNNERS_HREF;
			await notify(this.deps, { userId, workspaceId: null, kind: "done", title: `Computer ${r.name} is official now`, body, href }).catch((err) => console.error(JSON.stringify({ tag: "promotion_notify_failed", error: String(err) })));
		}
	}
}
