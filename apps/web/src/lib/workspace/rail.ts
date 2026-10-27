/**
 * The places of the sidebar's rail, and which one a page belongs to: the list beside the rail shows the rows of that
 * place. Docs, prototypes, canvases, investigations and goals are the Library; Monitors, Insights and Apps are Live.
 */
import type { WorkspacePlace } from "./places.ts";

export type RailPlaceId = "home" | "work" | "library" | "chats" | "files" | "live" | "feedback";

export const RAIL_PLACES: readonly RailPlaceId[] = ["home", "work", "library", "chats", "files", "live", "feedback"];

/** Places a person can hide from the rail; Home, Work and Library always stay. */
export const HIDEABLE_PLACES = ["chats", "files", "live", "feedback"] as const satisfies readonly RailPlaceId[];

const OF: Partial<Record<WorkspacePlace, RailPlaceId>> = {
	home: "home",
	start: "home",
	projects: "work",
	project: "work",
	docs: "library",
	prototypes: "library",
	canvases: "library",
	prototype: "library",
	uploads: "library",
	sheet: "library",
	chats: "chats",
	files: "files",
	monitors: "live",
	insights: "live",
	apps: "live",
	feedback: "feedback",
};

/**
 * The rail place a page belongs to; null for Repositories (its button at the rail's foot is current) and pages of no
 * place. `goal`: the page is a goal's (`/g/<goal>`, which `placeOf` calls "other").
 */
export function railPlaceOf(place: WorkspacePlace, goal = false): RailPlaceId | null {
	if (place === "other" && goal) return "library";
	return OF[place] ?? null;
}

/** Where a rail place goes: its own page. Library opens on Docs, Live on Monitors. */
export function railHref(base: string, id: RailPlaceId): string {
	const path = { home: "home", work: "projects", library: "docs", chats: "chats", files: "files", live: "monitors", feedback: "feedback" }[id];
	return `${base}/${path}`;
}
