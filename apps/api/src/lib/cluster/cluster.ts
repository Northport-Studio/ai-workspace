/**
 * Several API processes behind one load balancer (`CLUSTER`). Each process
 * registers itself (`api_instance`), and the one that holds a runner's link
 * says so (`runner_connection` and a bus message). Calls for that runner made
 * on another process are forwarded to it over `/internal/runner-call`, signed
 * with a key derived from the master key, which every process shares. Hub
 * events go through the bus to every process. Periodic jobs run under a
 * Postgres advisory lock, so one process does each.
 *
 * With `CLUSTER=off` (the default) nothing here does anything: one process,
 * as before.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { apiInstance, runnerConnection } from "../../db/schema/index.ts";
import type { Env } from "../../env.ts";
import type { BusMessage, ClusterBus } from "./bus.ts";
import { MemoryBus, PgBus } from "./bus.ts";

const HEARTBEAT_MS = 10_000;
/** An internal call older than this is refused, so a captured one cannot be replayed later. */
const INTERNAL_CALL_MAX_AGE_MS = 30_000;
const memoryLocks = new Map<string, Set<string>>();
const STALE_MS = 30_000;

export class Cluster {
	readonly instanceId = `api_${crypto.randomUUID().slice(0, 8)}`;
	readonly enabled: boolean;
	private bus: ClusterBus | null = null;
	private readonly listeners = new Map<string, ((body: unknown, from: string) => void)[]>();
	private heartbeat: ReturnType<typeof setInterval> | null = null;
	private readonly key: Buffer;
	/** Runner → the process that holds its link, for runners held elsewhere. */
	readonly remoteRunners = new Map<string, string>();

	constructor(
		private readonly env: Env,
		private readonly db: Db,
		masterKey: Buffer,
	) {
		this.enabled = env.CLUSTER !== "off";
		this.key = createHash("sha256").update("yard-internal:").update(masterKey).digest();
	}

	async start(databaseUrl: string | undefined): Promise<void> {
		if (!this.enabled) return;
		if (!this.env.INTERNAL_URL) throw new Error("INTERNAL_URL is required with CLUSTER: how the other API processes reach this one");
		if (this.env.CLUSTER === "postgres") {
			if (!databaseUrl?.startsWith("postgres")) throw new Error("CLUSTER=postgres needs DATABASE_URL to be a Postgres server");
			const bus = new PgBus(databaseUrl, this.db);
			await bus.start();
			this.bus = bus;
		} else this.bus = new MemoryBus(this.env.CLUSTER_GROUP);
		this.bus.subscribe((message) => this.receive(message));
		const beat = async () => {
			await this.db
				.insert(apiInstance)
				.values({ id: this.instanceId, internalUrl: this.env.INTERNAL_URL!, heartbeatAt: new Date() })
				.onConflictDoUpdate({ target: apiInstance.id, set: { heartbeatAt: new Date() } })
				.catch(() => {});
			await this.db.delete(apiInstance).where(lt(apiInstance.heartbeatAt, new Date(Date.now() - 10 * STALE_MS))).catch(() => {});
			// A process that stopped answering (crashed) holds no runner any more: stop routing to it.
			const alive = new Set((await this.db.select({ id: apiInstance.id }).from(apiInstance).where(gt(apiInstance.heartbeatAt, new Date(Date.now() - STALE_MS))).catch(() => [])).map((r) => r.id));
			for (const [runnerId, instanceId] of this.remoteRunners) if (!alive.has(instanceId)) this.remoteRunners.delete(runnerId);
		};
		await beat();
		this.heartbeat = setInterval(() => void beat(), HEARTBEAT_MS);
		this.heartbeat.unref?.();
		// Who holds which runner right now, among the processes that are alive.
		const alive = (await this.db.select({ id: apiInstance.id }).from(apiInstance).where(gt(apiInstance.heartbeatAt, new Date(Date.now() - STALE_MS)))).map((r) => r.id);
		if (alive.length) for (const row of await this.db.select().from(runnerConnection).where(inArray(runnerConnection.instanceId, alive))) if (row.instanceId !== this.instanceId) this.remoteRunners.set(row.runnerId, row.instanceId);
		this.on("runner.online", (body, from) => {
			const { runnerId } = body as { runnerId: string };
			if (from !== this.instanceId) this.remoteRunners.set(runnerId, from);
		});
		this.on("runner.offline", (body, from) => {
			const { runnerId } = body as { runnerId: string };
			if (this.remoteRunners.get(runnerId) === from) this.remoteRunners.delete(runnerId);
		});
	}

	async stop(): Promise<void> {
		if (this.heartbeat) clearInterval(this.heartbeat);
		if (!this.enabled) return;
		await this.db.delete(runnerConnection).where(eq(runnerConnection.instanceId, this.instanceId)).catch(() => {});
		await this.db.delete(apiInstance).where(eq(apiInstance.id, this.instanceId)).catch(() => {});
		await this.bus?.close();
	}

