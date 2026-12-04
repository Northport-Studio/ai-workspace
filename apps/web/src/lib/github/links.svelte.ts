/**
 * GitHub addresses of the workspace's repositories, shown as cards: which repositories the workspace has (read once
 * per workspace and again when they change), what a link to one of them is called, where a file of one opens in Yard,
 * and the hover card for pull requests, issues and commits (`GET /v1/workspaces/{ws}/github/peek`). Used by the chat
 * (`chat/markdown.ts`) and by the note and spec editors (`editor/github-links.svelte.ts`).
 */
import { SvelteMap } from "svelte/reactivity";
import { githubLabel, parseGithubUrl, type GithubRef } from "@yard/shared";
import type { GithubPeek } from "@yard/shared/contract";
import { readReference } from "@yard/shared/doc";
import type { GithubPillKind, GithubPillProps, GithubPillState } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { fileHref } from "#lib/chat/file-links.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";

/** Resting this long on a link opens the card; passing over it does not. */
const OPEN_MS = 500;
/** Time to move from the link onto the card. */
const CLOSE_MS = 150;
/** A card's answer is asked for again after this long. */
const FRESH_MS = 60_000;

export interface LinkedRepo {
	id: string;
	slug: string;
	fullName: string;
	/** The branch the workspace reads it at. */
	branch: string;
	/** A reference repository: read-only in this workspace. */
	readOnly: boolean;
}

/** A GitHub address that belongs to one of the workspace's repositories. */
export interface GithubMatch {
	ref: GithubRef;
	repo: LinkedRepo;
	url: string;
}

/** Where a chat or an editor is: the workspace's address (`/<org>/w/<ws>`), and the project with its worktrees. */
export interface LinkPlace {
	base: string;
	container: string | null;
	worktrees: readonly string[];
}

export class GithubLinks {
	repos = $state.raw<LinkedRepo[]>([]);
	loaded = $state(false);
	#users = 0;
	#off: (() => void) | null = null;

	constructor(readonly workspaceId: string) {}

