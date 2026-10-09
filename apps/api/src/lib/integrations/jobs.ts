import { RequestError } from "@yard/shared";
import type { IntegrationJob, IntegrationJobInput, IntegrationProvider } from "@yard/shared/contract";
import { integrationInfo, JOB_CAPABILITY } from "@yard/shared/contract";
import { and, desc, eq, isNull, lte, or } from "drizzle-orm";
import { integrationJob } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { DriverJobInput, DriverJobs } from "./provider.ts";

type Row = typeof integrationJob.$inferSelect;

/** A job that has not finished by then fails: Luma's videos can take over ten minutes, rarely twenty. */
const CEILING_MS = 20 * 60_000;
/** How often the poller wakes; each job is looked at on its own schedule (`pollAt`). */
const TICK_MS = 5_000;
/** The input fields that name files of the canvas's directory, uploaded to the provider before the job starts. */
const FILE_FIELDS = ["source", "startFrame", "endFrame"] as const;

/** Where a job's result goes and who asked. Resolved from rows by the caller, never from request fields. */
export interface JobTarget {
	userId: string;
	orgId: string | null;
	workspaceId: string;
	container: string | null;
	sheet: string | null;
	near?: string;
	turnId?: string;
}

export const jobDto = (row: Row): IntegrationJob => ({
	id: row.id,
	provider: row.provider as IntegrationProvider,
	type: row.type as IntegrationJob["type"],
	state: row.state,
	prompt: row.prompt,
	options: row.options,
	container: row.container,
	sheet: row.sheet,
	files: row.files,
	blockIds: row.blockIds,
	error: row.error,
	createdAt: row.createdAt.toISOString(),
	updatedAt: row.updatedAt.toISOString(),
});

/**
 * Generations outside services make for a canvas. A job is a row: started here (its input files uploaded from the
 * box straight to the provider), moved forward by a poller under the cluster's leader lock, and placed on its canvas
 * by the runner, which downloads the results inside the box. The key is resolved again on every call and never
 * stored with the job; the provider's download links are asked for right before placing, as they expire.
 */
export class IntegrationJobs {
	#timer: ReturnType<typeof setInterval> | null = null;
	/** Jobs being moved forward in this process, so the poller and a waiting tool call do not both place one. */
	readonly #busy = new Set<string>();

	constructor(private readonly deps: AppDeps) {}

	start(): void {
		this.#timer = setInterval(() => void this.deps.cluster.leader("integration-jobs", () => this.tick()).catch((err) => console.error(JSON.stringify({ tag: "integration_jobs_failed", error: String(err) }))), TICK_MS);
	}

	stop(): void {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = null;
	}

