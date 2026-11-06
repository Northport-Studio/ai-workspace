import {
	type ActionManifest,
	type ActionRunDetail,
	type ActionRunStatus,
	type ActionRunSummary,
	type ActionRunTrigger,
	type ActionStep,
	type ActionStepEvent,
	type ActionStepResult,
	type ActionTemplateContext,
	type RunActionBody,
	evalCondition,
	manifestRepos,
	parseStepRepo,
	renderTemplate,
} from "@yard/shared/contract";
import { canEditWorkspace, RequestError } from "@yard/shared";
import { and, asc, desc, eq, inArray, isNotNull, lt, max, or, sql } from "drizzle-orm";
import { action, actionRun, actionStepResult, chat, container, repo, user, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { SendInput } from "../chat/engine.ts";
import { notify, settle } from "../notify.ts";
import { workspaceAccess } from "../workspace-scope.ts";
import type { ActionRow, Actions, VersionRow } from "./index.ts";

export type RunRow = typeof actionRun.$inferSelect;
type StepRow = typeof actionStepResult.$inferSelect;

const TERMINAL: ActionRunStatus[] = ["succeeded", "failed", "cancelled"];
/** Longest a step's log is kept, in characters (the runner keeps the tail). */
const LOG_CAP = 256 * 1024;

export interface RunContext {
	userId: string;
	trigger: ActionRunTrigger;
	callerContainerId?: string | null;
	callerChatId?: string | null;
	parentRunId?: string | null;
	label?: string | null;
}

export const runSubject = (runId: string) => `action-run:${runId}`;

/** `INPUT_<NAME>` for each input: files as their paths, one per line. */
export function inputEnv(inputs: Record<string, unknown>): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = Array.isArray(v) ? v.map(String).join("\n") : v === undefined || v === null ? "" : String(v);
	return env;
}

/**
 * The inputs a run gets: each checked against the form (required, choices, types), defaults filled in, and file
 * inputs kept apart as paths to copy into the run. Throws `invalid_inputs` naming the input.
 */
export function checkInputs(manifest: ActionManifest, given: RunActionBody["inputs"]): { values: Record<string, unknown>; files: Record<string, string[]> } {
	const values: Record<string, unknown> = {};
	const files: Record<string, string[]> = {};
	const known = new Set(manifest.inputs.map((i) => i.name));
	for (const name of Object.keys(given)) if (!known.has(name)) throw new RequestError(400, "invalid_inputs", `This action has no input "${name}".`);
	for (const input of manifest.inputs) {
		let v: unknown = given[input.name];
		if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) v = input.default;
		if (v === undefined) {
			if (input.required) throw new RequestError(400, "invalid_inputs", `${input.label ?? input.name} is required.`);
			continue;
		}
		switch (input.type) {
			case "files": {
				const list = Array.isArray(v) ? v.map(String) : String(v).split("\n").filter(Boolean);
				for (const p of list) {
					const ext = p.split(".").pop()?.toLowerCase() ?? "";
					if (input.accept?.length && !p.endsWith("/") && !input.accept.map((a) => a.toLowerCase().replace(/^\./, "")).includes(ext)) throw new RequestError(400, "invalid_inputs", `${input.label ?? input.name} takes ${input.accept.join(", ")} files, not ${p}.`);
				}
				files[input.name] = list;
				break;
			}
			case "bool":
				values[input.name] = v === true || v === "true" || v === "yes" || v === 1;
				break;
			case "number": {
				const n = Number(v);
				if (!Number.isFinite(n)) throw new RequestError(400, "invalid_inputs", `${input.label ?? input.name} must be a number.`);
				values[input.name] = n;
				break;
			}
			case "choice":
				if (!input.options?.includes(String(v))) throw new RequestError(400, "invalid_inputs", `${input.label ?? input.name} must be one of ${input.options?.join(", ")}.`);
				values[input.name] = String(v);
				break;
			default:
				values[input.name] = String(v);
		}
	}
	return { values, files };
}

/** Whether a step is switched off for this run: listed in `skip`, or its yes/no input says no. */
export function switchedOff(step: ActionStep, inputs: Record<string, unknown>, skip: string[]): boolean {
	if (skip.includes(step.id)) return true;
	if (step.optional && step.optionalInput) return inputs[step.optionalInput] === false;
	return false;
}

/**
 * Runs of actions. The API walks a run's steps one by one: script steps run on the runner (`actions.step`),
 * approvals wait here for a person, agent steps are a turn in the action's chat, action steps start a child run.
 * A run's state is all in its rows, so a run that waited (an approval) goes on from where it stopped.
 */
export class ActionRuns {
	/** Runs this process is walking right now, so one is never walked twice at once. */
	private readonly walking = new Set<string>();
	/** Agent steps waiting for their turn to end, by queue item id. */
	private readonly agentTurns = new Map<string, (end: { ok: boolean; error: string | null }) => void>();

	constructor(
		private readonly deps: AppDeps,
		private readonly actions: Actions,
	) {}

	install(): void {
		this.deps.links.on("action.output", (_runnerId, p) => void this.onOutput(p).catch((err) => console.error(JSON.stringify({ tag: "action_output_failed", runId: p.runId, error: String(err) }))));
		this.deps.chats.turnEnded.push(async (end) => {
			const done = end.itemId ? this.agentTurns.get(end.itemId) : undefined;
			if (!done) return;
			this.agentTurns.delete(end.itemId!);
			done({ ok: end.ok, error: end.error?.message ?? (end.cancelled ? "The agent was stopped." : null) });
		});
	}

	async byId(id: string): Promise<RunRow | null> {
		const [row] = await this.deps.db.select().from(actionRun).where(eq(actionRun.id, id));
		return row ?? null;
	}

