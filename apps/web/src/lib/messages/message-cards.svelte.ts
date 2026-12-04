/**
 * The live cards under a message: the pull requests, tasks and doc sections its text references, each read now (its
 * state, who has it, its first lines) and kept for a minute. What a message references is read from its Markdown
 * (`[[task:…]]`, `[[pr:repo::445]]`, `[[doc:…]](Doc › Heading)`) and from GitHub pull request addresses in it.
 */
import { SvelteMap } from "svelte/reactivity";
import { parseGithubUrl } from "@yard/shared";
import { docSlugs, type DocMeta } from "@yard/shared/canvas";
import { referencesOfMarkdown, sheetPrefix } from "@yard/shared/entity";
import type { ReferenceCardProps, ReferenceCardTone } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { GithubLinks } from "#lib/github/links.svelte.ts";

/** A message shows this many cards at most; the rest stay chips in its text. */
export const MAX_CARDS = 4;
const FRESH_MS = 60_000;
/** How a doc section is named in a reference's label: "Launch plan › Pricing". */
const SECTION_MARK = " › ";

export type CardTarget =
	| { kind: "task"; key: string; id: string; label: string | null }
	| { kind: "pr"; key: string; repo: string; number: number; url: string | null; label: string | null }
	| { kind: "doc"; key: string; id: string; doc: string | null; section: string | null };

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

const TASK_STATES: Record<string, { label: string; tone: ReferenceCardTone }> = {
	todo: { label: "To do", tone: "neutral" },
	doing: { label: "Doing", tone: "info" },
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
}

type Read<T> = { at: number; value: T | null };

export class MessageCards {
	readonly #tasks = new SvelteMap<string, Read<TaskRead>>();
	readonly #docs = new SvelteMap<string, Read<string>>();
	readonly #reading = new Set<string>();

	constructor(readonly host: MessageCardsHost) {}

	/** The cards of a message's text. Reactive: they fill in as each thing is read. */
	cards(body: string): (ReferenceCardProps & { key: string })[] {
		return cardTargetsOf(body).map((target) => ({ key: target.key, ...this.#card(target) }));
	}

	#card(target: CardTarget): ReferenceCardProps {
		if (target.kind === "task") return this.#taskCard(target);
		if (target.kind === "pr") return this.#pullCard(target);
		return this.#docCard(target);
	}

	#taskCard(target: Extract<CardTarget, { kind: "task" }>): ReferenceCardProps {
		const read = this.#read(this.#tasks, target.id, async () => (await unwrap(api.GET("/v1/tasks/{id}", { params: { path: { id: target.id } } }))) as TaskRead);
		const base = { kind: "task", icon: "check-circle" as const, kindLabel: "Task", href: this.host.taskHref(target.id) };
		if (read === undefined) return { ...base, title: target.label || "Task", loading: true };
		if (read === null) return { ...base, title: target.label || "Task", missing: true, href: null };
		const details = [read.ref, read.assignee?.name || "Unassigned"];
		if (read.dueOn) details.push(`Due ${new Date(`${read.dueOn}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`);
		return { ...base, title: read.title, state: TASK_STATES[read.status] ?? { label: read.status, tone: "neutral" }, details };
	}

	#pullCard(target: Extract<CardTarget, { kind: "pr" }>): ReferenceCardProps {
		const repo = this.host.github.repos.find((r) => r.slug.toLowerCase() === target.repo.toLowerCase() || r.id === target.repo || r.fullName.toLowerCase().endsWith(`/${target.repo.toLowerCase()}`));
		const url = target.url ?? (repo ? `https://github.com/${repo.fullName}/pull/${target.number}` : null);
		const base = { kind: "pr", icon: "pull-request" as const, kindLabel: `Pull request · ${repo?.slug ?? target.repo}`, href: url, external: true };
		const fallback = `#${target.number}${target.label ? ` ${target.label.replace(/^#\d+\s*/, "")}` : ""}`;
		if (!url) return { ...base, title: fallback, missing: !this.host.github.loaded ? false : true, loading: !this.host.github.loaded };
		const peek = this.host.github.peekOf(url);
		if (peek === undefined) return { ...base, title: fallback, loading: true };
		if (!peek || peek.kind !== "pull") return { ...base, title: fallback, missing: true };
		const state = peek.draft && peek.state === "open" ? { label: "Draft", tone: "neutral" as const } : peek.state === "open" ? { label: "Open", tone: "ok" as const } : peek.state === "merged" ? { label: "Merged", tone: "done" as const } : { label: "Closed", tone: "danger" as const };
		const details = [peek.author, peek.additions !== null && peek.deletions !== null ? `+${peek.additions} −${peek.deletions}` : null, peek.comments ? `${peek.comments} comment${peek.comments === 1 ? "" : "s"}` : null].filter((d): d is string => !!d);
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
		return { ...base, title, lines, details: lines.length ? [] : [target.section && text ? "Section not found" : "Empty so far"] };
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
