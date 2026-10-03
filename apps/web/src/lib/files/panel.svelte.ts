/** Whether the sidebar's Files section is open, and which worktrees are unfolded in it. Remembered on this browser. */
import { SvelteSet } from "svelte/reactivity";

const KEY = "yard:files-panel";

function stored(): boolean {
	try {
		return localStorage.getItem(KEY) !== "closed";
	} catch {
		return true;
	}
}

class FilesPanelState {
	open = $state(typeof localStorage === "undefined" ? true : stored());
	/** Worktrees unfolded under a project, as `<project>/<repo>`. */
	readonly openRoots = new SvelteSet<string>();

	toggle(): void {
		this.open = !this.open;
		try {
			localStorage.setItem(KEY, this.open ? "open" : "closed");
		} catch {
			// Not remembered, then.
		}
	}

	toggleRoot(key: string): void {
		if (!this.openRoots.delete(key)) this.openRoots.add(key);
	}
}

export const filesPanel = new FilesPanelState();
