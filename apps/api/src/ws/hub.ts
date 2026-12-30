import { isValidContainerSlug } from "@yard/shared";
import { parseDocId } from "@yard/shared/canvas";
import { type AnyDocRef, parseLiveDocId } from "@yard/shared/doc";
import { canEditWorkspace } from "@yard/shared";
import { ClientMessage, decodeBinaryFrame, type ServerMessage } from "@yard/shared/protocol";
import type { ServerWebSocket } from "bun";
import { and, eq } from "drizzle-orm";
import { resolveSessionToken, sessionTokenFromCookieHeader, type UserRow } from "../auth/session.ts";
import { orgMember, runner, session } from "../db/schema/index.ts";
import { ACCESS_CHANNEL, type AccessChange } from "../lib/access-changed.ts";
import type { AppDeps } from "../deps.ts";
import { docHome } from "../lib/sheets.ts";
import { chatAccess, sheetAccess, workspaceAccess } from "../lib/workspace-scope.ts";
import { isAllowedOrigin } from "../middleware/origin-guard.ts";
import type { Subscriber } from "./broker.ts";
import type { DocPeer } from "./doc-rooms.ts";
import { pathMatcher, type WsData, type WsRoute } from "./router.ts";

/** Per socket. Each open chat has a channel of its own (`chat:<id>`), beside the workspace, docs and the person. */
const MAX_SUBSCRIPTIONS = 256;

interface HubData {
	user: UserRow;
	/** The session the socket was opened with: ending it closes the socket. */
	sessionId: string;
	socketId: string;
	channels: Set<string>;
	docs: Set<string>;
	/** Documents being opened, with the frames that arrived for them meanwhile. */
	joining: Map<string, { kind: number; payload: Uint8Array }[]>;
	/** Workspaces this socket has announced presence in. */
	presentIn: Set<string>;
	peer: (Subscriber & DocPeer) | null;
}

export interface PresenceEntry {
	socketId: string;
	userId: string;
	name: string;
	view: string;
	cursor: { x: number; y: number } | null;
	selection: string[];
	/** Blocks this person is dragging right now, and by how much. */
	drag: { ids: string[]; dx: number; dy: number } | null;
}

/** Who is where. Kept per workspace, in memory. */
export class Presence {
	private readonly byWorkspace = new Map<string, Map<string, PresenceEntry>>();

	set(workspaceId: string, entry: PresenceEntry): void {
		let map = this.byWorkspace.get(workspaceId);
		if (!map) this.byWorkspace.set(workspaceId, (map = new Map()));
		map.set(entry.socketId, entry);
	}

	remove(workspaceId: string, socketId: string): boolean {
		const map = this.byWorkspace.get(workspaceId);
		if (!map?.delete(socketId)) return false;
		if (map.size === 0) this.byWorkspace.delete(workspaceId);
		return true;
	}

	list(workspaceId: string): PresenceEntry[] {
		return [...(this.byWorkspace.get(workspaceId)?.values() ?? [])];
	}
}

let socketSeq = 0;

/**
 * `GET /ws` — the one socket each browser tab keeps open. The session cookie
 * is checked at upgrade, along with the Origin. Every subscription is then
 * authorised on its own: being connected grants nothing.
 */
