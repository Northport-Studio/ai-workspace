/**
 * What a repository block says about its clone: worked out from what is true now (the runner's connection, a clone
 * or fetch that is running, the last attempt's outcome), never from an error that a later attempt has replaced.
 * `yard repo list` reports the same state (the API's `state`).
 */
import type { components } from "@yard/shared/client";
import { relativeTime } from "#lib/code/roots.ts";

type WorkspaceRepo = components["schemas"]["WorkspaceRepo"];
export type RepoState = WorkspaceRepo["state"];

export interface RepoStatus {
	state: RepoState | null;
	/** A clone or fetch is running: `Cloning…` or `Fetching…`. */
	busy: string | null;
	/** What is wrong, in place of the branch line. */
	error: string | null;
	/** When it went wrong, and when it was last looked at. */
	detail: string | null;
}

export function repoStatus(mounted: Pick<WorkspaceRepo, "state" | "error" | "errorAt" | "checkedAt"> | null | undefined, runner: { offline: boolean; since?: string | null }, now = Date.now()): RepoStatus {
	if (runner.offline) return { state: "offline", busy: null, error: "The computer is offline.", detail: runner.since ? `since ${relativeTime(runner.since, now)}` : null };
	if (!mounted) return { state: null, busy: null, error: null, detail: null };
	switch (mounted.state) {
		case "cloning":
			return { state: "cloning", busy: "Cloning…", error: null, detail: null };
		case "fetching":
			return { state: "fetching", busy: "Fetching…", error: null, detail: null };
		case "error": {
			const happened = mounted.errorAt ? relativeTime(mounted.errorAt, now) : null;
			const checked = mounted.checkedAt ? relativeTime(mounted.checkedAt, now) : null;
			// "checked …" only says something once it differs from when the error happened.
			const parts = [happened, checked && checked !== happened ? `checked ${checked}` : null].filter(Boolean);
			return { state: "error", busy: null, error: mounted.error ?? "The repository could not be cloned.", detail: parts.length ? parts.join(", ") : null };
		}
		default:
			return { state: mounted.state, busy: null, error: null, detail: null };
	}
}

/** The time, moving on every 15 seconds while something on screen shows how long ago a thing happened. */
class Clock {
	now = $state(Date.now());
	#users = 0;
	#timer: ReturnType<typeof setInterval> | null = null;

	use(): () => void {
		if (this.#users++ === 0) {
			this.now = Date.now();
			this.#timer = setInterval(() => (this.now = Date.now()), 15_000);
		}
		return () => {
			if (--this.#users === 0 && this.#timer) {
				clearInterval(this.#timer);
				this.#timer = null;
			}
		};
	}
}

export const clock = new Clock();
