import type { z } from "@hono/zod-openapi";
import { manualRunnerUpdate, RequestError, sha256Hex } from "@yard/shared";
import type { RetryFailedResult, Runner, RunnerBusy, RunnerBusyItem, RunnerLoadSettings, RunnerQueue } from "@yard/shared/contract";
import { and, count, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { chat, chatMessage, chatQueue, container, hostedInstance, runner, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { loadPolicyOf } from "../../lib/chat/engine.ts";
import { LIVE_STATES } from "../../lib/hosting.ts";
import { installCommands, runnerCompose } from "../../lib/install-scripts.ts";
import { RunnerPromotions } from "../../lib/runner-promotion.ts";
import { forgetSetupToken, issueSetupToken, newRunnerToken, readSetupToken } from "../../lib/runner-setup.ts";
import { runnerKind, workspaceAccess } from "../../lib/workspace-scope.ts";

/** What the runner routes (`../runners.ts`) do with a runner row: its answer shape, setup, tokens, updates, settings, queue. */

export type RunnerRow = typeof runner.$inferSelect;

export function runnerService(deps: AppDeps) {
	const { db, links, env } = deps;
	const promotions = new RunnerPromotions(deps);

	const deviceOf = async (row: RunnerRow): Promise<z.infer<typeof Runner>["device"]> => {
		const change = await deps.devices.pendingChange(row.id);
		return {
			state: change ? "pending" : row.devicePublicKey ? "pinned" : "unpinned",
			hostname: row.deviceHostname,
			os: row.deviceOs,
			pinnedAt: row.devicePinnedAt?.toISOString() ?? null,
			change: change
				? { id: change.id, hostname: change.hostname, os: change.os, arch: change.arch, ip: change.ip, firstSeenAt: change.firstSeenAt.toISOString(), lastSeenAt: change.lastSeenAt.toISOString(), waiting: deps.devices.isHeld(row.id) }
				: null,
		};
	};

	/** `viewerId` marks which personal runners are the caller's; `withDevice` is false for runners the caller does not manage. */
	const toRunner = async (row: RunnerRow, withDevice = true, viewerId: string | null = null): Promise<z.infer<typeof Runner>> => ({
		id: row.id,
		name: row.name,
		kind: runnerKind(row),
		online: links.isOnline(row.id),
		capabilities: links.capabilities(row.id) ?? row.capabilities ?? null,
		version: row.version,
		lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
		workspaceCount: await deps.runnerWorkspaceCount(row.id),
		createdAt: row.createdAt.toISOString(),
		setupPending: withDevice && row.setupTokenHash !== null,
		device: withDevice ? await deviceOf(row) : null,
		direct: withDevice && row.directUrl ? { url: row.directUrl, status: row.directStatus ?? "unverified", checkedAt: row.directCheckedAt?.toISOString() ?? null, error: row.directError } : null,
		owner: row.scope === "personal" && row.ownerId ? { id: row.ownerId, name: (await db.select({ name: user.name }).from(user).where(eq(user.id, row.ownerId)))[0]?.name ?? "" } : null,
		mine: row.scope === "personal" && !!viewerId && row.ownerId === viewerId,
		othersCanEdit: row.scope === "personal" && row.othersCanEdit,
		agentConcurrency: row.agentConcurrency,
		load: loadPolicyOf(row),
		updatePending: row.updatePending,
		hosting: {
			enabled: row.hostingEnabled,
			domain: row.hostingDomain,
			domainStatus: row.hostingDomain ? ((await deps.hosting.domains.rowFor(row.id, row.hostingDomain))?.status ?? null) : null,
			publicSubdomains: row.hostingPublicSubdomains,
			edge: row.hostingEdge,
			acceptsWorkspaces: row.acceptsWorkspaces,
		},
		promotion: withDevice ? await promotions.summary(row.id) : null,
		token: withDevice && row.tokenRotatedAt ? { rotatedAt: row.tokenRotatedAt.toISOString(), rotatedBy: row.tokenRotatedBy ? { id: row.tokenRotatedBy, name: (await db.select({ name: user.name }).from(user).where(eq(user.id, row.tokenRotatedBy)))[0]?.name ?? "" } : null } : null,
	});

	/** What a person runs on the machine to (re)connect it with `token`. */
	const instructions = async (row: RunnerRow, token: string, viewerId: string | null = null) => {
		const install = installCommands(env.PUBLIC_API_URL, token);
		return { runner: await toRunner(row, true, viewerId), token, command: `yard runner up --server ${env.PUBLIC_API_URL} --token ${token}`, installCommand: install.sh, installCommandWindows: install.ps1, compose: { url: install.composeUrl, file: runnerCompose(env.PUBLIC_API_URL), env: install.composeEnv } };
	};

	async function register(values: { scope: "official" | "org" | "personal"; orgId: string | null; ownerId?: string; name: string; tier: "standard" | "pro"; createdBy: string }) {
		// A placeholder runner token nobody has: the machine connects with the setup token and is handed the real one.
		const [row] = await db
			.insert(runner)
			.values({ ...values, tokenHash: await sha256Hex(newRunnerToken()) })
			.returning();
		const setup = await issueSetupToken(deps, row!.id);
		return instructions((await db.select().from(runner).where(eq(runner.id, row!.id)))[0]!, setup, values.ownerId ?? null);
	}

	/** The setup steps again, while no machine has connected with the setup token. */
	async function setupAgain(row: RunnerRow, viewerId: string | null = null) {
		const token = await readSetupToken(deps, row);
		if (!token) throw new RequestError(409, "runner_set_up", row.setupTokenHash ? "The setup token can no longer be read. Rotate the token to get a new one." : "This computer has connected already. Rotate its token to set it up on another machine.");
		return instructions(row, token, viewerId);
	}

	/**
	 * A new token, and the old one revoked. An online runner gets the new one over its link first and saves it, so it
	 * stays connected and comes back with it after a restart; only then is the old hash replaced. A runner that is
	 * offline, too old to know the method, or fails to save it is revoked all the same (the admin asked for the old
	 * token to stop working) and dropped; the answer then carries the command to reconnect it, with a new setup token
	 * (the runner is set up again, and its settings show the steps until it has connected).
	 */
	async function rotateToken(row: RunnerRow, by: string, viewerId: string | null = null) {
		const token = newRunnerToken();
		let delivered = false;
		let fromEnv = false;
		if (links.isOnline(row.id)) {
			try {
				fromEnv = (await links.call(row.id, "runner.rotateToken", { token }, { timeoutMs: 15_000 })).fromEnv;
				delivered = true;
			} catch {
				delivered = false;
			}
		}
		if (!delivered) {
			const setup = await issueSetupToken(deps, row.id);
			// The connection was opened with the old token: one that did not take the new one must not outlive it.
			links.disconnect(row.id, "token rotated");
			const [updated] = await db.select().from(runner).where(eq(runner.id, row.id));
			return { ...(await instructions(updated!, setup, viewerId)), delivered, fromEnv };
		}
		const [updated] = await db
			.update(runner)
			.set({ tokenHash: await sha256Hex(token), setupTokenHash: null, tokenRotatedAt: new Date(), tokenRotatedBy: by })
			.where(eq(runner.id, row.id))
			.returning();
		await forgetSetupToken(deps, row.id);
		return { ...(await instructions(updated!, token, viewerId)), delivered, fromEnv };
	}

	/** The build an online runner runs now (its hello), else the last one it reported. */
	const versionOf = (row: RunnerRow): string | null => links.version(row.id) ?? row.version;

	/**
	 * What runs on the runner now, as `viewerId` may see it: each hold's workspace, project and chat when they may open
	 * that workspace; the others only counted. An older runner cannot say (`listed` false): its list is empty whatever
	 * runs, and its update refuses while busy as before.
	 */
	async function busyWork(row: RunnerRow, viewerId: string): Promise<z.infer<typeof RunnerBusy>> {
		const info = { whenIdle: true, version: versionOf(row) };
		if (!links.isOnline(row.id)) return { work: [], hidden: 0, listed: false, ...info };
		const found = await links.call(row.id, "runner.busyWork", {}, { timeoutMs: 15_000 }).catch(() => null);
		if (!found) return { work: [], hidden: 0, listed: false, ...info };
		const work: RunnerBusyItem[] = [];
		let hidden = 0;
		const access = new Map<string, Awaited<ReturnType<typeof workspaceAccess>>>();
		for (const hold of found.work) {
			if (!hold.workspaceId) {
				hidden += 1;
				continue;
			}
			if (!access.has(hold.workspaceId)) access.set(hold.workspaceId, await workspaceAccess(db, viewerId, hold.workspaceId));
			const seen = access.get(hold.workspaceId);
			if (!seen) {
				hidden += 1;
				continue;
			}
			const [project] = hold.container ? await db.select({ id: container.id, slug: container.slug, title: container.title }).from(container).where(and(eq(container.workspaceId, hold.workspaceId), eq(container.slug, hold.container), isNull(container.deletedAt))) : [];
			work.push({ kind: hold.kind, workspace: { id: seen.workspace.id, name: seen.workspace.name, slug: seen.workspace.slug }, project: project ?? null, chatId: hold.turnId ? deps.chats.chatOfTurn(hold.turnId) : null, since: hold.since });
		}
		return { work, hidden, listed: true, ...info };
	}

	/**
	 * Asks an online runner to install the newest build and restart. Runners built before this call existed do not know
	 * it. While something runs it refuses with what that is, unless `force`: then the turns running there are marked to
	 * carry on once it is back, whatever their workspace's "carry on interrupted work" says, and it updates anyway. With
	 * `whenIdle` a busy runner keeps the update until its last work ends and answers `{ pending: true }`.
	 */
	async function updateRunner(row: RunnerRow, viewerId: string, options: { force?: boolean; whenIdle?: boolean } = {}) {
		const force = options.force === true;
		const whenIdle = !force && options.whenIdle === true;
		if (!links.isOnline(row.id)) throw new RequestError(409, "runner_offline", "This computer is offline. It can be updated once it reconnects.");
		// A checkout cannot update itself: it says so (below) and is told how to, instead of failing on the runner.
		const manual = manualRunnerUpdate({ version: versionOf(row), capabilities: links.capabilities(row.id) ?? row.capabilities }, env.PUBLIC_API_URL);

		if (force) deps.chats.markForResume(row.id);
		try {
			// The download happens before the answer.
			const result = await links.call(row.id, "runner.update", force ? { force } : whenIdle ? { whenIdle } : {}, { timeoutMs: 10 * 60_000 });
			const pending = "pending" in result;
			if (pending !== row.updatePending) await db.update(runner).set({ updatePending: pending }).where(eq(runner.id, row.id));
			return result;
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (force) deps.chats.unmarkForResume(row.id);
			if (code === "unknown_method") throw new RequestError(409, "runner_update_unsupported", `This computer (${row.version ?? "an older build"}) predates updates from the app. Run yard update on its machine once; after that it can be updated from here.`);

			if (code === "runner_busy") throw new RequestError(409, code, (err as Error).message, await busyWork(row, viewerId));
			if (code === "update_unavailable" && manual) throw new RequestError(409, "runner_update_manual", `${manual.text} ${manual.command}`, { command: manual.command });
			if (code && ["up_to_date", "update_unavailable", "update_in_progress"].includes(code)) throw new RequestError(409, code, (err as Error).message);
			throw err;
		}
	}

	/** Asks an online runner to restart on the build it has. Refuses while busy unless `force`, as an update does. */
	async function restartRunner(row: RunnerRow, viewerId: string, force: boolean) {
		if (!links.isOnline(row.id)) throw new RequestError(409, "runner_offline", "This computer is offline. It can be restarted once it reconnects.");
		if (force) deps.chats.markForResume(row.id);
		try {
			return await links.call(row.id, "runner.restart", force ? { force } : {}, { timeoutMs: 30_000 });
		} catch (err) {
			const code = (err as { code?: string }).code;
			if (force) deps.chats.unmarkForResume(row.id);
			if (code === "unknown_method") throw new RequestError(409, "runner_restart_unsupported", `This computer (${row.version ?? "an older build"}) cannot be restarted from the app. Update it once (Update, or yard update on its machine); after that it can.`);
			if (code === "runner_busy") throw new RequestError(409, code, (err as Error).message, await busyWork(row, viewerId));
			if (code && ["restart_unavailable", "update_in_progress"].includes(code)) throw new RequestError(409, code, (err as Error).message);
			throw err;
		}
	}

	/** Drops an update that waits for the runner to be idle. */
	async function cancelUpdate(row: RunnerRow): Promise<void> {
		if (links.isOnline(row.id)) await links.call(row.id, "runner.cancelUpdate", {}, { timeoutMs: 15_000 });
		await db.update(runner).set({ updatePending: false }).where(eq(runner.id, row.id));
	}

	/**
	 * Saves how many agent turns the runner runs at once and tells an online runner, so turns that were waiting start
	 * right away. The setting also travels with every turn, which covers a runner that was offline or restarted.
	 */
	async function setConcurrency(row: RunnerRow, agentConcurrency: number | null) {

		await db.update(runner).set({ agentConcurrency }).where(eq(runner.id, row.id));
		if (links.isOnline(row.id)) await links.call(row.id, "runner.setConcurrency", { agentConcurrency }, { timeoutMs: 15_000 }).catch((err) => console.error(JSON.stringify({ tag: "runner_concurrency_failed", runnerId: row.id, error: String(err) })));
	}

	/**
	 * Saves the load gate's settings and tells an online runner, so they apply at once. They also travel with every
	 * turn, which covers a runner that was offline or restarted.
	 */
	async function setLoad(row: RunnerRow, patch: Partial<RunnerLoadSettings>) {

		const next = { ...loadPolicyOf(row), ...patch };
		await db
			.update(runner)
			.set({ cpuThreshold: next.cpuThreshold, memoryThreshold: next.memoryThreshold, loadHysteresis: next.hysteresis, maxQueueWaitMinutes: next.maxQueueWaitMinutes, autoPauseIdleBoxes: next.autoPauseIdleBoxes, busyIdleMinutes: next.busyIdleMinutes })
			.where(eq(runner.id, row.id));
		if (links.isOnline(row.id)) await links.call(row.id, "runner.setLoadPolicy", next, { timeoutMs: 15_000 }).catch((err) => console.error(JSON.stringify({ tag: "runner_load_policy_failed", runnerId: row.id, error: String(err) })));
	}

	/** The settings a PATCH carries: the turn limit and the load gate, each only when sent. */
	async function applySettings(row: RunnerRow, body: { agentConcurrency?: number | null; load?: Partial<RunnerLoadSettings> }) {
		if (body.agentConcurrency !== undefined) await setConcurrency(row, body.agentConcurrency);
		if (body.load && Object.keys(body.load).length) await setLoad(row, body.load);
	}

	/**
	 * Turns on a runner: running and waiting (from the chats' live turns), held for an account's AI usage, and failed
	 * (chats whose last turn failed, projects that failed while being created). `workspaceId` narrows it to one.
	 * `onlyOwner` (a member who does not manage the runner): the counts still cover every turn, the entries only theirs.
	 */
	async function queueOf(row: RunnerRow, { workspaceId, onlyOwner }: { workspaceId?: string; onlyOwner?: string } = {}): Promise<z.infer<typeof RunnerQueue>> {
		const host = links.health(row.id)?.host ?? null;
		const memPercent = host?.memUsedBytes != null && host.memTotalBytes ? Math.round((host.memUsedBytes / host.memTotalBytes) * 100) : null;
		const hostOut = host?.load
			? { state: host.load, cpuPercent: host.cpuPercent, memPercent, queueLength: host.queueLength ?? 0, runningTurns: host.runningTurns ?? 0, diskUsedBytes: host.diskUsedBytes ?? null, diskTotalBytes: host.diskTotalBytes ?? null }
			: null;
		const [apps] = await db
			.select({ n: count() })
			.from(hostedInstance)
			.where(and(eq(hostedInstance.runnerId, row.id), inArray(hostedInstance.state, [...LIVE_STATES, "sleeping"])));
		const hostedApps = apps?.n ?? 0;
		const spaces = await db
			.select({ id: workspace.id, name: workspace.name })
			.from(workspace)
			.where(and(eq(workspace.runnerId, row.id), workspaceId ? eq(workspace.id, workspaceId) : undefined));
		if (!spaces.length) return { host: hostOut, hostedApps, counts: { running: 0, queued: 0, held: 0, failed: 0 }, entries: [] };
		const wsName = new Map(spaces.map((w) => [w.id, w.name]));
		const ids = spaces.map((w) => w.id);
		const chats = await db.select().from(chat).where(and(inArray(chat.workspaceId, ids), isNull(chat.closedAt)));
		// Chats with a message waiting for its account's AI usage, since when.
		const heldSince = new Map<string, Date>();
		const heldRows = await db.select({ chatId: chatQueue.chatId, at: chatQueue.createdAt }).from(chatQueue).innerJoin(chat, eq(chat.id, chatQueue.chatId)).where(and(inArray(chat.workspaceId, ids), isNotNull(chatQueue.heldBy))).orderBy(chatQueue.createdAt);
		for (const r of heldRows) if (!heldSince.has(r.chatId)) heldSince.set(r.chatId, r.at);
		const ctrs = await db.select({ id: container.id, slug: container.slug, title: container.title, workspaceId: container.workspaceId, status: container.status, agentState: container.agentState, error: container.error, createdBy: container.createdBy, updatedAt: container.updatedAt, deletedAt: container.deletedAt }).from(container).where(and(inArray(container.workspaceId, ids), isNull(container.deletedAt)));
		const ctrOf = new Map(ctrs.map((x) => [x.id, x]));
		const owners = new Map((await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ["", ...new Set(chats.map((c) => c.userId).filter((x): x is string => !!x))]))).map((u) => [u.id, u.name]));
		const entries: z.infer<typeof RunnerQueue>["entries"] = [];
		const base = (c: typeof chat.$inferSelect) => {
			const ctr = c.containerId ? ctrOf.get(c.containerId) : undefined;
			return { chatId: c.id, workspace: { id: c.workspaceId, name: wsName.get(c.workspaceId) ?? "" }, container: ctr ? { id: ctr.id, slug: ctr.slug, title: ctr.title } : null, owner: c.userId ? { id: c.userId, name: owners.get(c.userId) ?? "Someone" } : null };
		};
		for (const c of chats) {
			if (c.containerId && !ctrOf.has(c.containerId)) continue;
			const live = deps.chats.liveState(c.id);
			if (live) entries.push({ ...base(c), state: live.state, reason: live.reason, position: live.position, mode: live.mode, error: null, since: live.since.toISOString() });
			else if (heldSince.has(c.id)) entries.push({ ...base(c), state: "held", reason: "usage", position: null, mode: null, error: null, since: heldSince.get(c.id)?.toISOString() ?? null });
			else if (c.status === "error") {
				const [last] = await db.select({ meta: chatMessage.meta, at: chatMessage.createdAt }).from(chatMessage).where(and(eq(chatMessage.chatId, c.id), eq(chatMessage.role, "agent"))).orderBy(desc(chatMessage.seq)).limit(1);
				entries.push({ ...base(c), state: "failed", reason: null, position: null, mode: last?.meta?.mode ?? null, error: last?.meta?.error?.message ?? null, since: last?.at.toISOString() ?? null });
			}
		}
		for (const x of ctrs) {
			if (x.status !== "creating" || x.agentState !== "error") continue;
			entries.push({ chatId: null, workspace: { id: x.workspaceId, name: wsName.get(x.workspaceId) ?? "" }, container: { id: x.id, slug: x.slug, title: x.title }, owner: null, state: "failed", reason: null, position: null, mode: null, error: x.error, since: x.updatedAt.toISOString() });
		}
		const rank = { running: 0, queued: 1, held: 2, failed: 3 } as const;
		entries.sort((a, b) => rank[a.state] - rank[b.state] || (a.position ?? 0) - (b.position ?? 0) || (a.since ?? "").localeCompare(b.since ?? ""));
		const counts = { running: 0, queued: 0, held: 0, failed: 0 };
		for (const e of entries) counts[e.state] += 1;
		return { host: hostOut, hostedApps, counts, entries: onlyOwner ? entries.filter((e) => e.owner?.id === onlyOwner) : entries };
	}

	/**
	 * Queues every failed chat and project on the runner again (or in one of its workspaces). They run in queue order
	 * like any turn, so this cannot overload the runner. A chat runs again as its owner, on their agent account.
	 */
	async function retryFailed(row: RunnerRow, actor: { id: string; name: string; email: string }, workspaceId?: string): Promise<z.infer<typeof RetryFailedResult>> {
		const spaces = await db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.runnerId, row.id), workspaceId ? eq(workspace.id, workspaceId) : undefined));
		const ids = spaces.map((w) => w.id);
		let chats = 0;
		let projects = 0;
		for (const c of await deps.chats.failedChats(ids)) {
			const [owner] = await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, c.userId!));
			if (!owner) continue;
			await deps.chats.retry(c, owner).then(
				() => chats++,
				(err) => console.warn(JSON.stringify({ tag: "retry_failed_skipped", chatId: c.id, error: String(err instanceof Error ? err.message : err) })),
			);
		}
		if (ids.length) {
			for (const x of await db.select().from(container).where(and(inArray(container.workspaceId, ids), eq(container.status, "creating"), eq(container.agentState, "error"), isNull(container.deletedAt)))) {
				const [creator] = x.createdBy ? await db.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, x.createdBy)) : [];
				await deps.containers.retry(x, creator ?? actor).then(
					() => projects++,
					(err) => console.warn(JSON.stringify({ tag: "retry_failed_skipped", containerId: x.id, error: String(err instanceof Error ? err.message : err) })),
				);
			}
		}
		return { chats, projects };
	}

	return { toRunner, instructions, register, setupAgain, rotateToken, versionOf, busyWork, updateRunner, restartRunner, cancelUpdate, applySettings, queueOf, retryFailed };
}

