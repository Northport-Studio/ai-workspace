/**
 * Realtime topics of the new model (plan F55, sub-plan W 3.5), beside `ws:<id>`:
 *
 * | Topic | Who may subscribe | Events |
 * |---|---|---|
 * | `project:<id>` | people who may open the project (same id and rule as `ws:<id>`) | `item.*`, `queue.changed`, `comment.thread`, `conflict.*`, `project.migration`, `run.move` |
 * | `org:<id>` | members of the org | `views.changed` (shared views), `conversation.*` of org channels, runs, `counts` |
 * | `user:<id>` | that person | `inbox.entry`, `inbox.thread`, `pins.changed`, `views.changed` (theirs) |
 *
 * The API publishes with `apps/api/src/lib/realtime.ts`; the web subscribes with `apps/web/src/lib/realtime/topics.ts`.
 * Framework-free: no socket here, only names and payload shapes.
 */
import { channels, type ServerEventName } from "../protocol/ws.ts";

export type TopicKind = "project" | "org" | "user";

/** The channel of a topic. */
export const topic = (kind: TopicKind, id: string): string => (kind === "project" ? channels.project(id) : kind === "org" ? channels.org(id) : channels.user(id));

/** Reads `project:<id>`, `org:<id>` or `user:<id>`; null for any other channel. */
export function parseTopic(channel: string): { kind: TopicKind; id: string } | null {
	const at = channel.indexOf(":");
	if (at <= 0) return null;
	const kind = channel.slice(0, at);
	const id = channel.slice(at + 1);
	if (!id || (kind !== "project" && kind !== "org" && kind !== "user")) return null;
	return { kind, id };
}

/** Payloads of the topic events, by name. Unknown fields may be added later: readers ignore them. */
export interface TopicPayloads {
	"item.created": { projectId: string; itemId: string; key: string; item: unknown };
	"item.changed": { projectId: string; itemId: string; key: string; changed: string[]; item?: unknown };
	/** `by`: the person who moved it by hand (W3); absent when the derived status moved by itself. */
	"item.moved": { projectId: string; itemId: string; key: string; status: string; by?: string | null; stored?: string | null };
	"item.deleted": { projectId: string; itemId: string; key: string; movedTo?: string | null };
	"item.relation": { projectId: string; itemId: string };
	"queue.changed": { projectId: string };
	"views.changed": { orgId: string; app: string };
	"pins.changed": { orgId: string };
	"inbox.entry": { orgId: string; threadId: string; entry?: unknown };
	"inbox.thread": { orgId: string; threadId: string };
	"conversation.changed": unknown;
	"conversation.message": unknown;
	"conversation.reaction": { conversationId: string; messageId: string };
	"run.started": { orgId: string; runId: string; projectId: string | null; kind: string; status: string };
	"run.ended": { orgId: string; runId: string; projectId: string | null; kind: string; status: string };
	/** A thread on an object of the project started or changed (DM16); `thread` is the `CommentThread`, absent when deleted. */
	"comment.thread": { projectId: string; objectId: string | null; threadId: string; deleted?: boolean; thread?: unknown };
	/** The project's move to layout v2 (DM24): `state` is its `migration_state`; `step` what the banner says it is doing. */
	"project.migration": { projectId: string; state: "live" | "pausing" | "paused" | "moving" | "failed"; step: "rehearse" | "pause" | "move" | "meta" | "done" | "rollback"; layoutVersion: number; error?: string | null };
	/** A run moving between machines (DM34, W46): the `RunMove` as it is now. */
	/** A sidebar count moved (F38): `CountsEvent`. */
	counts: { orgId: string; scope: string; app: string; view: string; n: number };
	"run.move": { projectId: string; moveId: string; runId: string; chatId: string | null; state: string; fromRunnerId: string; toRunnerId: string; error?: string | null };
	/** A machine's disk report, storage mode or keep list changed (plan O, O19). */
	"machine.storage": { orgId: string; machineId: string; freeBytes?: number | null; totalBytes?: number | null; lowSpace?: boolean };
	"machine.status": { orgId: string; machineId: string; online: boolean };
}
export type TopicEventName = keyof TopicPayloads & ServerEventName;

/** Which topic kind each event goes out on. `views.changed` goes on `org` for shared views and `user` for a person's own. */
export const TOPIC_EVENTS: Record<TopicKind, readonly TopicEventName[]> = {
	project: ["item.created", "item.changed", "item.moved", "item.deleted", "item.relation", "queue.changed", "comment.thread", "project.migration", "run.move"],
	org: ["views.changed", "conversation.changed", "conversation.message", "conversation.reaction", "run.started", "run.ended", "counts", "machine.storage", "machine.status"],
	user: ["inbox.entry", "inbox.thread", "pins.changed", "views.changed", "conversation.changed", "conversation.message", "conversation.reaction"],
};
