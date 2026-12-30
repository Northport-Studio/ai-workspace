/**
 * What the Running view (Runs › Running, W44) lists, made from what the API already answers: the dev servers agents left running in
 * projects (a project's background processes that listen on a port), the workspace's own apps, and the apps open
 * projects run as previews. Pure, so it is tested without a browser.
 */
import type { components } from "@yard/shared/client";
import type { AppInstance, ProjectPreview, ResolvedApp, WorkspaceApps } from "@yard/shared/contract";

type Container = components["schemas"]["Container"];

/** An app's state that counts as running: it answers, or is on its way to. */
const UP: ReadonlySet<AppInstance["state"]> = new Set(["pending", "fetching", "building", "starting", "running", "sleeping"]);

/** A dev server untouched by its agent for this long counts as idle ("Stop all idle"). */
export const IDLE_AFTER_MS = 60 * 60_000;

export type RunningItem =
	| {
			kind: "server";
			/** `srv:<project id>:<process id>`. */
			key: string;
			/** `bun run dev :5173`. */
			title: string;
			detail: string;
			/** Its first port: Open opens it behind Yard's sign-in. */
			port: number | null;
			containerId: string;
			slug: string;
			project: string;
			chatId: string;
			processId: string;
			startedAt: string;
			idle: boolean;
	  }
	| {
			kind: "app";
			/** `app:<repo>/<name>` for the workspace's own, `app:<project id>:<repo>/<name>` for a project's preview. */
			key: string;
			title: string;
			detail: string;
			url: string | null;
			repo: string;
			name: string;
			/** The project whose preview it is; null for the workspace's own app. */
			containerId: string | null;
			project: string | null;
			slug: string | null;
			database: boolean;
			state: AppInstance["state"];
			startedBy: string | null;
			startedAt: string;
			idle: boolean;
	  };

/** "up 12 min", "up 3 h", "up 2 days". */
export function upFor(since: string, now: number): string {
	const minutes = Math.max(0, Math.round((now - Date.parse(since)) / 60_000));
	if (minutes < 1) return "just started";
	if (minutes < 60) return `up ${minutes} min`;
	const hours = Math.floor(minutes / 60);
	return hours < 48 ? `up ${hours} h` : `up ${Math.floor(hours / 24)} days`;
}

/** "idle for 3 hours". */
export function idleFor(since: string, now: number): string {
	const hours = Math.floor(Math.max(0, now - Date.parse(since)) / 3_600_000);
	return hours < 1 ? "idle" : hours === 1 ? "idle for 1 hour" : `idle for ${hours} hours`;
}

/** A command as the row names it: the first line, cut short, with its port. */
export function serverTitle(command: string, ports: number[] | undefined): string {
	const line = (command.split("\n")[0] ?? "").trim();
	const short = line.length > 60 ? `${line.slice(0, 59)}…` : line;
	return ports?.length ? `${short} :${ports[0]}` : short;
}

/** The host of an app's address: `invoices.sam.yrd.sh`. */
const hostOf = (url: string): string => {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
};

/** The dev servers of open projects: each project's background processes that run and listen on a port. */
export function serverItems(containers: readonly Container[], computer: (container: Container) => string | null, now: number): RunningItem[] {
	const items: RunningItem[] = [];
	for (const container of containers) {
		if (container.closedAt) continue;
		// The agent is at work in the project right now: its servers are not idle, whatever their age.
		const working = !!container.activity;
		for (const process of container.background ?? []) {
			if (process.state !== "running" || !process.ports?.length) continue;
			const idle = !working && now - Date.parse(process.startedAt) > IDLE_AFTER_MS;
			const where = computer(container);
			items.push({
				kind: "server",
				key: `srv:${container.id}:${process.id}`,
				title: serverTitle(process.command, process.ports),
				detail: [container.title, where, idle ? idleFor(process.startedAt, now) : upFor(process.startedAt, now)].filter(Boolean).join(" · "),
				port: process.ports[0] ?? null,
				containerId: container.id,
				slug: container.slug,
				project: container.title,
				chatId: container.chatId,
				processId: process.id,
				startedAt: process.startedAt,
				idle,
			});
		}
	}
	return items;
}

function appItem(app: { repo: string; name: string; instance: AppInstance; database: boolean }, project: { id: string; title: string; slug: string } | null, computer: string | null, now: number): RunningItem {
	const url = app.instance.urls[0]?.url ?? null;
	const sleeping = app.instance.state === "sleeping";
	const where = project ? project.title : "Your tool · always on";
	return {
		kind: "app",
		key: project ? `app:${project.id}:${app.repo}/${app.name}` : `app:${app.repo}/${app.name}`,
		title: url ? `${app.name} ${hostOf(url)}` : app.name,
		detail: [where, app.database ? "database" : null, computer, sleeping ? "asleep" : app.instance.state === "running" ? upFor(app.instance.updatedAt, now) : app.instance.state].filter(Boolean).join(" · "),
		url,
		repo: app.repo,
		name: app.name,
		containerId: project?.id ?? null,
		project: project?.title ?? null,
		slug: project?.slug ?? null,
		database: app.database,
		state: app.instance.state,
		startedBy: app.instance.startedBy,
		startedAt: app.instance.updatedAt,
		idle: sleeping,
	};
}

/** The workspace's own apps that run, then the previews of open projects. */
export function appItems(view: WorkspaceApps | null, now: number): RunningItem[] {
	if (!view) return [];
	const computer = view.runsOn?.name ?? null;
	const own = view.apps
		.filter((app): app is ResolvedApp & { instance: AppInstance } => !!app.instance && UP.has(app.instance.state))
		.map((app) => appItem({ ...app, database: app.spec.kind === "database" }, null, computer, now));
	const previews = view.previews
		.filter((preview): preview is ProjectPreview & { instance: AppInstance } => !!preview.instance && UP.has(preview.instance.state))
		.map((preview) => appItem({ repo: preview.repo, name: preview.name, instance: preview.instance, database: false }, { id: preview.containerId, title: preview.title, slug: preview.slug }, computer, now));
	return [...own, ...previews];
}

/** "Studio Mac · 3 agents working" style detail of a computer row. */
export function computerDetail(row: { home: boolean; owner: string; online: boolean }, agents: number | null): string {
	const whose = row.home ? "This workspace's computer" : row.owner;
	if (!row.online) return `${whose} · offline`;
	if (agents === null) return whose;
	return `${whose} · ${agents === 0 ? "no agent working" : agents === 1 ? "1 agent working" : `${agents} agents working`}`;
}

/** The last lines of a log, for "Ask AI about this log". */
export function logTail(lines: readonly string[], count = 40): string {
	return lines.slice(-count).join("\n");
}

/** What is asked when "Ask AI about this log" is pressed: the item, and its log's tail in a fenced block. */
export function askAboutLog(title: string, lines: readonly string[]): string {
	const tail = logTail(lines);
	return tail ? `About the log of ${title} (its last ${Math.min(lines.length, 40)} lines):\n\n\`\`\`\n${tail}\n\`\`\`\n\n` : `About ${title}: `;
}

/** The number beside Running in the sidebar: the dev servers agents left running in open projects, plus the workspace's running apps. */
export function runningCount(containers: readonly Container[], appsRunning: number): number {
	let servers = 0;
	for (const container of containers) if (!container.closedAt) for (const process of container.background ?? []) if (process.state === "running" && process.ports?.length) servers++;
	return servers + appsRunning;
}
