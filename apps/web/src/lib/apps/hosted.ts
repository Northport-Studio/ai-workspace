/**
 * The Apps page's pure parts (A68, A69): how a hosted app's status and its 14 days of uptime are drawn, the words of
 * its saves and its access, and the subdomain a title suggests. No state: `hosted.svelte.ts` and `deploy.svelte.ts`.
 */
import type { HostedApp, HostedAppStatus, RunnerTile, UptimeDay } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";

export interface StatusLook {
	label: string;
	icon: IconName;
	/** Pane's text tone class, or "" for the plain colour. */
	tone: string;
	spin?: boolean;
}

export const STATUS_LOOK: Record<HostedAppStatus, StatusLook> = {
	live: { label: "Live", icon: "circle-check", tone: "p-t-success" },
	deploying: { label: "Deploying", icon: "loader-circle", tone: "p-t-info", spin: true },
	crashing: { label: "Crashing", icon: "octagon-alert", tone: "p-t-danger" },
	waiting: { label: "Waiting", icon: "circle-dashed", tone: "" },
	stopped: { label: "Stopped", icon: "circle-pause", tone: "" },
};

/** One bar of `.p-uptime`: up (""), some down time (`w`), mostly down (`d`), or no data (`n`). */
export type UptimeBar = "" | "w" | "d" | "n";

export function uptimeBar(day: UptimeDay): UptimeBar {
	if (day.percent === null) return "n";
	if (day.percent >= 99) return "";
	if (day.percent >= 90) return "w";
	return "d";
}

export const uptimeBars = (days: readonly UptimeDay[]): UptimeBar[] => days.map(uptimeBar);

/** "98.7%", "100%", or "no data"; a stopped app is "on demand" (it runs when opened). */
export function uptimeText(app: Pick<HostedApp, "uptime" | "status">): string {
	const p = app.uptime.percent;
	if (p === null) return app.status === "stopped" ? "on demand" : "no data";
	return `${Number.isInteger(p) ? p : p.toFixed(1)}%`;
}

/** Below 90% the figure is drawn in danger. */
export const uptimeLow = (app: Pick<HostedApp, "uptime">): boolean => app.uptime.percent !== null && app.uptime.percent < 90;

export const PERSISTENCE_WORDS: Record<HostedApp["persistence"], string> = { keep: "Kept", reset_daily: "Reset daily", none: "None" };
export const ACCESS_WORDS: Record<HostedApp["access"], string> = { link: "Anyone with the link", org: "Org only", password: "Password" };

/** "Remote · box-eu-2" / "Local · henrik-mbp". */
export const runnerWhere = (runner: Pick<RunnerTile, "where" | "name">): string => `${runner.where === "local" ? "Local" : "Remote"} · ${runner.name}`;

/** A tile's second line: where it is and what it hosts, or since when it is offline. */
export function runnerLine(runner: RunnerTile, crashing = 0, waiting = 0): string {
	if (!runner.online) return `offline${waiting ? ` · ${waiting} ${waiting === 1 ? "app" : "apps"} waiting` : ""}`;
	if (crashing) return `${runnerWhere(runner)} · ${crashing} ${crashing === 1 ? "app" : "apps"} crashing`;
	if (!runner.hosting) return `${runnerWhere(runner)} · hosting off`;
	return `${runnerWhere(runner)} · ${runner.apps} ${runner.apps === 1 ? "app" : "apps"}`;
}

/** The gauge a tile shows: disk once it is past 85% full, else CPU. */
export function runnerGauge(runner: RunnerTile): { label: string; value: number; warn: boolean } | null {
	if (runner.diskPercent !== null && runner.diskPercent >= 85) return { label: "Disk", value: runner.diskPercent, warn: true };
	if (runner.cpuPercent !== null) return { label: "CPU", value: runner.cpuPercent, warn: runner.cpuPercent >= 90 };
	return null;
}

/** "Shed demo" → "shed-demo": lower case, dashes, at most 63, no dash at either end. */
export function suggestSubdomain(title: string): string {
	return title
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 63)
		.replace(/-+$/g, "");
}
