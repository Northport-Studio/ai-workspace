import { isValidContainerSlug } from "@yard/shared";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { listTaggedProcesses, stopProcesses } from "../agent/background.ts";
import { runInBox } from "../box/driver.ts";
import { paths } from "../config.ts";
import { LocalControl } from "../control/local-control.ts";
import { isValidRepoSlug, repoDir } from "../fs/layout.ts";
import { isRepoPath } from "../git/blobs.ts";
import type { CloneProgress } from "../git/ops.ts";
import { log, redact } from "../log.ts";
import { saveRotatedToken } from "../persist.ts";
import { isInternalWorkspace } from "../remote/run.ts";
import { RpcError } from "../rpc.ts";
import type { Runner } from "../runner.ts";
import { boxProcesses, boxUsage, diskUsage, parseGpu } from "../usage.ts";
import { provisionWorkspace } from "../workspace/provision.ts";
import { restoreWorkspace } from "../workspace/restore.ts";
import { exportWorkspace, importWorkspace, manifestOf } from "../workspace/transfer.ts";

/** What may still be called for a workspace frozen for a move: reading it, copying it out, and letting it go. */
const WHILE_FROZEN = new Set([
	"workspace.status",
	"workspace.list",
	"workspace.freeze",
	"workspace.manifest",
	"workspace.export",
	"workspace.archive",
	"workspace.remove",
	"workspace.usage",
	"fs.list",
	"fs.stat",
	"fs.read",
	"fs.readStream",
	"fs.grep",
	"objects.list",
	"objects.tree",
	"objects.read",
	"trash.list",
	"git.status",
	"git.log",
	"git.show",
	"git.files",
	"git.diff",
	"history.status",
	"conflict.list",
	"conflict.read",
	"conflict.blob",
	"box.status",
	"container.status",
	"container.worktrees",
	"code.worktrees",
	"code.suggestions.list",
	"container.pathsExist",
	"repo.branches",
	"repo.blobs",
	"layout.status",
	"sync.manifest",
	"sync.status",
]);

/** Refuses a call that could change a frozen workspace's files or start something in it. */
function refuseFrozen(this: Runner, name: string, params: unknown): void {
	if (!this.frozen.size || WHILE_FROZEN.has(name)) return;
	const p = params as { workspaceId?: unknown; root?: { workspaceId?: unknown }; from?: { workspaceId?: unknown }; to?: { workspaceId?: unknown } };
	for (const id of [p.workspaceId, p.root?.workspaceId, p.from?.workspaceId, p.to?.workspaceId]) {
		if (typeof id === "string" && this.frozen.has(id)) throw new RpcError("workspace_frozen", "This workspace is being moved to another computer and is read-only until the move is done.");
	}
}

