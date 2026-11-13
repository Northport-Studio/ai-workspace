/**
 * A project's pages (docs/public/features/pages.md): the `.html` and `.md` files under its `pages/`, which Yard shows
 * rendered on a host of their own, with versions, comments pinned to places on them, and a private link behind Yard's
 * sign-in. One `PagesState` per project page; the chat's page cards read the same list (`pageIndex`).
 *
 * The page is shown in a frame on the pages host. Yard's script there (`/__yard/page.js`) and this module talk by
 * `postMessage` only: the page says where it was clicked or what was selected, and its height; this module tells it
 * the pins to draw, where to scroll, and the older version to compare with.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { renderMarkdown } from "#lib/chat/markdown.ts";
import { CommentsState, type CommentThread } from "#lib/comments/comments.svelte.ts";
import { commentMentions, LEFT, threadItems, type CommentMember } from "#lib/comments/thread-items.ts";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";
import { relativeTime } from "#lib/workspace/time.ts";
import type { PageCardProps } from "@yard/shared/ui/page-card.ts";

export type PageDto = components["schemas"]["Page"];
export type PageVersion = components["schemas"]["PageVersion"];
export type PageShareDto = components["schemas"]["PageShare"];
export type PageVisibility = components["schemas"]["PageVisibility"];
export type PageAnchor = Extract<CommentThread["anchor"], { kind: "page" }>;
export type PageThread = CommentThread & { anchor: PageAnchor };
/** A place on the page a new comment is about. */
export interface PagePick {
	x: number;
	y: number;
	selector?: string;
	quote?: string;
}

const byAge = (a: CommentThread, b: CommentThread) => Number(a.resolved) - Number(b.resolved) || a.createdAt.localeCompare(b.createdAt);
const isPageThread = (t: CommentThread, path: string): t is PageThread => t.anchor.kind === "page" && t.anchor.path === path;

/** "Workspace", "People" or "Only here": who can open a page's link, as the list says it. */
export const visibilityLabel = (v: PageVisibility): string => (v === "workspace" ? "Workspace" : v === "people" ? "People" : "Only here");

/** "v4 · 2 min ago · Claude Code". */
export function versionLine(page: Pick<PageDto, "latest" | "updatedAt">): string {
	if (!page.latest) return `Not kept yet · ${relativeTime(page.updatedAt)}`;
	return `v${page.latest.n} · ${relativeTime(page.latest.date)} · ${page.latest.author}`;
}

/** "2 open", "1 resolved" or "None". */
export function commentsLabel(c: PageDto["comments"]): { text: string; open: boolean } {
	if (c.open) return { text: `${c.open} open`, open: true };
	if (c.resolved) return { text: `${c.resolved} resolved`, open: false };
	return { text: "None", open: false };
}

/** Where a pin is, as the agent reads it: "[pin at 40% across, 12% down]". */
export function pinText(a: Pick<PageAnchor, "x" | "y" | "w" | "h">): string {
	const pct = (n: number) => `${Math.round(n * 100)}%`;
	return a.w && a.h ? `[area at ${pct(a.x)} across, ${pct(a.y)} down, ${pct(a.w)} wide, ${pct(a.h)} tall]` : `[pin at ${pct(a.x)} across, ${pct(a.y)} down]`;
}

/** What `page.js` sends; anything else on the channel is ignored. */
type FrameMessage =
	| { yard: "page"; type: "ready" | "size"; height: number }
	| { yard: "page"; type: "pick"; x: number; y: number; selector?: string; quote?: string }
	| { yard: "page"; type: "pin"; id: string }
	| { yard: "page"; type: "compared"; changed: number };

// ── The list, shared by the Pages tab and the chat's cards ─────────────────
interface IndexEntry {
	pages: PageDto[];
	loaded: boolean;
	hostEnabled: boolean;
	runnerOnline: boolean;
	error: string | null;
}

