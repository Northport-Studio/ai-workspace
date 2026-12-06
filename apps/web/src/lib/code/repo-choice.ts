/**
 * Whether a mounted repository can be chosen for a project yet, and what its row says when it cannot: "Cloning 45%"
 * while its clone runs, "Could not be cloned" (with the reason) when it failed. A clone that finished with a warning
 * (its Git LFS files were not downloaded) can be chosen, and says so.
 */
import type { MountedRepo } from "./sources.svelte.ts";

export interface RepoChoice {
	disabled: boolean;
	/** Short text next to its name ("Cloning 45%"), or null. */
	note: string | null;
	/** The reason in full (a tooltip and the accessible description), or null. */
	reason: string | null;
	tone: "info" | "warn" | "danger" | null;
}

const PHASE: Record<NonNullable<MountedRepo["progress"]>["phase"], string> = { receiving: "Cloning", resolving: "Cloning", checkout: "Checking out", lfs: "Downloading LFS files" };

/** "Cloning 45%", "Downloading LFS files 25%", or "Cloning…" before the runner said how far it is. */
export function cloningText(progress: MountedRepo["progress"]): string {
	return progress ? `${PHASE[progress.phase]} ${progress.percent}%` : "Cloning…";
}

export function repoChoice(mounted: Pick<MountedRepo, "status" | "state" | "error" | "progress">): RepoChoice {
	// A first clone running, or one being tried again after it failed.
	if (mounted.state === "cloning" || (mounted.state === "fetching" && mounted.status !== "ready")) return { disabled: true, note: cloningText(mounted.progress), reason: "It can be chosen once its clone has finished.", tone: "info" };
	if (mounted.status === "cloning") return { disabled: true, note: "Not cloned yet", reason: "Its computer is offline: it is cloned once the computer is back.", tone: "info" };
	if (mounted.status === "error") return { disabled: true, note: "Could not be cloned", reason: mounted.error ?? "Its clone failed. Fetch it again in Settings → Repositories.", tone: "danger" };
	if (mounted.status === "ready" && mounted.error) return { disabled: false, note: "Incomplete", reason: mounted.error, tone: "warn" };
	return { disabled: false, note: null, reason: null, tone: null };
}