	/** Starts following the workspace's repositories; call the returned function when done (what an `$effect` returns). */
	use(): () => void {
		if (this.#users++ === 0) {
			this.#off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
				// A repository cloned, checked out at another branch or removed: its links read differently.
				const workspaceGit = event.name === "git.changed" && !(event.payload as { container?: string | null } | undefined)?.container;
				if (workspaceGit || event.name === "runner.status") void this.load();
			});
			void this.load();
		}
		let released = false;
		return () => {
			if (released) return;
			released = true;
			if (--this.#users > 0) return;
			this.#off?.();
			this.#off = null;
		};
	}

	async load(): Promise<void> {
		try {
			const { repos } = await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws: this.workspaceId } } }));
			this.repos = repos.map((r) => ({ id: r.repo.id, slug: r.repo.slug, fullName: r.repo.fullName, branch: r.branch, readOnly: r.readOnly }));
		} catch {
			// Offline or no access: links stay plain links.
		} finally {
			this.loaded = true;
		}
	}

	/** The repository an address belongs to, or null for any other address. Reactive: read it in a `$derived` or a render. */
	match(url: string): GithubMatch | null {
		const ref = parseGithubUrl(url);
		if (!ref) return null;
		const name = ref.fullName.toLowerCase();
		const repo = this.repos.find((r) => r.fullName.toLowerCase() === name);
		return repo ? { ref: { ...ref, fullName: repo.fullName }, repo, url } : null;
	}

	/** Where a file of a repository opens in Yard: the project's worktree of it, else the workspace's clone. */
	inApp(match: GithubMatch, place: LinkPlace): string | null {
		const { ref, repo } = match;
		if (ref.kind !== "file") return null;
		if (place.container) return place.worktrees.includes(repo.slug) ? fileHref(place.base, place.container, { root: repo.slug, path: ref.path, ...(ref.from ? { line: ref.from } : {}) }) : null;
		return fileHref(place.base, null, { root: "", path: `repos/${repo.slug}/${ref.path}`, ...(ref.from ? { line: ref.from } : {}) });
	}

	/** The chip for a link: its kind, its label (the link's own text when it says more than the address) and where it opens. */
	pill(url: string, text: string | null, place: LinkPlace): GithubPillProps | null {
		const match = this.match(url);
		if (!match) return null;
		const own = text?.trim() ?? "";
		const plain = !own || own === url || parseGithubUrl(own) !== null;
		const label = plain ? githubLabel(match.ref) : match.ref.kind === "pull" || match.ref.kind === "issue" ? `#${match.ref.number} ${own}` : own;
		const state = this.#cachedState(url);
		return { kind: match.ref.kind as GithubPillKind, label, href: url, title: url, state, inApp: this.inApp(match, place) };
	}

	/** The chip for a `[[code:…]]` or `[[repo:…]]` reference written before links went to GitHub. */
	referencePill(source: string, place: LinkPlace): { pill: GithubPillProps | null; text: string; length: number } | null {
		const found = readReference(source);
		if (!found) return null;
		const { kind, target, title } = found.ref;
		const slug = kind === "code" ? target.split("/")[0] : kind === "repo" ? target : null;
		const repo = slug ? this.repos.find((r) => r.slug === slug) : null;
		if (!repo) return { pill: null, text: title || target, length: found.length };
		let url = `https://github.com/${repo.fullName}`;
		if (kind === "code") {
			const lines = /#L(\d+)(?:-(\d+))?$/.exec(target);
			const path = target.slice(slug!.length + 1, lines ? lines.index : undefined);
			url += `/blob/${repo.branch.split("/").map(encodeURIComponent).join("/")}/${path.split("/").map(encodeURIComponent).join("/")}${lines ? `#L${lines[1]}${lines[2] ? `-L${lines[2]}` : ""}` : ""}`;
		}
		return { pill: this.pill(url, title, place), text: title || target, length: found.length };
	}

	// ── The hover card ────────────────────────────────────────────────────────────────────────

	/** The link the card is open for. */
	anchor = $state<HTMLElement | null>(null);
	#pending: HTMLElement | null = null;
	#openTimer: ReturnType<typeof setTimeout> | undefined;
	#closeTimer: ReturnType<typeof setTimeout> | undefined;
	readonly #peeks = new SvelteMap<string, { at: number; value: GithubPeek | null; error: string | null }>();
	readonly #inFlight = new Set<string>();

	hover(anchor: HTMLElement): void {
		clearTimeout(this.#closeTimer);
		if (anchor === this.anchor || anchor === this.#pending) return;
		clearTimeout(this.#openTimer);
		this.#pending = anchor;
		this.#openTimer = setTimeout(() => this.#show(anchor), OPEN_MS);
	}

	focus(anchor: HTMLElement): void {
		clearTimeout(this.#openTimer);
		clearTimeout(this.#closeTimer);
		this.#show(anchor);
	}

	leave(): void {
		clearTimeout(this.#openTimer);
		this.#pending = null;
		clearTimeout(this.#closeTimer);
		if (this.anchor) this.#closeTimer = setTimeout(() => this.hide(), CLOSE_MS);
	}

	keep(): void {
		clearTimeout(this.#closeTimer);
	}

	hide(): void {
		clearTimeout(this.#openTimer);
		clearTimeout(this.#closeTimer);
		this.#pending = null;
		this.anchor = null;
	}

	#show(anchor: HTMLElement): void {
		this.#pending = null;
		if (!anchor.isConnected || !anchor.dataset.ghLink) return this.hide();
		this.anchor = anchor;
	}

	#cachedState(url: string): GithubPillState | null {
		const value = this.#peeks.get(url)?.value;
		if (value?.kind === "pull") return value.draft && value.state === "open" ? "draft" : value.state;
		if (value?.kind === "issue") return value.state;
		return null;
	}

	/**
	 * What GitHub says of a pull request, issue or commit address (read once, again after a minute): undefined while
	 * it is read, null when it could not be. Reactive: read it in a `$derived` or a render.
	 */
	peekOf(url: string): GithubPeek | null | undefined {
		const cached = this.#peeks.get(url);
		if (!cached || Date.now() - cached.at > FRESH_MS) queueMicrotask(() => void this.#load(url));
		return cached ? cached.value : undefined;
	}

	async #load(url: string): Promise<void> {
		if (this.#inFlight.has(url)) return;
		this.#inFlight.add(url);
		try {
			const value = await unwrap(api.GET("/v1/workspaces/{ws}/github/peek", { params: { path: { ws: this.workspaceId }, query: { url } } }));
			this.#peeks.set(url, { at: Date.now(), value, error: null });
		} catch (err) {
			this.#peeks.set(url, { at: Date.now(), value: null, error: (err as Error)?.message || "Could not load it from GitHub." });
		} finally {
			this.#inFlight.delete(url);
		}
	}

	/** What the card shows, or null while it is closed. Read it in the template: it fills in when GitHub answers. */
	get view(): GithubPeekView | null {
		const anchor = this.anchor;
		const url = anchor?.dataset.ghLink;
		if (!anchor || !url) return null;
		const match = this.match(url);
		if (!match) return null;
		const { ref } = match;
		const kind = ref.kind as GithubPillKind;
		const label = githubLabel(ref);
		const inApp = anchor.hasAttribute("data-file-link") || anchor.hasAttribute("data-gh-in-app");
		const hint = inApp ? "Click to open in Yard, ⌘/Ctrl-click for GitHub" : "Click to open on GitHub";
		if (ref.kind === "file" || ref.kind === "tree" || ref.kind === "repo") {
			const where = ref.kind === "repo" ? `branch ${match.repo.branch}` : `${ref.fullName}, ${ref.path.split("/").slice(0, -1).join("/") || "/"}`;
			const details = ref.kind === "file" ? [ref.ref, ...(ref.from ? [`lines ${ref.from}${ref.to ? `–${ref.to}` : ""}`] : [])] : [];
			return { kind, heading: ref.kind === "repo" ? ref.fullName : label.replace(/:.*$/, ""), context: ref.kind === "repo" ? where : where, details, status: "ready", hint };
		}
		const cached = this.#peeks.get(url);
		if (!cached || Date.now() - cached.at > FRESH_MS) queueMicrotask(() => void this.#load(url));
		const context = `${ref.fullName}, ${label}`;
		if (!cached) return { kind, heading: "", context, status: "loading", hint };
		if (!cached.value) return { kind, heading: label, context: ref.fullName, status: "error", error: cached.error ?? undefined, hint };
		return { ...describe(cached.value), hint };
	}
}

export interface GithubPeekView {
	kind: GithubPillKind;
	heading: string;
	context: string;
	state?: GithubPillState | null;
	details?: string[];
	body?: string;
	status: "loading" | "ready" | "error";
	error?: string;
	hint?: string;
}

const when = (iso: string | null): string | null => {
	if (!iso) return null;
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
};

function describe(peek: GithubPeek): GithubPeekView {
	switch (peek.kind) {
		case "pull":
			return {
				kind: "pull",
				heading: peek.title,
				context: `${peek.fullName} #${peek.number}`,
				state: peek.draft && peek.state === "open" ? "draft" : peek.state,
				details: [peek.author, `${peek.headRef} into ${peek.baseRef}`, peek.additions !== null && peek.deletions !== null ? `+${peek.additions} −${peek.deletions}` : null, peek.comments ? `${peek.comments} comment${peek.comments === 1 ? "" : "s"}` : null, when(peek.updatedAt)].filter((d): d is string => !!d),
				status: "ready",
			};
		case "issue":
			return {
				kind: "issue",
				heading: peek.title,
				context: `${peek.fullName} #${peek.number}`,
				state: peek.state,
				details: [peek.author, ...peek.labels.slice(0, 4), peek.comments ? `${peek.comments} comment${peek.comments === 1 ? "" : "s"}` : null, when(peek.updatedAt)].filter((d): d is string => !!d),
				status: "ready",
			};
		case "commit": {
			const [first, ...rest] = peek.message.split("\n");
			return { kind: "commit", heading: first ?? peek.sha, context: `${peek.fullName}, ${peek.sha.slice(0, 7)}`, details: [peek.author, when(peek.date)].filter((d): d is string => !!d), body: rest.join("\n").trim() || undefined, status: "ready" };
		}
		case "repo":
			return { kind: "repo", heading: peek.fullName, context: `branch ${peek.defaultBranch}`, details: [peek.private ? "private" : "public"], body: peek.description ?? undefined, status: "ready" };
		default:
			return { kind: peek.kind, heading: peek.path, context: peek.fullName, status: "ready" };
	}
}

const all = new Map<string, GithubLinks>();

/** The shared link resolver of a workspace. */
export function githubLinksOf(workspaceId: string): GithubLinks {
	let found = all.get(workspaceId);
	if (!found) {
		found = new GithubLinks(workspaceId);
		all.set(workspaceId, found);
	}
	return found;
}
