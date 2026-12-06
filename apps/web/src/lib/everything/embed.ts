/**
 * A thing of the entity store put into a place (a chart dropped in a chat, a doc or a pane): live, so the place
 * follows its data, or as a dated snapshot, its own entity that stays as it was. The thing's `UsedIn` lists the place.
 */
import { api, unwrap } from "#lib/api.ts";

export type EmbedAs = "live" | "snapshot";

/** Whether a store entity (`kind:id`) is a chart, which is dropped live or as a snapshot. */
export const isChartKey = (key: string): boolean => key.startsWith("chart:");

/** What a snapshot's chip says: its name and the day it was taken. */
export const snapshotLabel = (label: string, at: Date): string => `${label} · ${at.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;

/** Records the place and returns what the place shows (the thing, or its snapshot); null when it could not be saved. */
export async function embedEntity(ws: string, key: string, place: { key: string; label?: string }, as: EmbedAs): Promise<{ id: string; usedIn: number } | null> {
	try {
		const made = await unwrap(api.POST("/v1/workspaces/{ws}/entities/{entity}/embed", { params: { path: { ws, entity: key } }, body: { place, as } }));
		return { id: made.entity.id, usedIn: made.usedIn.length };
	} catch {
		return null;
	}
}
