/**
 * A page reached by its private link (`/p/<id>`, docs/public/features/pages.md): the signed-in layout has already sent
 * a visitor without a session to sign in. The page shows at the version its link shows, in a frame on the project's
 * pages host, with its comments beside it; whoever it opens for may comment on it, and only on it.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import type { CommentThread } from "#lib/comments/comments.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import type { PageAnchor, PagePick, PageThread } from "./pages.svelte.ts";

export type SharedPage = components["schemas"]["SharedPage"];

const byAge = (a: CommentThread, b: CommentThread) => Number(a.resolved) - Number(b.resolved) || a.createdAt.localeCompare(b.createdAt);

export class LinkedPageState {
	page = $state.raw<SharedPage | null>(null);
	/** Nothing here for this person: no such page, or its link does not open for them. */
	missing = $state(false);
	error = $state<string | null>(null);
	src = $state<string | null>(null);
	height = $state(900);
	threads = $state.raw<PageThread[]>([]);
	picked = $state.raw<PagePick | null>(null);
	pinning = $state(false);
	active = $state<string | null>(null);
	draft = $state("");
	drafts = $state<Record<string, string>>({});
	busy = $state(false);

	#origin: string | null = null;
	#frame: HTMLIFrameElement | null = null;
	#ready = false;

	constructor(readonly id: string) {}

	async load(): Promise<void> {
		try {
			this.page = await unwrap(api.GET("/v1/pages/{id}", { params: { path: { id: this.id } } }));
			const opened = await unwrap(api.POST("/v1/pages/{id}/open", { params: { path: { id: this.id } } }));
			this.#origin = new URL(opened.url).origin;
			this.src = opened.redirect;
			await this.loadThreads();
		} catch (err) {
			const status = (err as { status?: number }).status;
			if (status === 404) this.missing = true;
			else this.error = errorText(err);
		}
	}

	async loadThreads(): Promise<void> {
		const res = await unwrap(api.GET("/v1/pages/{id}/comments", { params: { path: { id: this.id } } }));
		this.threads = (res.threads as CommentThread[]).filter((t): t is PageThread => t.anchor.kind === "page").sort(byAge);
		this.drawPins();
	}

	/** The project's own Pages tab, for someone who can see the workspace. */
	get projectHref(): string | null {
		const p = this.page;
		if (!p || p.via !== "workspace") return null;
		return `/${p.workspace.orgSlug}/w/${p.workspace.slug}/c/${encodeURIComponent(p.project.slug)}?tab=pages&page=${encodeURIComponent(p.path)}`;
	}

	numberOf(thread: CommentThread): number {
		return this.threads.findIndex((t) => t.id === thread.id) + 1;
	}

	attach(frame: HTMLIFrameElement): () => void {
		this.#frame = frame;
		const onMessage = (event: MessageEvent) => {
			if (event.source !== frame.contentWindow || event.origin !== this.#origin) return;
			const m = event.data as { yard?: string; type?: string; height?: number; x?: number; y?: number; selector?: string; quote?: string; id?: string };
			if (!m || m.yard !== "page") return;
			if ((m.type === "ready" || m.type === "size") && typeof m.height === "number") {
				this.height = Math.max(200, Math.min(200_000, Math.round(m.height)));
				if (m.type === "ready") this.#ready = true;
				this.drawPins();
			} else if (m.type === "pick" && typeof m.x === "number" && typeof m.y === "number") {
				this.picked = { x: m.x, y: m.y, ...(m.selector ? { selector: m.selector.slice(0, 500) } : {}), ...(m.quote ? { quote: m.quote.slice(0, 300) } : {}) };
				this.pinning = false;
				this.#post({ type: "pin-mode", on: false });
			} else if (m.type === "pin" && m.id) this.focus(m.id);
		};
		window.addEventListener("message", onMessage);
		return () => window.removeEventListener("message", onMessage);
	}

	#post(message: Record<string, unknown>): void {
		if (this.#ready && this.#origin) this.#frame?.contentWindow?.postMessage({ yard: "host", ...message }, this.#origin);
	}

	drawPins(): void {
		this.#post({ type: "pins", pins: this.threads.filter((t) => !t.resolved || t.id === this.active).map((t) => ({ id: t.id, n: this.numberOf(t), x: t.anchor.x, y: t.anchor.y, active: t.id === this.active })) });
	}

	togglePinning(): void {
		this.pinning = !this.pinning;
		this.#post({ type: "pin-mode", on: this.pinning });
	}

	focus(id: string): void {
		this.active = id;
		const thread = this.threads.find((t) => t.id === id);
		if (thread) this.#post({ type: "scroll", y: thread.anchor.y });
		this.drawPins();
	}

	async submit(): Promise<void> {
		const p = this.picked;
		const page = this.page;
		const body = this.draft.trim();
		if (!p || !page || !body || this.busy) return;
		this.busy = true;
		try {
			await unwrap(api.POST("/v1/pages/{id}/comments", { params: { path: { id: this.id } }, body: { x: p.x, y: p.y, selector: p.selector, quote: p.quote, sha: page.pinned?.sha ?? null, body, attachments: [] } }));
			this.picked = null;
			this.draft = "";
			await this.loadThreads();
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = false;
		}
	}

	async reply(thread: PageThread): Promise<void> {
		const body = (this.drafts[thread.id] ?? "").trim();
		if (!body || this.busy) return;
		this.busy = true;
		try {
			await unwrap(api.POST("/v1/comment-threads/{id}/comments", { params: { path: { id: thread.id } }, body: { body, attachments: [] } }));
			this.drafts = { ...this.drafts, [thread.id]: "" };
			await this.loadThreads();
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = false;
		}
	}

	async resolve(thread: PageThread, resolved: boolean): Promise<void> {
		try {
			const path = { params: { path: { id: thread.id } } };
			await unwrap(resolved ? api.POST("/v1/comment-threads/{id}/resolve", path) : api.POST("/v1/comment-threads/{id}/reopen", path));
			await this.loadThreads();
		} catch (err) {
			this.error = errorText(err);
		}
	}
}

export type { PageAnchor };
