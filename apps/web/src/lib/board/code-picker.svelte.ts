/**
 * "/" → Code from a repository in a board's doc, past the code blocks the board already has: the workspace's
 * repositories, then the files of one, then the whole file or some of its lines. What is picked becomes a code block
 * on the board (`CanvasState.addCode`), placed in the doc like any other block. A repository's files are listed the
 * first time it is opened here.
 */
import { SvelteMap } from "svelte/reactivity";
import { baseName, parseCodeTarget, type Reference } from "@yard/shared/doc";
import { api, unwrap } from "#lib/api.ts";
import { rankFiles } from "#lib/code/search.ts";
import { sourcesOf, type WorkspaceSources } from "#lib/code/sources.svelte.ts";
import type { ReferenceOption, ReferencePrompt, ReferenceScope } from "#lib/editor/references.svelte.ts";
import { fileView } from "#lib/files/view-options.svelte.ts";

/** At most this many files of a repository are listed for a search. */
const MAX_FILES = 60;
/** A line range as typed: `12`, `12-40`, `L12-L40`, `12:40`, `12–40`. */
const LINES = /^\s*L?(\d+)\s*(?:[-–:]\s*L?(\d+))?\s*$/i;

type Listing = { status: "loading" } | { status: "ready"; files: string[] } | { status: "error"; error: string };

/** A picked excerpt: the repository it is of, and the file and lines. */
export interface PickedExcerpt {
	repo: { repoId: string; slug: string };
	path: string;
	from?: number;
	to?: number;
}

export class RepoCodePicker {
	readonly #sources: WorkspaceSources;
	readonly #lists = new SvelteMap<string, Listing>();
	#release: (() => void) | null = null;

	constructor(workspaceId: string) {
		this.#sources = sourcesOf(workspaceId);
	}

	/** The picker opened or closed: the workspace's repositories are followed while it is open. A list that failed is asked for again the next time. */
	picking(open: boolean): void {
		if (open) {
			this.#release ??= this.#sources.use();
			for (const [slug, list] of this.#lists) if (list.status === "error") this.#lists.delete(slug);
		} else {
			this.#release?.();
			this.#release = null;
		}
	}

	dispose(): void {
		this.picking(false);
	}

	/** The repositories are not known yet, or a repository's files are being listed. */
	get loading(): boolean {
		return !this.#sources.loaded || [...this.#lists.values()].some((list) => list.status === "loading");
	}

	/** The workspace's repositories, by name: picking one lists its files. */
	repos(): ReferenceOption[] {
		return [...this.#sources.repos]
			.sort((a, b) => a.repo.fullName.localeCompare(b.repo.fullName))
			.map((mount) => ({
				id: `repo:${mount.repo.slug}`,
				title: mount.repo.fullName,
				meta: mount.state === "cloning" ? "Cloning…" : mount.branch || mount.repo.defaultBranch,
				kind: "repo" as const,
				group: "Repositories",
				next: `code:${mount.repo.slug}` as const,
				ref: { kind: "repo", target: mount.repo.slug, title: mount.repo.fullName } satisfies Reference,
			}));
	}

	/** What matches the search in a repository (its files) or in a file (its lines); null for a scope that is not one of these. */
	search(scope: ReferenceScope, query: string): ReferenceOption[] | null {
		const at = this.#scope(scope);
		if (!at) return null;
		return at.path === undefined ? this.#files(at.slug, query) : this.#lines(at.slug, at.path, query);
	}

	prompt(scope: ReferenceScope): ReferencePrompt | null {
		if (scope === "kind:code") return { label: "Code from a repository", placeholder: "Search code and repositories…", empty: "No repository is in this workspace yet. Add one in Files or on a canvas." };
		const at = this.#scope(scope);
		if (!at) return null;
		const name = this.#sources.repos.find((mount) => mount.repo.slug === at.slug)?.repo.fullName ?? at.slug;
		if (at.path === undefined) {
			const list = this.#lists.get(at.slug);
			return { label: name, placeholder: `Search files in ${name.split("/").pop()}…`, empty: list?.status === "error" ? list.error : "This repository has no files to show." };
		}
		return { label: baseName(at.path), placeholder: "Lines, like 12-40, or Enter for the whole file", empty: "Type a line or a range of lines, like 12-40." };
	}

	/** The excerpt a line option stands for; null for any other option, or a repository that left the workspace. */
	excerpt(option: ReferenceOption): PickedExcerpt | null {
		if (option.ref.kind !== "code") return null;
		const code = parseCodeTarget(option.ref.target);
		const mount = code && this.#sources.repos.find((candidate) => candidate.repo.slug === code.repo);
		if (!code || !mount) return null;
		return { repo: { repoId: mount.repo.id, slug: mount.repo.slug }, path: code.path, from: code.from, to: code.from === undefined ? undefined : (code.to ?? code.from) };
	}

	/** `code:<repo>` and `code:<repo>/<path>`, read. */
	#scope(scope: ReferenceScope): { slug: string; path?: string } | null {
		if (!scope.startsWith("code:")) return null;
		const rest = scope.slice(5);
		const slash = rest.indexOf("/");
		return slash < 0 ? { slug: rest } : { slug: rest.slice(0, slash), path: rest.slice(slash + 1) };
	}

	#files(slug: string, query: string): ReferenceOption[] {
		const list = this.#lists.get(slug);
		// Read while the options are worked out: the list is asked for once that is done.
		if (!list) queueMicrotask(() => void this.#list(slug));
		if (list?.status !== "ready") return [];
		const out: ReferenceOption[] = [];
		for (const path of rankFiles(list.files, query, MAX_FILES)) {
			if (!parseCodeTarget(`${slug}/${path}`)) continue;
			const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined;
			out.push({ id: path, title: baseName(path), meta: dir, kind: "code", next: `code:${slug}/${path}`, ref: { kind: "code", target: `${slug}/${path}`, title: baseName(path) } });
		}
		return out;
	}

	/** The lines typed, when they are lines, then the whole file. */
	#lines(slug: string, path: string, query: string): ReferenceOption[] {
		const name = baseName(path);
		const whole: ReferenceOption = { id: "whole", title: "Whole file", meta: name, kind: "code", ref: { kind: "code", target: `${slug}/${path}`, title: name } };
		if (!query.trim()) return [whole];
		const typed = LINES.exec(query);
		if (!typed) return [];
		const a = Number(typed[1]);
		const b = typed[2] === undefined ? a : Number(typed[2]);
		const [from, to] = a <= b ? [a, b] : [b, a];
		if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1) return [whole];
		const range = from === to ? `L${from}` : `L${from}-${to}`;
		return [{ id: "lines", title: from === to ? `Line ${from}` : `Lines ${from}–${to}`, meta: name, kind: "code", ref: { kind: "code", target: `${slug}/${path}#${range}`, title: name } }, whole];
	}

	async #list(slug: string): Promise<void> {
		if (this.#lists.has(slug)) return;
		this.#lists.set(slug, { status: "loading" });
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.#sources.workspaceId }, query: { scope: "repo", repo: slug } } }));
			this.#lists.set(slug, { status: "ready", files: fileView.visible(list.files) });
		} catch (err) {
			const code = (err as { code?: string }).code;
			this.#lists.set(slug, { status: "error", error: code === "runner_offline" ? "The runner is offline: the files cannot be listed." : (err as Error)?.message || "The files could not be listed." });
		}
	}
}