	#jobsOf(provider: IntegrationProvider): DriverJobs {
		const jobs = this.deps.integrations.driver(provider).jobs;
		if (!jobs) throw new RequestError(404, "not_found", `${integrationInfo(provider)?.name ?? provider} makes no images or video.`);
		return jobs;
	}

	async get(workspaceId: string, id: string): Promise<Row | null> {
		const [row] = await this.deps.db.select().from(integrationJob).where(and(eq(integrationJob.id, id), eq(integrationJob.workspaceId, workspaceId)));
		return row ?? null;
	}

	async list(workspaceId: string, limit = 30): Promise<Row[]> {
		return this.deps.db.select().from(integrationJob).where(eq(integrationJob.workspaceId, workspaceId)).orderBy(desc(integrationJob.createdAt)).limit(limit);
	}

	/**
	 * Starts a job: a placeholder on the canvas, the input files uploaded from the box, then the provider's
	 * generation. A provider that is not connected for this person is a 409 the agent or the page can explain; one
	 * without jobs a 404. Once the row exists, a failure is recorded on it (and on the placeholder) and the job is
	 * returned failed.
	 */
	async create(target: JobTarget, provider: IntegrationProvider, input: IntegrationJobInput): Promise<Row> {
		const { jobs, found } = await this.check(provider, input.type, target.userId, target.orgId);
		const { type, prompt, ...options } = input;
		const [row] = await this.deps.db
			.insert(integrationJob)
			.values({ provider, type, prompt, options, userId: target.userId, orgId: target.orgId, workspaceId: target.workspaceId, container: target.container, sheet: target.sheet, near: target.near ?? null, keySource: found.source, turnId: target.turnId ?? null })
			.returning();
		let job = row!;
		try {
			const placed = await this.#place(job, { files: [] });
			job = await this.#update(job.id, { blockIds: placed.blockIds });
			const inputs = await this.#upload(job, jobs, found.key);
			const externalId = await jobs.start(found.key, this.#driverInput(job, inputs));
			return await this.#update(job.id, { state: "running", externalId, inputs, pollAt: new Date(Date.now() + jobs.pollEveryMs(input.type)) });
		} catch (err) {
			return this.#fail(job, err instanceof RequestError ? err.message : "The job could not be started.");
		}
	}

	/** Whether this person can start such a job with this provider: its jobs, and the key it would use. */
	async check(provider: IntegrationProvider, type: IntegrationJobInput["type"], userId: string, orgId: string | null) {
		const jobs = this.#jobsOf(provider);
		const info = integrationInfo(provider)!;
		if (!info.capabilities.includes(JOB_CAPABILITY[type])) throw new RequestError(400, "invalid_request", `${info.name} cannot do ${type.replace("_", " ")}.`);
		const found = await this.deps.integrations.resolve(provider, userId, orgId);
		if (!found) throw new RequestError(409, "integration_missing", `Connect ${info.name} under Account → Integrations to generate with it.`);
		return { jobs, found };
	}

	/** The poller: every running job whose turn has come, and jobs left placing (the runner was away). */
	async tick(): Promise<void> {
		const now = new Date();
		const due = await this.deps.db
			.select()
			.from(integrationJob)
			.where(or(and(eq(integrationJob.state, "running"), or(isNull(integrationJob.pollAt), lte(integrationJob.pollAt, now))), and(eq(integrationJob.state, "placing"), or(isNull(integrationJob.pollAt), lte(integrationJob.pollAt, now)))))
			.limit(50);
		await Promise.all(due.map((job) => this.advance(job).catch((err) => console.error(JSON.stringify({ tag: "integration_job_failed", job: job.id, error: String(err) })))));
	}

	/** Waits for a job to finish (for an agent's tool call), looking every two seconds itself rather than waiting on the poller. */
	async wait(workspaceId: string, id: string, timeoutMs: number): Promise<Row> {
		const until = Date.now() + timeoutMs;
		for (;;) {
			let job = await this.get(workspaceId, id);
			if (!job) throw new RequestError(404, "not_found", "No such job.");
			if (job.state === "done" || job.state === "failed" || Date.now() >= until) return job;
			job = (await this.advance(job)) ?? job;
			if (job.state === "done" || job.state === "failed") return job;
			await Bun.sleep(Math.min(2_000, Math.max(0, until - Date.now())));
		}
	}

	/** Looks at one job with its provider once, and places it when it is done. */
	async advance(job: Row): Promise<Row | null> {
		if (this.#busy.has(job.id)) return null;
		this.#busy.add(job.id);
		try {
			// The row as it is now: another look may have finished it meanwhile.
			const fresh = await this.get(job.workspaceId, job.id);
			if (!fresh || (fresh.state !== "running" && fresh.state !== "placing")) return fresh;
			return await this.#advance(fresh);
		} finally {
			this.#busy.delete(job.id);
		}
	}

	async #advance(job: Row): Promise<Row> {
		const provider = job.provider as IntegrationProvider;
		const jobs = this.#jobsOf(provider);
		if (Date.now() - job.createdAt.getTime() > CEILING_MS) return this.#fail(job, `${integrationInfo(provider)?.name ?? provider} took longer than 20 minutes; the job was given up.`);
		const found = await this.deps.integrations.resolve(provider, job.userId, job.orgId);
		if (!found) return this.#fail(job, `${integrationInfo(provider)?.name ?? provider} is not connected any more.`);
		const later = (ms: number) => new Date(Date.now() + ms);
		let status;
		try {
			status = await jobs.poll(found.key, job.externalId!);
		} catch (err) {
			// A refused key will not get better by itself; anything else (the service away) is tried again later.
			if (err instanceof RequestError && err.status !== 502 && err.status !== 429) return this.#fail(job, err.message);
			return this.#update(job.id, { pollAt: later(jobs.pollEveryMs(job.type as DriverJobInput["type"]) * 2) });
		}
		if (status.state === "failed") {
			if (status.retryable && job.attempts < 2) {
				try {
					const externalId = await jobs.start(found.key, this.#driverInput(job, job.inputs));
					return this.#update(job.id, { externalId, attempts: job.attempts + 1, pollAt: later(jobs.pollEveryMs(job.type as DriverJobInput["type"])) });
				} catch (err) {
					return this.#fail(job, err instanceof RequestError ? err.message : (status.message ?? "It failed."));
				}
			}
			return this.#fail(job, status.message ?? "It failed.");
		}
		if (status.state !== "done") return this.#update(job.id, { pollAt: later(jobs.pollEveryMs(job.type as DriverJobInput["type"])) });
		if (status.files.length === 0) return this.#fail(job, "It finished without a result.");
		job = await this.#update(job.id, { state: "placing" });
		try {
			const placed = await this.#place(job, { files: status.files });
			return this.#update(job.id, { state: "done", files: placed.files, blockIds: placed.blockIds, pollAt: null, error: null });
		} catch (err) {
			// The runner is away or the download failed: try again shortly, with fresh links then.
			console.error(JSON.stringify({ tag: "integration_place_failed", job: job.id, error: String(err) }));
			return this.#update(job.id, { pollAt: later(15_000) });
		}
	}

	/** Uploads the job's input files from the box to the provider: their ids, by field (`refs.0`, `source`, …). */
	async #upload(job: Row, jobs: DriverJobs, key: string): Promise<Record<string, string>> {
		const wanted: [string, string][] = [...(job.options.refs ?? []).map((path, i) => [`refs.${i}`, path] as [string, string]), ...FILE_FIELDS.flatMap((field) => (job.options[field] ? [[field, job.options[field]!] as [string, string]] : []))];
		if (wanted.length === 0) return {};
		const { runnerId, ref } = await this.#runner(job);
		const { files } = await this.deps.links.call(runnerId, "integration.inspect", { ...ref, paths: [...new Set(wanted.map(([, path]) => path))] }, { timeoutMs: 30_000 });
		const ids: Record<string, string> = {};
		const byPath = new Map<string, string>();
		for (const [field, path] of wanted) {
			const known = byPath.get(path);
			if (known) {
				ids[field] = known;
				continue;
			}
			const file = files.find((f) => f.path === path);
			if (!file) throw new RequestError(400, "invalid_request", `${path} is not a file here.`);
			const upload = await jobs.prepareUpload(key, { name: path.split("/").pop()!, mime: file.mime, bytes: file.bytes });
			await this.deps.links.call(runnerId, "integration.upload", { ...ref, path, uploadUrl: upload.uploadUrl, headers: upload.headers }, { timeoutMs: 120_000 });
			await jobs.completeUpload(key, upload.fileId);
			byPath.set(path, upload.fileId);
			ids[field] = upload.fileId;
		}
		return ids;
	}

	#driverInput(job: Row, inputs: Record<string, string>): DriverJobInput {
		const { refs, source: _source, startFrame: _start, endFrame: _end, ...rest } = job.options;
		return {
			...rest,
			type: job.type as DriverJobInput["type"],
			prompt: job.prompt,
			userId: job.userId,
			refs: refs?.map((_, i) => inputs[`refs.${i}`]!).filter(Boolean),
			source: inputs.source,
			startFrame: inputs.startFrame,
			endFrame: inputs.endFrame,
		};
	}

	async #runner(job: Row): Promise<{ runnerId: string; ref: { workspaceId: string; container: string | null; sheet: string | null } }> {
		const ws = await this.deps.db.query.workspace.findFirst({ where: (w, { eq }) => eq(w.id, job.workspaceId) });
		if (!ws?.runnerId || ws.status !== "ready" || !this.deps.links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The workspace's runner is offline.");
		return { runnerId: ws.runnerId, ref: { workspaceId: job.workspaceId, container: job.container, sheet: job.container ? null : job.sheet } };
	}

	async #place(job: Row, what: { files: { url: string; mime: string }[]; error?: string }): Promise<{ files: string[]; blockIds: string[] }> {
		const { runnerId, ref } = await this.#runner(job);
		const placeholder = job.blockIds.length === 1 && job.files.length === 0 ? job.blockIds[0] : undefined;
		return this.deps.links.call(
			runnerId,
			"integration.place",
			{ ...ref, jobId: job.id, provider: job.provider, source: { name: integrationInfo(job.provider)?.name ?? job.provider, prompt: job.prompt }, files: what.files, near: job.near ?? undefined, placeholder, error: what.error, by: integrationInfo(job.provider)?.name },
			{ timeoutMs: 180_000 },
		);
	}

	async #fail(job: Row, error: string): Promise<Row> {
		const failed = await this.#update(job.id, { state: "failed", error, pollAt: null });
		if (failed.blockIds.length) await this.#place(failed, { files: [], error }).catch(() => {});
		return failed;
	}

	async #update(id: string, set: Partial<typeof integrationJob.$inferInsert>): Promise<Row> {
		const [row] = await this.deps.db.update(integrationJob).set(set).where(eq(integrationJob.id, id)).returning();
		return row!;
	}

	/** How many jobs an agent turn started, for the per-turn cap. */
	async countForTurn(turnId: string): Promise<number> {
		return (await this.deps.db.select({ id: integrationJob.id }).from(integrationJob).where(eq(integrationJob.turnId, turnId))).length;
	}
}
