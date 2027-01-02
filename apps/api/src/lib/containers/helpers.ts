import type { SetupFailureDetail } from "@yard/shared/contract";
import { criteriaAreas, criterionKey, RequestError } from "@yard/shared";
import { type ContainerStatus, type CriteriaBreakdown, type OpenCriterion, type ProjectProgress } from "@yard/shared/contract";
import { container } from "../../db/schema/index.ts";
import { CARRY_ON_MARK } from "../chat/engine.ts";
import { criteriaHolding, criteriaRanked } from "@yard/shared/ui/app/container-status.ts";
import { type Mergeable } from "../github/pulls.ts";

export type ContainerRow = typeof container.$inferSelect;

export type UserRef = { id: string; name: string; email: string };

/** The only stage changes that exist. Anything else is refused. */
export const TRANSITIONS: Record<ContainerStatus, ContainerStatus[]> = {
	creating: ["draft", "ready"],
	// Done from a draft: a project worked on through chat only, marked done by a person or (at its turn's end) its agent.
	draft: ["ready", "done"],
	ready: ["draft", "done"],
	done: ["ready", "draft"],
};

export function assertTransition(from: ContainerStatus, to: ContainerStatus): void {
	if (!TRANSITIONS[from].includes(to)) throw new RequestError(409, "invalid_transition", `A project that is ${from} cannot become ${to}.`);
}

/** JSON with object keys sorted: Postgres `jsonb` does not keep the order they were written in. */
const stableJson = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));

/** Whether two parsed progress files say the same (a stored one may be null or missing, and its keys in another order). */
export const sameProgress = (a: ProjectProgress | null | undefined, b: ProjectProgress | null | undefined): boolean => stableJson(a ?? null) === stableJson(b ?? null);

/** What is kept of a check's output, and how many checks per project. */
export const CHECK_TAIL = 4096;
export const CHECKS_KEPT = 20;

/** At most this many open criteria are kept, each cut to this many characters. */
const OPEN_ITEMS = 20;
const OPEN_CHARS = 200;
const clip = (text: string) => (text.length > OPEN_CHARS ? `${text.slice(0, OPEN_CHARS - 1).trimEnd()}…` : text);

/** The order open criteria are kept and named in: must-haves first, so they are never the ones cut off. */
const RANK = { must: 0, should: 1, nice: 2 } as const;

/** What `countCriteria` returns. */
export interface CountedCriteria {
	done: number;
	total: number;
	skipped: number;
	open: OpenCriterion[];
	openKeys: Set<string>;
	skippedKeys: Set<string>;
	breakdown: CriteriaBreakdown;
}

/**
 * Ticked and total acceptance criteria: the task-list items in a spec, not those in a fenced code block (an example
 * of a file the spec describes). `open` is the text of each unticked one (without its priority mark and trailing tags),
 * with the reason the agent gave in an `Open: …` sub-bullet under it (see the implement prompt), when there is one, its
 * priority, area and tags: must-haves first, then shoulds, then nice-to-haves, each in the spec's order.
 * `skipped` holds the keys (`criterionKey`) of the criteria someone skipped: an unticked one among them is counted in
 * `skipped` and `skippedKeys`, not in `open` or `openKeys`; a ticked one is met. `breakdown` counts them by priority,
 * area and tag (`criteriaAreas`).
 */
