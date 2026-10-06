/**
 * A private org on the full stack (private content mode): a runner with `RUNNER_PRIVATE=1` listening for browsers on
 * a local port, its address verified, the Yard GitHub App installed, private content on, and a workspace on it. And a
 * direct session client that speaks to the runner the way the web app does.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DirectSessionMessage } from "@yard/shared/protocol";
import { DocProvider } from "@yard/shared/realtime";
import * as Y from "yjs";
import type { TestRunner } from "./harness.ts";
import { ORIGIN, type Person, type TestStack, until } from "./stack.ts";

const apiSrc = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "api", "src");
const { githubInstallation } = (await import(join(apiSrc, "db", "schema", "index.ts"))) as typeof import("../../../api/src/db/schema/index.ts");

export interface PrivateOrg {
	orgId: string;
	runnerId: string;
	runner: TestRunner;
	/** The runner's own address, as browsers reach it. */
	base: string;
	wsId: string;
}

export async function bootPrivateOrg(stack: TestStack, owner: Person, env: Record<string, string> = {}): Promise<PrivateOrg> {
	const orgId = (await owner.json<{ id: string }>("/v1/orgs", { json: { name: "Vault" } })).id;
	const started = await stack.startRunner(owner, orgId, "vault-01", { RUNNER_PRIVATE: "1", RUNNER_DIRECT_LISTEN: "127.0.0.1:0", ...env });
	const base = `http://127.0.0.1:${started.test.runner.direct!.port}`;
	await owner.json(`/v1/orgs/${orgId}/runners/${started.runnerId}/direct`, { method: "PUT", json: { url: base } });
	await stack.api.deps.db.insert(githubInstallation).values({ orgId, installationId: Math.floor(Math.random() * 1e9), accountLogin: "vault" });
	await owner.json(`/v1/orgs/${orgId}/private`, { method: "PUT", json: { enabled: true } });
	const wsId = (await owner.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Vault", runnerId: started.runnerId } })).id;
	await until(async () => (await owner.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace ready");
	return { orgId, runnerId: started.runnerId, runner: started.test, base, wsId };
}

export interface SessionClient {
	ws: WebSocket;
	/** Calls a method on the runner over the session. Rejects with `{ code, message }`. */
	call<T = any>(method: string, params: unknown): Promise<T>;
	/** Opens a stream; `chunks` collects what the runner writes. */
	stream(method: string, params: unknown): Promise<{ sid: string; chunks: unknown[]; send(chunk: unknown): void; ended: () => boolean }>;
	events: { name: string; payload: any }[];
	/** Calls `listener` for every event of that name from now on. */
	listen(name: string, listener: (payload: any) => void): void;
	renew(ticket: string): void;
	closed: Promise<{ code: number; reason: string }>;
	isClosed(): boolean;
	close(): void;
}

/** A ticket for the person's direct session. */
export async function sessionTicket(person: Person, wsId: string): Promise<{ url: string; ticket: string }> {
	const res = await person.request(`/v1/workspaces/${wsId}/direct`, { json: { purpose: "session" } });
	if (!res.ok) throw new Error(`session ticket refused: ${res.status} ${await res.text()}`);
	return res.json() as never;
}

/** Opens a direct session as a browser on the web app's origin would. Rejects when the runner refuses it. */
export async function openSession(base: string, ticket: string, origin = ORIGIN): Promise<SessionClient> {
	const ws = new WebSocket(`${base.replace(/^http/, "ws")}/session`, { protocols: [`yard-ticket.${ticket}`, "yard-session"], headers: { origin } } as never);
	const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
	const streams = new Map<string, { chunks: unknown[]; ended: boolean }>();
	const events: SessionClient["events"] = [];
	const listeners: { name: string; listener: (payload: any) => void }[] = [];
	let next = 1;
	let isClosed = false;
	const closed = new Promise<{ code: number; reason: string }>((resolve) =>
		ws.addEventListener("close", (e) => {
			isClosed = true;
			for (const [, p] of pending) p.reject({ code: "closed", message: "session closed" });
			resolve({ code: e.code, reason: e.reason });
		}),
	);
	ws.addEventListener("message", (e) => {
		const frame = JSON.parse(String(e.data)) as DirectSessionMessage;
		if (frame.type === "rpc.res") {
			const p = pending.get(frame.id);
			pending.delete(frame.id);
			if (frame.ok) p?.resolve(frame.result);
			else p?.reject(frame.error);
		} else if (frame.type === "stream.data") streams.get(frame.sid)?.chunks.push(frame.chunk);
		else if (frame.type === "stream.end") {
			const s = streams.get(frame.sid);
			if (s) s.ended = true;
		} else if (frame.type === "event") {
			events.push({ name: frame.name, payload: frame.payload });
			for (const l of listeners) if (l.name === frame.name) l.listener(frame.payload);
		}
	});
	await new Promise<void>((resolve, reject) => {
		ws.addEventListener("open", () => resolve());
		ws.addEventListener("error", () => reject(new Error("session refused")));
		ws.addEventListener("close", () => reject(new Error("session refused")));
	});
	const send = (frame: unknown) => ws.send(JSON.stringify(frame));
	const client: SessionClient = {
		ws,
		events,
		call(method, params) {
			const id = `c${next++}`;
			return new Promise((resolve, reject) => {
				pending.set(id, { resolve: resolve as never, reject });
				send({ type: "rpc.req", id, method, params });
			});
		},
		async stream(method, params) {
			const id = `s${next++}`;
			const state = { chunks: [] as unknown[], ended: false };
			streams.set(id, state);
			await new Promise((resolve, reject) => {
				pending.set(id, { resolve, reject });
				send({ type: "rpc.req", id, method, params });
			});
			return { sid: id, chunks: state.chunks, send: (chunk) => send({ type: "stream.data", sid: id, seq: 0, chunk }), ended: () => state.ended };
		},
		listen: (name, listener) => void listeners.push({ name, listener }),
		renew: (ticket) => send({ type: "renew", ticket }),
		closed,
		isClosed: () => isClosed,
		close: () => ws.close(),
	};
	return client;
}

/**
 * A live document over a session, as the web app keeps one (`apps/web/src/lib/realtime/direct-docs.ts`): the shared
 * `DocProvider` on a transport that joins the runner's room and sends frames as session calls.
 */
export async function liveDoc(session: SessionClient, workspaceId: string, docId: string): Promise<{ doc: Y.Doc; provider: DocProvider }> {
	const handlers = new Set<{ onBinary: (kind: number, payload: Uint8Array) => void; onReady: () => void; onError?: (code: string) => void }>();
	session.listen("doc.frame", (frame: { docId: string; kind: number; payload: string }) => {
		if (frame.docId !== docId) return;
		for (const h of handlers) h.onBinary(frame.kind, new Uint8Array(Buffer.from(frame.payload, "base64")));
	});
	const transport = {
		subscribeDoc(_id: string, h: (typeof handlers extends Set<infer T> ? T : never)) {
			handlers.add(h);
			void session.call("doc.join", { workspaceId, docId }).then(
				() => h.onReady(),
				(err: { code?: string }) => h.onError?.(err.code ?? "unavailable"),
			);
			return () => handlers.delete(h);
		},
		sendBinary(kind: number, _id: string, payload: Uint8Array) {
			void session.call("doc.send", { workspaceId, docId, kind, payload: Buffer.from(payload).toString("base64") }).catch(() => {});
		},
	};
	const doc = new Y.Doc();
	const provider = new DocProvider(transport as never, docId, doc);
	await provider.whenSynced();
	return { doc, provider };
}

/**
 * The tables (and the first matching row) where any of `needles` appears, searching every table of the API's database
 * as text. Empty when none of them was stored.
 */
export async function storedAnywhere(stack: TestStack, needles: string[]): Promise<{ table: string; needle: string; row: string }[]> {
	// The test stack's database is PGlite: its client takes plain SQL.
	const client = (stack.api.deps.db as unknown as { $client: { query(q: string): Promise<{ rows: Record<string, unknown>[] }> } }).$client;
	const rowsOf = async (q: string) => (await client.query(q)).rows;
	const tables = await rowsOf("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'");
	const found: { table: string; needle: string; row: string }[] = [];
	for (const { name } of tables) {
		for (const { row } of await rowsOf(`SELECT t::text AS row FROM "${String(name).replace(/"/g, "")}" t`)) {
			const text = String(row);
			for (const needle of needles) if (text.includes(needle)) found.push({ table: String(name), needle, row: text.slice(0, 300) });
		}
	}
	return found;
}
