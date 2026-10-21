/**
 * The repositories of a doc: the ones it references (a repo or code block placed in it or named in its text). Work
 * started from the doc begins with them; what is not in the doc is not in its context.
 */
import { pageFragment } from "@yard/shared/canvas";
import type { LibraryState } from "./library.svelte.ts";

export interface DocRepo {
	repoId: string;
	/** The repository's short name: `web`. */
	name: string;
	fullName: string;
}

/** `mounted`: the workspace's repositories, for their full names. */
export function docRepos(library: LibraryState, docId: string, mounted: { id: string; fullName: string }[] = []): DocRepo[] {
	const out: DocRepo[] = [];
	for (const id of library.referenced(docId)) {
		const block = library.canvas.byId.get(id);
		if (!block || (block.type !== "repo" && block.type !== "code") || out.some((repo) => repo.repoId === block.repoId)) continue;
		const fullName = mounted.find((repo) => repo.id === block.repoId)?.fullName ?? (block.type === "repo" ? block.title : library.titleOf(block));
		out.push({ repoId: block.repoId, name: fullName.split("/").pop() ?? fullName, fullName });
	}
	return out;
}

/** A branch or pull request of a repository a doc names: what "Start work from this doc" starts at. */
export interface DocRepoRef {
	/** The repository's directory name, as the reference writes it. */
	slug: string;
	ref: { type: "branch" | "pr"; name: string; number?: number };
}

/**
 * The `branch` and `pr` references in a doc's page (`slug::name`, `slug::12`) and the `code` references that name a
 * ref (`slug/path::name`). A reference to a ref wins over the repository mentioned plainly.
 */
export function docRepoRefs(library: LibraryState, docId: string): DocRepoRef[] {
	const out: DocRepoRef[] = [];
	const seen = new Set<string>();
	const add = (slug: string, ref: DocRepoRef["ref"]) => {
		const key = `${slug}:${ref.type}:${ref.number ?? ref.name}`;
		if (slug && !seen.has(key)) {
			seen.add(key);
			out.push({ slug, ref });
		}
	};
	const walk = (nodes: readonly unknown[]) => {
		for (const node of nodes) {
			const el = node as { nodeName?: string; getAttribute?: (name: string) => unknown; toArray?: () => unknown[] };
			if (typeof el.getAttribute !== "function") continue;
			const kind = el.getAttribute("kind");
			const target = String(el.getAttribute("target") ?? "");
			if ((el.nodeName === "reference" || el.nodeName === "mention") && (kind === "branch" || kind === "pr")) {
				const at = target.indexOf("::");
				if (at > 0) {
					const name = target.slice(at + 2);
					if (kind === "pr" && /^\d+$/.test(name)) add(target.slice(0, at), { type: "pr", name, number: Number(name) });
					else if (kind === "branch" && name) add(target.slice(0, at), { type: "branch", name });
				}
			} else if ((el.nodeName === "reference" || el.nodeName === "mention") && kind === "code") {
				const match = target.match(/^([^/]+)\/.+?::([^#]+)/);
				if (match) add(match[1]!, { type: "branch", name: match[2]! });
			}
			if (typeof el.toArray === "function") walk(el.toArray());
		}
	};
	walk(pageFragment(library.canvas.doc, docId).toArray());
	return out;
}