/** The runner itself, and workspaces as a whole: their accounts, boxes, homes, clones and usage. */
export function registerWorkspaceHandlers(this: Runner): void {
	const r = this.registry;
	r.guard = (name, params) => {
		refuseFrozen.call(this, name, params);
		if (this.updateDrain && this.updatePending && (name === "agent.turn" || name === "tests.run"))
			throw new RpcError("runner_updating", "This computer installs an update as soon as its running work finishes. Try again in a few minutes.");
		return this.options.control?.check(name, params);
	};
	r.observe = (name, params, { note, error }) => this.options.control?.record(name, params, error ? LocalControl.outcomeOf(error) : note === "approved" ? "approved" : "ok");

	r.method("runner.info", () => this.capabilities());
	// Saved before answering: the API revokes the old token as soon as this returns.
	r.method("runner.rotateToken", (p) => {
		redact(p.token);
		const previous = this.link?.token ?? this.config.token;
		if (this.options.onTokenRotated) this.options.onTokenRotated(previous, p.token);
		else saveRotatedToken(this.config.dataDir, previous, p.token);
		this.config.token = p.token;
		this.link?.setToken(p.token);
		log.info("token_rotated", { note: "saved the new runner token; the old one stops working now" });
		return { ok: true as const, fromEnv: this.config.tokenFromEnv === true };
	});
	r.method("runner.update", async (p) => {
		if (!this.selfUpdate) throw new RpcError("update_unavailable", "This computer cannot update itself (it runs from a checkout). Update the checkout: git pull && bun install.");
		// "Update when idle": nothing is cut off; it installs once the last hold is released.
		if (p.whenIdle && !p.force && this.boxes.anyBusy()) {
			this.setUpdatePending(true);
			log.info("update_pending", { work: this.boxes.busyWork().length });
			return { pending: true as const };
		}
		// Asked to update now: a waiting update is replaced by this one (which refuses while busy, unless forced).
		this.setUpdatePending(false);
		return this.selfUpdate(p.force === true);
	});
	r.method("runner.restart", async (p) => {
		if (!this.selfRestart) throw new RpcError("restart_unavailable", "This computer cannot restart itself (it runs from a checkout). Restart its process.");
		this.setUpdatePending(false);
		return this.selfRestart(p.force === true);
	});
	r.method("runner.cancelUpdate", () => {
		const cancelled = this.updatePending;
		this.setUpdatePending(false);
		if (cancelled) log.info("update_pending_cancelled", {});
		return { cancelled };
	});
	r.method("runner.busyWork", () => ({ work: this.boxes.busyWork() }));

	// Not saved on the machine: the API keeps the setting and sends it again with every turn.
	r.method("runner.setConcurrency", (p) => {
		this.turns.setConcurrency(p.agentConcurrency);
		log.info("agent_concurrency_set", { limit: this.turns.concurrency });
		return { agentConcurrency: this.turns.concurrency };
	});

	r.method("runner.setLoadPolicy", (p) => {
		this.setLoadPolicy(p);
		return this.load.settings;
	});

	// A new home is made on layout v2 only when the runner is set to (`RUNNER_LAYOUT_V2_NEW_HOMES`); a recovered or
	// reset one keeps v1, since what refills it from the bucket may be either.
	r.method("workspace.provision", (p) => provisionWorkspace({ accounts: this.accounts, boxes: this.boxes, gitOps: this.gitOps, owner: (a) => this.owner(a), layoutV2: !!this.config.layoutV2NewHomes }, p));
	// The sign-in sandbox has an account too, but it is not a workspace.
	r.method("workspace.list", () => ({ workspaceIds: this.accounts.workspaceIds().filter((id) => !isInternalWorkspace(id)) }));
	// Remote runs: a project of another workspace of this org runs a command here; its output comes back into the
	// project through the workspace's runner (docs/runner.md → Remote runs).
	r.method("remote.run", (p) => this.remote.start(p));
	r.method("remote.cancel", (p) => {
		this.options.control?.settleRemote(p.runId);
		return this.remote.cancel(p.runId);
	});
	// The permission prompt (docs/runner.md → Remote runs, "Asking first"): shown in the desktop app here; the owner's
	// answer goes back as `remote.decision`. Without local control (a CLI runner with no desktop app) nobody sees it.
	r.method("remote.ask", (p) => {
		const control = this.options.control;
		if (!control) return { shown: false };
		control.askRemote(p.preview, (choice) => this.api.emit("remote.decision", { runId: p.preview.runId, choice }));
		return { shown: true };
	});
	r.method("remote.settled", (p) => {
		this.options.control?.settleRemote(p.runId);
		return { ok: true as const };
	});
	r.method("workspace.status", (p) => {
		const account = this.accounts.lookup(p.workspaceId);
		return { provisioned: !!account, account, homeMissing: !!account && !existsSync(account.home) };
	});

	r.method("box.ensure", async (p) => {
		const spec = await this.boxes.ensure(this.boxes.spec(this.account(p.workspaceId), p.container ?? null, { gpu: p.gpu, kvm: p.kvm }));
		return { boxId: spec.id, running: true };
	});
	r.method("box.stop", async (p) => {
		await this.boxes.stop(this.boxes.spec(this.account(p.workspaceId), p.container ?? null).id, { by: p.by ?? "system" });
		return { ok: true as const };
	});
	r.method("box.userStopped", async (p) => {
		await this.boxes.userStopped(this.boxes.spec(this.account(p.workspaceId), p.container ?? null).id);
		return { ok: true as const };
	});
	r.method("box.status", async (p) => {
		const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
		return { boxId: spec.id, running: await this.driver.running(spec.id) };
	});

	r.method("workspace.restore", async (p) => {
		const account = this.account(p.workspaceId);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		await this.docs.closeWorkspace(p.workspaceId);
		const restored = await restoreWorkspace(
			{
				sign: (workspaceId, items) => this.api.call("storage.sign", { workspaceId, items }),
				chown: (path, a) => this.accounts.chownTree(path, a),
				git: this.git,
				driver: this.driver,
			},
			account,
			spec,
		);
		// Refilled from the bucket: syncing may resume.
		if (this.recovery.get().held[p.workspaceId]) this.recovery.update((s) => void delete s.held[p.workspaceId]);
		return restored;
	});
	r.method("workspace.unarchive", async (p) => {
		const account = await this.accounts.ensureWorkspace({ workspaceId: p.workspaceId, orgId: p.orgId });
		const dir = paths(this.config).archive;
		// Archived homes are `<user>-<when>`; the newest one is the copy to bring back.
		const copies = existsSync(dir) ? readdirSync(dir).filter((name) => new RegExp(`^${account.user}-\\d+$`).test(name)).sort((a, b) => Number(b.split("-").pop()) - Number(a.split("-").pop())) : [];
		if (!copies.length) return { restored: false };
		this.sync.forget(p.workspaceId);
		await this.removeBoxes(p.workspaceId);
		// The home made a moment ago steps aside rather than being deleted, so a failed swap never leaves no home at all.
		const aside = join(paths(this.config).trash, `${account.user}-unarchive-${Date.now()}`);
		if (existsSync(account.home)) renameSync(account.home, aside);
		try {
			renameSync(join(dir, copies[0]!), account.home);
		} catch (err) {
			if (existsSync(aside)) renameSync(aside, account.home);
			throw err;
		}
		// The account may have a new uid now; the files follow it.
		this.accounts.chownTree(account.home, account);
		return { restored: true };
	});
	r.method("workspace.recover", async (p) => {
		const account = this.account(p.workspaceId);
		if (existsSync(account.home)) return { source: "present" as const };
		this.sync.forget(p.workspaceId);
		await this.docs.closeWorkspace(p.workspaceId);
		// A box started before the home vanished has a stale bind mount.
		await this.removeBoxes(p.workspaceId);
		const provision = () => provisionWorkspace({ accounts: this.accounts, boxes: this.boxes, gitOps: this.gitOps, owner: (a) => this.owner(a) }, { workspaceId: p.workspaceId, orgId: p.orgId });
		const dir = paths(this.config).archive;
		const copies = existsSync(dir) ? readdirSync(dir).filter((name) => new RegExp(`^${account.user}-\\d+$`).test(name)).sort((a, b) => Number(b.split("-").pop()) - Number(a.split("-").pop())) : [];
		if (copies.length) {
			renameSync(join(dir, copies[0]!), account.home);
			this.accounts.chownTree(account.home, account);
			await provision();
			log.warn("workspace_home_recovered", { workspaceId: p.workspaceId, from: copies[0] });
			return { source: "archive" as const };
		}
		// Nothing on this machine: a fresh home for the same account. It exists before provisioning, so that guard lets it through.
		mkdirSync(account.home, { recursive: true });
		await provision();
		if (p.backupExpected) this.recovery.update((s) => void (s.held[p.workspaceId] = new Date().toISOString()));
		log.warn("workspace_home_recreated", { workspaceId: p.workspaceId, held: p.backupExpected });
		return { source: "empty" as const };
	});
	r.method("workspace.resetFiles", async (p) => {
		// Looked at before the account is ensured, which makes a home of its own.
		const mapped = this.accounts.lookup(p.workspaceId);
		const hadHome = !!mapped && existsSync(mapped.home);
		const account = mapped ?? (await this.accounts.ensureWorkspace({ workspaceId: p.workspaceId, orgId: p.orgId }));
		this.sync.forget(p.workspaceId);
		await this.docs.closeWorkspace(p.workspaceId);
		await this.removeBoxes(p.workspaceId);
		// Never deleted: what was left moves to the trash, which housekeeping empties after its grace period.
		let trashed: string | null = null;
		if (hadHome && existsSync(account.home)) {
			trashed = join(paths(this.config).trash, `${account.user}-reset-${Date.now()}`);
			renameSync(account.home, trashed);
		}
		// An empty home for the same account: provisioning lets an existing home through, and fills it.
		mkdirSync(account.home, { recursive: true });
		await provisionWorkspace({ accounts: this.accounts, boxes: this.boxes, gitOps: this.gitOps, owner: (a) => this.owner(a) }, { workspaceId: p.workspaceId, orgId: p.orgId });
		log.warn("workspace_files_reset", { workspaceId: p.workspaceId, trashed });
		return { trashed };
	});
	r.method("workspace.archive", async (p) => {
		const account = this.account(p.workspaceId);
		this.leaving.add(p.workspaceId);
		try {
			await this.docs.closeWorkspace(p.workspaceId);
			// One last upload so the bucket holds the final state; a failure must not block archiving.
			if (!p.moved) await this.sync.sync(account).catch((err) => log.warn("archive_sync_failed", { workspaceId: p.workspaceId, error: String(err) }));
			this.sync.forget(p.workspaceId);
			await this.removeBoxes(p.workspaceId);
			await this.boxes.removeDocker(p.workspaceId);
			await this.accounts.removeWorkspace(p.workspaceId);
			// Anything reopened while the upload ran is written out too, so the archived copy is the latest.
			await this.docs.closeWorkspace(p.workspaceId);
			const target = join(paths(this.config).archive, `${account.user}-${Date.now()}`);
			if (existsSync(account.home)) renameSync(account.home, target);
			return { ok: true as const };
		} finally {
			this.leaving.delete(p.workspaceId);
			this.frozen.delete(p.workspaceId);
		}
	});
	r.method("workspace.freeze", async (p) => {
		if (!p.frozen) {
			this.frozen.delete(p.workspaceId);
			return { ok: true as const };
		}
		this.account(p.workspaceId);
		this.frozen.add(p.workspaceId);
		// Agents and shells stop and every box goes (a server left running could still write), then the canvas
		// in memory is written out: what is on disk now is what the move copies.
		await this.removeBoxes(p.workspaceId);
		await this.docs.closeWorkspace(p.workspaceId);
		return { ok: true as const };
	});
	r.method("workspace.manifest", async (p) => {
		const account = this.account(p.workspaceId);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		const release = this.boxes.hold(spec.id, { kind: "export", workspaceId: p.workspaceId, container: null });
		try {
			return await manifestOf(this.driver, spec, account.home, p.list);
		} catch (err) {
			throw new RpcError("manifest_failed", err instanceof Error ? err.message : String(err));
		} finally {
			release();
		}
	});
	r.method("workspace.remove", async (p) => {
		const account = this.accounts.lookup(p.workspaceId);
		if (!account) return { ok: true as const };
		this.leaving.add(p.workspaceId);
		try {
			await this.docs.closeWorkspace(p.workspaceId);
			this.sync.forget(p.workspaceId);
			await this.removeBoxes(p.workspaceId);
			await this.accounts.removeWorkspace(p.workspaceId);
			// Never deleted on the spot: the home goes to the archive directory and is swept after `archiveDays`, so a
			// removal that was wrong (a failed move pointed at the wrong copy, a data directory shared by mistake) can be undone.
			if (existsSync(account.home)) renameSync(account.home, join(paths(this.config).archive, `${account.user}-${Date.now()}`));
			return { ok: true as const };
		} finally {
			this.leaving.delete(p.workspaceId);
			this.frozen.delete(p.workspaceId);
		}
	});

	r.method("repo.ensure", async (p) => {
		const account = this.account(p.workspaceId);
		if (!isValidRepoSlug(p.slug)) throw new RpcError("invalid_repo", "invalid repo");
		let url: URL;
		try {
			url = new URL(p.url);
		} catch {
			throw new RpcError("invalid_url", "invalid repository url");
		}
		// https for real hosts; file:// only exists so tests can clone local fixtures.
		if (url.protocol !== "https:" && !(url.protocol === "file:" && this.config.driver === "process")) throw new RpcError("invalid_url", "repository urls must use https");
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		const onProgress = (progress: CloneProgress) => this.api.emit("repo.progress", { workspaceId: p.workspaceId, repo: p.slug, ...progress });
		await this.findTools();
		const result = await this.gitOps.ensurePrimary(spec, repoDir(account, p.slug), p.url, { auth: p.auth, branch: p.branch, onProgress });
		this.api.emit("git.changed", { workspaceId: p.workspaceId, container: null, repo: p.slug });
		return result;
	});
	r.method("repo.branches", async (p) => {
		const account = this.account(p.workspaceId);
		if (!isValidRepoSlug(p.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const dir = repoDir(account, p.slug);
		if (!existsSync(join(dir, ".git"))) throw new RpcError("repo_not_cloned", `${p.slug} is not cloned in this workspace yet.`);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		const details = await this.gitOps.remoteBranchDetails(spec, dir, { auth: this.gitAuth(p.auth) });
		return { branches: details.map((b) => b.name).sort(), current: (await this.gitOps.status(spec, dir)).branch ?? "", details };
	});
	r.method("repo.blobs", async (p) => {
		const account = this.account(p.workspaceId);
		if (!isValidRepoSlug(p.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const bad = p.paths.find((item) => !isRepoPath(item.path));
		if (bad) throw new RpcError("invalid_path", "A linked file must be a path inside the repository.");
		const dir = repoDir(account, p.slug);
		if (!existsSync(join(dir, ".git"))) throw new RpcError("repo_not_cloned", `${p.slug} is not cloned in this workspace yet.`);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		return this.gitOps.blobs(spec, dir, p.paths);
	});
	r.method("repo.checkout", async (p) => {
		const account = this.account(p.workspaceId);
		if (!isValidRepoSlug(p.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const dir = repoDir(account, p.slug);
		if (!existsSync(join(dir, ".git"))) throw new RpcError("repo_not_cloned", `${p.slug} is not cloned in this workspace yet.`);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		const result = await this.gitOps.checkoutPrimary(spec, dir, p.branch, { auth: this.gitAuth(p.auth) });
		this.api.emit("git.changed", { workspaceId: p.workspaceId, container: null, repo: p.slug });
		return result;
	});
	r.method("repo.remove", async (p) => {
		const account = this.account(p.workspaceId);
		if (!isValidRepoSlug(p.slug)) throw new RpcError("invalid_repo", "invalid repo");
		const dir = repoDir(account, p.slug);
		// Its files are read-only; they have to be writable again before they can be removed.
		if (existsSync(dir)) await this.gitOps.unlockPrimary(await this.boxes.ensure(this.boxes.spec(account, null)), dir).catch(() => {});
		rmSync(dir, { recursive: true, force: true });
		return { ok: true as const };
	});

	r.method("workspace.usage", async (p) => {
		const account = this.account(p.workspaceId);
		const workspaceSpec = await this.boxes.ensure(this.boxes.spec(account, null));
		const specs = [workspaceSpec, ...p.containers.filter((slug) => isValidContainerSlug(slug)).map((slug) => this.boxes.spec(account, slug))];
		const [measured, disk, gpu] = await Promise.all([
			boxUsage(this.driver, this.exec, specs),
			diskUsage(this.driver, workspaceSpec, account.home, p.containers.filter((slug) => isValidContainerSlug(slug))),
			this.boxes.gpuAvailable ? this.exec(["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"], { timeoutMs: 10_000 }).then((res) => (res.code === 0 ? parseGpu(res.stdout) : [])) : Promise.resolve([]),
		]);
		return { ...measured, gpu, disk };
	});
	r.method("workspace.stopBoxes", async (p) => {
		this.account(p.workspaceId);
		// Forced: terminals and turns in those boxes end with them.
		return this.boxes.stopWorkspace(p.workspaceId, p.force, p.by ?? "system");
	});
	r.method("box.memory", async (p) => {
		const spec = this.boxes.spec(this.account(p.workspaceId), p.container);
		if (p.memoryMb === null) {
			await this.headroom.release(spec.id);
			const still = this.headroom.current(spec.id);
			if (still !== null) return { applied: true, memoryMb: still, message: "Another check run still borrows memory in this box." };
			return { applied: false, memoryMb: spec.limits.memory ? Number.parseInt(spec.limits.memory, 10) : null, message: "The box's limit is back to the workspace's." };
		}
		return this.headroom.raise(spec, p.memoryMb);
	});
	r.method("box.processes", async (p) => {
		const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
		// Looking at a box must not start one that is stopped: nothing runs in it.
		if (!(await this.driver.running(spec.id))) return { supported: this.driver.name === "docker", processes: [] };
		return boxProcesses(this.driver, spec);
	});
	r.method("box.kill", async (p) => {
		if (this.driver.name !== "docker") throw new RpcError("unsupported", "This computer has no containers: its processes are the machine's own.");
		const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
		if (!(await this.driver.running(spec.id))) throw new RpcError("not_found", "That container is not running.");
		// Asked nicely first; a process that ignores it is ended a moment later.
		const res = await runInBox(this.driver, spec, ["sh", "-c", 'kill -TERM "$1" 2>/dev/null || exit 3; sleep 2; kill -0 "$1" 2>/dev/null && kill -KILL "$1" 2>/dev/null; exit 0', "sh", String(p.pid)], { timeoutMs: 15_000 });
		if (res.code === 3) throw new RpcError("not_found", "That process is no longer running.");
		return { ok: true as const };
	});
	r.method("agent.background.watch", async (p) => {
		if (p.container && !isValidContainerSlug(p.container)) throw new RpcError("invalid_container", "invalid container");
		const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
		this.background.watch(spec, p.turnIds, [], true);
		this.testRuns.watch(spec);
		return { ok: true as const };
	});
	r.method("agent.background.stop", async (p) => {
		if (p.container && !isValidContainerSlug(p.container)) throw new RpcError("invalid_container", "invalid container");
		const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
		if (!(await this.driver.running(spec.id))) return { stopped: 0 };
		// Only what still carries this turn's tags: a pid that was reused since is someone else's.
		const own = (await listTaggedProcesses(this.driver, spec)).filter((t) => t.turn === p.turnId && (p.pid === undefined || t.pid === p.pid));
		if (p.pid !== undefined && !own.length) throw new RpcError("not_found", "That process is no longer running.");
		this.background.stopped(spec, own.map((t) => `${t.turn}:${t.pid}`), p.by);
		const stopped = await stopProcesses(this.driver, spec, own.map((t) => t.pid), this.config.backgroundStopGraceMs, { reason: "user_stopped", by: p.by ?? "Yard", turnId: p.turnId });
		return { stopped: stopped.length };
	});

	r.stream("workspace.export", async (p, stream) => {
		const account = this.account(p.workspaceId);
		// Everything in memory goes to disk first, so the archive holds the latest canvas.
		await this.docs.closeWorkspace(p.workspaceId);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		const release = this.boxes.hold(spec.id, { kind: "export", workspaceId: p.workspaceId, container: null });
		stream.onEnd(release);
		exportWorkspace(this.driver, spec, account.home, stream, release);
	});
	r.stream("workspace.import", async (p, stream) => {
		const account = this.account(p.workspaceId);
		await this.docs.closeWorkspace(p.workspaceId);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		const release = this.boxes.hold(spec.id, { kind: "export", workspaceId: p.workspaceId, container: null });
		stream.onEnd(release);
		importWorkspace(this.driver, spec, account.home, stream, release);
	});
}
