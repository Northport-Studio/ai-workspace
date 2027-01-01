/**
 * The Share menu (plan A31, §2.2): the top bar's Share opens it for what the page shows. A page that shows an object
 * gives its target (`provide`); without one it shares the page's link. The menu says who can open it (everyone in
 * the org, or only the project's people, from the project's sharing), offers a doc's view-only public link, and
 * copies the link. Groups come with O·guests; until there are groups none are listed.
 */
import { getContext, setContext } from "svelte";
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

type ShareInfo = components["schemas"]["Share"];
type DocShareInfo = components["schemas"]["DocShareState"];

export interface ShareTarget {
	/** "doc", "prototype", "page": what the menu calls it ("Who can open this doc"). */
	noun: string;
	title: string;
	/** The project it is in (the workspace id its sharing is read from); null for a page of the org. */
	projectId: string | null;
	projectName?: string;
	/** A doc's id, for its public link. */
	docId?: string | null;
	/** The link copied; the page's own URL when left out. */
	href?: string;
	/** Where the project's people are managed. */
	membersHref?: string;
}

export interface ShareDeps {
	copy: (text: string) => Promise<void>;
	notify: (text: string, tone?: "default" | "error") => void;
	/** The page's link, when the target gives none. */
	here: () => string;
	orgName: () => string;
}

/** What the menu reads and changes: the API in the app, fakes in tests. */
export interface ShareIO {
	project(projectId: string): Promise<ShareInfo>;
	docLink(projectId: string, docId: string): Promise<DocShareInfo>;
	setDocLink(projectId: string, docId: string, on: boolean): Promise<DocShareInfo>;
}

export const httpShareIO: ShareIO = {
	project: (ws) => unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws } } })),
	docLink: (ws, doc) => unwrap(api.GET("/v1/workspaces/{ws}/docs/{doc}/share", { params: { path: { ws, doc } } })),
	setDocLink: (ws, doc, on) =>
		unwrap(on ? api.PUT("/v1/workspaces/{ws}/docs/{doc}/share", { params: { path: { ws, doc } } }) : api.DELETE("/v1/workspaces/{ws}/docs/{doc}/share", { params: { path: { ws, doc } } })),
};

/** One line of the menu's "who can open" group. */
export interface ShareAudience {
	id: "org" | "project";
	label: string;
	/** "can edit", "can view", "3 people". */
	meta: string;
	checked: boolean;
}

/** Who can open a thing of a project: everyone in the org (with their access), or only the project's people. */
export function shareAudience(info: Pick<ShareInfo, "orgName" | "orgAccess" | "members">, projectName: string): ShareAudience[] {
	const people = info.members.filter((m) => m.role !== null).length;
	return [
		{ id: "org", label: `Everyone in ${info.orgName}`, meta: info.orgAccess === "edit" ? "can edit" : info.orgAccess === "view" ? "can view" : "", checked: info.orgAccess !== "none" },
		{ id: "project", label: `People in ${projectName}`, meta: `${people} ${people === 1 ? "person" : "people"}`, checked: info.orgAccess === "none" },
	];
}

export class ShareHost {
	target = $state.raw<ShareTarget | null>(null);
	open = $state(false);
	anchor = $state.raw<HTMLElement | null>(null);
	info = $state.raw<ShareInfo | null>(null);
	link = $state.raw<DocShareInfo | null>(null);
	loading = $state(false);
	busy = $state(false);
	error = $state<string | null>(null);
	#seq = 0;

	constructor(
		readonly deps: ShareDeps,
		readonly io: ShareIO = httpShareIO,
	) {}

	/** What Share shares while the page shows it; returns what takes it away. */
	provide(target: ShareTarget): () => void {
		this.target = target;
		return () => {
			if (this.target === target) {
				this.target = null;
				this.open = false;
			}
		};
	}

	/** Opens the menu at the Share button, or closes it. */
	async toggle(anchor: HTMLElement | null): Promise<void> {
		if (this.open) return this.close();
		this.anchor = anchor;
		this.open = true;
		await this.load();
	}

	close(): void {
		this.open = false;
	}

	async load(): Promise<void> {
		const target = this.target;
		const seq = ++this.#seq;
		this.info = null;
		this.link = null;
		this.error = null;
		if (!target?.projectId) return;
		this.loading = true;
		try {
			const [info, link] = await Promise.all([this.io.project(target.projectId), target.docId ? this.io.docLink(target.projectId, target.docId).catch(() => null) : Promise.resolve(null)]);
			if (seq !== this.#seq) return;
			this.info = info;
			this.link = link;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	get noun(): string {
		return this.target?.noun ?? "page";
	}

	get audience(): ShareAudience[] {
		return this.info ? shareAudience(this.info, this.target?.projectName ?? "the project") : [];
	}

	/** The doc's public link can be switched here: links are allowed and the caller may manage it. */
	get canLink(): boolean {
		return !!this.link?.allowed && !!this.link.canManage;
	}

	get linkOn(): boolean {
		return !!this.link?.share;
	}

	async copy(): Promise<void> {
		const href = this.target?.href ?? this.deps.here();
		try {
			await this.deps.copy(href);
			this.deps.notify(this.target ? `Copied link to ${this.target.title || "Untitled"}` : "Link copied");
		} catch {
			this.deps.notify("Could not copy the link", "error");
		}
		this.close();
	}

	/** Turns the doc's view-only public link on or off; on copies it. */
	async setLink(on: boolean): Promise<void> {
		const target = this.target;
		if (!target?.projectId || !target.docId || !this.canLink) return;
		this.busy = true;
		try {
			this.link = await this.io.setDocLink(target.projectId, target.docId, on);
			const url = this.link.share?.url;
			if (on && url) {
				await this.deps.copy(url).catch(() => undefined);
				this.deps.notify("Public link copied: anyone with it can view");
			} else if (!on) this.deps.notify("The public link no longer opens the doc");
		} catch (err) {
			this.deps.notify(errorText(err), "error");
		} finally {
			this.busy = false;
		}
	}
}

const KEY = Symbol("share-host");

export function setShareHost(host: ShareHost): ShareHost {
	return setContext(KEY, host);
}

/** The shell's Share host; null outside the shell (the design system, tests). */
export function getShareHost(): ShareHost | null {
	return getContext<ShareHost | undefined>(KEY) ?? null;
}
