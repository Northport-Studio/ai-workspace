/**
 * The "Checks" list of the Monitors page: what each row says (its kind, its one line, where it came from, how it
 * does), what a failing flow unfolds to, "Run with" (the listed flows run once with another environment, and the
 * list shows those results until it is switched back), which environment the editor at the right shows, and
 * "Investigate". The lists themselves come from the workspace's monitors store.
 */
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { CronMonitor, Flow, FlowListItem, FlowRunDetail, FlowStep, MonitorEnvironment, MonitorSource, StepResult } from "@yard/shared/contract";
import type { EnvVarItem, IconName, StatusTone } from "@yard/shared/ui";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { looksSecret } from "@yard/web/lib/monitors/draft-text.ts";
import type { HistoryBar } from "@yard/shared/ui";
import { plural } from "@yard/shared";
import { barTone, cronStatus, durationText, flowStatus, runStatus, schedulePhrase, shortDateTime, type StatusWord } from "@yard/web/lib/monitors/format.ts";
import type { WorkspaceMonitors } from "@yard/web/lib/monitors/store.svelte.ts";

/** Where a check came from, as its row says it. */
export interface CheckSource {
	icon: IconName;
	label: string;
	mono?: boolean;
	title?: string;
}

/** One line of a failing flow's steps. */
export interface CheckStep {
	number: number;
	method: string;
	target: string;
	status: { label: string; tone: StatusTone };
}

const fileName = (path: string): string => path.split("/").pop() || path;
const repoName = (source: Pick<MonitorSource, "repo" | "repoFullName">): string => source.repoFullName.split("/").pop() || source.repo;
/** A file that describes an API or holds requests: a check written from it names the file, not its repository. */
const isDocument = (path: string): boolean => /\.(json|ya?ml|http|har)$/i.test(path);

/**
 * Where a check came from, from its linked files: one document (an OpenAPI file, a collection) by its name, anything
 * else by its repository ("2 repositories" for several); with no linked file it was written by hand.
 */
export function checkSource(sources: readonly Pick<MonitorSource, "path" | "repo" | "repoFullName">[]): CheckSource {
	const first = sources[0];
	if (!first) return { icon: "pencil", label: "Written by hand" };
	if (sources.length === 1 && isDocument(first.path)) return { icon: "file-text", label: fileName(first.path), mono: true, title: `${first.path} in ${first.repoFullName}` };
	const repos = [...new Set(sources.map((source) => source.repoFullName))];
	const files = `${sources.slice(0, 3).map((source) => source.path).join(", ")}${sources.length > 3 ? ` and ${sources.length - 3} more` : ""}`;
	return repos.length === 1 ? { icon: "book-marked", label: repoName(first), title: `${files} in ${first.repoFullName}` } : { icon: "book-marked", label: `${repos.length} repositories`, title: repos.join(", ") };
}

/** What the drafts were written from, for the one line that announces them: a file's name (`mono`), a repository's, "2 repositories", or nothing known. */
export function draftsSource(drafts: readonly { sources: readonly Pick<MonitorSource, "path" | "repo" | "repoFullName">[] }[]): { label: string; mono: boolean } | null {
	const all = drafts.flatMap((draft) => draft.sources);
	const first = all[0];
	if (!first) return null;
	const paths = new Set(all.map((source) => `${source.repoFullName}:${source.path}`));
	if (paths.size === 1 && isDocument(first.path)) return { label: fileName(first.path), mono: true };
	const repos = new Set(all.map((source) => source.repoFullName));
	return repos.size === 1 ? { label: repoName(first), mono: false } : { label: `${repos.size} repositories`, mono: false };
}

/** A flow of one GET is a health check; there is no type of its own. Until its step is read, one step counts as one. */
export function checkKind(flow: Pick<FlowListItem, "stepCount">, step: Pick<FlowStep, "method"> | undefined): "Health check" | "API flow" {
	return flow.stepCount === 1 && (!step || step.method === "GET") ? "Health check" : "API flow";
}

/** A flow's one line: its request when it has one step, else how many steps; then its schedule. */
export function flowLine(flow: Pick<FlowListItem, "stepCount" | "schedule">, step: Pick<FlowStep, "method" | "url"> | undefined): string {
	// The environment's host is the same for every check: the path says what it asks.
	const what = flow.stepCount === 1 && step ? `${step.method} ${step.url.replace(/^\{\{\s*env\.[A-Za-z0-9_]+\s*\}\}(?=\/)/, "").replace(/^https?:\/\//, "")}` : plural(flow.stepCount, "step");
	return `${what}, ${schedulePhrase(flow.schedule)}`;
}

