/**
 * The machine this page runs on, when it runs in the desktop app's "Yard" window: the app sets
 * `window.__YARD_DESKTOP__ = { machineId, os }` before the page loads (`apps/desktop/src-tauri/src/main.rs` open_web).
 * Null on the web, which has no machine of its own: Files' "Keep on this Mac" and Reveal are the desktop app's.
 */

export interface ThisMachine {
	/** Its runner's id: what `PUT .../files/keep` and `POST .../files/reveal` name. */
	id: string;
	os: string;
}

export function thisMachine(scope: { __YARD_DESKTOP__?: unknown } | undefined = globalThis as never): ThisMachine | null {
	const desk = scope?.__YARD_DESKTOP__ as { machineId?: unknown; os?: unknown } | null | undefined;
	if (!desk || typeof desk.machineId !== "string" || !desk.machineId) return null;
	return { id: desk.machineId, os: typeof desk.os === "string" ? desk.os : "" };
}

/** "Keep on this Mac" on a Mac, "Keep on this computer" elsewhere. */
export const keepLabel = (machine: ThisMachine | null): string => (machine?.os === "macos" ? "Keep on this Mac" : "Keep on this computer");

/** "Show in Finder" on a Mac, "Show in Explorer" on Windows, "Show in folder" elsewhere. */
export const revealLabel = (machine: ThisMachine | null): string => (machine?.os === "macos" ? "Show in Finder" : machine?.os === "windows" ? "Show in Explorer" : "Show in folder");
