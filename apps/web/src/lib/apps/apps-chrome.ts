/**
 * The Apps page's part of the chrome (cross-screen gaps 1 and 2, round-3 apps-hosting): sidebar sections Status
 * (Live / Failing / Stopped / Waiting for a runner, each filters the list), Runners (each filters the list to its
 * apps), By project (at the All scope), a foot row with the busiest runner's CPU, and the "2 live · 1 crashing" status
 * bar item. The page hands it to `pageChrome`; pure so it can be tested without the shell.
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
	crashingOf: (runner: string) => number;
	onGroup: (group: AppGroup) => void;
	onRunner: (runner: string) => void;
}

const GROUPS: { key: AppGroup; label: string; icon: SidebarRow["icon"] }[] = [
	{ key: "live", label: "Live", icon: "circle-check" },
	{ key: "failing", label: "Failing", icon: "octagon-alert" },
	{ key: "stopped", label: "Stopped", icon: "circle-pause" },
	{ key: "waiting", label: "Waiting for a runner", icon: "circle-dashed" },
];

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function appsChrome(input: AppsChromeInput): ChromeEntries {
	const { apps, runners, groups } = input;
	if (apps.length === 0 && runners.length === 0) return {};

	const status: SidebarRow[] = GROUPS.map((g) => ({
		key: g.key,
		label: g.label,
		icon: g.icon,
		count: groups[g.key],
		current: input.group === g.key,
		onpress: () => input.onGroup(g.key),
	}));

	const runnerRows: SidebarRow[] = runners.map((r) => {
		const crashing = input.crashingOf(r.id);
		return {
			key: r.id,
			label: r.name,
			count: r.online ? (crashing ? `${crashing} crashing` : plural(r.apps, "app")) : "offline",
			current: input.runner === r.id,
			onpress: () => input.onRunner(r.id),
			...(r.online ? { status: crashing ? ("warn" as const) : ("ok" as const) } : { icon: r.where === "local" ? ("laptop" as const) : ("server" as const) }),
		};
	});

	const sections: NonNullable<ChromeEntries["sections"]> = [{ key: "apps-status", label: "Status", rows: status }];
	if (runnerRows.length) sections.push({ key: "apps-runners", label: "Runners", rows: runnerRows });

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