	private publish(run: Pick<RunRow, "workspaceId" | "actionId" | "id" | "status" | "waitingLabel">): void {
		this.deps.broker.publish(`ws:${run.workspaceId}`, "action.run", { type: "action.run", actionId: run.actionId, runId: run.id, status: run.status, waitingLabel: run.waitingLabel });
	}

	private async publishStep(run: RunRow, stepId: string): Promise<void> {
		const [row] = await this.deps.db.select().from(actionStepResult).where(and(eq(actionStepResult.runId, run.id), eq(actionStepResult.stepId, stepId)));
		const v = await this.actions.version(run.versionId);
		const step = v?.manifest?.steps.find((s) => s.id === stepId);
		if (row && step) this.deps.broker.publish(`ws:${run.workspaceId}`, "action.run", { type: "action.step", actionId: run.actionId, runId: run.id, step: toStepResult(row, step) });
	}

	// Starting ------------------------------------------------------------------

	/**
	 * Starts a run of `row` (its current version, or a proposed one as a preview). It is queued while the workspace
	 * already runs as many as it allows. Refuses inputs that do not fit the form and secrets that have no value.
	 */
	async start(row: ActionRow, body: RunActionBody, ctx: RunContext): Promise<RunRow> {
		const { db } = this.deps;
		const version = body.versionId ? await this.actions.version(body.versionId) : await this.actions.current(row);
		if (!version || version.actionId !== row.id) throw new RequestError(409, "no_version", "This action has no version to run yet: apply its draft first, or run the draft as a test.");
		if (version.status !== "applied" && !body.preview) throw new RequestError(409, "not_applied", "A proposed version only runs as a test (preview).");
		if (!version.manifest) throw new RequestError(409, "invalid_manifest", `action.yaml has problems: ${version.problems.join("; ")}`);
		if (row.archivedAt) throw new RequestError(409, "archived", "This action is archived.");
		const manifest = version.manifest;
		const { values, files } = checkInputs(manifest, body.inputs);
		let fromRun: RunRow | null = null;
		if (body.fromStep) {
			if (!manifest.steps.some((s) => s.id === body.fromStep)) throw new RequestError(400, "invalid_step", `There is no step "${body.fromStep}".`);
			if (body.fromRunId) {
				fromRun = await this.byId(body.fromRunId);
				if (!fromRun || fromRun.actionId !== row.id) throw new RequestError(404, "run_not_found", "There is no such run of this action.");
			}
		}
		const steps = manifest.steps.filter((s) => !switchedOff(s, values, body.skip));
		await this.actions.secrets.assertReady(row, steps);
		const inputs = { ...(fromRun ? fromRun.inputs : {}), ...values, ...Object.fromEntries(Object.entries(files)) };
		const run = await this.insertRun(row, version, { ...ctx, inputs, preview: body.preview, skip: body.skip, fromRunId: fromRun?.id ?? null, fromStep: body.fromStep ?? null, files });
		this.publish(run);
		void this.pump(row.workspaceId);
		return run;
	}

	private async insertRun(row: ActionRow, version: VersionRow, input: RunContext & { inputs: Record<string, unknown>; preview: boolean; skip: string[]; fromRunId: string | null; fromStep: string | null; files: Record<string, string[]> }): Promise<RunRow> {
		const { db } = this.deps;
		const manifest = version.manifest!;
		for (let attempt = 0; ; attempt++) {
			try {
				return await db.transaction(async (tx) => {
					const [{ n } = { n: 0 }] = await tx.select({ n: max(actionRun.number) }).from(actionRun).where(eq(actionRun.actionId, row.id));
					const [run] = await tx
						.insert(actionRun)
						.values({
							workspaceId: row.workspaceId,
							actionId: row.id,
							versionId: version.id,
							number: (n ?? 0) + 1,
							status: "queued",
							preview: input.preview,
							triggeredBy: input.trigger,
							startedBy: input.userId,
							callerContainerId: input.callerContainerId ?? null,
							callerChatId: input.callerChatId ?? null,
							parentRunId: input.parentRunId ?? null,
							fromRunId: input.fromRunId,
							fromStep: input.fromStep,
							skip: input.skip,
							label: input.label ?? labelOf(manifest, input.inputs),
							inputs: { ...input.inputs, __files: input.files },
						})
						.returning();
					await tx.insert(actionStepResult).values(manifest.steps.map((s, index) => ({ workspaceId: row.workspaceId, runId: run!.id, stepId: s.id, index, status: "pending" as const })));
					return run!;
				});
			} catch (err) {
				// Two runs started at once took the same number: the second takes the next one.
				if (attempt < 3 && /action_run_number_uniq|unique/i.test(String(err))) continue;
				throw err;
			}
		}
	}

	/** Starts queued runs while the workspace runs fewer than it allows at once. Waiting runs do not count. */
	async pump(workspaceId: string): Promise<void> {
		const { db } = this.deps;
		const settings = await this.actions.settings(workspaceId);
		const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(actionRun).where(and(eq(actionRun.workspaceId, workspaceId), eq(actionRun.status, "running")));
		let free = settings.maxParallel - n;
		if (free <= 0) return;
		const queued = await db.select().from(actionRun).where(and(eq(actionRun.workspaceId, workspaceId), eq(actionRun.status, "queued"))).orderBy(asc(actionRun.createdAt)).limit(free);
		for (const run of queued) {
			const [taken] = await db.update(actionRun).set({ status: "running", startedAt: new Date() }).where(and(eq(actionRun.id, run.id), eq(actionRun.status, "queued"))).returning();
			if (!taken) continue;
			free--;
			this.publish(taken);
			void this.walk(taken.id);
		}
	}

	// Walking -------------------------------------------------------------------

