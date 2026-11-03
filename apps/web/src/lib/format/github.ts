import type { components } from "@yard/shared/client";

/** `GitHub App` / `Token`: how an identity is connected. */
export function githubKindLabel(me: components["schemas"]["GithubIdentity"] | null): string | undefined {
	return me?.kind === "app" ? "GitHub App" : me?.kind === "pat" ? "Token" : undefined;
}

/** `?github=` results GitHub's redirects come back with, in plain words. */
export function githubResultText(result: string | null): { text: string; tone: "default" | "error" } | null {
	switch (result) {
		case "installed":
			return { text: "GitHub App installed", tone: "default" };
		case "requested":
			return { text: "Installation requested. A GitHub organization owner has to approve it, then install again.", tone: "default" };
		case "connected":
			return { text: "GitHub account connected", tone: "default" };
		case "taken":
			return { text: "That GitHub installation is already linked to another organization.", tone: "error" };
		case "account_taken":
			return { text: "That GitHub account is already linked to another Yard account.", tone: "error" };
		case "failed":
			return { text: "GitHub did not complete the connection. Try again.", tone: "error" };
		default:
			return null;
	}
}
