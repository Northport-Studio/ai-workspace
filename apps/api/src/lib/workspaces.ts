import { RequestError, slugify, type WorkspaceRole } from "@horus/shared";
import { docIds } from "@horus/shared/canvas";
import type { Workspace } from "@horus/shared/contract";
import { and, count, eq, ne, or } from "drizzle-orm";
import { githubInstallation, org, runner, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { keys } from "./storage.ts";
import type { WorkspaceRow } from "./workspace-scope.ts";

type RunnerRow = typeof runner.$inferSelect;

const RESERVED = new Set(["settings", "runners", "new"]);

/** Everything about workspaces that is not an HTTP handler: DTOs, provisioning, and what runner events mean. */
export class Workspaces {
	/** workspaceId → where it lives. Runner events are frequent, so this avoids a query per event. */
	private readonly placement = new Map<string, { runnerId: string | null; orgId: string }>();
	/** Counts that other features contribute to workspace cards (repos, containers). */
	readonly counters: ((workspaceId: string) => Promise<Partial<Pick<Workspace, "repoCount" | "containerCount" | "agentWorking">>>)[] = [];

	constructor(private readonly deps: AppDeps) {}

	async toDto(row: WorkspaceRow, role: WorkspaceRole, runnerRow?: RunnerRow | null): Promise<Workspace> {
		const { db, links } = this.deps;
		const r = runnerRow === undefined ? (row.runnerId ? ((await db.select().from(runner).where(eq(runner.id, row.runnerId)))[0] ?? null) : null) : runnerRow;
		const extra: Partial<Pick<Workspace, "repoCount" | "containerCount" | "agentWorking">> = {};
		for (const counter of this.counters) Object.assign(extra, await counter(row.id));
		const caps = r ? (links.capabilities(r.id) ?? r.capabilities) : null;
		return {
			id: row.id,
			orgId: row.orgId,
			slug: row.slug,
			name: row.name,
			status: row.status,
			error: row.error,
			runner: r ? { id: r.id, name: r.name, kind: r.scope === "org" ? "org" : r.tier === "pro" ? "official-pro" : "official", online: links.isOnline(r.id), gpu: (caps?.gpu.length ?? 0) > 0 } : null,
			role,
			orgAccess: row.orgAccess,
			defaultAgent: row.defaultAgent,
			defaultModel: row.defaultModel,
			defaultEffort: row.defaultEffort,
			useGpu: row.useGpu,
			deleteWorktreesWhenDone: row.deleteWorktreesWhenDone,
			blockCount: row.blockCount,
			repoCount: extra.repoCount ?? 0,
			containerCount: extra.containerCount ?? 0,
			agentWorking: extra.agentWorking ?? false,
			head: row.head,
			lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
			archivedAt: row.archivedAt?.toISOString() ?? null,
			updatedAt: row.updatedAt.toISOString(),
			createdAt: row.createdAt.toISOString(),
		};
	}

	/** A runner this org may place workspaces on: its own, or an official one its plan includes. */
	async usableRunner(orgId: string, runnerId: string): Promise<RunnerRow> {
		const { db } = this.deps;
		const [row] = await db
			.select()
			.from(runner)
			.where(and(eq(runner.id, runnerId), or(eq(runner.orgId, orgId), eq(runner.scope, "official"))));
		if (!row) throw new RequestError(404, "runner_not_found", "That runner is not available to this organization.");
		if (row.scope === "official" && row.tier === "pro") {
			const [o] = await db.select({ plan: org.plan }).from(org).where(eq(org.id, orgId));
			if (!o || o.plan === "free") throw new RequestError(403, "plan_required", "This runner is part of a paid plan.");
		}
		return row;
	}

	async freeSlug(orgId: string, name: string, exceptId?: string): Promise<string> {
		const base = slugify(name, 40) || "workspace";
		for (let i = 0; i < 100; i++) {
			const candidate = i === 0 ? base : `${base}-${i + 1}`;
			if (RESERVED.has(candidate)) continue;
			const [clash] = await this.deps.db
				.select({ id: workspace.id })
				.from(workspace)
				.where(and(eq(workspace.orgId, orgId), eq(workspace.slug, candidate), exceptId ? ne(workspace.id, exceptId) : undefined));
			if (!clash) return candidate;
		}
		return `${base}-${Date.now().toString(36)}`;
	}

	private remember(row: Pick<WorkspaceRow, "id" | "runnerId" | "orgId">): void {
		this.placement.set(row.id, { runnerId: row.runnerId, orgId: row.orgId });
	}

	forget(workspaceId: string): void {
		this.placement.delete(workspaceId);
	}

	/** Where a workspace lives, or null if it does not exist. */
	async where(workspaceId: string): Promise<{ runnerId: string | null; orgId: string } | null> {
		const cached = this.placement.get(workspaceId);
		if (cached) return cached;
		const [row] = await this.deps.db.select({ id: workspace.id, runnerId: workspace.runnerId, orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, workspaceId));
		if (!row) return null;
		this.remember(row);
		return this.placement.get(workspaceId)!;
	}

	/** True when `runnerId` is the runner hosting this workspace. Everything a runner says about a workspace is checked against this. */
	async hostedBy(runnerId: string, workspaceId: string): Promise<boolean> {
		return (await this.where(workspaceId))?.runnerId === runnerId;
	}

	async set(workspaceId: string, values: Partial<WorkspaceRow>): Promise<WorkspaceRow | null> {
		const [row] = await this.deps.db.update(workspace).set(values).where(eq(workspace.id, workspaceId)).returning();
		if (row) this.remember(row);
		return row ?? null;
	}

	private announce(row: WorkspaceRow): void {
		const payload = { workspaceId: row.id, status: row.status, error: row.error, runnerId: row.runnerId };
		this.deps.broker.publish(`org:${row.orgId}`, "workspace.status", payload);
		this.deps.broker.publish(`ws:${row.id}`, "workspace.status", payload);
	}

	/**
	 * Creates the workspace on its runner: POSIX account, home, history repo,
	 * box. Runs in the background; the row's status says how it went.
	 */
	async provision(row: WorkspaceRow, options: { restore?: boolean } = {}): Promise<void> {
		const { links } = this.deps;
		if (!row.runnerId) return;
		try {
			const account = await links.call(row.runnerId, "workspace.provision", { workspaceId: row.id, orgId: row.orgId, gpu: row.useGpu }, { timeoutMs: 180_000 });
			if (options.restore) await links.call(row.runnerId, "workspace.restore", { workspaceId: row.id }, { timeoutMs: 15 * 60_000 });
			const updated = await this.set(row.id, { status: "ready", error: null, archivedAt: null });
			if (updated) this.announce(updated);
			void account;
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			const updated = await this.set(row.id, { status: "error", error: message.slice(0, 300) });
			if (updated) this.announce(updated);
			console.error(JSON.stringify({ tag: "workspace_provision_failed", workspaceId: row.id, error: message }));
		}
	}

	private readonly mirroring = new Map<string, ReturnType<typeof setTimeout>>();

	/**
	 * When the organization has a "workspace history remote", every canvas
	 * commit is pushed there, to `horus/<workspace>` (and
	 * `horus/<workspace>--<container>`). Bursts of commits become one push.
	 */
	private mirrorSoon(runnerId: string, workspaceId: string, containerSlug: string | null): void {
		const key = `${workspaceId}:${containerSlug ?? ""}`;
		if (this.mirroring.has(key)) return;
		const timer = setTimeout(() => {
			this.mirroring.delete(key);
			void this.mirror(runnerId, workspaceId, containerSlug).catch((err) => console.error(JSON.stringify({ tag: "history_mirror_failed", workspaceId, error: String(err instanceof Error ? err.message : err) })));
		}, this.deps.env.NODE_ENV === "test" ? 50 : 15_000);
		timer.unref?.();
		this.mirroring.set(key, timer);
	}

	async mirror(runnerId: string, workspaceId: string, containerSlug: string | null): Promise<boolean> {
		const { db, links, github, env } = this.deps;
		const [row] = await db.select({ slug: workspace.slug, orgId: workspace.orgId, remote: org.historyRemote }).from(workspace).innerJoin(org, eq(org.id, workspace.orgId)).where(eq(workspace.id, workspaceId));
		if (!row?.remote || !links.isOnline(runnerId)) return false;
		// A remote on GitHub is pushed to as the organization's App installation for that owner.
		let auth: { token: string } | undefined;
		try {
			const url = new URL(row.remote);
			if (url.host === new URL(env.GITHUB_WEB_URL).host && github.configured) {
				const owner = url.pathname.split("/").filter(Boolean)[0]?.toLowerCase();
				const installations = await db.select().from(githubInstallation).where(eq(githubInstallation.orgId, row.orgId));
				const match = installations.find((i) => i.accountLogin.toLowerCase() === owner && !i.suspendedAt);
				if (match) auth = { token: await github.installationToken(match.installationId) };
			}
		} catch {
			return false;
		}
		await links.call(runnerId, "history.push", { workspaceId, container: containerSlug, url: row.remote, branch: `horus/${row.slug}${containerSlug ? `--${containerSlug}` : ""}`, auth }, { timeoutMs: 5 * 60_000 });
		return true;
	}

	async runnerWorkspaceCount(runnerId: string): Promise<number> {
		const [row] = await this.deps.db.select({ n: count() }).from(workspace).where(and(eq(workspace.runnerId, runnerId), ne(workspace.status, "archived")));
		return row?.n ?? 0;
	}

	/** Wires runner events and runner-initiated calls. Called once at boot. */
	install(): void {
		const { links, broker, rooms, db, storage } = this.deps;
		this.deps.runnerWorkspaceCount = (runnerId) => this.runnerWorkspaceCount(runnerId);

		// A runner may only get signed URLs for workspaces it hosts, and the API builds every key.
		links.handle("storage.sign", async (runnerId, params) => {
			const place = await this.where(params.workspaceId);
			if (!place || place.runnerId !== runnerId) throw new RequestError(403, "forbidden", "This runner does not host that workspace.");
			const urls: { path: string; url: string }[] = [];
			for (const item of params.items) {
				if (item.path.includes("..") || item.path.startsWith("/")) throw new RequestError(400, "invalid_path");
				const url = await storage.sign(place.orgId, item.op === "put" ? "PUT" : "GET", keys.workspace(place.orgId, params.workspaceId, item.path), 3600);
				if (!url) return { urls: [], configured: false };
				urls.push({ path: item.path, url });
			}
			return { urls, configured: true };
		});

		links.on("doc.update", async (runnerId, p) => {
			if (!(await this.hostedBy(runnerId, p.workspaceId))) return;
			rooms.applyFromRunner(p.container ? docIds.container(p.workspaceId, p.container) : docIds.workspace(p.workspaceId), p.update);
		});

		links.on("canvas.dirty", async (runnerId, p) => {
			if (!(await this.hostedBy(runnerId, p.workspaceId))) return;
			if (!p.container) await db.update(workspace).set({ blockCount: p.blocks }).where(eq(workspace.id, p.workspaceId));
			broker.publish(`ws:${p.workspaceId}`, "canvas.dirty", p);
		});

		links.on("history.changed", async (runnerId, p) => {
			if (!(await this.hostedBy(runnerId, p.workspaceId))) return;
			if (!p.container) await db.update(workspace).set({ head: p.head }).where(eq(workspace.id, p.workspaceId));
			broker.publish(`ws:${p.workspaceId}`, "history.changed", p);
			this.mirrorSoon(runnerId, p.workspaceId, p.container);
		});

		links.on("fs.changed", async (runnerId, p) => {
			if (await this.hostedBy(runnerId, p.workspaceId)) broker.publish(`ws:${p.workspaceId}`, "fs.changed", p);
		});
		links.on("git.changed", async (runnerId, p) => {
			if (await this.hostedBy(runnerId, p.workspaceId)) broker.publish(`ws:${p.workspaceId}`, "git.changed", p);
		});
		links.on("sync.done", async (runnerId, p) => {
			if (!(await this.hostedBy(runnerId, p.workspaceId))) return;
			await db.update(workspace).set({ lastSyncedAt: new Date(p.at) }).where(eq(workspace.id, p.workspaceId));
			broker.publish(`ws:${p.workspaceId}`, "workspace.status", { workspaceId: p.workspaceId, lastSyncedAt: p.at });
		});

		links.onStatus(async (runnerId, online) => {
			const [r] = await db.select({ orgId: runner.orgId }).from(runner).where(eq(runner.id, runnerId));
			const hosted = await db.select({ id: workspace.id, orgId: workspace.orgId, status: workspace.status }).from(workspace).where(eq(workspace.runnerId, runnerId));
			const orgs = new Set(hosted.map((w) => w.orgId));
			if (r?.orgId) orgs.add(r.orgId);
			for (const orgId of orgs) broker.publish(`org:${orgId}`, "runner.status", { runnerId, online });
			for (const w of hosted) broker.publish(`ws:${w.id}`, "runner.status", { runnerId, online });
			if (!online) return;
			await rooms.resync(runnerId);
			// Workspaces whose provisioning was cut short by a disconnect get another go.
			for (const w of hosted.filter((h) => h.status === "provisioning")) {
				const [row] = await db.select().from(workspace).where(eq(workspace.id, w.id));
				if (row) void this.provision(row);
			}
		});
	}
}
