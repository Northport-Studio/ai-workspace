/**
 * The Apps page's part of the chrome (cross-screen gaps 1 and 2, round-3 apps-hosting): the sidebar's groups (all apps,
 * then Live / Failing / Stopped / Waiting for a runner, each filters the list; By project at the All scope), a foot row
 * with the busiest runner's CPU, and the "2 live · 1 crashing" status bar item. The runners are the tiles over the list,
 * which filter it too. The page draws the groups as the sidebar's one list (`side`); pure so it can be tested without
 * the shell.
 */

import type { HostedApp, RunnerTile } from "@yard/shared/contract";
import type { ChromeEntries, SidebarRow } from "#lib/shell/panel/slots.svelte.ts";
import type { AppGroup } from "./hosted.svelte.ts";

export interface AppsChromeInput {
	apps: HostedApp[];
	runners: RunnerTile[];
	groups: Record<AppGroup, number>;
	group: AppGroup | null;
	runner: string | null;
	/** At the All scope: each project's link and label hue; null in one project (no By project section). */
	projects: { id: string; href: string; hue: number | null }[] | null;
	/** Shows every app again. */
	onAll: () => void;
	onGroup: (group: AppGroup) => void;
	onRunner: (runner: string) => void;
}

const GROUPS: { key: AppGroup; label: string; icon: SidebarRow["icon"] }[] = [
	{ key: "live", label: "Live", icon: "circle-check" },
	{ key: "failing", label: "Failing", icon: "octagon-alert" },
	{ key: "stopped", label: "Stopped", icon: "circle-pause" },
	{ key: "waiting", label: "Waiting for a runner", icon: "circle-dashed" },
];

export function appsChrome(input: AppsChromeInput): ChromeEntries {
	const { apps, runners, groups } = input;
	const status: SidebarRow[] = [
		{ key: "all", label: "All apps", icon: "app-window", count: apps.length, current: input.group === null && input.runner === null, onpress: input.onAll },
		...GROUPS.map((g) => ({ key: g.key, label: g.label, icon: g.icon, count: groups[g.key], current: input.group === g.key, onpress: () => input.onGroup(g.key) })),
	];
	const sections: NonNullable<ChromeEntries["sections"]> = [{ key: "apps-status", label: "Apps", rows: status }];

	if (input.projects) {
		const byProject = new Map<string, { name: string; count: number }>();
		for (const a of apps) {
			const p = byProject.get(a.projectId);
			byProject.set(a.projectId, { name: a.projectName, count: (p?.count ?? 0) + 1 });
		}
		const rows: SidebarRow[] = [...byProject].map(([id, p]) => {
			const known = input.projects!.find((x) => x.id === id);
			return { key: id, label: p.name, count: p.count, hue: known?.hue ?? null, ...(known ? { href: known.href } : {}) };
		});
		if (rows.length) sections.push({ key: "apps-projects", label: "By project", rows });
	}

	const busiest = runners.filter((r) => r.online && r.cpuPercent !== null).sort((a, b) => b.cpuPercent! - a.cpuPercent!)[0];
	const foot: SidebarRow[] = busiest
		? [{ key: "apps-cpu", label: busiest.name, icon: "gauge", count: `${Math.round(busiest.cpuPercent!)}% CPU`, onpress: () => input.onRunner(busiest.id) }]
		: [];

	const items = apps.length
		? [
				{
					key: "apps-live",
					label: groups.failing ? `${groups.live} live · ${groups.failing} crashing` : `${groups.live} live`,
					icon: "app-window" as const,
					tone: groups.failing ? ("err" as const) : ("ok" as const),
					onpress: groups.failing ? () => input.onGroup("failing") : undefined,
				},
			]
		: [];

	return { sections, foot, items };
}
