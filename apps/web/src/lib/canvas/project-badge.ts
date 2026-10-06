/*
 * The badge a workspace block wears for the projects that link it. Plain logic, decided from the projects alone, so it
 * can be tested on its own.
 */
import type { CanvasProject } from "./host.ts";

/** How much of a project's title a `DONE IN "…"` badge spells out. */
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
 * `IN N PROJECT(S)` while any project that links the block is active (only the active ones are counted). Once every
 * one is done: `DONE IN "<TITLE>"` for one (a long title cut short), `DONE IN N PROJECTS` for several. None when no
 * project links it.
 */
export function projectBadge(blockId: string, projects: readonly BadgeProject[]): ProjectBadge | undefined {
	const linking = projects.filter((project) => project.links.includes(blockId));
	const active = linking.filter((project) => project.state === "active");
	if (active.length > 0) {
		return { text: `IN ${active.length} PROJECT${active.length > 1 ? "S" : ""}`, tone: "accent", title: `Linked into ${active.map((project) => `"${project.title}"`).join(", ")}` };
	}
	if (linking.length === 0) return undefined;
	const title = `Done in ${linking.map((project) => `"${project.title}" · ${project.statusLabel}`).join(", ")}`;
	if (linking.length > 1) return { text: `DONE IN ${linking.length} PROJECTS`, tone: "green", title };
	return { text: `DONE IN "${truncate(linking[0]!.title.toUpperCase(), DONE_TITLE_MAX)}"`, tone: "green", title };
}
