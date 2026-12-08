/**
 * A pane's stack of what was opened in it: a reference clicked in a project's work or chat opens over that pane, each
 * on the one before, with back and Expand; what is under it stays mounted with its scroll. Which kinds open how is on the
 * kind (`inPlace` in the entity registry). Doc, sheet, prototype and monitor pages hold workspace-wide state, so they
 * run in a frame of the app with no chrome of its own (`PANE_FRAME`), which hands the links clicked in it back here.
 */
import { capabilitiesOf, entityKey, type EntityRef, type InPlaceView } from "@yard/shared/entity";
import type { CodeRoot } from "#lib/code/roots.ts";
import { WorkbenchState } from "#lib/code/workbench.svelte.ts";
import { CommitDiff } from "#lib/state/commit-diff.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { refOfHref } from "./pane-ref.ts";

/** The name of a frame showing a page in a pane: it stays through the frame's own navigation. */
export const PANE_FRAME = "yard-pane";
export const isPaneFrame = (): boolean => typeof window !== "undefined" && window.name === PANE_FRAME;

export interface PaneEntry {
	key: string;
	ref: EntityRef;
	view: InPlaceView;
	/** Where Expand goes. */
	href: string;
	title: string;
	/** A commit's changes, loading from when it was opened. */
	diff: CommitDiff | null;
	/** A file's root in the editor. */
	bench: WorkbenchState | null;
}

/** The project a reference is in (its scope, or the project itself), else null: the workspace. */
export const paneProject = (ref: EntityRef): string | null => ref.scope?.containerId ?? (ref.kind === "project" ? ref.id : null);

/** Where a file a pane opens lives: its project's worktree of a repository, its project, or the workspace. */
function paneRoot(ref: EntityRef): CodeRoot {
	const slug = paneProject(ref);
	return slug ? (ref.repo?.repoId ? { scope: "worktree", container: slug, repo: ref.repo.repoId } : { scope: "container", container: slug }) : { scope: "workspace" };
}

export interface PaneDeps {
	session: () => WorkspaceSession;
	base: () => string;
	/** The project the pane is in. */
	here: () => string | null;
	go: (href: string) => void;
}

/** What a plain press on a link is, or null for a press that keeps its own meaning (Ctrl/Cmd, Shift, the middle button). */
function plainLink(event: MouseEvent): HTMLAnchorElement | null {
	if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
	const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
	// A picture in a reply has its own lightbox; a link for a new window or to save stays that.
	if (!link || link.hasAttribute("data-chat-image") || link.hasAttribute("download") || (link.target && link.target !== "_self")) return null;
	return link;
}

/**
 * A link to a file of the Files view on screen, pressed in that view (not in something opened over it): the file opens
 * there, as the view's own links do, instead of over it.
 */
function opensInView(link: HTMLAnchorElement): boolean {
	if (link.closest("[data-pane-overlay]")) return false;
	const to = new URL(link.href, location.href);
	const here = new URL(location.href);
	const same = (key: string) => to.searchParams.get(key) === here.searchParams.get(key);
	return to.origin === here.origin && to.pathname === here.pathname && to.searchParams.has("path") && same("tab") && same("root");
}

/** Something else has Esc while it is open. */
const escapeTaken = (): boolean => !!document.querySelector("[role='dialog'], [role='menu']");

/** The panes with something open, the one last opened in at the end: Esc is for that one. */
let opened: PaneStack[] = [];

export class PaneStack {
	entries = $state.raw<PaneEntry[]>([]);
	/** The open file has unsaved changes: leaving it waits for this to be answered. */
	leaving = $state.raw<(() => void) | null>(null);
	#dirty = new Set<string>();
	#returnTo: HTMLElement | null = null;

	constructor(private readonly deps: PaneDeps) {}

	get session(): WorkspaceSession {
		return this.deps.session();
	}
	get base(): string {
		return this.deps.base();
	}
	get open(): boolean {
		return this.entries.length > 0;
	}
	get top(): PaneEntry | null {
		return this.entries.at(-1) ?? null;
	}