/** A project's pages as the server lists them, kept current from the workspace channel. */
export class PageIndex {
	state = $state<IndexEntry>({ pages: [], loaded: false, hostEnabled: true, runnerOnline: true, error: null });
	#off: (() => void) | null = null;
	#users = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		readonly workspaceId: string,
		readonly containerId: string,
		readonly slug: string,
	) {}

	get pages(): PageDto[] {
		return this.state.pages;
	}

	byPath(path: string): PageDto | undefined {
		return this.state.pages.find((p) => p.path === path);
	}

	/** Keeps the list current while someone looks; the returned function lets go. */
	use(): () => void {
		this.#users++;
		if (!this.#off) {
			this.#off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
				const payload = event.payload as { container?: string | null; containerId?: string | null; anchor?: { kind?: string } };
				const ours = (event.name === "pages.changed" && payload.container === this.slug) || (event.name === "comment.thread" && payload.containerId === this.containerId && payload.anchor?.kind === "page");
				if (ours) this.soon();
			});
			void this.load();
		}
		return () => {
			if (--this.#users > 0) return;
			this.#off?.();
			this.#off = null;
		};
	}

	/** Reads the list again a moment from now: a burst of saves is one read. */
	soon(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.load(), 400);
	}

	async load(): Promise<void> {
		try {
			const res = await unwrap(api.GET("/v1/containers/{id}/pages", { params: { path: { id: this.containerId } } }));
			this.state = { pages: res.pages, loaded: true, hostEnabled: res.hostEnabled, runnerOnline: res.runnerOnline, error: null };
		} catch (err) {
			this.state = { ...this.state, loaded: true, error: errorText(err) };
		}
	}
}

/**
 * The card for a link in a chat message, when its target is one of the project's pages (`pages/report.html`,
 * `./pages/report.html`); null for anything else, which stays a file link.
 */
