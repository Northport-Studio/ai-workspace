/**
 * The Code app opened for an item (`?item=SHED-41`, the item's Open in Code): which item, its project (container) and
 * the worktrees of that project stacked in the column, the agent working in it (the header's presence pill, Pause),
 * and the small readings the editor bar makes of the open file (the symbol the caret is in, Ask about selection's
 * question, a link to a line). The readings are pure; `ItemCode` loads the item and pauses its agent.
 */
import type { components } from "@yard/shared/client";
import type { Item, ItemLookup, TestRun } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

type Container = components["schemas"]["Container"];

const AGENT: Record<string, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor", fake: "Test agent" };

/** What the header's presence pill says: who, doing what, where, and how far along (0–100) when that is known. */
export interface Presence {
	who: string;
	/** The agent's provider (`claude`), for its mark; null when the project does not say. */
	provider: string | null;
	doing: string;
	where: string | null;
	percent: number | null;
	/** The agent's turn can be stopped (Pause): it is working now and its chat is known. */
	pausable: boolean;
}

const WORKING = new Set(["running", "background"]);

/** The newest test run still going, of the project's runs. */
function runningTests(runs: readonly TestRun[]): TestRun | null {
	let found: TestRun | null = null;
	for (const run of runs) if (run.state === "running" && (!found || run.startedAt > found.startedAt)) found = run;
	return found;
}

/**
 * The agent working in an item's project, for the header: "running tests 3 of 5" with how far while a test run is
 * going, else its activity line or last action, with how many of its plan's steps are done. Null while it is idle.
 */
export function presenceOf(container: Pick<Container, "agentState" | "activity" | "testRuns" | "progress" | "chatId" | "agent"> | null, machine: string | null): Presence | null {
	if (!container || !(WORKING.has(container.agentState) || container.agentState === "awaiting_input")) return null;
	const provider = container.agent?.provider ?? null;
	const who = AGENT[provider ?? ""] ?? "The agent";
	const pausable = WORKING.has(container.agentState) && !!container.chatId;
	if (container.agentState === "awaiting_input") return { who, provider, doing: "is waiting for you", where: machine, percent: null, pausable: false };
	const tests = runningTests(container.testRuns ?? []);
	if (tests) {
		const done = tests.passed + tests.failed + tests.skipped;
		const total = tests.total;
		return { who, provider, doing: total ? `running ${tests.label} ${Math.min(done + 1, total)} of ${total}` : `running ${tests.label}`, where: machine, percent: total ? Math.round((done / total) * 100) : null, pausable };
	}
	const steps = (container.progress?.phases ?? []).flatMap((phase) => phase.steps);
	const percent = steps.length ? Math.round((steps.filter((step) => step.status === "done").length / steps.length) * 100) : null;
	const doing = container.activity?.text || container.progress?.lastAction || "is working";
	return { who, provider, doing: lowerFirst(doing), where: machine, percent, pausable };
}

const lowerFirst = (text: string) => (/^[A-Z][a-z]/.test(text) ? text[0]!.toLowerCase() + text.slice(1) : text);

/** A canvas note's file (`canvas/blk_….md`): the block's id, so the tree can show the note's title. */
export function canvasBlockId(path: string): string | null {
	return /^canvas\/(blk_[a-z0-9]+)\.md$/i.exec(path)?.[1] ?? null;
}

// Declarations a caret can be inside of, most specific first; `name` is what the crumb shows.
const DECLARATIONS: { re: RegExp; call: boolean }[] = [
	{ re: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/, call: true },
	{ re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/, call: true },
	{ re: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:class|interface|enum)\s+([A-Za-z_$][\w$]*)/, call: false },
	{ re: /^\s*(?:(?:public|private|protected|static|readonly|override|async|get|set)\s+)*#?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^{]+)?\{\s*$/, call: true },
	{ re: /^\s*(?:pub\s+)?(?:async\s+)?(?:fn|def|func)\s+([A-Za-z_][\w]*)/, call: true },
];
const KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "return", "function", "else", "do", "with"]);

/**
 * The function, method or class the caret is in (`onHotReload()`), read from the lines above it: the nearest
 * declaration at a smaller indent than the caret's line, or at the caret's own line. Null at the top level.
 */