export function countCriteria(spec: string, skipped: Iterable<string> = []): CountedCriteria {
	let done = 0;
	let total = 0;
	const open: OpenCriterion[] = [];
	/** Every unticked criterion, past the ones kept in `open` too (`criterionKey`). */
	const openKeys = new Set<string>();
	const skips = new Set(skipped);
	const skippedKeys = new Set<string>();
	const metas = criteriaAreas(spec);
	const states: ("met" | "open" | "skipped")[] = [];
	/** The unticked item whose sub-bullets are being read, and how deep it is indented. */
	let last: { item: OpenCriterion; indent: number } | null = null;
	/** The fence of the code block being skipped (```` ``` ```` or `~~~`, maybe longer), null outside one. */
	let fence: string | null = null;
	for (const line of spec.split("\n")) {
		const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
		if (fence) {
			if (marker && marker[0] === fence[0] && marker.length >= fence.length && !line.trim().slice(marker.length).trim()) fence = null;
			continue;
		}
		if (marker) {
			fence = marker;
			last = null;
			continue;
		}
		const item = /^(\s*)[-*+] \[( |x|X)\]\s*(.*)$/.exec(line);
		if (item) {
			const meta = metas[total];
			total++;
			last = null;
			if (item[2] !== " ") {
				done++;
				states.push("met");
				continue;
			}
			if (skips.has(criterionKey(item[3]!))) {
				skippedKeys.add(criterionKey(item[3]!));
				states.push("skipped");
				continue;
			}
			states.push("open");
			openKeys.add(criterionKey(item[3]!));
			const entry: OpenCriterion = { text: clip(meta?.text ?? item[3]!.trim()), reason: null, blocked: null, priority: meta?.priority ?? "must", area: meta?.area ?? null, tags: meta?.tags ?? [] };
			open.push(entry);
			last = { item: entry, indent: item[1]!.length };
			continue;
		}
		if (!last || !line.trim()) continue;
		const sub = /^(\s*)[-*+] (?:\*\*|__)?Open:(?:\*\*|__)?\s*(.*)$/i.exec(line);
		if (sub && sub[1]!.length > last.indent) {
			if (!last.item.reason) last.item.reason = clip(sub[2]!.replace(/^(\*\*|__)\s*/, "").trim()) || null;
		} else if ((/^\s*/.exec(line)?.[0].length ?? 0) <= last.indent) last = null;
	}
	const kept = open
		.map((item, i) => ({ item, i }))
		.sort((a, b) => RANK[a.item.priority ?? "must"] - RANK[b.item.priority ?? "must"] || a.i - b.i)
		.slice(0, OPEN_ITEMS)
		.map(({ item }) => item);
	return { done, total, skipped: skippedKeys.size, open: kept, openKeys, skippedKeys, breakdown: criteriaBreakdown(metas, states) };
}

/** A spec's criteria counted by priority, area and tag, from `criteriaAreas` and each one's state. */
export function criteriaBreakdown(metas: { area: string | null; priority: "must" | "should" | "nice"; tags: string[] }[], states: ("met" | "open" | "skipped")[]): CriteriaBreakdown {
	const count = () => ({ done: 0, total: 0, skipped: 0 });
	const priorities = { must: count(), should: count(), nice: count() };
	const areas = new Map<string | null, CriteriaBreakdown["areas"][number]>();
	const tags = new Map<string, { tag: string; open: number; total: number }>();
	metas.forEach((meta, i) => {
		const state = states[i] ?? "open";
		const p = priorities[meta.priority];
		p.total++;
		if (state === "met") p.done++;
		if (state === "skipped") p.skipped++;
		const area = areas.get(meta.area) ?? { name: meta.area, done: 0, total: 0, skipped: 0, mustOpen: 0 };
		area.total++;
		if (state === "met") area.done++;
		if (state === "skipped") area.skipped++;
		if (state === "open" && meta.priority === "must") area.mustOpen++;
		areas.set(meta.area, area);
		for (const name of meta.tags) {
			const tag = tags.get(name) ?? { tag: name, open: 0, total: 0 };
			tag.total++;
			if (state === "open") tag.open++;
			tags.set(name, tag);
		}
	});
	return { marked: metas.some((meta) => meta.priority !== "must"), priorities, areas: [...areas.values()], tags: [...tags.values()].sort((a, b) => a.tag.localeCompare(b.tag)) };
}

/** An open criterion stored before priorities came in: a must-have, outside any area, without tags. */
export const withCriterionDefaults = (item: OpenCriterion) => ({ ...item, blocked: item.blocked ?? null, priority: item.priority ?? "must", area: item.area ?? null, tags: item.tags ?? [] });

/** The keys (`criterionKey`) of a project's skipped criteria, for `countCriteria`. */
export const skippedKeysOf = (row: Pick<ContainerRow, "criteriaSkipped">) => (row.criteriaSkipped ?? []).map((item) => criterionKey(item.text));

/** A criterion left open only because the base branch fails too: recorded by `yard tests compare --for`, or said in its `Open:` reason. */
export const isBlockedCriterion = (item: OpenCriterion) => !!item.blocked || /blocked by (the )?base branch/i.test(item.reason ?? "");

/** How a criterion blocked by its base branch is named: `blocked by base branch (3 failures on main)`. */
export const blockedText = (b: { count: number; branch: string }) => `blocked by base branch (${b.count} ${b.count === 1 ? "failure" : "failures"} on ${b.branch})`;

/** What the "is done" notification says when criteria are still open: which ones, and what to do. */
export function openCriteriaText(open: OpenCriterion[], count: number): string {
	const listed = open.slice(0, 3).map((item) => {
		const why = item.blocked ? blockedText(item.blocked) : item.reason;
		return `“${item.text}”${why ? ` (${why})` : ""}`;
	});
	const more = count > listed.length ? `, and ${count - listed.length} more` : "";
	return `The agent finished, but ${count === 1 ? "a criterion is" : "criteria are"} not ticked: ${listed.join("; ")}${more}. Continue working on ${count === 1 ? "it" : "them"}, or accept the project as it is before merging.`;
}

