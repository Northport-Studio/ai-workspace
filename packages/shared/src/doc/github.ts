import { githubFileUrl, githubRepoUrl } from "../github-url.ts";
import { readReference } from "./markdown.ts";
import { parseCodeTarget } from "./schema.ts";

/** A repository a document can name: its directory, its name on GitHub and the branch its files are linked at. */
export interface GithubRepoRef {
	slug: string;
	fullName: string;
	branch: string;
}

const escapeLabel = (label: string) => label.replace(/[[\]\\]/g, "\\$&");

/**
 * Text that leaves Yard (a pull request's description, a copied note) with `[[code:…]]` and `[[repo:…]]` written as
 * ordinary links to GitHub, which mean something anywhere. References to repositories not in `repos`, and every other
 * kind, stay as they are.
 */
export function referencesToGithub(markdown: string, repos: readonly GithubRepoRef[]): string {
	let out = "";
	let from = 0;
	for (let at = markdown.indexOf("[["); at >= 0; at = markdown.indexOf("[[", at)) {
		const found = readReference(markdown.slice(at));
		if (!found) {
			at += 2;
			continue;
		}
		const { kind, target, title } = found.ref;
		let url: string | null = null;
		let label = title;
		if (kind === "code") {
			const code = parseCodeTarget(target);
			const repo = code && repos.find((r) => r.slug === code.repo);
			if (code && repo) {
				url = githubFileUrl(repo.fullName, repo.branch, code.path, code.from, code.to);
				label ||= code.path.split("/").pop() ?? code.path;
			}
		} else if (kind === "repo") {
			const repo = repos.find((r) => r.slug === target);
			if (repo) {
				url = githubRepoUrl(repo.fullName);
				label ||= repo.fullName;
			}
		}
		if (url) out += `${markdown.slice(from, at)}[${escapeLabel(label)}](${url})`;
		else out += markdown.slice(from, at + found.length);
		at += found.length;
		from = at;
	}
	return out + markdown.slice(from);
}
