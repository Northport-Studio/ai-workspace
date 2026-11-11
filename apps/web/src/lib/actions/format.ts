/**
 * What the Actions pages print about an action, a run and a step, in the same words everywhere: the trigger line, the
 * kind line, the last run's chip, a run's status, a step's kind badge, sizes and durations, the `yard action run`
 * command, and an `action.yaml` written back from a manifest (moving a step). Pure: no state, no requests.
 */
import type { ActionInput, ActionManifest, ActionRunSummary, ActionStep, ActionStepKind, ActionStepStatus, ActionSummary, ActionTrigger } from "@yard/shared/contract";
import type { ActionBadgeKind, IconName, StatusTone } from "@yard/shared/ui";
import { bytes } from "#lib/settings/format.ts";

export { bytes };

const DAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const pad = (n: string) => n.padStart(2, "0");

/** `0 6 * * 1` → "Mondays 06:00"; `30 2 * * *` → "Every day 02:30"; anything else is the cron line itself. */
export function cronText(cron: string): string {
	const [min, hour, dom, mon, dow] = cron.trim().split(/\s+/);
	if (!min || !hour || !/^\d+$/.test(min) || !/^\d+$/.test(hour) || dom !== "*" || mon !== "*") return cron;
	const at = `${pad(hour)}:${pad(min)}`;
	if (dow === "*") return `Every day ${at}`;
	if (dow && /^[0-6]$/.test(dow)) return `${DAYS[Number(dow)]} ${at}`;
	if (dow === "1-5") return `Weekdays ${at}`;
	return cron;
}

/** One trigger, as the list and the trigger card say it. */
export function triggerPart(trigger: ActionTrigger): string {
	switch (trigger.kind) {
		case "manual":
			return "by hand";
		case "schedule":
			return cronText(trigger.cron);
		case "tag":
			return `tag ${trigger.pattern} on ${trigger.repo}`;
		case "files":
			return `files added to ${trigger.folder}`;
	}
}

export function triggerIcon(triggers: readonly ActionTrigger[], hasForm: boolean): IconName {
	const first = triggers.find((t) => t.kind !== "manual");
	if (first?.kind === "schedule") return "clock";
	if (first?.kind === "tag") return "tag";
	if (first?.kind === "files") return "folder";
	return hasForm ? "list" : "play";
}

/** The trigger column: "tag v* on godot-game · or by hand", "form · 8 runs", "Mondays 06:00". */
export function triggerText(action: Pick<ActionSummary, "triggers" | "inputs" | "runCount" | "pausedAt">): string {
	const auto = action.triggers.filter((t) => t.kind !== "manual");
	const manual = action.triggers.some((t) => t.kind === "manual") || auto.length === 0;
	const parts = auto.map(triggerPart);
	let text: string;
	if (parts.length) text = `${parts.join(" · ")}${manual ? " · or by hand" : ""}`;
	else if (action.inputs.length) text = `form · ${action.runCount} ${action.runCount === 1 ? "run" : "runs"}`;
	else text = action.runCount ? `by hand · ${action.runCount} ${action.runCount === 1 ? "run" : "runs"}` : "by hand";
	return action.pausedAt && auto.length ? `${text} · paused` : text;
}

/** "Workflow · 5 steps", "Action · 3 steps". */
export function kindLine(action: Pick<ActionSummary, "kind" | "stepCount">): string {
	return `${action.kind === "workflow" ? "Workflow" : "Action"} · ${action.stepCount} ${action.stepCount === 1 ? "step" : "steps"}`;
}

/** The last commit line: "a41c9e2 · Fix depot content root", or the draft's branch. */
export function commitLine(action: Pick<ActionSummary, "version" | "draft" | "draftBranch">): string | null {
	if (action.version) return `${action.version.commitSha.slice(0, 7)} · ${action.version.summary ?? (action.version.number ? `v${action.version.number}` : "First version")}`;
	if (action.draftBranch) return `on branch ${action.draftBranch}`;
	return null;
}

