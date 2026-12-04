/**
 * What `@` offers in a message's composer: people, docs and their sections, tasks, projects, files, pull requests and
 * dates. Picking one writes its reference into the text (`[[task:…]](T-42 …)`), which the message shows as a chip and,
 * for a task, a pull request or a doc section, as a live card. Shift Enter on a file or a doc attaches it to the
 * message as a file instead. Read once when the list first opens, again after a minute.
 */
import { AGENT_HANDLES } from "@yard/shared";
import { docSlugs, type DocMeta } from "@yard/shared/canvas";
import { writeReference } from "@yard/shared/doc";
import { sheetPrefix } from "@yard/shared/entity";
import type { IconName } from "@yard/shared/ui";
import { filterRefs, type ComposerRef } from "@yard/shared/ui/app/composer-assist.ts";
import { api, unwrap } from "#lib/api.ts";

/** An entry of the list: what it writes, and the workspace file Shift Enter attaches (a file, a doc's Markdown). */
export interface MessageMention extends ComposerRef {
	insert: string;
	file?: string;
}

const FRESH_MS = 60_000;
/** Docs whose sections are offered: the first this many (each is one read). */
const SECTION_DOCS = 24;
const LIMIT = 10;

const entry = (kind: string, target: string, label: string, group: string, icon: IconName, file?: string): MessageMention | null => {
	const insert = writeReference({ kind, target, title: label.replace(/[[\]()]/g, "") });
	return insert ? { id: `${kind}:${target}${kind === "doc" && label.includes(" › ") ? `:${label}` : ""}`, label, group, icon, insert, ...(file ? { file } : {}) } : null;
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
		const made = entry("date", iso(date), label ? `${label}, ${dayLabel(date)}` : dayLabel(date), "Date", "calendar");
		return made ? [made] : [];
	});
}

export interface MessageMentionHost {
	workspaceId: string;
	people: () => readonly { userId: string; name: string }[];
	docs: () => readonly { id: string; title: string; sheetId: string | null }[];
	projects: () => readonly { id: string; name: string }[];
	repos: () => readonly { id: string; slug: string }[];
	today?: () => Date;
	/** Called when the list first opens: read what the page holds lazily (the people). */
	prepare?: () => void;
}

export class MessageMentions {
	tasks = $state.raw<{ id: string; ref: string; title: string }[]>([]);
	files = $state.raw<string[]>([]);
	pulls = $state.raw<{ repo: string; number: number; title: string }[]>([]);
	sections = $state.raw<{ doc: string; title: string; heading: string; file: string }[]>([]);
	/** The providers of my own signed-in agents: `@claude` asks mine, never anyone else's. */
	agents = $state.raw<string[]>([]);
	#at = 0;

	constructor(readonly host: MessageMentionHost) {}

	/** Reads what is not held by the app (tasks, files, pull requests, doc sections); again after a minute. */
	load(): void {
		if (Date.now() - this.#at < FRESH_MS) return;
		this.#at = Date.now();
		this.host.prepare?.();
		const ws = this.host.workspaceId;
		void unwrap(api.GET("/v1/workspaces/{ws}/tasks", { params: { path: { ws } } }))
			.then(({ tasks }) => (this.tasks = tasks.filter((task) => task.status !== "done" && task.status !== "dropped").map((task) => ({ id: task.id, ref: task.ref, title: task.title }))))
			.catch(() => {});
		void unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: { scope: "workspace" } } }))
			.then(({ files }) => (this.files = files.filter((path) => !path.startsWith(".") && !path.includes("/.")).slice(0, 2000)))
			.catch(() => {});
		void Promise.all(
			this.host.repos().map((repo) =>
				unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/pulls", { params: { path: { ws, id: repo.id } } }))
					.then(({ pulls }) => pulls.map((pull) => ({ repo: repo.slug, number: pull.number, title: pull.title })))
					.catch(() => []),
			),
		).then((all) => (this.pulls = all.flat()));
		void unwrap(api.GET("/v1/agent-accounts"))
			.then(({ accounts }) => (this.agents = [...new Set(accounts.filter((a) => a.status === "active").map((a) => a.provider))]))
			.catch(() => {});
		void this.#loadSections();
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
		const read = await Promise.all(
			docs.map(async (doc) => {
				const file = this.docFile(doc.id);
				if (!file) return [];
				try {
					const got = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: this.host.workspaceId }, query: { scope: "workspace", path: file } } }));
					return got.binary ? [] : headingsOf(got.content).map((heading) => ({ doc: doc.id, title: doc.title || "Untitled", heading, file }));
				} catch {
					return [];
				}
			}),
		);
		this.sections = read.flat();
	}

	/** What to show for the typed `@query`. Reactive: it fills in as each list is read. */
	matches(query: string): MessageMention[] {
		const docs = this.host.docs().map((doc) => ({ ...doc, file: this.docFile(doc.id) }));
		return mentionMatches({ agents: this.agents, people: this.host.people(), docs, sections: this.sections, tasks: this.tasks, projects: this.host.projects(), pulls: this.pulls, files: this.files }, query, this.host.today?.() ?? new Date());
	}
}

export interface MentionSources {
	/** My own signed-in agents, by provider. */
	agents?: readonly string[];
	people: readonly { userId: string; name: string }[];
	docs: readonly { id: string; title: string; file: string | null }[];
	sections: readonly { doc: string; title: string; heading: string; file: string }[];
	tasks: readonly { id: string; ref: string; title: string }[];
	projects: readonly { id: string; name: string }[];
	pulls: readonly { repo: string; number: number; title: string }[];
	files: readonly string[];
}

/** Everything `@` offers, in groups: people, docs and sections, tasks, projects, pull requests, files. */
export function mentionEntries(src: MentionSources): MessageMention[] {
	const out: (MessageMention | null)[] = [];
	// Plain `@claude` text, not a reference: the server asks the writer's own agent of that kind.
	for (const provider of src.agents ?? []) {
		const agent = AGENT_HANDLES.find((a) => a.provider === provider);
		if (agent) out.push({ id: `agent:${agent.handle}`, label: `${agent.name} (your agent)`, group: "Ask your agent", icon: "zap", insert: `@${agent.handle} ` });
	}
	for (const person of src.people) out.push(entry("person", person.userId, person.name, "Person", "user"));
	for (const doc of src.docs) out.push(entry("doc", doc.id, doc.title || "Untitled", "Doc", "file-text", doc.file ?? undefined));
	for (const section of src.sections) out.push(entry("doc", section.doc, `${section.title} › ${section.heading}`, "Doc section", "hash", section.file));
	for (const task of src.tasks) out.push(entry("task", task.id, `${task.ref} ${task.title}`, "Task", "check-circle"));
	for (const project of src.projects) out.push(entry("project", project.id, project.name, "Project", "layers"));
	for (const pull of src.pulls) out.push(entry("pr", `${pull.repo}::${pull.number}`, `#${pull.number} ${pull.title}`, `Pull request · ${pull.repo}`, "pull-request"));
	for (const path of src.files) out.push(entry("file", path, path.split("/").pop() || path, path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "File", "file", path));
	return out.filter((one): one is MessageMention => !!one);
}

/** The best matches for the typed `@query`, then dates when it reads as one (nothing typed: today and tomorrow last). */
export function mentionMatches(src: MentionSources, query: string, today: Date): MessageMention[] {
	const dates = dateMentions(query, today);
	const found = filterRefs(mentionEntries(src), query, LIMIT - Math.min(dates.length, 2)) as MessageMention[];
	return query ? [...found, ...dates].slice(0, LIMIT) : [...found.slice(0, LIMIT - dates.length), ...dates];
}