	/** Goes through the run's steps from where it stands until it ends or waits for a person. */
	async walk(runId: string): Promise<void> {
		if (this.walking.has(runId)) return;
		this.walking.add(runId);
		let workspaceId: string | null = null;
		try {
			const run = await this.byId(runId);
			if (!run || run.status !== "running") return;
			workspaceId = run.workspaceId;
			await this.walkSteps(run);
		} catch (err) {
			const message = err instanceof RequestError ? err.message : err instanceof Error ? err.message : String(err);
			await this.finish(runId, "failed", message);
		} finally {
			this.walking.delete(runId);
			if (workspaceId) void this.pump(workspaceId);
		}
	}

	private async walkSteps(start: RunRow): Promise<void> {
		const { db } = this.deps;
		const row = await this.actions.byId(start.actionId);
		const version = await this.actions.version(start.versionId);
		if (!row || !version?.manifest) throw new Error("The action or its version is gone.");
		const manifest = version.manifest;
		let run = start;
		const runnerId = run.runnerId ?? (await this.actions.runnerOf(run.workspaceId, row.runnerId));
		if (run.stepIndex === null) {
			// The run's folder: this version's files, and the file inputs copied in from where the caller has them.
			const files = (run.inputs.__files as Record<string, string[]> | undefined) ?? {};
			const { __files: _f, ...plain } = run.inputs;
			// The repositories it reads, fetched now: every run uses their newest commit at the ref.
			const wanted = await this.fetchRepos(run, manifest);
			const prepared = await this.actions.call(runnerId, "actions.prepare", { workspaceId: run.workspaceId, runId: run.id, slug: row.slug, commitSha: version.commitSha, inputs: plain, files, ...(run.fromRunId ? { fromRunId: run.fromRunId } : {}), ...(wanted.length ? { repos: wanted.map(({ slug, ref }) => ({ slug, ref })) } : {}) }, 10 * 60_000);
			const inputs = { ...plain, ...prepared.files };
			const repos = wanted.map((w) => ({ ...w, sha: prepared.repos?.find((r) => r.slug === w.slug && r.ref === w.ref)?.sha ?? "" }));
			const [prepped] = await db.update(actionRun).set({ stepIndex: 0, runnerId, inputs, repos }).where(eq(actionRun.id, run.id)).returning();
			run = prepped!;
		}
		const ctx = await this.templateContext(run!, manifest);
		const fromIndex = run!.fromStep ? manifest.steps.findIndex((s) => s.id === run!.fromStep) : 0;
		for (let i = run!.stepIndex ?? 0; i < manifest.steps.length; i++) {
			const step = manifest.steps[i]!;
			const fresh = await this.byId(run!.id);
			if (!fresh || fresh.status !== "running") return;
			await db.update(actionRun).set({ stepIndex: i }).where(eq(actionRun.id, run!.id));
			const [result] = await db.select().from(actionStepResult).where(and(eq(actionStepResult.runId, run!.id), eq(actionStepResult.stepId, step.id)));
			if (result && (result.status === "passed" || result.status === "skipped")) continue;
			if (i < fromIndex) {
				await this.setStep(run!, step.id, { status: "skipped", summary: "From the earlier run" });
				continue;
			}
			if (switchedOff(step, ctx.inputs, run!.skip)) {
				await this.setStep(run!, step.id, { status: "skipped", summary: "Switched off for this run" });
				continue;
			}
			if (step.if && !evalCondition(step.if, ctx)) {
				await this.setStep(run!, step.id, { status: "skipped", summary: `Skipped: ${renderTemplate(step.if, ctx)} is not true` });
				continue;
			}
			const outcome = await this.runStep(run!, row, step, ctx, runnerId);
			if (outcome === "wait") return;
			if (outcome === "stop") {
				for (const later of manifest.steps.slice(i + 1)) await this.setStep(run!, later.id, { status: "skipped", summary: "The workflow stopped before it" });
				break;
			}
			if (outcome === "failed") {
				for (const later of manifest.steps.slice(i + 1)) await this.setStep(run!, later.id, { status: "not_run" });
				const last = await this.byId(run!.id);
				await this.finish(run!.id, "failed", last?.error ?? `Step "${step.name}" failed.`);
				return;
			}
			const [done] = await db.select().from(actionStepResult).where(and(eq(actionStepResult.runId, run!.id), eq(actionStepResult.stepId, step.id)));
			ctx.steps![step.id] = { status: done?.status ?? "passed", outputs: (done?.outputs ?? []).map((o) => o.path), summary: done?.summary ?? null };
		}
		const patterns = manifest.outputs.map((o) => renderTemplate(o, ctx)).filter((p) => p && !p.includes(".."));
		const outputs = patterns.length ? (await this.actions.call(runnerId, "actions.outputs", { workspaceId: run!.workspaceId, patterns })).files : [];
		await db.update(actionRun).set({ outputs }).where(eq(actionRun.id, run!.id));
		await this.finish(run!.id, "succeeded", null);
	}

