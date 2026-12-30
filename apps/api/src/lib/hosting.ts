/**
 * Hosting on runners (docs/hosting.md), the API's side: what each runner is
 * told about its hosting (`hosting.configure`, on welcome and after every
 * change; the database is the source of truth), what it reports back
 * (`hosting.state`), and the public edge: which free names go where
 * (`edge.labels`), tunnel tickets, and the edge's byte counts.
 */
import { RequestError } from "@yard/shared";
import { DEFAULT_EDGE_LIMITS, type EdgeLabel, EdgeLimits, EdgeTicketPayload, type HostingSettings, type HostingState, TUNNEL_PATH } from "@yard/shared/protocol";
import type { EdgeOrgUsage } from "@yard/shared/contract";
import { and, count, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { container, edgeUsage, hostedInstance, hostingDomain, org, publicHost, publishedPort, runner, setting, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { HostingDomains, usable } from "./hosting-domains.ts";

type RunnerRow = typeof runner.$inferSelect;


/** The instance setting (Admin → System) that holds the edge's limits. */
export const EDGE_LIMITS_KEY = "edge.limits";
const TICKET_TTL_S = 60;
/** Instance states whose public names the edge serves. */
export const LIVE_STATES = ["pending", "fetching", "building", "starting", "running"] as const;

const month = (at = new Date()) => at.toISOString().slice(0, 7);
const nextMonth = (at = new Date()) => Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1);
const isLocal = (domain: string) => domain === "localhost" || domain.endsWith(".localhost") || domain.endsWith(".test");

export class Hosting {
	readonly domains: HostingDomains;
	private readonly states = new Map<string, HostingState>();
	/** Proxy mode: the key the edge signs requests to each runner with, made anew on every `hosting.configure`. */
	private readonly edgeKeys = new Map<string, string>();
	/** Tunnel tickets already used, with when they expire. */
	private readonly usedTickets = new Map<string, number>();
	private syncTimer: ReturnType<typeof setTimeout> | null = null;
	/** Periodic jobs of hosting's own modules (the daily resets of hosted apps), started with `start()`. */
	readonly jobs: (() => () => void)[] = [];
	private stops: (() => void)[] = [];

	constructor(private readonly deps: AppDeps) {
		this.domains = new HostingDomains(deps);
	}

	install(): void {
		const { links } = this.deps;
		links.onStatus((runnerId, online) => {
			if (online) void this.configure(runnerId).catch((err) => console.error(JSON.stringify({ tag: "hosting_configure_failed", runnerId, error: String(err) })));
			else {
				this.states.delete(runnerId);
				this.announce(runnerId);
				// A customer runner that went away stops answering on the edge at once; an edge that went away is synced when it comes back.
				this.scheduleEdgeSync();
			}
		});
		links.on("hosting.state", async (runnerId, state) => {
			const before = this.states.get(runnerId);
			this.states.set(runnerId, state);
			await this.deps.db.update(runner).set({ hostingCapabilities: { docker: state.docker, maxApps: state.maxApps, lastError: state.lastError } }).where(eq(runner.id, runnerId));
			if (JSON.stringify(before) !== JSON.stringify(state)) this.announce(runnerId);
			// The edge pins the proxy-mode origin's certificate: a new one goes to the edge.
			if (before?.fingerprint !== state.fingerprint) this.scheduleEdgeSync();
		});
		links.handle("hosting.edgeTicket", (runnerId) => this.edgeTicket(runnerId));
		links.handle("tunnel.authorize", (runnerId, params) => this.authorizeTunnel(runnerId, params.ticket));
		links.on("edge.usage", (runnerId, payload) => this.usage(runnerId, payload.labels));
		this.domains.onChange.push((runnerId) => this.configure(runnerId).then(() => {}));
	}

	/** Rechecks domains on the API's periodic task. */
	start(): void {
		this.domains.start();
		this.stops = this.jobs.map((job) => job());
	}

	/** The API is stopping: no recheck and no edge sync runs after this. */
	stop(): void {
		this.domains.stop();
		for (const stop of this.stops) stop();
		this.stops = [];
		if (this.syncTimer) clearTimeout(this.syncTimer);
		this.syncTimer = null;
	}

	/** The runner's hosting settings or state changed: its open Hosting settings read them again (`runner.hosting`). */
	announce(runnerId: string): void {
		this.deps.broker.publish(`runner:${runnerId}`, "runner.hosting", { runnerId });
	}

	/** What the runner reported last, or null. */
	state(runnerId: string): HostingState | null {
		return this.states.get(runnerId) ?? null;
	}

	/** The runner says it can host (protocol 3): its hello carried `capabilities.hosting`. Null when it never connected. */
	supported(row: Pick<RunnerRow, "id" | "capabilities">): boolean | null {
		const caps = this.deps.links.capabilities(row.id) ?? row.capabilities;
		return caps ? !!caps.hosting : null;
	}

	/** Online and speaks hosting: app calls may go to it. */
	canHost(row: Pick<RunnerRow, "id" | "capabilities">): boolean {
		return this.deps.links.isOnline(row.id) && !!this.supported(row);
	}

	/** Its verified domain (or one inside its grace period), or null. */
	async usableDomain(row: Pick<RunnerRow, "id" | "hostingDomain">): Promise<string | null> {
		if (!row.hostingDomain) return null;
		const d = await this.domains.rowFor(row.id, row.hostingDomain);
		return d && usable(d) ? d.domain : null;
	}

	/**
	 * Every domain of the runner that serves apps (verified, or inside its grace period), its default first, then the
	 * oldest. A runner without a default domain serves none: `runner.hosting_domain` is what turns own-domain hosting on.
	 */
	async usableDomains(row: Pick<RunnerRow, "id" | "hostingDomain">): Promise<string[]> {
		if (!row.hostingDomain) return [];
		const ok = (await this.domainRows(row.id)).filter((d) => usable(d)).map((d) => d.domain);
		return [...ok.filter((d) => d === row.hostingDomain), ...ok.filter((d) => d !== row.hostingDomain).reverse()];
	}


	async limits(): Promise<EdgeLimits> {
		const [row] = await this.deps.db.select({ value: setting.value }).from(setting).where(eq(setting.key, EDGE_LIMITS_KEY));
		const parsed = EdgeLimits.safeParse({ ...DEFAULT_EDGE_LIMITS, ...((row?.value as object | undefined) ?? {}) });
		return parsed.success ? parsed.data : DEFAULT_EDGE_LIMITS;
	}

	async setLimits(patch: Partial<EdgeLimits>): Promise<EdgeLimits> {
		const next = EdgeLimits.parse({ ...(await this.limits()), ...patch });
		await this.deps.db.insert(setting).values({ key: EDGE_LIMITS_KEY, value: next }).onConflictDoUpdate({ target: setting.key, set: { value: next, updatedAt: new Date() } });
		const edge = await this.edgeRow();
		if (edge) await this.configure(edge.id);
		return next;
	}

	/** The public edge: an official runner with `hostingEdge` and hosting on. */
	async edgeRow(): Promise<RunnerRow | null> {
		const [row] = await this.deps.db.select().from(runner).where(and(eq(runner.scope, "official"), eq(runner.hostingEdge, true), eq(runner.hostingEnabled, true))).orderBy(runner.createdAt).limit(1);
		return row ?? null;
	}

	/** The edge's domain while the edge is online and its domain verified; free subdomains are offered only then. */
	async edgeDomain(options: { online?: boolean } = { online: true }): Promise<string | null> {
		const edge = await this.edgeRow();
		if (!edge || (options.online !== false && !this.deps.links.isOnline(edge.id))) return null;
		return this.usableDomain(edge);
	}

	edgeUrl(edgeDomain: string): string {
		return this.deps.env.EDGE_TUNNEL_URL ?? `${isLocal(edgeDomain) ? "ws" : "wss"}://edge.${edgeDomain}${TUNNEL_PATH}`;
	}

	/** Whether edge hosts are https (a `.localhost`/`.test` edge in development is not). */
	edgeHttps(edgeDomain: string): boolean {
		return !isLocal(edgeDomain);
	}

	/** What `hosting.configure` says to this runner. */
	async settingsFor(row: RunnerRow): Promise<HostingSettings> {
		const isEdge = row.scope === "official" && row.hostingEdge;
		const edgeDomain = row.hostingPublicSubdomains && !isEdge ? await this.edgeDomain({ online: false }) : null;
		let edgeKey: string | null = null;
		if (edgeDomain && row.hostingPublicMode === "proxy") {
			edgeKey = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64");
			this.edgeKeys.set(row.id, edgeKey);
		} else this.edgeKeys.delete(row.id);
		const domain = await this.usableDomain(row);
		return {
			enabled: row.hostingEnabled,
			domain: isEdge ? null : domain,
			domains: isEdge ? [] : await this.usableDomains(row),
			tls: row.hostingTls,
			maxApps: row.hostingMaxApps,
			listen: row.hostingListen,
			webUrl: this.deps.env.PUBLIC_WEB_URL,
			public: edgeDomain ? { edgeDomain, mode: row.hostingPublicMode, edgeKey } : null,
			edge: isEdge && domain ? { domain, limits: await this.limits() } : null,
		};
	}

	/** Sends the stored settings to an online runner that speaks hosting; answers its state, or null. */
	async configure(runnerId: string): Promise<HostingState | null> {
		const { db, links } = this.deps;
		const [row] = await db.select().from(runner).where(eq(runner.id, runnerId));
		if (!row || !this.canHost(row)) {
			this.announce(runnerId);
			return null;
		}
		const settings = await this.settingsFor(row);
		const state = await links.call(runnerId, "hosting.configure", settings, { timeoutMs: 60_000 });
		this.states.set(runnerId, state);
		this.announce(runnerId);
		// The edge learns every label when it (re)starts; a customer runner's key or origin changed.
		if (settings.edge || settings.public) this.scheduleEdgeSync();
		// Hosting changed under the workspaces whose apps run here: their Apps tabs look again.
		const affected = new Set<string>();
		for (const w of await db.select({ id: hostedInstance.containerId, ws: hostedInstance.workspaceId }).from(hostedInstance).where(eq(hostedInstance.runnerId, runnerId)).limit(200)) {
			const [c] = w.id ? await db.select({ ws: container.workspaceId }).from(container).where(eq(container.id, w.id)) : [];
			const ws = w.ws ?? c?.ws;
			if (ws) affected.add(ws);
		}
		// And the ones that chose it for their apps, started or not: their Apps page shows its domains.
		for (const w of await db.select({ id: workspace.id }).from(workspace).where(eq(workspace.appsRunnerId, runnerId)).limit(200)) affected.add(w.id);
		for (const ws of affected) this.deps.broker.publish(`ws:${ws}`, "app.config", { workspaceId: ws, containerId: null });
		return state;
	}

	// ---- the edge ----

	/** Labels a customer runner serves right now: its live instances' public names, unless suspended. */
	async labelsOf(runnerId: string): Promise<string[]> {
		return (await this.edgeEntries(runnerId)).filter((e) => !e.blocked).map((e) => e.label);
	}

	/** Every label the edge should know, or one runner's. */
	private async edgeEntries(onlyRunner?: string): Promise<EdgeLabel[]> {
		const { db, links } = this.deps;
		const rows = await db
			.select({ label: publicHost.label, orgId: publicHost.orgId, runnerId: hostedInstance.runnerId, r: runner })
			.from(publicHost)
			// A project's label goes with the project's instance, a workspace's own with the workspace's.
			.innerJoin(hostedInstance, and(sql`${hostedInstance.containerId} is not distinct from ${publicHost.containerId}`, sql`${hostedInstance.workspaceId} is not distinct from ${publicHost.workspaceId}`, eq(hostedInstance.repoId, publicHost.repoId), eq(hostedInstance.appName, publicHost.appName)))
			.innerJoin(runner, eq(runner.id, hostedInstance.runnerId))
			.innerJoin(org, eq(org.id, publicHost.orgId))
			.where(and(isNull(publicHost.suspendedAt), isNull(org.publicSuspendedAt), inArray(hostedInstance.state, [...LIVE_STATES]), eq(runner.hostingPublicSubdomains, true), onlyRunner ? eq(hostedInstance.runnerId, onlyRunner) : undefined));
		// Ports published from a box with a name on the edge (docs/previews.md, Publishing a port): live while published.
		const ports = await db
			.select({ label: publicHost.label, orgId: publicHost.orgId, runnerId: publishedPort.runnerId, r: runner })
			.from(publicHost)
			.innerJoin(publishedPort, eq(publishedPort.id, publicHost.publishedPortId))
			.innerJoin(runner, eq(runner.id, publishedPort.runnerId))
			.innerJoin(org, eq(org.id, publicHost.orgId))
			.where(and(isNull(publicHost.suspendedAt), isNull(org.publicSuspendedAt), isNotNull(publishedPort.publishedAt), eq(publishedPort.edge, true), eq(runner.hostingPublicSubdomains, true), onlyRunner ? eq(publishedPort.runnerId, onlyRunner) : undefined));
		rows.push(...ports);
		const limits = await this.limits();
		const over = new Set(
			(await db.select({ orgId: edgeUsage.orgId }).from(edgeUsage).where(and(eq(edgeUsage.month, month()), sql`${edgeUsage.bytes} >= ${limits.orgMonthlyBytes}`))).map((u) => u.orgId),
		);
		const out: EdgeLabel[] = [];
		for (const r of rows) {
			if (!links.isOnline(r.runnerId)) continue;
			const proxy = r.r.hostingPublicMode === "proxy";
			if (proxy && (r.r.hostingPublicStatus !== "ok" || !r.r.hostingPublicOrigin)) continue;
			out.push({
				label: r.label,
				runnerId: r.runnerId,
				mode: r.r.hostingPublicMode,
				origin: proxy ? r.r.hostingPublicOrigin : null,
				certificate: proxy ? (this.states.get(r.runnerId)?.originCertificate ?? null) : null,
				fingerprint: proxy ? (this.states.get(r.runnerId)?.fingerprint ?? null) : null,
				key: proxy ? (this.edgeKeys.get(r.runnerId) ?? null) : null,
				blocked: over.has(r.orgId) ? { reason: "bandwidth", until: nextMonth() } : null,
			});
		}
		return out;
	}

	/** Sends the edge every label, soon (changes come in bursts: a project's apps start together). */
	scheduleEdgeSync(delayMs = 100): void {
		if (this.syncTimer) return;
		this.syncTimer = setTimeout(() => {
			this.syncTimer = null;
			void this.syncEdge().catch((err) => console.error(JSON.stringify({ tag: "edge_sync_failed", error: String(err) })));
		}, delayMs);
	}

	async syncEdge(): Promise<void> {
		const edge = await this.edgeRow();
		if (!edge || !this.canHost(edge)) return;
		await this.deps.links.call(edge.id, "edge.labels", { full: true, set: await this.edgeEntries(), remove: [] }, { timeoutMs: 30_000 });
	}

	/** `hosting.edgeTicket`: a customer runner in tunnel mode asks to open its tunnel. */
	private async edgeTicket(runnerId: string): Promise<{ edgeUrl: string; ticket: string }> {
		const [row] = await this.deps.db.select().from(runner).where(eq(runner.id, runnerId));
		if (!row?.hostingEnabled || !row.hostingPublicSubdomains || row.hostingPublicMode !== "tunnel") throw new RequestError(409, "no_public_subdomains", "This computer does not use free subdomains through a tunnel.");
		const edgeDomain = await this.edgeDomain();
		if (!edgeDomain) throw new RequestError(409, "edge_offline", "The public edge is offline.");
		const payload: Omit<EdgeTicketPayload, "kid"> = { tid: crypto.randomUUID(), aud: "edge", sub: runnerId, labels: await this.labelsOf(runnerId), exp: Math.floor(Date.now() / 1000) + TICKET_TTL_S };
		return { edgeUrl: this.edgeUrl(edgeDomain), ticket: await this.deps.direct.sign<EdgeTicketPayload>(payload) };
	}

	/** `tunnel.authorize`: only the edge asks, once per ticket; the answer is the labels its runner may serve now. */
	private async authorizeTunnel(edgeId: string, raw: string): Promise<{ runnerId: string; labels: string[] }> {
		const edge = await this.edgeRow();
		if (edge?.id !== edgeId) throw new RequestError(403, "not_the_edge", "Only the public edge opens tunnels.");
		const parsed = EdgeTicketPayload.safeParse(await this.deps.direct.open(raw));
		if (!parsed.success) throw new RequestError(403, "ticket_refused", "This tunnel ticket does not verify.");
		const t = parsed.data;
		const now = Date.now();
		for (const [tid, exp] of this.usedTickets) if (exp < now) this.usedTickets.delete(tid);
		if (t.exp * 1000 < now) throw new RequestError(403, "ticket_expired", "This tunnel ticket has expired.");
		if (this.usedTickets.has(t.tid)) throw new RequestError(403, "ticket_refused", "This tunnel ticket was already used.");
		this.usedTickets.set(t.tid, t.exp * 1000);
		const [row] = await this.deps.db.select().from(runner).where(eq(runner.id, t.sub));
		if (!row?.hostingEnabled || !row.hostingPublicSubdomains || row.hostingPublicMode !== "tunnel") throw new RequestError(403, "ticket_refused", "This computer does not use a tunnel.");
		return { runnerId: t.sub, labels: await this.labelsOf(t.sub) };
	}

	/** `edge.usage`: bytes and requests per label since the last report, added to each org's month. */
	private async usage(edgeId: string, labels: { label: string; bytes: number; requests: number }[]): Promise<void> {
		const edge = await this.edgeRow();
		if (edge?.id !== edgeId || labels.length === 0) return;
		const { db } = this.deps;
		const owners = new Map((await db.select({ label: publicHost.label, orgId: publicHost.orgId }).from(publicHost).where(inArray(publicHost.label, labels.map((l) => l.label)))).map((r) => [r.label, r.orgId]));
		const perOrg = new Map<string, { bytes: number; requests: number }>();
		for (const l of labels) {
			const orgId = owners.get(l.label);
			if (!orgId) continue;
			const sum = perOrg.get(orgId) ?? { bytes: 0, requests: 0 };
			sum.bytes += l.bytes;
			sum.requests += l.requests;
			perOrg.set(orgId, sum);
		}
		const limits = await this.limits();
		let crossed = false;
		for (const [orgId, sum] of perOrg) {
			const [row] = await db
				.insert(edgeUsage)
				.values({ orgId, month: month(), bytes: sum.bytes, requests: sum.requests })
				.onConflictDoUpdate({ target: [edgeUsage.orgId, edgeUsage.month], set: { bytes: sql`${edgeUsage.bytes} + ${sum.bytes}`, requests: sql`${edgeUsage.requests} + ${sum.requests}` } })
				.returning();
			if (row && row.bytes >= limits.orgMonthlyBytes && row.bytes - sum.bytes < limits.orgMonthlyBytes) crossed = true;
		}
		if (crossed) this.scheduleEdgeSync();
	}

	/** An org's free names, and its bytes and requests through the edge this month. */
	async usageOf(orgId: string): Promise<EdgeOrgUsage> {
		const { db } = this.deps;
		const [row] = await db.select().from(edgeUsage).where(and(eq(edgeUsage.orgId, orgId), eq(edgeUsage.month, month())));
		const [held] = await db.select({ n: count() }).from(publicHost).where(eq(publicHost.orgId, orgId));
		const limits = await this.limits();
		return { month: month(), bytes: row?.bytes ?? 0, requests: row?.requests ?? 0, limitBytes: limits.orgMonthlyBytes, labels: held?.n ?? 0, labelLimit: limits.orgLabels };
	}

	/** Domains this runner has claimed, newest first (for the settings view). */
	async domainRows(runnerId: string) {
		return this.deps.db.select().from(hostingDomain).where(eq(hostingDomain.runnerId, runnerId)).orderBy(sql`${hostingDomain.createdAt} desc`);
	}
}
