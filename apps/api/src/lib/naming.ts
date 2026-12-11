import { containerBranch, newId, slugify } from "@yard/shared";
import type { AgentEvent } from "@yard/shared/contract";
import type { AppDeps } from "../deps.ts";
import type { ResolvedAgent } from "./agents.ts";

/**
 * AI names for a new project: a short title and a `<slug>` branch (`fix-`/`docs-` kept in front),
 * asked of a cheap model with no tools through the agent runtime in the
 * project's box. Ported from Eye of Horus (`branch-rename.ts`): one short
 * question, a strict parse, and the plain `slug.ts` name stays whenever
 * anything about it goes wrong. `Containers.autoName` applies the answer, once.
 */

/** Conventional-commit kinds a branch may start with. */
export const NAME_TYPES = ["feat", "fix", "refactor", "perf", "test", "docs", "style", "chore"] as const;
export type NameType = (typeof NAME_TYPES)[number];

const SLUG_MAX = 40;
const TITLE_MAX = 60;
/** Per item of context: the title and this much of its text. */
const EXCERPT_MAX = 300;
const INSTRUCTIONS_MAX = 4_000;
/** The model per provider. Only providers with a captured no-tools run (`__fixtures__/claude-name.jsonl`) are asked. */
const CHEAP_MODEL: Partial<Record<ResolvedAgent["provider"], string>> = { claude: "haiku", fake: "fake" };
/** A tiny prompt with no tools: this long without an answer means it is stuck or queued behind other turns. */
export const NAME_TIMEOUT_MS = 25_000;

export interface NameInput {
	instructions: string;
	/** The linked blocks: their titles and a short excerpt of their text. */
	context: { title: string; excerpt?: string }[];
	/** The repositories the project works in, by full name. */
	repos: string[];
}

export interface SuggestedName {
	title: string;
	type: NameType;
	slug: string;
}

/** The whole prompt. Its first line tells tooling (and the scripted agent) what kind of call this is. */
export function buildNamePrompt(input: NameInput): string {
	const context = input.context
		.slice(0, 20)
		.map((c) => {
			const excerpt = (c.excerpt ?? "").replace(/\s+/g, " ").trim().slice(0, EXCERPT_MAX);
			return `- ${c.title.replace(/\s+/g, " ").trim().slice(0, 120)}${excerpt ? `: ${excerpt}` : ""}`;
		})
		.join("\n");
	return [
		"<!-- yard:mode=name -->",
		"Name a new software project from what it is asked to do and the material linked to it.",
		"",
		"Rules — follow exactly:",
		`- Reply with one JSON object and nothing else: {"title": "…", "branch": "<type>/<kebab-slug>"}`,
		`- title: what the work is, in plain words, sentence case, at most ${TITLE_MAX} characters, no trailing period.`,
		`- branch: <type> is one of ${NAME_TYPES.join(", ")}; the slug is lowercase ASCII words joined by single hyphens, at most ${SLUG_MAX} characters.`,
		"- When there are no instructions, name it after what the linked material is about.",
		"- Do not call any tools. Do not explain.",
		"",
		`<instructions>\n${input.instructions.trim().slice(0, INSTRUCTIONS_MAX) || "(none: the project works from the linked material alone)"}\n</instructions>`,
		context ? `<context>\n${context}\n</context>` : "",
		input.repos.length ? `<repositories>\n${input.repos.map((r) => `- ${r}`).join("\n")}\n</repositories>` : "",
	]
		.filter((part) => part !== "")
		.join("\n");
}

const BRANCH_RE = new RegExp(`\\b(${NAME_TYPES.join("|")})/([a-z0-9][a-z0-9-]*)`, "i");