export function hubRoute(deps: AppDeps): WsRoute<HubData> {
	const { broker, rooms, presence } = deps;

	const reply = (ws: ServerWebSocket<WsData>, message: ServerMessage) => void ws.send(JSON.stringify(message));

	/** May this user subscribe to `channel`? Returns what the channel needs to know, or null. */
	async function authorise(user: UserRow, channel: string): Promise<{ kind: "plain" } | { kind: "doc"; runnerId: string; canEdit: boolean; ref?: AnyDocRef } | null> {
		const [prefix, ...rest] = channel.split(":");
		const id = rest.join(":");
		if (prefix === "user") return id === user.id ? { kind: "plain" } : null;
		if (prefix === "org") {
			const [member] = await deps.db.select({ role: orgMember.role }).from(orgMember).where(and(eq(orgMember.orgId, id), eq(orgMember.userId, user.id)));
			return member ? { kind: "plain" } : null;
		}
		// `project:<id>` (plan F55) is the same row as `ws:<id>`: items, queue and conflicts, for whoever may open the project.
		if (prefix === "ws" || prefix === "project") return (await workspaceAccess(deps.db, user.id, id)) ? { kind: "plain" } : null;
		// One runner's hosting: for those who may open its settings (its owner, its org's admins, instance admins).
		if (prefix === "runner") {
			const [r] = await deps.db.select({ scope: runner.scope, orgId: runner.orgId, ownerId: runner.ownerId }).from(runner).where(eq(runner.id, id));
			if (!r) return null;
			if (user.isAdmin || (r.scope === "personal" && r.ownerId === user.id)) return { kind: "plain" };
			if (r.scope !== "org" || !r.orgId) return null;
			const [member] = await deps.db.select({ role: orgMember.role }).from(orgMember).where(and(eq(orgMember.orgId, r.orgId), eq(orgMember.userId, user.id)));
			return member?.role === "owner" || member?.role === "admin" ? { kind: "plain" } : null;
		}
		// One chat's events, its text included: for people who may open that chat (`chatAccess`).
		if (prefix === "chat") {
			const row = await deps.chats.byId(id);
			return row && (await chatAccess(deps.db, user.id, row)) ? { kind: "plain" } : null;
		}
		if (prefix === "doc") {
			// A live doc (`ydoc:<ws>:<doc>`) or canvas (`ycanvas:<ws>:<bundle>`): its own document, kept by the runner (plan A26, A48).
			const live = parseLiveDocId(id);
			if (live) {
				const access = await workspaceAccess(deps.db, user.id, live.workspaceId);
				if (!access || access.workspace.status !== "ready" || !access.workspace.runnerId) return null;
				const runnerId = access.workspace.runnerId;
				if (live.kind === "ycanvas") {
					return { kind: "doc", runnerId, canEdit: canEditWorkspace(access.role), ref: { workspaceId: live.workspaceId, container: null, sheet: null, live: { kind: "ycanvas", id: live.id } } };
				}
				// A doc kept in a sheet is for the people who may open that sheet, as the sheet's own channel is.
				const home = await docHome(deps.db, rooms, runnerId, live.workspaceId, live.id);
				if (!home) return null;
				let canEdit = canEditWorkspace(access.role);
				if (home.sheetId) {
					const sheet = await sheetAccess(deps.db, user.id, home.sheetId);
					if (!sheet || sheet.workspace.id !== live.workspaceId) return null;
					canEdit = canEditWorkspace(sheet.sheetRole);
				}
				return { kind: "doc", runnerId, canEdit, ref: { workspaceId: live.workspaceId, container: null, sheet: home.sheetId, live: { kind: "ydoc", id: live.id } } };
			}
			const ref = parseDocId(id);
			if (!ref || (ref.container !== null && !isValidContainerSlug(ref.container))) return null;
			// A sheet: only for people who may open that sheet, of that workspace. Anyone else gets what an unknown channel gets.
			if (ref.sheet) {
				const access = await sheetAccess(deps.db, user.id, ref.sheet);
				if (!access || access.workspace.id !== ref.workspaceId || access.workspace.status !== "ready" || !access.workspace.runnerId) return null;
				return { kind: "doc", runnerId: access.workspace.runnerId, canEdit: canEditWorkspace(access.sheetRole) };
			}
			const access = await workspaceAccess(deps.db, user.id, ref.workspaceId);
			if (!access || access.workspace.status !== "ready" || !access.workspace.runnerId) return null;
			return { kind: "doc", runnerId: access.workspace.runnerId, canEdit: canEditWorkspace(access.role) };
		}
		return null;
	}

	const leavePresence = (data: HubData, workspaceId: string) => {
		if (presence.remove(workspaceId, data.socketId)) broker.publish(`ws:${workspaceId}`, "presence", { people: presence.list(workspaceId) });
		data.presentIn.delete(workspaceId);
	};

	/** Open sockets of this process, for `access.changed`. */
	const live = new Map<string, { ws: ServerWebSocket<WsData>; data: HubData }>();

	/** Ends one subscription as a refused one would: the browser hears `sub.error forbidden`. */
	const drop = (ws: ServerWebSocket<WsData>, data: HubData, channel: string) => {
		if (!data.channels.delete(channel) || !data.peer) return;
		if (channel.startsWith("doc:")) {
			data.docs.delete(channel.slice(4));
			rooms.leave(data.peer, channel.slice(4));
		} else {
			broker.unsubscribe(channel, data.peer);
			if (channel.startsWith("ws:")) leavePresence(data, channel.slice(3));
		}
		reply(ws, { type: "sub.error", channel, code: "forbidden" });
	};

	/**
	 * Someone's access changed (a member removed, a role or a tab's list changed, sessions ended): every subscription
	 * of the sockets concerned is authorised again and the ones that now fail end; a socket whose session is gone
	 * closes. Terminals are checked too (`ws/terminal.ts`). Arrives from every API process (`lib/access-changed.ts`).
	 */
	const onAccessChanged = async (change: AccessChange) => {
		for (const { ws, data } of [...live.values()]) {
			if (change.userId && data.user.id !== change.userId) continue;
			if (change.sessions) {
				const [still] = await deps.db.select({ id: session.id }).from(session).where(eq(session.id, data.sessionId));
				if (!still) {
					ws.close(4401, "session_ended");
					continue;
				}
			}
			for (const channel of [...data.channels]) {
				if (!(await authorise(data.user, channel))) drop(ws, data, channel);
				// Still allowed, maybe with another role: the open workspace reads itself again (it polled for this before).
				else if (channel.startsWith("ws:") && (!change.workspaceId || channel === `ws:${change.workspaceId}`)) reply(ws, { type: "event", channel, name: "workspace.status", payload: { workspaceId: channel.slice(3), access: true } });
			}
		}
		for (const fn of deps.terminalAccessChanged) await fn(change).catch(() => {});
	};
	broker.subscribe(ACCESS_CHANNEL, {
		send: (text) => {
			const { payload } = JSON.parse(text) as { payload: AccessChange };
			void onAccessChanged(payload).catch((err) => console.error(JSON.stringify({ tag: "access_recheck_failed", error: String(err) })));
		},
	});

	return {
		name: "hub",
		match: pathMatcher("/ws"),

		async upgrade(req) {
			// Browsers always send Origin on WebSocket handshakes; refusing unknown ones stops other sites using the cookie.
			if (!isAllowedOrigin(deps.env, req.headers.get("origin"))) return new Response("bad origin", { status: 403 });
			const auth = await resolveSessionToken(deps.db, sessionTokenFromCookieHeader(req.headers.get("cookie")));
			if (!auth) return new Response("unauthorized", { status: 401 });
			return { user: auth.user, sessionId: auth.sessionId, socketId: `s${++socketSeq}`, channels: new Set(), docs: new Set(), joining: new Map(), presentIn: new Set(), peer: null };
		},

		open(ws, data) {
			data.peer = {
				send: (text) => void ws.send(text),
				sendBinary: (frame) => void ws.send(frame),
				// Access to a sheet was taken away while it was open: the subscription ends as a refused one would.
				revoked: (docId) => {
					const channel = `doc:${docId}`;
					data.docs.delete(docId);
					if (data.channels.delete(channel)) reply(ws, { type: "sub.error", channel, code: "forbidden" });
				},
			};
			live.set(data.socketId, { ws, data });
			reply(ws, { type: "hello", userId: data.user.id });
		},

		async message(ws, data, raw) {
			const peer = data.peer!;
			if (typeof raw !== "string") {
				const frame = decodeBinaryFrame(new Uint8Array(raw));
				// Frames that arrive while the document is still being opened wait for it, so the client's first sync request is not lost.
				const waiting = data.joining.get(frame.docId);
				if (waiting) {
					if (waiting.length < 64) waiting.push({ kind: frame.kind, payload: frame.payload });
				} else if (data.docs.has(frame.docId)) rooms.receive(peer, frame.kind, frame.docId, frame.payload);
				return;
			}
			let parsed: ReturnType<typeof ClientMessage.safeParse>;
			try {
				parsed = ClientMessage.safeParse(JSON.parse(raw));
			} catch {
				return;
			}
			if (!parsed.success) return;
			const message = parsed.data;

			switch (message.type) {
				case "ping": {
					// With the pong: how the runner of each workspace this tab watches is doing, so the page can tell a
					// slow or silent link from a healthy one before anything is declared offline.
					// Box numbers go only to a tab that has their own workspace open.
					const runners: NonNullable<Extract<ServerMessage, { type: "pong" }>["runners"]> = {};
					for (const channel of data.channels) {
						if (!channel.startsWith("ws:")) continue;
						const workspaceId = channel.slice(3);
						const runnerId = deps.workspaces.runnerOfCached(workspaceId) ?? (await deps.workspaces.where(workspaceId))?.runnerId ?? null;
						const health = runnerId ? deps.links.health(runnerId) : null;
						runners[workspaceId] = health && runnerId ? { ...health, load: deps.links.load(runnerId, workspaceId), boxes: deps.links.boxes(runnerId, workspaceId) } : null;
					}
					return reply(ws, { type: "pong", t: message.t, runners });
				}

				case "sub": {
					const { channel } = message;
					if (data.channels.has(channel)) return reply(ws, { type: "sub.ok", channel });
					if (data.channels.size >= MAX_SUBSCRIPTIONS) return reply(ws, { type: "sub.error", channel, code: "too_many" });
					const granted = await authorise(data.user, channel);
					if (!granted) return reply(ws, { type: "sub.error", channel, code: "forbidden" });
					if (granted.kind === "doc") {
						const docId = channel.slice(4);
						try {
							data.channels.add(channel);
							data.docs.add(docId);
							// Acknowledge first: the client attaches its document handler on the ack, and sync frames follow.
							reply(ws, { type: "sub.ok", channel });
							data.joining.set(docId, []);
							await rooms.join(peer, docId, granted.runnerId, { canEdit: granted.canEdit, author: { name: data.user.name, email: data.user.email }, userId: data.user.id }, granted.ref);
							const held = data.joining.get(docId) ?? [];
							data.joining.delete(docId);
							// Unsubscribed (or gone) while the document was opening.
							if (!data.docs.has(docId)) return rooms.leave(peer, docId);
							for (const frame of held) rooms.receive(peer, frame.kind, docId, frame.payload);
						} catch (err) {
							data.joining.delete(docId);
							data.channels.delete(channel);
							data.docs.delete(docId);
							const code = (err as { code?: string }).code === "runner_offline" ? "runner_offline" : "unavailable";
							return reply(ws, { type: "sub.error", channel, code });
						}
						return;
					}
					data.channels.add(channel);
					broker.subscribe(channel, peer);
					reply(ws, { type: "sub.ok", channel });
					// Someone arriving learns who is already here without waiting for the next move of a cursor.
					if (channel.startsWith("ws:")) reply(ws, { type: "event", channel, name: "presence", payload: { people: presence.list(channel.slice(3)) } });
					return;
				}

				case "unsub": {
					const { channel } = message;
					if (!data.channels.delete(channel)) return;
					if (channel.startsWith("doc:")) {
						data.docs.delete(channel.slice(4));
						rooms.leave(peer, channel.slice(4));
					} else {
						broker.unsubscribe(channel, peer);
						if (channel.startsWith("ws:")) leavePresence(data, channel.slice(3));
					}
					return;
				}

				case "presence": {
					// Presence is only accepted for a workspace this socket is subscribed to (and so allowed to see).
					if (!data.channels.has(`ws:${message.workspaceId}`)) return;
					presence.set(message.workspaceId, {
						socketId: data.socketId,
						userId: data.user.id,
						name: data.user.name,
						view: message.view.slice(0, 80),
						cursor: message.cursor ?? null,
						selection: (message.selection ?? []).slice(0, 50),
						drag: message.drag ? { ids: message.drag.ids.slice(0, 50), dx: message.drag.dx, dy: message.drag.dy } : null,
					});
					data.presentIn.add(message.workspaceId);
					broker.publish(`ws:${message.workspaceId}`, "presence", { people: presence.list(message.workspaceId) });
					return;
				}
			}
		},

		close(_ws, data) {
			live.delete(data.socketId);
			const peer = data.peer;
			if (!peer) return;
			for (const docId of data.docs) rooms.leave(peer, docId);
			broker.unsubscribeAll(
				peer,
				[...data.channels].filter((c) => !c.startsWith("doc:")),
			);
			for (const workspaceId of [...data.presentIn]) leavePresence(data, workspaceId);
		},
	};
}
