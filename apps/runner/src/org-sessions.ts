/**
 * Several orgs in one runner process. The first org's `Runner` is the process's own; every org added with
 * `yard runner add-org` gets a `Runner` of its own as well (an org session): its token and link, its vault, its
 * directory under `orgs/<id>`, its posix accounts, boxes and hosted apps, its quota ledger and its Docker labels.
 * What is shared is the machine: the Docker daemon, and one proxy container on one listen address, which the
 * sessions' hosting reach through `SharedProxy` (routes and forward-auth are namespaced per org there).
 *
 * `sync()` makes the open sessions match the saved org list, so `add-org` and `remove-org` reach a running service
 * without a restart. A session refused for good is saved as `failed` on its entry and not opened again until its
 * token or its directory's owner changes (`add-org` again, or `adopt-data-dir --org`), so it never loops.
 */
import { mkdirSync } from "node:fs";
import { LinkCloseCode } from "@yard/shared/protocol";
import { join } from "node:path";
import type { RunnerConfig } from "./config.ts";
import { log } from "./log.ts";
import { PRIMARY_ORG } from "./layout.ts";
import { readOwner } from "./data-dir-owner.ts";
import { listOrgs, orgNamespace, type OrgEntry } from "./orgs.ts";
import { loadPersistedConfig, tokenHash, updatePersistedConfig } from "./persist.ts";
import { Runner, type RunnerOptions } from "./runner.ts";
import { SharedProxy } from "./hosting/shared-proxy.ts";

export { PRIMARY_ORG };
/** The config of a session for another org. Shared things (docker, limits, hosting's machine-local settings) are the first org's. */
export function sessionConfig(base: RunnerConfig, entry: OrgEntry, listen?: string): RunnerConfig {
	const ns = orgNamespace(base.dataDir, entry.id);
	return {
		...base,
		orgId: entry.id,
		orgDir: ns.dir,
		secondary: true,
		homeRoot: join(ns.dir, "home"),
		token: entry.token,
		tokenFromEnv: false,
		quota: entry.quota ?? base.quota,
		// One process listens once: no second direct server.
		directListen: null,
		directCert: null,
		directKey: null,
		hosting: listen ? { ...base.hosting, listen, listenFrom: "env" } : base.hosting,
	};
}

export interface OrgSessionsOptions {
	apiUrl: string;
	/** Tests: the session's runner options (stand-in Docker, short timers). The proxy is always the shared one. */
	runner?: (id: string) => RunnerOptions;
	/** A session whose token the API refused for good is closed; the process goes on. */
	onFatal?: (id: string, reason: string) => void;
	/** A session connected, disconnected, opened or closed: what `yard runner status` reads is written again. */
	onChange?: () => void;
}

/** One extra org as `yard runner status` shows it. */
export interface OrgSessionStatus {
	id: string;
	connected: boolean;
	runnerId: string | null;
	changedAt: string;
}

/** The runner id that claimed the org's directory, null while unclaimed. */
const dirOwner = (dataDir: string, id: string) => readOwner(orgNamespace(dataDir, id).dir)?.runnerId ?? null;

/** Saved by runners up to 0.68.0 for a ping that came before the device proof: the token was fine, so it is opened again. */
const handshakeHiccup = (reason: string) => reason.startsWith(`the API refused the connection (${LinkCloseCode.helloInvalid} `);

/** Saved as failed with this token and this directory owner: opening it again would only be refused again. */
export const stillFailed = (dataDir: string, entry: OrgEntry) => !!entry.failed && !handshakeHiccup(entry.failed.reason) && entry.failed.token === tokenHash(entry.token) && entry.failed.owner === dirOwner(dataDir, entry.id);

export class OrgSessions {
	readonly sessions = new Map<string, Runner>();