/** A flow's last runs for its row, oldest first. */
export const flowRuns = (flow: Pick<FlowListItem, "recent">): HistoryBar[] => (flow.recent ?? []).slice(-10).map((run) => ({ tone: barTone(run.status), label: `${runStatus(run.status).label}, ${durationText(run.responseTimeMs)}` }));

/** A cron monitor's last executions for its row, oldest first. */
export const cronRuns = (monitor: Pick<CronMonitor, "recent">): HistoryBar[] =>
	// A list from an older API has no executions.
	[...(monitor.recent ?? [])]
		.sort((a, b) => (a.startedAt ?? "").localeCompare(b.startedAt ?? ""))
		.slice(-10)
		.map((run) => ({ tone: barTone(run.status), label: `${run.status.charAt(0).toUpperCase()}${run.status.slice(1)}${run.durationMs !== null ? `, ${durationText(run.durationMs)}` : ""}` }));

/** What a cron monitor's row says it last heard: "Pinged 03:02". */
export const cronResult = (monitor: Pick<CronMonitor, "lastPingAt">, now = Date.now()): { label: string } => ({ label: monitor.lastPingAt ? `Pinged ${sinceText(monitor.lastPingAt, now)}` : "No ping yet" });

/** A cron monitor's one line. */
export const cronCheckLine = (monitor: Pick<CronMonitor, "schedule">): string => `Expects a ping ${schedulePhrase(monitor.schedule)}`;

const short = (text: string, max = 48): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** What one step answered, in a few words: "200, token kept", "Expected 201, got 500", "Not run". */
export function stepAnswer(result: StepResult | undefined, step?: Pick<FlowStep, "captures">): { label: string; tone: StatusTone } {
	if (!result || (result.status === "skipped" && result.skipReason !== "condition")) return { label: "Not run", tone: "neutral" };
	if (result.status === "skipped") return { label: "Skipped", tone: "neutral" };
	if (result.status === "passed") {
		const kept = (step?.captures ?? []).map((capture) => capture.name);
		return { label: [result.statusCode === null ? "Passed" : String(result.statusCode), kept.length ? `${kept.join(", ")} kept` : ""].filter(Boolean).join(", "), tone: "ok" };
	}
	if (result.status === "timeout") return { label: "Timed out", tone: "danger" };
	const failed = result.assertionResults.find((assertion) => !assertion.passed);
	if (failed?.type === "status_code") return { label: `Expected ${String(failed.expected)}, got ${String(failed.actual ?? result.statusCode ?? "no answer")}`, tone: "danger" };
	if (failed?.type === "response_time") return { label: `Slower than ${String(failed.expected)} ms`, tone: "danger" };
	if (failed) return { label: short(`Check failed: ${failed.target ?? failed.type.replace(/_/g, " ")}`), tone: "danger" };
	return { label: short(result.error || (result.statusCode ? `Got ${result.statusCode}` : "Failed")), tone: "danger" };
}

/** A failing flow's steps with what each answered in a run: the flow's own steps when they are known (so one that never ran is listed too), else the results. */
export function checkSteps(steps: readonly FlowStep[] | undefined, results: readonly StepResult[]): CheckStep[] {
	if (steps?.length) {
		return steps.map((step, index) => ({ number: index + 1, method: step.method, target: step.url, status: stepAnswer(results.find((result) => (result.stepId ? result.stepId === step.id : result.index === index)), step) }));
	}
	return results.map((result) => ({ number: result.index + 1, method: result.method, target: result.url, status: stepAnswer(result) }));
}

/** "09:42" for today, "9 Oct, 14:05" before. */
export function sinceText(iso: string, now = Date.now()): string {
	const at = new Date(iso);
	return at.toDateString() === new Date(now).toDateString() ? at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false }) : shortDateTime(iso);
}

/** "Failing since 09:42, 3 runs." */
export function failingLine(flow: Pick<FlowListItem, "failingSince" | "failStreak">, now = Date.now()): string {
	const runs = flow.failStreak > 0 ? plural(flow.failStreak, "run") : "";
	if (!flow.failingSince) return runs ? `Failing for ${runs}.` : "Failing.";
	return `Failing since ${sinceText(flow.failingSince, now)}${runs ? `, ${runs}` : ""}.`;
}

const failingCron = (monitor: CronMonitor) => monitor.active && (monitor.status === "late" || monitor.status === "failed" || monitor.status === "stuck");

