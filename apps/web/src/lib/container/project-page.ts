/*
 * What a project's page says about its spec, its worktrees and its context, worked out from the project and the
 * Markdown of its spec. Plain logic, so it can be tested on its own.
 */
import type { components } from "@yard/shared/client";
import { specSummary } from "@yard/shared/canvas";
import type { StatusTone } from "@yard/shared/ui";

type ContainerDto = components["schemas"]["Container"];
type ContainerRepoDto = components["schemas"]["ContainerRepo"];

/** How many criteria the Spec section lists before "Open the spec". */
export const SUMMARY_CRITERIA = 3;

export interface SpecOutline {
	/** The first heading (or first line). */
	title: string;
	/** The first paragraph under it. */
	goal: string;
	/** Every checklist item, in order. */
	criteria: { text: string; done: boolean }[];
}

const FENCE = /^\s*(```|~~~)/;
const TODO = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(\S.*)$/;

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
	let fenced = false;
	for (const line of markdown.split("\n")) {
		if (FENCE.test(line)) {
			fenced = !fenced;
			continue;
		}
		const todo = fenced ? null : TODO.exec(line);
		// An agent's "Open: why" after a criterion is its reason, not part of what is asked.
		if (todo) criteria.push({ text: plain(todo[2]!.replace(/\s+[-–—(]?\s*Open:.*$/, "")), done: todo[1] !== " " });
	}
	return { title: summary.title, goal: summary.paragraph, criteria };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** How many steps the project's plan has: its progress file's, else the agent's to-do list's. */
export function planSteps(container: Pick<ContainerDto, "progress" | "plan">): number {
	const filed = container.progress?.phases.reduce((sum, phase) => sum + phase.steps.length, 0) ?? 0;
	return filed || container.plan.length;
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

/** "3 linked, 9 pinned" beside the Context heading; only what there is. */
export function contextCount(linked: number, pinned: number): string {
	return [linked ? `${linked} linked` : "", pinned ? `${pinned} pinned` : ""].filter(Boolean).join(", ") || "Nothing linked";
}

/** "9 items, 1 left out" on the "From Pinned" row. */
export function pinnedLine(total: number, left: number): string {
	return `${count(total, "item")}${left ? `, ${left} left out` : ""}`;
}

/** The word a block's type is called in a row's tag. */
export const BLOCK_KIND: Record<string, string> = { note: "Note", image: "Image", file: "File", link: "Link", repo: "Repository", code: "Code", context: "Group", tree: "Tree", spec: "Spec", prototype: "Prototype", stat: "Stat", flow: "Flow", cron: "Cron", environment: "Environment", insight: "Stats" };

/** The types of block a project's document holds that the project made rather than was given: its monitors and prototypes. */
export const isMade = (type: string): boolean => type === "flow" || type === "cron" || type === "environment" || type === "prototype";