/** "2 d", "4 m", "just now": the short age the run chips use. */
export function shortAgo(iso: string | null | undefined, now = Date.now()): string {
	if (!iso) return "";
	const ms = Math.max(0, now - Date.parse(iso));
	if (Number.isNaN(ms)) return "";
	if (ms < 60_000) return "just now";
	if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} m`;
	if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)} h`;
	return `${Math.floor(ms / 86_400_000)} d`;
}

/** The last-run chip of a row: what it says and its tone. */
export function lastRunChip(action: Pick<ActionSummary, "draft" | "draftBy" | "lastRun" | "version">, now = Date.now()): { label: string; tone: StatusTone } {
	if (action.draft && !action.lastRun) return { label: action.draftBy ? `Draft by ${action.draftBy}` : "Draft", tone: "info" };
	const run = action.lastRun;
	if (!run) return { label: "Never run", tone: "neutral" };
	const ago = shortAgo(run.at, now);
	const what = run.label ?? (action.version?.number ? `v${action.version.number}` : `Run ${run.number}`);
	switch (run.status) {
		case "waiting":
			return { label: `Waiting for ${run.waitingLabel ?? "a person"}`, tone: "warn" };
		case "running":
		case "queued":
			return { label: `Running · ${what}`, tone: "info" };
		case "failed":
			return { label: `Failed · ${ago}`, tone: "danger" };
		case "cancelled":
			return { label: `Cancelled · ${ago}`, tone: "neutral" };
		default:
			return { label: `${what} · ${ago}`, tone: "ok" };
	}
}

/** A run's status as the Runs list and the run page say it. */
export function runStatus(run: Pick<ActionRunSummary, "status" | "waitingLabel" | "waitingFor" | "stepIndex" | "stepCount">, now?: { startedAt?: string | null }): { label: string; tone: StatusTone; icon?: IconName } {
	const step = run.stepIndex !== null ? run.stepIndex + 1 : null;
	switch (run.status) {
		case "waiting":
			return { label: `Waiting for ${run.waitingLabel ?? (run.waitingFor === "approval" ? "approval" : "a person")}${now?.startedAt ? ` · ${shortAgo(now.startedAt)}` : ""}`, tone: "warn", icon: "shield" };
		case "running":
			return { label: step ? `Running step ${step} of ${run.stepCount}` : "Running", tone: "info" };
		case "queued":
			return { label: "Queued", tone: "neutral" };
		case "succeeded":
			return { label: "Succeeded", tone: "ok" };
		case "failed":
			return { label: step ? `Failed at step ${step}` : "Failed", tone: "danger" };
		case "cancelled":
			return { label: "Cancelled", tone: "neutral" };
	}
}

/** The Result column: "12 files", "810 MB", "step 4 of 5", the error. */
export function runResult(run: Pick<ActionRunSummary, "status" | "outputs" | "stepIndex" | "stepCount" | "error">): string {
	if (run.status === "waiting" || run.status === "running") return run.stepIndex !== null ? `step ${run.stepIndex + 1} of ${run.stepCount}` : "";
	if (run.outputs.length === 1) return bytes(run.outputs[0]!.bytes);
	if (run.outputs.length > 1) {
		const pdfs = run.outputs.every((o) => o.path.toLowerCase().endsWith(".pdf"));
		return `${run.outputs.length} ${pdfs ? "PDFs" : "files"}`;
	}
	return run.status === "failed" ? (run.error ?? "") : "";
}

/** "Run 15 · tag v0.9.3-beta · by Claude Code in Store page refresh". */
export function runLine(run: Pick<ActionRunSummary, "number" | "label" | "startedByName" | "caller" | "triggeredBy" | "preview">): string {
	const who = run.caller ? `by ${run.startedByName ?? "an agent"} in ${run.caller.title}` : run.startedByName ? `by ${run.startedByName}${run.triggeredBy === "form" ? ", form" : ""}` : run.triggeredBy === "schedule" ? "on schedule" : run.triggeredBy === "workflow" ? "from a workflow" : run.triggeredBy === "files" ? "files dropped" : "";
	return [`Run ${run.number}`, run.preview ? "test run" : "", run.label ?? "", who].filter(Boolean).join(" · ");
}