/** How one row of the list does, and what it unfolds to. */
export interface CheckState {
	status: StatusWord;
	/** The state without its detail, for a test: "Failing". */
	key: string;
	failing: boolean;
	/** The run the steps under the row are of. */
	run: { id: string; failedStep: number | null } | null;
}

interface Deps {
	toast: (text: string, tone?: "error") => void;
	/** An investigation was made: its tab is opened. */
	onInvestigation?: (made: { sheetId: string; docId: string | null }) => void | Promise<void>;
}

/** What "Investigate" asks about a failing flow. */
export const investigateQuestion = (flow: Pick<FlowListItem, "name" | "lastRun">): string => {
	const step = flow.lastRun?.failedStep ?? null;
	return `Why does the check "${flow.name}" fail${step === null ? "" : ` at step ${step + 1}`}?`;
};

export class ChecksState {
	/** "Run with": the environment the listed flows were run with; null: each flow's own, as stored. */
	runWithId = $state<string | null>(null);
	/** What the try-out runs answered, by flow id: the run, or why there is none. */
	readonly tryOuts = new SvelteMap<string, FlowRunDetail | { error: string }>();
	/** Flows whose try-out is under way or waits its turn. */
	readonly trying = new SvelteSet<string>();
	/** Failing rows the person folded, and (while "Run with" shows another environment) the rows unfolded. */
	readonly toggled = new SvelteSet<string>();
	/** The environment the editor shows; null: the default one, else the first. */
	environmentId = $state<string | null>(null);
	/** The flow an investigation is being made for. */
	investigating = $state<string | null>(null);
	#round = 0;

	constructor(
		readonly store: WorkspaceMonitors,
		private readonly deps: Deps,
	) {}

	// ── What is listed ──────────────────────────────────────────────────

	/** Turned on, and not a project's own. A paused one is still listed, with "Paused". */
	get flows(): FlowListItem[] {
		return this.store.flows.filter((flow) => flow.liveAt && !flow.containerId);
	}

	get crons(): CronMonitor[] {
		return this.store.cron.filter((monitor) => monitor.liveAt && !monitor.containerId);
	}

	/** The environments flows can run in: a draft is on its board until it is turned on. */
	get environments(): MonitorEnvironment[] {
		return this.store.environments.filter((env) => env.liveAt && !env.containerId);
	}

	get environment(): MonitorEnvironment | null {
		const all = this.environments;
		return all.find((env) => env.id === this.environmentId) ?? all.find((env) => env.isDefault) ?? all[0] ?? null;
	}

	/** The environment a flow runs in: its stored one, else the default. */
	ownEnvironment(flow: Pick<FlowListItem, "environmentId">): MonitorEnvironment | null {
		return this.store.environment(flow.environmentId) ?? this.store.environments.find((env) => env.isDefault) ?? null;
	}

	failingFlow = (flow: FlowListItem): boolean => flowStatus(flow).tone === "danger";
	failingCron = failingCron;

	get failing(): number {
		return this.flows.filter(this.failingFlow).length + this.crons.filter(failingCron).length;
	}

	get passing(): number {
		return this.flows.filter((flow) => flowStatus(flow).tone === "ok").length + this.crons.filter((monitor) => monitor.active && monitor.status === "healthy").length;
	}

	/** The one step of a one-step flow, once its flow was read whole. */
	step(flow: FlowListItem): FlowStep | undefined {
		return flow.stepCount === 1 ? this.store.details.get(flow.id)?.steps[0] : undefined;
	}

	/**
	 * The flows this list has to read whole: a one-step flow for its request, a failing one for its steps. As one
	 * string, so an effect that follows them runs again only when the set changes.
	 */
	get followKey(): string {
		return this.flows
			.filter((flow) => flow.stepCount === 1 || this.failingFlow(flow))
			.map((flow) => flow.id)
			.join(",");
	}

	/** Follows those flows in the store until the returned function is called (what an `$effect` returns). */
	follow(key: string): () => void {
		const releases = key ? key.split(",").map((id) => this.store.useFlow(id)) : [];
		return () => releases.forEach((release) => release());
	}

	// ── How a row does ─────────────────────────────────────────────────