	/** Opens it on top, or goes back to it if it is in the stack. A kind that does not open in place goes to its page. */
	show(ref: EntityRef, href: string, title?: string): void {
		const view = capabilitiesOf(ref).inPlace;
		if (!view) return this.deps.go(href);
		const key = `${entityKey(ref)}${ref.repo?.lines?.from ?? ""}`;
		const at = this.entries.findIndex((entry) => entry.key === key);
		if (at >= 0) return this.jump(at);
		if (!this.open) this.#returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const name = ref.label || title?.trim() || ref.id.split("/").pop() || ref.id;
		let diff: CommitDiff | null = null;
		if (view === "commit") {
			diff = new CommitDiff(this.session.workspace?.id ?? "", ref.scope?.containerId ?? null, ref.id, ref.repo?.repoId ?? null);
			void diff.load();
		}
		let bench: WorkbenchState | null = null;
		if (view === "file") {
			const session = this.session;
			const root = paneRoot(ref);
			bench = new WorkbenchState({ workspaceId: session.workspace?.id ?? "", root, initialPath: ref.id, toast: (text, tone) => session.toast(text, tone), conflicted: (path) => session.files.conflicted(root, path) });
		}
		this.entries = [...this.entries, { key, ref, view, href, title: name, diff, bench }];
		opened = [...opened.filter((pane) => pane !== this), this];
	}

	/** Opens what the address points at; false when it is no one thing, and is for following. */
	openHref(href: string, title?: string): boolean {
		const ref = refOfHref(href, this.deps.base(), this.deps.here(), location.origin);
		if (!ref || !capabilitiesOf(ref).inPlace) return false;
		this.show(ref, href, title);
		return true;
	}

	#leave(from: number, then: () => void): void {
		if (this.entries.slice(from).some((entry) => this.#dirty.has(entry.key))) this.leaving = then;
		else then();
	}
	confirmLeave(): void {
		const then = this.leaving;
		this.leaving = null;
		then?.();
	}

	#cut(length: number): void {
		for (const entry of this.entries.slice(length)) this.#dirty.delete(entry.key);
		this.entries = this.entries.slice(0, length);
		if (!length) {
			opened = opened.filter((pane) => pane !== this);
			this.#returnTo?.focus?.();
			this.#returnTo = null;
		}
	}

	back = (): void => this.#leave(this.entries.length - 1, () => this.#cut(this.entries.length - 1));
	close = (): void => this.#leave(0, () => this.#cut(0));
	/** Back to what is at `index` in the stack. */
	jump = (index: number): void => this.#leave(index + 1, () => this.#cut(index + 1));
	expand = (): void => {
		const href = this.top?.href;
		if (href) this.#leave(0, () => (this.#cut(0), this.deps.go(href)));
	};
	/** Forgets it all at once: the pane is going to another project. */
	clear(): void {
		this.#dirty.clear();
		this.leaving = null;
		this.entries = [];
		this.#returnTo = null;
		opened = opened.filter((pane) => pane !== this);
	}
	setDirty(key: string, dirty: boolean): void {
		if (dirty) this.#dirty.add(key);
		else this.#dirty.delete(key);
	}

	/** On the pane, before anything in it hears the press. */
	click = (event: MouseEvent): void => {
		const link = plainLink(event);
		if (link && !opensInView(link) && this.openHref(link.href, link.textContent ?? undefined)) {
			event.preventDefault();
			event.stopPropagation();
		}
	};

	keydown = (event: KeyboardEvent): void => {
		if (event.key !== "Escape" || event.defaultPrevented || !this.open || opened.at(-1) !== this || escapeTaken()) return;
		event.preventDefault();
		this.back();
	};
}

interface FrameMessage {
	yardPane: "open" | "back";
	href?: string;
	title?: string;
}

/** A message a page in a pane's frame sent, or null for anything else in the window's post. */
export function paneMessage(event: MessageEvent): FrameMessage | null {
	if (event.origin !== location.origin) return null;
	const data = event.data as FrameMessage | null;
	return data && (data.yardPane === "open" || data.yardPane === "back") ? data : null;
}

/** In a pane's frame: what is clicked there opens in the pane, and Esc goes back. Returns what stops that. */
export function followPaneFrame(base: () => string): () => void {
	const post = (message: FrameMessage) => window.parent.postMessage(message, location.origin);
	const click = (event: MouseEvent) => {
		const link = plainLink(event);
		if (!link || new URL(link.href).pathname === location.pathname) return;
		const ref = refOfHref(link.href, base(), null, location.origin);
		if (!ref || !capabilitiesOf(ref).inPlace) return;
		event.preventDefault();
		event.stopPropagation();
		post({ yardPane: "open", href: link.href, title: link.textContent ?? undefined });
	};
	const keydown = (event: KeyboardEvent) => {
		if (event.key === "Escape" && !escapeTaken()) post({ yardPane: "back" });
	};
	document.addEventListener("click", click, true);
	window.addEventListener("keydown", keydown);
	return () => {
		document.removeEventListener("click", click, true);
		window.removeEventListener("keydown", keydown);
	};
}
