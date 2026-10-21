/**
 * "/" → Code from a repository in a doc, past the code blocks the library already has: the workspace's
 * repositories, then the files of one, then the whole file or some of its lines. What is picked becomes a code block
 * in the library (`CanvasState.addCode`), placed in the doc like any other block. A repository's files are listed the
 * first time it is opened here.
 *
 * Files come from the repository's reference clone at its branch unless "From" above them says otherwise: a project's
 * worktree of it, or another branch, tag or commit. The scope carries that choice after the repository's slug:
 * `code:<repo>@` lists the choices, `code:<repo>@ref=<ref>` and `code:<repo>@wt=<project>` the files from there (the
 * ref URI-encoded, so its slashes stay apart from the file's path).
 */
import { SvelteMap } from "svelte/reactivity";
import { baseName, isGitRef, parseCodeTarget, type Reference } from "@yard/shared/doc";
import { api, unwrap } from "#lib/api.ts";
import { rootKey, rootQuery, type CodeRoot } from "#lib/code/roots.ts";
import { rankFiles } from "#lib/code/search.ts";
import { sourcesOf, type MountedRepo, type WorkspaceSources } from "#lib/code/sources.svelte.ts";
import type { ReferenceOption, ReferencePrompt, ReferenceScope } from "#lib/editor/references.svelte.ts";
import { fileView } from "#lib/files/view-options.svelte.ts";

/** At most this many files of a repository are listed for a search. */
const MAX_FILES = 60;
/** At most this many branches are listed for a search. */
const MAX_BRANCHES = 40;
/** A line range as typed: `12`, `12-40`, `L12-L40`, `12:40`, `12–40`. */
const LINES = /^\s*L?(\d+)\s*(?:[-–:]\s*L?(\d+))?\s*$/i;

type Listing<T> = { status: "loading" } | { status: "ready"; items: T } | { status: "error"; error: string };

/** Where a repository's files are read from: its reference clone as checked out, a branch, tag or commit, or a project's worktree. */
type Source = { kind: "clone" } | { kind: "ref"; ref: string } | { kind: "worktree"; container: string };

/** A picked excerpt: the repository it is of, the file and lines, and where it is read from when not the reference clone. */
export interface PickedExcerpt {
	repo: { repoId: string; slug: string };
	path: string;
	from?: number;
	to?: number;
	ref?: string;
	container?: string;
}

/** A scope of this picker, read: the repository, where from (`choosing` while the person picks that), and the file. */
interface At {
	slug: string;
	source: Source;
	choosing: boolean;
	path?: string;
}

const sourcePart = (source: Source): string => (source.kind === "ref" ? `@ref=${encodeURIComponent(source.ref)}` : source.kind === "worktree" ? `@wt=${source.container}` : "");

export class RepoCodePicker {
	readonly #sources: WorkspaceSources;
	/** File lists, by root (`rootKey`). */
	readonly #lists = new SvelteMap<string, Listing<string[]>>();
	/** Branch lists, by repository slug. */
	readonly #branches = new SvelteMap<string, Listing<string[]>>();
	#release: (() => void) | null = null;

	constructor(workspaceId: string) {
		this.#sources = sourcesOf(workspaceId);
	}

