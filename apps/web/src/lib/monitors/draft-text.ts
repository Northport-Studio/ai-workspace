/**
 * How a draft monitor, its linked files and a cron monitor's last run read. Plain functions, shared by the blocks,
 * the Monitors page and the project page.
 */
import type { MonitorSource } from "@yard/shared/contract";
import { durationText } from "./format.ts";

const DAY = 86_400_000;

/**
 * When a cron monitor's job last reported and how long it took: "Last ran Monday 08:00, 2 min". Within six days the
 * weekday names the day ("today" and "yesterday" for those); older runs give the date. None yet: "Has not run yet".
 */
export function lastRanLine(lastPingAt: string | null | undefined, lastDurationMs: number | null | undefined, now = Date.now(), timeZone?: string): string {
	const at = lastPingAt ? Date.parse(lastPingAt) : NaN;
	if (Number.isNaN(at)) return "Has not run yet";
	const date = new Date(at);
	const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone, ...options }).format(date);
	const dayKey = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
	const time = part({ hour: "2-digit", minute: "2-digit", hour12: false });
	const day = dayKey(at) === dayKey(now) ? "today" : dayKey(at) === dayKey(now - DAY) ? "yesterday" : now - at < 6 * DAY && at <= now ? part({ weekday: "long" }) : part({ day: "numeric", month: "short" });
	const took = lastDurationMs === null || lastDurationMs === undefined ? "" : `, ${durationText(lastDurationMs)}`;
	return `Last ran ${day} ${time}${took}`;
}

const fileName = (path: string): string => path.split("/").pop() || path;
const repoName = (source: Pick<MonitorSource, "repo" | "repoFullName">): string => source.repoFullName.split("/").pop() || source.repo;

/** The files a monitor came from, in words: "routes/health.ts in atlas", "openapi.json and 2 more files in 2 repositories". Empty for none. */
export function sourcesPhrase(sources: readonly Pick<MonitorSource, "path" | "repo" | "repoFullName">[]): string {
	const first = sources[0];
	if (!first) return "";
	const repos = new Set(sources.map((source) => source.repoFullName));
	if (sources.length === 1) return `${fileName(first.path)} in ${repoName(first)}`;
	const more = sources.length - 1;
	return `${fileName(first.path)} and ${more} more ${more === 1 ? "file" : "files"} in ${repos.size === 1 ? repoName(first) : `${repos.size} repositories`}`;
}

/** "3 in 2 repositories", after the heading "Linked files". */
export function sourcesCount(sources: readonly Pick<MonitorSource, "repoFullName">[]): string {
	if (!sources.length) return "";
	const repos = new Set(sources.map((source) => source.repoFullName)).size;
	return `${sources.length} in ${repos} ${repos === 1 ? "repository" : "repositories"}`;
}

/**
 * What a draft says under its name: what it is, then where it came from. "3 steps, every 5 min. From openapi.json and
 * 2 more files in 2 repositories." A draft a project made says so; one with neither says who can turn it on.
 */
export function draftSummary(what: string, sources: readonly Pick<MonitorSource, "path" | "repo" | "repoFullName">[], project?: string | null): string {
	const from = sourcesPhrase(sources);
	const origin = project ? `Made in project ${project}${from ? `, from ${from}` : ""}.` : from ? `From ${from}.` : "Not linked to a file yet.";
	return `${what}. ${origin}`;
}

/** "2 flows, 1 cron monitor, 1 environment", leaving out the kinds there are none of. */
export function kindCounts(items: readonly { kind: "flow" | "cron" | "environment" }[]): string {
	const count = (kind: string) => items.filter((item) => item.kind === kind).length;
	const say = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : "");
	return [say(count("flow"), "flow", "flows"), say(count("cron"), "cron monitor", "cron monitors"), say(count("environment"), "environment", "environments")].filter(Boolean).join(", ");
}

/** A variable that reads like a secret by its name: what "Needs you" proposes until the person says otherwise. */
export const looksSecret = (name: string): boolean => /(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE|CREDENTIAL)/i.test(name);
