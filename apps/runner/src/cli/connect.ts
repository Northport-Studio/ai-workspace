/**
 * `yard connect` (also `yard login`, `yard runner connect`, and Yard for desktop's "Connect this computer"): the
 * machine's side of the connect flow (apps/api/src/v1/runner-connect.ts). It asks the API for a code and a link, waits
 * while the person confirms in the browser and chooses what the machine may do, and gets the CLI's API key and one
 * setup token per runner it now is. Nothing is copied by hand. `cli.ts` keeps the key (as `yard login --with-key`
 * does), enrols the first runner (`up`) and adds the others as organizations (`addOrg`).
 */
import { existsSync, readFileSync } from "node:fs";
import { cpus, hostname, totalmem } from "node:os";
import { join } from "node:path";
import { createApiClient, unwrap } from "@yard/shared/client";
import { PRIMARY_ORG } from "../layout.ts";
import type { RunnerConnectRegistration } from "@yard/shared/contract";
import type { Connection } from "@yard/shared/desktop";
import { writeFileAtomic } from "../persist.ts";
import { RUNNER_VERSION } from "../version.ts";

export type Registration = RunnerConnectRegistration;

const CONNECTIONS_FILE = "connections.json";

export function loadConnections(dataDir: string): Connection[] {
	const file = join(dataDir, CONNECTIONS_FILE);
	if (!existsSync(file)) return [];
	try {
		const parsed = JSON.parse(readFileSync(file, "utf8")) as Connection[];
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

/** Adds (or replaces, by runner id or by where it is kept here) what was connected; tokens never go into this file. */
export function saveConnections(dataDir: string, added: Connection[]): void {
	const kept = loadConnections(dataDir).filter((c) => !added.some((a) => a.runnerId === c.runnerId || a.local === c.local));
	writeFileAtomic(join(dataDir, CONNECTIONS_FILE), `${JSON.stringify([...kept, ...added], null, 2)}\n`, 0o600);
}

export function forgetConnection(dataDir: string, local: string): void {
	const left = loadConnections(dataDir).filter((c) => c.local !== local);
	writeFileAtomic(join(dataDir, CONNECTIONS_FILE), `${JSON.stringify(left, null, 2)}\n`, 0o600);
}

/** What this computer serves already: what `yard connect` saved, the orgs it lists, and whether it runs a primary runner. */
interface ServedHere {
	connections?: Connection[];
	orgs?: string[];
	primary?: boolean;
}

/**
 * The namespace a runner gets on this machine. An organization's: its org id, which `add-org` accepts. The personal
 * runner has no org id, and `yard connect` makes a new one every time: it takes the place of the personal runner that
 * is here already (the namespace a saved personal connection names, or the primary), so connecting again does not add
 * another `rnr_…` org. Only a computer that serves no personal runner yet gets a namespace named after the runner.
 */
export function localIdFor(r: Pick<Registration, "orgId" | "runnerId">, here: ServedHere = {}): string {
	if (r.orgId) return r.orgId;
	const orgs = here.orgs ?? [];
	const served = (local: string) => (local === PRIMARY_ORG ? !!here.primary : orgs.includes(local));
	const saved = (here.connections ?? []).filter((c) => c.scope === "personal" && served(c.local)).at(-1);
	// Machines that piled up before: the personal runner's namespaces are the only ones named `rnr_…`.
	return saved?.local ?? orgs.find((id) => id.startsWith("rnr_")) ?? r.runnerId;
}

export function thisMachine(mode: "docker" | "direct") {
	return {
		hostname: (hostname() || "this computer").slice(0, 120),
		os: process.platform === "darwin" || process.platform === "win32" ? process.platform : ("linux" as const),
		arch: process.arch,
		mode,
		cpus: cpus().length,
		memBytes: totalmem(),
		version: RUNNER_VERSION,
	};
}

export interface ConnectHooks {
	/** The code and the link, as soon as there are: shown, and opened in a browser when there is one. */
	onCode(code: string, verifyUrl: string, expiresAt: string): void;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
}

/** `key`: the CLI's API key, only for purpose `connect`. `registrations` may be empty then (the terminal only). */
export type ConnectResult = { ok: true; registrations: Registration[]; key?: string; keyId?: string } | { ok: false; reason: string };

/**
 * Starts a connection and waits for the browser: until it is confirmed, refused, or expires. `connect`: the CLI key
 * and, when the person chose it, runners; `setup` / `add`: runners only (what `yard runner connect` asked for before).
 */
export async function connectRunner(apiUrl: string, mode: "docker" | "direct", purpose: "connect" | "setup" | "add", hooks: ConnectHooks): Promise<ConnectResult> {
	const client = createApiClient({ baseUrl: apiUrl });
	const sleep = hooks.sleep ?? ((ms: number) => Bun.sleep(ms));
	const now = hooks.now ?? Date.now;
	const body = { machine: thisMachine(mode), purpose };
	const started = await unwrap(purpose === "connect" ? client.POST("/v1/connect/start", { body }) : client.POST("/v1/runners/connect/start", { body }));
	hooks.onCode(started.code, started.verifyUrl, started.expiresAt);
	const until = Date.parse(started.expiresAt);
	const poll = { body: { deviceToken: started.deviceToken } };
	while (now() < until) {
		await sleep(Math.max(1, started.interval) * 1000);
		const answer = await unwrap(purpose === "connect" ? client.POST("/v1/connect/poll", poll) : client.POST("/v1/runners/connect/poll", poll)).catch(() => null);
		if (!answer || answer.status === "pending") continue;
		if (answer.status === "approved" && purpose === "connect" && (answer.key || answer.registrations?.length))
			return { ok: true, registrations: answer.registrations ?? [], ...(answer.key ? { key: answer.key, keyId: answer.keyId } : {}) };
		if (answer.status === "approved" && answer.registrations?.length) return { ok: true, registrations: answer.registrations };
		if (answer.status === "denied") return { ok: false, reason: "the connection was refused in the browser" };
		return { ok: false, reason: "the connection expired before it was confirmed" };
	}
	return { ok: false, reason: "the connection expired before it was confirmed (15 minutes)" };
}
