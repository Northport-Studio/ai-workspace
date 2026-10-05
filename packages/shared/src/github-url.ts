/**
 * GitHub addresses, read and written. Agents name repository files, pull requests, issues and commits by their URL on
 * GitHub, so the text works wherever it is pasted; inside Yard an address of a repository the workspace has is shown as
 * a card. Only `https://github.com/<owner>/<repo>/…` is read: any other host, or a path that tries to climb out
 * (`..`), is not an address of this kind.
 */
export type GithubRef =
	| { kind: "repo"; fullName: string }
	| { kind: "file" | "tree"; fullName: string; ref: string; path: string; from?: number; to?: number }
	| { kind: "pull" | "issue"; fullName: string; number: number }
	| { kind: "commit"; fullName: string; sha: string };

export type GithubRefKind = GithubRef["kind"];

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const SHA = /^[0-9a-f]{7,40}$/i;
const LINES = /^L(\d+)(?:-L?(\d+))?$/;

/** A GitHub address, read; null for anything else. */
export function parseGithubUrl(value: string): GithubRef | null {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.protocol !== "https:" || (url.hostname !== "github.com" && url.hostname !== "www.github.com") || url.username || url.password || url.port) return null;
	let parts: string[];
	try {
		parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
	} catch {
		return null;
	}
	if (parts.some((p) => p === "." || p === ".." || p.includes("\u0000"))) return null;
	const [owner, name, section, ...rest] = parts;
	if (!owner || !name || !NAME.test(owner) || !NAME.test(name.replace(/\.git$/, ""))) return null;
	const fullName = `${owner}/${name.replace(/\.git$/, "")}`;
	if (!section) return { kind: "repo", fullName };
	if ((section === "pull" || section === "issues") && rest[0] && /^\d{1,9}$/.test(rest[0])) return { kind: section === "pull" ? "pull" : "issue", fullName, number: Number(rest[0]) };
	if (section === "commit" && rest[0] && SHA.test(rest[0])) return { kind: "commit", fullName, sha: rest[0].toLowerCase() };
	if ((section === "blob" || section === "tree") && rest[0]) {
		const [ref, ...path] = rest;
		if (section === "tree" && path.length === 0) return { kind: "tree", fullName, ref, path: "" };
		if (path.length === 0) return null;
		const lines = LINES.exec(url.hash.slice(1));
		const from = lines ? Number(lines[1]) : undefined;
		const to = lines?.[2] !== undefined ? Number(lines[2]) : undefined;
		const ranged = from && from > 0 ? (to && to > from ? { from, to } : { from }) : {};
		return { kind: section === "blob" ? "file" : "tree", fullName, ref, path: path.join("/"), ...(section === "blob" ? ranged : {}) };
	}
	return null;
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

export const githubRepoUrl = (fullName: string) => `https://github.com/${fullName}`;

/** A file on GitHub at `ref`, with the lines marked the way GitHub marks them (`#L10-L40`). */
export function githubFileUrl(fullName: string, ref: string, path: string, from?: number, to?: number): string {
	const lines = from ? `#L${from}${to && to !== from ? `-L${to}` : ""}` : "";
	return `${githubRepoUrl(fullName)}/blob/${encodePath(ref)}/${encodePath(path)}${lines}`;
}

/** The address a reference read by `parseGithubUrl` stands for (normalised). */
export function githubUrlOf(ref: GithubRef): string {
	switch (ref.kind) {
		case "repo":
			return githubRepoUrl(ref.fullName);
		case "file":
			return githubFileUrl(ref.fullName, ref.ref, ref.path, ref.from, ref.to);
		case "tree":
			return `${githubRepoUrl(ref.fullName)}/tree/${encodePath(ref.ref)}${ref.path ? `/${encodePath(ref.path)}` : ""}`;
		case "pull":
			return `${githubRepoUrl(ref.fullName)}/pull/${ref.number}`;
		case "issue":
			return `${githubRepoUrl(ref.fullName)}/issues/${ref.number}`;
		case "commit":
			return `${githubRepoUrl(ref.fullName)}/commit/${ref.sha}`;
	}
}

/** What a card for the address says: a file and its lines, `#12`, a short commit, or the repository. */
export function githubLabel(ref: GithubRef): string {
	switch (ref.kind) {
		case "repo":
			return ref.fullName;
		case "file":
		case "tree": {
			const base = ref.path.split("/").pop() || ref.fullName.split("/")[1]!;
			return ref.kind === "file" && ref.from ? `${base}:${ref.from}${ref.to ? `–${ref.to}` : ""}` : base;
		}
		case "pull":
		case "issue":
			return `#${ref.number}`;
		case "commit":
			return ref.sha.slice(0, 7);
	}
}
