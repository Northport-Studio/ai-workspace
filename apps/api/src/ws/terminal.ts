import { PtyClientChunk } from "@yard/shared/protocol";
import { canEditWorkspace } from "@yard/shared";
import { resolveSessionToken, sessionTokenFromCookieHeader } from "../auth/session.ts";
import type { AppDeps } from "../deps.ts";
import { BOX_SESSION_TTL } from "../lib/box-session.ts";
import type { RunnerStreamHandle } from "../lib/link-registry.ts";
import { loginPtyId } from "../lib/terminals.ts";
import { requestedBy } from "../lib/requested-by.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";
import { type ApiKeyAuth, keyAuth, keyRefusal, resolveApiKey } from "../lib/api-keys.ts";
import { apiKey } from "../db/schema/index.ts";
import { eq } from "drizzle-orm";
import { bearerKey } from "../middleware/auth.ts";
import { isAllowedOrigin } from "../middleware/origin-guard.ts";
import { pathMatcher, type WsRoute } from "./router.ts";

/** How often open terminals are checked again without an event (`onAccess`). */
const TERMINAL_RECHECK_MS = 60_000;

interface TerminalData {
	terminalId: string;
	workspaceId: string;
	container: string | null;
	/** Where a new shell starts, under the box's working folder. */
	cwd?: string;
	appInstanceId?: string;
	/** A sign-in's CLI: its id on the runner (`login-<loginId>`). No shell, no token, no `yard` session. */
	login?: string;
	/** A chat's agent CLI: its id on the runner (`agent-<chatId>`). No shell, no token, no `yard` session of the socket's own. */
	agent?: string;
	runnerId: string;
	orgId: string;
	/** Who opened the terminal: the shell reaches GitHub as them. */
	openedBy: string;
	/** Who is attached on this socket. */
	userId: string;
	/** Their name, for the runner's owner when local control asks them (`requestedBy`). */
	userName?: string;
	/** The API key this socket attached with (`yard workspace shell`): the access hook checks with it again. */
	apiKeyId?: string;
	/** Anyone but the opener only watches: no input, no token, no `yard` session, and no new shell. */
	viewOnly: boolean;
	user?: string;
	host?: string;
	/** For the `yard` command in the shell: the person who opened the terminal, in its workspace and project. */
	boxSession: string;
	cols: number;
	rows: number;
	stream: RunnerStreamHandle | null;
	closed: boolean;
}

const clamp = (value: number, fallback: number) => (Number.isFinite(value) && value >= 2 && value <= 1000 ? Math.floor(value) : fallback);

/**
 * `GET /ws/terminals/:id` — bridges a browser terminal to the PTY on the
 * runner. The shell keeps running when the socket closes, so a reload
 * reattaches to the same session with its recent output replayed.
 */
