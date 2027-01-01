/**
 * The cards a chat message carries besides its text (round-3 chat): a run it names (`[[run:<id>]](Run #318)`, drawn
 * as a run or test-run card with Playtest), an Inbox thread shared into chat (`[[inbox:<thread>]](title)` with the
 * summary quoted under it, drawn as "Shared from Inbox"), and an agent's first choice question, drawn as buttons under
 * its reply ("Yes, open a branch" / "Not now"). A pull request it names is a card with Make item (`gitItemRequest`).
 */
import { parseGithubUrl } from "@yard/shared";
import { parseChatQuestions, stripChatQuestions } from "@yard/shared/chat";
import type { Run } from "@yard/shared/contract";
import { referencesOfMarkdown } from "@yard/shared/entity";

const RUN_REF = /\[\[run:([^\]\s]+)\]\]\([^)]*\)/g;
const PULL_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g;

/** A pull request a message names: `[[pr:<repo>::445]](label)` or its GitHub address. `repo` is the repository's id or name. */
export interface PullRef {
	key: string;
	repo: string;
	number: number;
	url: string | null;
	label: string | null;
}

/** The pull requests a message names, once each, in order (a card each, with Make item). */
export function pullRefs(body: string): PullRef[] {
	const found: { at: number; pull: PullRef }[] = [];
	for (const ref of referencesOfMarkdown(body)) {
		const number = ref.kind === "repo-pr" && ref.repo?.ref?.type === "pr" ? ref.repo.ref.number : undefined;
		if (number === undefined || !ref.repo) continue;
		found.push({ at: body.indexOf(`::${number}`), pull: { key: `${ref.repo.repoId.toLowerCase()}#${number}`, repo: ref.repo.repoId, number, url: null, label: ref.label ?? null } });
	}
	for (const match of body.matchAll(PULL_URL)) {
		const ref = parseGithubUrl(match[0]);
		if (ref?.kind !== "pull") continue;
		const repo = ref.fullName.split("/")[1]!;
		found.push({ at: match.index ?? 0, pull: { key: `${repo.toLowerCase()}#${ref.number}`, repo, number: ref.number, url: match[0], label: null } });
	}
	const seen = new Set<string>();
	return found
		.sort((a, b) => a.at - b.at)
		.map((f) => f.pull)
		.filter((p) => !seen.has(p.key) && !!seen.add(p.key));
}
const SHARED_REF = /^\[\[inbox:([^\]\s]+)\]\]\(([^)]*)\)[ \t]*(?:·[ \t]*(.*))?$/;

const ANY_REF = /\[\[([a-z][\w-]*):([^\]\s]+)\]\]\(([^)]*)\)/g;

/** The objects a thread's messages link (`[[kind:id]](title)`), once each: its link bar. Shared Inbox threads and people are left out. */
export function threadLinks(bodies: readonly string[]): { ref: string; kind: string; id: string; title: string }[] {
	const out = new Map<string, { ref: string; kind: string; id: string; title: string }>();
	for (const body of bodies)
		for (const m of body.matchAll(ANY_REF)) {
			const [, kind, id, title] = m as unknown as [string, string, string, string];
			if (kind === "inbox" || kind === "person" || kind === "user") continue;
			const ref = `${kind}:${id}`;
			if (!out.has(ref)) out.set(ref, { ref, kind, id, title: title.trim() || id });
		}
	return [...out.values()];
}

/** The reply Link thread posts: the object, as a reference the thread's link bar picks up. */
export const linkReply = (ref: string, title: string): string => `Linked [[${ref}]](${title.replace(/[()[\]]/g, "")})`;

/** The runs a message names, once each, in order. */
export function runRefs(body: string): string[] {
	return [...new Set([...body.matchAll(RUN_REF)].map((m) => m[1]!))];
}

export interface SharedRef {
	/** The Inbox thread's id. */
	thread: string;
	title: string;
	/** Who or what it came from ("Engine news digest"), when the share said. */
	from: string | null;
	summary: string;
}

/**
 * The body of a message that shares an Inbox thread into chat (Share to chat): a note, then the thread as a reference
 * on its own line (`· from` after it) and its summary as a quote. `sharedRefs` reads it back.
 */
export function sharedBody(share: { thread: string; title: string; from?: string | null; summary?: string | null; note?: string | null }): string {
	const head = `[[inbox:${share.thread}]](${share.title.replace(/[()[\]]/g, "")})${share.from ? ` · ${share.from}` : ""}`;
	const quote = (share.summary ?? "").trim().split("\n").filter(Boolean).map((line) => `> ${line}`);
	return [share.note?.trim() || null, head, ...quote].filter((l) => l !== null).join("\n");
}

/** The Inbox threads a message shares, and its text without them (the card shows them instead). */
export function sharedRefs(body: string): { shared: SharedRef[]; text: string } {
	const shared: SharedRef[] = [];
	const kept: string[] = [];
	const lines = body.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const m = lines[i]!.trim().match(SHARED_REF);
		if (!m) {
			kept.push(lines[i]!);
			continue;
		}
		const quote: string[] = [];
		while (i + 1 < lines.length && lines[i + 1]!.startsWith(">")) quote.push(lines[++i]!.replace(/^>\s?/, ""));
		shared.push({ thread: m[1]!, title: m[2]!.trim() || "Inbox thread", from: m[3]?.trim() || null, summary: quote.join(" ").trim() });
	}
	return { shared, text: shared.length ? kept.join("\n").trim() : body };
}

/** What the cards of a chat line need: its runs, where Inbox threads open, and the answer to an agent's choice. */
export interface MessageCards {
	run: (id: string) => Run | null | undefined;
	runHref: (run: Run) => string;
	playtestHref: (run: Run) => string | null;
	inboxHref: (thread: string) => string;
	choose: (option: string) => Promise<boolean>;
	/** Make item from a pull request card; left out where the conversation is in no project. */
	makeItem?: (pull: PullRef) => void;
}

/** What a run card says: "Run #318" or "Test run", "3m 12s · 1 failed", and whether it is a build to playtest. */
export function runCardModel(run: Pick<Run, "number" | "kind" | "status" | "durationMs" | "testsPassed" | "testsFailed">, duration: (ms: number) => string): { head: string; meta: string; test: boolean; playtest: boolean } {
	const test = run.kind === "test" || run.kind === "check";
	const tests = run.testsFailed ? `${run.testsFailed} failed` : run.testsPassed ? `${run.testsPassed} passed` : null;
	const meta = [run.durationMs !== null ? duration(run.durationMs) : null, tests].filter(Boolean).join(" · ");
	return { head: test ? `Test run #${run.number}` : `Run #${run.number}`, meta, test, playtest: run.kind === "deploy" && run.status === "succeeded" };
}

/** An agent's first choice question with options, as buttons under its reply; the text without the question block. */
export function agentChoices(body: string): { question: string; options: string[]; text: string } | null {
	if (!body.includes("chat-questions")) return null;
	const q = parseChatQuestions(body).find((x) => x.type === "choice" && (x.options?.length ?? 0) > 0);
	if (!q) return null;
	return { question: q.question, options: q.options!.slice(0, 4), text: stripChatQuestions(body) };
}

/** What a reply to a choice says: the option, to the agent that asked (`@claude Yes, open a branch`). */
export const choiceReply = (option: string, handle: string | null): string => (handle ? `@${handle} ${option}` : option);
