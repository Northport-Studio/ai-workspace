import { type GoalCriterion, type GoalDecisions, type GoalDiffLine, type GoalPlan, goalConfidence } from "@yard/shared/contract";
import { decisionsInMarkdown } from "@yard/shared/doc";
import { cleanSlug } from "../naming.ts";

/** The areas goal.md starts with: the interview goes through them in this order. */
export const GOAL_SECTIONS = ["Product and scope", "Scale", "Data", "Hosting", "Security", "UI", "Testing", "Mobile", "Limits"] as const;

/** A goal's title from its sentence: the part before the first colon or full stop, at most 80 characters, cut at a word. */
export function goalTitle(statement: string): string {
	const line = (statement.trim().split("\n")[0] ?? "").replace(/\s+/g, " ").trim();
	const head = (line.split(/[:.!?](\s|$)/)[0] ?? line).trim() || "A goal";
	if (head.length <= 80) return head;
	const cut = head.slice(0, 79);
	const at = cut.lastIndexOf(" ");
	return `${(at > 40 ? cut.slice(0, at) : cut).replace(/[\s,;:-]+$/, "")}…`;
}

/** A goal's directory name under `goals/`: from its title, made unique with a number. */
export function goalSlug(title: string, taken: (slug: string) => boolean): string {
	const base = cleanSlug(title.toLowerCase(), 40) || "goal";
	if (!taken(base)) return base;
	for (let n = 2; n < 1000; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`;
	return `${base}-${Date.now().toString(36)}`;
}

/** goal.md as a new goal starts it: the sentence, then one section per area with an empty Decisions block. */
export function goalPage(statement: string): string {
	const quote = statement
		.trim()
		.split("\n")
		.map((line) => `> ${line}`.trimEnd())
		.join("\n");
	const sections = GOAL_SECTIONS.map((name) => `## ${name}\n\n\`\`\`decisions\n\`\`\``);
	return [quote, ...sections].join("\n\n");
}

/** What goal.md's Decisions blocks say, counted (see `GoalDecisions`). */
export function countDecisions(markdown: string): GoalDecisions {
	const blocks = decisionsInMarkdown(markdown);
	const sections = new Map<string, { section: string; total: number; decided: number; open: number; limits: number }>();
	const assumed: GoalDecisions["assumed"] = [];
	const openRows: GoalDecisions["openRows"] = [];
	const limitRows: GoalDecisions["limitRows"] = [];
	for (const block of blocks) {
		const counts = sections.get(block.section) ?? { section: block.section, total: 0, decided: 0, open: 0, limits: 0 };
		for (const row of block.rows) {
			const item = { section: block.section, ...row };
			counts.total++;
			if (row.state === "open") {
				counts.open++;
				openRows.push(item);
			} else if (row.state === "limit") {
				counts.limits++;
				limitRows.push(item);
			} else {
				counts.decided++;
				if (row.state === "assumed") assumed.push(item);
			}
		}
		sections.set(block.section, counts);
	}
	const all = [...sections.values()];
	const total = all.reduce((n, s) => n + s.total, 0);
	const decided = all.reduce((n, s) => n + s.decided, 0);
	const open = all.reduce((n, s) => n + s.open, 0);
	const limits = all.reduce((n, s) => n + s.limits, 0);
	const readiness = total - limits > 0 ? decided / (total - limits) : 0;
	return { total, decided, open, limits, readiness, confidence: goalConfidence(readiness), sections: all, assumed, openRows, limitRows };
}

/** A plan's stages with their criteria as objects. */
export function normalizePlan(plan: GoalPlan): { title: string; criteria: GoalCriterion[] }[] {
	return plan.stages.map((stage) => ({ title: stage.title, criteria: stage.criteria.map((c) => (typeof c === "string" ? { text: c } : c)) }));
}

/**
 * What changed between two plans, as lines: a new stage (`+ Stage 2: Threads`), a stage renamed (`~`), criteria added
 * to or removed from a stage (`+`/`-`), a stage dropped (`-`). Stages are matched by their place in the plan.
 */
export function planDiff(before: { title: string; criteria: GoalCriterion[] }[], after: { title: string; criteria: GoalCriterion[] }[]): GoalDiffLine[] {
	const lines: GoalDiffLine[] = [];
	const n = Math.max(before.length, after.length);
	for (let i = 0; i < n; i++) {
		const was = before[i];
		const now = after[i];
		const name = (s: { title: string }) => `Stage ${i + 1}: ${s.title}`;
		if (!was && now) {
			lines.push({ op: "+", text: `${name(now)} (${now.criteria.length} criteria)` });
			continue;
		}
		if (was && !now) {
			lines.push({ op: "-", text: name(was) });
			continue;
		}
		if (!was || !now) continue;
		if (was.title !== now.title) lines.push({ op: "~", text: `${name(was)} is now “${now.title}”` });
		const had = new Set(was.criteria.map((c) => c.text));
		const has = new Set(now.criteria.map((c) => c.text));
		const added = now.criteria.filter((c) => !had.has(c.text));
		const removed = was.criteria.filter((c) => !has.has(c.text));
		if (added.length) lines.push({ op: "+", text: `${name(now)}: ${added.map((c) => c.text).join("; ")}` });
		if (removed.length) lines.push({ op: "-", text: `${name(now)}: ${removed.map((c) => c.text).join("; ")}` });
	}
	return lines.slice(0, 40).map((l) => ({ ...l, text: l.text.slice(0, 500) }));
}

/** Removes the `## heading` section (up to the next heading of the same or a higher level) from a Markdown page. */
export function removeSection(markdown: string, heading: string): { text: string; removed: boolean } {
	const lines = markdown.split("\n");
	const at = lines.findIndex((line) => /^#{1,6}\s/.test(line) && line.replace(/^#{1,6}\s+/, "").trim() === heading.trim());
	if (at < 0) return { text: markdown, removed: false };
	const level = lines[at]!.match(/^#+/)![0].length;
	let end = lines.length;
	let fence = false;
	for (let i = at + 1; i < lines.length; i++) {
		if (/^(```|~~~)/.test(lines[i]!)) fence = !fence;
		if (fence) continue;
		const m = lines[i]!.match(/^(#{1,6})\s/);
		if (m && m[1]!.length <= level) {
			end = i;
			break;
		}
	}
	const kept = [...lines.slice(0, at), ...lines.slice(end)];
	return { text: kept.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd(), removed: true };
}

/** "31 h of agent time", "45 min of agent time". */
export function agentTimeText(ms: number): string {
	const minutes = Math.round(ms / 60_000);
	if (minutes < 60) return `${minutes} min`;
	const hours = ms / 3_600_000;
	return `${hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours)} h`;
}
