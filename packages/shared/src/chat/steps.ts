/**
 * What an agent proposes and reports in fenced blocks, next to `chat-questions`:
 *
 *   ```json chat-steps
 *   [{ "id": "s1", "title": "Write the migration", "task": "…", "rule": "Writing code" },
 *    { "id": "s2", "title": "Review it", "task": "…", "agent": "Codex", "after": ["s1"] }]
 *   ```
 *
 * Steps with no `after` run side by side, each of the others once those it names are done; `after` can only name an
 * earlier step, so there is no cycle to run into. The person edits them and starts them (`StepsCard`).
 *
 *   ```json chat-findings
 *   [{ "finding": "The retry drops the key", "by": "Codex", "verdict": "confirmed", "path": "src/a.ts", "line": 12 }]
 *   ```
 */
export interface ChatStep {
	id: string;
	title: string;
	/** All the child is told: it does not get this chat's history. */
	task: string;
	/** The rule that picks who does it, by name; none: the workspace's default. */
	rule?: string;
	/** One agent, by name, instead of a rule. */
	agent?: string;
	/** The earlier steps it waits for. */
	after?: string[];
}

export const FINDING_VERDICTS = ["confirmed", "rejected", "unsure"] as const;

export interface ChatFinding {
	finding: string;
	/** Who found it. */
	by?: string;
	verdict: (typeof FINDING_VERDICTS)[number];
	path?: string;
	line?: number;
	note?: string;
}

const MAX_STEPS = 20;
const MAX_FINDINGS = 100;

const clip = (value: unknown, max: number): string | undefined => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined);

/** The JSON array in a reply's `fence`, or nothing. A bare array and `{ "<key>": [...] }` are both taken: models write either. */
function fenced(text: string, fence: string, key: string): unknown[] {
	if (!text.includes(fence)) return [];
	const match = text.match(new RegExp("```json\\s+" + fence + "\\s*\\n([\\s\\S]*?)\\n```", "i"));
	if (!match) return [];
	try {
		const parsed = JSON.parse(match[1]!) as unknown;
		if (Array.isArray(parsed)) return parsed;
		const inner = (parsed as Record<string, unknown> | null)?.[key];
		return Array.isArray(inner) ? inner : [];
	} catch {
		return [];
	}
}

/** The steps in a reply, or an empty list. Malformed entries are dropped, never thrown on. */
export function parseChatSteps(text: string): ChatStep[] {
	const out: ChatStep[] = [];
	for (const raw of fenced(text, "chat-steps", "steps")) {
		if (!raw || typeof raw !== "object") continue;
		const r = raw as Record<string, unknown>;
		const title = clip(r.title, 200);
		const task = clip(r.task, 20_000) ?? title;
		if (!task) continue;
		const id = (clip(r.id, 60) ?? `s${out.length + 1}`).replace(/[^A-Za-z0-9_-]/g, "-");
		if (out.some((s) => s.id === id)) continue;
		const rule = clip(r.rule, 80);
		const agent = clip(r.agent, 80);
		const after = (Array.isArray(r.after) ? r.after : []).filter((a): a is string => typeof a === "string" && out.some((s) => s.id === a));
		out.push({ id, title: title ?? task.slice(0, 200), task, ...(rule ? { rule } : {}), ...(agent ? { agent } : {}), ...(after.length ? { after } : {}) });
		if (out.length === MAX_STEPS) break;
	}
	return out;
}

/** The findings in a reply, or an empty list. An unknown verdict is `unsure`: a finding is not lost over a word. */
export function parseChatFindings(text: string): ChatFinding[] {
	const out: ChatFinding[] = [];
	for (const raw of fenced(text, "chat-findings", "findings")) {
		if (!raw || typeof raw !== "object") continue;
		const r = raw as Record<string, unknown>;
		const finding = clip(r.finding, 2_000);
		if (!finding) continue;
		const by = clip(r.by, 80);
		const path = clip(r.path, 500);
		const note = clip(r.note, 2_000);
		const verdict = FINDING_VERDICTS.find((v) => v === r.verdict) ?? "unsure";
		const line = typeof r.line === "number" && Number.isInteger(r.line) && r.line > 0 ? r.line : undefined;
		out.push({ finding, verdict, ...(by ? { by } : {}), ...(path ? { path } : {}), ...(line ? { line } : {}), ...(note ? { note } : {}) });
		if (out.length === MAX_FINDINGS) break;
	}
	return out;
}

/** The reply without its steps and findings fences, which are drawn as a card and a table. */
export const stripChatSteps = (text: string): string => text.replace(/```json\s+chat-(?:steps|findings)\s*\n[\s\S]*?\n```/gi, "").trim();