	flowState(flow: FlowListItem): CheckState {
		if (this.runWithId) {
			const tried = this.tryOuts.get(flow.id);
			if (this.trying.has(flow.id)) return { status: { label: "Running", tone: "info" }, key: "Running", failing: false, run: null };
			if (!tried) return { status: { label: "Not run", tone: "neutral" }, key: "Not run", failing: false, run: null };
			if ("error" in tried) return { status: { label: "Did not run", tone: "warn" }, key: "Did not run", failing: false, run: null };
			if (tried.status === "passed") return { status: { label: "Passing", tone: "ok" }, key: "Passing", failing: false, run: tried };
			if (tried.status === "inconclusive") return { status: { label: "Inconclusive", tone: "warn" }, key: "Inconclusive", failing: false, run: tried };
			return { status: { label: tried.failedStep === null ? "Failing" : `Failing at step ${tried.failedStep + 1}`, tone: "danger" }, key: "Failing", failing: true, run: tried };
		}
		const status = flowStatus(flow, this.store.live.has(flow.id));
		const failing = status.tone === "danger";
		const step = failing ? (flow.lastRun?.failedStep ?? null) : null;
		return { status: step === null ? status : { label: `Failing at step ${step + 1}`, tone: "danger" }, key: status.label, failing, run: failing && flow.lastRun ? flow.lastRun : null };
	}

	/** A cron monitor that reports on time passes, as the page's first sentence counts it. */
	cronState(monitor: CronMonitor): { status: StatusWord; key: string } {
		const status = cronStatus(monitor.active ? monitor.status : "paused");
		return { status: status.label === "Healthy" ? { label: "Passing", tone: "ok" } : status, key: status.label };
	}

	/** A failing row says why on its own line; its steps unfold when the person asks. */
	isOpen(flowId: string): boolean {
		return this.toggled.has(flowId);
	}

	/** What the row's last run said: why it fails ("Step 3: expected 201, got 500") or how it passed ("200 in 84 ms"). */
	flowResult(flow: FlowListItem): { label: string; tone?: StatusTone } | null {
		const problem = this.tryOutError(flow.id);
		if (problem) return { label: problem, tone: "warn" };
		const state = this.flowState(flow);
		if (state.failing) {
			const failed = this.steps(flow)?.find((step) => step.status.tone === "danger");
			const at = state.run?.failedStep ?? null;
			if (failed) return { label: `Step ${failed.number}: ${failed.status.label.charAt(0).toLowerCase()}${failed.status.label.slice(1)}`, tone: "danger" };
			return { label: at === null ? "The last run failed" : `Step ${at + 1} failed`, tone: "danger" };
		}
		if (this.runWithId || !flow.lastRun || flow.lastRun.status !== "passed") return null;
		const only = flow.stepCount === 1 ? this.store.lastSteps.get(flow.id)?.[0] : undefined;
		if (only?.statusCode && only.responseTimeMs !== null) return { label: `${only.statusCode} in ${durationText(only.responseTimeMs)}` };
		return { label: `Passed in ${durationText(flow.lastRun.durationMs)}` };
	}

	toggle(flowId: string): void {
		if (!this.toggled.delete(flowId)) this.toggled.add(flowId);
	}

	/** The steps under a failing row, with what each answered in the run the row is about. Null while they are being read. */
	steps(flow: FlowListItem): CheckStep[] | null {
		const detail: Flow | null | undefined = this.store.details.get(flow.id);
		const tried = this.runWithId ? this.tryOuts.get(flow.id) : undefined;
		const results = tried && !("error" in tried) ? tried.steps : this.runWithId ? undefined : this.store.lastSteps.get(flow.id);
		if (!results || (!detail && !results.length)) return null;
		return checkSteps(detail?.steps, results);
	}

	// ── Run with ────────────────────────────────────────────────────────

	/** The environment every listed flow runs in when they all share one: the resting choice of "Run with". */
	get sharedEnvironment(): MonitorEnvironment | null {
		const own = new Set(this.flows.map((flow) => this.ownEnvironment(flow)?.id ?? ""));
		return own.size === 1 ? (this.environments.find((env) => env.id === [...own][0]) ?? null) : null;
	}

	/** "Run with": the stored environments first (named when the flows share one), then every other environment. */
	get runWithOptions(): { value: string; label: string; hint?: string }[] {
		const shared = this.sharedEnvironment;
		return [{ value: "", label: shared ? shared.name : "Each check's own", hint: "As stored" }, ...this.environments.filter((env) => env.id !== shared?.id).map((env) => ({ value: env.id, label: env.name }))];
	}

