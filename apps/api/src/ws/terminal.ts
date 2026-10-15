import { PtyClientChunk } from "@yard/shared/protocol";
import { canEditWorkspace } from "@yard/shared";
import { resolveSessionToken, sessionTokenFromCookieHeader } from "../auth/session.ts";
import type { AppDeps } from "../deps.ts";
import { BOX_SESSION_TTL } from "../lib/box-session.ts";
import type { RunnerStreamHandle } from "../lib/link-registry.ts";
import { workspaceAccess } from "../lib/workspace-scope.ts";
import { type ApiKeyAuth, keyAuth, keyRefusal, resolveApiKey } from "../lib/api-keys.ts";
import { bearerKey } from "../middleware/auth.ts";
import { isAllowedOrigin } from "../middleware/origin-guard.ts";
import { pathMatcher, type WsRoute } from "./router.ts";

interface TerminalData {
	terminalId: string;
	workspaceId: string;
	container: string | null;
	appInstanceId?: string;
	runnerId: string;
	orgId: string;
	/** Who opened the terminal: the shell reaches GitHub as them. */
	openedBy: string;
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
	const sockets = new Map<string, Set<{ close(code: number, reason: string): void }>>();
	deps.terminalClosed.push((record) => {
		for (const ws of sockets.get(record.id) ?? []) ws.close(1000, "closed");
		if (deps.links.isOnline(record.runnerId)) {
			void deps.links
				.openStream(record.runnerId, "pty.open", { workspaceId: record.workspaceId, container: record.container ?? undefined, terminalId: record.id, cols: 80, rows: 24, appInstanceId: record.appInstanceId })
				.then((stream) => {
					stream.write({ type: "close" });
					stream.close();
				})
				.catch(() => {});
		}
	});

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
			// A terminal is a shell in the workspace: viewers do not get one.
			const access = await workspaceAccess(deps.db, auth.user.id, record.workspaceId, auth.apiKey);
			if (!access || !canEditWorkspace(access.role)) return new Response("not found", { status: 404 });
			const url = new URL(req.url);
			return {
				terminalId: record.id,
				workspaceId: record.workspaceId,
				container: record.container,
				appInstanceId: record.appInstanceId,
				runnerId: record.runnerId,
				orgId: access.workspace.orgId,
				openedBy: record.userId,
				user: record.user,
				host: record.host,
				boxSession: record.appInstanceId ? "" : deps.boxSessions.issue({ userId: record.userId, workspaceId: record.workspaceId, container: record.container, kind: "terminal", ref: record.id, ttlMs: BOX_SESSION_TTL.terminal }),
				cols: clamp(Number(url.searchParams.get("cols")), 80),
				rows: clamp(Number(url.searchParams.get("rows")), 24),
				stream: null,
				closed: false,
			};
		},

		async open(ws, data) {
			let set = sockets.get(data.terminalId);
			if (!set) sockets.set(data.terminalId, (set = new Set()));
			set.add(ws);
			try {
				// `git` and `gh` in the shell reach GitHub as the person who opened the terminal (a shell that is
				// already running keeps what it started with).
				const github = data.appInstanceId ? undefined : await deps.repos.terminalGithub(data.orgId, data.openedBy, data.workspaceId).catch(() => undefined);
				const stream = await deps.links.openStream(data.runnerId, "pty.open", {
					github,
					workspaceId: data.workspaceId,
					container: data.container ?? undefined,
					terminalId: data.terminalId,
					cols: data.cols,
					rows: data.rows,
					user: data.user,
					host: data.host,
					boxSession: data.appInstanceId ? undefined : data.boxSession,
					appInstanceId: data.appInstanceId,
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
			if (typeof raw !== "string" || !data.stream) return;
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
			sockets.get(data.terminalId)?.delete(ws);
			// Closing the stream detaches this viewer; the shell stays for the next attach.
			data.stream?.close();
		},
	};
}
