/**
 * What `@` offers in a message's composer: people, docs and their sections, tasks, projects, files, pull requests,
 * messages of the reader's conversations and dates. Picking one writes its reference into the text
 * (`[[task:…]](T-42 …)`), which the message shows as a chip and, for a task, a pull request, a doc section or a
 * message, as a live card. Shift Enter on a file or a doc attaches it to the message as a file instead. Read once when
 * the list first opens, again after a minute; messages are searched as the query changes.
 */
import { AGENT_HANDLES } from "@yard/shared";
import { docSlugs, type DocMeta } from "@yard/shared/canvas";
import type { SearchResult } from "@yard/shared/contract";
import { writeReference } from "@yard/shared/doc";
import { sheetPrefix } from "@yard/shared/entity";
import type { IconName, PickerKind, PickerPreview, ReferenceCardTone } from "@yard/shared/ui";
import { filterRefs, type ComposerRef } from "@yard/shared/ui/app/composer-assist.ts";
import { api, unwrap } from "#lib/api.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import { TASK_STATES, sectionLines } from "./message-cards.svelte.ts";

/** An entry of the list: what it writes, and the workspace file Shift Enter attaches (a file, a doc's Markdown). */
export interface MessageMention extends ComposerRef {
	insert: string;
	file?: string;
	/** The picker's tab it is under. */
	kind?: PickerKind;
	/** A bold prefix (`T-51`, `#318`) and the line under the label (`Task · Jonas`). */
	prefix?: string;
	meta?: string;
	status?: { label: string; tone: ReferenceCardTone } | null;
	preview?: PickerPreview;
}

const FRESH_MS = 60_000;
/** Docs whose sections are offered: the first this many (each is one read). */
const SECTION_DOCS = 24;
const LIMIT = 10;
/** The large picker shows this many at most, of every kind. */
export const PICKER_LIMIT = 60;
const SEARCH_DELAY_MS = 150;

const KIND_OF: Record<string, PickerKind> = { person: "people", doc: "docs", task: "tasks", project: "projects", pr: "prs", file: "files", "conversation-message": "messages" };

const entry = (kind: string, target: string, label: string, group: string, icon: IconName, file?: string, more: Partial<MessageMention> = {}): MessageMention | null => {
	const insert = writeReference({ kind, target, title: label.replace(/[[\]()]/g, "") });
	return insert ? { id: `${kind}:${target}${kind === "doc" && label.includes(" › ") ? `:${label}` : ""}`, label, group, icon, insert, kind: KIND_OF[kind] ?? "other", ...(file ? { file } : {}), ...more } : null;
};

