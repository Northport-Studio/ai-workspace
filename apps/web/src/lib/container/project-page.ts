/*
 * What a project's page says about its spec, its worktrees and its context, worked out from the project and the
 * Markdown of its spec. Plain logic, so it can be tested on its own.
 */
import type { components } from "@yard/shared/client";
import { criteriaAreas, type CriterionPriority } from "@yard/shared";
import { specSummary } from "@yard/shared/canvas";
import type { StatusTone } from "@yard/shared/ui";
import { projectPlan } from "./progress.ts";

type ContainerDto = components["schemas"]["Container"];
type ContainerRepoDto = components["schemas"]["ContainerRepo"];

/** How many criteria the Spec section lists before "Open the spec". */
export const SUMMARY_CRITERIA = 3;

export interface SpecOutline {
	/** The first heading (or first line). */
	title: string;
	/** The first paragraph under it. */
	goal: string;
	/** Every checklist item, in order, with its priority, its area (the `###` it sits under) and its tags. */
	criteria: OutlineCriterion[];
}

/** A checklist item of a spec as the page shows it: its text without marks, and what the marks say. */
export interface OutlineCriterion {
	text: string;
	done: boolean;
	priority: CriterionPriority;
	area: string | null;
	tags: string[];
}

const FENCE = /^\s*(```|~~~)/;
const TODO = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(\S.*)$/;
const BULLET = /^\s*[-*+] \[[ xX]\]/;

/** A line of Markdown as it reads: references by their label, links by their text, no emphasis marks. */
const plain = (line: string): string =>
	line
		.replace(/\[\[[a-z]+:[^\]\n]*?\]\]\(([^)]*)\)/g, "$1")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[*_`~]/g, "")
		.trim();

