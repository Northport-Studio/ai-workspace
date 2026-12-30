/**
 * The live cards under a message: the pull requests, tasks, doc sections and messages of other conversations its
 * text references, each read now (its state, who has it, its first lines, when it was edited) and kept for a minute.
 * What a message references is read from its Markdown (`[[task:…]]`, `[[pr:repo::445]]`, `[[doc:…]](Doc › Heading)`,
 * `[[conversation-message:…]]`) and from GitHub pull request addresses in it. A reply that quotes a message starts
 * with that message's reference as a quote line (`> [[conversation-message:…]](Mara Lind in #launch)`).
 */
import type { ConversationMessageDto, RepoPull } from "@yard/shared/contract";
import { SvelteMap } from "svelte/reactivity";
import { parseGithubUrl } from "@yard/shared";
import { docSlugs, type DocMeta } from "@yard/shared/canvas";
import { referencesOfMarkdown, sheetPrefix } from "@yard/shared/entity";
import type { ReferenceCardProps, ReferenceCardTone } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { GithubLinks } from "#lib/github/links.svelte.ts";
import { relativeTime } from "#lib/workspace/time.ts";

/** A message shows this many cards at most; the rest stay chips in its text. */
export const MAX_CARDS = 4;
const FRESH_MS = 60_000;
/** How a doc section is named in a reference's label: "Launch plan › Pricing". */
const SECTION_MARK = " › ";

export type CardTarget =
	| { kind: "task"; key: string; id: string; label: string | null }
	| { kind: "pr"; key: string; repo: string; number: number; url: string | null; label: string | null }
	| { kind: "doc"; key: string; id: string; doc: string | null; section: string | null }
	| { kind: "message"; key: string; id: string; label: string | null };

const QUOTE = /^>[ \t]*\[\[conversation-message:([^\]\n]+)\]\]\(([^)\n]*)\)[ \t]*(?:\n|$)/;

/** The message a reply quotes (its first line), and the reply's own text after it. */
export function quoteOf(body: string): { id: string; label: string; rest: string } | null {
	const m = QUOTE.exec(body);
	return m ? { id: m[1]!, label: m[2]!, rest: body.slice(m[0].length).replace(/^\s*\n/, "") } : null;
}

/** The reply's text with the quote line before it. */
export function withQuote(text: string, quote: { id: string; label: string } | null): string {
	return quote ? `> [[conversation-message:${quote.id}]](${quote.label.replace(/[()[\]]/g, "")})\n\n${text}` : text;
}

/** Text that is one message's reference and nothing else (a copied message link, pasted or dropped): what it quotes. */
export function messageRefOnly(text: string): { id: string; label: string } | null {
	const m = /^\[\[conversation-message:([^\]\n]+)\]\]\(([^)\n]*)\)$/.exec(text.trim());
	return m ? { id: m[1]!, label: m[2]! } : null;
}

/** "Mara Lind in #launch" → the author and the place. */
export function quoteLabelOf(label: string): { author: string; where: string | null } {
	const at = label.lastIndexOf(" in ");
	return at > 0 ? { author: label.slice(0, at), where: label.slice(at + 4) } : { author: label, where: null };
}