/** Keeps the runner rows in step with what connected runners report: a waiting update and their owner's local control. */
export function watchRunnerReports(deps: AppDeps): void {
	const { db, links } = deps;
	// What the runner says about a waiting update. It is kept in memory only, so a runner that drops has none any more;
	// one that still has one says so again as it connects.
	links.on("runner.updatePending", async (runnerId, p) => {
		await db.update(runner).set({ updatePending: p.pending }).where(eq(runner.id, runnerId));
	});
	// The owner changed this runner's local control on its machine: kept with its capabilities, so the Runners page and
	// a refused call can say "Paused by its owner". The API only hears about it; it has no way to change it.
	links.on("runner.control", async (runnerId, state) => {
		const [row] = await db.select({ capabilities: runner.capabilities }).from(runner).where(eq(runner.id, runnerId));
		const before = links.capabilities(runnerId)?.control?.waiting ?? row?.capabilities?.control?.waiting ?? [];
		links.setControl(runnerId, state);
		if (row?.capabilities) await db.update(runner).set({ capabilities: { ...row.capabilities, control: state } }).where(eq(runner.id, runnerId));
		// A workspace whose setup started or stopped waiting for the owner's approval: its setup screen reads it again.
		const after = state.waiting ?? [];
		const changed = [...new Set([...before, ...after])].filter((id) => before.includes(id) !== after.includes(id));
		if (!changed.length) return;
		const hosted = await db.select({ id: workspace.id, orgId: workspace.orgId }).from(workspace).where(and(eq(workspace.runnerId, runnerId), inArray(workspace.id, changed)));
		for (const ws of hosted) {
			deps.broker.publish(`ws:${ws.id}`, "workspace.status", { workspaceId: ws.id });
			deps.broker.publish(`org:${ws.orgId}`, "workspace.status", { workspaceId: ws.id });
		}
	});
	links.onStatus(async (runnerId, online) => {
		if (online) return;
		await db
			.update(runner)
			.set({ updatePending: false })
			.where(and(eq(runner.id, runnerId), eq(runner.updatePending, true)))
			.catch(() => {});
	});
}