export function terminalRoute(deps: AppDeps): WsRoute<TerminalData> {
	const sockets = new Map<string, Set<{ socket: { close(code: number, reason: string): void }; userId: string; apiKeyId?: string }>>();
	deps.terminalClosed.push((record) => {
		for (const { socket } of sockets.get(record.id) ?? []) socket.close(1000, "closed");
		// A sign-in's CLI ends with its attempt, on the runner's side; an agent's with its chat's session (`ChatEngine`).
		if (record.login || record.agent) return;
		if (deps.links.isOnline(record.runnerId)) {
			void deps.links
				.openStream(record.runnerId, "pty.open", { workspaceId: record.workspaceId, container: record.container ?? undefined, terminalId: record.id, cols: 80, rows: 24, appInstanceId: record.appInstanceId, requestedBy: { userId: record.userId, name: "" } })
				.then((stream) => {
					stream.write({ type: "close" });
					stream.close();
				})
				.catch(() => {});
		}
	});

	/** Ends a terminal: forgets it, closes every socket on it and its shell on the runner. */
	const closeTerminal = (id: string) => {
		const record = deps.terminals.get(id);
		if (!record) return;
		deps.terminals.remove(id);
		for (const fn of deps.terminalClosed) fn(record);
	};

	/**
	 * Someone's access changed: the terminals they opened end when they can no longer edit that workspace, and the
	 * sockets they watch other terminals on close. Called from the access-change event (`hub.ts`).
	 */
	const onAccess = async ({ userId, workspaceId, sessions }: { userId?: string; workspaceId?: string; sessions?: boolean }) => {
		/** A key as it is now: null once revoked or expired. A terminal opened with one ends with it. */
		const keyNow = async (id: string): Promise<ApiKeyAuth | null> => {
			const [row] = await deps.db.select().from(apiKey).where(eq(apiKey.id, id));
			if (!row || (row.revokedAt && row.revokedAt <= new Date()) || (row.expiresAt && row.expiresAt < new Date())) return null;
			return keyAuth(row);
		};
		/** Whether `who` may still edit `ws`, through the key the terminal or socket was opened with, when there was one. */
		const mayEdit = async (who: string, ws: string, keyId?: string) => {
			const key = keyId ? await keyNow(keyId) : undefined;
			if (key === null) return false;
			const access = await workspaceAccess(deps.db, who, ws, key);
			return !!access && canEditWorkspace(access.role);
		};
		const records = userId ? deps.terminals.openedBy(userId) : workspaceId ? deps.terminals.forWorkspace(workspaceId) : [];
		// A sign-in's terminal is not in a workspace: no role reaches it, only its person's own sessions ending does.
		for (const record of records) if (!record.login && !(await mayEdit(record.userId, record.workspaceId, record.apiKeyId))) closeTerminal(record.id);
		for (const [terminalId, set] of sockets) {
			const record = deps.terminals.get(terminalId);
			if (!record || (workspaceId && !userId && record.workspaceId !== workspaceId)) continue;
			for (const entry of set) {
				if (userId && entry.userId !== userId) continue;
				// Their sessions were ended: a shell attached with one of them goes too (reattaching needs a live one).
				if (sessions || (!record.login && !(await mayEdit(entry.userId, record.workspaceId, entry.apiKeyId)))) entry.socket.close(4403, "access_revoked");
			}
		}
	};
	deps.terminalAccessChanged.push(onAccess);
	// What changes with no event (an API key that runs out) is caught within a
	// minute: every open terminal's workspace is checked again.
	const sweep = setInterval(() => {
		const workspaces = new Set(deps.terminals.all().filter((t) => !t.login).map((t) => t.workspaceId));
		for (const workspaceId of workspaces) void onAccess({ workspaceId }).catch(() => {});
	}, TERMINAL_RECHECK_MS);
	sweep.unref?.();

	return {
		name: "terminal",
		match: pathMatcher("/ws/terminals/:id"),

		async upgrade(req, params) {
			// The yard CLI (`yard workspace shell`) brings an API key instead of a cookie: it is no browser, so there
			// is no origin to check, and the key must be allowed to write (a shell changes things).
			const key = sessionTokenFromCookieHeader(req.headers.get("cookie")) ? undefined : bearerKey(req.headers.get("authorization"));
			let auth: { user: { id: string }; apiKey?: ApiKeyAuth } | null = null;
			if (key) {
				const found = await resolveApiKey(deps.db, key);
				if (!found) return new Response("unauthorized", { status: 401 });
				const apiKey = keyAuth(found.key);
				if (keyRefusal(apiKey, false, "POST", "/ws/terminals") || !apiKey.scopes.includes("write")) return new Response("this key may not open a shell", { status: 403 });
				auth = { user: found.user, apiKey };
			} else {
				if (!isAllowedOrigin(deps.env, req.headers.get("origin"))) return new Response("bad origin", { status: 403 });
				auth = await resolveSessionToken(deps.db, sessionTokenFromCookieHeader(req.headers.get("cookie")));
			}
			if (!auth) return new Response("unauthorized", { status: 401 });
			const record = deps.terminals.get(params.id!);
			if (!record) return new Response("not found", { status: 404 });
			const url = new URL(req.url);
			if (record.login) {
				// A sign-in's CLI: authorised by the attempt's person, not by a workspace role (the sign-in sandbox is no
				// workspace). Never with an API key (signing in is on its deny-list), and only while the attempt runs.
				if (auth.apiKey || auth.user.id !== record.userId || !deps.agents.loginTerminalLive(record)) return new Response("not found", { status: 404 });
				return {
					terminalId: record.id,
					workspaceId: record.workspaceId,
					container: null,
					login: loginPtyId(record.login.loginId),
					runnerId: record.runnerId,
					orgId: "",
					openedBy: record.userId,
					userId: auth.user.id,
					viewOnly: false,
					boxSession: "",
					cols: clamp(Number(url.searchParams.get("cols")), 80),
					rows: clamp(Number(url.searchParams.get("rows")), 24),
					stream: null,
					closed: false,
				};
			}
			// A chat's agent CLI holds its owner's agent credentials: never reached with an API key.
			if (record.agent && auth.apiKey) return new Response("not found", { status: 404 });
			// A terminal is a shell in the workspace: viewers do not get one.
			const access = await workspaceAccess(deps.db, auth.user.id, record.workspaceId, auth.apiKey);
			if (!access || !canEditWorkspace(access.role)) return new Response("not found", { status: 404 });
			// Only the opener types in a terminal and only they get its GitHub token; other editors may watch a shared one.
			const opener = auth.user.id === record.userId;
			if (!opener && !record.shared) return new Response("not found", { status: 404 });
			// The shell acts for its opener: one who can no longer edit the workspace ends it, whoever attaches.
			if (!opener) {
				const openerAccess = await workspaceAccess(deps.db, record.userId, record.workspaceId);
				if (!openerAccess || !canEditWorkspace(openerAccess.role)) {
					closeTerminal(record.id);
					return new Response("not found", { status: 404 });
				}
			}
			return {
				terminalId: record.id,
				workspaceId: record.workspaceId,
				container: record.container,
				cwd: record.cwd,
				appInstanceId: record.appInstanceId,
				agent: record.agent?.ptyId,
				runnerId: record.runnerId,
				orgId: access.workspace.orgId,
				openedBy: record.userId,
				userId: auth.user.id,
				userName: (await requestedBy(deps.db, auth.user.id)).name,
				apiKeyId: auth.apiKey?.id,
				viewOnly: !opener,
				user: record.user,
				host: record.host,
				boxSession: record.appInstanceId || record.agent || !opener ? "" : deps.boxSessions.issue({ userId: record.userId, workspaceId: record.workspaceId, container: record.container, kind: "terminal", ref: record.id, ttlMs: BOX_SESSION_TTL.terminal }),
				cols: clamp(Number(url.searchParams.get("cols")), 80),
				rows: clamp(Number(url.searchParams.get("rows")), 24),
				stream: null,
				closed: false,
			};
		},

		async open(ws, data) {
			let set = sockets.get(data.terminalId);
			if (!set) sockets.set(data.terminalId, (set = new Set()));
			set.add({ socket: ws, userId: data.userId, apiKeyId: data.apiKeyId });
			try {
				// `git` and `gh` in the shell read the mounted repositories with the installation's token, never the
				// opener's own: every process of the workspace shares one uid and could read it. Pushing goes through Yard
				// (`yard git push`). A shell that is already running keeps what it started with; a watcher mints nothing.
				const shell = !(data.appInstanceId || data.viewOnly || data.login || data.agent);
				const github = shell ? await deps.repos.terminalGithub(data.orgId, data.workspaceId).catch(() => undefined) : undefined;
				const record = deps.terminals.get(data.terminalId);
				if (shell && record && !record.told) {
					record.told = true;
					ws.send(JSON.stringify({ type: "system", message: "GitHub in this shell can only read. Push with yard git push, or from Yard; open pull requests from Yard." }));
				}
				if (data.viewOnly) ws.send(JSON.stringify({ type: "system", message: data.agent ? "You are watching this agent's terminal. Only the chat's owner can type in it." : "You are watching this terminal. Only the person who opened it can type in it." }));
				const stream = data.login
					? // The runner attaches to the sign-in's CLI by this id and never starts a shell for it.
						await deps.links.openStream(data.runnerId, "pty.open", { workspaceId: data.workspaceId, terminalId: data.login, cols: data.cols, rows: data.rows })
					: data.agent
						? // The agent's CLI, by its id on the runner: attached to, never started here. Watchers only read it.
							await deps.links.openStream(data.runnerId, "pty.open", { workspaceId: data.workspaceId, container: data.container ?? undefined, terminalId: data.agent, cols: data.cols, rows: data.rows, ...(data.viewOnly ? { watch: true } : {}), requestedBy: { userId: data.userId, name: data.userName ?? "" } })
						: await deps.links.openStream(data.runnerId, "pty.open", {
							github,
							...(data.viewOnly ? { watch: true } : {}),
							workspaceId: data.workspaceId,
							container: data.container ?? undefined,
							terminalId: data.terminalId,
							cols: data.cols,
							rows: data.rows,
							user: data.user,
							host: data.host,
							boxSession: data.appInstanceId ? undefined : data.boxSession,
							// The shell runs as the opener's own uid in the box (a hosted app's container has none).
							member: data.appInstanceId ? undefined : data.openedBy,
							cwd: data.appInstanceId ? undefined : data.cwd,
							appInstanceId: data.appInstanceId,
							requestedBy: { userId: data.userId, name: data.userName ?? "" },
						});
				if (data.closed) return stream.close();
				data.stream = stream;
				stream.onData((chunk) => void ws.send(JSON.stringify(chunk)));
				stream.onEnd((info) => {
					data.stream = null;
					if (info.error === "runner_offline") ws.close(1011, "runner_offline");
					else {
						deps.terminals.remove(data.terminalId);
						ws.close(1000, "process_exited");
					}
				});
			} catch (err) {
				ws.send(JSON.stringify({ type: "system", message: err instanceof Error ? err.message : "Could not start the terminal." }));
				ws.close(1011, (err as { code?: string }).code ?? "error");
			}
		},

		message(_ws, data, raw) {
			// What a watcher sends (keys, a resize, a close) never reaches the shell.
			if (typeof raw !== "string" || !data.stream || data.viewOnly) return;
			let parsed: ReturnType<typeof PtyClientChunk.safeParse>;
			try {
				parsed = PtyClientChunk.safeParse(JSON.parse(raw));
			} catch {
				return;
			}
			if (parsed.success) data.stream.write(parsed.data);
		},

		close(ws, data) {
			data.closed = true;
			const set = sockets.get(data.terminalId);
			for (const entry of set ?? []) if (entry.socket === ws) set!.delete(entry);
			// Closing the stream detaches this viewer; the shell stays for the next attach.
			data.stream?.close();
		},
	};
}
