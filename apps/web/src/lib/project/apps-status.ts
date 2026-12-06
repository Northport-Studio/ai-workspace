/** The one badge on a project's Apps tab: Live, Partial, Offline or Failed. Plain logic, so it can be tested without a page. */
import type { ResolvedApp } from "@yard/shared/contract";
import type { StatusTone } from "@yard/shared/ui";

export type AppsStatusLabel = "Live" | "Partial" | "Offline" | "Failed";
export interface AppsStatus {
	label: AppsStatusLabel;
	tone: StatusTone;
	/** The breakdown, for the tooltip: "2 of 3 running · web is building", or the error. */
	title: string;
}

type App = Pick<ResolvedApp, "name" | "missing" | "noWorktree" | "spec"> & { instance: { state: string; error?: string | null } | null };

const UP = new Set(["running", "sleeping"]);
const ON_THE_WAY: Record<string, string> = { pending: "waiting", fetching: "fetching", building: "building", starting: "starting" };
const TONE: Record<AppsStatusLabel, StatusTone> = { Live: "ok", Partial: "warn", Offline: "neutral", Failed: "danger" };

/** The apps that can run on this branch: its folder is there, and it has a worktree to run from (a database needs none). */
export const runnableApps = <T extends App>(apps: T[]): T[] => apps.filter((app) => app.missing.length === 0 && !(app.noWorktree && app.spec.kind !== "database"));

/**
 * What the project's apps are doing, as one word. `previews` are the project's published ports: they count as apps
 * that run. `offline` (the runner is not connected) makes it Offline; `blocked` (no runner with hosting, say) means no
 * app runs, so it is Offline too unless a published port does; the reason is in the tooltip. Null: nothing can run on
 * this branch, so there is no badge.
 */
export function appsStatus(apps: App[], options: { previews?: number; blocked?: string | null; offline?: boolean } = {}): AppsStatus | null {
	const counted = runnableApps(apps);
	const previews = options.previews ?? 0;
	const total = counted.length + previews;
	if (total === 0) return null;
	const make = (label: AppsStatusLabel, title: string): AppsStatus => ({ label, tone: TONE[label], title });

	if (options.offline) return make("Offline", "The computer is offline.");
	// Apps that cannot start (no runner with hosting, say) do not run; published ports still do.
	if (options.blocked) {
		if (!previews) return make("Offline", options.blocked);
		const title = `${counted.length ? `${previews} of ${total} running` : "Running"} · ${options.blocked}`;
		return make(counted.length ? "Partial" : "Live", title);
	}

	const failed = counted.filter((app) => app.instance?.state === "error");
	if (failed.length) {
		const first = failed[0]!;
		const error = first.instance?.error?.split("\n").find((line) => line.trim())?.trim();
		const who = failed.length === 1 ? `${first.name} failed` : `${failed.length} apps failed`;
		return make("Failed", error ? `${who}: ${error}` : who);
	}

	const running = counted.filter((app) => app.instance && UP.has(app.instance.state)).length + previews;
	const coming = counted.flatMap((app) => (app.instance && ON_THE_WAY[app.instance.state] ? [`${app.name} is ${ON_THE_WAY[app.instance.state]}`] : []));
	const title = [total === 1 ? (running ? "Running" : "Not running") : `${running} of ${total} running`, ...coming].join(" · ");
	if (running === total) return make("Live", title);
	return make(running > 0 ? "Partial" : "Offline", title);
}
