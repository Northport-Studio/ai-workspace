/**
 * What the evaluators read from. The API supplies it per request (`docHost` reads the workspace's Yjs documents, the
 * runner-backed ones read repositories); tests supply a fake. Every method returns null for what is not there, so
 * a deleted doc or a merged branch is context that says "gone", not an error.
 */
import type { Block } from "@yard/shared/canvas";

export interface RepoFileRead {
	text: string | null;
	/** The file is not text, or too large: named, not inlined. */
	binary?: boolean;
}

export interface EntityHost {
	doc(id: string): { title: string; markdown: string; /** Files placed or attached in the doc. */ files: string[]; archived?: boolean } | null;
	block(id: string): Block | null;
	/** A workspace file, or (with `repoId`) a file of a repository at `ref`. */
	file(path: string, from?: { repoId: string; ref?: string }): Promise<RepoFileRead | null> | RepoFileRead | null;
	project(id: string): { title: string; spec: string; repos: { repoId: string; branch?: string }[]; links: string[]; files: string[] } | null;
	research(id: string): { title: string; notes: string; files: string[] } | null;
	canvas(id: string): { title: string; blocks: { id: string; title: string; text?: string }[] } | null;
	repo(repoId: string): { name: string; defaultBranch: string; description?: string } | null;
	branch(repoId: string, name: string): { sha: string; ahead?: number; changedFiles: string[]; pr?: number } | null | Promise<{ sha: string; ahead?: number; changedFiles: string[]; pr?: number } | null>;
	pr(repoId: string, number: number): { title: string; body: string; state: "open" | "closed" | "merged"; head: string; base: string; changedFiles: string[]; comments: { author: string; text: string }[] } | null | Promise<{ title: string; body: string; state: "open" | "closed" | "merged"; head: string; base: string; changedFiles: string[]; comments: { author: string; text: string }[] } | null>;
	/** A repository's directory name as references write it, and back. */
	repoSlug(repoId: string): string | undefined;
	repoIdOfSlug(slug: string): string | undefined;
}
