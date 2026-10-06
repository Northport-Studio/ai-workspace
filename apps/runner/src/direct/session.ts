/**
 * A browser's direct session (private content mode): one WebSocket on `/session` that carries what a private runner
 * refuses on the link, straight between the browser and this machine. Frames are the link's own (`rpc.req`,
 * `rpc.res`, `stream.data`, `stream.end`, `event`).
 *
 * The session is opened with a `session` ticket and lives only as long as its newest ticket: the browser sends
 * `renew` with a fresh one before it runs out, and each renewal is checked with the API like the first (so a person
 * removed from the workspace cannot renew, and is out within a minute). Every call must name the ticket's workspace,
 * must be in `sessionAccess`, and must not need more than the person's access. What the runner records in someone's
 * name (who saved a file, the author of a commit) is the session's person, never what the browser sends.
 */
import { DirectSessionClose, DirectSessionMessage, type DirectSessionMessage as Frame, type DirectTicketPayload } from "@yard/shared/protocol";
import type { ServerWebSocket } from "bun";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { log } from "../log.ts";
import { RpcError, type RpcRegistry, type StreamContext } from "../rpc.ts";
import { sessionAccess } from "./policy.ts";

export interface SessionPerson {
	id: string;
	name: string;
	canEdit: boolean;
	author: { name: string; email: string };
}

/** One open session, as handlers of session-only calls see it. */
export interface Session {
	readonly id: string;
	readonly workspaceId: string;
	readonly person: SessionPerson;
	/** Sends an `event` frame to this browser. */
	emit(name: string, payload: unknown): void;
	/** Runs when the session ends (closed, expired, refused). */
	onClose(listener: () => void): void;
}

/** A call only the session has (a document room, a chat's stream): no link method behind it. */
export type SessionMethod = (session: Session, params: unknown) => Promise<unknown> | unknown;

interface OpenStream {
	data: ((chunk: unknown) => void)[];
	end: ((info: { dropped: boolean }) => void)[];
	seq: number;
	closed: boolean;
}

export interface SessionSocketData {
	kind: "session";
	ticket: DirectTicketPayload;
	person: SessionPerson;
	expiresAt: number;
	session: SessionImpl | null;
}

/** Checks a renewal ticket (signature, audience, expiry, purpose) and asks the API about it once. */
export type RenewCheck = (raw: string) => Promise<{ ticket: DirectTicketPayload; person: SessionPerson } | null>;

class SessionImpl implements Session {
	readonly streams = new Map<string, OpenStream>();
	readonly closers: (() => void)[] = [];
	closed = false;

	constructor(
		readonly id: string,
		readonly ws: ServerWebSocket<SessionSocketData>,
	) {}

	get workspaceId(): string {
		return this.ws.data.ticket.ws;
	}

	get person(): SessionPerson {
		return this.ws.data.person;
	}

	send(frame: Frame): void {
		if (!this.closed) this.ws.send(JSON.stringify(frame));
	}

	emit(name: string, payload: unknown): void {
		this.send({ type: "event", name, payload });
	}

	onClose(listener: () => void): void {
		if (this.closed) listener();
		else this.closers.push(listener);
	}

	end(): void {
		if (this.closed) return;
		this.closed = true;
		for (const [, stream] of this.streams) {
			stream.closed = true;
			for (const listener of stream.end) listener({ dropped: true });
		}
		this.streams.clear();
		for (const listener of this.closers.splice(0)) {
			try {
				listener();
			} catch (err) {
				log.warn("session_close_listener_failed", { error: String(err) });
			}
		}
	}
}

/** Every `workspaceId` a call names, wherever it is in the params (a root, both ends of a transfer). */
function workspaceIdsIn(value: unknown, depth = 0, found: string[] = []): string[] {
	if (depth > 4 || !value || typeof value !== "object") return found;
	for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
		if (key === "workspaceId") found.push(typeof inner === "string" ? inner : "");
		else workspaceIdsIn(inner, depth + 1, found);
	}
	return found;
}

/** What Yard keeps for itself in a workspace's home: never deleted from a browser. */
const KEPT = new Set([".yard", ".git", ".archived", "repos"]);

/**
 * The sessions of this runner. `server.ts` hands it the sockets; the runner registers session-only calls and
 * publishes events to the sessions of a workspace.
 */
export class DirectSessions {
	private readonly sessions = new Set<SessionImpl>();
	private readonly local = new Map<string, { access: "view" | "edit"; handler: SessionMethod }>();
	private sweep: ReturnType<typeof setInterval> | null = null;
	private nextId = 1;
	/** Set by the direct server, which knows how to check tickets. */
	renew: RenewCheck = async () => null;

