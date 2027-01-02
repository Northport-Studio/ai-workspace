/**
 * The path of a turn's tool call as its card shows it. An agent names files as its computer does
 * (`C:\Users\…\fix-login\atlas\src\app.ts`, `/home/ws/workspace/fix-login/src/app.ts`); here they read from the item's
 * folder, or from its repository when it has one. Pure.
 */
export interface StepFolder {
	/** The item's folder in its project's files. */
	slug: string;
	/** Its repositories, each a folder in it. */
	repos: readonly string[];
}

const ABSOLUTE = /^(?:[a-z]:[\\/]|\\\\|\/|~[\\/])/i;
/** How much of a path outside the item's folder is kept: its last folders and the file. */
const TAIL = 3;

export function stepPath(text: string, folder: StepFolder | null): string {
	const windows = /^(?:[a-z]:[\\/]|\\\\)/i.test(text) || (text.includes("\\") && !text.includes("/"));
	const path = (windows ? text.replaceAll("\\", "/") : text).replace(/^(?:\.\/)+/, "");
	let inside = path;
	if (ABSOLUTE.test(path)) {
		const at = folder ? path.indexOf(`/${folder.slug}/`) : -1;
		if (at < 0) {
			const parts = path.split("/").filter(Boolean);
			return parts.length > TAIL ? `…/${parts.slice(-TAIL).join("/")}` : path;
		}
		inside = path.slice(at + folder!.slug.length + 2);
	}
	// With one repository its name says nothing; with several it says which.
	const repo = folder?.repos.length === 1 ? `${folder.repos[0]}/` : null;
	return repo && inside.startsWith(repo) && inside.length > repo.length ? inside.slice(repo.length) : inside;
}
