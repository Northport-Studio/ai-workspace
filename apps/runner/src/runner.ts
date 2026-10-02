import { mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { RootRef, WorkspaceAccount } from "@horus/shared/protocol";
import { DockerDriver } from "./box/docker.ts";
import type { BoxDriver, BoxSpec } from "./box/driver.ts";
import { runInBox } from "./box/driver.ts";
import { BoxManager } from "./box/manager.ts";
import { ProcessDriver } from "./box/process.ts";
import { detectCapabilities } from "./capabilities.ts";
import { paths, type RunnerConfig } from "./config.ts";
import { hostExec, type HostExec } from "./exec.ts";
import { assertChildOfRoot } from "./fs/jail.ts";
import { resolveRoot } from "./fs/layout.ts";
import { ensureDir, listDir, movePath, type Owner, readFile, removePath, statPath, writeFile } from "./fs/ops.ts";
import { GitOps, HORUS_AUTHOR } from "./git/ops.ts";
import { Git } from "./git/run.ts";
import { Link, nullChannel } from "./link.ts";
import { log } from "./log.ts";
import { PosixAccounts } from "./posix/accounts.ts";
import { initialPosixState, PosixAllocator } from "./posix/alloc.ts";
import { PtyRegistry } from "./pty/session.ts";
import { type ApiChannel, RpcError, RpcRegistry } from "./rpc.ts";
import { stateFile } from "./state.ts";
import { SyncEngine } from "./sync/engine.ts";
import { provisionWorkspace } from "./workspace/provision.ts";

export interface RunnerOptions {
	/** Host command runner; replaced in tests. */
	exec?: HostExec;
}

/** Everything a runner is, assembled once. Later features register more RPC handlers on `registry`. */
export class Runner {
	readonly registry = new RpcRegistry();
	readonly driver: BoxDriver;
	readonly boxes: BoxManager;
	readonly accounts: PosixAccounts;
	readonly git: Git;
	readonly gitOps: GitOps;
	readonly ptys = new PtyRegistry();
	readonly sync: SyncEngine;
	link: Link | null = null;
	/** How handlers reach the API. A no-op until the link is up. */
	api: ApiChannel = nullChannel;

	constructor(
		readonly config: RunnerConfig,
		options: RunnerOptions = {},
	) {
		const exec = options.exec ?? hostExec;
		const dirs = paths(config);
		for (const dir of [config.homeRoot, dirs.state, dirs.run, dirs.archive, dirs.trash]) mkdirSync(dir, { recursive: true });

		this.driver = config.driver === "docker" ? new DockerDriver(config.boxImage, exec) : new ProcessDriver(config.unsafeNoIsolation);
		this.boxes = new BoxManager(config, this.driver);
		this.accounts = new PosixAccounts(config, new PosixAllocator(stateFile(dirs.state, "posix", initialPosixState())), exec);
		const bundled = stateFile(dirs.state, "bundles", { heads: {} as Record<string, string> });
		this.git = new Git(this.driver);
		this.gitOps = new GitOps(this.git);
		this.sync = new SyncEngine({
			stateDir: dirs.state,
			sign: (workspaceId, items) => this.api.call("storage.sign", { workspaceId, items }),
			bundle: async (account) => {
				const spec = await this.boxes.ensure(this.boxes.spec(account, null));
				const head = await this.gitOps.head(spec, account.home);
				const key = `${account.workspaceId}:workspace`;
				if (!head || bundled.get().heads[key] === head) return [];
				// Written through the box's run directory, which is outside the tracked tree.
				mkdirSync(join(spec.runDir, "bundles"), { recursive: true });
				this.accounts.chownTree(join(spec.runDir, "bundles"), account);
				const ok = await this.gitOps.bundle(spec, account.home, join(this.driver.runPath(spec), "bundles", "workspace.bundle"));
				if (!ok) return [];
				return [
					{
						name: "workspace.bundle",
						file: join(spec.runDir, "bundles", "workspace.bundle"),
						uploaded: () =>
							bundled.update((s) => {
								s.heads[key] = head;
							}),
					},
				];
			},
			onDone: (workspaceId, uploaded) => this.api.emit("sync.done", { workspaceId, at: new Date().toISOString(), uploaded }),
		});
		this.boxes.onStatus = (spec, running) =>
			this.api.emit("box.status", { boxId: spec.id, workspaceId: spec.workspaceId, container: spec.container, running });

		this.registerHandlers();
	}

	/** The account for a provisioned workspace, or a typed error the API can show. */
	account(workspaceId: string): WorkspaceAccount {
		const account = this.accounts.lookup(workspaceId);
		if (!account) throw new RpcError("workspace_not_provisioned", "This workspace is not on this runner.");
		return account;
	}

	owner(account: WorkspaceAccount): Owner {
		return { uid: account.uid, gid: account.gid, chown: this.config.posixMode !== "off" };
	}

	/** Resolves a root reference to its directory and the box that operates on it. */
	async rooted(ref: RootRef): Promise<{ account: WorkspaceAccount; root: string; spec: BoxSpec }> {
		const account = this.account(ref.workspaceId);
		const root = resolveRoot(account, ref);
		const spec = await this.boxes.ensure(this.boxes.spec(account, ref.scope === "workspace" ? null : (ref.container ?? null)));
		return { account, root, spec };
	}

	/** Like `rooted` but without starting a box, for plain file access. */
	located(ref: RootRef): { account: WorkspaceAccount; root: string } {
		const account = this.account(ref.workspaceId);
		return { account, root: resolveRoot(account, ref) };
	}

	private registerHandlers(): void {
		const r = this.registry;

		r.method("runner.info", () => detectCapabilities(this.config));

		r.method("workspace.provision", (p) => provisionWorkspace({ accounts: this.accounts, boxes: this.boxes, gitOps: this.gitOps, owner: (a) => this.owner(a) }, p));
		r.method("workspace.status", (p) => {
			const account = this.accounts.lookup(p.workspaceId);
			return { provisioned: !!account, account };
		});

		r.method("box.ensure", async (p) => {
			const spec = await this.boxes.ensure(this.boxes.spec(this.account(p.workspaceId), p.container ?? null, { gpu: p.gpu }));
			return { boxId: spec.id, running: true };
		});
		r.method("box.stop", async (p) => {
			await this.boxes.stop(this.boxes.spec(this.account(p.workspaceId), p.container ?? null).id);
			return { ok: true as const };
		});
		r.method("box.status", async (p) => {
			const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
			return { boxId: spec.id, running: await this.driver.running(spec.id) };
		});

		r.method("fs.list", (p) => listDir(this.located(p.root).root, p.path, { recursive: p.recursive, includeHidden: p.includeHidden }));
		r.method("fs.stat", (p) => {
			const entry = statPath(this.located(p.root).root, p.path);
			return { exists: !!entry, entry };
		});
		r.method("fs.read", (p) => readFile(this.located(p.root).root, p.path, p.maxBytes));
		r.method("fs.write", (p) => {
			const { account, root } = this.located(p.root);
			const result = writeFile(root, p.path, p.content, p.encoding, this.owner(account));
			this.changed(account, p.root, [p.path]);
			return result;
		});
		r.method("fs.mkdir", (p) => {
			const { account, root } = this.located(p.root);
			ensureDir(root, p.path, this.owner(account));
			return { ok: true as const };
		});
		r.method("fs.move", (p) => {
			const { account, root } = this.located(p.root);
			movePath(root, p.from, p.to, this.owner(account));
			this.changed(account, p.root, [p.from, p.to]);
			return { ok: true as const };
		});
		r.method("fs.remove", (p) => {
			const { account, root } = this.located(p.root);
			removePath(root, p.path);
			this.changed(account, p.root, [p.path]);
			return { ok: true as const };
		});
		r.method("fs.grep", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			// Fixed-string search; `--` keeps a query that starts with a dash from being read as a flag.
			const res = await runInBox(this.driver, spec, ["rg", "--line-number", "--no-heading", "--color", "never", "--max-columns", "300", "--fixed-strings", "--max-count", "50", "--", p.query, "."], {
				cwd: root,
				timeoutMs: 20_000,
				maxBytes: 2 * 1024 * 1024,
			});
			const matches: { path: string; line: number; text: string }[] = [];
			for (const line of res.stdout.split("\n")) {
				const m = line.match(/^\.\/(.+?):(\d+):(.*)$/);
				if (m) matches.push({ path: m[1]!, line: Number(m[2]), text: m[3]!.slice(0, 300) });
				if (matches.length >= p.maxResults) break;
			}
			return { matches, truncated: res.truncated || matches.length >= p.maxResults };
		});

		r.method("git.status", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return this.gitOps.status(spec, root);
		});
		r.method("git.log", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return { commits: await this.gitOps.log(spec, root, p.limit, p.range) };
		});
		r.method("git.files", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return this.gitOps.files(spec, root);
		});
		r.method("git.diffFiles", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return { files: await this.gitOps.diffFiles(spec, root, p.target) };
		});
		r.method("git.diff", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return this.gitOps.diff(spec, root, p.target, p.path, p.maxLines);
		});
		r.method("git.commit", async (p) => {
			const { account, root, spec } = await this.rooted(p.root);
			const sha = await this.gitOps.commitAll(spec, root, p.message, p.author ?? HORUS_AUTHOR);
			if (sha) this.committed(account, p.root, sha);
			return { sha };
		});
		r.method("git.revert", async (p) => {
			const { account, root, spec } = await this.rooted(p.root);
			const sha = await this.gitOps.revert(spec, root, p.sha, p.author);
			this.committed(account, p.root, sha);
			return { sha };
		});
		r.method("git.discard", async (p) => {
			const { account, root, spec } = await this.rooted(p.root);
			await this.gitOps.discard(spec, root, p.paths);
			this.changed(account, p.root, p.paths);
			return { ok: true as const };
		});
		r.method("git.push", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return { branch: await this.gitOps.push(spec, root, p.auth, p.branch) };
		});

		r.method("storage.pull", async (p) => {
			const { account, root } = this.located(p.root);
			const target = assertChildOfRoot(root, p.path);
			const url = new URL(p.url);
			if (url.protocol !== "https:" && url.protocol !== "http:") throw new RpcError("invalid_url", "invalid url");
			const res = await fetch(url);
			if (!res.ok || !res.body) throw new RpcError("download_failed", `download failed with ${res.status}`);
			ensureDir(root, dirnameRel(root, target), this.owner(account));
			const writer = Bun.file(target).writer();
			for await (const chunk of res.body) writer.write(chunk);
			await writer.end();
			this.accounts.chownTree(target, account);
			this.changed(account, p.root, [p.path]);
			return { size: statSync(target).size };
		});
		r.method("sync.now", async (p) => {
			const result = await this.sync.sync(this.account(p.workspaceId));
			return { uploaded: result.uploaded, bytes: result.bytes };
		});

		r.stream("pty.open", async (p, stream) => {
			const account = this.account(p.workspaceId);
			const spec = await this.boxes.ensure(this.boxes.spec(account, p.container ?? null));
			const release = this.boxes.hold(spec.id);
			const session = this.ptys.open(p.terminalId, this.driver, spec, spec.workdir, p.cols, p.rows, () => {});
			const detach = session.attach((chunk) => {
				stream.write(chunk);
				if (chunk.type === "system" && session.exited) stream.end(session.exitCode ?? 0);
			});
			session.resize(p.cols, p.rows);
			stream.onData((chunk) => {
				const c = chunk as { type?: string; data?: unknown; cols?: unknown; rows?: unknown };
				if (c.type === "input" && typeof c.data === "string") session.write(c.data);
				else if (c.type === "resize" && typeof c.cols === "number" && typeof c.rows === "number") session.resize(c.cols, c.rows);
				else if (c.type === "close") this.ptys.close(p.terminalId);
			});
			stream.onEnd(() => {
				detach();
				release();
			});
		});
	}

	/** Files changed: tell the API and schedule a bucket sync. */
	changed(account: WorkspaceAccount, ref: RootRef, relPaths: string[]): void {
		this.api.emit("fs.changed", { workspaceId: account.workspaceId, container: ref.container ?? null, paths: relPaths });
		this.sync.schedule(account);
	}

	committed(account: WorkspaceAccount, ref: RootRef, head: string): void {
		this.api.emit("history.changed", { workspaceId: account.workspaceId, container: ref.container ?? null, head });
		this.sync.schedule(account);
	}

	/** Connects to the API and serves until stopped. */
	connect(apiUrl: string, token: string, options: { onFatal?: (reason: string) => void; backoffMinMs?: number } = {}): Link {
		const link = new Link({
			apiUrl,
			token,
			registry: this.registry,
			capabilities: () => detectCapabilities(this.config),
			onConnected: () => {
				this.api = link;
			},
			onDisconnected: () => {
				this.api = nullChannel;
			},
			...options,
		});
		this.link = link;
		link.start();
		this.boxes.startIdleSweeper();
		return link;
	}

	async stop(): Promise<void> {
		this.link?.stop();
		this.boxes.stopSweeper();
		this.sync.stop();
		this.ptys.closeAll();
		log.info("runner_stopped");
	}
}

const dirnameRel = (root: string, abs: string): string => {
	const dir = dirname(abs);
	return dir.length > root.length ? dir.slice(root.length + 1) : "";
};
