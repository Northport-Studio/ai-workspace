/**
 * Ports of a project's box published on a hosting runner (docs/previews.md, Publishing a port).
 *
 * A person of the project (not a viewer) gives a port that listens in the box an address of its own, `<label>.<domain>`:
 * under one of the runner's verified domains, or a free name on the edge. It is served by the runner that holds the box
 * (when hosting is on there), straight into the box; `team` addresses sign visitors in as team apps do (`checkTicket`),
 * `public` ones are open. It stays published until its process stops, the box stops, or someone unpublishes it.
 *
 * One `published_port` row per project and port is kept after unpublishing, so the address comes back. An edge name is
 * a `public_host` row too: the edge's namespace, the org's label limit and its usage are all keyed by that label.
 */
import { createHmac } from "node:crypto";
import { compareVersions, RequestError } from "@yard/shared";
import type { BoxPort, PublishedPort, PublishOptions, PublishPortBody, PublishLabel } from "@yard/shared/contract";
import { channels, type PublishedRoute, type UnpublishReason, validEdgeLabel } from "@yard/shared/protocol";
import { and, count, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { container, hostedInstance, org, publicHost, publishedPort, runner, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "./admin.ts";
import type { ContainerRow } from "./containers.ts";
import { LIVE_STATES } from "./hosting.ts";

/** The first runner version that serves published ports. */
export const PUBLISH_RUNNER_VERSION = "0.39.0";
const LABEL_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
/** Names under a runner's own domain that are its own pages. */
const OWN_NAMES = new Set(["yard", "hello", "www"]);

type Row = typeof publishedPort.$inferSelect;
type RunnerRow = typeof runner.$inferSelect;
type WorkspaceRow = typeof workspace.$inferSelect;

const tidy = (x: string) => x.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
const isLocal = (d: string) => d === "localhost" || d.endsWith(".localhost") || d.endsWith(".test");

/** Where a project's ports can be published, or why not. */
interface Place {
	runner: RunnerRow | null;
	domains: string[];
	edgeDomain: string | null;
	options: PublishOptions;
}

export class PublishedPorts {
	private readonly labelKey: Buffer;

	constructor(
		private readonly deps: AppDeps,
		masterKey: Buffer,
	) {
		this.labelKey = createHmac("sha256", masterKey).update("yard-published-label:v1").digest();
		const { links } = deps;
		links.on("preview.unpublished", async (runnerId, p) => {
			const [row] = await deps.db.select().from(publishedPort).where(and(eq(publishedPort.id, p.id), eq(publishedPort.runnerId, runnerId)));
			if (row?.publishedAt) await this.drop(row, p.reason, null);
		});
		// A runner that comes back serves what is published on it now, and nothing else.
		links.onStatus((runnerId, online) => {
			if (online) void this.syncRunner(runnerId).catch((err) => console.error(JSON.stringify({ tag: "published_sync_failed", runnerId, error: String(err) })));
		});
		deps.containerClosing.push((row) => this.dropAll(row, "project_closed"));
		deps.containerRemoving.push((row) => this.dropAll(row, "project_closed"));
	}

	// ---- reading ----

	/** The box's runner, when it may serve this workspace's ports, with its domains, or why it cannot. */
	async place(ws: Pick<WorkspaceRow, "runnerId" | "orgId">, canEdit: boolean): Promise<Place> {
		const { db, hosting, links } = this.deps;
		const blocked = (reason: PublishOptions["reason"], message: string, r: RunnerRow | null = null): Place => ({ runner: r, domains: [], edgeDomain: null, options: { possible: false, reason, message, runner: null } });
		const [r] = ws.runnerId ? await db.select().from(runner).where(eq(runner.id, ws.runnerId)) : [];
		// The box runs here, so an official runner with hosting (official hosting) serves its ports too; never the edge.
		const mayHost = r && !r.hostingEdge && (r.scope !== "org" || r.orgId === ws.orgId);
		if (!r || !mayHost || !r.hostingEnabled) {
			return blocked("no_hosting_runner", "No computer of this workspace hosts apps yet. Publishing serves the port from the computer that holds the project's box, with hosting on. An admin turns hosting on in the computer's settings.");
		}
		const version = links.version(r.id) ?? r.version;
		if (version && compareVersions(version, PUBLISH_RUNNER_VERSION) < 0) return blocked("runner_update", `Update the computer ${r.name} to publish ports (it runs ${version}; publishing needs ${PUBLISH_RUNNER_VERSION}).`, r);
		if (!hosting.canHost(r)) return blocked("hosting_down", `The computer ${r.name} is not connected right now.`, r);
		const state = hosting.state(r.id);
		if (state && state.proxy !== "up") return blocked("hosting_down", `Hosting on the computer ${r.name} is not running: ${state.lastError ?? "its proxy is down"}.`, r);
		const domains = await hosting.usableDomains(r);
		const edgeDomain = r.hostingPublicSubdomains ? await hosting.edgeDomain() : null;
		if (domains.length === 0 && !edgeDomain) return blocked("no_domain", `The computer ${r.name} has no verified domain and no free names on the edge yet.`, r);
		const [apps] = await db.select({ n: count() }).from(hostedInstance).where(and(eq(hostedInstance.runnerId, r.id), inArray(hostedInstance.state, [...LIVE_STATES])));
		const [ports] = await db.select({ n: count() }).from(publishedPort).where(and(eq(publishedPort.runnerId, r.id), isNotNull(publishedPort.publishedAt)));
		const info = { id: r.id, name: r.name, domains, edgeDomain, apps: (apps?.n ?? 0) + (ports?.n ?? 0), maxApps: state?.maxApps ?? 0 };
		if (!canEdit) return { runner: r, domains, edgeDomain, options: { possible: false, reason: "viewer", message: "You have view-only access to this project: a member publishes its ports.", runner: info } };
		return { runner: r, domains, edgeDomain, options: { possible: true, reason: null, message: null, runner: info } };
	}

	/** The project's rows, published or not. */
	async rows(containerId: string): Promise<Row[]> {
		return this.deps.db.select().from(publishedPort).where(eq(publishedPort.containerId, containerId));
	}

	/** A live published port by its host, for the team sign-in. */
	async byHost(host: string): Promise<{ runnerId: string; ctr: ContainerRow; workspaceId: string } | null> {
		const [found] = await this.deps.db
			.select({ p: publishedPort, ctr: container })
			.from(publishedPort)
			.innerJoin(container, eq(container.id, publishedPort.containerId))
			.where(and(eq(publishedPort.host, host.toLowerCase()), isNotNull(publishedPort.publishedAt)));
		if (!found || found.ctr.deletedAt || found.p.visibility !== "team") return null;
		return { runnerId: found.p.runnerId, ctr: found.ctr, workspaceId: found.p.workspaceId };
	}

	/** The edge label a port gets (stable for the project and port), or the one it has. */
	private async edgeLabelFor(row: ContainerRow, port: number, orgId: string): Promise<string> {
		const [held] = await this.deps.db.select({ label: publicHost.label }).from(publicHost).innerJoin(publishedPort, eq(publishedPort.id, publicHost.publishedPortId)).where(and(eq(publishedPort.containerId, row.id), eq(publishedPort.port, port)));
		if (held) return held.label;
		const [o] = await this.deps.db.select({ slug: org.slug, readable: org.publicReadableNames }).from(org).where(eq(org.id, orgId));
		const base = tidy(`${row.slug.slice(0, 40)}-${port}`);
		if (o?.readable) {
			const readable = tidy(`${base}-${o.slug}`).slice(0, 63).replace(/-+$/, "");
			if (validEdgeLabel(readable)) return readable;
		}
		const digest = createHmac("sha256", this.labelKey).update(`${row.id}:${port}`).digest();
		const suffix = Array.from(digest.subarray(0, 8), (b) => LABEL_ALPHABET[b % LABEL_ALPHABET.length]).join("");
		const label = `${base.slice(0, 63 - 9)}-${suffix}`.replace(/^-+/, "");
		return validEdgeLabel(label) ? label : `port-${port}-${suffix}`;
	}

	/** What the dialog proposes under each domain: the address it had last time first. */
	async proposals(row: ContainerRow, port: number, place: Place, ws: Pick<WorkspaceRow, "orgId">, last: Row | undefined): Promise<PublishLabel[]> {
		const out: PublishLabel[] = [];
		const own = tidy(`${row.slug.slice(0, 50)}-${port}`) || `port-${port}`;
		for (const domain of place.domains) out.push({ label: last && !last.edge && last.domain === domain ? last.label : own, domain, edge: false });
		if (place.edgeDomain) out.push({ label: await this.edgeLabelFor(row, port, ws.orgId), domain: place.edgeDomain, edge: true });
		if (last) out.sort((a, b) => Number(b.domain === last.domain && b.edge === last.edge) - Number(a.domain === last.domain && a.edge === last.edge));
		return out;
	}

	/** A live row as the web app shows it. */
	async dto(row: Row): Promise<PublishedPort> {
		const { db, hosting } = this.deps;
		const [r] = await db.select({ id: runner.id, name: runner.name }).from(runner).where(eq(runner.id, row.runnerId));
		const [by] = row.publishedBy ? await db.select({ id: user.id, name: user.name }).from(user).where(eq(user.id, row.publishedBy)) : [];
		const https = row.edge ? hosting.edgeHttps(row.domain) : !isLocal(row.domain);
		return {
			port: row.port,
			url: `${https ? "https" : "http"}://${row.host}`,
			host: row.host,
			label: row.label,
			domain: row.domain,
			edge: row.edge,
			visibility: row.visibility,
			until: row.until,
			runner: r ?? { id: row.runnerId, name: "a computer" },
			publishedBy: by ?? null,
			publishedAt: (row.publishedAt ?? row.updatedAt).toISOString(),
			command: row.command,
		};
	}

	// ---- changing ----

	/** Publishes a port, or changes how it is published. `listening` is what the box says listens there now. */
	async publish(userId: string, row: ContainerRow, port: number, body: PublishPortBody, listening: BoxPort | null): Promise<PublishedPort> {
		const { db, links, hosting } = this.deps;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		if (!ws) throw new RequestError(404, "container_not_found");
		const place = await this.place(ws, true);
		if (!place.options.possible || !place.runner) throw new RequestError(409, place.options.reason ?? "no_hosting_runner", place.options.message ?? "This port cannot be published.");
		const [existing] = await db.select().from(publishedPort).where(and(eq(publishedPort.containerId, row.id), eq(publishedPort.port, port)));
		// A change of who may open it or until when needs no listener; a new publish does.
		if (!listening && !existing?.publishedAt) throw new RequestError(409, "not_listening", `Nothing listens on port ${port} in this project's box.`);
		const domain = body.domain.toLowerCase();
		const edge = domain === place.edgeDomain && !place.domains.includes(domain);
		if (!edge && !place.domains.includes(domain)) throw new RequestError(400, "invalid_domain", `The computer ${place.runner.name} does not serve ${domain}.`);
		const label = body.label.toLowerCase();
		if (edge && !validEdgeLabel(label)) throw new RequestError(400, "invalid_label", `${label} cannot be a free name: it is reserved, spells a brand or has two dashes in a row.`);
		if (!edge && (OWN_NAMES.has(label) || label.startsWith("doctor-"))) throw new RequestError(400, "invalid_label", `${label} is a name the computer uses for its own pages.`);
		const host = `${label}.${domain}`;
		await this.assertFree(host, label, edge, existing?.id ?? null, ws.orgId, row.id, port);

		const values = {
			containerId: row.id,
			workspaceId: row.workspaceId,
			port,
			runnerId: place.runner.id,
			label,
			domain,
			edge,
			host,
			visibility: body.visibility,
			until: body.until,
			pid: listening?.pid ?? existing?.pid ?? null,
			command: listening?.command || existing?.command || null,
			publishedBy: existing?.publishedAt ? existing.publishedBy : userId,
			publishedAt: existing?.publishedAt ?? new Date(),
			unpublishedAt: null,
			unpublishedReason: null,
		};
		let saved: Row;
		try {
			const written = existing ? await db.update(publishedPort).set(values).where(eq(publishedPort.id, existing.id)).returning() : await db.insert(publishedPort).values(values).returning();
			saved = written[0]!;
		} catch (err) {
			if (String(err).includes("published_port_host_unique") || String((err as { cause?: unknown }).cause ?? "").includes("published_port_host_unique")) throw new RequestError(409, "host_taken", `${host} is taken: choose another name.`);
			throw err;
		}
		if (edge) {
			await db
				.insert(publicHost)
				.values({ label, orgId: ws.orgId, containerId: row.id, workspaceId: null, publishedPortId: saved.id })
				.onConflictDoUpdate({ target: publicHost.publishedPortId, set: { label } })
				.catch((err) => {
					throw String(err).includes("public_host_label_unique") || String((err as { cause?: unknown }).cause ?? "").includes("label") ? new RequestError(409, "host_taken", `${label} is taken on the edge: choose another name.`) : err;
				});
		}
		const route: PublishedRoute = { id: saved.id, workspaceId: row.workspaceId, container: row.slug, port, host, edge, visibility: body.visibility, until: body.until, pid: values.pid };
		try {
			await links.call(place.runner.id, "preview.publish", route, { timeoutMs: 20_000 });
		} catch (err) {
			// Not served: not published either.
			await db.update(publishedPort).set({ publishedAt: null, unpublishedAt: new Date(), unpublishedReason: "hosting_off" }).where(eq(publishedPort.id, saved.id));
			throw new RequestError(502, "publish_failed", `The computer ${place.runner.name} could not publish the port: ${(err as Error).message ?? String(err)}`.slice(0, 300));
		}
		if (edge || existing?.edge) hosting.scheduleEdgeSync();
		await audit(this.deps, null, { actorId: userId, action: existing?.publishedAt ? "port.changed" : "port.published", targetKind: "container", targetId: row.id, payload: { port, host, visibility: body.visibility, until: body.until } });
		await this.announce(row.id, row.workspaceId);
		return this.dto(saved);
	}

	/** Unpublishes a port of a project; nothing when it is not published. */
	async unpublish(userId: string, row: ContainerRow, port: number): Promise<void> {
		const [found] = await this.deps.db.select().from(publishedPort).where(and(eq(publishedPort.containerId, row.id), eq(publishedPort.port, port)));
		if (!found?.publishedAt) return;
		await this.drop(found, "by_person", userId);
	}

	private async assertFree(host: string, label: string, edge: boolean, ownId: string | null, orgId: string, containerId: string, port: number): Promise<void> {
		const { db, hosting } = this.deps;
		const [port_] = await db.select({ id: publishedPort.id }).from(publishedPort).where(and(eq(publishedPort.host, host), ownId ? ne(publishedPort.id, ownId) : undefined));
		const [app] = await db.select({ id: hostedInstance.id }).from(hostedInstance).where(sql`${hostedInstance.urls} @> ${JSON.stringify([{ host }])}::jsonb`);
		if (port_ || app) throw new RequestError(409, "host_taken", `${host} is taken${app ? " by an app" : " by another port"}: choose another name.`);
		if (!edge) return;
		const [held] = await db.select().from(publicHost).where(eq(publicHost.label, label));
		if (held && held.publishedPortId !== ownId) throw new RequestError(409, "host_taken", `${label} is taken on the edge${held.publishedPortId ? " by another port" : " by an app"}: choose another name.`);
		const [mine] = await db.select({ id: publicHost.id }).from(publicHost).innerJoin(publishedPort, eq(publishedPort.id, publicHost.publishedPortId)).where(and(eq(publishedPort.containerId, containerId), eq(publishedPort.port, port)));
		if (!mine) {
			const usage = await hosting.usageOf(orgId);
			if (usage.labels >= usage.labelLimit) throw new RequestError(409, "label_limit", `Your organization holds ${usage.labels} free names, its limit: publish under the computer's own domain, or free a name first.`);
		}
	}

	/** Takes a published port down: on its runner (unless it dropped it itself), in the row, and on the edge. */
	private async drop(row: Row, reason: NonNullable<Row["unpublishedReason"]>, userId: string | null): Promise<void> {
		const { db, links, hosting } = this.deps;
		await db.update(publishedPort).set({ publishedAt: null, unpublishedAt: new Date(), unpublishedReason: reason }).where(eq(publishedPort.id, row.id));
		const fromRunner = (["process_ended", "box_stopped", "hosting_off"] as UnpublishReason[]).includes(reason as UnpublishReason);
		if (!fromRunner && links.isOnline(row.runnerId)) await links.call(row.runnerId, "preview.unpublish", { id: row.id }, { timeoutMs: 20_000 }).catch((err) => console.error(JSON.stringify({ tag: "unpublish_failed", id: row.id, error: String(err) })));
		if (row.edge) hosting.scheduleEdgeSync();
		await audit(this.deps, null, { actorId: userId, action: "port.unpublished", targetKind: "container", targetId: row.containerId, payload: { port: row.port, host: row.host, visibility: row.visibility, reason } });
		await this.announce(row.containerId, row.workspaceId);
	}

	private async dropAll(row: ContainerRow, reason: "project_closed"): Promise<void> {
		for (const r of await this.rows(row.id)) if (r.publishedAt) await this.drop(r, reason, null).catch((err) => console.error(JSON.stringify({ tag: "unpublish_on_close_failed", id: r.id, error: String(err) })));
	}

	/** The project's chat and Ports view read the ports again. */
	private async announce(containerId: string, workspaceId: string): Promise<void> {
		this.deps.broker.publish(channels.container(containerId), "preview.published", { containerId, workspaceId });
	}

	/** Every published port of a runner, sent when it connects: what it serves that is not in the list goes. */
	async syncRunner(runnerId: string): Promise<void> {
		const { db, links } = this.deps;
		const [r] = await db.select().from(runner).where(eq(runner.id, runnerId));
		const version = links.version(runnerId) ?? r?.version;
		if (!r || !r.hostingEnabled || r.hostingEdge || !version || compareVersions(version, PUBLISH_RUNNER_VERSION) < 0) return;
		const live = await db
			.select({ p: publishedPort, slug: container.slug })
			.from(publishedPort)
			.innerJoin(container, eq(container.id, publishedPort.containerId))
			.where(and(eq(publishedPort.runnerId, runnerId), isNotNull(publishedPort.publishedAt)));
		const routes: PublishedRoute[] = live.map(({ p, slug }) => ({ id: p.id, workspaceId: p.workspaceId, container: slug, port: p.port, host: p.host, edge: p.edge, visibility: p.visibility, until: p.until, pid: p.pid }));
		await links.call(runnerId, "preview.published", { routes }, { timeoutMs: 30_000 });
	}
}
