/*
 * The badge a workspace block wears for the projects that link it. Plain logic, decided from the projects alone, so it
 * can be tested on its own.
 */
import { plural } from "@yard/shared";
import type { CanvasProject } from "./host.ts";

/** How much of a project's title a `Done in "…"` badge spells out. */
const DONE_TITLE_MAX = 28;

export const truncate = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

export interface ProjectBadge {
	text: string;
	/** `accent` while a project is still going, `green` once every one is done. */
	tone: "accent" | "green";
	/** Its tooltip: the projects behind it. */
	title: string;
}

type BadgeProject = Pick<CanvasProject, "title" | "links" | "state" | "statusLabel">;

/**
 * `In N project(s)` while any project that links the block is active (only the active ones are counted). Once every
 * one is done: `Done in "<title>"` for one (a long title cut short), `Done in N projects` for several. None when no
 * project links it. `groups` are the groups the block sits in: a project that links one of them uses the block too.
 */
export function projectBadge(blockId: string, projects: readonly BadgeProject[], groups: readonly string[] = []): ProjectBadge | undefined {
	const ids = [blockId, ...groups];
	const linking = projects.filter((project) => ids.some((id) => project.links.includes(id)));
	const active = linking.filter((project) => project.state === "active");
	if (active.length > 0) {
		return { text: `In ${plural(active.length, "project")}`, tone: "accent", title: `Linked into ${active.map((project) => `"${project.title}"`).join(", ")}` };
	}
	if (linking.length === 0) return undefined;
	const title = `Done in ${linking.map((project) => `"${project.title}" (${project.statusLabel})`).join(", ")}`;
	if (linking.length > 1) return { text: `Done in ${linking.length} projects`, tone: "green", title };
	return { text: `Done in "${truncate(linking[0]!.title, DONE_TITLE_MAX)}"`, tone: "green", title };
}