/**
 * The title of the notification sent when the agent finishes: "is done" only when no criterion that holds the merge
 * is open (every one, or every must-have of a spec that ranks them); with some open, `“X” finished · 10/11 · 1 criterion open`.
 */
/** A pull request's title in a chain of follow-ups: `[2/3] Title`. */
export function partTitle(title: string, link: { part: number | null; repoId: string }, rows: { link: { part: number | null; repoId: string } }[]): string {
	if (!link.part) return title;
	const total = rows.filter((r) => r.link.repoId === link.repoId && r.link.part).length;
	return total > 1 ? `[${link.part}/${total}] ${title}` : title;
}

export function finishedTitle(title: string, criteria: { done: number; total: number; skipped?: number; breakdown?: CriteriaBreakdown | null }): string {
	const open = criteriaHolding(criteria);
	if (open === 0) return `“${title}” is done`;
	if (criteriaRanked(criteria)) return `“${title}” finished · ${criteria.done}/${criteria.total} · ${open} ${open === 1 ? "must-have" : "must-haves"} open`;
	return `“${title}” finished · ${criteria.done}/${criteria.total} · ${open} ${open === 1 ? "criterion" : "criteria"} open`;
}

/** The start of an agent's Markdown as one plain line, for a notification's body. */
export function plainSummary(markdown: string, max = 300): string {
	const text = markdown
		.replace(/```[\s\S]*?(```|$)/g, " ")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/^\s*(#{1,6}|[-*+>]|\d+\.)\s+/gm, "")
		.replace(/(\*\*|__|`)/g, "")
		.replace(/\s+/g, " ")
		.trim();
	return text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** What "Continue working" on the open criteria asks of the agent. */
export function openCriteriaMessage(open: OpenCriterion[]): string {
	const listed = open
		.map((item) => `- ${item.text}${item.blocked ? `\n  (${blockedText(item.blocked)}: Yard re-checks it when ${item.blocked.branch} moves; do not chase those failures)` : item.reason ? `\n  (it was left open: ${item.reason})` : ""}`)
		.join("\n");
	return `Work on the acceptance criteria that are still open in spec.md:\n\n${listed}\n\nTick each one as soon as it is met and verified, with \`yard criteria tick <n> --note "<how>"\` (\`yard criteria\` lists the numbers; ticking \`- [x]\` in spec.md by hand still counts), and run the checks that verify it with \`yard check -- <command>\`. If one still cannot be met or verified, leave it unticked, update its reason with \`yard criteria open <n> "<reason>"\`, and say so in your summary.`;
}

/** How many times in a row an agent that stopped early is asked to carry on without ticking a criterion in between. */
export const MAX_CARRY_ONS = 2;

/** What an agent that stopped early with criteria open is told in the turn that carries on. */
export function carryOnMessage(open: OpenCriterion[]): string {
	return `${CARRY_ON_MARK} Ending a turn ends the work: Yard does not wait for a "still waiting" reply, and background subagents that were still running ended with it. Check git status and git log in the worktrees and what your subagents left, finish what is left without redoing what is done, and bring \`.yard/progress.md\` up to date. Do not end this turn until every criterion is ticked or left open with a reason, or the progress file says \`state: blocked\` with your question.\n\n${openCriteriaMessage(open)}`;
}

/** The same value reads the same whatever order its keys are in: a jsonb column gives them back in an order of its own. */
export const canonical = (value: unknown): string => JSON.stringify(value, (_key, item: unknown) => (item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : item));

/**
 * The branch a failed checkout wanted when git has it checked out in another worktree already, else null: the runner's
 * `branch_checked_out` (its `detail.branch`), or git's own words from an older runner ("fatal: 'x' is already checked
 * out at '…'", "is already used by worktree at" since git 2.42).
 */
export function checkedOutBranch(err: unknown): string | null {
	const e = err as { code?: string; detail?: { branch?: unknown } } | null;
	if (e?.code === "branch_checked_out" && typeof e.detail?.branch === "string") return e.detail.branch;
	const message = err instanceof Error ? err.message : String(err);
	return /'([^']+)' is already (?:checked out|used by worktree) at/.exec(message)?.[1] ?? null;
}

/**
 * A project's setup failure as a person reads it: the step that failed, then why. Causes Yard knows are said in plain
 * words with what to do; anything else keeps the runner's own message.
 */