/** A message's text as one plain line: references by their label, Markdown marks gone. */
export function plainExcerpt(body: string): string {
	return (quoteOf(body)?.rest ?? body)
		.replace(/\[\[[\w-]+:[^\]]+\]\]\(([^)]*)\)/g, "$1")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/^[ \t]*(?:>|[-*+]|\d+[.)])[ \t]*/gm, "")
		.replace(/[*_`#]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** "Launch plan › Pricing" → the doc and the section; a label without the mark names the doc alone. */
export function docSectionOf(label: string | null | undefined): { doc: string | null; section: string | null } {
	const text = label?.trim() ?? "";
	const at = text.lastIndexOf(SECTION_MARK);
	if (at < 0) return { doc: text || null, section: null };
	return { doc: text.slice(0, at).trim() || null, section: text.slice(at + SECTION_MARK.length).trim() || null };
}

const PULL_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g;

/** What a message's cards are of, in the order its text names them, each once, at most `max`. */
export function cardTargetsOf(body: string, max = MAX_CARDS): CardTarget[] {
	const out: CardTarget[] = [];
	const seen = new Set<string>();
	const push = (target: CardTarget) => {
		if (seen.has(target.key) || out.length >= max) return;
		seen.add(target.key);
		out.push(target);
	};
	const found: { at: number; target: CardTarget }[] = [];
	for (const ref of referencesOfMarkdown(body)) {
		const at = body.indexOf(`:${ref.kind === "repo-pr" ? "" : ref.id}`);
		if (ref.kind === "task") found.push({ at, target: { kind: "task", key: `task:${ref.id}`, id: ref.id, label: ref.label ?? null } });
		else if (ref.kind === "conversation-message") found.push({ at, target: { kind: "message", key: `conversation-message:${ref.id}`, id: ref.id, label: ref.label ?? null } });
		else if (ref.kind === "doc") {
			const { doc, section } = docSectionOf(ref.label);
			found.push({ at, target: { kind: "doc", key: `doc:${ref.id}:${section ?? ""}`, id: ref.id, doc, section } });
		} else if (ref.kind === "repo-pr" && ref.repo?.ref?.type === "pr") {
			const number = ref.repo.ref.number;
			if (number === undefined) continue;
			found.push({ at: body.indexOf(`::${number}`), target: { kind: "pr", key: `pr:${ref.repo.repoId.toLowerCase()}#${number}`, repo: ref.repo.repoId, number, url: null, label: ref.label ?? null } });
		}
	}
	for (const match of body.matchAll(PULL_URL)) {
		const ref = parseGithubUrl(match[0]);
		if (ref?.kind !== "pull") continue;
		const repo = ref.fullName.split("/")[1]!;
		found.push({ at: match.index ?? 0, target: { kind: "pr", key: `pr:${repo.toLowerCase()}#${ref.number}`, repo, number: ref.number, url: match[0], label: null } });
	}
	found.sort((a, b) => a.at - b.at);
	for (const { target } of found) push(target);
	return out;
}