	constructor(
		private readonly registry: RpcRegistry,
		/** Resolves a workspace's home, for checks the API used to make (what may be deleted). */
		private readonly homeOf: (workspaceId: string) => string | null,
	) {}

	/** A call only sessions have. */
	method(name: string, access: "view" | "edit", handler: SessionMethod): void {
		this.local.set(name, { access, handler });
	}

	/** Sends an event to every session of a workspace (optionally only to some). */
	publish(workspaceId: string, name: string, payload: unknown, only?: (session: Session) => boolean): void {
		for (const session of this.sessions) if (session.workspaceId === workspaceId && (!only || only(session))) session.emit(name, payload);
	}

	/** How many sessions are open for a workspace (tests, doctor). */
	count(workspaceId?: string): number {
		return [...this.sessions].filter((s) => !workspaceId || s.workspaceId === workspaceId).length;
	}

	open(ws: ServerWebSocket<SessionSocketData>): void {
		const session = new SessionImpl(`ses${this.nextId++}`, ws);
		ws.data.session = session;
		this.sessions.add(session);
		session.send({ type: "session", expiresAt: ws.data.expiresAt, canEdit: ws.data.person.canEdit });
		this.sweep ??= setInterval(() => this.expire(), 1000);
		this.sweep.unref?.();
	}

	close(ws: ServerWebSocket<SessionSocketData>): void {
		const session = ws.data.session;
		if (!session) return;
		this.sessions.delete(session);
		session.end();
		if (!this.sessions.size && this.sweep) {
			clearInterval(this.sweep);
			this.sweep = null;
		}
	}

	stop(): void {
		for (const session of [...this.sessions]) session.ws.close(1001, "runner stopping");
		if (this.sweep) clearInterval(this.sweep);
		this.sweep = null;
	}

	/** Sessions whose ticket ran out without a renewal are closed. */
	private expire(): void {
		const now = Date.now();
		for (const session of [...this.sessions]) {
			if (session.ws.data.expiresAt > now) continue;
			log.info("session_expired", { session: session.id });
			this.sessions.delete(session);
			session.end();
			session.ws.close(DirectSessionClose.expired, "session expired");
		}
	}

	async message(ws: ServerWebSocket<SessionSocketData>, raw: string | Buffer): Promise<void> {
		const session = ws.data.session;
		if (!session || session.closed || typeof raw !== "string") return;
		let frame: Frame;
		try {
			const parsed = DirectSessionMessage.safeParse(JSON.parse(raw));
			if (!parsed.success) return;
			frame = parsed.data;
		} catch {
			return;
		}
		switch (frame.type) {
			case "renew":
				return this.renewSession(session, frame.ticket);
			case "rpc.req":
				return this.request(session, frame.id, frame.method, frame.params);
			case "stream.data": {
				const stream = session.streams.get(frame.sid);
				if (stream && !stream.closed) for (const listener of stream.data) listener(frame.chunk);
				return;
			}
			case "stream.end": {
				const stream = session.streams.get(frame.sid);
				if (!stream) return;
				session.streams.delete(frame.sid);
				stream.closed = true;
				for (const listener of stream.end) listener({ dropped: false });
				return;
			}
			default:
				return;
		}
	}

	private async renewSession(session: SessionImpl, raw: string): Promise<void> {
		const data = session.ws.data;
		const checked = await this.renew(raw).catch(() => null);
		// Only a ticket for the same person and workspace extends this session.
		if (!checked || checked.ticket.sub !== data.ticket.sub || checked.ticket.ws !== data.ticket.ws) {
			log.warn("session_renew_refused", { session: session.id });
			this.sessions.delete(session);
			session.end();
			session.ws.close(DirectSessionClose.refused, "renewal refused");
			return;
		}
		data.ticket = checked.ticket;
		data.person = checked.person;
		data.expiresAt = checked.ticket.exp * 1000;
		session.send({ type: "session", expiresAt: data.expiresAt, canEdit: checked.person.canEdit });
	}

