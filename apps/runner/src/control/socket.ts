/**
 * The local control socket: how the desktop app (and `yard runner config set control`) talk to the running runner on
 * this machine. It is the only way to answer an approval, pause, or change the control level; the API's link has no
 * method for any of it.
 *
 * Unix: `<dataDir>/control.sock`, mode 0600. Windows: a named pipe. On both, every request carries the key from
 * `<dataDir>/control.key` (0600, new at every start), so only the account that can read the data directory gets an
 * answer, whatever the pipe's default ACL lets connect.
 *
 * One JSON object per line each way: `{ id, key, op, ...args }` → `{ id, ok, result? , error? }`.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { join } from "node:path";
import { RemoteRunChoice } from "@yard/shared";
import { ControlLevel, RequestedBy } from "@yard/shared/protocol";
import { z } from "zod";
import { writeFileAtomic } from "../persist.ts";
import type { LocalControl } from "./local-control.ts";

export const controlKeyPath = (dataDir: string) => join(dataDir, "control.key");

/** Where the socket listens: a file next to the data, or a pipe named after the data directory on Windows. */
export function controlSocketPath(dataDir: string, platform: NodeJS.Platform = process.platform): string {
	if (platform !== "win32") return join(dataDir, "control.sock");
	const slug = Buffer.from(dataDir.toLowerCase()).toString("base64url").slice(-40);
	return `\\\\.\\pipe\\yard-control-${slug}`;
}

/** What the socket reports under `status`, gathered by whoever runs it (the CLI's `start`). */
export type StatusProvider = () => Promise<object> | object;

const Request = z.discriminatedUnion("op", [
	z.object({ op: z.literal("status") }),
	z.object({ op: z.literal("control") }),
	z.object({ op: z.literal("activity"), limit: z.number().int().min(1).max(2000).optional(), method: z.string().max(64).optional(), workspaceId: z.string().max(64).optional() }),
	z.object({ op: z.literal("approvals") }),
	/** `choice`: the answer to a remote run's prompt (`approve` is then ignored). */
	z.object({ op: z.literal("answer"), approvalId: z.string().max(64), approve: z.boolean(), remember: z.boolean().optional(), choice: RemoteRunChoice.optional() }),
	z.object({ op: z.literal("level"), level: ControlLevel }),
	z.object({ op: z.literal("pause") }),
	z.object({ op: z.literal("resume") }),
	z.object({ op: z.literal("allow"), workspaceId: z.string().min(1).max(64) }),
	z.object({ op: z.literal("block"), workspaceId: z.string().min(1).max(64) }),
	z.object({ op: z.literal("owner"), owner: RequestedBy.nullable() }),
	/** Installs the newest build now, with automatic updates off (the desktop app's "Update now"). */
	z.object({ op: z.literal("update-now") }),
]);
export type ControlRequest = z.infer<typeof Request>;

/** Answers one request. Separate from the socket so every operation is tested without one. */
export async function handleControl(control: LocalControl, req: ControlRequest, status: StatusProvider, updateNow?: () => Promise<unknown>): Promise<unknown> {
	switch (req.op) {
		case "status":
			return { ...(await status()), control: control.state(), pending: control.pending().length };
		case "control":
			return control.details();
		case "activity":
			return { entries: control.activity.read(req) };
		case "approvals":
			return { pending: control.pending() };
		case "answer":
			if (req.choice) {
				if (!control.answerRemote(req.approvalId, req.choice)) throw new Error("no such approval (it was answered or timed out)");
				return { ok: true };
			}
			if (!control.answer(req.approvalId, req.approve, req.remember ?? true)) throw new Error("no such approval (it was answered or timed out)");
			return { ok: true };
		case "level":
			control.setLevel(req.level);
			return control.state();
		case "pause":
			control.setPaused(true);
			return control.state();
		case "resume":
			control.setPaused(false);
			return control.state();
		case "allow":
			control.allow(req.workspaceId);
			return { ok: true };
		case "block":
			control.block(req.workspaceId);
			return { ok: true };
		case "owner":
			control.setOwner(req.owner);
			return { ok: true };
		case "update-now":
			if (!updateNow) throw new Error("Yard on this computer does not update from here");
			return updateNow();
	}
}

