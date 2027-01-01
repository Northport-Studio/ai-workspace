/**
 * A run and a hosted app as a doc embeds them (`DocEmbed` kinds `run` and `app`): a card with what it is, its state
 * as a word with its tone, and Open to its page. Pure: the host passes the row it has and where its page is.
 */
import { formatDuration } from "@yard/shared";
import type { HostedApp, HostedAppStatus, Run, RunStatus } from "@yard/shared/contract";
import type { DocEmbedData, StatusTone } from "@yard/shared/ui";
import { shortAgo } from "#lib/items/format.ts";

const RUN_STATUS: Record<RunStatus, { word: string; tone: StatusTone }> = {
	queued: { word: "Queued", tone: "neutral" },
	running: { word: "Running", tone: "info" },
	succeeded: { word: "Succeeded", tone: "ok" },
	failed: { word: "Failed", tone: "danger" },
	warning: { word: "Passed with warnings", tone: "warn" },
	cancelled: { word: "Cancelled", tone: "neutral" },
	moved: { word: "Moved", tone: "neutral" },
};

const APP_STATUS: Record<HostedAppStatus, { word: string; tone: StatusTone }> = {
	live: { word: "Live", tone: "ok" },
	deploying: { word: "Deploying", tone: "info" },
	crashing: { word: "Crashing", tone: "danger" },
	waiting: { word: "Waiting", tone: "warn" },
	stopped: { word: "Stopped", tone: "neutral" },
};

const KIND_WORD: Record<Run["kind"], string> = { agent: "Agent turn", test: "Tests", deploy: "Deploy", automation: "Automation", check: "Check", remote: "Remote run", merge: "Merge" };

export type RunEmbedRow = Pick<Run, "id" | "number" | "kind" | "title" | "status" | "startedAt" | "queuedAt" | "endedAt" | "durationMs" | "testsPassed" | "testsFailed"> & Partial<Pick<Run, "diagnosis">>;

/** A run as its embed shows it: "Run #12: Fix the door", "Tests · 41 s · 12 passed · 2 h ago", its state, Open. */
export function runEmbed(run: RunEmbedRow, href: string | null, now = Date.now()): DocEmbedData {
	const state = RUN_STATUS[run.status] ?? { word: run.status, tone: "neutral" as const };
	const at = run.endedAt ?? run.startedAt ?? run.queuedAt;
	const ago = at ? shortAgo(at, now) : "";
	const tests = run.testsPassed !== null || run.testsFailed !== null ? [run.testsPassed ? `${run.testsPassed} passed` : null, run.testsFailed ? `${run.testsFailed} failed` : null].filter(Boolean).join(", ") : "";
	const meta = [KIND_WORD[run.kind], run.durationMs !== null && run.status !== "running" ? formatDuration(run.durationMs) : null, tests || null, ago ? (ago === "now" ? "just now" : `${ago} ago`) : null].filter(Boolean).join(" · ");
	const name = `Run #${run.number}`;
	return {
		id: run.id,
		kind: "run",
		icon: "activity",
		label: "Run",
		title: run.title ? `${name}: ${run.title}` : name,
		meta,
		status: state.word,
		tone: state.tone,
		...(run.status === "failed" && run.diagnosis?.text ? { text: run.diagnosis.text } : {}),
		...(href ? { href } : {}),
	};
}

export type AppEmbedRow = Pick<HostedApp, "id" | "title" | "name" | "projectName" | "status" | "url" | "error" | "updatedAt">;

/** A hosted app as its embed shows it: its title, project and address, its state, Open (to its page in Apps). */
export function appEmbed(app: AppEmbedRow, href: string | null, now = Date.now()): DocEmbedData {
	const state = APP_STATUS[app.status] ?? { word: app.status, tone: "neutral" as const };
	const ago = app.updatedAt ? shortAgo(app.updatedAt, now) : "";
	const site = app.url ? app.url.replace(/^https?:\/\//, "") : null;
	const meta = [app.projectName, site, ago ? (ago === "now" ? "updated just now" : `updated ${ago} ago`) : null].filter(Boolean).join(" · ");
	return {
		id: app.id,
		kind: "app",
		icon: "app-window",
		label: "App",
		title: app.title || app.name,
		meta,
		status: state.word,
		tone: state.tone,
		...(app.status === "crashing" && app.error ? { text: app.error } : {}),
		...(href ? { href } : {}),
	};
}