/** The `##`…`######` headings of a doc's Markdown, in order (not those in code blocks). */
export function headingsOf(markdown: string): string[] {
	const out: string[] = [];
	let fenced = false;
	for (const row of markdown.replace(/\r\n?/g, "\n").split("\n")) {
		if (/^\s*```/.test(row)) fenced = !fenced;
		if (fenced) continue;
		const m = /^#{2,6}\s+(.*?)\s*#*\s*$/.exec(row);
		if (m?.[1]) out.push(m[1].replace(/[*_`]/g, "").trim());
	}
	return out;
}

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const dayLabel = (date: Date) => date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** Dates for what is typed: today, tomorrow, a weekday ("fri" → the next Friday), or a day written out (2026-12-16). */
export function dateMentions(query: string, today: Date): MessageMention[] {
	const q = query.trim().toLowerCase();
	const at = (days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
	const out: { date: Date; label: string }[] = [];
	const add = (date: Date, label: string) => {
		if (!Number.isNaN(date.getTime()) && !out.some((one) => iso(one.date) === iso(date))) out.push({ date, label });
	};
	const written = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(q);
	if (written) add(new Date(Number(written[1]), Number(written[2]) - 1, Number(written[3])), "");
	if ("today".startsWith(q) && q) add(at(0), "Today");
	if ("tomorrow".startsWith(q) && q) add(at(1), "Tomorrow");
	if (q.length >= 2) {
		const day = WEEKDAYS.findIndex((name) => name.startsWith(q));
		if (day >= 0) add(at(((day - today.getDay() + 7) % 7) || 7), "");
	}
	if (!q) (add(at(0), "Today"), add(at(1), "Tomorrow"));
	return out.flatMap(({ date, label }) => {
		const made = entry("date", iso(date), label ? `${label}, ${dayLabel(date)}` : dayLabel(date), "Date", "calendar", undefined, { meta: "Date" });
		return made ? [made] : [];
	});
}

export interface MessageMentionHost {
	workspaceId: string;
	people: () => readonly { userId: string; name: string }[];
	docs: () => readonly { id: string; title: string; sheetId: string | null }[];
	projects: () => readonly { id: string; name: string }[];
	repos: () => readonly { id: string; slug: string }[];
	/** The conversation written in (`#launch`), for "People in #launch can open it". */
	where?: () => string;
	today?: () => Date;
	/** Called when the list first opens: read what the page holds lazily (the people). */
	prepare?: () => void;
}

export interface MentionTask {
	id: string;
	ref: string;
	title: string;
	status?: string;
	assignee?: string | null;
	dueOn?: string | null;
}
export interface MentionPull {
	repo: string;
	number: number;
	title: string;
	author?: string | null;
	draft?: boolean;
	checks?: "success" | "failure" | "pending" | null;
}
export interface MentionSection {
	doc: string;
	title: string;
	heading: string;
	file: string;
	/** Its first lines. */
	lines?: readonly string[];
}
/** A message found by the search: its id, where it was said, by whom, when, and the words around the match. */
export interface MentionMessage {
	id: string;
	where: string;
	by: string | null;
	at: string;
	text: string;
}

export class MessageMentions {
	tasks = $state.raw<MentionTask[]>([]);
	files = $state.raw<string[]>([]);
	pulls = $state.raw<MentionPull[]>([]);
	sections = $state.raw<MentionSection[]>([]);
	/** Each doc's first lines, by id. */
	intros = $state.raw<Record<string, readonly string[]>>({});
	/** Messages found for `searched`. */
	messages = $state.raw<MentionMessage[]>([]);
	searched = $state<string | null>(null);
	/** The providers of my own signed-in agents: `@claude` asks mine, never anyone else's. */
	agents = $state.raw<string[]>([]);
	#at = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(readonly host: MessageMentionHost) {}

	/** Reads what is not held by the app (tasks, files, pull requests, doc sections); again after a minute. */
	load(): void {
		if (Date.now() - this.#at < FRESH_MS) return;
		this.#at = Date.now();
		this.host.prepare?.();
		const ws = this.host.workspaceId;
		void unwrap(api.GET("/v1/workspaces/{ws}/tasks", { params: { path: { ws } } }))
			.then(({ tasks }) => (this.tasks = tasks.filter((task) => task.status !== "dropped").map((task) => ({ id: task.id, ref: task.ref, title: task.title, status: task.status, assignee: task.assignee?.name ?? null, dueOn: task.dueOn ?? null }))))
			.catch(() => {});
		void unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: { scope: "workspace" } } }))
			.then(({ files }) => (this.files = files.filter((path) => !path.startsWith(".") && !path.includes("/.")).slice(0, 2000)))
			.catch(() => {});
		void Promise.all(
			this.host.repos().map((repo) =>
				unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/pulls", { params: { path: { ws, id: repo.id } } }))
					.then(({ pulls }) => pulls.map((pull) => ({ repo: repo.slug, number: pull.number, title: pull.title, author: pull.author, draft: pull.draft, checks: pull.checks })))
					.catch(() => []),
			),
		).then((all) => (this.pulls = all.flat()));
		void unwrap(api.GET("/v1/agent-accounts"))
			.then(({ accounts }) => (this.agents = [...new Set(accounts.filter((a) => a.status === "active").map((a) => a.provider))]))
			.catch(() => {});
		void this.#loadSections();
	}

	/** Looks for messages with these words (after a pause); the picker's Messages tab shows them. */
	search(query: string): void {
		const q = query.trim();
		if (q === this.searched) return;
		if (this.#timer) clearTimeout(this.#timer);
		if (q.length < 2) {
			this.searched = q;
			this.messages = [];
			return;
		}
		this.#timer = setTimeout(() => {
			this.#timer = null;
			void unwrap(api.GET("/v1/workspaces/{ws}/entities/search", { params: { path: { ws: this.host.workspaceId }, query: { q, kinds: "conversation-message", limit: 8 } } }))
				.then(({ results }) => {
					this.searched = q;
					this.messages = results.map(messageOfHit).filter((one): one is MentionMessage => !!one);
				})
				.catch(() => {});
		}, SEARCH_DELAY_MS);
	}

	/** The file a doc is kept in: `docs/<id prefix>-<slug>.md`, under its board's folder. */
	docFile(id: string): string | null {
		const docs = this.host.docs();
		const meta = docs.find((doc) => doc.id === id);
		if (!meta) return null;
		const slug = docSlugs(docs.filter((doc) => doc.sheetId === meta.sheetId) as unknown as DocMeta[]).get(id);
		return slug ? `${sheetPrefix(meta.sheetId)}docs/${slug}.md` : null;
	}

	async #loadSections(): Promise<void> {
		const docs = this.host.docs().slice(0, SECTION_DOCS);
		const intros: Record<string, readonly string[]> = {};
		const read = await Promise.all(
			docs.map(async (doc) => {
				const file = this.docFile(doc.id);
				if (!file) return [];
				try {
					const got = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: this.host.workspaceId }, query: { scope: "workspace", path: file } } }));
					if (got.binary) return [];
					intros[doc.id] = sectionLines(got.content, null, 2);
					return headingsOf(got.content).map((heading) => ({ doc: doc.id, title: doc.title || "Untitled", heading, file, lines: sectionLines(got.content, heading, 2) }));
				} catch {
					return [];
				}
			}),
		);
		this.intros = intros;
		this.sections = read.flat();
	}

	#sources(): MentionSources {
		const docs = this.host.docs().map((doc) => ({ ...doc, file: this.docFile(doc.id), lines: this.intros[doc.id] }));
		return { agents: this.agents, people: this.host.people(), docs, sections: this.sections, tasks: this.tasks, projects: this.host.projects(), pulls: this.pulls, files: this.files, messages: this.messages, where: this.host.where?.() };
	}

	/** What to show for the typed `@query`. Reactive: it fills in as each list is read. */
	matches(query: string): MessageMention[] {
		return mentionMatches(this.#sources(), query, this.host.today?.() ?? new Date());
	}

	/** What the large picker shows for `@query`: more of each kind, grouped, with the messages `search` found. */
	picker(query: string): MessageMention[] {
		return pickerMatches(this.#sources(), query, this.host.today?.() ?? new Date());
	}
}

/** A search hit of a message (`conversation-message:…`, titled with its conversation) as the picker lists it. */
export function messageOfHit(hit: SearchResult): MentionMessage | null {
	if (!hit.ref.startsWith("conversation-message:")) return null;
	const text = (hit.snippet ?? "").replace(/[«»]/g, "").replace(/\[\[[\w-]+:[^\]]+\]\]\(([^)]*)\)/g, "$1").replace(/\s+/g, " ").trim();
	const where = hit.title && !hit.title.startsWith("#") && !hit.title.includes(" ") ? `#${hit.title}` : hit.title;
	return { id: hit.ref.slice("conversation-message:".length), where: where || "a conversation", by: hit.by, at: hit.updatedAt, text };
}

