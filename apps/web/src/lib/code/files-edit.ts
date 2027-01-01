/**
 * The editor in Files (A24): `files/<path>?edit` opens a file in the code editor, `?ref=<branch or commit>` reads it as
 * it is there, `?line=12` opens at a line. Pure: which root a Files path is under, whether it may be written, and the
 * banner over a ref that is only read.
 */
import type { CodeRoot } from "./roots.ts";

/** A Files path, as the API reads it: a repository's reference clone (`.yard/repos/<repo>/…`), or the project's own files. */
export function editTarget(filesPath: string): { root: CodeRoot; path: string } {
	const clean = filesPath.replace(/^\/+|\/+$/g, "");
	const repo = /^(?:\.yard\/)?repos\/([^/]+)\/(.+)$/.exec(clean);
	if (repo) return { root: { scope: "repo", repo: repo[1] }, path: repo[2]! };
	return { root: { scope: "workspace" }, path: clean };
}

/** What the address asks for. */
export interface EditQuery {
	edit: boolean;
	ref: string | null;
	line: number | null;
}

/** `?edit&ref=main&line=12`, or the line as the anchor (`#L12`, how old `/repos/<repo>/file` links redirect). A ref written as the old file tab's place (`branch:main`) reads as the branch. */
export function editQuery(params: Pick<URLSearchParams, "get" | "has">, hash = ""): EditQuery {
	const asked = params.get("ref")?.trim() ?? "";
	// `worktree:<project>` named a checkout, not a ref: the file is opened as it is.
	const ref = asked.startsWith("worktree:") ? null : asked.replace(/^branch:/, "") || null;
	const anchor = /^#L(\d+)/.exec(hash)?.[1];
	const line = Number(params.get("line") ?? anchor);
	return { edit: params.has("edit") || ref !== null, ref, line: Number.isInteger(line) && line > 0 ? line : null };
}

/**
 * Why the file is only read, or null when it can be written. A reference clone is never written (work happens in a
 * project's worktree); a ref is read at that ref unless it is the branch checked out here and the person may write;
 * a phone reads; a file too large or not text is not edited here.
 */
export function readOnlyReason(input: { root: CodeRoot; ref: string | null; branch: string | null; canWrite: boolean; phone: boolean; tooLarge?: boolean }): "phone" | "ref" | "reference" | "viewer" | "too-large" | null {
	if (input.ref && input.ref !== input.branch) return "ref";
	if (input.root.scope === "repo") return input.ref ? "ref" : "reference";
	if (!input.canWrite) return input.ref ? "ref" : "viewer";
	if (input.tooLarge) return "too-large";
	if (input.phone) return "phone";
	return null;
}

/** `Viewing main at 1f0c2ab · read only`. */
export function refBanner(ref: string, sha: string | null): string {
	return `Viewing ${ref}${sha ? ` at ${sha.slice(0, 7)}` : ""} · read only`;
}
