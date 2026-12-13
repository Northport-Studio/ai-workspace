/**
 * Whether a mounted repository can be chosen for a project yet, and what its row says when it cannot: "Cloning 45%"
 * while its clone runs, "Could not be cloned" (with the reason) when it failed. A clone that finished with a warning
 * (its Git LFS files were not downloaded) can be chosen, and says so.
 */
import { timeAgo } from "@yard/shared";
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
	if (mounted.status === "error") return { disabled: true, note: "Could not be cloned", reason: mounted.error ?? "Its clone failed. Try again in Settings → Repositories.", tone: "danger" };
	if (mounted.status === "ready" && mounted.error) return { disabled: false, note: "Incomplete", reason: mounted.error, tone: "warn" };
	return { disabled: false, note: null, reason: null, tone: null };
}

/** No progress for this long, and a clone may be stuck: say so, and offer to restart it. (The runner stops one silent for 10 minutes.) */
export const STUCK_AFTER_MS = 5 * 60_000;

export interface CloneDetail {
	/** "Started 42m ago · last progress 3m ago", or null when no clone runs. */
	timing: string | null;
	/** The reason the attempt before this one failed, while this one runs. */
	lastError: string | null;
	/** It has said nothing for a while: it may be stuck. */
	stuck: boolean;
	/** What the button says: "Try again" for a failed clone, "Restart clone" for a running one, null when neither applies. */
	action: "Try again" | "Restart clone" | null;
}

/**
 * What the repositories list says under a repository that is not ready, so a stuck or failed clone shows where it
 * is: since when it runs, when it last moved, why the attempt before failed, and what can be done about it.
 */
export function cloneDetail(mounted: Pick<MountedRepo, "status" | "state" | "error" | "syncingAt" | "progressAt">, now = Date.now()): CloneDetail {
	const running = mounted.state === "cloning" || (mounted.state === "fetching" && mounted.status !== "ready");
	if (!running) return { timing: null, lastError: null, stuck: false, action: mounted.status === "error" && mounted.state === "error" ? "Try again" : null };
	const ago = (at: string) => timeAgo(at, { now });
	const moved = mounted.progressAt ?? null;
	const timing = [mounted.syncingAt ? `Started ${ago(mounted.syncingAt)}` : null, moved ? `last progress ${ago(moved)}` : "no progress reported yet"].filter(Boolean).join(" · ");
	const since = Date.parse(moved ?? mounted.syncingAt ?? "");
	const stuck = !Number.isNaN(since) && now - since >= STUCK_AFTER_MS;
	return { timing: timing.charAt(0).toUpperCase() + timing.slice(1), lastError: mounted.status === "error" ? mounted.error : null, stuck, action: "Restart clone" };
}