/** `feat/foo-bar` → `Foo bar`. Empty when nothing is left. */
export function humanizeSlug(branchOrSlug: string): string {
	const spaced = branchOrSlug
		.replace(new RegExp(`^(${NAME_TYPES.join("|")})[/-]`, "i"), "")
		.replace(/-+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : "";
}

/**
 * What the model answered, or null when it is not a usable name. JSON (fenced or not) is preferred; a bare
 * `<type>/<slug>` line is accepted too, with a title made from the slug. Text that reads like a CLI's sign-in
 * banner is never a name.
 */
export function parseNameReply(text: string): SuggestedName | null {
	if (!text.trim()) return null;
	if (/not logged in|please run \/login|invalid api key|please-run|not-logged/i.test(text)) return null;
	let title = "";
	let branch = "";
	const json = text.match(/\{[\s\S]*\}/)?.[0];
	if (json) {
		try {
			const parsed = JSON.parse(json) as { title?: unknown; branch?: unknown };
			if (typeof parsed.title === "string") title = parsed.title;
			if (typeof parsed.branch === "string") branch = parsed.branch;
		} catch {
			// Not JSON after all: the branch may still be in the text.
		}
	}
	// The JSON's branch is taken whole (and cleaned); in free text only the `<type>/<slug>` run of it.
	const match = new RegExp(`^\\s*(${NAME_TYPES.join("|")})/(\\S+)\\s*$`, "i").exec(branch) ?? BRANCH_RE.exec(branch || text);
	if (!match) return null;
	const type = match[1]!.toLowerCase() as NameType;
	const slug = slugify(match[2]!, SLUG_MAX);
	if (!slug) return null;
	title = title.replace(/\s+/g, " ").trim().replace(/[.。]+$/, "");
	if (title.length > TITLE_MAX) title = `${title.slice(0, TITLE_MAX - 1).replace(/\s+\S*$/, "")}…`;
	return { title: title || humanizeSlug(slug), type, slug };
}

/** Kinds a branch name keeps in front of its slug; every other kind is left out, as in commit messages. */
const BRANCH_TYPES: readonly NameType[] = ["fix", "docs"];

/** The project branch for a suggested name: unprefixed like every project branch, with `fix-`/`docs-` kept and no other kind. */
export const namedBranch = (name: Pick<SuggestedName, "type" | "slug">): string => containerBranch(`${BRANCH_TYPES.includes(name.type) ? `${name.type}-` : ""}${name.slug}`);

/** `base`, else `base-2`, `base-3`, … : the first that `taken` does not have. Null after 99. */
export function uniqueBranch(base: string, taken: (branch: string) => boolean): string | null {
	if (!taken(base)) return base;
	for (let n = 2; n < 100; n++) if (!taken(`${base}-${n}`)) return `${base}-${n}`;
	return null;
}

/** Whether `branch` is a project's own plain branch: `<slug>`, or `<slug>-2`, … that `uniqueBranch` gave it when `<slug>` was taken. */
export function isSlugBranch(branch: string, slug: string): boolean {
	const base = containerBranch(slug);
	return branch === base || (branch.startsWith(`${base}-`) && /^\d+$/.test(branch.slice(base.length + 1)));
}

/** Whether names are asked for this agent at all. */
export const canName = (agent: Pick<ResolvedAgent, "provider">): boolean => !!CHEAP_MODEL[agent.provider];

/**
 * Asks the cheap model for a name, in the project's box, as `userId` on their agent account. Resolves to null
 * on any failure (no answer in time, an error, an answer that is not a name); never throws.
 */
export async function suggestName(
	deps: Pick<AppDeps, "links" | "agents">,
	input: { runnerId: string; workspaceId: string; container: string; userId: string; agent: ResolvedAgent; prompt: string; timeoutMs?: number },
): Promise<SuggestedName | null> {
	const model = CHEAP_MODEL[input.agent.provider];
	if (!model) return null;
	const turnId = newId("evc");
	let agent = input.agent;
	try {
		agent = await deps.agents.beginTurn(turnId, input.userId, agent);
		const stream = await deps.links.openStream(
			input.runnerId,
			"agent.turn",
			{ workspaceId: input.workspaceId, container: input.container, turnId, provider: agent.provider, model, prompt: input.prompt, ...(await deps.agents.turnSecretsIn(agent, input.userId, input.workspaceId, input.runnerId)), tools: false },
			{ timeoutMs: 30_000 },
		);
		const text = await new Promise<string | null>((resolve) => {
			const parts: string[] = [];
			let failed = false;
			const timer = setTimeout(() => {
				stream.write({ type: "cancel" });
				stream.close();
				resolve(null);
			}, input.timeoutMs ?? NAME_TIMEOUT_MS);
			const settle = (value: string | null) => {
				clearTimeout(timer);
				stream.close();
				resolve(value);
			};
			stream.onData((chunk) => {
				const event = chunk as AgentEvent;
				if (event.type === "message") parts.push(event.text);
				else if (event.type === "error") failed = true;
				else if (event.type === "credentials") void deps.agents.takeTurnCredentials(turnId, agent, input.userId, event.bundle).catch(() => {});
				else if (event.type === "done") settle(failed || event.code !== 0 ? null : parts.join("\n"));
			});
			stream.onEnd(() => settle(failed ? null : parts.join("\n") || null));
		});
		return text ? parseNameReply(text) : null;
	} catch (err) {
		console.warn(JSON.stringify({ tag: "project_naming_failed", container: input.container, error: String(err instanceof Error ? err.message : err) }));
		return null;
	} finally {
		deps.agents.endTurn(turnId);
	}
}
