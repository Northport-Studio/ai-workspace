/**
 * Whether the bind prompt (`BindPrompt.svelte`) was closed in this browser for a workspace: kept in web storage, so
 * "Not now" holds until the storage is cleared. Without storage it asks again.
 */
const KEY = "yard:bind-prompt-closed";

export function bindPromptClosed(workspaceId: string): boolean {
	try {
		return !!localStorage.getItem(`${KEY}:${workspaceId}`);
	} catch {
		return false;
	}
}

export function closeBindPrompt(workspaceId: string): void {
	try {
		localStorage.setItem(`${KEY}:${workspaceId}`, "1");
	} catch {
		// It asks again in this browser.
	}
}