function keyMatches(given: unknown, key: Buffer): boolean {
	if (typeof given !== "string") return false;
	const g = Buffer.from(given, "utf8");
	return g.length === key.length && timingSafeEqual(g, key);
}

export class ControlSocket {
	private server: Server | null = null;
	private key: Buffer;
	readonly path: string;
	/** Set by the runner's `start`: the `update-now` operation. */
	onUpdateNow: (() => Promise<unknown>) | null = null;

	constructor(
		private readonly dataDir: string,
		private readonly control: LocalControl,
		private readonly status: StatusProvider,
		platform: NodeJS.Platform = process.platform,
	) {
		this.path = controlSocketPath(dataDir, platform);
		this.key = Buffer.from(randomBytes(32).toString("hex"), "utf8");
	}

	async listen(): Promise<void> {
		writeFileAtomic(controlKeyPath(this.dataDir), this.key.toString("utf8"), 0o600);
		if (process.platform !== "win32" && existsSync(this.path)) rmSync(this.path, { force: true });
		const server = createServer((socket) => this.serve(socket));
		// The socket file is made owner-only as it is created, not a moment after.
		const umask = process.platform !== "win32" ? process.umask(0o077) : null;
		try {
			await new Promise<void>((resolve, reject) => {
				server.once("error", reject);
				server.listen(this.path, () => resolve());
			});
		} finally {
			if (umask !== null) process.umask(umask);
		}
		if (process.platform !== "win32") chmodSync(this.path, 0o600);
		this.server = server;
	}

	private serve(socket: Socket): void {
		let buffered = "";
		socket.setEncoding("utf8");
		socket.on("error", () => socket.destroy());
		socket.on("data", (chunk: string) => {
			buffered += chunk;
			if (buffered.length > 64 * 1024) return socket.destroy();
			let nl = buffered.indexOf("\n");
			while (nl >= 0) {
				const line = buffered.slice(0, nl);
				buffered = buffered.slice(nl + 1);
				void this.answer(socket, line);
				nl = buffered.indexOf("\n");
			}
		});
	}

	private async answer(socket: Socket, line: string): Promise<void> {
		let id: unknown = null;
		const reply = (body: Record<string, unknown>) => {
			if (!socket.destroyed) socket.write(`${JSON.stringify({ id, ...body })}\n`);
		};
		try {
			const raw = JSON.parse(line) as { id?: unknown; key?: unknown };
			id = raw.id ?? null;
			if (!keyMatches(raw.key, this.key)) {
				reply({ ok: false, error: "forbidden" });
				return void socket.end();
			}
			const req = Request.safeParse(raw);
			if (!req.success) return reply({ ok: false, error: req.error.issues[0]?.message ?? "invalid request" });
			reply({ ok: true, result: await handleControl(this.control, req.data, this.status, this.onUpdateNow ?? undefined) });
		} catch (err) {
			reply({ ok: false, error: err instanceof Error ? err.message : String(err) });
		}
	}

	close(): void {
		this.server?.close();
		this.server = null;
		if (process.platform !== "win32") rmSync(this.path, { force: true });
		rmSync(controlKeyPath(this.dataDir), { force: true });
	}
}

/** A client for the CLI and tests: one request, its answer. Null when no runner listens on this data directory. */
export async function controlRequest(dataDir: string, req: ControlRequest, timeoutMs = 5000): Promise<{ ok: boolean; result?: unknown; error?: string } | null> {
	let key: string;
	try {
		key = readFileSync(controlKeyPath(dataDir), "utf8").trim();
	} catch {
		return null;
	}
	const { connect } = await import("node:net");
	return new Promise((resolve) => {
		const socket = connect(controlSocketPath(dataDir));
		let buffered = "";
		const done = (value: { ok: boolean; result?: unknown; error?: string } | null) => {
			clearTimeout(timer);
			socket.destroy();
			resolve(value);
		};
		const timer = setTimeout(() => done(null), timeoutMs);
		socket.setEncoding("utf8");
		socket.on("error", () => done(null));
		socket.on("connect", () => socket.write(`${JSON.stringify({ id: 1, key, ...req })}\n`));
		socket.on("data", (chunk: string) => {
			buffered += chunk;
			const nl = buffered.indexOf("\n");
			if (nl < 0) return;
			try {
				done(JSON.parse(buffered.slice(0, nl)));
			} catch {
				done(null);
			}
		});
	});
}