	/** The picker opened or closed: the workspace's repositories are followed while it is open. A list that failed is asked for again the next time. */
	picking(open: boolean): void {
		if (open) {
			this.#release ??= this.#sources.use();
			for (const lists of [this.#lists, this.#branches]) for (const [key, list] of lists) if (list.status === "error") lists.delete(key);
		} else {
			this.#release?.();
			this.#release = null;
		}
	}

	dispose(): void {
		this.picking(false);
	}

	/** The repositories are not known yet, or a repository's files or branches are being listed. */
	get loading(): boolean {
		return !this.#sources.loaded || [...this.#lists.values(), ...this.#branches.values()].some((list) => list.status === "loading");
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

	/** What matches the search in a repository (its files), in where to read it from, or in a file (its lines); null for a scope that is not one of these. */
	search(scope: ReferenceScope, query: string): ReferenceOption[] | null {
		const at = this.#scope(scope);
		if (!at) return null;
		if (at.choosing) return this.#choices(at.slug, query);
		return at.path === undefined ? this.#files(at, query) : this.#lines(at, at.path, query, scope);
	}

	prompt(scope: ReferenceScope): ReferencePrompt | null {
		if (scope === "kind:code") return { label: "Code from a repository", placeholder: "Search code and repositories…", empty: "No repository is in this workspace yet. Add one in Files or on a canvas." };
		const at = this.#scope(scope);
		if (!at) return null;
		const name = this.#mount(at.slug)?.repo.fullName ?? at.slug;
		if (at.choosing) {
			const list = this.#branches.get(at.slug);
			return { label: "From", placeholder: "Branch, tag, commit or worktree…", empty: list?.status === "error" ? list.error : "Nothing matches. Type a tag or a commit to read the files at it." };
		}
		if (at.path === undefined) {
			const list = this.#lists.get(rootKey(this.#root(at)));
			const where = at.source.kind === "clone" ? "" : ` ${this.#where(at.slug, at.source)}`;
			return { label: `${name}${where}`, placeholder: `Search files in ${name.split("/").pop()}…`, empty: list?.status === "error" ? list.error : "This repository has no files to show." };
		}
		return { label: baseName(at.path), placeholder: "Lines, like 12-40, or Enter for the whole file", empty: "Type a line or a range of lines, like 12-40." };
	}

	/** The excerpt a line option stands for; null for any other option, or a repository that left the workspace. */
	excerpt(option: ReferenceOption): PickedExcerpt | null {
		if (option.ref.kind !== "code") return null;
		const code = parseCodeTarget(option.ref.target);
		const mount = code && this.#mount(code.repo);
		if (!code || !mount) return null;
		const source = (option.scope && this.#scope(option.scope)?.source) || (code.ref ? { kind: "ref" as const, ref: code.ref } : { kind: "clone" as const });
		return {
			repo: { repoId: mount.repo.id, slug: mount.repo.slug },
			path: code.path,
			from: code.from,
			to: code.from === undefined ? undefined : (code.to ?? code.from),
			...(source.kind === "ref" ? { ref: source.ref } : source.kind === "worktree" ? { container: source.container } : {}),
		};
	}

	#mount(slug: string): MountedRepo | undefined {
		return this.#sources.repos.find((mount) => mount.repo.slug === slug);
	}

	/** `code:<repo>`, `code:<repo>@…` and `code:<repo>[@…]/<path>`, read. */
	#scope(scope: ReferenceScope): At | null {
		if (!scope.startsWith("code:")) return null;
		const rest = scope.slice(5);
		const slash = rest.indexOf("/");
		const head = slash < 0 ? rest : rest.slice(0, slash);
		const path = slash < 0 ? undefined : rest.slice(slash + 1);
		const mark = head.indexOf("@");
		const slug = mark < 0 ? head : head.slice(0, mark);
		if (mark < 0) return { slug, source: { kind: "clone" }, choosing: false, path };
		const part = head.slice(mark + 1);
		if (!part) return path === undefined ? { slug, source: { kind: "clone" }, choosing: true } : null;
		if (part.startsWith("wt=")) return { slug, source: { kind: "worktree", container: part.slice(3) }, choosing: false, path };
		if (!part.startsWith("ref=")) return null;
		let ref: string;
		try {
			ref = decodeURIComponent(part.slice(4));
		} catch {
			return null;
		}
		return isGitRef(ref) ? { slug, source: { kind: "ref", ref }, choosing: false, path } : null;
	}

	#root(at: At): CodeRoot {
		if (at.source.kind === "worktree") return { scope: "worktree", container: at.source.container, repo: at.slug };
		return at.source.kind === "ref" ? { scope: "repo", repo: at.slug, ref: at.source.ref } : { scope: "repo", repo: at.slug };
	}

	/** How a source is said: "at release/2.0", "in Fix the login". */
	#where(slug: string, source: Source): string {
		if (source.kind === "ref") return `at ${source.ref}`;
		if (source.kind === "worktree") return `in ${this.#worktrees(slug).find((tree) => tree.container === source.container)?.title ?? source.container}`;
		return "";
	}