	/** Every session's runner with its org id, for the control socket's status. */
	runners(): { org: string; runner: Runner }[] {
		return [...this.sessions.entries()].map(([org, runner]) => ({ org, runner }));
	}
	private readonly links = new Map<string, OrgSessionStatus>();
	private timer: ReturnType<typeof setInterval> | null = null;
	private busy: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly primary: Runner,
		private readonly base: RunnerConfig,
		private readonly o: OrgSessionsOptions,
	) {}

	get ids(): string[] {
		return [...this.sessions.keys()];
	}

	/** Opens the sessions the saved config lists and closes the ones it no longer does. Calls queue, never overlap. */
	sync(): Promise<{ opened: string[]; closed: string[] }> {
		const run = this.busy.then(() => this.reconcile());
		this.busy = run.catch(() => undefined);
		return run;
	}

	private async reconcile(): Promise<{ opened: string[]; closed: string[] }> {
		const want = new Map(listOrgs(this.base.dataDir).map((e) => [e.id, e]));
		const closed: string[] = [];
		const opened: string[] = [];
		for (const id of [...this.sessions.keys()]) {
			const entry = want.get(id);
			if (!entry || tokenHash(entry.token) !== tokenHash(this.sessions.get(id)!.config.token ?? "")) {
				await this.close(id);
				closed.push(id);
			}
		}
		for (const [id, entry] of want) {
			if (this.sessions.has(id) || stillFailed(this.base.dataDir, entry)) continue;
			try {
				this.open(entry);
				opened.push(id);
			} catch (err) {
				log.error("org_session_failed", { org: id, error: String(err instanceof Error ? err.message : err) });
			}
		}
		return { opened, closed };
	}

	private open(entry: OrgEntry): Runner {
		mkdirSync(orgNamespace(this.base.dataDir, entry.id).dir, { recursive: true });
		const config = sessionConfig(this.base, entry, this.primary.hosting.state.listen ?? undefined);
		const own = this.o.runner?.(entry.id) ?? {};
		const runner = new Runner(config, {
			...own,
			// Rotated tokens are saved in the org list, where `add-org` keeps them.
			onTokenRotated: (previous, token) => {
				const prior = previous ?? entry.token;
				const orgs = listOrgs(this.base.dataDir).map((e) => (e.id === entry.id ? { ...e, token, replacedTokens: [...new Set([...(e.replacedTokens ?? []), tokenHash(prior)])].slice(-20) } : e));
				updatePersistedConfig(this.base.dataDir, { orgs });
			},
			hosting: {
				...own.hosting,
				// Not the first org's port, and not its own proxy: the shared one.
				internalPort: own.hosting?.internalPort ?? 0,
				proxy: () => new SharedProxy(() => this.primary.hosting.sharedProxy(), entry.id),
			},
		});
		this.sessions.set(entry.id, runner);
		this.links.set(entry.id, { id: entry.id, connected: false, runnerId: null, changedAt: new Date().toISOString() });
		this.o.onChange?.();
		runner.connect(this.o.apiUrl, entry.token, {
			onLink: (connected, runnerId) => {
				const prior = this.links.get(entry.id);
				this.links.set(entry.id, { id: entry.id, connected, runnerId: runnerId ?? prior?.runnerId ?? null, changedAt: new Date().toISOString() });
				if (connected) this.clearFailed(entry.id);
				this.o.onChange?.();
			},
			onFatal: (reason) => {
				log.error("org_session_fatal", { org: entry.id, reason });
				this.markFailed(entry.id, reason);
				this.o.onFatal?.(entry.id, reason);
				void this.close(entry.id);
			},
		});
		log.info("org_session_opened", { org: entry.id, dir: config.orgDir });
		return runner;
	}

	/** Saves why the session was refused, with the token and directory owner it was refused with. */
	private markFailed(id: string, reason: string): void {
		const orgs = listOrgs(this.base.dataDir);
		const entry = orgs.find((e) => e.id === id);
		if (!entry) return;
		const failed = { reason, at: new Date().toISOString(), token: tokenHash(entry.token), owner: dirOwner(this.base.dataDir, id) };
		updatePersistedConfig(this.base.dataDir, { orgs: orgs.map((e) => (e.id === id ? { ...e, failed } : e)) });
	}

	private clearFailed(id: string): void {
		const orgs = listOrgs(this.base.dataDir);
		if (!orgs.some((e) => e.id === id && e.failed)) return;
		updatePersistedConfig(this.base.dataDir, { orgs: orgs.map((e) => (e.id === id ? { ...e, failed: undefined } : e)) });
	}

	/** The open sessions' links, for `yard runner status`. */
	status(): OrgSessionStatus[] {
		return [...this.links.values()];
	}

	/** Stops the session and takes its routes out of the shared proxy. Its data stays. */
	async close(id: string): Promise<void> {
		const runner = this.sessions.get(id);
		if (!runner) return;
		this.sessions.delete(id);
		this.links.delete(id);
		this.o.onChange?.();
		await runner.stop();
		await this.primary.hosting.sharedProxy()?.detach(id).catch((err) => log.warn("org_detach_failed", { org: id, error: String(err) }));
		log.info("org_session_closed", { org: id });
	}

	/** Looks at the saved org list now and then, so a CLI call from another process reaches this one. */
	watch(everyMs = 2_000): void {
		this.timer ??= setInterval(() => void this.sync().catch((err) => log.warn("org_sync_failed", { error: String(err) })), everyMs);
		this.timer.unref?.();
		void this.sync();
	}

	async stop(): Promise<void> {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
		await this.busy;
		for (const [id, runner] of [...this.sessions]) {
			this.sessions.delete(id);
			this.links.delete(id);
			await runner.stop();
		}
	}

	/** Which org a workspace of any session belongs to, for cross-org checks and status. */
	owner(workspaceId: string): string | null {
		for (const [id, runner] of this.sessions) if (runner.accounts.lookup(workspaceId)) return id;
		return this.primary.accounts.lookup(workspaceId) ? PRIMARY_ORG : null;
	}
}