export function pageCardOf(index: PageIndex, target: string, href: (path: string) => string): PageCardProps | null {
	let path = target.trim().replace(/^\.\//, "");
	try {
		path = decodeURI(path);
	} catch {
		return null;
	}
	if (!/^pages\/.+\.(html?|md)$/i.test(path) || path.includes("..")) return null;
	const page = index.byPath(path);
	if (!page) return null;
	return { href: href(path), title: page.title, path, version: page.latest?.n ?? null, comments: page.comments.open, format: page.format };
}

const indexes = new Map<string, PageIndex>();
/** The one list of a project's pages this tab keeps. */
export function pageIndex(workspaceId: string, container: { id: string; slug: string }): PageIndex {
	let index = indexes.get(container.id);
	if (!index || index.slug !== container.slug) indexes.set(container.id, (index = new PageIndex(workspaceId, container.id, container.slug)));
	return index;
}

// ── One project's Pages tab ────────────────────────────────────────────────
export interface PagesOptions {
	workspaceId: string;
	container: { id: string; slug: string };
	/** The project's agent, as the chat names it ("Claude Code"). */
	agent: () => string;
	/** The names of the workspace's agents: `@<name>` in a comment sends it to the project's chat. */
	agentNames: () => string[];
	/** Sends a message to the person's chat of the project, naming the threads it sends. */
	ask: (text: string, threadIds: string[]) => Promise<boolean>;
	toast: (text: string, tone?: "default" | "error") => void;
	/** Goes to the page (or the list), a version and a thread, by changing the address. */
	go: (to: { page: string | null; v?: number | null; comment?: string | null }) => void;
	canEdit: () => boolean;
	/** The organization: "Only people I add" picks among its members. */
	orgId: () => string | null;
	members?: () => readonly CommentMember[];
	me?: () => string | undefined;
}

export class PagesState {
	readonly index: PageIndex;
	readonly comments: CommentsState;

	/** The page open, from the address (`?page=`), and the version asked for (`&v=`). */
	path = $state<string | null>(null);
	asked = $state<number | null>(null);
	versions = $state.raw<PageVersion[]>([]);
	versionsFor = $state<string | null>(null);
	/** The frame's address on the pages host (signed in), and what it shows. */
	frame = $state<{ src: string; key: string } | null>(null);
	frameError = $state<string | null>(null);
	/** What shows beside the page. Phones: the sheet is open or not. */
	panel = $state<"comments" | "versions">("comments");
	sheetOpen = $state(false);
	/** With an older version picked: the latest with that version's changes marked, or the older one as it was. */
	compareMode = $state<"changes" | "whole">("changes");
	/** Clicks on the page pin a comment (rather than act). */
	pinning = $state(false);
	/** Where a new comment goes, picked on the page. */
	picked = $state.raw<PagePick | null>(null);
	/** The thread pressed, by its pin or in the panel. */
	active = $state<string | null>(null);
	replying = $state<string | null>(null);
	sending = $state<string | null>(null);
	restoring = $state(false);
	/** The Share dialog: what it shows, and what is being changed. */
	share = $state.raw<PageShareDto | null>(null);
	shareDraft = $state<{ visibility: PageVisibility; pinnedSha: string | null; members: string[] } | null>(null);
	shareBusy = $state(false);
	/** The versions of the page being shared, for "Keep it at v<n>". */
	shareVersions = $state.raw<PageVersion[]>([]);
	/** The organization's people, for "Only people I add". */
	orgPeople = $state.raw<{ id: string; name: string; email: string }[]>([]);
	/** The page's height on the host: the frame is that tall (and scrolls with the tab). */
	height = $state(900);

	#frameEl: HTMLIFrameElement | null = null;
	#origin: string | null = null;
	#ready = false;

	constructor(private readonly options: PagesOptions) {
		this.index = pageIndex(options.workspaceId, options.container);
		this.comments = new CommentsState(options.workspaceId, options.container.slug, { toast: (text) => options.toast(text) });
	}

	get containerId(): string {
		return this.options.container.id;
	}

	start(): () => void {
		const offIndex = this.index.use();
		const offComments = this.comments.start();
		// A new version of the page open: its versions are read again, and the page as it is now is shown again.
		const offPages = hub.subscribe(`ws:${this.options.workspaceId}`, (event) => {
			if (event.name !== "pages.changed") return;
			const payload = event.payload as { container?: string; paths?: string[] };
			if (payload.container !== this.options.container.slug || !this.path || !payload.paths?.includes(this.path)) return;
			void this.loadVersions().then(() => {
				if (this.shownSha) return;
				this.frame = null;
				return this.openFrame();
			});
		});
		return () => {
			offIndex();
			offComments();
			offPages();
		};
	}

	get canEdit(): boolean {
		return this.options.canEdit();
	}

	/** The project's agent, as a comment names it ("Claude Code"). */
	get agentName(): string {
		return this.options.agent();
	}

	get pages(): PageDto[] {
		return this.index.state.pages;
	}
	get current(): PageDto | null {
		return this.path ? (this.index.state.pages.find((p) => p.path === this.path) ?? null) : null;
	}
	/** The version picked when it is not the latest; null for the latest. */
	readonly older = $derived.by(() => {
		const latest = this.versions[0];
		if (this.asked === null || !latest || this.asked >= latest.n) return null;
		return this.versions.find((v) => v.n === this.asked) ?? null;
	});
	readonly pickerLabel = $derived.by(() => {
		const latest = this.versions[0] ?? this.current?.latest ?? null;
		if (!latest) return "Not kept yet";
		return this.older ? `v${this.older.n} → v${latest.n}` : `v${latest.n} · latest`;
	});

	/** This page's threads, open first; numbered in that order for the pins. */
	readonly threads = $derived.by(() => {
		const path = this.path;
		if (!path) return [] as PageThread[];
		return this.comments.threads.filter((t): t is PageThread => t.containerId === this.containerId && isPageThread(t, path)).sort(byAge);
	});
	readonly openCount = $derived(this.threads.filter((t) => !t.resolved).length);

	numberOf(thread: CommentThread): number {
		return this.threads.findIndex((t) => t.id === thread.id) + 1;
	}

	/** "on v3" for a thread made on an older version than the one shown. */
	versionNote(thread: PageThread): string | undefined {
		if (!thread.anchor.sha) return undefined;
		const v = this.versions.find((x) => x.sha.startsWith(thread.anchor.sha!) || thread.anchor.sha!.startsWith(x.sha));
		const shown = this.older ?? this.versions[0];
		return v && shown && v.n !== shown.n ? `on v${v.n}` : undefined;
	}

	// ── Opening a page ──────────────────────────────────────────────────
	/** Follows the address: the page and version it names. */
	async follow(path: string | null, version: number | null, comment: string | null): Promise<void> {
		const changed = path !== this.path;
		this.path = path;
		this.asked = version;
		if (comment) this.active = comment;
		if (!path) {
			this.frame = null;
			return;
		}
		if (changed || this.versionsFor !== path) await this.loadVersions();
		await this.openFrame();
	}

	async loadVersions(): Promise<void> {
		const path = this.path;
		if (!path) return;
		try {
			const res = await unwrap(api.GET("/v1/containers/{id}/pages/versions", { params: { path: { id: this.containerId }, query: { path } } }));
			if (this.path !== path) return;
			this.versions = res.versions;
			this.versionsFor = path;
		} catch (err) {
			this.versions = [];
			this.versionsFor = path;
			this.frameError = errorText(err);
		}
	}

	/** The version the frame shows: the latest, or (Whole page) the older one picked. */
	readonly shownSha = $derived(this.older && this.compareMode === "whole" ? this.older.sha : null);

	async openFrame(): Promise<void> {
		const path = this.path;
		if (!path) return;
		const sha = this.shownSha;
		const key = `${path}@${sha ?? "latest"}`;
		if (this.frame?.key === key) return this.#compare();
		try {
			const opened = await unwrap(api.POST("/v1/containers/{id}/pages/open", { params: { path: { id: this.containerId } }, body: { path, sha } }));
			if (this.path !== path) return;
			this.#origin = new URL(opened.url).origin;
			this.#ready = false;
			this.frame = { src: opened.redirect, key };
			this.frameError = null;
		} catch (err) {
			this.frameError = errorText(err);
		}
	}

	/** "Open": the page in a tab of its own, signed in on the pages host. */
	async openInTab(): Promise<void> {
		const path = this.path;
		if (!path) return;
		const tab = window.open("about:blank", "_blank");
		try {
			const opened = await unwrap(api.POST("/v1/containers/{id}/pages/open", { params: { path: { id: this.containerId } }, body: { path, sha: this.shownSha } }));
			if (tab) {
				tab.opener = null;
				tab.location.href = opened.redirect;
			}
		} catch (err) {
			tab?.close();
			this.options.toast(errorText(err), "error");
		}
	}

	/** Opens a page from the list, with its comments (or its versions) beside it. */
	open(path: string, panel: "comments" | "versions" = "comments"): void {
		this.panel = panel;
		this.sheetOpen = panel === "versions";
		this.options.go({ page: path, v: null });
	}

	pickVersion(n: number | null): void {
		this.options.go({ page: this.path, v: n });
	}

	setCompareMode(mode: "changes" | "whole"): void {
		this.compareMode = mode;
		void this.openFrame();
	}

	back(): void {
		this.options.go({ page: null });
	}

	// ── The frame ───────────────────────────────────────────────────────
	/** Wires a frame element to the page's script; the returned function lets it go. */
	attach(frame: HTMLIFrameElement): () => void {
		this.#frameEl = frame;
		const onMessage = (event: MessageEvent) => {
			if (event.source !== frame.contentWindow || event.origin !== this.#origin) return;
			const m = event.data as FrameMessage;
			if (!m || m.yard !== "page") return;
			if (m.type === "ready" || m.type === "size") {
				this.height = Math.max(200, Math.min(200_000, Math.round(m.height)));
				if (m.type === "ready") {
					this.#ready = true;
					this.#post({ type: "pin-mode", on: this.pinning });
					void this.#compare();
				}
				this.drawPins();
			} else if (m.type === "pick") {
				this.picked = { x: m.x, y: m.y, ...(m.selector ? { selector: m.selector.slice(0, 500) } : {}), ...(m.quote ? { quote: m.quote.slice(0, 300) } : {}) };
				this.pinning = false;
				this.#post({ type: "pin-mode", on: false });
				this.panel = "comments";
				this.sheetOpen = true;
			} else if (m.type === "pin") this.focus(m.id);
		};
		window.addEventListener("message", onMessage);
		return () => {
			window.removeEventListener("message", onMessage);
			if (this.#frameEl === frame) this.#frameEl = null;
		};
	}

	#post(message: Record<string, unknown>): void {
		if (!this.#ready || !this.#origin) return;
		this.#frameEl?.contentWindow?.postMessage({ yard: "host", ...message }, this.#origin);
	}

	/** The pins of the threads made on the version shown (or on none in particular). */
	drawPins(): void {
		const shown = this.shownSha ?? this.versions[0]?.sha ?? null;
		const pins = this.threads
			.filter((t) => !t.resolved || t.id === this.active)
			.filter((t) => !t.anchor.sha || !shown || shown.startsWith(t.anchor.sha) || t.anchor.sha.startsWith(shown) || this.shownSha === null)
			.map((t) => ({ id: t.id, n: this.numberOf(t), x: t.anchor.x, y: t.anchor.y, active: t.id === this.active }));
		this.#post({ type: "pins", pins });
	}

	togglePinning(): void {
		this.pinning = !this.pinning;
		this.#post({ type: "pin-mode", on: this.pinning });
	}

	/** A thread pressed (in the panel or by its pin): it is marked, and the page scrolls to it. */
	focus(id: string): void {
		this.active = id;
		const thread = this.threads.find((t) => t.id === id);
		this.panel = "comments";
		this.sheetOpen = true;
		if (thread) this.#post({ type: "scroll", y: thread.anchor.y });
		this.drawPins();
	}

	/** With an older version picked and "Changes": its text goes to the page, which marks what changed since. */
	async #compare(): Promise<void> {
		if (!this.#ready) return;
		const older = this.older;
		const path = this.path;
		if (!older || !path || this.compareMode !== "changes") return this.#post({ type: "compare", old: null });
		try {
			// Both saved versions: what the page's own scripts write is no change of the file.
			const show = (ref: string) => unwrap(api.GET("/v1/workspaces/{ws}/git/show", { params: { path: { ws: this.options.workspaceId }, query: { scope: "container", container: this.options.container.slug, ref, path } } }));
			const latest = this.versions[0];
			const [then, now] = await Promise.all([show(older.sha), latest ? show(latest.sha) : Promise.resolve(null)]);
			const html = (text: string | null | undefined) => (text == null ? null : /\.md$/i.test(path) ? renderMarkdown(text) : text);
			this.#post({ type: "compare", old: html(then.text ?? ""), now: html(now?.text) });
		} catch (err) {
			this.options.toast(errorText(err), "error");
		}
	}

	// ── Versions ────────────────────────────────────────────────────────
	async restore(version: PageVersion): Promise<void> {
		const path = this.path;
		if (!path || this.restoring) return;
		this.restoring = true;
		try {
			const res = await unwrap(api.POST("/v1/containers/{id}/pages/restore", { params: { path: { id: this.containerId } }, body: { path, sha: version.sha } }));
			this.versions = res.versions;
			this.options.toast(`Restored v${version.n} as v${res.versions[0]?.n ?? ""}`);
			this.options.go({ page: path, v: null });
			void this.index.load();
		} catch (err) {
			this.options.toast(errorText(err), "error");
		} finally {
			this.restoring = false;
		}
	}

	// ── Comments ────────────────────────────────────────────────────────
	get composeKey(): string {
		const p = this.picked;
		return p ? `page:${this.path}:${p.x.toFixed(4)}:${p.y.toFixed(4)}` : "";
	}

	cancelPick(): void {
		this.picked = null;
	}

	/** The thread starts where it was picked, on the version shown; `@<agent>` in it sends it to the project's chat. */
	async submit(): Promise<void> {
		const p = this.picked;
		const path = this.path;
		if (!p || !path) return;
		const key = this.composeKey;
		const text = (this.comments.drafts[key] ?? "").trim();
		const sha = this.shownSha ?? this.versions[0]?.sha ?? null;
		const anchor: PageAnchor = { kind: "page", path, sha, x: p.x, y: p.y, ...(p.selector ? { selector: p.selector } : {}), ...(p.quote ? { quote: p.quote } : {}) };
		const before = new Set(this.comments.threads.map((t) => t.id));
		if (!(await this.comments.startThread(anchor, key))) {
			if (this.comments.error) this.options.toast(this.comments.error, "error");
			return;
		}
		this.picked = null;
		const made = this.comments.threads.find((t) => !before.has(t.id) && isPageThread(t, path));
		if (made) {
			this.active = made.id;
			this.drawPins();
			if (this.mentionsAgent(text)) await this.send(made as PageThread);
		}
	}

	async answer(threadId: string): Promise<void> {
		const text = (this.comments.drafts[threadId] ?? "").trim();
		if (await this.comments.reply(threadId)) {
			this.replying = null;
			const thread = this.threads.find((t) => t.id === threadId);
			if (thread && this.mentionsAgent(text)) await this.send(thread);
		} else if (this.comments.error) this.options.toast(this.comments.error, "error");
	}

	async resolve(threadId: string, resolved: boolean): Promise<void> {
		if (!(await this.comments.setResolved(threadId, resolved)) && this.comments.error) this.options.toast(this.comments.error, "error");
		this.drawPins();
	}

	async remove(commentId: string): Promise<void> {
		if (!(await this.comments.remove(commentId)) && this.comments.error) this.options.toast(this.comments.error, "error");
	}

	/** Whether the words name one of the workspace's agents (`@Claude Code`, `@claude-code`). */
	mentionsAgent(text: string): boolean {
		const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
		const said = text.toLowerCase();
		return this.options.agentNames().some((name) => {
			const n = name.trim().toLowerCase();
			return !!n && (said.includes(`@${n}`) || said.includes(`@${slug(n)}`));
		});
	}

	items(thread: CommentThread) {
		return threadItems(thread, this.options.members?.() ?? [], this.options.me?.());
	}

	get mentions() {
		return commentMentions(this.options.members?.() ?? [], this.options.me?.());
	}

	titleOf(thread: PageThread): string {
		const first = thread.comments.find((c) => !c.deleted);
		return first?.author ? ((this.options.members?.() ?? []).find((m) => m.id === first.author!.id)?.name ?? first.author.name) : LEFT;
	}

	/** "Sent to the project chat" on an open thread that was sent and not answered since. */
	sentLabel(thread: CommentThread): string | undefined {
		const sent = thread.sent;
		if (!sent || thread.resolved) return undefined;
		return thread.comments.some((c) => !c.deleted && c.createdAt > sent.at) ? undefined : "Sent to the project chat";
	}

	/** One thread as the agent reads it: the page, its version, where it is pinned, the words there, who said what. */
	#quote(thread: PageThread): string {
		const a = thread.anchor;
		const v = a.sha ? this.versions.find((x) => x.sha.startsWith(a.sha!) || a.sha!.startsWith(x.sha)) : undefined;
		const said = thread.comments.filter((c) => !c.deleted && c.body.trim()).map((c) => `${c.author?.name ?? LEFT}: ${c.body.trim()}`);
		return [`${a.path}${v ? ` (v${v.n})` : ""} ${pinText(a)} · ${thread.id}`, ...(a.quote ? [`> ${a.quote}`] : []), ...said].join("\n");
	}

	static readonly HOW = "`yard comments list` shows the open ones with their ids; once you addressed one, resolve it with `yard comments resolve <id> --note \"<what you changed>\"` (answer without resolving with `yard comments reply <id> \"<text>\"`).";

	/** Posts the thread to the person's chat of the project; the agent answers there and in the thread. */
	async send(thread: PageThread): Promise<boolean> {
		if (this.sending) return false;
		this.sending = thread.id;
		try {
			const ok = await this.options.ask(`A comment on the page ${thread.anchor.path}:\n\n${this.#quote(thread)}\n\nPlease answer it, and change the page if it asks for that. ${PagesState.HOW}`, [thread.id]);
			this.options.toast(ok ? "Sent to the project chat" : `${this.options.agent()} could not be asked.`, ok ? "default" : "error");
			return ok;
		} finally {
			this.sending = null;
		}
	}

	// ── Sharing ─────────────────────────────────────────────────────────
	async openShare(path = this.path): Promise<void> {
		if (!path) return;
		try {
			const state = await unwrap(api.GET("/v1/containers/{id}/pages/share", { params: { path: { id: this.containerId }, query: { path } } }));
			this.share = state;
			this.shareDraft = { visibility: state.page.visibility === "project" ? "workspace" : state.page.visibility, pinnedSha: state.page.pinned?.sha ?? null, members: state.members.map((m) => m.id) };
			if (path !== this.path || this.versionsFor !== path) {
				const res = await unwrap(api.GET("/v1/containers/{id}/pages/versions", { params: { path: { id: this.containerId }, query: { path } } })).catch(() => null);
				if (res && path === this.path) this.versions = res.versions;
				this.shareVersions = res?.versions ?? [];
			} else this.shareVersions = this.versions;
			const org = this.options.orgId();
			if (org && state.canEdit && !this.orgPeople.length) {
				const res = await unwrap(api.GET("/v1/orgs/{org}/members", { params: { path: { org } } })).catch(() => null);
				this.orgPeople = (res?.members ?? []).map((m) => ({ id: m.userId, name: m.name, email: m.email }));
			}
		} catch (err) {
			this.options.toast(errorText(err), "error");
		}
	}

	closeShare(): void {
		this.share = null;
		this.shareDraft = null;
	}

	async saveShare(): Promise<void> {
		const share = this.share;
		const draft = this.shareDraft;
		if (!share || !draft || this.shareBusy) return;
		this.shareBusy = true;
		try {
			this.share = await unwrap(api.PUT("/v1/containers/{id}/pages/share", { params: { path: { id: this.containerId } }, body: { path: share.page.path, visibility: draft.visibility, pinnedSha: draft.pinnedSha, members: draft.visibility === "people" ? draft.members : [] } }));
			void this.index.load();
			this.options.toast(draft.visibility === "project" ? "Only this project can open it" : "Shared behind Yard's sign-in");
			this.closeShare();
		} catch (err) {
			this.options.toast(errorText(err), "error");
		} finally {
			this.shareBusy = false;
		}
	}

	async copyLink(link: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(link);
			this.options.toast("Link copied");
		} catch {
			this.options.toast("The link could not be copied.", "error");
		}
	}
}