	/** The projects with a worktree of this repository that is still there. */
	#worktrees(slug: string): { container: string; title: string; branch: string }[] {
		return this.#sources.containers.flatMap((project) => project.repos.filter((repo) => repo.slug === slug && repo.mode === "worktree" && !repo.worktreeRemoved).map((repo) => ({ container: project.slug, title: project.title, branch: repo.branch })));
	}

	/** Where the files can come from: the reference clone (first, the default), the projects' worktrees, then the branches; what is typed may be a tag or a commit. */
	#choices(slug: string, query: string): ReferenceOption[] {
		const mount = this.#mount(slug);
		const words = query.trim().toLowerCase();
		const matches = (option: ReferenceOption) => !words || `${option.title} ${option.meta ?? ""}`.toLowerCase().includes(words);
		const ref = { kind: "repo", target: slug, title: mount?.repo.fullName ?? slug } satisfies Reference;
		const clone: ReferenceOption = { id: "clone", title: "Reference clone", meta: mount?.branch || mount?.repo.defaultBranch, kind: "repo", group: "Checked out", next: `code:${slug}`, ref };
		const trees: ReferenceOption[] = this.#worktrees(slug).map((tree) => ({ id: `wt:${tree.container}`, title: tree.title, meta: `worktree · ${tree.branch}`, kind: "project", group: "Project worktrees", next: `code:${slug}@wt=${tree.container}`, ref }));
		const listed = this.#branchList(slug);
		const branches: ReferenceOption[] = listed.map((name) => ({ id: `ref:${name}`, title: name, kind: "branch", group: "Branches", next: `code:${slug}${sourcePart({ kind: "ref", ref: name })}`, ref }));
		const out = [clone, ...trees].filter(matches);
		out.push(...branches.filter(matches).slice(0, MAX_BRANCHES));
		const typed = query.trim();
		if (typed && isGitRef(typed) && !listed.includes(typed)) out.push({ id: "typed", title: typed, meta: "tag or commit", kind: "branch", group: "Branches", next: `code:${slug}${sourcePart({ kind: "ref", ref: typed })}`, ref });
		return out;
	}

	#branchList(slug: string): string[] {
		const list = this.#branches.get(slug);
		if (!list) queueMicrotask(() => void this.#listBranches(slug));
		return list?.status === "ready" ? list.items : [];
	}

	#files(at: At, query: string): ReferenceOption[] {
		const root = this.#root(at);
		const list = this.#lists.get(rootKey(root));
		// Read while the options are worked out: the list is asked for once that is done.
		if (!list) queueMicrotask(() => void this.#list(root));
		const out: ReferenceOption[] = [];
		const head = `${at.slug}${sourcePart(at.source)}`;
		// Where the files come from, above them while nothing is typed. Its first choice is the reference clone.
		if (!query.trim()) {
			const mount = this.#mount(at.slug);
			const title = at.source.kind === "clone" ? "From the reference clone" : `From ${at.source.kind === "ref" ? at.source.ref : this.#where(at.slug, at.source).slice(3)}`;
			const meta = at.source.kind === "clone" ? mount?.branch || mount?.repo.defaultBranch : at.source.kind === "worktree" ? "project worktree" : "branch, tag or commit";
			out.push({ id: "from", title, meta, kind: "branch", next: `code:${at.slug}@`, ref: { kind: "repo", target: at.slug, title: mount?.repo.fullName ?? at.slug } });
		}
		if (list?.status !== "ready") return out;
		const files: ReferenceOption[] = [];
		for (const path of rankFiles(list.items, query, MAX_FILES)) {
			const target = this.#target(at.slug, path, at.source);
			if (!parseCodeTarget(target)) continue;
			const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined;
			files.push({ id: path, title: baseName(path), meta: dir, kind: "code", next: `code:${head}/${path}`, ref: { kind: "code", target, title: baseName(path) } });
		}
		return [...out, ...files];
	}

	/** `<repo>/<path>`, with `::<ref>` when it is read at one. */
	#target(slug: string, path: string, source: Source): string {
		return `${slug}/${path}${source.kind === "ref" ? `::${source.ref}` : ""}`;
	}

	/** The lines typed, when they are lines, then the whole file. */
	#lines(at: At, path: string, query: string, scope: ReferenceScope): ReferenceOption[] {
		const name = baseName(path);
		const target = this.#target(at.slug, path, at.source);
		const whole: ReferenceOption = { id: "whole", title: "Whole file", meta: name, kind: "code", scope, ref: { kind: "code", target, title: name } };
		if (!query.trim()) return [whole];
		const typed = LINES.exec(query);
		if (!typed) return [];
		const a = Number(typed[1]);
		const b = typed[2] === undefined ? a : Number(typed[2]);
		const [from, to] = a <= b ? [a, b] : [b, a];
		if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1) return [whole];
		const range = from === to ? `L${from}` : `L${from}-${to}`;
		return [{ id: "lines", title: from === to ? `Line ${from}` : `Lines ${from}–${to}`, meta: name, kind: "code", scope, ref: { kind: "code", target: `${target}#${range}`, title: name } }, whole];
	}

	async #list(root: CodeRoot): Promise<void> {
		const key = rootKey(root);
		if (this.#lists.has(key)) return;
		this.#lists.set(key, { status: "loading" });
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.#sources.workspaceId }, query: rootQuery(root) } }));
			this.#lists.set(key, { status: "ready", items: fileView.visible(list.files) });
		} catch (err) {
			this.#lists.set(key, { status: "error", error: failure(err, "The files could not be listed.") });
		}
	}

	async #listBranches(slug: string): Promise<void> {
		const mount = this.#mount(slug);
		if (!mount || this.#branches.has(slug)) return;
		this.#branches.set(slug, { status: "loading" });
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/repos/{id}/branches", { params: { path: { ws: this.#sources.workspaceId, id: mount.repo.id } } }));
			this.#branches.set(slug, { status: "ready", items: found.details.length ? found.details.map((branch) => branch.name) : found.branches });
		} catch (err) {
			this.#branches.set(slug, { status: "error", error: failure(err, "The branches could not be listed.") });
		}
	}
}

function failure(err: unknown, fallback: string): string {
	const code = (err as { code?: string }).code;
	return code === "runner_offline" ? "The runner is offline: nothing can be listed." : (err as Error)?.message || fallback;
}