export interface MentionSources {
	/** My own signed-in agents, by provider. */
	agents?: readonly string[];
	people: readonly { userId: string; name: string }[];
	docs: readonly { id: string; title: string; file: string | null; lines?: readonly string[] }[];
	sections: readonly MentionSection[];
	tasks: readonly MentionTask[];
	projects: readonly { id: string; name: string }[];
	pulls: readonly MentionPull[];
	files: readonly string[];
	messages?: readonly MentionMessage[];
	/** The conversation written in, for who can open what is referenced. */
	where?: string;
}

const CHECKS = { success: "checks passed", failure: "checks failing", pending: "checks running" } as const;

/** Everything `@` offers, in groups: people, docs and sections, tasks, projects, pull requests, files, messages. */
export function mentionEntries(src: MentionSources): MessageMention[] {
	const out: (MessageMention | null)[] = [];
	const access = src.where ? `People in ${src.where} can open it.` : undefined;
	// Plain `@claude` text, not a reference: the server asks the writer's own agent of that kind.
	for (const provider of src.agents ?? []) {
		const agent = AGENT_HANDLES.find((a) => a.provider === provider);
		if (agent) out.push({ id: `agent:${agent.handle}`, label: `${agent.name} (your agent)`, group: "Ask your agent", icon: "zap", insert: `@${agent.handle} `, kind: "other", meta: "Your agent" });
	}
	for (const person of src.people) out.push(entry("person", person.userId, person.name, "Person", "user", undefined, { meta: "Person" }));
	for (const doc of src.docs) {
		const sections = src.sections.filter((s) => s.doc === doc.id);
		const title = doc.title || "Untitled";
		const blocks = sections.length ? sections.slice(0, 2).map((s) => ({ heading: s.heading, text: (s.lines ?? []).join(" ") })).filter((b) => b.text) : (doc.lines ?? []).length ? [{ text: (doc.lines ?? []).join(" ") }] : [];
		out.push(entry("doc", doc.id, title, "Doc", "file-text", doc.file ?? undefined, { meta: sections.length ? `Doc · ${sections.length} ${sections.length === 1 ? "section" : "sections"}` : "Doc", preview: { title, meta: "Doc", blocks, chips: sections.map((s) => s.heading), chipsLabel: sections.length ? "Sections" : undefined, access } }));
	}
	for (const section of src.sections) out.push(entry("doc", section.doc, `${section.title} › ${section.heading}`, "Doc section", "hash", section.file, { meta: `Doc section · ${section.title}`, preview: { title: `${section.title} › ${section.heading}`, meta: "Doc section", blocks: section.lines?.length ? [{ heading: section.heading, text: section.lines.join(" ") }] : [], access } }));
	for (const task of src.tasks) {
		const due = task.dueOn ? `due ${new Date(`${task.dueOn}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : null;
		const status = task.status ? (TASK_STATES[task.status] ?? null) : null;
		const meta = ["Task", task.assignee, due].filter(Boolean).join(" · ");
		out.push(entry("task", task.id, `${task.ref} ${task.title}`, "Task", "check-circle", undefined, { meta, status, preview: { title: `${task.ref} ${task.title}`, meta: [status?.label, task.assignee ?? "Unassigned", due].filter(Boolean).join(" · "), access } }));
	}
	for (const project of src.projects) out.push(entry("project", project.id, project.name, "Project", "layers", undefined, { meta: "Project" }));
	for (const pull of src.pulls) {
		const status = pull.draft ? { label: "Draft", tone: "neutral" as const } : { label: "Open", tone: "ok" as const };
		const meta = ["Pull request", pull.author, pull.checks ? CHECKS[pull.checks] : null].filter(Boolean).join(" · ");
		out.push(entry("pr", `${pull.repo}::${pull.number}`, `#${pull.number} ${pull.title}`, `Pull request · ${pull.repo}`, "pull-request", undefined, { meta, status, preview: { title: `#${pull.number} ${pull.title}`, meta: [`Pull request · ${pull.repo}`, pull.author, pull.checks ? CHECKS[pull.checks] : null].filter(Boolean).join(" · ") } }));
	}
	for (const path of src.files) {
		const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "File";
		out.push(entry("file", path, path.split("/").pop() || path, folder, "file", path, { meta: path.includes("/") ? `File · ${folder}` : "File" }));
	}
	for (const message of src.messages ?? []) {
		const label = `${message.by ?? "Someone"} in ${message.where}`;
		const insert = writeReference({ kind: "conversation-message", target: message.id, title: label.replace(/[[\]()]/g, "") });
		if (insert) out.push({ id: `conversation-message:${message.id}`, label: message.text || label, group: "Message", icon: "message-circle", insert, kind: "messages", meta: `${label} · ${relativeTime(message.at)}`, preview: { title: label, meta: `Message · ${relativeTime(message.at)}`, blocks: message.text ? [{ text: message.text }] : [] } });
	}
	return out.filter((one): one is MessageMention => !!one);
}

