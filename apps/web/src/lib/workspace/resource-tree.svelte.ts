/**
 * The Repositories of Resources as a full tree: each repository's files, read once it unfolds or a filter needs them,
 * with folders opening under their row. A filter unfolds to whatever matches, and the rest is left out.
 */
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import type { NavDoc } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";

export interface TreeRepo {
	id: string;
	slug: string;
}

interface Listing {
	status: "loading" | "ready" | "error";
	files: string[];
}

interface Folder {
	folders: Map<string, Folder>;
	files: string[];
}

function folderOf(paths: readonly string[]): Folder {
	const root: Folder = { folders: new Map(), files: [] };
	for (const path of paths) {
		const parts = path.split("/");
		const name = parts.pop()!;
		let at = root;
		for (const part of parts) {
			let next = at.folders.get(part);
			if (!next) at.folders.set(part, (next = { folders: new Map(), files: [] }));
			at = next;
		}
		at.files.push(name);
	}
	return root;
}

export class ResourceTree {
	#workspace: string;
	#base: () => string;
	readonly #listings = new SvelteMap<string, Listing>();
	readonly #open = new SvelteSet<string>();

	constructor(workspace: string, base: () => string) {
		this.#workspace = workspace;
		this.#base = base;
	}

	isOpen = (key: string): boolean => this.#open.has(key);

	toggle(key: string, repo?: string): void {
		if (this.#open.has(key)) this.#open.delete(key);
		else this.#open.add(key);
		if (repo) this.load(repo);
	}

	load(slug: string): void {
		if (this.#listings.has(slug)) return;
		this.#listings.set(slug, { status: "loading", files: [] });
		void unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.#workspace }, query: { scope: "repo", repo: slug } } })).then(
			(list) => this.#listings.set(slug, { status: "ready", files: list.files }),
			() => this.#listings.set(slug, { status: "error", files: [] }),
		);
	}

	/** Reads what a filter has to look through. Called from a component's effect: a read here is not part of a derived. */
	loadAll(repos: readonly TreeRepo[]): void {
		for (const repo of repos) this.load(repo.slug);
	}

	/** Whether anything under a repository matches. */
	matches(repo: TreeRepo, needle: string): boolean {
		return (this.#listings.get(repo.slug)?.files ?? []).some((path) => path.toLowerCase().includes(needle));
	}

	/** The rows under a repository's row, with a filter when one is typed. */
	rows(repo: TreeRepo, needle: string): NavDoc[] {
		const listing = this.#listings.get(repo.slug);
		const key = `${repo.id}:`;
		if (!needle && !this.#open.has(key)) return [];
		if (!listing || listing.status === "loading") return [this.#note(repo, "Loading files…")];
		if (listing.status === "error") return [this.#note(repo, "The files could not be read")];
		const files = needle ? listing.files.filter((path) => path.toLowerCase().includes(needle)) : listing.files;
		if (!files.length) return [this.#note(repo, needle ? "No file matches" : "No files")];
		return this.#walk(repo, folderOf(files), "", 1, !!needle);
	}

	#note(repo: TreeRepo, title: string): NavDoc {
		return { id: `${repo.id}::note`, title, href: "#", icon: "info", kind: "view", depth: 1, onselect: () => {} };
	}

	#walk(repo: TreeRepo, folder: Folder, prefix: string, depth: number, all: boolean): NavDoc[] {
		const rows: NavDoc[] = [];
		const base = `${this.#base()}/repos/${encodeURIComponent(repo.slug)}/file`;
		for (const name of [...folder.folders.keys()].sort()) {
			const path = `${prefix}${name}`;
			const key = `${repo.id}:${path}/`;
			const open = all || this.#open.has(key);
			rows.push({ id: key, title: name, href: "#", icon: "folder", kind: "view", depth, mono: true, unfolds: open ? "open" : "folded", onselect: () => this.toggle(key), children: open ? this.#walk(repo, folder.folders.get(name)!, `${path}/`, depth + 1, all) : undefined });
		}
		for (const name of folder.files.sort()) {
			const path = `${prefix}${name}`;
			rows.push({ id: `${repo.id}:${path}`, title: name, href: `${base}?path=${encodeURIComponent(path)}`, icon: "file", kind: "file", depth, mono: true, ref: { kind: "file", id: `${repo.id}:${path}`, repoId: repo.id, path, label: name } });
		}
		return rows;
	}
}