	private receive(message: BusMessage): void {
		for (const listener of this.listeners.get(message.topic) ?? []) listener(message.body, message.from);
	}

	on(topic: string, listener: (body: unknown, from: string) => void): void {
		const list = this.listeners.get(topic) ?? [];
		list.push(listener);
		this.listeners.set(topic, list);
	}

	async publish(topic: string, body: unknown): Promise<void> {
		if (!this.bus) return;
		await this.bus.publish({ topic, from: this.instanceId, body }).catch((err) => console.error(JSON.stringify({ tag: "bus_publish_failed", topic, error: String(err) })));
	}

	/** This process holds the runner's link now (or no longer). */
	async runnerLinked(runnerId: string, online: boolean): Promise<void> {
		if (!this.enabled) return;
		if (online) {
			await this.db.insert(runnerConnection).values({ runnerId, instanceId: this.instanceId }).onConflictDoUpdate({ target: runnerConnection.runnerId, set: { instanceId: this.instanceId, connectedAt: new Date() } });
			this.remoteRunners.delete(runnerId);
		} else await this.db.delete(runnerConnection).where(and(eq(runnerConnection.runnerId, runnerId), eq(runnerConnection.instanceId, this.instanceId)));
		await this.publish(online ? "runner.online" : "runner.offline", { runnerId });
	}

	sign(body: string): string {
		return createHmac("sha256", this.key).update(body).digest("hex");
	}

	/** A signed internal call that is recent (its `at` within 30 s). */
	verify(body: string, signature: string | null | undefined): boolean {
		if (!signature) return false;
		try {
			const at = Number((JSON.parse(body) as { at?: number }).at);
			if (!Number.isFinite(at) || Math.abs(Date.now() - at) > INTERNAL_CALL_MAX_AGE_MS) return false;
		} catch {
			return false;
		}
		const expected = Buffer.from(this.sign(body), "hex");
		const given = Buffer.from(signature, "hex");
		return given.length === expected.length && timingSafeEqual(given, expected);
	}

	/** Calls a runner method on the process that holds the runner. */
	async forward(instanceId: string, runnerId: string, method: string, params: unknown, timeoutMs: number): Promise<unknown> {
		const [target] = await this.db.select().from(apiInstance).where(eq(apiInstance.id, instanceId));
		if (!target) throw Object.assign(new Error("The API process that holds this computer is gone."), { code: "runner_offline" });
		const body = JSON.stringify({ runnerId, method, params, timeoutMs, at: Date.now() });
		let res: Response;
		try {
			res = await fetch(`${target.internalUrl}/internal/runner-call`, { method: "POST", headers: { "content-type": "application/json", "x-yard-internal": this.sign(body) }, body, signal: AbortSignal.timeout(timeoutMs + 5_000) });
		} catch (err) {
			// The process is unreachable: until it says otherwise, it holds nothing.
			if (this.remoteRunners.get(runnerId) === instanceId) this.remoteRunners.delete(runnerId);
			throw Object.assign(new Error("The API process that holds this computer did not answer."), { code: "runner_offline", cause: err });
		}
		const answer = (await res.json()) as { ok: boolean; result?: unknown; code?: string; message?: string };
		if (!answer.ok) throw Object.assign(new Error(answer.message ?? "The call to the computer failed."), { code: answer.code ?? "runner_error" });
		return answer.result;
	}

	/**
	 * Runs `job` only on the process that gets the lock for `name` (always, with CLUSTER off). On Postgres the lock is
	 * transaction-scoped, so it is held by the one connection running that transaction and goes with it, whatever
	 * happens (a session lock taken and released through a pool can be released on the wrong connection and stay).
	 */
	async leader(name: string, job: () => Promise<void>): Promise<void> {
		if (!this.enabled) return job();
		if (this.env.CLUSTER === "memory") {
			const held = memoryLocks.get(this.env.CLUSTER_GROUP) ?? new Set<string>();
			memoryLocks.set(this.env.CLUSTER_GROUP, held);
			if (held.has(name)) return;
			held.add(name);
			try {
				return await job();
			} finally {
				held.delete(name);
			}
		}
		const id = createHash("sha256").update(`yard-job:${name}`).digest().readInt32BE(0);
		await this.db.transaction(async (tx) => {
			const result = (await tx.execute(sql`select pg_try_advisory_xact_lock(${id}) as ok`)) as unknown as { rows?: { ok: boolean }[] } | { ok: boolean }[];
			const ok = Array.isArray(result) ? result[0]?.ok : result.rows?.[0]?.ok;
			if (ok) await job();
		});
	}
}