export function setupErrorText(step: string, err: unknown): string {
	const code = (err as { code?: string } | null)?.code;
	const message = err instanceof Error ? err.message : String(err);
	const detail = (err as { detail?: SetupFailureDetail } | null)?.detail;
	// git's own words, quoted after any sentence Yard puts in their place: a guess must never hide what git said.
	const said = gitLine(detail?.output) ?? (code?.startsWith("git_lfs_") ? message.replace(/^git \S+ failed: /, "").slice(0, 300) : null);
	const quoting = (text: string) => (said && !text.includes(said) ? `${text} (git said: ${said})` : text);
	// Stopped by the runner's time limit: what a killed git printed last says nothing about why.
	if (code === "git_timeout") return `${step}: ${message} A very large checkout can take that long; retry, and if it happens again send the Details.`;
	if (code === "home_missing" || /files are missing on its (runner|computer)/i.test(message)) return `${step}: this workspace's files are missing on its computer. Reset them from the workspace's page (Reset workspace files), then retry.`;
	if (code === "runner_offline" || /(runner|computer) is offline|(runner|computer) disconnected/i.test(message)) return `${step}: the computer went offline. Retry once it is back.`;
	if (code === "agent_not_connected" || /(claude|codex|cursor-agent)(\.exe)?['"]?: (command )?not found|no agent cli/i.test(message)) return `${step}: no agent CLI is installed on the computer. Install Claude Code or Codex there (yard runner doctor --fix), then retry.`;
	// Git LFS failures by what git-lfs said (runner 0.55.0+): "install git-lfs" only when it is really missing.
	if (code === "git_lfs_missing") return quoting(`${step}: git-lfs is not installed where Yard runs git on the computer${detail?.path ? " (its PATH is under Details)" : ""}. Install it on the computer (with Git for Windows' Git LFS, or winget install --id GitHub.GitLFS -e, brew install git-lfs, apt install git-lfs), then retry.`);
	if (code === "git_lfs_auth") return quoting(`${step}: GitHub refused the Git LFS download for this repository. Check that Yard's GitHub access covers it, then retry.`);
	if (code === "git_lfs_not_found") return quoting(`${step}: some Git LFS files of this repository are not on GitHub (they were pushed without their LFS objects). Push them from a machine that has them (git lfs push --all origin), then retry.`);
	if (code === "git_lfs_other") return quoting(`${step}: Git LFS could not check out the files.`);
	const busy = checkedOutBranch(err);
	if (busy) return quoting(`${step}: the branch ${busy} is already checked out in another worktree, and git checks a branch out in one place only. Close the project that works on it, or make this project again on a new branch (leave the branch out and Yard picks a free name).`);
	return quoting(`${step}: ${message}`);
}

/** A direct checkout on the workspace branch itself (`main`): only a person's Push to main pushes it. */
export function onWorkspaceBranch(link: { mode: string; directBranch: string | null }): boolean {
	return link.mode === "direct" && link.directBranch !== "new";
}

/** The line of git's output that says what went wrong: the last `fatal:` or `error:` line, else the last line. */
export function gitLine(output: string | undefined): string | null {
	const lines = (output ?? "")
		.split("\n")
		.map((line) => line.trim())
		.filter(Boolean);
	return ([...lines].reverse().find((line) => /^(fatal|error):/i.test(line)) ?? lines.at(-1))?.slice(0, 300) ?? null;
}

/** A setup failure's detail as stored: at most 8 KB, the output cut from its start (git's last lines matter most). */
export function storedDetail(detail: SetupFailureDetail | undefined): SetupFailureDetail | null {
	if (!detail) return null;
	const out = { ...detail };
	while (JSON.stringify(out).length > 8192 && out.output) out.output = out.output.slice(Math.ceil(out.output.length / 4));
	if (JSON.stringify(out).length > 8192) out.path = out.path?.slice(0, 1000);
	return out;
}

/** What is known of a pull request when it is stored. `baseSha`: the base commit `mergeable` was worked out against, when GitHub said. */
export interface PrUpdate {
	number: number;
	url: string;
	state: "open" | "closed" | "merged";
	mergeable?: Mergeable | null;
	baseSha?: string | null;
	draft?: boolean;
}

/**
 * Whether a pull request's conflict is said in the chat, and what is stored as the base it was said for: once per
 * base commit. `unknown` stands for a conflict said without knowing its base, which a later read that knows it
 * takes over silently. A pull request that merges again (or is no longer open) forgets it.
 */
export function conflictNotice(reported: string | null, pr: PrUpdate): { notice: boolean; stored: string | null } {
	if (pr.state !== "open" || pr.mergeable === "mergeable") return { notice: false, stored: null };
	if (pr.mergeable !== "conflicting") return { notice: false, stored: reported };
	const base = pr.baseSha || null;
	if (!reported) return { notice: true, stored: base ?? "unknown" };
	if (!base || reported === base) return { notice: false, stored: reported };
	if (reported === "unknown") return { notice: false, stored: base };
	return { notice: true, stored: base };
}