	/**
	 * The repositories a run reads (`repos` and the steps' `repo`), each one of the workspace's, fetched on the runner
	 * now so the run gets its newest commit. A fetch that fails (GitHub away) leaves the clone as it was: the run goes on
	 * with that and says so. A repository the workspace does not have stops the run.
	 */
	private async fetchRepos(run: RunRow, manifest: ActionManifest): Promise<{ name: string; slug: string; ref: string; error: string | null }[]> {
		const wanted = manifestRepos(manifest);
		if (!wanted.length) return [];
		const { db } = this.deps;
		const [ws] = await db.select({ id: workspace.id, orgId: workspace.orgId, runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, run.workspaceId));
		const mounted = await db.select({ repo, link: workspaceRepo }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, run.workspaceId));
		const out: { name: string; slug: string; ref: string; error: string | null }[] = [];
		const fetched = new Set<string>();
		for (const w of wanted) {
			const m = mounted.find(({ repo: r }) => [r.slug, r.fullName, r.fullName.split("/").pop()].includes(w.repo));
			if (!m) throw new RequestError(409, "repo_not_here", `This workspace has no repository ${w.repo}: add it under Repositories, or change the action's repos.`);
			if (!fetched.has(m.repo.id) && ws) {
				fetched.add(m.repo.id);
				await this.deps.repos.sync(ws, m.repo, run.startedBy).catch(() => undefined);
			}
			const [link] = await db.select().from(workspaceRepo).where(and(eq(workspaceRepo.workspaceId, run.workspaceId), eq(workspaceRepo.repoId, m.repo.id)));
			out.push({ name: w.repo, slug: m.repo.slug, ref: w.ref ?? m.link.branch ?? m.repo.defaultBranch, error: link?.status === "error" ? (link.error ?? "The last fetch failed.") : null });
		}
		return out;
	}

	/** The clone a step's `repo` names, among the run's repositories. */
	private repoSlugOf(run: RunRow, stepRepo: string): string {
		const { repo: name } = parseStepRepo(stepRepo);
		return run.repos.find((r) => r.name === name || r.slug === name)?.slug ?? name;
	}

	private async templateContext(run: RunRow, manifest: ActionManifest): Promise<ActionTemplateContext> {
		const rows = await this.deps.db.select().from(actionStepResult).where(eq(actionStepResult.runId, run.id));
		const steps: NonNullable<ActionTemplateContext["steps"]> = {};
		for (const r of rows) steps[r.stepId] = { status: r.status, outputs: r.outputs.map((o) => o.path), summary: r.summary };
		const { __files: _f, ...inputs } = run.inputs;
		for (const input of manifest.inputs) if (inputs[input.name] === undefined && input.default !== undefined) inputs[input.name] = input.default;
		return { inputs, run: { id: run.id, number: run.number }, steps };
	}

	private async setStep(run: RunRow, stepId: string, values: Partial<typeof actionStepResult.$inferInsert>): Promise<void> {
		await this.deps.db.update(actionStepResult).set(values).where(and(eq(actionStepResult.runId, run.id), eq(actionStepResult.stepId, stepId)));
		await this.publishStep(run, stepId);
	}

	/** One step. `wait`: the run waits for a person and stops being walked; `stop`: an if/else ended the workflow. */
	private async runStep(run: RunRow, row: ActionRow, step: ActionStep, ctx: ActionTemplateContext, runnerId: string): Promise<"passed" | "failed" | "wait" | "stop"> {
		const started = new Date();
		await this.setStep(run, step.id, { status: "running", startedAt: started });
		const fail = async (error: string, extra: Partial<typeof actionStepResult.$inferInsert> = {}) => {
			await this.setStep(run, step.id, { status: "failed", durationMs: Date.now() - started.getTime(), ...extra });
			await this.deps.db.update(actionRun).set({ error }).where(eq(actionRun.id, run.id));
			return "failed" as const;
		};
		switch (step.kind) {
			case "script":
			case "wait": {
				if (step.kind === "wait" && !step.run) return this.waitForPerson(run, row, step, "person", step.wait?.label ?? "a person");
				const { env, sealed, secretNames } = await this.actions.secrets.forStep(row, step);
				const result = await this.actions.call(
					runnerId,
					"actions.step",
					{ workspaceId: run.workspaceId, runId: run.id, slug: row.slug, stepId: step.id, run: renderTemplate(step.run!, ctx), env: { ...env, ...inputEnv(ctx.inputs), YARD_RUN_NUMBER: String(run.number), ...(step.repo ? { YARD_STEP_REPO: this.repoSlugOf(run, step.repo) } : {}) }, ...(Object.keys(sealed).length ? { sealedEnv: sealed } : {}), secretNames, ...(step.wait ? { wait: step.wait } : {}), timeoutMs: step.timeoutMs },
					step.timeoutMs + (step.wait?.timeoutMs ?? 0) + 120_000,
				);
				await this.actions.secrets.used(row, step);
				const outputs = step.writes.length ? (await this.actions.call(runnerId, "actions.outputs", { workspaceId: run.workspaceId, patterns: step.writes.map((w) => renderTemplate(w, ctx)).map((w) => (w.endsWith("/") ? `${w}**/*` : w)).filter((w) => !w.includes("..")) })).files : [];
				const values = { durationMs: result.durationMs, exitCode: result.exitCode, summary: result.summary, events: result.events, log: result.log.slice(-LOG_CAP), waitingLabel: null, outputs };
				await this.setRunWaiting(run, null, null);
				if (result.exitCode !== 0) return fail(result.error ?? `${step.name} failed (exit ${result.exitCode}).`, values);
				await this.setStep(run, step.id, { status: "passed", ...values });
				return "passed";
			}
			case "approval":
				return this.waitForPerson(run, row, step, "approval", "approval");
			case "notify": {
				const text = renderTemplate(step.prompt ?? step.name, ctx);
				const href = `${await this.actions.baseHref(run.workspaceId)}/${row.id}/runs/${run.id}`;
				for (const userId of await this.peopleToTell(run)) await notify(this.deps, { userId, workspaceId: run.workspaceId, kind: "done", title: `${row.title}: ${step.name}`, body: text.slice(0, 500), href });
				await this.setStep(run, step.id, { status: "passed", durationMs: Date.now() - started.getTime(), summary: text.slice(0, 300) });
				return "passed";
			}
			case "if": {
				const ok = step.if ? evalCondition(step.if, ctx) : true;
				await this.setStep(run, step.id, { status: "passed", durationMs: 0, summary: ok ? "Condition true: goes on" : "Condition false: the workflow ends here" });
				return ok ? "passed" : "stop";
			}
			case "action": {
				const child = await this.actions.byId((await this.findBySlug(run.workspaceId, step.run!))?.id ?? "");
				if (!child) return fail(`There is no action "${step.run}" in this workspace.`);
				const inputs = Object.fromEntries(Object.entries(step.with ?? {}).map(([k, v]) => [k, renderTemplate(v, ctx)]));
				let childRun: RunRow;
				try {
					childRun = await this.start(child, { inputs, skip: [], preview: run.preview }, { userId: run.startedBy ?? row.createdBy ?? "", trigger: "workflow", parentRunId: run.id, label: `from ${row.title} run ${run.number}` });
				} catch (err) {
					return fail(err instanceof Error ? err.message : String(err));
				}
				await this.setStep(run, step.id, { childRunId: childRun.id });
				const ended = await this.waitFor(childRun.id);
				const values = { durationMs: Date.now() - started.getTime(), outputs: ended.outputs, summary: `${child.title} run ${ended.number}: ${ended.status}` };
				if (ended.status !== "succeeded") return fail(ended.error ?? `${child.title} ${ended.status}.`, values);
				await this.setStep(run, step.id, { status: "passed", ...values });
				return "passed";
			}
			case "agent": {
				const done = await this.agentStep(run, row, step, ctx);
				const values = { durationMs: Date.now() - started.getTime(), summary: done.summary };
				if (!done.ok) return fail(done.error ?? "The agent step failed.", values);
				await this.setStep(run, step.id, { status: "passed", ...values });
				return "passed";
			}
		}
	}

	private async findBySlug(workspaceId: string, slug: string): Promise<ActionRow | null> {
		const [row] = await this.deps.db.select().from(action).where(and(eq(action.workspaceId, workspaceId), eq(action.slug, slug)));
		return row ?? null;
	}

	/** Polls a child run until it ends (a child may itself wait for a person for long). */
	private async waitFor(runId: string): Promise<RunRow> {
		for (;;) {
			const r = await this.byId(runId);
			if (!r) throw new Error("The called action's run is gone.");
			if (TERMINAL.includes(r.status)) return r;
			await Bun.sleep(1500);
		}
	}

	/**
	 * An agent step: one turn in the action's own chat, told the run's folder and what to do. It runs as the person who
	 * started the run, on their agent. The step passes when the turn ends without an error.
	 */
	private async agentStep(run: RunRow, row: ActionRow, step: ActionStep, ctx: ActionTemplateContext): Promise<{ ok: boolean; error: string | null; summary: string | null }> {
		const { db, chats } = this.deps;
		const chatRow = await this.actionChat(row, run.startedBy ?? row.createdBy);
		const [me] = await db.select().from(user).where(eq(user.id, run.startedBy ?? row.createdBy ?? ""));
		if (!me || !chatRow) return { ok: false, error: "Nobody to run the agent step for.", summary: null };
		const prompt = [
			`This is step "${step.name}" of run ${run.number} of the action "${row.title}" (${row.slug}).`,
			`The run's folder is ~/.yard/action-runs/${run.id}/ (inputs in inputs.json and inputs/, the action's files in action/). Shared files are under ~/files/.`,
			"",
			renderTemplate(step.prompt ?? "", ctx),
			"",
			"Write what you made into the folders the step names, and end with one line saying what you did.",
		].join("\n");
		const item = await chats.send(chatRow, me, { text: prompt });
		const end = await new Promise<{ ok: boolean; error: string | null }>((resolve) => {
			this.agentTurns.set(item.id, resolve);
			setTimeout(() => {
				if (this.agentTurns.delete(item.id)) resolve({ ok: false, error: `The agent did not finish within ${Math.round(step.timeoutMs / 60_000)} min.` });
			}, step.timeoutMs).unref?.();
		});
		const transcript = await chats.transcript(chatRow).catch(() => []);
		const last = [...transcript].reverse().find((m) => m.who !== me.name);
		return { ...end, summary: last?.text.split("\n").filter(Boolean).pop()?.slice(0, 300) ?? null };
	}

	/** The action's own chat (made the first time an agent works on it), in the workspace box. */
	async actionChat(row: ActionRow, userId: string | null): Promise<typeof chat.$inferSelect | null> {
		const { db, chats } = this.deps;
		if (row.chatId) {
			const existing = await chats.byId(row.chatId);
			if (existing && !existing.closedAt) return existing;
		}
		if (!userId) return null;
		const [made] = await db.insert(chat).values({ workspaceId: row.workspaceId, containerId: null, userId, blockTitle: `Action: ${row.title}` }).returning();
		await db.update(action).set({ chatId: made!.id }).where(eq(action.id, row.id));
		chats.announce(made!);
		return made!;
	}

	/**
	 * "Describe an action": the description goes to the action's own chat, where the agent writes the scripts, tries
	 * them on the attached files and proposes the first version on the draft branch. A person saves it.
	 */
	async buildFromDescription(row: ActionRow, userId: string, describe: string, agentId?: string, given: { context?: SendInput["context"]; contextPaths?: string[] } = {}): Promise<void> {
		const chatRow = await this.actionChat(row, userId);
		const [me] = await this.deps.db.select().from(user).where(eq(user.id, userId));
		if (!chatRow || !me) return;
		const text = [
			`Make this into the workspace action "${row.title}" (slug ${row.slug}). A starting draft is on its branch ${row.draftBranch ?? `draft/${row.slug}`}.`,
			"",
			describe,
			"",
			`1. \`yard action edit ${row.slug} ~/work/${row.slug}\`, then write action.yaml (its form, steps, outputs) and the scripts there. Mark a step that needs an agent \`kind: agent\`; everything else runs as a script.`,
			"   A repository the action works with (one given as context, or one the description names) goes in `repos:` (`- { repo: <name>, ref: <branch> }`): every run fetches it first and gets its newest commit at `$YARD_REPO_<NAME>`; a step can name one with `repo: <name>` to get it as `$YARD_REPO`. Never copy a repository's files into the action.",
			`2. Propose it: \`yard action propose ${row.slug} ~/work/${row.slug} --summary "First version"\`, and try it on the files given above: \`yard action run ${row.slug} --version <acv_…> --param … --file …\`. Fix and propose again until it works.`,
			"3. Say what it does and what the test run made, and ask whether it should run on its own (a schedule, files added to a folder, a tag) or only by hand. A person saves it on the action's page.",
		].join("\n");
		await this.deps.chats.send(chatRow, me, { text, ...(agentId ? { agentId } : {}), ...(given.context?.length ? { context: given.context } : {}), ...(given.contextPaths?.length ? { contextPaths: given.contextPaths } : {}) });
	}

	/** The run stops here until a person approves (or, for a wait without a script, says it is done). */
	private async waitForPerson(run: RunRow, row: ActionRow, step: ActionStep, kind: "approval" | "person", label: string): Promise<"wait"> {
		await this.setStep(run, step.id, { status: "waiting", waitingLabel: label === "approval" ? "approval" : label });
		const [updated] = await this.deps.db.update(actionRun).set({ status: "waiting", waitingFor: kind, waitingLabel: label === "approval" ? `approval: ${step.name}` : label }).where(eq(actionRun.id, run.id)).returning();
		this.publish(updated!);
		const href = `${await this.actions.baseHref(run.workspaceId)}/${row.id}/runs/${run.id}`;
		const people = kind === "approval" ? await this.approversOf(run, step) : await this.peopleToTell(run);
		for (const userId of people)
			await notify(this.deps, { userId, workspaceId: run.workspaceId, kind: "needs_input", title: kind === "approval" ? `${row.title} waits for your approval` : `${row.title} is waiting for ${label}`, body: `Run ${run.number}, step "${step.name}".`, href, subject: runSubject(run.id) });
		return "wait";
	}

	private async setRunWaiting(run: RunRow, kind: "person" | null, label: string | null): Promise<void> {
		const [updated] = await this.deps.db
			.update(actionRun)
			.set({ status: "running", waitingFor: kind, waitingLabel: label })
			.where(and(eq(actionRun.id, run.id), or(eq(actionRun.status, "running"), eq(actionRun.status, "waiting"))))
			.returning();
		if (updated) this.publish(updated);
	}

	/** Who is told when a run waits: the workspace's chosen people, else whoever started it. */
	private async peopleToTell(run: RunRow): Promise<string[]> {
		const settings = await this.actions.settings(run.workspaceId);
		const people = settings.notifyUserIds.length ? settings.notifyUserIds : run.startedBy ? [run.startedBy] : [];
		return [...new Set(people)];
	}

	/** The step's approvers; `members` (or none named) is everyone who may edit the workspace, so the starter and the notify list are told. */
	private async approversOf(run: RunRow, step: ActionStep): Promise<string[]> {
		const named = step.approvers.filter((a) => a !== "members");
		return named.length ? named : this.peopleToTell(run);
	}

	/** Whether `userId` may approve the step a run waits at. */
	async canApprove(run: RunRow, userId: string): Promise<boolean> {
		if (run.status !== "waiting" || run.waitingFor !== "approval") return false;
		const version = await this.actions.version(run.versionId);
		const step = version?.manifest?.steps[run.stepIndex ?? -1];
		if (!step) return false;
		const named = step.approvers.filter((a) => a !== "members");
		if (named.length) return named.includes(userId);
		const access = await workspaceAccess(this.deps.db, userId, run.workspaceId);
		return !!access && canEditWorkspace(access.role);
	}

	/** A person approved (or, for a wait in Yard, confirmed) the step the run waits at: it goes on. */
	async approve(run: RunRow, userId: string): Promise<RunRow> {
		if (run.status !== "waiting") throw new RequestError(409, "not_waiting", "This run is not waiting for anyone.");
		if (run.waitingFor === "approval" && !(await this.canApprove(run, userId))) throw new RequestError(403, "not_an_approver", "You are not one of the people who approve this step.");
		const version = await this.actions.version(run.versionId);
		const step = version?.manifest?.steps[run.stepIndex ?? -1];
		if (!step) throw new RequestError(409, "not_waiting", "This run is not waiting at a step.");
		await this.deps.db.update(actionStepResult).set({ status: "passed", approvedBy: userId, waitingLabel: null }).where(and(eq(actionStepResult.runId, run.id), eq(actionStepResult.stepId, step.id)));
		const [updated] = await this.deps.db
			.update(actionRun)
			.set({ status: "running", waitingFor: null, waitingLabel: null, stepIndex: (run.stepIndex ?? 0) + 1 })
			.where(and(eq(actionRun.id, run.id), eq(actionRun.status, "waiting")))
			.returning();
		if (!updated) throw new RequestError(409, "not_waiting", "This run is not waiting for anyone.");
		await settle(this.deps, runSubject(run.id));
		await this.publishStep(updated, step.id);
		this.publish(updated);
		void this.walk(updated.id);
		return updated;
	}

	async cancel(run: RunRow): Promise<void> {
		if (TERMINAL.includes(run.status)) return;
		if (run.runnerId && this.deps.links.isOnline(run.runnerId)) await this.actions.call(run.runnerId, "actions.cancel", { workspaceId: run.workspaceId, runId: run.id }).catch(() => undefined);
		await this.finish(run.id, "cancelled", "Cancelled.");
	}

	private async finish(runId: string, status: "succeeded" | "failed" | "cancelled", error: string | null): Promise<void> {
		const { db } = this.deps;
		const [run] = await db
			.update(actionRun)
			.set({ status, error, finishedAt: new Date(), waitingFor: null, waitingLabel: null })
			.where(and(eq(actionRun.id, runId), inArray(actionRun.status, ["queued", "running", "waiting"])))
			.returning();
		if (!run) return;
		await db.update(actionStepResult).set({ status: "not_run", waitingLabel: null }).where(and(eq(actionStepResult.runId, runId), inArray(actionStepResult.status, ["pending", "running", "waiting"])));
		await settle(this.deps, runSubject(runId));
		this.publish(run);
		if (status === "failed" && !run.preview) void this.diagnose(run, { auto: true }).catch(() => undefined);
		void this.pump(run.workspaceId);
	}

	/**
	 * The agent reads a failed run (the failing step's log) in the action's chat and says what went wrong; the reply is
	 * kept as the run's diagnosis. Automatic after a failure when agents may change actions here.
	 */
	async diagnose(run: RunRow, opts: { auto?: boolean; userId?: string } = {}): Promise<void> {
		const settings = await this.actions.settings(run.workspaceId);
		if (opts.auto && !settings.agentsMayEdit) return;
		const row = await this.actions.byId(run.actionId);
		if (!row) return;
		const userId = opts.userId ?? run.startedBy ?? row.createdBy;
		const chatRow = await this.actionChat(row, userId);
		const [me] = await this.deps.db.select().from(user).where(eq(user.id, userId ?? ""));
		if (!chatRow || !me) return;
		const [failed] = await this.deps.db.select().from(actionStepResult).where(and(eq(actionStepResult.runId, run.id), eq(actionStepResult.status, "failed")));
		const text = [
			`Run ${run.number} of the action "${row.title}" (${row.slug}) failed${failed ? ` at step "${failed.stepId}"` : ""}: ${run.error ?? ""}`,
			failed?.log ? `The end of its log:\n\n\`\`\`\n${failed.log.slice(-6000)}\n\`\`\`` : "",
			`The action's files are in ~/actions/${row.slug}/; the run's folder is ~/.yard/action-runs/${run.id}/.`,
			"Say in two or three sentences what went wrong and what would fix it. Do not change anything yet.",
		].join("\n\n");
		const item = await this.deps.chats.send(chatRow, me, { text });
		const end = await new Promise<{ ok: boolean }>((resolve) => {
			this.agentTurns.set(item.id, resolve);
			setTimeout(() => this.agentTurns.delete(item.id) && resolve({ ok: false }), 15 * 60_000).unref?.();
		});
		if (!end.ok) return;
		const transcript = await this.deps.chats.transcript(chatRow).catch(() => []);
		const last = [...transcript].reverse().find((m) => m.who !== me.name);
		if (!last) return;
		await this.deps.db.update(actionRun).set({ diagnosis: { text: last.text.slice(0, 4000), agent: last.who, at: new Date().toISOString(), versionId: null } }).where(eq(actionRun.id, run.id));
		this.publish(run);
	}

	/** A running step started or stopped waiting for a person, or said something for its card. */
	private async onOutput(p: { workspaceId: string; runId: string; stepId: string; waiting: boolean; label: string | null; event: ActionStepEvent | null }): Promise<void> {
		const run = await this.byId(p.runId);
		if (!run || run.workspaceId !== p.workspaceId || TERMINAL.includes(run.status)) return;
		const [step] = await this.deps.db.select().from(actionStepResult).where(and(eq(actionStepResult.runId, run.id), eq(actionStepResult.stepId, p.stepId)));
		if (!step) return;
		const events = p.event ? [...step.events, p.event].slice(-50) : step.events;
		await this.setStep(run, p.stepId, { status: p.waiting ? "waiting" : "running", waitingLabel: p.waiting ? p.label : null, events });
		if (p.waiting && run.waitingFor !== "person") {
			const [updated] = await this.deps.db.update(actionRun).set({ status: "waiting", waitingFor: "person", waitingLabel: p.label }).where(eq(actionRun.id, run.id)).returning();
			this.publish(updated!);
			const row = await this.actions.byId(run.actionId);
			const href = `${await this.actions.baseHref(run.workspaceId)}/${run.actionId}/runs/${run.id}`;
			for (const userId of await this.peopleToTell(run))
				await notify(this.deps, { userId, workspaceId: run.workspaceId, kind: "needs_input", title: `${row?.title ?? "An action"} is waiting for ${p.label ?? "you"}`, body: `Run ${run.number}: confirm it (${p.label}) and the run goes on.`, href, subject: runSubject(run.id) });
		} else if (!p.waiting && run.status === "waiting" && run.waitingFor === "person") {
			await this.setRunWaiting(run, null, null);
			await settle(this.deps, runSubject(run.id));
		}
	}

	// Reading -------------------------------------------------------------------

	async list(workspaceId: string, filter: "all" | "waiting" | "failed" | "agents" | "mine", userId: string, opts: { actionId?: string; limit?: number } = {}): Promise<ActionRunSummary[]> {
		const where = [eq(actionRun.workspaceId, workspaceId)];
		if (opts.actionId) where.push(eq(actionRun.actionId, opts.actionId));
		if (filter === "waiting") where.push(eq(actionRun.status, "waiting"));
		if (filter === "failed") where.push(eq(actionRun.status, "failed"));
		if (filter === "agents") where.push(eq(actionRun.triggeredBy, "agent"));
		if (filter === "mine") where.push(and(eq(actionRun.startedBy, userId), sql`${actionRun.triggeredBy} <> 'agent'`)!);
		const rows = await this.deps.db
			.select()
			.from(actionRun)
			.where(and(...where))
			.orderBy(desc(actionRun.createdAt))
			.limit(opts.limit ?? 100);
		return this.summaries(rows);
	}

	async summaries(rows: RunRow[]): Promise<ActionRunSummary[]> {
		if (!rows.length) return [];
		const { db } = this.deps;
		const actionIds = [...new Set(rows.map((r) => r.actionId))];
		const actions = new Map((await db.select().from(action).where(inArray(action.id, actionIds))).map((a) => [a.id, a]));
		const versionIds = [...new Set(rows.map((r) => r.versionId))];
		const versions = new Map((await Promise.all(versionIds.map((id) => this.actions.version(id)))).filter((v): v is VersionRow => !!v).map((v) => [v.id, v]));
		const userIds = [...new Set(rows.map((r) => r.startedBy).filter((x): x is string => !!x))];
		const names = new Map(userIds.length ? (await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, userIds))).map((u) => [u.id, u.name]) : []);
		const ctrIds = [...new Set(rows.map((r) => r.callerContainerId).filter((x): x is string => !!x))];
		const ctrs = new Map(ctrIds.length ? (await db.select({ id: container.id, title: container.title, slug: container.slug }).from(container).where(inArray(container.id, ctrIds))).map((c) => [c.id, c.title ?? c.slug]) : []);
		const chatIds = [...new Set(rows.map((r) => r.callerChatId).filter((x): x is string => !!x))];
		const chats = new Map(chatIds.length ? (await db.select({ id: chat.id, title: chat.blockTitle }).from(chat).where(inArray(chat.id, chatIds))).map((c) => [c.id, c.title ?? "a chat"]) : []);
		return rows.map((r) => {
			const a = actions.get(r.actionId);
			const v = versions.get(r.versionId);
			const caller = r.callerContainerId ? { kind: "project" as const, id: r.callerContainerId, title: ctrs.get(r.callerContainerId) ?? "a project" } : r.callerChatId ? { kind: "chat" as const, id: r.callerChatId, title: chats.get(r.callerChatId) ?? "a chat" } : null;
			return {
				id: r.id,
				actionId: r.actionId,
				actionTitle: a?.title ?? "",
				actionSlug: a?.slug ?? "",
				versionNumber: v?.number ?? null,
				number: r.number,
				status: r.status,
				waitingFor: r.waitingFor,
				waitingLabel: r.waitingLabel,
				stepIndex: r.stepIndex,
				stepCount: v?.manifest?.steps.length ?? 0,
				preview: r.preview,
				triggeredBy: r.triggeredBy,
				startedBy: r.startedBy,
				startedByName: r.startedBy ? (names.get(r.startedBy) ?? null) : null,
				caller,
				parentRunId: r.parentRunId,
				label: r.label,
				outputs: r.outputs,
				error: r.error,
				createdAt: r.createdAt.toISOString(),
				startedAt: r.startedAt?.toISOString() ?? null,
				finishedAt: r.finishedAt?.toISOString() ?? null,
			};
		});
	}

	async detail(run: RunRow, userId: string): Promise<ActionRunDetail> {
		const [summary] = await this.summaries([run]);
		const version = await this.actions.version(run.versionId);
		const rows = await this.deps.db.select().from(actionStepResult).where(eq(actionStepResult.runId, run.id)).orderBy(asc(actionStepResult.index));
		const steps = (version?.manifest?.steps ?? []).map((s) => {
			const r = rows.find((x) => x.stepId === s.id);
			return toStepResult(r ?? null, s);
		});
		const { __files: _f, ...inputs } = run.inputs;
		return { ...summary!, inputs, steps, diagnosis: run.diagnosis ?? null, repos: run.repos.map(({ slug, ref, sha, error }) => ({ slug, ref, sha, error })), runnerId: run.runnerId, canApprove: await this.canApprove(run, userId) };
	}

	async log(run: RunRow, stepId: string): Promise<{ stepId: string; text: string; truncated: boolean }> {
		const [r] = await this.deps.db.select({ log: actionStepResult.log }).from(actionStepResult).where(and(eq(actionStepResult.runId, run.id), eq(actionStepResult.stepId, stepId)));
		const text = r?.log ?? "";
		return { stepId, text, truncated: text.length >= LOG_CAP };
	}

	/** Runs in flight whose process walked them is gone (an API restart): they go on from their step. */
	async resumeOrphans(): Promise<void> {
		const rows = await this.deps.db.select().from(actionRun).where(and(eq(actionRun.status, "running"), isNotNull(actionRun.stepIndex), lt(actionRun.startedAt, new Date(Date.now() - 60_000))));
		for (const r of rows) if (!this.walking.has(r.id)) void this.walk(r.id);
	}
}

function toStepResult(row: StepRow | null, step: ActionStep): ActionStepResult {
	return {
		stepId: step.id,
		name: step.name,
		kind: step.kind,
		status: row?.status ?? "pending",
		startedAt: row?.startedAt?.toISOString() ?? null,
		durationMs: row?.durationMs ?? null,
		exitCode: row?.exitCode ?? null,
		summary: row?.summary ?? null,
		events: row?.events ?? [],
		waitingLabel: row?.waitingLabel ?? null,
		approvedBy: row?.approvedBy ?? null,
		childRunId: row?.childRunId ?? null,
		outputs: row?.outputs ?? [],
	};
}

/** A short label for a run from its inputs: `tag v0.9.3`, a name, a version. */
function labelOf(manifest: ActionManifest, inputs: Record<string, unknown>): string | null {
	for (const key of ["version", "tag", "name", "title"]) {
		const v = inputs[key];
		if (typeof v === "string" && v) return v.slice(0, 80);
	}
	const first = manifest.inputs.find((i) => i.type === "text" && typeof inputs[i.name] === "string");
	return first ? String(inputs[first.name]).slice(0, 80) : null;
}