	private async request(session: SessionImpl, id: string, method: string, rawParams: unknown): Promise<void> {
		try {
			const local = this.local.get(method);
			const access = local?.access ?? sessionAccess[method as keyof typeof sessionAccess];
			if (!access) throw new RpcError("not_allowed", `${method} is not available on a direct session`);
			if (access === "edit" && !session.person.canEdit) throw new RpcError("forbidden", "Viewers can only read here.");
			const ids = workspaceIdsIn(rawParams);
			if (!ids.length || ids.some((ws) => ws !== session.workspaceId)) throw new RpcError("forbidden", "This session is for another workspace.");
			if (local) {
				const result = await local.handler(session, rawParams);
				session.send({ type: "rpc.res", id, ok: true, result });
				return;
			}
			const params = this.inject(session, method, rawParams as Record<string, unknown>);
			if (this.registry.isStream(method)) {
				if (session.streams.has(id)) throw new RpcError("invalid_params", "stream id in use");
				const state: OpenStream = { data: [], end: [], seq: 0, closed: false };
				session.streams.set(id, state);
				const context: StreamContext = {
					sid: `${session.id}-${id}`,
					write: (chunk) => {
						if (!state.closed) session.send({ type: "stream.data", sid: id, seq: state.seq++, chunk });
					},
					end: (code, error) => {
						if (state.closed) return;
						state.closed = true;
						session.streams.delete(id);
						session.send({ type: "stream.end", sid: id, code, error });
					},
					onData: (listener) => state.data.push(listener),
					onEnd: (listener) => state.end.push(listener),
				};
				try {
					await this.registry.openStream(method, params, context, "direct");
				} catch (err) {
					session.streams.delete(id);
					throw err;
				}
				session.send({ type: "rpc.res", id, ok: true, result: { sid: id } });
				return;
			}
			const result = await this.registry.dispatch(method, params, "direct");
			session.send({ type: "rpc.res", id, ok: true, result });
		} catch (err) {
			const code = err instanceof RpcError ? err.code : "internal";
			const message = err instanceof Error ? err.message : String(err);
			if (!(err instanceof RpcError)) log.error("session_call_failed", { method, error: message });
			session.send({ type: "rpc.res", id, ok: false, error: { code, message } });
		}
	}

	/** The person behind the session, put where the runner records who did something; checks the API used to make. */
	private inject(session: SessionImpl, method: string, params: Record<string, unknown>): Record<string, unknown> {
		const { person } = session;
		const actor = { kind: "person" as const, name: person.name, userId: person.id };
		switch (method) {
			case "fs.write":
				return { ...params, actor };
			case "fs.transfer": {
				const given = params.actor && typeof params.actor === "object" ? (params.actor as Record<string, unknown>) : actor;
				return { ...params, actor: { ...given, userId: person.id } };
			}
			case "git.commit":
			case "history.save":
			case "history.restore":
			case "conflict.resolve":
				return { ...params, author: person.author };
			case "fs.remove":
				this.refuseKept(params);
				return params;
			case "pty.open": {
				const user = person.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
				const { boxSession: _b, github: _g, ...rest } = params;
				// `git` and `gh` in the shell act as this person with the GitHub token this runner keeps for them, if any.
				return { ...rest, github: { token: "", user: person.id }, ...(/^[a-z0-9]/.test(user) ? { user } : {}) };
			}
			default:
				return params;
		}
	}

	/** What `DELETE` from the explorer never takes: Yard's own state, the clones, and a project's directory. */
	private refuseKept(params: Record<string, unknown>): void {
		const root = params.root as { workspaceId?: string; scope?: string } | undefined;
		const path = typeof params.path === "string" ? params.path.replace(/^\/+|\/+$/g, "") : "";
		const parts = path.split("/");
		if (!path || parts.some((part) => part === "" || part === "." || part === "..")) throw new RpcError("invalid_path", `Invalid path: ${path}`);
		if (root?.scope !== "workspace" && root?.scope !== "container") return;
		if (KEPT.has(parts[0]!)) throw new RpcError("protected_path", `${path} cannot be deleted from here.`);
		// A project is a directory with its own `.yard`; a worktree inside one is a checkout with a `.git`.
		const home = root.workspaceId ? this.homeOf(root.workspaceId) : null;
		if (root.scope === "workspace" && parts.length === 1 && home && existsSync(join(home, parts[0]!, ".yard"))) throw new RpcError("protected_path", `${path} cannot be deleted from here.`);
		if (root.scope === "container" && parts.length === 1 && home) {
			const container = (params.root as { container?: string }).container ?? "";
			if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(container)) throw new RpcError("invalid_container", "invalid container");
			if (existsSync(join(home, container, parts[0]!, ".git"))) throw new RpcError("protected_path", `${path} cannot be deleted from here.`);
		}
	}
}
