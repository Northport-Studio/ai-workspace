/**
 * Browser hub: one WebSocket per tab to `GET /ws` (session cookie).
 * Text frames are JSON and described here. Binary frames carry Yjs sync
 * messages: `[kind u8][docId length u8][docId utf8][payload]`.
 */
import { z } from "zod";
import { BoxStats, HostStats } from "./link.ts";

export const ClientSub = z.object({ type: z.literal("sub"), channel: z.string() });
export const ClientUnsub = z.object({ type: z.literal("unsub"), channel: z.string() });
/** `t` is the sender's clock, echoed back so it can time the round trip. */
export const ClientPing = z.object({ type: z.literal("ping"), t: z.number().optional() });
/** Blocks being dragged on the canvas, by `dx`,`dy` canvas px from where they were. Nothing is written until the drop. */
export const PresenceDrag = z.object({ ids: z.array(z.string()).max(50), dx: z.number(), dy: z.number() });
export type PresenceDrag = z.infer<typeof PresenceDrag>;

export const ClientPresence = z.object({
	type: z.literal("presence"),
	workspaceId: z.string(),
	view: z.string(),
	cursor: z.object({ x: z.number(), y: z.number() }).nullable().optional(),
	selection: z.array(z.string()).optional(),
	drag: PresenceDrag.nullable().optional(),
});