/** 212 → "212 ms", 4100 → "4 s", 192000 → "3 m 12 s". */
export function duration(ms: number | null | undefined): string {
	if (ms === null || ms === undefined) return "";
	if (ms < 1000) return `${Math.round(ms)} ms`;
	if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
	const m = Math.floor(ms / 60_000);
	const s = Math.round((ms % 60_000) / 1000);
	if (m < 60) return s ? `${m} m ${s} s` : `${m} m`;
	return `${Math.floor(m / 60)} h ${m % 60} m`;
}

/** A step's status word on the run page. */
export function stepStatus(status: ActionStepStatus, ms: number | null): { label: string; tone: StatusTone } {
	switch (status) {
		case "passed":
			return { label: duration(ms) || "Passed", tone: "ok" };
		case "failed":
			return { label: ms ? `Failed after ${duration(ms)}` : "Failed", tone: "danger" };
		case "running":
			return { label: "Running", tone: "info" };
		case "waiting":
			return { label: "Waiting", tone: "warn" };
		case "skipped":
			return { label: "Skipped", tone: "neutral" };
		case "not_run":
			return { label: "Not run", tone: "neutral" };
		default:
			return { label: "Pending", tone: "neutral" };
	}
}

/** The badge a step's kind gets: a script is Script only, an agent step is Agent. */
export const badgeOfStep = (kind: ActionStepKind): ActionBadgeKind => (kind === "script" ? "script" : kind);

/** What a step card says under its name: "script · tools …", the prompt's first line, the called action. */
export function stepLine(step: ActionStep): string {
	switch (step.kind) {
		case "script":
			return step.run ? `script · ${step.run.split("\n")[0]}` : "script";
		case "action":
			return `action · ${step.run ?? ""}`;
		case "approval":
			return `${step.approvers.length && !step.approvers.includes("members") ? `${step.approvers.length} approver${step.approvers.length === 1 ? "" : "s"}` : "anyone who may edit"} · waits up to ${duration(step.timeoutMs)}`;
		case "wait":
			return `waits for ${step.wait?.label ?? "a person"} up to ${duration(step.wait?.timeoutMs ?? step.timeoutMs)}`;
		case "agent":
			return `agent · ${(step.prompt ?? "").split("\n")[0]}${step.optional ? " · can be switched off" : ""}`;
		case "if":
			return `if ${step.if ?? ""}`;
		case "notify":
			return `notify · ${(step.prompt ?? "").split("\n")[0]}`;
	}
}

/** `yard action run vectorize_menu --name "Brunch" --paper A4`: the CLI line with the form's defaults filled in. */
export function cliCommand(toolName: string, inputs: readonly ActionInput[]): string {
	const quote = (v: string) => (/^[A-Za-z0-9_./:-]+$/.test(v) ? v : `"${v.replace(/(["\\$`])/g, "\\$1")}"`);
	const params = inputs.map((input) => {
		const value = input.default !== undefined ? String(input.default) : input.type === "files" ? "uploads/<file>" : input.type === "choice" ? (input.options?.[0] ?? "") : input.type === "bool" ? "true" : `<${input.name}>`;
		return `--${input.name} ${quote(value)}`;
	});
	return ["yard action run", toolName, ...params].join(" ");
}

/** A short title from what was described: its first line, at most 80 characters. */
export function titleOf(text: string): string {
	const first = text.trim().split(/\r?\n/)[0]!.trim();
	return first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first || "New action";
}

/** The type column of a parameter: "files · PNG, JPG", "A4 · Letter · same as image", "yes / no". */
export function paramType(input: Pick<ActionInput, "type" | "options" | "accept">): string {
	if (input.type === "files") return input.accept?.length ? `files · ${input.accept.map((a) => a.toUpperCase()).join(", ")}` : "files";
	if (input.type === "choice") return (input.options ?? []).join(" · ");
	if (input.type === "bool") return "yes / no";
	return input.type;
}

// ---------------------------------------------------------------------------
// action.yaml, written back from a manifest
// ---------------------------------------------------------------------------

const q = (v: string) => JSON.stringify(v);
const scalar = (v: string | number | boolean) => (typeof v === "string" ? q(v) : String(v));

