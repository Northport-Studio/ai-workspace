import type { TestRun, TestRunBase } from "@yard/shared/contract";
import { testRunFinished, testRunLine } from "@yard/shared/tests";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { chat, chatMessage, container, testRunResult, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

/** At most this many ended runs are kept per project, in memory and in what a project lists. */
const KEEP_ENDED = 5;
/** An ended run older than this is not listed with a project any more. */
const LIST_FOR_MS = 12 * 3_600_000;
/** A run that is said to be going but was not heard of for this long is taken out: its runner went away. */
const LOST_AFTER_MS = 15 * 60_000;

interface Held {
	run: TestRun;
	/** When the runner last reported it. */
	at: number;
}

/**
 * Test runs in progress, as runners report them (`tests.progress`): commands agents run through `yard run`, and the
 * suites of `yard tests compare` and of baselines. Runs still going live in memory, by project (or by workspace for a
 * baseline, which runs in the workspace's box); a run that ended is stored, so a project's list keeps its result and
 * the next run of the same command in the same repository has a total to estimate from when its tool announces none.
 */
export class TestRuns {
	/** By `<workspace>:<container id, or empty>`, then by run id. */
	readonly #held = new Map<string, Map<string, Held>>();
	/** The estimated total of a run, looked up once when it was first seen. Null: there is no earlier run. */
	readonly #estimates = new Map<string, Promise<number | null>>();
	/** Projects whose ended runs were read from the database since this process started. */
	readonly #loaded = new Set<string>();
	/** A project's runs changed (`containerId` null: a baseline's, of the workspace). */
	readonly changed: ((workspaceId: string, containerId: string | null, runs: TestRun[], run: TestRun) => void)[] = [];

	constructor(private readonly deps: AppDeps) {}

	install(): void {
		this.deps.links.on("tests.progress", (runnerId, p) => this.onProgress(runnerId, p).catch((err) => console.error(JSON.stringify({ tag: "test_progress_failed", error: String(err instanceof Error ? err.message : err) }))));
	}

	async onProgress(runnerId: string, p: { workspaceId: string; container: string | null; run: TestRun }): Promise<void> {
		const { db } = this.deps;
		// Routed by the row, never by what the runner names: a runner only speaks for its own workspaces.
		const [ws] = await db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, p.workspaceId));
		if (ws?.runnerId !== runnerId) return;
		let containerId: string | null = null;
		if (p.container) {
			const [row] = await db.select({ id: container.id }).from(container).where(and(eq(container.workspaceId, p.workspaceId), eq(container.slug, p.container)));
			if (!row) return;
			containerId = row.id;
		}
		const key = `${p.workspaceId}:${containerId ?? ""}`;
		if (containerId) await this.#load(p.workspaceId, containerId);
		const held = this.#held.get(key) ?? new Map<string, Held>();
		this.#held.set(key, held);
		const before = held.get(p.run.id)?.run;
		const run = await this.#withChat(containerId, await this.#withEstimate(p.workspaceId, p.run), before);
		// A late report of a run that already ended changes nothing.
		if (before && before.state !== "running") return;
		held.set(run.id, { run, at: Date.now() });
		if (run.state !== "running") {
			this.#estimates.delete(run.id);
			const finished = run.source !== "activity" && run.unit === "tests" && (run.state === "passed" || run.state === "failed") ? testRunFinished(run) : null;
			await db.insert(testRunResult).values({ workspaceId: p.workspaceId, containerId, repo: run.repo ?? "", command: run.command, finished: finished || null, run, endedAt: new Date(run.endedAt ?? Date.now()) });
		}
		this.#trim(held);
		const runs = this.#list(held);
		for (const fn of this.changed) fn(p.workspaceId, containerId, runs, run);
	}

	/**
	 * The turn and chat a run of the agent's belongs to, read from its process id (`<turnId>:<pid>`): the chat of the
	 * live turn, else the chat that still runs it or has its reply. Looked up once per run.
	 */
	async #withChat(containerId: string | null, run: TestRun, before: TestRun | undefined): Promise<TestRun> {
		if (before?.chatId) return { ...run, turnId: before.turnId, chatId: before.chatId };
		const turnId = run.processId?.split(":")[0];
		if (!turnId || !containerId) return run;
		let chatId = this.deps.chats.chatOfTurn(turnId);
		if (!chatId) {
			const [running] = await this.deps.db.select({ id: chat.id }).from(chat).where(and(eq(chat.containerId, containerId), eq(chat.turnId, turnId))).limit(1);
			chatId = running?.id ?? null;
		}
		if (!chatId) {
			const [reply] = await this.deps.db
				.select({ id: chatMessage.chatId })
				.from(chatMessage)
				.innerJoin(chat, eq(chat.id, chatMessage.chatId))
				.where(and(eq(chat.containerId, containerId), sql`${chatMessage.meta}->>'turnId' = ${turnId}`))
				.limit(1);
			chatId = reply?.id ?? null;
		}
		return chatId ? { ...run, turnId, chatId } : { ...run, turnId };
	}

	/** A total the tool did not announce: that of the last run of the same command in the same repository that ran to its end. */
	async #withEstimate(workspaceId: string, run: TestRun): Promise<TestRun> {
		if (run.total !== null || run.source === "activity" || run.unit !== "tests") return run;
		let lookup = this.#estimates.get(run.id);
		if (!lookup) {
			lookup = this.deps.db
				.select({ finished: testRunResult.finished })
				.from(testRunResult)
				.where(and(eq(testRunResult.workspaceId, workspaceId), eq(testRunResult.repo, run.repo ?? ""), eq(testRunResult.command, run.command), isNotNull(testRunResult.finished)))
				.orderBy(desc(testRunResult.endedAt))
				.limit(1)
				.then(([row]) => row?.finished ?? null);
			this.#estimates.set(run.id, lookup);
		}
		const total = await lookup.catch(() => null);
		// A run that ended knows its own total: nothing is estimated for it.
		return total && run.state === "running" ? { ...run, total, totalKind: "estimate" } : run;
	}

	/** Runs that ended go, oldest first, past `KEEP_ENDED`; a run not heard of for long is dropped as lost. */
	#trim(held: Map<string, Held>): void {
		const now = Date.now();
		for (const [id, h] of held) if (h.run.state === "running" && now - h.at > LOST_AFTER_MS) held.delete(id);
		const ended = [...held.values()].filter((h) => h.run.state !== "running").sort((a, b) => Date.parse(b.run.endedAt ?? "") - Date.parse(a.run.endedAt ?? ""));
		for (const h of ended.slice(KEEP_ENDED)) held.delete(h.run.id);
	}

	/** Running ones first, oldest first; then those that ended, the latest first. */
	#list(held: Map<string, Held>): TestRun[] {
		const now = Date.now();
		const runs = [...held.values()].filter((h) => h.run.state !== "running" || now - h.at <= LOST_AFTER_MS).map((h) => h.run);
		const running = runs.filter((r) => r.state === "running").sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
		const ended = runs.filter((r) => r.state !== "running" && now - Date.parse(r.endedAt ?? r.startedAt) <= LIST_FOR_MS).sort((a, b) => Date.parse(b.endedAt ?? "") - Date.parse(a.endedAt ?? ""));
		return [...running, ...ended];
	}

	/** The ended runs a project keeps, read once per process: after a restart its list still has them. */
	async #load(workspaceId: string, containerId: string): Promise<void> {
		const key = `${workspaceId}:${containerId}`;
		if (this.#loaded.has(key)) return;
		this.#loaded.add(key);
		const rows = await this.deps.db.select({ run: testRunResult.run }).from(testRunResult).where(eq(testRunResult.containerId, containerId)).orderBy(desc(testRunResult.endedAt)).limit(KEEP_ENDED);
		const held = this.#held.get(key) ?? new Map<string, Held>();
		this.#held.set(key, held);
		for (const { run } of rows) if (!held.has(run.id)) held.set(run.id, { run, at: Date.parse(run.endedAt ?? run.startedAt) });
	}

	/** A project's test runs: those going, then the last ones that ended. */
	async forContainer(workspaceId: string, containerId: string): Promise<TestRun[]> {
		await this.#load(workspaceId, containerId);
		return this.#list(this.#held.get(`${workspaceId}:${containerId}`) ?? new Map());
	}

	/** A project's runs that are going now, from memory alone. */
	running(workspaceId: string, containerId: string): TestRun[] {
		return this.#list(this.#held.get(`${workspaceId}:${containerId}`) ?? new Map()).filter((r) => r.state === "running");
	}

	/** The commands of a baseline being taken for a repository (or, with `origins`, of a base check), as far as they are. */
	forBaseline(workspaceId: string, repo: string, origins: readonly TestRun["origin"][] = ["baseline"]): TestRun[] {
		return this.#list(this.#held.get(`${workspaceId}:`) ?? new Map()).filter((r) => origins.includes(r.origin) && r.repo === repo && r.state === "running");
	}

	/**
	 * The latest run of the agent's (`yard run`) in a project's checkout of a repository that failed with its failures
	 * named, from the runs the project keeps; with `command`, the latest of that command.
	 */
	async lastFailed(containerId: string, repo: string, command?: string): Promise<TestRun | null> {
		const rows = await this.deps.db
			.select({ run: testRunResult.run })
			.from(testRunResult)
			.where(and(eq(testRunResult.containerId, containerId), eq(testRunResult.repo, repo)))
			.orderBy(desc(testRunResult.endedAt))
			.limit(50);
		return rows.map((r) => r.run).find((r) => r.origin === "agent" && r.state === "failed" && r.failures.length > 0 && (!command || r.command === command)) ?? null;
	}

	/**
	 * What a project's pull request in a repository says about its tests: of each command the agent ran there
	 * (`yard run`, per directory), the latest run that ended, when it failed with its failures named. A command whose
	 * latest run passed is left out, whatever failed before. Each carries its check on the base branch, if any.
	 */
	async forPull(containerId: string, repo: string): Promise<TestRun[]> {
		const rows = await this.deps.db
			.select({ run: testRunResult.run })
			.from(testRunResult)
			.where(and(eq(testRunResult.containerId, containerId), eq(testRunResult.repo, repo)))
			.orderBy(desc(testRunResult.endedAt))
			.limit(50);
		const latest = new Map<string, TestRun>();
		for (const { run } of rows) {
			const key = `${run.dir ?? ""}\0${run.command}`;
			if (run.origin === "agent" && !latest.has(key)) latest.set(key, run);
		}
		return [...latest.values()].filter((r) => r.state === "failed" && r.failures.length > 0);
	}

	/** A run of the agent's (`yard run`) in a project that failed with its failures named, by its id. */
	async failedRun(containerId: string, runId: string): Promise<TestRun | null> {
		const [row] = await this.deps.db
			.select({ run: testRunResult.run })
			.from(testRunResult)
			.where(and(eq(testRunResult.containerId, containerId), sql`${testRunResult.run}->>'id' = ${runId}`))
			.orderBy(desc(testRunResult.endedAt))
			.limit(1);
		const run = row?.run;
		return run && run.origin === "agent" && run.state === "failed" && run.failures.length > 0 && run.repo ? run : null;
	}

	/** A run's check on the base branch (`TestBaselines.checkOnBase`): kept with the run, and shown wherever its project's runs are. */
	async setBase(workspaceId: string, containerId: string, runId: string, base: TestRunBase): Promise<TestRun | null> {
		const { db } = this.deps;
		await this.#load(workspaceId, containerId);
		const [row] = await db
			.select({ id: testRunResult.id, run: testRunResult.run })
			.from(testRunResult)
			.where(and(eq(testRunResult.containerId, containerId), sql`${testRunResult.run}->>'id' = ${runId}`))
			.orderBy(desc(testRunResult.endedAt))
			.limit(1);
		if (!row) return null;
		const run = { ...row.run, base };
		await db.update(testRunResult).set({ run }).where(eq(testRunResult.id, row.id));
		const held = this.#held.get(`${workspaceId}:${containerId}`);
		const h = held?.get(runId);
		if (held && h) held.set(runId, { ...h, run: { ...h.run, base } });
		const runs = this.#list(held ?? new Map());
		for (const fn of this.changed) fn(workspaceId, containerId, runs, run);
		return run;
	}

	/** Forgets a project's runs (it was deleted; the stored ones go with its row). */
	forget(workspaceId: string, containerId: string): void {
		this.#held.delete(`${workspaceId}:${containerId}`);
		this.#loaded.delete(`${workspaceId}:${containerId}`);
	}
}

/** Runs still going as lines for the `yard` command: "e2e: 42 of 118, 2 failed, 6 min". */
export const progressLines = (runs: TestRun[], now = Date.now()): string[] => runs.filter((r) => r.state === "running").map((r) => testRunLine(r, now));