export const ClientMessage = z.discriminatedUnion("type", [ClientSub, ClientUnsub, ClientPing, ClientPresence]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export const ServerEventName = z.enum([
	"runner.status",
	/** On a runner's own channel (`runner:<id>`, for whoever manages it): its hosting settings, domains or reported state changed, `{ runnerId }`; read them again. */
	"runner.hosting",
	"workspace.status",
	/**
	 * A runner reported new numbers for a workspace's boxes (CPU, memory; every 30 s at most while they change),
	 * `{ workspaceId }`, on the workspace's channel and its org's: usage, process and computer views read again.
	 */
	"workspace.usage",
	/** A workspace's load level changed (its machine, or its own limits): `{ workspaceId, level }`. */
	"workspace.load",
	"container.status",
	"container.plan",
	"container.progress",
	/** A project's report was written, changed or removed: `{ workspaceId, containerId, reportAt }`. */
	"container.report",
	"chat.delta",
	"chat.message",
	"chat.status",
	"chat.queue",
	"chat.created",
	/** Its owner closed or cleared a chat: `{ chatId, containerId }`. */
	"chat.closed",
	/** The background work a chat follows changed: `{ chatId, containerId, background }` (`ChatBackgroundProcess[]`, the whole list). */
	"chat.background",
	"presence",
	"fs.changed",
	"git.changed",
	/** On a workspace's channel: how far a repository's clone is, `{ workspaceId, repo, phase, percent }`. */
	"repo.progress",
	"canvas.dirty",
	"history.changed",
	"notification",
	/** On a person's own channel: notifications of theirs no longer need them (what they asked for was done), `{ ids, settledAt }`. */
	"notification.settled",
	/** On a person's own channel: notifications of theirs were read because they opened the page they point at, `{ ids, readAt }`. */
	"notification.read",
	"agent.login",
	/** On a person's own channel: one of their agent accounts was signed out or signed in again, `{ accountId, status }`. */
	"agent.account",
	/** On a person's own channel: their agent account's plan limits changed during a turn of one of their chats, a `ChatLimitsEvent`. */
	"agent.limits",
	/** Edits made while the runner was away reached it: `{ docId, applied, restoreSha }`. */
	"doc.offline",
	/** Two writers changed one file and it could not be merged: a `FileConflict`. */
	"conflict.opened",
	/** A conflict was settled (or replaced by a newer one): the `FileConflict` as it is now. */
	"conflict.resolved",
	/** A comment thread was started, answered, edited, resolved or reopened: the `CommentThread` as it is now. */
	"comment.thread",
	/** On a workspace's channel: links of these things changed (`entity_link`), `{ keys }`; the Linked panels showing them read again. */
	"link.changed",
	/** On each member's own channel: a conversation was created, renamed, archived or its members changed, the `Conversation` as that member sees it. */
	"conversation.changed",
	/** On each member's own channel: a message was posted, edited, deleted, pinned or reacted to, a `ConversationMessage`. */
	"conversation.message",
	/** On the reader's own channel: they read up to `{ conversationId, seq }` (their other tabs clear the unread count). */
	"conversation.read",
	/**
	 * Something followed changed (`{ workspaceId, keys }`): on the workspace channel when a doc, task, cycle or project
	 * changed, on a person's own when they read, subscribed or unsubscribed. The unread dots read `…/unread` again.
	 */
	"unread.changed",
	/** On the workspace channel: a cycle, goal or task changed, `{ cycleId?, taskId? }`; plan views reload. */
	"plan.changed",
	/** A calendar entry changed: `{ entryId }`, on the workspace channel when it is shared, else on its owner's own; calendar views reload. */
	"calendar.changed",
	/**
	 * A sheet of the workspace canvas was added, renamed, moved, deleted or had its access changed: `{ workspaceId }`.
	 * Nothing about the sheet itself: each tab reads the list again (`GET …/sheets`), which holds only what that person may see.
	 */
	"sheets.changed",
	"doc_edit.changed",
	/** On a workspace's channel: a goal was set, changed, paused, resumed or closed, or its stages or plan moved on, `{ workspaceId, goalId? }`; reload the goals. */
	"goals.changed",
	/** On a workspace's channel: a doc's public link was made, reset or stopped, `{ workspaceId }`; read which docs are shared again. */
	"doc_shares.changed",
	/** On a workspace's channel: an entity of the store was made, changed or deleted, `{ workspaceId, entityId, kind, event, component }`. */
	"entity.changed",
	/** On a workspace's channel (and the org's for org mods): a mod was turned on or off, changed, or a draft of it opened or decided, `{ modId }`; reload the mods that are on. */
	"mods.changed",
	/**
	 * A value in a mod's key–value cache was written or removed, `{ modId, key, scope, projectId }`: a member's value on
	 * that member's own channel only, a project's on its workspace's, the org's on the org's. Views reading it (`kv:`)
	 * read it again; the value itself is not sent.
	 */
	"mod.kv.changed",
	/**
	 * On a project's channel: an app instance changed state, `{ containerId, repo, name, instance }` (an `AppInstance`,
	 * null once reset). Also on the workspace's, with `workspaceId` and `environmentId` (null but for an environment's app).
	 */
	"app.status",
	/** On a project's channel: a remote run started, moved on or ended, `{ containerId, run }` (a `RemoteRun`); with `lines`, new log lines of it. Also `needs` when the project's need or chosen runner changed. */
	"remote.run",
	/** On a person's own channel: a remote run waiting for their answer was asked, answered or ended, `{ runId }`; read the pending prompts again (since 0.76.0). */
	"remote.approval",
	/** On a workspace's channel: a runner was allowed in it or taken away (Workspace settings → Runners), `{ workspaceId }`; read them again. */
	"workspace.runners",
	/** On a workspace's channel: an app environment was made, renamed, given another branch, lost its branch or removed, `{ workspaceId }`; reload the environments. */
	"app.environments",
	/** On a project's channel: a port of its box was published, changed or unpublished, `{ containerId, workspaceId }`; read the ports again. */
	"preview.published",
	/** On a project's channel: new log lines of an app, `{ containerId, repo, name, instanceId, lines }`. */
	"app.log",
	/** On a workspace's channel: an app config or env value changed in some layer, `{ workspaceId, containerId }` (containerId null for the workspace layer); reload the apps. */
	"app.config",
	/**
	 * On a workspace's channel: a repository's test baseline started, finished or failed, `{ workspaceId, repo }` (the
	 * slug); reload it. With `progress` (a list of `TestRun`): only its commands moved on, nothing has to be read again.
	 */
	"tests.baseline",
	/** On a workspace's channel: a project's test runs changed, `{ workspaceId, containerId, testRuns }` (the whole list of `TestRun`). */
	"container.tests",
	/** On a workspace's channel: a flow run started, finished a step or finished (`MonitorRunEvent`). */
	"monitor.run",
	/** On a workspace's channel: a monitor (flow, cron monitor, environment, insight board, a stat (`insight-card`), alert channel) was created, changed or deleted, `{ workspaceId, kind, id }`; reload it. */
	"monitor.changed",
	/** On a workspace's channel: an action run or step changed, or an action was created, changed or removed (`ActionEvent`). */
	"action.run",
	"action.changed",
	/**
	 * On a workspace's channel: a block's own chat started or stopped working, or its agent moved to another step: a
	 * `BlockChatState` with `workspaceId`. The block shows "Working" with the caption from it.
	 */
	"block-chat.changed",
	/** Internal, between API processes (`lib/access-changed.ts`): someone's access changed. Never sent to a browser. */
	"access.changed",
	// Topics of the new model (plan F55, sub-plan W 3.5): `project:<id>`, `org:<id>` and `user:<id>` beside `ws:<id>`.
	// Payloads are described in `realtime/topics.ts`.
	/** On a project's channel: an item was created, `{ projectId, item }` (an `ItemSummary`). */
	"item.created",
	/** On a project's channel: an item changed, `{ projectId, itemId, key, changed, item }`: the fields that changed, and the row as it is now. */
	"item.changed",
	/** On a project's channel: a person moved an item to a status by hand, `{ projectId, itemId, key, status }`. */
	"item.moved",
	/** On a project's channel: an item went to the trash (or was moved to another project), `{ projectId, itemId, key }`. */
	"item.deleted",
	/** On a project's channel: an item's relations changed, `{ projectId, itemId }`. */
	"item.relation",
	/** On a project's channel: its queue of items waiting for an agent changed, `{ projectId }`. */
	"queue.changed",
	/**
	 * On a project's channel: the move of its folder to the new layout (DM24) went a step on, `{ projectId, state,
	 * step, error? }`. While `state` is not `live` the project is read-only (the banner shows `step`).
	 */
	"project.migration",
	/** On a project's channel: a run is moving between machines, or finished moving (DM34), `{ projectId, moveId, runId, state, … }`. */
	"run.move",
	/** On an org's channel (shared views) or a person's own (theirs): saved views changed, `{ orgId, app }`; read them again. */
	"views.changed",
	/** On a person's own channel: their pins changed, `{ orgId }`. */
	"pins.changed",
	/** On a person's own channel: their copy of an inbox thread is new or changed, `{ orgId, threadId, entry }`. */
	"inbox.entry",
	/** On a person's own channel: an inbox thread they can see changed (status, owner, a message), `{ orgId, threadId }`. */
	"inbox.thread",
	/** On a conversation's members' channels: a reaction was added or taken back, `{ conversationId, messageId }`. */
	"conversation.reaction",
	/** On an org's channel: a run of any kind entered the run index or started, `{ orgId, runId, projectId, kind, status }`. */
	"run.started",
	/** On an org's channel: an indexed run ended (or moved), `{ orgId, runId, projectId, kind, status }`. */
	"run.ended",
	/** On an org's channel: a sidebar count moved, `{ orgId, scope, app, view, n }` (contract/shell.ts); at most once a second. */
	"counts",
	// Machines (plan O, O19): a machine's disk or storage settings changed; it came online or went offline.
	"machine.storage",
	"machine.status",
]);
export type ServerEventName = z.infer<typeof ServerEventName>;

export const ServerEvent = z.object({
	type: z.literal("event"),
	channel: z.string(),
	name: ServerEventName,
	payload: z.unknown(),
});
export const ServerSubAck = z.object({ type: z.literal("sub.ok"), channel: z.string() });
export const ServerSubError = z.object({ type: z.literal("sub.error"), channel: z.string(), code: z.string() });
/**
 * `runners`: for each workspace this socket is subscribed to, how its runner
 * is doing as the API sees it — the last ping round trip to it, and how long
 * since it last said anything, and how busy its machine is (`host`, from
 * runners that report it). Null when the workspace has no runner online.
 */
export const ServerPong = z.object({
	type: z.literal("pong"),
	t: z.number().optional(),
	runners: z
		.record(
			z.string(),
			z
				.object({
					rttMs: z.number().nullable(),
					quietMs: z.number(),
					host: HostStats.nullable().optional(),
					/** How close this workspace is to a limit, smoothed by the API; absent from APIs that do not say. */
					load: z.object({ level: z.enum(["normal", "high", "critical"]), reasons: z.array(z.enum(["cpu", "memory", "disk", "cpu-limit", "memory-limit"])), box: z.string().nullable().optional() }).nullable().optional(),
					/** This workspace's boxes against its limits (never another workspace's); null when the runner does not report them. */
					boxes: z.array(BoxStats).nullable().optional(),
				})
				.nullable(),
		)
		.optional(),
});
export const ServerHello = z.object({ type: z.literal("hello"), userId: z.string() });

export const ServerMessage = z.discriminatedUnion("type", [
	ServerEvent,
	ServerSubAck,
	ServerSubError,
	ServerPong,
	ServerHello,
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

/** Channel names. Authorisation is per channel kind on `sub`. */
export const channels = {
	org: (id: string) => `org:${id}`,
	workspace: (id: string) => `ws:${id}`,
	/** A project's items, queue and conflicts (plan F55): for people who may open the project. Same id as `ws:`. */
	project: (id: string) => `project:${id}`,
	container: (id: string) => `ctr:${id}`,
	user: (id: string) => `user:${id}`,
	doc: (id: string) => `doc:${id}`,
	/** One runner's hosting: for its owner (personal), its org's admins (org) or instance admins (any). */
	runner: (id: string) => `runner:${id}`,
} as const;

export const BinaryKind = { sync: 0, awareness: 1 } as const;

export function encodeBinaryFrame(kind: number, docId: string, payload: Uint8Array): Uint8Array<ArrayBuffer> {
	const id = new TextEncoder().encode(docId);
	if (id.length > 255) throw new Error("doc id too long");
	const out = new Uint8Array(2 + id.length + payload.length);
	out[0] = kind;
	out[1] = id.length;
	out.set(id, 2);
	out.set(payload, 2 + id.length);
	return out;
}

export function decodeBinaryFrame(frame: Uint8Array): { kind: number; docId: string; payload: Uint8Array } {
	const kind = frame[0] ?? 0;
	const len = frame[1] ?? 0;
	const docId = new TextDecoder().decode(frame.subarray(2, 2 + len));
	return { kind, docId, payload: frame.subarray(2 + len) };
}