/** The title, the goal and the criteria of a spec. Checklist items inside a fenced code block are examples, not criteria. */
export function specOutline(markdown: string): SpecOutline {
	const summary = specSummary(markdown);
	const criteria: SpecOutline["criteria"] = [];
	// The bulleted items as the API counts them, with their area, priority and tags, in order.
	const metas = criteriaAreas(markdown);
	const ranked = metas.some((meta) => meta.priority !== "must");
	let next = 0;
	let fenced = false;
	for (const line of markdown.split("\n")) {
		if (FENCE.test(line)) {
			fenced = !fenced;
			continue;
		}
		if (fenced) continue;
		// A numbered checklist item is not one the API counts: no marks of its own beyond the spec's default.
		const meta = BULLET.test(line) ? metas[next++] : undefined;
		const todo = TODO.exec(line);
		if (!todo) continue;
		// An agent's "Open: why" after a criterion is its reason, not part of what is asked.
		const text = plain((meta?.text ?? todo[2]!).replace(/\s+[-–—(]?\s*Open:.*$/, ""));
		criteria.push({ text, done: todo[1] !== " ", priority: meta?.priority ?? (ranked ? "should" : "must"), area: meta?.area ?? null, tags: meta?.tags ?? [] });
	}
	return { title: summary.title, goal: summary.paragraph, criteria };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** How many steps the project's plan has: its progress file's, else the agent's to-do list's. */
export function planSteps(container: Pick<ContainerDto, "progress" | "plan">): number {
	return projectPlan(container)?.total ?? 0;
}

/** What the summary leaves out, said before "Open the spec": "3 more criteria and a plan in 4 steps." Empty when it left nothing out. */
export function moreLine(input: { criteria: number; shown: number; steps: number }): string {
	const rest = Math.max(0, input.criteria - input.shown);
	const parts = [rest ? `${count(rest, "more criterion", "more criteria")}` : "", input.steps ? `a plan in ${count(input.steps, "step")}` : ""].filter(Boolean);
	if (parts.length === 0) return "";
	const text = parts.join(" and ");
	return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** "0 of 5 criteria", beside the section's name. Empty for a spec without any. */
export const criteriaCount = (done: number, total: number): string => (total > 0 ? `${done} of ${total} criteria` : "");

export interface WorktreeLine {
	/** Under the repository's name: its branch, or "Read-only, on main". */
	sub: string;
	subMono: boolean;
	/** "+12 −3", "No changes yet"; empty for a read-only checkout. */
	changes: string;
	/** What needs a look before anything else, at most one: a conflict, a half-done merge, uncommitted or unpushed work. */
	state: { label: string; tone: StatusTone } | null;
	/** "Open", "Draft", "Merged", "Closed" for its pull request; null without one. */
	pr: { number: number; url: string; label: string; tone: StatusTone } | null;
}

const baseName = (base: string) => base.replace(/^origin\//, "");

/** What a row of the Worktrees section says about one attached repository. */
export function worktreeLine(repo: ContainerRepoDto): WorktreeLine {
	const pr = repo.pr ? { number: repo.pr.number, url: repo.pr.url, label: repo.pr.state === "merged" ? "Merged" : repo.pr.state === "closed" ? "Closed" : repo.pr.draft ? "Draft" : "Open", tone: (repo.pr.state === "merged" ? "ok" : repo.pr.state === "closed" ? "neutral" : "info") as StatusTone } : null;
	if (repo.mode === "readonly") return { sub: `Read-only, on ${repo.branch}`, subMono: false, changes: "", state: null, pr: null };
	if (repo.worktreeRemoved) return { sub: `${repo.branch}, worktree removed`, subMono: false, changes: repo.additions || repo.deletions ? `+${repo.additions} −${repo.deletions}` : "", state: null, pr };
	const state: WorktreeLine["state"] = repo.operation
		? { label: `A ${repo.operation} is half done`, tone: "warn" }
		: repo.conflicted.length
			? { label: `${count(repo.conflicted.length, "file")} in conflict`, tone: "danger" }
			: repo.pr?.state === "open" && repo.pr.mergeable === "conflicting"
				? { label: `Conflicts with ${baseName(repo.base)}`, tone: "danger" }
				: repo.dirty
					? { label: `${count(repo.dirty, "file")} not committed`, tone: "warn" }
					: repo.commits > 0 && (!repo.pushed || repo.unpushed > 0) && repo.pr?.state !== "merged"
						? { label: `${count(repo.pushed ? repo.unpushed : repo.commits, "commit")} not pushed`, tone: "warn" }
						: null;
	return { sub: repo.branch, subMono: true, changes: repo.additions || repo.deletions ? `+${repo.additions} −${repo.deletions}` : "No changes yet", state, pr };
}

/** "1 of 2 writable", "None writable", "No repository": beside the Worktrees heading. */
export function worktreesCount(repos: Pick<ContainerRepoDto, "mode">[]): string {
	if (repos.length === 0) return "No repository";
	const writable = repos.filter((repo) => repo.mode === "worktree").length;
	if (writable === 0) return "None writable";
	return repos.length === 1 ? "1 writable" : `${writable} of ${repos.length} writable`;
}

/** "3 linked" beside the Context heading. */
export function contextCount(linked: number): string {
	return linked ? `${linked} linked` : "Nothing linked";
}

/** The word a block's type is called in a row's tag. */
export const BLOCK_KIND: Record<string, string> = { note: "Note", image: "Image", file: "File", link: "Link", repo: "Repository", code: "Code", context: "Group", tree: "Tree", spec: "Spec", prototype: "Prototype", stat: "Stat", flow: "Flow", cron: "Cron", environment: "Environment", insight: "Stats", goal: "Goal" };

/** The types of block a project's document holds that the project made rather than was given: its monitors and prototypes. */
export const isMade = (type: string): boolean => type === "flow" || type === "cron" || type === "environment" || type === "prototype";

// ── The project page: where it is, how it started, the Git steps ─────────

/** The stages a project's page draws under its name, in order. */
export const PROJECT_STAGES = ["Spec", "Work", "Review", "Merged"] as const;

type StageInput = Pick<ContainerDto, "status" | "agentState"> & { repos: Pick<ContainerRepoDto, "mode" | "commits" | "dirty" | "pushed" | "unpushed" | "operation" | "worktreeRemoved" | "pr">[] };

/**
 * Where a project is, as the index into `PROJECT_STAGES`. Nothing is stored for it: it follows from the status, what
 * the agent is doing and the pull requests of the worktrees.
 * Spec: the spec is being written or reviewed. Work: the agent works, stopped, or went back to work on a done project.
 * Review: the work is done and something is left to commit, push, open or merge. Merged: every pull request is merged
 * and nothing new waits to be pushed. A done project with nothing to push (no repository, nothing committed) stays at Work.
 */
export function projectStage(container: StageInput): 0 | 1 | 2 | 3 {
	if (container.status === "creating" || container.status === "draft") return 0;
	if (container.status !== "done") return 1;
	if (container.agentState === "running" || container.agentState === "background") return 1;
	const worktrees = container.repos.filter((repo) => repo.mode === "worktree");
	const waiting = worktrees.some((repo) => (repo.dirty > 0 && !repo.worktreeRemoved) || (!!repo.operation && !repo.worktreeRemoved) || (repo.commits > 0 && (!repo.pushed || repo.unpushed > 0) && repo.pr?.state !== "merged"));
	const prs = worktrees.flatMap((repo) => (repo.pr ? [repo.pr] : []));
	if (prs.length > 0 && prs.every((pr) => pr.state === "merged") && !waiting) return 3;
	const toOpen = worktrees.some((repo) => repo.commits > 0 && repo.pr?.state !== "merged");
	return waiting || toOpen || prs.some((pr) => pr.state === "open") ? 2 : 1;
}

/**
 * "Started by Henrik from 2 blocks in the canvas Dev, 3 hours ago.": only the parts that are known. Empty when none is.
 * `place` is where it was started, as `placeName` says it.
 */
export function startedLine(input: { by?: string | null; blocks?: number; place?: string | null; when?: string }): string {
	const from = input.blocks ? `from ${count(input.blocks, "block")}${input.place ? ` in ${input.place}` : ""}` : input.place ? `in ${input.place}` : "";
	const lead = [input.by ? `Started by ${input.by}` : from || input.when ? "Started" : "", from].filter(Boolean).join(" ");
	if (!lead) return "";
	return `${lead}${input.when ? `, ${input.when}` : ""}.`;
}

/** "ai-workspace", "atlas and api", "atlas, api and web": the repositories the agent gets a branch of. */
export function repoNames(names: string[]): string {
	if (names.length <= 1) return names[0] ?? "";
	return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The sentence at the foot of a spec that waits for its review. When the branches already hold work (commits, or
 * changed files in a checkout that is still there), it says what is there and that starting carries on from it.
 */
export function startSentence(repos: Pick<ContainerRepoDto, "mode" | "slug" | "commits" | "dirty" | "worktreeRemoved">[]): string {
	const worktrees = repos.filter((repo) => repo.mode === "worktree");
	const dirtyOf = (repo: (typeof worktrees)[number]) => (repo.worktreeRemoved ? 0 : repo.dirty);
	const withWork = worktrees.filter((repo) => repo.commits > 0 || dirtyOf(repo) > 0);
	if (!withWork.length) {
		const writable = worktrees.map((repo) => repo.slug);
		return `Nothing is built until you start. The agent then works in ${writable.length ? `its own branch of ${repoNames(writable)}` : "the project's own files"}.`;
	}
	const commits = withWork.reduce((sum, repo) => sum + repo.commits, 0);
	const dirty = withWork.reduce((sum, repo) => sum + dirtyOf(repo), 0);
	const branch = `${withWork.length === 1 ? "branch" : "branches"} of ${repoNames(withWork.map((repo) => repo.slug))}`;
	if (!commits) return `${count(dirty, "changed file")} ${dirty === 1 ? "is" : "are"} already in the ${branch}, not committed yet. Starting carries on from ${dirty === 1 ? "it" : "them"}.`;
	const what = dirty ? `${count(commits, "commit")} and ${count(dirty, "changed file")}` : count(commits, "commit");
	return `${what} ${commits + dirty === 1 ? "is" : "are"} already on the ${branch}. Starting carries on from ${commits + dirty === 1 ? "it" : "them"}.`;
}

export interface GitLadderStep {
	id: "commit" | "push" | "pr" | "merge";
	title: string;
	sub: string;
	state: "done" | "current" | "later";
}

/**
 * The road from finished work to merged, as the Git card lists it: commit (only while files are uncommitted), push,
 * open a pull request, merge. `active`: the work is done and the agent is not at it, so one step is the current one;
 * otherwise every step waits.
 */
export function gitLadder(repos: ContainerRepoDto[], active: boolean): GitLadderStep[] {
	const worktrees = repos.filter((repo) => repo.mode === "worktree");
	if (worktrees.length === 0) return [];
	const live = worktrees.filter((repo) => !repo.worktreeRemoved);
	const dirty = live.reduce((sum, repo) => sum + repo.dirty, 0);
	const halfDone = live.some((repo) => repo.operation);
	const unpushed = worktrees.filter((repo) => repo.commits > 0 && (!repo.pushed || repo.unpushed > 0) && repo.pr?.state !== "merged");
	const unpushedCommits = unpushed.reduce((sum, repo) => sum + (repo.pushed ? repo.unpushed : repo.commits), 0);
	const withCommits = worktrees.filter((repo) => repo.commits > 0 || repo.pr);
	const prs = worktrees.flatMap((repo) => (repo.pr ? [repo.pr] : []));
	const open = prs.filter((pr) => pr.state === "open");
	const merged = prs.length > 0 && prs.every((pr) => pr.state === "merged");
	const toOpen = worktrees.some((repo) => repo.commits > 0 && (!repo.pr || repo.pr.state === "closed"));
	const base = baseName(worktrees[0]!.base);
	const numbers = (list: typeof prs) => list.map((pr) => `#${pr.number}`).join(", ");

	const pushed = withCommits.length > 0 && unpushed.length === 0;
	const opened = prs.length > 0 && !toOpen;
	const steps: Omit<GitLadderStep, "state">[] = [];
	const done: boolean[] = [];
	if (dirty > 0 || halfDone) {
		steps.push({ id: "commit", title: "Commit the changes", sub: halfDone ? "A merge is half done" : `${count(dirty, "file")} not committed` });
		done.push(false);
	}
	steps.push({ id: "push", title: "Push the branch", sub: pushed ? "Pushed" : unpushedCommits > 0 ? `${count(unpushedCommits, "commit")} not pushed yet` : "Once there is a commit" });
	done.push(pushed);
	steps.push({ id: "pr", title: "Open a pull request", sub: opened ? `${numbers(prs)} ${prs.length === 1 ? (prs[0]!.state === "open" && prs[0]!.draft ? "is a draft" : prs[0]!.state === "open" ? "is open" : `is ${prs[0]!.state}`) : "opened"}` : `Into ${base}, once the branch is pushed` });
	done.push(pushed && opened);
	steps.push({ id: "merge", title: "Merge", sub: merged ? "Merged" : open.some((pr) => pr.mergeable === "conflicting") ? `Conflicts with ${base}` : "Once the pull request is approved" });
	done.push(pushed && opened && merged);
	const at = active ? done.indexOf(false) : -1;
	return steps.map((step, i) => ({ ...step, state: done[i] ? "done" : i === at ? "current" : "later" }));
}

/** "6 files": how many files a project's worktrees changed, for the Changes card. */
export const filesCount = (n: number): string => count(n, "file");

/** "4 of 9 steps" beside the Progress heading (the bar under it says how many are done and in progress); empty without a plan. */
export const stepsDone = (done: number, total: number, unit = "steps"): string => (total > 0 ? `${done} of ${total} ${unit}` : "");

export interface PlanRow {
	text: string;
	state: "done" | "current" | "blocked" | "later";
}

const ROW_STATE = { done: "done", in_progress: "current", blocked: "blocked", pending: "later" } as const;

/** The plan's steps in order with their state (`projectPlan`: the progress file's, else the agent's to-do list's). Several can be `current` at once. */
export function planRows(container: Pick<ContainerDto, "progress" | "plan">): PlanRow[] {
	return (projectPlan(container)?.steps ?? []).map((step) => ({ text: step.text, state: ROW_STATE[step.status] }));
}

/** How many steps the Progress card lists before "Show N more steps". */
export const PLAN_SHOWN = 6;

/**
 * Which steps the Progress card shows while folded: every step being worked on or waiting for an answer (several at
 * once when the agent hands work to others), the two done before them and the two that come next, filled up to
 * `PLAN_SHOWN` with what was done earlier. In the plan's order.
 */
export function planWindow(rows: PlanRow[], shown = PLAN_SHOWN): { rows: PlanRow[]; more: number } {
	if (rows.length <= shown) return { rows, more: 0 };
	const first = rows.findIndex((row) => row.state !== "done");
	const at = first < 0 ? rows.length : first;
	const keep = new Set(rows.flatMap((row, i) => (row.state === "current" || row.state === "blocked" ? [i] : [])));
	// Nearest first: what was just done, and what comes next.
	const before = Array.from({ length: at }, (_, i) => at - 1 - i);
	const later = rows.flatMap((row, i) => (row.state === "later" ? [i] : []));
	for (const i of [...before.slice(0, 2), ...later.slice(0, 2)]) keep.add(i);
	for (const i of [...before.slice(2), ...later.slice(2)]) if (keep.size < shown) keep.add(i);
	const kept = rows.filter((_, i) => keep.has(i));
	return { rows: kept, more: rows.length - kept.length };
}

export interface CriterionRow {
	text: string;
	priority: CriterionPriority;
	/** The `###` heading it sits under in the spec's Acceptance criteria; null outside one. */
	area: string | null;
	tags: string[];
	/** `met` ticked; `open` not yet; `blocked` failing on the base branch too, so not this project's to fix; `skipped` someone skipped it. */
	state: "met" | "open" | "blocked" | "skipped";
	/** The agent's "Open: why", or for a blocked one the base branch it fails on. */
	reason: string | null;
	/** When it was ticked through `yard criteria tick`, and on which commits. */
	tick: { at: string; commits: Record<string, string> } | null;
	/** Who skipped it, when, and why (`skipped` only). */
	skip?: { by: string | null; at: string; reason: string | null } | null;
}

const sameText = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The Criteria card's rows: every criterion of the spec in its order (`specOutline`), with the agent's reason for an
 * open one and the commits a ticked one was verified on. Before the spec has been read, what the project reports: its
 * stored ticks, then its open criteria.
 */
export function criteriaRows(outline: SpecOutline["criteria"], criteria: Pick<ContainerDto["criteria"], "open" | "ticks"> & { skipped?: ContainerDto["criteria"]["skipped"]; breakdown?: ContainerDto["criteria"]["breakdown"] }): CriterionRow[] {
	const open = new Map(criteria.open.map((item) => [sameText(item.text), item]));
	const ticks = new Map(criteria.ticks.map((tick) => [sameText(tick.text), tick]));
	const skips = new Map((criteria.skipped ?? []).map((item) => [sameText(item.text), item]));
	/** Before the spec is read, a met or skipped criterion's priority is not known: the spec's default. */
	const unknown: Marks = { priority: criteria.breakdown?.marked ? "should" : "must", area: null, tags: [] };
	const row = (text: string, done: boolean, marks: Marks): CriterionRow => {
		const skip = done ? undefined : skips.get(sameText(text));
		if (skip) return { text, ...marks, state: "skipped", reason: null, tick: null, skip: { by: skip.by?.name ?? null, at: skip.at, reason: skip.reason } };
		const item = done ? undefined : open.get(sameText(text));
		const tick = done ? ticks.get(sameText(text)) : undefined;
		const blocked = item?.blocked;
		return {
			text,
			...marks,
			state: done ? "met" : blocked ? "blocked" : "open",
			reason: item?.reason ?? (blocked ? `Also fails on ${baseName(blocked.branch)}` : null),
			tick: tick ? { at: tick.tickedAt, commits: tick.commits } : null,
		};
	};
	if (outline.length > 0) return outline.map((item) => row(item.text, item.done, { priority: item.priority, area: item.area, tags: item.tags }));
	return [
		...criteria.ticks.map((tick) => row(tick.text, true, unknown)),
		...criteria.open.map((item) => row(item.text, false, { priority: item.priority ?? "must", area: item.area ?? null, tags: item.tags ?? [] })),
		...(criteria.skipped ?? []).map((item) => row(item.text, false, unknown)),
	];
}

type Marks = Pick<CriterionRow, "priority" | "area" | "tags">;

/** Met, total and skipped criteria of one priority, one area or one tag. */
export interface CriteriaCount {
	done: number;
	total: number;
	skipped: number;
}

/** The Criteria card's and the Plan tab's summary: by priority, by area (in the spec's order) and by tag. */
export interface CriteriaSummary {
	/** Some criterion is a should or a nice-to-have: the spec ranks them, and only must-haves hold up the merge. */
	ranked: boolean;
	priorities: Record<CriterionPriority, CriteriaCount>;
	/** `name` null: criteria outside any `###` area. `mustOpen`: open must-haves, blocked ones included. */
	areas: (CriteriaCount & { name: string | null; mustOpen: number })[];
	tags: { tag: string; open: number; total: number }[];
}

const isOpenRow = (row: CriterionRow) => row.state === "open" || row.state === "blocked";

/**
 * The rows counted by priority, area and tag. Before the spec has been read (no outline), the breakdown the project
 * reports; without one either, every criterion a must-have, as the counts say.
 */
export function criteriaSummary(rows: CriterionRow[], read: boolean, stored?: { done: number; total: number; skipped?: unknown[]; breakdown?: ContainerDto["criteria"]["breakdown"] }): CriteriaSummary {
	const count = (): CriteriaCount => ({ done: 0, total: 0, skipped: 0 });
	if (!read && stored) {
		const b = stored.breakdown;
		if (b) return { ranked: b.priorities.should.total + b.priorities.nice.total > 0, priorities: b.priorities, areas: b.areas, tags: b.tags };
		const skipped = stored.skipped?.length ?? 0;
		return { ranked: false, priorities: { must: { done: stored.done, total: stored.total, skipped }, should: count(), nice: count() }, areas: [{ name: null, done: stored.done, total: stored.total, skipped, mustOpen: Math.max(0, stored.total - stored.done - skipped) }], tags: [] };
	}
	const priorities = { must: count(), should: count(), nice: count() };
	const areas = new Map<string | null, CriteriaSummary["areas"][number]>();
	const tags = new Map<string, { tag: string; open: number; total: number }>();
	for (const row of rows) {
		const add = (c: CriteriaCount) => {
			c.total++;
			if (row.state === "met") c.done++;
			if (row.state === "skipped") c.skipped++;
		};
		add(priorities[row.priority]);
		const area = areas.get(row.area) ?? { name: row.area, ...count(), mustOpen: 0 };
		add(area);
		if (row.priority === "must" && isOpenRow(row)) area.mustOpen++;
		areas.set(row.area, area);
		for (const name of row.tags) {
			const tag = tags.get(name) ?? { tag: name, open: 0, total: 0 };
			tag.total++;
			if (isOpenRow(row)) tag.open++;
			tags.set(name, tag);
		}
	}
	return { ranked: priorities.should.total + priorities.nice.total > 0, priorities, areas: [...areas.values()], tags: [...tags.values()].sort((a, b) => a.tag.localeCompare(b.tag)) };
}

/** Criteria of a count neither met nor skipped. */
export const countLeft = (c: CriteriaCount) => Math.max(0, c.total - c.done - c.skipped);

/** What the Criteria card says about where the project stands, in one line: `head` in bold, then `text`. */
export interface CriteriaVerdict {
	tone: "ok" | "warn";
	head: string;
	text: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Whether the important criteria are met: open must-haves hold up the merge (warn); with every must met, open shoulds
 * and nice-to-haves are only listed in the pull request. `open`: the open rows, to name the nice-to-haves. Null for a
 * spec that does not rank its criteria.
 */
export function criteriaVerdict(summary: CriteriaSummary, open: CriterionRow[] = []): CriteriaVerdict | null {
	if (!summary.ranked) return null;
	const must = countLeft(summary.priorities.must);
	const should = countLeft(summary.priorities.should);
	const nice = countLeft(summary.priorities.nice);
	if (must > 0) return { tone: "warn", head: `${plural(must, "must-have is", "must-haves are")} open.`, text: "Merging waits for them; shoulds and nice-to-haves don't." };
	if (should > 0) return { tone: "ok", head: "Every must-have is met.", text: `${plural(should, "should", "shoulds")}${nice ? ` and ${plural(nice, "nice-to-have", "nice-to-haves")}` : ""} ${should + nice === 1 ? "is" : "are"} open: they don't hold up the merge, and the pull request lists them.` };
	if (nice > 0) {
		const names = open.filter((row) => row.priority === "nice").map((row) => row.text.replace(/[.\s]+$/, ""));
		return { tone: "ok", head: "Every must-have and should is met.", text: `${plural(nice, "nice-to-have is", "nice-to-haves are")} open${names.length ? `: ${names.join(", ")}` : ""}. They don't hold up the pull request; it lists them.` };
	}
	return { tone: "ok", head: "Every criterion is met.", text: "" };
}

/** The open criteria the card lists: the open must-haves, or once none is open, every open one ("Still open"). */
export function openToList(rows: CriterionRow[]): { label: "Open must-haves" | "Still open"; rows: CriterionRow[] } {
	const open = rows.filter(isOpenRow);
	const musts = open.filter((row) => row.priority === "must");
	return musts.length ? { label: "Open must-haves", rows: musts } : { label: "Still open", rows: open };
}

/** What the Plan tab narrows the criteria to. `state` is the tab's one filter for steps and criteria. */
export interface CriteriaFilter {
	state: "all" | "open" | "needs" | "done";
	priority: CriterionPriority | "all";
	/** Selected tag chips: a criterion with any of them. */
	tags: string[];
	/** The search: words in the text, or `#tag` (a tag starting with it). */
	query: string;
}

/** The rows a filter keeps, in the spec's order. A criterion never waits on a person: "Needs you" keeps none. */
export function filterCriteria(rows: CriterionRow[], filter: CriteriaFilter): CriterionRow[] {
	const wanted = filter.query.trim().toLowerCase();
	const tag = wanted.startsWith("#") ? wanted.slice(1) : null;
	return rows.filter((row) => {
		if (filter.state === "open" && !isOpenRow(row)) return false;
		if (filter.state === "done" && row.state !== "met") return false;
		if (filter.state === "needs") return false;
		if (filter.priority !== "all" && row.priority !== filter.priority) return false;
		if (filter.tags.length && !row.tags.some((t) => filter.tags.includes(t))) return false;
		if (tag !== null) return tag === "" || row.tags.some((t) => t.startsWith(tag));
		return !wanted || row.text.toLowerCase().includes(wanted) || row.tags.some((t) => `#${t}` === wanted || t === wanted);
	});
}

/** A group of the Plan tab's criteria: an area, a priority, or (grouped by nothing) Open / Met / Skipped. */
export interface CriteriaGroup {
	id: string;
	label: string;
	rows: CriterionRow[];
	/** Of the whole group, not only the rows shown: met, total and open must-haves. */
	done: number;
	total: number;
	mustOpen: number;
}

const PRIORITY_NAMES = { must: "Must", should: "Should", nice: "Nice to have" } as const;

/**
 * The shown rows in groups: by area in the spec's order (criteria outside any area last, as "Other", or "All
 * criteria" when the spec has no areas), by priority, or by state as the tab always grouped them. The counts are the
 * group's in `all`, so a filter does not change "3 of 5 met". Empty groups are left out.
 */
export function groupCriteria(shown: CriterionRow[], all: CriterionRow[], by: "area" | "priority" | "none"): CriteriaGroup[] {
	const counted = (id: string, label: string, rows: CriterionRow[], of: CriterionRow[]): CriteriaGroup => ({
		id,
		label,
		rows,
		done: of.filter((row) => row.state === "met").length,
		total: of.length,
		mustOpen: of.filter((row) => row.priority === "must" && isOpenRow(row)).length,
	});
	if (by === "priority") return CRITERION_ORDER.map((p) => counted(p, PRIORITY_NAMES[p], shown.filter((row) => row.priority === p), all.filter((row) => row.priority === p))).filter((g) => g.rows.length);
	if (by === "none") {
		return [
			counted("open", "Open", shown.filter(isOpenRow), all.filter(isOpenRow)),
			counted("met", "Met", shown.filter((row) => row.state === "met"), all.filter((row) => row.state === "met")),
			counted("skipped", "Skipped", shown.filter((row) => row.state === "skipped"), all.filter((row) => row.state === "skipped")),
		].filter((g) => g.rows.length);
	}
	const names = [...new Set(all.map((row) => row.area))].sort((a, b) => (a === null ? 1 : 0) - (b === null ? 1 : 0));
	const named = names.some((name) => name !== null);
	return names
		.map((name) => counted(`area:${name ?? ""}`, name ?? (named ? "Other" : "All criteria"), shown.filter((row) => row.area === name), all.filter((row) => row.area === name)))
		.filter((g) => g.rows.length);
}

const CRITERION_ORDER: CriterionPriority[] = ["must", "should", "nice"];

/** How many criteria the Criteria card lists before "Show N more criteria". */
export const CRITERIA_SHOWN = 6;

/** Which criteria the Criteria card shows while folded: the ones still open first, filled up with met ones. In the spec's order. */
export function criteriaWindow(rows: CriterionRow[], shown = CRITERIA_SHOWN): { rows: CriterionRow[]; more: number } {
	if (rows.length <= shown) return { rows, more: 0 };
	const keep = new Set(rows.flatMap((row, i) => (row.state === "met" || row.state === "skipped" ? [] : [i])).slice(0, shown));
	for (let i = 0; i < rows.length && keep.size < shown; i++) keep.add(i);
	const kept = rows.filter((_, i) => keep.has(i));
	return { rows: kept, more: rows.length - kept.length };
}

/** What a project is linked to: its source doc (when it is not listed) first, then the items it was started with. */
export interface LinkedItemRef {
	kind: "doc" | "prototype" | "file" | "project" | "research";
	id: string;
	label?: string;
}

export function linkedItemsOf(container: { sourceDocId?: string | null; linkedItems?: LinkedItemRef[] | null }): LinkedItemRef[] {
	const items = container.linkedItems ?? [];
	const source = container.sourceDocId;
	return source && !items.some((item) => item.kind === "doc" && item.id === source) ? [{ kind: "doc", id: source }, ...items] : items;
}

/** One row of what a project was given beside its blocks (`container.context`): a doc, a file, what Yard wrote for a stat. */
export interface GivenRow {
	key: string;
	kind: string;
	title: string;
	icon: "file-text" | "file" | "activity" | "table" | "square-dashed";
	files: string[];
	/** What pulled it in, by title; absent when it was given. */
	from?: string;
}

const GIVEN_ICON: Record<string, GivenRow["icon"]> = { Doc: "file-text", File: "file", Monitor: "activity", Stat: "table" };

/**
 * What a project was given that is not a block on its canvas (those are listed as its blocks): the docs and files
 * copied into it with what they depend on, from its manifest, in the order they were given.
 */
export function givenRows(context: readonly { key: string; kind: string; title: string; via?: string; files: string[] }[]): GivenRow[] {
	const titles = new Map(context.map((entry) => [entry.key, entry.title]));
	return context
		.filter((entry) => !entry.key.startsWith("block:") && entry.files.length > 0)
		.map((entry) => ({ key: entry.key, kind: entry.kind, title: entry.title, icon: GIVEN_ICON[entry.kind] ?? "square-dashed", files: entry.files, ...(entry.via && titles.has(entry.via) ? { from: titles.get(entry.via)! } : {}) }));
}

/** The projects (not closed) linked to one item: started from it as their source doc, or with it in their context. */
export function projectsLinkedTo<T extends { id: string; closedAt?: string | null; sourceDocId?: string | null; linkedItems?: LinkedItemRef[] | null }>(containers: readonly T[], kind: LinkedItemRef["kind"], id: string): T[] {
	return containers.filter((container) => !container.closedAt && container.id !== id && linkedItemsOf(container).some((item) => item.kind === kind && item.id === id));
}

/** "2 docs, 1 prototype" for the Linked section's count. */
export function linkedLine(items: readonly LinkedItemRef[]): string {
	const names: Record<LinkedItemRef["kind"], [string, string]> = { doc: ["doc", "docs"], prototype: ["prototype", "prototypes"], file: ["file", "files"], project: ["project", "projects"], research: ["research", "research"] };
	return (Object.keys(names) as LinkedItemRef["kind"][])
		.map((kind) => [kind, items.filter((item) => item.kind === kind).length] as const)
		.filter(([, n]) => n > 0)
		.map(([kind, n]) => count(n, names[kind][0], names[kind][1]))
		.join(", ");
}
