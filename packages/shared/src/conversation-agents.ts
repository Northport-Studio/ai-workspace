/**
 * Agents in conversations (spec, Phase 5 items 15–18): how a message asks the writer's own agent (`@claude`), what an
 * answer says it read, and what changed between two versions of a proposal. Pure, shared by the API and the web app.
 */

/** The handle a person writes for each of their own agents. `@claude` always means the writer's own Claude. */
export const AGENT_HANDLES: readonly { provider: string; handle: string; name: string }[] = [
	{ provider: "claude", handle: "claude", name: "Claude" },
	{ provider: "codex", handle: "codex", name: "Codex" },
	{ provider: "cursor", handle: "cursor", name: "Cursor" },
	{ provider: "grok", handle: "grok", name: "Grok" },
	{ provider: "fake", handle: "fake-agent", name: "Fake agent" },
];

/** How many messages before the one asked in an agent reads by default (the whole thread when asked in a thread). */
export const AGENT_READ_DEFAULT = 8;
/** The most `yard conversation read` gives in one call. */
export const AGENT_READ_MAX = 200;

/** Text without code: a handle in backticks or a fenced block is not a mention. */
const withoutCode = (body: string): string => body.replace(/```[\s\S]*?```/g, " ").replace(/`[^`\n]*`/g, " ");

/** The providers a message mentions (`@claude`, `@Codex`), in order, each once. References (`[[…]](…)`) are not mentions. */
export function agentHandlesIn(body: string): string[] {
	const text = withoutCode(body).replace(/\[\[[^\]]*\]\]\([^)]*\)/g, " ");
	const out: string[] = [];
	for (const m of text.matchAll(/(^|[^\w@.])@([a-z][\w-]*)/gi)) {
		const handle = m[2]!.toLowerCase();
		const agent = AGENT_HANDLES.find((a) => a.handle === handle);
		if (agent && !out.includes(agent.provider)) out.push(agent.provider);
	}
	return out;
}

/** "Claude · Alex's agent": how an agent's message is signed. */
export const agentSignature = (provider: string, person: string): string => `${AGENT_HANDLES.find((a) => a.provider === provider)?.name ?? provider} · ${person}'s agent`;

/** One extra read an agent made through `yard conversation read`. */
export interface AgentRead {
	conversation: string;
	before: number | null;
	count: number;
	thread?: boolean;
}

/**
 * What an answer says it read: the window it was given (the last messages here, or the thread), the things those
 * messages reference, and every `yard conversation read` it made itself.
 */
export function readLines(input: { recent: number; thread: boolean; refs: readonly string[]; reads: readonly AgentRead[]; here: string }): string[] {
	const out: string[] = [input.thread ? "this thread" : input.recent === 0 ? "the message it was asked in" : `the last ${input.recent} message${input.recent === 1 ? "" : "s"} here`];
	for (const ref of input.refs) if (!out.includes(ref)) out.push(ref);
	for (const read of input.reads) {
		const where = read.conversation === input.here ? "here" : read.conversation;
		out.push(`${read.count} older message${read.count === 1 ? "" : "s"} ${where}${read.before !== null ? ` before #${read.before}` : ""} (yard conversation read)`);
	}
	return out;
}

/** The "Read: …" line under an answer. */
export const readLine = (lines: readonly string[]): string => (lines.length ? `Read: ${lines.join(", ")}` : "");

/** One field that changed between two versions of a proposal. */
export interface ProposalChange {
	field: string;
	before: string;
	after: string;
}

const shown = (value: unknown): string => {
	if (value === undefined || value === null || value === "") return "";
	if (Array.isArray(value)) return value.map((v) => (typeof v === "object" && v ? Object.values(v as Record<string, unknown>).filter((x) => x !== undefined && x !== "").join(" ") : String(v))).join(", ");
	if (typeof value === "object") return JSON.stringify(value);
	return String(value);
};

/** What changed between two versions of a proposal's fields, field by field, in the order of the newer one. */
export function proposalDiff(before: Record<string, unknown> | null, after: Record<string, unknown>): ProposalChange[] {
	if (!before) return [];
	const fields = [...new Set([...Object.keys(after), ...Object.keys(before)])];
	const out: ProposalChange[] = [];
	for (const field of fields) {
		const a = shown(before[field]);
		const b = shown(after[field]);
		if (a !== b) out.push({ field, before: a, after: b });
	}
	return out;
}

/**
 * A proposal card's buttons for this viewer. Live updates of a project's conversation reach everyone with the same
 * card, so the viewer's own flags are worked out again from who asked and who owns the project.
 */
export function proposalAs<T extends { kind: string; state: string; askedBy: { id: string }; owner: { id: string } | null; mayConfirm: boolean; mayDecide: boolean; mayUndo: boolean }>(card: T, me: string): T {
	const change = card.kind === "change";
	return {
		...card,
		mayConfirm: !change && card.state === "proposed" && card.askedBy.id === me,
		mayDecide: change && card.state === "proposed" && card.owner?.id === me,
		mayUndo: change && card.state === "applied" && card.owner?.id === me,
	};
}

/** Approval rules: does a standing rule of the owner let this person's change in this thread through without asking? */
export function ruleAllows(rules: readonly { forUserId: string; scope: "thread" | "project" | "once_per_thread"; threadRootId: string | null }[], input: { userId: string; threadRootId: string | null; askedBeforeInThread: boolean }): boolean {
	return rules.some((rule) => {
		if (rule.forUserId !== input.userId) return false;
		if (rule.scope === "project") return true;
		if (rule.scope === "thread") return !!input.threadRootId && rule.threadRootId === input.threadRootId;
		// Ask once per thread: the first change in each thread asks, the rest of that thread goes through.
		return !!input.threadRootId && input.askedBeforeInThread;
	});
}