export function enclosingSymbol(text: string, line: number): string | null {
	const lines = text.split("\n");
	const at = Math.min(Math.max(1, line), lines.length) - 1;
	const indentOf = (s: string) => /^\s*/.exec(s)![0].replace(/\t/g, "  ").length;
	const declared = (row: string) => {
		for (const { re, call } of DECLARATIONS) {
			const name = re.exec(row)?.[1];
			if (name && !KEYWORDS.has(name)) return call ? `${name}()` : name;
		}
		return null;
	};
	// Only lines less indented than everything below them so far can hold the caret.
	let limit = Infinity;
	for (let i = at; i >= 0; i--) {
		const row = lines[i]!;
		if (!row.trim()) continue;
		const indent = indentOf(row);
		if (i === at) {
			const own = declared(row);
			if (own) return own;
			limit = indent;
			continue;
		}
		if (indent >= limit) continue;
		const name = declared(row);
		if (name) return name;
		if (indent === 0) return null;
		limit = indent;
	}
	return null;
}

/** Ask about selection's question: where the lines are and the lines themselves, fenced. */
export function selectionQuestion(path: string, range: { from: number; to: number }, text: string): string {
	const where = range.from === range.to ? `${path}:${range.from}` : `${path}:${range.from}-${range.to}`;
	const fence = text.includes("```") ? "````" : "```";
	const lang = /\.([a-z0-9]+)$/i.exec(path)?.[1] ?? "";
	return `About \`${where}\`:\n\n${fence}${lang}\n${text.replace(/\n+$/, "")}\n${fence}\n\n`;
}

/** A link to a line of a file in the Code app: the page's address with `path` and `line`, other parameters kept. */
export function lineLink(url: { href: string }, path: string, line: number): string {
	const next = new URL(url.href);
	next.searchParams.set("path", path);
	next.searchParams.set("line", String(line));
	return next.toString();
}

export interface ItemCodeIO {
	lookup(org: string, key: string): Promise<Item | null>;
	pause(chatId: string): Promise<void>;
}

export const httpItemCodeIO: ItemCodeIO = {
	lookup: async (org, ref) => ((await unwrap(api.GET("/v1/orgs/{org}/items/{ref}", { params: { path: { org, ref }, query: {} } }))) as ItemLookup).item?.item ?? null,
	pause: async (id) => void (await unwrap(api.POST("/v1/chats/{id}/cancel", { params: { path: { id } } }))),
};

/** The item the Code app was opened for: read once per key. */
export class ItemCode {
	item = $state.raw<Item | null>(null);
	error = $state<string | null>(null);
	pausing = $state(false);
	#loaded: string | null = null;

	constructor(private readonly io: ItemCodeIO = httpItemCodeIO) {}

	async load(org: string | undefined, key: string | null): Promise<void> {
		const want = org && key ? `${org}/${key}` : null;
		if (want === this.#loaded) return;
		this.#loaded = want;
		if (!org || !key) {
			this.item = null;
			return;
		}
		try {
			const found = await this.io.lookup(org, key);
			if (this.#loaded !== want) return;
			this.item = found;
			this.error = found ? null : `No item ${key}`;
		} catch (err) {
			if (this.#loaded === want) this.error = errorText(err);
		}
	}

	/** Stops the agent's turn in the item's project; it waits for the next message. */
	async pause(chatId: string, notify: (text: string, tone?: "default" | "error") => void): Promise<void> {
		if (this.pausing) return;
		this.pausing = true;
		try {
			await this.io.pause(chatId);
			notify("Paused. The agent picks up with your next message.");
		} catch (err) {
			notify(errorText(err), "error");
		} finally {
			this.pausing = false;
		}
	}
}

const LANGUAGES: Record<string, string> = {
	ts: "TypeScript", tsx: "TypeScript JSX", mts: "TypeScript", cts: "TypeScript", js: "JavaScript", jsx: "JavaScript JSX", mjs: "JavaScript", cjs: "JavaScript",
	svelte: "Svelte", json: "JSON", md: "Markdown", markdown: "Markdown", css: "CSS", scss: "SCSS", html: "HTML", yml: "YAML", yaml: "YAML", toml: "TOML",
	py: "Python", rs: "Rust", go: "Go", sh: "Shell", sql: "SQL", rb: "Ruby", java: "Java", kt: "Kotlin", swift: "Swift", c: "C", h: "C", cpp: "C++",
};

/** The status bar's name for a file's language: by its extension, "Plain text" for any other. */
export function languageLabel(path: string): string {
	const name = path.split("/").pop() ?? path;
	if (name === "Dockerfile") return "Dockerfile";
	const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
	return LANGUAGES[ext] ?? "Plain text";
}