/**
 * The manifest as YAML: every string double-quoted (JSON strings are valid YAML), lists of strings inline, one key per
 * line. Only what is set is written, so a manifest read and written back stays as short as it can be.
 */
export function manifestYaml(m: ActionManifest): string {
	const out: string[] = [];
	const line = (indent: number, text: string) => out.push(`${"  ".repeat(indent)}${text}`);
	const list = (values: readonly string[]) => `[${values.map(q).join(", ")}]`;
	line(0, `kind: ${m.kind}`);
	line(0, `title: ${q(m.title)}`);
	if (m.description) line(0, `description: ${q(m.description)}`);
	if (m.inputs.length) {
		line(0, "inputs:");
		for (const input of m.inputs) {
			line(1, `- name: ${input.name}`);
			if (input.label) line(2, `label: ${q(input.label)}`);
			line(2, `type: ${input.type}`);
			if (input.required) line(2, "required: true");
			if (input.default !== undefined) line(2, `default: ${scalar(input.default)}`);
			if (input.options?.length) line(2, `options: ${list(input.options)}`);
			if (input.accept?.length) line(2, `accept: ${list(input.accept)}`);
			if (input.description) line(2, `description: ${q(input.description)}`);
		}
	}
	line(0, "steps:");
	for (const step of m.steps) {
		line(1, `- id: ${step.id}`);
		line(2, `name: ${q(step.name)}`);
		line(2, `kind: ${step.kind}`);
		if (step.run) line(2, `run: ${q(step.run)}`);
		if (step.with && Object.keys(step.with).length) {
			line(2, "with:");
			for (const [k, v] of Object.entries(step.with)) line(3, `${q(k)}: ${q(v)}`);
		}
		for (const key of ["tools", "reads", "writes", "secrets", "approvers"] as const) if (step[key].length) line(2, `${key}: ${list(step[key])}`);
		if (step.repo) line(2, `repo: ${q(step.repo)}`);
		if (step.if) line(2, `if: ${q(step.if)}`);
		if (step.optional) line(2, "optional: true");
		if (step.optionalInput) line(2, `optionalInput: ${step.optionalInput}`);
		if (step.wait) {
			line(2, "wait:");
			if (step.wait.match) line(3, `match: ${q(step.wait.match)}`);
			line(3, `label: ${q(step.wait.label)}`);
			line(3, `timeoutMs: ${step.wait.timeoutMs}`);
			if (step.wait.keep.length) line(3, `keep: ${list(step.wait.keep)}`);
		}
		if (step.prompt) line(2, `prompt: ${q(step.prompt)}`);
		line(2, `timeoutMs: ${step.timeoutMs}`);
	}
	if (m.outputs.length) line(0, `outputs: ${list(m.outputs)}`);
	if (m.triggers.length) {
		line(0, "triggers:");
		for (const t of m.triggers) {
			line(1, `- kind: ${t.kind}`);
			if (t.kind === "schedule") (line(2, `cron: ${q(t.cron)}`), line(2, `timezone: ${q(t.timezone)}`));
			if (t.kind === "tag") (line(2, `repo: ${q(t.repo)}`), line(2, `pattern: ${q(t.pattern)}`));
			if (t.kind === "files") {
				line(2, `folder: ${q(t.folder)}`);
				line(2, `glob: ${q(t.glob)}`);
				if (t.input) line(2, `input: ${t.input}`);
			}
		}
	}
	if (m.tool && (m.tool.name || m.tool.description)) {
		line(0, "tool:");
		if (m.tool.name) line(1, `name: ${m.tool.name}`);
		if (m.tool.description) line(1, `description: ${q(m.tool.description)}`);
	}
	return `${out.join("\n")}\n`;
}

/** The steps with one moved by `by` places (-1 up, +1 down); the same list when it cannot move. */
export function moveStep<T>(steps: readonly T[], index: number, by: number): T[] {
	const to = index + by;
	if (index < 0 || index >= steps.length || to < 0 || to >= steps.length) return [...steps];
	const next = [...steps];
	const [moved] = next.splice(index, 1);
	next.splice(to, 0, moved!);
	return next;
}
