/**
 * Which worktrees are collapsed on the git page, remembered on this browser per workspace, project and repository.
 * A collapsed worktree reads nothing from git until it is expanded again.
 */
import { SvelteMap } from "svelte/reactivity";

const PREFIX = "yard:git-collapsed:";

function stored(key: string): boolean {
	try {
		return localStorage.getItem(PREFIX + key) === "1";
	} catch {
		return false;
	}
}

class CollapsedWorktrees {
	/** What was toggled in this tab; anything else comes from storage. */
	readonly #toggled = new SvelteMap<string, boolean>();

	key(workspaceId: string, container: string, repo: string): string {
		return `${workspaceId}:${container}:${repo}`;
	}

	has(key: string): boolean {
		return this.#toggled.get(key) ?? (typeof localStorage === "undefined" ? false : stored(key));
	}

	toggle(key: string): void {
		const next = !this.has(key);
		this.#toggled.set(key, next);
		try {
			if (next) localStorage.setItem(PREFIX + key, "1");
			else localStorage.removeItem(PREFIX + key);
		} catch {
			// Not remembered, then.
		}
	}
}

export const collapsedWorktrees = new CollapsedWorktrees();