	/**
	 * Runs the flows given once with an environment and keeps what they answered for the list; `null` goes back to
	 * what the flows' own runs say. Nothing about a flow is changed: the API records each as a try-out.
	 */
	async runWith(environmentId: string | null, flows: readonly FlowListItem[]): Promise<void> {
		const round = ++this.#round;
		this.tryOuts.clear();
		this.trying.clear();
		this.toggled.clear();
		this.runWithId = environmentId;
		if (!environmentId) {
			// What the flows' own runs say may have moved on meanwhile.
			void this.store.load("flows");
			return;
		}
		const queue = flows.filter((flow) => flow.stepCount > 0);
		for (const flow of queue) this.trying.add(flow.id);
		const next = async (): Promise<void> => {
			for (let flow = queue.shift(); flow; flow = queue.shift()) {
				let outcome: FlowRunDetail | { error: string };
				try {
					outcome = await this.store.runFlow(flow.id, environmentId);
				} catch (err) {
					outcome = { error: (err as Error).message || "It could not run." };
				}
				if (round !== this.#round) return;
				this.tryOuts.set(flow.id, outcome);
				this.trying.delete(flow.id);
			}
		};
		await Promise.all([next(), next(), next()]);
		if (round !== this.#round) return;
		const runs = [...this.tryOuts.values()];
		const failed = runs.filter((run) => !("error" in run) && run.status !== "passed" && run.status !== "inconclusive").length;
		const unknown = runs.length - failed - runs.filter((run) => !("error" in run) && run.status === "passed").length;
		const name = this.store.environment(environmentId)?.name ?? "that environment";
		if (!runs.length) this.deps.toast("There is no check with steps to run.");
		else this.deps.toast(`Ran ${plural(runs.length, "check")} with ${name}: ${[`${runs.length - failed - unknown} passing`, failed ? `${failed} failing` : "", unknown ? `${unknown} without a result` : ""].filter(Boolean).join(", ")}.`, failed ? "error" : undefined);
	}

	/** Why a flow's try-out has no run, for its row. */
	tryOutError(flowId: string): string | null {
		const tried = this.runWithId ? this.tryOuts.get(flowId) : undefined;
		return tried && "error" in tried ? tried.error : null;
	}

	// ── Investigate ─────────────────────────────────────────────────────

	/** "Investigate" on a failing flow: an investigation that asks why it fails, with the flow (its steps and its last failing run) as context. Its tab opens. */
	async investigate(flow: FlowListItem): Promise<void> {
		if (this.investigating) return;
		this.investigating = flow.id;
		try {
			const made = await unwrap(api.POST("/v1/workspaces/{ws}/investigations", { params: { path: { ws: this.store.workspaceId } }, body: { question: investigateQuestion(flow), monitorIds: [flow.id] } }));
			await this.deps.onInvestigation?.({ sheetId: made.sheetId, docId: made.docId ?? null });
		} catch (err) {
			this.deps.toast(`The project could not be started: ${(err as Error).message}`, "error");
		} finally {
			this.investigating = null;
		}
	}

	// ── The environment editor ─────────────────────────────────────────

	/** Whether a flow runs in an environment: it names it, or names none (or one that is gone) and this is the default. */
	#runsIn(flow: Pick<FlowListItem, "environmentId">, env: MonitorEnvironment): boolean {
		return flow.environmentId === env.id || (env.isDefault && !this.store.environment(flow.environmentId));
	}

	/** How many checks and how many drafts read an environment. */
	usedBy(env: MonitorEnvironment): { checks: number; drafts: number } {
		const flows = this.store.flows.filter((flow) => this.#runsIn(flow, env));
		return { checks: flows.filter((flow) => flow.liveAt).length, drafts: flows.filter((flow) => !flow.liveAt).length };
	}

	/**
	 * An environment's variables as the editor lists them, and what waits for a person: a variable that draft flows
	 * read and that has no value yet is marked, and one they read that is not there at all is listed to be filled in.
	 */
	variables(env: MonitorEnvironment): { vars: EnvVarItem[]; needs: Record<string, string> } {
		const wanted = new Map<string, number>();
		for (const flow of this.store.flows) if (!flow.liveAt && this.#runsIn(flow, env)) for (const name of flow.missing) wanted.set(name, (wanted.get(name) ?? 0) + 1);
		const vars: EnvVarItem[] = env.vars.map((v) => ({ name: v.name, secret: v.secret, value: v.value, set: v.set }));
		for (const name of wanted.keys()) if (!vars.some((v) => v.name === name)) vars.push({ name, secret: looksSecret(name), value: null, set: false });
		const needs: Record<string, string> = {};
		for (const [name, drafts] of wanted) if (vars.find((v) => v.name === name)?.set === false) needs[name] = `Needs you: ${drafts === 1 ? "1 draft reads" : `${drafts} drafts read`} it`;
		return { vars, needs };
	}
}