/** The first `n` lines of text under a heading (to the next heading of its level or above), as plain sentences. */
export function sectionLines(markdown: string, heading: string | null, n = 2): string[] {
	const rows = markdown.replace(/\r\n?/g, "\n").split("\n");
	let from = 0;
	let level = 7;
	if (heading) {
		const want = heading.trim().toLowerCase();
		const at = rows.findIndex((row) => {
			const m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(row);
			return m ? m[2]!.trim().toLowerCase() === want : false;
		});
		if (at < 0) return [];
		level = /^(#+)/.exec(rows[at]!)![1]!.length;
		from = at + 1;
	}
	const out: string[] = [];
	for (const row of rows.slice(from)) {
		const m = /^(#{1,6})\s/.exec(row);
		if (m && m[1]!.length <= level) break;
		if (m) continue;
		const text = row
			.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
			.replace(/^>\s?/, "")
			.replace(/\[\[[\w-]+:[^\]]+\]\]\(([^)]*)\)/g, "$1")
			.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
			.replace(/[*_`]/g, "")
			.trim();
		if (!text || /^<!--/.test(text) || /^```/.test(text)) continue;
		out.push(text);
		if (out.length >= n) break;
	}
	return out;
}

export const TASK_STATES: Record<string, { label: string; tone: ReferenceCardTone }> = {
	todo: { label: "To do", tone: "neutral" },
	doing: { label: "In progress", tone: "info" },
	review: { label: "In review", tone: "warn" },
	done: { label: "Done", tone: "done" },
	dropped: { label: "Dropped", tone: "neutral" },
};

interface TaskRead {
	ref: string;
	title: string;
	status: string;
	assignee?: { name?: string | null } | null;
	dueOn?: string | null;
}

/** A doc the reader can open: its id, title and board, as the library lists them. */
export interface CardDoc {
	id: string;
	title: string;
	sheetId: string | null;
}

export interface MessageCardsHost {
	workspaceId: string;
	/** The workspace's address, `/<org>/w/<ws>`. */
	base: string;
	github: GithubLinks;
	/** The docs the reader can open (reactive). */
	docs: () => readonly CardDoc[];
	/** Where a task opens. */
	taskHref: (id: string) => string;
	/** Where a doc (at a section) opens. */
	docHref: (id: string, section: string | null) => string;
	/** A conversation's name as the reader sees it (`#design`, `Mara Lind`), when it is one of theirs. */
	conversation?: (id: string) => string | null;
	/** Where a message opens. */
	messageHref?: (message: ConversationMessageDto) => string;
}

/** A referenced message, as `MessageEmbed` (and a quote, as `QuotedMessage`) show it. */
export interface MessageEmbedCard {
	where: string;
	when?: string;
	author: { id: string; name: string; image?: string | null };
	text: string;
	href: string;
	loading?: boolean;
	missing?: boolean;
}

export type MessageCard = ({ key: string; type: "reference" } & ReferenceCardProps) | ({ key: string; type: "message" } & MessageEmbedCard);

const CHECKS: Record<NonNullable<RepoPull["checks"]>, string> = { success: "checks passed", failure: "checks failing", pending: "checks running" };

type Read<T> = { at: number; value: T | null };

export class MessageCards {
	readonly #tasks = new SvelteMap<string, Read<TaskRead>>();
	readonly #docs = new SvelteMap<string, Read<string>>();
	readonly #edited = new SvelteMap<string, Read<string>>();
	readonly #pulls = new SvelteMap<string, Read<RepoPull[]>>();
	readonly #messages = new SvelteMap<string, Read<ConversationMessageDto>>();
	readonly #reading = new Set<string>();

	constructor(readonly host: MessageCardsHost) {}

	/** The cards of a message's text (not of the message it quotes). Reactive: they fill in as each thing is read. */
	cards(body: string): MessageCard[] {
		return cardTargetsOf(quoteOf(body)?.rest ?? body).map((target) => (target.kind === "message" ? { key: target.key, type: "message", ...this.message(target.id, target.label) } : { key: target.key, type: "reference", ...this.#card(target) }));
	}

	/** A message of any conversation the reader is in, read once a minute. */
	message(id: string, label: string | null): MessageEmbedCard {
		const read = this.#read(this.#messages, id, async () => (await unwrap(api.GET("/v1/conversation-messages/{id}", { params: { path: { id } } }))) as ConversationMessageDto);
		const named = quoteLabelOf(label ?? "Message");
		const fallback = { where: named.where ?? "a conversation", author: { id: named.author, name: named.author }, text: "", href: "" };
		if (read === undefined) return { ...fallback, loading: true };
		if (read === null || read.deletedAt) return { ...fallback, missing: true };
		return {
			where: this.host.conversation?.(read.conversationId) ?? named.where ?? "a conversation",
			when: relativeTime(read.createdAt),
			author: { id: read.author.id, name: read.author.name, image: read.author.image ?? null },
			text: plainExcerpt(read.body),
			href: this.host.messageHref?.(read) ?? "",
		};
	}

	#card(target: Exclude<CardTarget, { kind: "message" }>): ReferenceCardProps {
		if (target.kind === "task") return this.#taskCard(target);
		if (target.kind === "pr") return this.#pullCard(target);
		return this.#docCard(target);
	}

	#taskCard(target: Extract<CardTarget, { kind: "task" }>): ReferenceCardProps {
		const read = this.#read(this.#tasks, target.id, async () => (await unwrap(api.GET("/v1/tasks/{id}", { params: { path: { id: target.id } } }))) as TaskRead);
		const base = { kind: "task", icon: "circle-check" as const, kindLabel: "Task", href: this.host.taskHref(target.id) };
		if (read === undefined) return { ...base, title: target.label || "Task", loading: true };
		if (read === null) return { ...base, title: target.label || "Task", missing: true, href: null };
		const details = [read.assignee?.name || "Unassigned"];
		if (read.dueOn) details.push(`due ${new Date(`${read.dueOn}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`);
		return { ...base, title: `${read.ref} ${read.title}`, state: TASK_STATES[read.status] ?? { label: read.status, tone: "neutral" }, details, action: { label: "Open", href: base.href } };
	}

	#pullCard(target: Extract<CardTarget, { kind: "pr" }>): ReferenceCardProps {
		const repo = this.host.github.repos.find((r) => r.slug.toLowerCase() === target.repo.toLowerCase() || r.id === target.repo || r.fullName.toLowerCase().endsWith(`/${target.repo.toLowerCase()}`));
		const url = target.url ?? (repo ? `https://github.com/${repo.fullName}/pull/${target.number}` : null);
		const base = { kind: "pr", icon: "git-pull-request" as const, kindLabel: `Pull request · ${repo?.slug ?? target.repo}`, href: url, external: true };
		const fallback = `#${target.number}${target.label ? ` ${target.label.replace(/^#\d+\s*/, "")}` : ""}`;
		if (!url) return { ...base, title: fallback, missing: !this.host.github.loaded ? false : true, loading: !this.host.github.loaded };
		const peek = this.host.github.peekOf(url);
		if (peek === undefined) return { ...base, title: fallback, loading: true };
		if (!peek || peek.kind !== "pull") return { ...base, title: fallback, missing: true };
		const state = peek.draft && peek.state === "open" ? { label: "Draft", tone: "neutral" as const } : peek.state === "open" ? { label: "Open", tone: "ok" as const } : peek.state === "merged" ? { label: "Merged", tone: "done" as const } : { label: "Closed", tone: "danger" as const };
		// The checks are in the repository's list of open pull requests (the peek does not carry them).
		const listed = repo && peek.state === "open" ? this.#read(this.#pulls, repo.id, async () => (await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/pulls", { params: { path: { ws: this.host.workspaceId, id: repo.id } } }))).pulls) : null;
		const checks = listed?.find((pull) => pull.number === peek.number)?.checks;
		const details = [peek.fullName, peek.additions !== null && peek.deletions !== null ? `+${peek.additions} −${peek.deletions}` : null, checks ? CHECKS[checks] : null, peek.comments ? `${peek.comments} comment${peek.comments === 1 ? "" : "s"}` : null].filter((d): d is string => !!d);
		return { ...base, title: `#${peek.number} ${peek.title}`, state, details, action: peek.state === "open" ? { label: "Review", href: `${url}/files`, external: true } : null };
	}

	#docCard(target: Extract<CardTarget, { kind: "doc" }>): ReferenceCardProps {
		const docs = this.host.docs();
		const meta = docs.find((d) => d.id === target.id);
		const title = target.section ?? meta?.title ?? target.doc ?? "Doc";
		const base = { kind: target.section ? "doc-section" : "doc", icon: "file-text" as const, kindLabel: target.section ? `Doc section · ${meta?.title ?? target.doc ?? "Doc"}` : "Doc", href: this.host.docHref(target.id, target.section) };
		if (!meta) return { ...base, title, missing: docs.length > 0, loading: docs.length === 0, href: docs.length ? null : base.href };
		const board = docs.filter((d) => d.sheetId === meta.sheetId) as unknown as DocMeta[];
		const path = `${sheetPrefix(meta.sheetId)}docs/${docSlugs(board).get(meta.id)}.md`;
		const text = this.#read(this.#docs, path, async () => {
			const file = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: this.host.workspaceId }, query: { scope: "workspace", path } } }));
			return file.binary ? "" : file.content;
		});
		if (text === undefined) return { ...base, title, loading: true };
		const lines = text ? sectionLines(text, target.section) : [];
		// When it was last edited: the search index keeps it (a doc's file does not say).
		const edited = this.#read(this.#edited, meta.id, async () => {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/entities/search", { params: { path: { ws: this.host.workspaceId }, query: { q: meta.title, kinds: "doc", limit: 20 } } }));
			return found.results.find((hit) => hit.ref === `doc:${meta.id}`)?.updatedAt ?? "";
		});
		const details = [edited ? `edited ${relativeTime(edited)}` : null, lines.length ? null : target.section && text ? "Section not found" : "Empty so far"].filter((d): d is string => !!d);
		return { ...base, kindLabel: target.section ? "Doc section" : "Doc", title: target.section ? `${meta.title || target.doc || "Doc"} › ${target.section}` : title, lines, details, action: { label: "Open", href: base.href } };
	}

	/** A thing's last reading: undefined while it is read, null when it could not be. */
	#read<T>(cache: SvelteMap<string, Read<T>>, key: string, load: () => Promise<T>): T | null | undefined {
		const cached = cache.get(key);
		if ((!cached || Date.now() - cached.at > FRESH_MS) && !this.#reading.has(key)) {
			this.#reading.add(key);
			queueMicrotask(() => {
				load()
					.then((value) => cache.set(key, { at: Date.now(), value }))
					.catch(() => cache.set(key, { at: Date.now(), value: null }))
					.finally(() => this.#reading.delete(key));
			});
		}
		return cached ? cached.value : undefined;
	}
}