/** The best matches for the typed `@query`, then dates when it reads as one (nothing typed: today and tomorrow last). */
export function mentionMatches(src: MentionSources, query: string, today: Date): MessageMention[] {
	const dates = dateMentions(query, today);
	const found = filterRefs(mentionEntries({ ...src, messages: [] }), query, LIMIT - Math.min(dates.length, 2)) as MessageMention[];
	return query ? [...found, ...dates].slice(0, LIMIT) : [...found.slice(0, LIMIT - dates.length), ...dates];
}

/**
 * The large picker's rows for `@query`: up to `PICKER_LIMIT` matches, the messages found for it (they matched by
 * their words, not their label) and dates, kept together by kind in the order each kind's best match comes.
 */
export function pickerMatches(src: MentionSources, query: string, today: Date): MessageMention[] {
	const found = filterRefs(mentionEntries({ ...src, messages: [] }), query, PICKER_LIMIT) as MessageMention[];
	const messages = mentionEntries({ people: [], docs: [], sections: [], tasks: [], projects: [], pulls: [], files: [], messages: src.messages ?? [] });
	const all = [...found, ...messages, ...dateMentions(query, today)];
	const order = [...new Set(all.map((one) => one.kind ?? "other"))];
	return all.map((one, i) => ({ one, i })).sort((a, b) => order.indexOf(a.one.kind ?? "other") - order.indexOf(b.one.kind ?? "other") || a.i - b.i).map(({ one }) => one);
}
