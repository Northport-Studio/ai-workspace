import { isGitBranchName, isValidContainerSlug, SCREENSHOTS_DIR } from "@yard/shared";
import { existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import type { AgentEvent, AgentLoginEvent, TestRun } from "@yard/shared/contract";
import type { AgentTerminalParams, ConflictActor, ConflictRecord, GitAuthor, LinkPreviousExit, LoadPolicy, RootRef, SealTarget, WorkspaceAccount } from "@yard/shared/protocol";
import { blockMetadata } from "./box/metadata-block.ts";
import { DockerDriver } from "./box/docker.ts";
import type { BoxDriver, BoxSpec } from "./box/driver.ts";
import { asMember, boxCliEnv, runInBox } from "./box/driver.ts";
import { LocalControl } from "./control/local-control.ts";
import { BoxManager } from "./box/manager.ts";
import { type BoxOom, OomWatcher } from "./box/oom.ts";
import { type BoxExited, BoxExitWatcher } from "./box/exits.ts";
import { MemoryHeadroom } from "./box/headroom.ts";
import { ProcessDriver } from "./box/process.ts";
import { windowsDriverContext } from "./windows/resolve.ts";
import { detectCapabilities } from "./capabilities.ts";
import { modsHttp } from "./mods-http.ts";
import { modsOauth } from "./mods-oauth.ts";
import { modsScript } from "./mods-script.ts";
import { DOCKER_SIDECAR_IMAGE, DockerSidecars } from "./box/docker-sidecar.ts";
import { HostSampler } from "./host-stats.ts";
import { CgroupReader, combine, LoadMonitor } from "./load.ts";
import { LoginManager } from "./agent/login/manager.ts";
import { CredentialReturns } from "./agent/returns.ts";
import { BackgroundWatcher, listTaggedProcesses, readTaggedProcesses, stopProcesses, yardRunWork } from "./agent/background.ts";
import { BoxPortProxy, listBoxPorts } from "./box/port-proxy.ts";
import { type TurnBox, TurnRunner } from "./agent/turn.ts";
import type { AgentSessionParams } from "./agent/setup.ts";
import { AgentTerminal } from "./agent/terminal.ts";
import { applyPlan, attachRepos, closeContainer, containerStatus, copyBlocks, createContainer, dropWorktrees, ensureAgentTmp, ensureScratch, ensureSharedDependencies, reopenContainer, removeContainer, renameWorktreeBranch, restoreWorktrees, scanWorktrees, switchToWorktree, syncAttachments, type ContainerDeps } from "./container/lifecycle.ts";
import { forgetOrigin, originOf, recordOrigin, updateOriginBase } from "./conflicts/bases.ts";
import { decide, digest } from "./conflicts/reconcile.ts";
import { ConflictStore } from "./conflicts/store.ts";
import { DocStore } from "./doc/store.ts";
import { compiled } from "./compiled.ts";
import { directToolsDir, orgRoot, paths, type RunnerConfig } from "./config.ts";
import { QuotaLedger } from "./quota.ts";
import { hostExec, type HostExec } from "./exec.ts";
import { assertChildOfRoot, assertEntryUnderRoot, assertUnderRoot } from "./fs/jail.ts";
import { safeMkdir, safeRead, safeReadText, safeWrite, safeWriteStream } from "./fs/safe.ts";
import { ARCHIVED_DIR, archivedSheetPath, isValidRepoSlug, repoDir, resolveRoot, sheetPath, USER_HOME_DIR, WORKSPACE_EXCLUDE } from "./fs/layout.ts";
import { readFileStream, writeFileStream } from "./fs/stream.ts";
import { ensureDir, listDir, listFiles, movePath, transferPath, type Owner, readFile, removePath, statPath, writeFile } from "./fs/ops.ts";
import { isRepoPath } from "./git/blobs.ts";
import { assertBranch, type CloneProgress, GitOps, YARD_AUTHOR } from "./git/ops.ts";
import { Git } from "./git/run.ts";
import { gitToolingEnv } from "./git/tooling-env.ts";
import { loadDevice } from "./device.ts";
import { RunnerVault, vaultMissing } from "./vault/index.ts";
import { sealSecret } from "@yard/shared/vault";
import { signedEncryptionKey } from "./vault/keys.ts";
import { RUNNER_VERSION } from "./version.ts";
import { startDirectServer } from "./direct/server.ts";
import { Hosting, type HostingOptions } from "./hosting/index.ts";
import { hostingDir } from "./hosting/migrate.ts";
import { storeSource } from "./hosting/preflight.ts";
import { isInternalWorkspace, REMOTE_RUNS_WORKSPACE, REMOTE_SESSIONS_WORKSPACE, RemoteRunner, unpackArtifacts } from "./remote/run.ts";
import { RemoteSessions, remoteSessionNote, sessionRel } from "./remote/session.ts";
import { Link, nullChannel } from "./link.ts";
import { log, redact } from "./log.ts";
import { addToProcessPath, hostToolProbe, resolveToolPath } from "./tool-path.ts";
import { loadPersistedConfig, saveRotatedToken, updatePersistedConfig } from "./persist.ts";
import { ensureOwner, verifyOwner } from "./data-dir-owner.ts";
import { dataDirProblem } from "./data-dir-mount.ts";
import { PosixAccounts } from "./posix/accounts.ts";
import { initialPosixState, PosixAllocator } from "./posix/alloc.ts";
import { fetchPreview } from "./preview.ts";
import { checkInsightDisplay, queryInsight, runMonitor } from "./monitors.ts";
import { ActionsHost } from "./actions/index.ts";
import { BoxLoadSampler, boxProcesses, boxUsage, diskUsage, parseGpu } from "./usage.ts";
import { PtyRegistry } from "./pty/session.ts";
import { type BoxCliCall, BoxCliRelay } from "./box/cli-relay.ts";
import { TestRunTracker } from "./tests/progress.ts";
import { type ApiChannel, RpcError, RpcRegistry, type StreamContext } from "./rpc.ts";
import { type StateFile, stateFile } from "./state.ts";
import { SyncEngine } from "./sync/engine.ts";
import { runHousekeeping } from "./trash.ts";
import { LoopLag } from "./loop-lag.ts";
import { ReviewDigester } from "./review/digest.ts";
import { runAtCommit, runSuite } from "./tests/run.ts";
import { setNetworkPool } from "./net-pool.ts";
import { provisionWorkspace } from "./workspace/provision.ts";
import { restoreWorkspace } from "./workspace/restore.ts";
import { exportWorkspace, importWorkspace, manifestOf } from "./workspace/transfer.ts";

/** How long an agent turn whose link dropped keeps working for the API to attach again. */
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
	"git.status",
	"git.log",
	"git.show",
	"git.files",
	"git.diff",
	"review.digest",
	"history.status",
	"conflict.list",
	"conflict.read",
	"conflict.blob",
	"box.status",
	"container.status",
	"container.worktrees",
	"container.pathsExist",
	"repo.branches",
	"repo.blobs",
]);

const TURN_DETACHED_GRACE_MS = 5 * 60_000;
/** Events a detached turn keeps for the next stream; past it, streamed text goes first (each finished block repeats it). */
const TURN_MISSED_MAX = 2_000;
/** Memory kills kept while the link is down. */
const OOM_BACKLOG_MAX = 50;

/** An agent turn on this runner, and the stream of the API following it (none while the link is down). */
interface LiveTurn {
	sink: StreamContext | null;
	missed: AgentEvent[];
	grace: ReturnType<typeof setTimeout> | null;
	/** The exit code, once the turn is over and only its result waits for a stream. */
	ended: number | null;
	/** `keepRuns`: cut off rather than stopped by a person, so its `yard run` checks go on (`TurnRunner.runSession`). */
	cancel(keepRuns?: boolean): void;
	startNow(): void;
	stopTask(id: string): void;
	sendMessage(id: string, text: string): void;
	/** A terminal session's own chunks from the API (`AgentTerminalInput`). */
	input?(chunk: unknown): void;
}

/** How a running agent session is steered from its stream. */
type LiveControls = Pick<LiveTurn, "cancel" | "startNow" | "stopTask" | "sendMessage" | "input">;

export interface RunnerOptions {
	/** Host command runner; replaced in tests. */
	exec?: HostExec;
	/** Shorter document timers for tests. */
	docTimings?: { materializeMs?: number; autosaveMs?: number; pollMs?: number };
	/** Multiplies the sign-in drivers' waits; tests use a small value. */
	loginTimeScale?: number;
	/** A session after the first org's: the new token is saved by whoever holds the org list, not in this data directory. */
	onTokenRotated?: (previous: string | null, token: string) => void;
	/** Hosting's stand-ins in tests: Docker, the proxy, the health probe, ports. */
	hosting?: Partial<Pick<HostingOptions, "docker" | "proxy" | "probe" | "fetcher" | "pollMs" | "internalPort" | "edgePort" | "tunnelBackoffMs" | "edgeUsageMs">>;
	/** Local control of this machine, one per process and shared by its org sessions (`control/local-control.ts`). Left out: everything runs, as before local control. */
	control?: LocalControl;
}

/** Everything a runner is, assembled once. Later features register more RPC handlers on `registry`. */
export class Runner {
	readonly registry = new RpcRegistry();
	/** The org vaults this runner holds, in memory only (decision 22). */
	readonly vault: RunnerVault;
	/** Host commands (docker, nvidia-smi); replaced in tests. */
	private readonly exec: HostExec;
	readonly driver: BoxDriver;
	readonly boxes: BoxManager;
	/** This org's quota totals: boxes, apps, CPU and memory summed over its containers. */
	readonly quota: QuotaLedger;
	/** How busy this machine is, for the health card of every workspace it holds. */
	private readonly hostSampler: HostSampler;
	private readonly boxLoad: BoxLoadSampler;
	/** Holds new agent turns while the machine is overloaded (`load.ts`). */
	readonly load: LoadMonitor;
	readonly accounts: PosixAccounts;
	readonly git: Git;
	readonly gitOps: GitOps;
	private readonly reviewDigester: ReviewDigester;
	readonly ptys = new PtyRegistry();
	/** The `yard` command in boxes, answered through the link (`box.call`). */
	/** The `yard` command in boxes; a secret it writes is sealed here before it leaves the machine (decision 22). */
	readonly boxCli = new BoxCliRelay(async (params) => this.api.call("box.call", await this.sealBoxCall(params)));
	/** The test runs of each box (`yard run`), followed while they go and reported as `tests.progress`. */
	/** How late the event loop runs: logged when it stalls, sent with every pong (see loop-lag.ts). */
	readonly loopLag = new LoopLag();
	/** How the previous runner process ended, read by the CLI at startup: said in the hello until a welcome. */
	previousExit: LinkPreviousExit | null = null;
	/** Memory kills seen while the link was down, sent when it is back (newest `OOM_BACKLOG_MAX`). */
	private oomBacklog: BoxOom[] = [];
	/** Boxes whose containers ended without the runner stopping them, reported as `box.exited`. */
	readonly exits: BoxExitWatcher;
	private exitBacklog: BoxExited[] = [];
	/** Actions (docs/public/features/actions.md): their git repository, run folders and script steps, all in the workspace box. */
	readonly actions = new ActionsHost({
		driver: { exec: (...a) => this.driver.exec(...a), boxPath: (...a) => this.driver.boxPath(...a) } as BoxDriver,
		box: async (workspaceId) => {
			const account = this.account(workspaceId);
			return { spec: await this.boxes.ensure(this.boxes.spec(account, null)), home: account.home };
		},
		open: (sealed) => this.vault.openAll(sealed),
		emit: (payload) => this.api.emit("action.output", payload),
	});
	readonly testRuns = new TestRunTracker((report) => this.api.emit("tests.progress", report), undefined, { stalledMs: (ms) => this.loopLag.worstWithin(ms) });
	/** What a turn or terminal holds while it runs in a box: the `yard` command is answered, and test runs are followed. */
	private readonly boxWatch = {
		hold: (spec: BoxSpec) => {
			const cli = this.boxCli.hold(spec);
			const runs = this.testRuns.hold(spec);
			return () => {
				cli();
				runs();
			};
		},
	};
	readonly sync: SyncEngine;
	/** Workspaces whose home was recreated empty while a bucket copy exists; their sync waits for `workspace.restore`. */
	private readonly recovery: StateFile<{ held: Record<string, string> }>;
	readonly docs: DocStore;
	readonly conflicts: ConflictStore;
	readonly turns: TurnRunner;
	/** Memory kills in boxes, reported as `box.oom`. */
	readonly oom: OomWatcher;
	/** Memory check runs borrow (`yard run --memory`). */
	readonly headroom: MemoryHeadroom;
	/** The processes finished turns left in their boxes, followed until they end (`agent.background`). */
	readonly background: BackgroundWatcher;
	/** Private previews: HTTP and WebSockets to ports inside boxes (docs/previews.md). */
	readonly ports: BoxPortProxy;
	readonly logins: LoginManager;
	/** Refreshed agent credentials on their way back to the API (they wait here while the link is down). */
	readonly credentialReturns = new CredentialReturns(
		() => this.api,
		async (accountId, bundle) => {
			const targets = this.sealTargets.get(accountId);
			return targets?.length ? this.vault.sealBundle(targets, bundle) : null;
		},
	);
	/** The vaults each agent account's refreshed sign-in is sealed for (the latest turn's `sealTo`), by account id. */
	private readonly sealTargets = new Map<string, SealTarget[]>();
	link: Link | null = null;
	/** The direct endpoint, when this runner has its own address. */
	direct: ReturnType<typeof startDirectServer> | null = null;
	/** Hosting: apps behind this machine's proxy, and the public edge (docs/hosting.md). Off until the API configures it. */
	readonly hosting: Hosting;
	/** Remote runs (docs/runner.md → Remote runs): commands of other workspaces' projects of this org, run here. */
	readonly remote: RemoteRunner;
	/** Remote agent sessions (plan 20): agents of workspaces that live on other computers, each in its own folder here. */
	readonly sessions: RemoteSessions;
	/** Tests: pretend to be another machine. */
	deviceOverride: { machineId?: string | null; hostname?: string } | undefined;
	/** How handlers reach the API. A no-op until the link is up. */
	api: ApiChannel = nullChannel;
	/** Set by the daemon (`yard runner start`): installs the newest build and schedules the restart. Null in tests and checkouts. */
	/** Set by the daemon: restarts into the build already installed. Null in tests and checkouts. */
	selfRestart: ((force?: boolean) => Promise<{ restart: "service" | "container" | "self" }>) | null = null;
	selfUpdate: ((force?: boolean) => Promise<{ from: string; to: string; restart: "service" | "container" | "self" }>) | null = null;
	/** An update asked for "when idle" (`runner.update` with `whenIdle`): installed once nothing holds a box. Kept in memory only. */
	updatePending = false;
	/**
	 * A desktop runner's update waited 24 hours for the runner to be idle (`desktop-update.ts`): new turns and test runs
	 * wait (refused with `runner_updating`) while the running ones finish, then it installs.
	 */
	updateDrain = false;
	/** Told whenever `updatePending` changes (the daemon writes it into its status file). */
	onUpdatePending?: (pending: boolean) => void;

	constructor(
		readonly config: RunnerConfig,
		private readonly options: RunnerOptions = {},
	) {
		const exec = options.exec ?? hostExec;
		this.exec = exec;
		// One Docker daemon per machine: every network this process makes takes its subnet from the same pool.
		if (config.networkPool) setNetworkPool(config.networkPool);
		const dirs = paths(config);
		for (const dir of [config.homeRoot, dirs.state, dirs.run, dirs.archive, dirs.trash]) mkdirSync(dir, { recursive: true });

		this.driver =
			config.driver === "docker"
				? new DockerDriver(config.boxImage, exec, ensureOwner(orgRoot(config)).instanceId, dataDirProblem, config.dataDir, config.orgId)
				: new ProcessDriver(config.unsafeNoIsolation, {
						asWorkspaceUser: config.mode === "direct" && config.posixMode === "host",
						// Tests drive memory kills through a stand-in cgroup; a runner without the fake agent has none.
						fakeMemory: config.enableFakeAgent && config.mode !== "direct",
						// A runner installed in direct mode has no checkout next to it: `up` unpacks the helpers into the data directory.
						toolsDir: config.mode === "direct" ? directToolsDir(config.dataDir) : undefined,
						// Direct mode on Windows: commands are translated for Windows with the tools setup found.
						// Direct mode on Windows always gets its context: without the tools it throws rather than run `sh -c …`.
						windows: windowsDriverContext(config, { toolsDir: directToolsDir(config.dataDir), runner: compiled ? process.execPath : null, host: process.env, dataDir: config.dataDir, live: () => this.accounts?.workspaceIds() ?? null }),
					});
		// Boxes never reach the cloud metadata address (the machine's credentials); the first session sets it up.
		if (config.driver === "docker" && config.blockMetadata !== false && !config.secondary) void blockMetadata(exec);
		this.boxes = new BoxManager(config, this.driver);
		this.quota = new QuotaLedger(config.orgId ?? "default", config.quota);
		this.boxes.quota = this.quota;
		this.quota.onChange = () => this.api.emit("runner.quota", this.quota.report());
		this.boxes.onIdle = () => void this.installPendingUpdate();
		if (config.driver === "docker") this.boxes.sidecars = new DockerSidecars(exec, config.dataDir, DOCKER_SIDECAR_IMAGE, ensureOwner(orgRoot(config)).instanceId);
		this.hostSampler = new HostSampler(config.homeRoot);
		this.boxLoad = new BoxLoadSampler({ driver: this.driver, exec, running: () => this.boxes.runningSpecs(), limitsOf: (id) => this.boxes.limitsOf(id) });
		const cgroup = new CgroupReader();
		this.load = new LoadMonitor({ read: () => combine(this.hostSampler.load(), cgroup.sample()) });
		this.accounts = new PosixAccounts(config, new PosixAllocator(stateFile(dirs.state, "posix", initialPosixState())), exec);
		// Files the runner makes in a workspace stay writable to its group (its members), as everything a box makes does.
		if (config.posixMode !== "off") process.umask(0o002);
		this.boxes.members = (workspaceId) => this.accounts.membersOf(workspaceId);
		this.boxes.afterStart = (spec) => this.migrateShared(spec);
		const bundled = stateFile(dirs.state, "bundles", { heads: {} as Record<string, string> });
		this.recovery = stateFile(dirs.state, "recovery", { held: {} as Record<string, string> });
		this.git = new Git(this.driver);
		this.gitOps = new GitOps(this.git);
		this.reviewDigester = new ReviewDigester(this.git);
		this.sync = new SyncEngine({
			stateDir: dirs.state,
			held: (workspaceId) => !!this.recovery.get().held[workspaceId],
			homeMissing: (workspaceId) => {
				if (this.homeExpected(workspaceId)) this.api.emit("workspace.homeMissing", { workspaceId });
			},
			sign: (workspaceId, items) => this.api.call("storage.sign", { workspaceId, items }),
			bundle: async (account) => {
				const spec = await this.boxes.ensure(this.boxes.spec(account, null));
				const head = await this.gitOps.head(spec, account.home);
				const key = `${account.workspaceId}:workspace`;
				if (!head || bundled.get().heads[key] === head) return [];
				// A history that does not grow out of the backed-up one (a home re-initialised from nothing) must not replace it.
				const last = bundled.get().heads[key];
				if (last) {
					const related = await this.git.run(spec, account.home, ["merge-base", "--is-ancestor", last, head], { allowFail: true });
					if (related.code !== 0) {
						log.error("bundle_refused_unrelated", { workspaceId: account.workspaceId, last, head });
						return [];
					}
				}
				// Written through the box's run directory, which is outside the tracked tree.
				mkdirSync(join(spec.runDir, "bundles"), { recursive: true });
				this.accounts.chownTree(join(spec.runDir, "bundles"), account);
				const ok = await this.gitOps.bundle(spec, account.home, posix.join(this.driver.runPath(spec), "bundles", "workspace.bundle"));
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
		this.docs = new DocStore({
			dirFor: (ref) => {
				const account = this.account(ref.workspaceId);
				if (ref.sheet && !ref.container) return { account, dir: this.sheetDir(account, ref.sheet) };
				return { account, dir: resolveRoot(account, ref.container ? { workspaceId: ref.workspaceId, scope: "container", container: ref.container } : { workspaceId: ref.workspaceId, scope: "workspace" }) };
			},
			chown: (path, account) => this.accounts.chownTree(path, account),
			// A sheet is part of the workspace's history repo: committed from the home (one lock for the repo), restored on its own directory only.
			commit: async (ref, dir, message, author) => this.commitHistory(await this.boxFor(ref), ref.sheet ? this.account(ref.workspaceId).home : dir, message, author),
			restore: async (ref, dir, sha, author) => (ref.sheet ? this.gitOps.restorePathTo(await this.boxFor(ref), this.account(ref.workspaceId).home, sha, sheetPath(ref.sheet), author) : this.gitOps.restoreTo(await this.boxFor(ref), dir, sha, author)),
			head: async (ref, dir) => this.gitOps.head(await this.boxFor(ref), dir),
			emitUpdate: (ref, update) => this.api.emit("doc.update", { ...ref, update }),
			emitDirty: (ref, changes, blocks) => this.api.emit("canvas.dirty", { ...ref, changes, blocks }),
			emitHistory: (ref, head) => this.api.emit("history.changed", { ...ref, head }),
			emitProgress: (ref, progress) => {
				if (ref.container) this.api.emit("container.progress", { workspaceId: ref.workspaceId, container: ref.container, progress });
			},
			emitReport: (ref, report) => {
				if (ref.container) this.api.emit("container.report", { workspaceId: ref.workspaceId, container: ref.container, report });
			},
			touched: (account) => this.sync.schedule(account),
			// Only the workspace's own home: a project directory vanishing is a different problem.
			rootGone: (ref) => {
				if (!ref.container && !ref.sheet && this.homeExpected(ref.workspaceId)) this.api.emit("workspace.homeMissing", { workspaceId: ref.workspaceId });
			},
			conflict: (ref, account, input) =>
				void this.conflicts
					.create({
						account,
						container: ref.container,
						// Conflicts are kept per workspace or project: a sheet's file is named from the workspace home.
						path: ref.sheet ? `${sheetPath(ref.sheet)}/${input.path}` : input.path,
						kind: "text",
						source: "canvas",
						blockId: input.blockId,
						ours: { kind: "person", name: input.author.name === YARD_AUTHOR.name ? "The canvas" : input.author.name },
						theirs: this.diskActor(ref.workspaceId, ref.container),
						base: input.base,
						oursData: input.ours,
						theirsData: input.theirs,
						key: `canvas:${ref.container ?? ""}:${ref.sheet ? `${sheetPath(ref.sheet)}/` : ""}${input.path}`,
					})
					.catch((err) => log.warn("conflict_record_failed", { path: input.path, error: String(err) })),
			timings: options.docTimings,
		});
		this.conflicts = new ConflictStore({
			emitOpened: (conflict) => this.api.emit("conflict.opened", { workspaceId: conflict.workspaceId, conflict }),
			emitResolved: (workspaceId, id, resolution, by) => this.api.emit("conflict.resolved", { workspaceId, id, resolution, by }),
			chown: (path, account) => this.accounts.chownTree(path, account),
			flush: (ref) => this.docs.rescan(ref),
			// The canvas takes in what was written (a note) before the change is committed with everything else unsaved.
			commit: async (ref, message, author) => {
				await this.docs.rescan(ref);
				return this.docs.save(ref, message, author);
			},
			changed: (account, container, paths) => this.changed(account, container ? { workspaceId: account.workspaceId, scope: "container", container } : { workspaceId: account.workspaceId, scope: "workspace" }, paths),
		});
		this.turns = new TurnRunner({
			driver: this.driver,
			chown: (path) => this.chownAsRoot(path),
			concurrency: config.agentConcurrency,
			enableFake: config.enableFakeAgent,
			returnCredentials: (accountId, from, bundle, turnId) => this.credentialReturns.deliver(accountId, from, bundle, turnId),
			boxCli: this.boxWatch,
			load: this.load,
			settleMs: config.agentSettleMs,
			loadSettleMs: config.agentLoadSettleMs,
			oomSeen: (boxId, oomKills) => this.oom.seen(boxId, oomKills),
			stopGraceMs: config.backgroundStopGraceMs,
		});
		this.headroom = new MemoryHeadroom({ driver: this.driver, available: () => this.hostSampler.availableBytes(), loadOk: () => this.load.state === "ok" });
		this.oom = new OomWatcher({
			driver: this.driver,
			specs: () => this.boxes.knownSpecs(),
			busy: (boxId) => this.boxes.isBusy(boxId),
			turnIn: (boxId) => this.turns.turnIn(boxId),
			emit: (event) => {
				log.info("box_oom", { workspaceId: event.workspaceId, container: event.container, turnId: event.turnId });
				// Its record is gone from the box by now: while the link is down the kill waits here, and goes on reconnect.
				if (this.link?.connected) return this.api.emit("box.oom", event);
				this.oomBacklog = [...this.oomBacklog, event].slice(-OOM_BACKLOG_MAX);
			},
			pollMs: config.oomPollMs,
		});
		this.exits = new BoxExitWatcher({
			exec,
			specs: () => this.boxes.knownSpecs(),
			expected: (boxId) => this.boxes.expectsEnd(boxId),
			lost: (boxId) => this.boxes.lost(boxId),
			turnIn: (boxId) => this.turns.turnIn(boxId),
			emit: (event) => {
				if (this.link?.connected) return this.api.emit("box.exited", event);
				this.exitBacklog = [...this.exitBacklog, event].slice(-OOM_BACKLOG_MAX);
			},
		});
		this.ports = new BoxPortProxy(this.driver);
		this.background = new BackgroundWatcher(this.driver, (spec) => this.boxes.hold(spec.id, { kind: "background", workspaceId: spec.workspaceId, container: spec.container }), (report) => this.api.emit("agent.background", report), config.backgroundPollMs);
		this.load.onChange((reading) => {
			this.turns.loadChanged();
			this.api.emit("runner.load", { ...reading, running: this.turns.runningCount, queued: this.turns.queueLength });
		});
		// Every reading: pause idle boxes while critical, start the paused ones again once load is back to normal.
		this.load.onTick((reading) => void this.boxes.balance(reading.state, this.load.settings, this.turns.queueLength).catch((err) => log.warn("box_balance_failed", { error: String(err) })));
		// A check (`yard run`) still running keeps its box from the idle sweeper and from pausing under load.
		this.boxes.hasWork = async (spec) => yardRunWork((await readTaggedProcesses(this.driver, spec)) ?? [], null).length > 0;
		this.boxes.busyIdle = () => (this.turns.queueLength > this.turns.concurrency ? this.load.settings.busyIdleMinutes : null);
		this.logins = new LoginManager({
			driver: this.driver,
			// Sign-ins run in a box of their own, under an account that belongs to no workspace.
			sandbox: async () => this.boxes.ensure(this.boxes.spec(await this.accounts.ensureWorkspace({ workspaceId: "ws_agentlogin", orgId: "org_agentlogin" }), null)),
			chown: (path) => this.chownAsRoot(path),
			enableFake: config.enableFakeAgent,
			timeScale: options.loginTimeScale,
			ptys: this.ptys,
		});
		this.boxes.onStatus = (spec, running, info) => {
			// A box that starts has a new cgroup: its kill count starts again. One that stops gives back what it borrowed.
			this.oom.forget(spec.id);
			if (!running) void this.headroom.stopped(spec.id);
			if (!running) this.ports.forget(spec.id);
			if (!running) this.hosting?.boxStopped(spec.workspaceId, spec.container ?? null);
			this.api.emit("box.status", { boxId: spec.id, workspaceId: spec.workspaceId, container: spec.container, running, ...info });
		};

		this.hosting = new Hosting({
			dataDir: hostingDir(config.secondary ? orgRoot(config) : config.dataDir),
			org: config.orgId,
			quota: this.quota,
			local: config.hosting,
			api: () => this.api,
			runnerId: () => this.link?.runnerId ?? null,
			device: () => this.link?.deviceIdentity ?? null,
			keys: () => this.link?.directKeys ?? [],
			open: (v) => this.vault.open(v.sealed, v.aad),
			persistListen: (listen) => {
				const saved = loadPersistedConfig(config.dataDir)?.hosting ?? {};
				updatePersistedConfig(config.dataDir, { hosting: { ...saved, listen } });
			},
			// Published ports (docs/previews.md, Publishing a port) reach the box as a private preview does; never start it.
			boxes: {
				open: async (route) => {
					const spec = this.boxes.spec(this.account(route.workspaceId), route.container);
					if (!(await this.driver.running(spec.id))) return null;
					return { address: this.ports.address(spec, route.port), release: this.boxes.hold(spec.id) };
				},
				listening: async (route) => {
					const spec = this.boxes.spec(this.account(route.workspaceId), route.container);
					if (!(await this.driver.running(spec.id))) return null;
					return listBoxPorts(this.driver, spec);
				},
			},
			...options.hosting,
		});
		this.hosting.register(this.registry);
		this.remote = new RemoteRunner({
			driver: this.driver,
			// One account that belongs to no workspace: its box sees run directories only, never a workspace's files.
			box: async ({ gpu, kvm }) => {
				const account = await this.accounts.ensureWorkspace({ workspaceId: REMOTE_RUNS_WORKSPACE, orgId: "org_remoteruns" });
				const spec = await this.boxes.ensure(this.boxes.spec(account, null, { gpu, kvm }));
				return { spec, release: this.boxes.hold(spec.id) };
			},
			chown: (spec, path) => this.accounts.chownTree(path, this.account(spec.workspaceId)),
			emit: (name: "remote.log" | "remote.status", payload: never) => this.api.emit(name, payload),
		});
		this.sessions = new RemoteSessions({
			driver: this.driver,
			box: async ({ gpu, kvm }) => {
				const account = await this.accounts.ensureWorkspace({ workspaceId: REMOTE_SESSIONS_WORKSPACE, orgId: "org_remotesessions" });
				const spec = await this.boxes.ensure(this.boxes.spec(account, null, { gpu, kvm }));
				return { spec, release: this.boxes.hold(spec.id) };
			},
			home: () => this.accounts.lookup(REMOTE_SESSIONS_WORKSPACE)?.home ?? null,
			chown: (spec, path) => this.accounts.chownTree(path, this.account(spec.workspaceId)),
			// Kept as long as the runner keeps archived homes.
			keepDays: config.archiveDays,
		});
		this.vault = new RunnerVault(orgRoot(config), () => this.link?.runnerId ?? null);
		this.vault.register(this.registry);
		this.registerHandlers();

		// A workspace still mapped here whose files are gone is said out loud once, instead of as a stream of refused writes.
		for (const workspaceId of this.accounts.workspaceIds()) {
			// A workspace made before member uids gets its own group and a shared home (its files follow in its box).
			void this.accounts.upgradeWorkspace(workspaceId).catch((err) => log.warn("workspace_upgrade_failed", { workspaceId, error: String(err) }));
			if (isInternalWorkspace(workspaceId)) continue;
			const account = this.accounts.lookup(workspaceId);
			if (account && !existsSync(account.home)) {
				// A home under another folder than the configured one: the home root changed (a new `yard runner up` answer),
				// and the files may well still be in the old one.
				const movedFrom = resolve(dirname(account.home)) !== resolve(config.homeRoot) ? dirname(account.home) : null;
				log.error("workspace_home_missing", {
					workspaceId,
					home: account.home,
					...(movedFrom ? { oldHomeRoot: movedFrom, homeRoot: config.homeRoot } : {}),
					note: movedFrom
						? `the account is mapped to a home under ${movedFrom}, but this runner's home root is now ${config.homeRoot}; set it back (yard runner config) or move the files, before resetting the workspace's files in the app`
						: "the account is mapped but its files are gone; check <dataDir>/archive and <dataDir>/trash, or reset the workspace's files from its setup page in the app",
				});
			}
		}
		// No workspace mapped, but workspace files on the machine: this data directory was reset, copied or swapped.
		if (!this.accounts.workspaceIds().some((id) => !isInternalWorkspace(id))) {
			const count = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((name) => name.startsWith("yws-")).length : 0);
			const homes = count(config.homeRoot);
			const archived = count(dirs.archive);
			if (homes || archived) log.error("data_dir_looks_reset", { dataDir: config.dataDir, homes, archived, note: "state/posix.json lists no workspaces but workspace homes exist; do not re-provision them. See docs/runner.md → Recovering a workspace" });
		}
	}

	/**
	 * A box CLI request that carries a customer secret's value (`yard env set … --secret`) leaves with the value sealed
	 * to the workspace org's vault instead: the API stores what it cannot open.
	 */
	private async sealBoxCall(params: BoxCliCall): Promise<BoxCliCall> {
		const request = params.request;
		if (request.op !== "monitors.env.set" || !request.secret || typeof request.value !== "string") return params;
		const orgId = this.account(params.workspaceId).orgId;
		const vault = this.vault.forOrg(orgId);
		if (!vault) throw vaultMissing(null);
		return { ...params, request: { ...request, value: null, sealed: await sealSecret(vault, "org", orgId, request.value) } };
	}

	/** Shared-files migrations running, by workspace. */
	private readonly migrations = new Map<string, Promise<void>>();

	/**
	 * Once per workspace made before member uids: its files move to the workspace's group, become writable to it
	 * (`g=u`) and its directories setgid, so members working as their own uids keep every access the one workspace
	 * user had. Runs inside the box as the workspace user (never on the host, where a planted link could be
	 * followed), and in the background past a minute: a large home does not hold up the turn that started the box.
	 */
	private async migrateShared(spec: BoxSpec): Promise<void> {
		if (spec.workspaceId === "ws_agentlogin" || !this.accounts.needsSharedMigration(spec.workspaceId)) return;
		let running = this.migrations.get(spec.workspaceId);
		if (!running) {
			const script = 'cd "$1" || exit 1; chgrp -hR "$2" . 2>/dev/null; find . -xdev -type d -exec chmod g=u,g+s {} + 2>/dev/null; find . -xdev ! -type d ! -type l -exec chmod g=u {} + 2>/dev/null; exit 0';
			const base = asMember(spec, null);
			running = runInBox(this.driver, base, ["sh", "-c", script, "sh", this.driver.boxPath(base, base.home), String(base.gid)], { timeoutMs: 60 * 60_000, maxBytes: 64 * 1024 })
				.then((res) => {
					if (res.code !== 0) throw new Error(res.stderr.trim().slice(0, 300) || `exit ${res.code}`);
					this.accounts.markShared(spec.workspaceId);
					log.info("workspace_files_shared", { workspaceId: spec.workspaceId });
				})
				.catch((err) => log.warn("workspace_share_failed", { workspaceId: spec.workspaceId, error: String(err) }))
				.finally(() => this.migrations.delete(spec.workspaceId));
			this.migrations.set(spec.workspaceId, running);
		}
		await Promise.race([running, new Promise((r) => setTimeout(r, 60_000).unref?.())]);
	}

	/** The box spec a person's turn or terminal runs with: as their member uid, made the first time. Without a person, the workspace user. */
	private async asPerson(spec: BoxSpec, userId: string | undefined): Promise<BoxSpec> {
		if (!userId || spec.workspaceId === "ws_agentlogin") return spec;
		return asMember(spec, await this.accounts.ensureMember(spec.workspaceId, userId, { workspaceLink: this.driver.boxPath(spec, spec.home) }));
	}

	/** The account for a provisioned workspace, or a typed error the API can show. */
	account(workspaceId: string): WorkspaceAccount {
		const account = this.accounts.lookup(workspaceId);
		if (!account) throw new RpcError("workspace_not_provisioned", "This workspace is not on this computer.");
		return account;
	}

	owner(account: WorkspaceAccount): Owner {
		return { uid: account.uid, gid: account.gid, chown: this.config.posixMode !== "off" };
	}

	/** Resolves a root reference to its directory and the box that operates on it. */
	/**
	 * The tree of `origin/<branch>` in a workspace's own copy of a repository, as it was last fetched (an environment's
	 * source, docs/hosting.md, Environments). The name is checked before git sees it; `branch_not_found` when the
	 * remote has no such branch (any more).
	 */
	async branchTree(spec: BoxSpec, root: string, branch: string): Promise<string> {
		if (!isGitBranchName(branch)) throw new RpcError("invalid_branch", "Not a branch name.");
		const format = await this.git.run(spec, root, ["check-ref-format", "--branch", branch], { allowFail: true });
		if (format.code !== 0) throw new RpcError("invalid_branch", "Not a branch name.");
		const found = await this.git.run(spec, root, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}^{tree}`], { allowFail: true });
		const tree = found.stdout.trim();
		if (found.code !== 0 || !/^[0-9a-f]{40,64}$/.test(tree)) throw new RpcError("branch_not_found", `The branch ${branch} is not on the remote (as last fetched).`);
		return tree;
	}

	async rooted(ref: RootRef): Promise<{ account: WorkspaceAccount; root: string; spec: BoxSpec }> {
		const account = this.account(ref.workspaceId);
		const root = resolveRoot(account, ref);
		// Primary clones are operated on from the workspace box; containers from their own.
		const spec = await this.boxes.ensure(this.boxes.spec(account, ref.scope === "workspace" || ref.scope === "repo" ? null : (ref.container ?? null)));
		return { account, root, spec };
	}

	/** Ownership for files under a box's run directory, by the box they belong to. */
	private readonly runOwners = new Map<string, WorkspaceAccount>();

	/** The load gate's settings, from `runner.setLoadPolicy` or a turn. Not saved on the machine: the API sends them with every turn. */
	setLoadPolicy(policy: LoadPolicy): void {
		const before = JSON.stringify(this.load.settings);
		this.load.setPolicy(policy);
		this.turns.setMaxQueueWait(policy.maxQueueWaitMinutes);
		if (JSON.stringify(policy) !== before) log.info("load_policy_set", { ...policy });
	}

	private chownAsRoot(path: string): void {
		for (const [runDir, account] of this.runOwners) if (path.startsWith(runDir)) return this.accounts.chownTree(path, account);
	}

	private containerDeps(): ContainerDeps {
		return {
			boxes: this.boxes,
			git: this.git,
			gitOps: this.gitOps,
			docs: this.docs,
			owner: (a) => this.owner(a),
			chown: (path, a) => this.accounts.chownTree(path, a),
			trashDir: paths(this.config).trash,
			conflicts: this.conflicts,
		};
	}

	/** Who last saved a file through the API, and what they saved: the other side of a later conflict, while it is still theirs. Forgotten on restart. */
	private readonly lastWriters = new Map<string, { actor: ConflictActor; digest: string }>();

	/** Agent turns running now, by `<workspace>:<container slug>`: who else changed a file on disk. */
	private readonly turnsIn = new Map<string, number>();

	/** Cancel functions of agent turns running now, by `<workspace>:<container slug>`. */
	private readonly turnCancels = new Map<string, Set<() => void>>();

	/** Agent terminal sessions whose CLI has not started yet, by terminal id: attaching to one waits for it. */
	private readonly startingTerminals = new Set<string>();

	/** Agent turns by turn id, from their start until a stream has their end (or nobody came back for it). */
	private readonly liveTurns = new Map<string, LiveTurn>();

	/** Workspaces being archived or removed right now: their homes are going away on purpose. */
	private readonly leaving = new Set<string>();

	/** Workspaces frozen for a move to another runner: their files must stay as they are while they are copied. */
	private readonly frozen = new Set<string>();

	/** Refuses a call that could change a frozen workspace's files or start something in it. */
	private refuseFrozen(name: string, params: unknown): void {
		if (!this.frozen.size || WHILE_FROZEN.has(name)) return;
		const p = params as { workspaceId?: unknown; root?: { workspaceId?: unknown }; from?: { workspaceId?: unknown }; to?: { workspaceId?: unknown } };
		for (const id of [p.workspaceId, p.root?.workspaceId, p.from?.workspaceId, p.to?.workspaceId]) {
			if (typeof id === "string" && this.frozen.has(id)) throw new RpcError("workspace_frozen", "This workspace is being moved to another computer and is read-only until the move is done.");
		}
	}

	/** Who changed a file on disk in this workspace or project, as well as can be told: its agent when a turn is running. */
	diskActor(workspaceId: string, container: string | null): ConflictActor {
		const busy = (this.turnsIn.get(`${workspaceId}:${container ?? ""}`) ?? 0) > 0;
		return busy ? { kind: "agent", name: "Agent", ...(container ? { container } : {}) } : { kind: "disk", name: "A change on disk", ...(container ? { container } : {}) };
	}

	/** The running box a canvas document's git commands execute in. */
	private boxFor(ref: { workspaceId: string; container: string | null }): Promise<BoxSpec> {
		return this.boxes.ensure(this.boxes.spec(this.account(ref.workspaceId), ref.container));
	}

	/** Workspaces whose history repo is known to track `sheets/` (homes made before sheets existed get the new exclude list once). */
	private readonly sheetsTracked = new Set<string>();
	/** History repos already told to leave `node_modules` out, this process. */
	private readonly dependenciesExcluded = new Set<string>();

	/** A commit of a history repo (a workspace's or a project's own), never of a worktree: dependencies stay out of it. */
	private async commitHistory(spec: BoxSpec, dir: string, message: string, author: GitAuthor): Promise<string | null> {
		if (!this.dependenciesExcluded.has(dir)) {
			await this.gitOps.excludeDependencies(spec, dir);
			this.dependenciesExcluded.add(dir);
		}
		return this.gitOps.commitAll(spec, dir, message, author);
	}

	/**
	 * A sheet's directory, `~/sheets/<id>`, made on first use. The id was checked by `DocRef`. The history repo of a
	 * home made before sheets existed learns to track them here.
	 */
	private sheetDir(account: WorkspaceAccount, sheet: string): string {
		const dir = safeMkdir(account.home, sheetPath(sheet));
		this.accounts.chownTree(dir, account);
		if (!this.sheetsTracked.has(account.workspaceId)) {
			const current = safeReadText(account.home, ".git/info/exclude");
			if (current !== null && !current.split("\n").includes("!/sheets")) safeWrite(account.home, ".git/info/exclude", `${WORKSPACE_EXCLUDE}\n`);
			this.sheetsTracked.add(account.workspaceId);
		}
		return dir;
	}

	/** A deleted sheet: its document is closed and its directory moved under `.yard/archive/sheets/`, then committed. */
	private async archiveSheet(workspaceId: string, sheet: string, author: GitAuthor): Promise<void> {
		const account = this.account(workspaceId);
		await this.docs.closeSheet(workspaceId, sheet);
		const from = sheetPath(sheet);
		if (statPath(account.home, from) === null) return;
		// What only the live document needed is not kept: the files are what the history holds.
		for (const rel of [".yard/docs", ".yard/run", ".yard/snapshot.json", ".yard/conflicts"]) removePath(account.home, `${from}/${rel}`);
		const to = archivedSheetPath(sheet);
		if (statPath(account.home, to) !== null) removePath(account.home, to);
		movePath(account.home, from, to, this.owner(account));
		const head = await this.commitHistory(await this.boxFor({ workspaceId, container: null }), account.home, "Delete sheet", author);
		if (head) this.committed(account, { workspaceId, scope: "workspace" }, head);
	}

	/** True when a workspace's home should be there: mapped here and not being archived or removed. */
	private homeExpected(workspaceId: string): boolean {
		return !this.leaving.has(workspaceId) && !!this.accounts.lookup(workspaceId);
	}

	/** Cancels running agent turns (all of a workspace, or one container's) and waits a moment for them to end as cancelled. */
	private async stopTurns(workspaceId: string, container?: string | null): Promise<void> {
		const keys = [...this.turnCancels.keys()].filter((k) => (container === undefined ? k.startsWith(`${workspaceId}:`) : k === `${workspaceId}:${container ?? ""}`));
		for (const k of keys) for (const cancel of this.turnCancels.get(k) ?? []) cancel();
		// cancel() sends SIGTERM, then SIGKILL after 2s; give it that long plus a margin.
		const deadline = Date.now() + 4_000;
		while (keys.some((k) => (this.turnsIn.get(k) ?? 0) > 0) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
	}

	/**
	 * Before a turn starts in a box: processes earlier sessions left there are stopped, so they do not compete with
	 * this one for ports, the database and memory. A process is left alone while its turn runs on this runner, or when
	 * its turn's background work is still collected (`keep`: this chat's own, and what other chats of the project
	 * track). A check (`yard run`) still running is never a leftover, whichever turn started it, and neither are the
	 * shells it runs under (a signal to their group would reach it): it ends by itself, by its `--timeout`, or when a
	 * person stops it. The chat is told every process that was stopped.
	 */
	private async stopLeftovers(spec: BoxSpec, turnId: string, keep: string[], emit: (event: AgentEvent) => void, supersedes?: string): Promise<string[]> {
		try {
			const kept = new Set([turnId, ...keep]);
			const all = await listTaggedProcesses(this.driver, spec);
			const checks = yardRunWork(all, null);
			const runs = new Set(checks.map((t) => t.pid));
			// The shells above a check, up its parent chain.
			for (const check of checks) {
				for (let up = all.find((p) => p.pid === check.ppid && p.turn === check.turn); up && !runs.has(up.pid); up = all.find((p) => p.pid === up!.ppid && p.turn === up!.turn)) runs.add(up.pid);
			}
			if (supersedes) log.info("turn_carries_on", { turn: turnId, from: supersedes, checks: checks.filter((t) => t.turn === supersedes).length });
			const left = all.filter((t) => !kept.has(t.turn) && !this.liveTurns.has(t.turn) && !runs.has(t.pid));
			if (!left.length) return [];
			this.background.stopped(spec, left.map((t) => `${t.turn}:${t.pid}`), "Yard");
			const stopped = await stopProcesses(this.driver, spec, left.map((t) => t.pid), this.config.backgroundStopGraceMs);
			// Named by what was started: a process below another one stopped goes with it.
			const named = stopped.filter((t) => !stopped.some((o) => o.pid === t.ppid && o.turn === t.turn));
			log.info("turn_leftovers_stopped", { turn: turnId, box: spec.id, count: stopped.length });
			if (named.length) emit({ type: "cleanup", stopped: named.map((t) => ({ command: t.args })) });
			return named.map((t) => t.args);
		} catch (err) {
			log.warn("turn_leftovers_failed", { turn: turnId, box: spec.id, error: String(err) });
			return [];
		}
	}

	/** Stops and removes every box of a workspace. Agents at work there are cancelled first, so their turns end as stopped rather than killed. */
	private async removeBoxes(workspaceId: string): Promise<void> {
		await this.stopTurns(workspaceId);
		for (const id of await this.driver.list()) {
			if (id === `ws-${workspaceId}` || id.startsWith(`ctr-${workspaceId}-`)) await this.boxes.remove(id).catch((err) => log.warn("box_remove_failed", { id, error: String(err) }));
		}
	}

	/** Like `rooted` but without starting a box, for plain file access. */
	/** A remote URL the API sent for a push: https (a local path only under the test driver), no credentials in it. */
	private remoteUrl(raw: string): string {
		let url: URL;
		try {
			url = new URL(raw);
		} catch {
			throw new RpcError("invalid_url", "invalid remote url");
		}
		if (url.protocol !== "https:" && !(url.protocol === "file:" && this.config.driver === "process")) throw new RpcError("invalid_url", "the remote must use https");
		if (url.username || url.password) throw new RpcError("invalid_url", "credentials do not belong in the remote url");
		return url.toString();
	}

	/** A fetch's credentials with the URL they may be sent to checked like a push's (`remoteUrl`). */
	private gitAuth<T extends { url?: string } | undefined>(auth: T): T {
		if (!auth?.url) return auth;
		return { ...auth, url: this.remoteUrl(auth.url) };
	}

	located(ref: RootRef): { account: WorkspaceAccount; root: string } {
		const account = this.account(ref.workspaceId);
		return { account, root: resolveRoot(account, ref) };
	}

	private registerHandlers(): void {
		const r = this.registry;
		r.guard = (name, params) => {
			this.refuseFrozen(name, params);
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

		r.method("workspace.provision", (p) => provisionWorkspace({ accounts: this.accounts, boxes: this.boxes, gitOps: this.gitOps, owner: (a) => this.owner(a) }, p));
		// The sign-in sandbox has an account too, but it is not a workspace.
		r.method("workspace.list", () => ({ workspaceIds: this.accounts.workspaceIds().filter((id) => !isInternalWorkspace(id)) }));
		// Remote runs: a project of another workspace of this org runs a command here; its output comes back into the
		// project through the workspace's runner (docs/runner.md → Remote runs).
		r.method("remote.run", (p) => this.remote.start(p));
		r.method("remote.cancel", (p) => this.remote.cancel(p.runId));
		r.method("container.remoteArtifacts", async (p) => {
			const { account, root } = this.located({ workspaceId: p.workspaceId, scope: "container", container: p.slug });
			const written: string[] = [];
			const result = await unpackArtifacts(p, (rel, data) => {
				ensureDir(root, dirnameRel(root, assertChildOfRoot(root, rel)), this.owner(account));
				written.push(safeWrite(root, rel, data));
			});
			for (const path of written) this.accounts.chownTree(path, account);
			this.changed(account, { workspaceId: p.workspaceId, scope: "container", container: p.slug }, [`.yard/remote/${p.runId}`, ...result.screenshots]);
			return result;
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

		r.method("fs.list", (p) => listDir(this.located(p.root).root, p.path, { recursive: p.recursive, includeHidden: p.includeHidden }));
		r.method("fs.stat", (p) => {
			const entry = statPath(this.located(p.root).root, p.path);
			return { exists: !!entry, entry };
		});
		r.method("fs.read", (p) => readFile(this.located(p.root).root, p.path, p.maxBytes, p.encoding === "base64"));
		r.method("fs.write", async (p) => {
			const { account, root } = this.located(p.root);
			const writerKey = `${p.root.workspaceId}:${p.root.scope}:${p.root.container ?? ""}:${p.root.repo ?? ""}:${p.path}`;
			// Only recent saves matter; the oldest are let go.
			if (this.lastWriters.size > 5000) for (const key of [...this.lastWriters.keys()].slice(0, 1000)) this.lastWriters.delete(key);
			// Written from a known starting point (an editor that loaded the file): merged with whatever changed it since.
			if (p.base !== undefined && p.encoding === "utf8") {
				const incoming = Buffer.from(p.content, "utf8");
				const current = safeRead(root, p.path, 64 * 1024 * 1024);
				const outcome = decide(p.path, Buffer.from(p.base, "utf8"), current, incoming);
				if (outcome.action === "keep") return { size: current?.length ?? 0, merged: 0 };
				if (outcome.action === "conflict" && current) {
					const written = this.lastWriters.get(writerKey);
					const container = p.root.scope === "container" ? (p.root.container ?? null) : null;
					const at = p.root.scope === "workspace" || p.root.scope === "container" ? container : null;
					// Conflicts are kept for a workspace's or a project's own files; a worktree's file has git for that.
					if (at !== null || p.root.scope === "workspace") {
						const record = await this.conflicts.create({
							account,
							container: at,
							path: p.path,
							kind: outcome.kind,
							source: "save",
							blockId: this.docs.blockAt({ workspaceId: account.workspaceId, container: at }, p.path),
							// Whoever saved what is there now, if it is still exactly what they saved; else whatever changed it on disk.
							ours: written && written.digest === digest(current) ? written.actor : this.diskActor(account.workspaceId, at),
							theirs: p.actor ?? { kind: "person", name: "Someone" },
							base: p.base,
							oursData: current,
							theirsData: incoming,
							key: `save:${at ?? ""}:${p.path}:${p.actor?.userId ?? ""}`,
						});
						return { size: 0, merged: 0, conflicts: [record] };
					}
				}
				if (outcome.action === "write") {
					const result = writeFile(root, p.path, outcome.data.toString("utf8"), "utf8", this.owner(account));
					if (p.actor) this.lastWriters.set(writerKey, { actor: p.actor, digest: digest(outcome.data) });
					this.changed(account, p.root, [p.path]);
					return { ...result, merged: outcome.merged ? 1 : 0 };
				}
			}
			const result = writeFile(root, p.path, p.content, p.encoding, this.owner(account));
			if (p.actor) this.lastWriters.set(writerKey, { actor: p.actor, digest: digest(Buffer.from(p.content, p.encoding)) });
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
		r.method("fs.transfer", async (p) => {
			if (p.from.workspaceId !== p.to.workspaceId) throw new RpcError("invalid_params", "both ends must be in one workspace");
			const from = this.located(p.from);
			const to = this.located(p.to);
			const back = await this.transferBack(p.from, p.fromPath, p.to, p.toDir, p.move, p.actor);
			if (back) return back;
			const result = transferPath(from.root, p.fromPath, to.root, p.toDir, { move: p.move, owner: this.owner(to.account) });
			this.changed(to.account, p.to, [result.path]);
			if (p.move) this.changed(from.account, p.from, [p.fromPath]);
			// A workspace file copied into a project: where it came from and what it was, so bringing it back can merge.
			if (p.from.scope === "workspace" && p.to.scope === "container" && p.to.container && result.files === 1) {
				const data = safeRead(to.root, result.path, 64 * 1024 * 1024);
				if (data) recordOrigin(to.root, result.path, p.fromPath, data, (abs) => this.accounts.chownTree(abs, to.account));
			}
			return result;
		});
		r.method("conflict.list", (p) => ({ conflicts: this.conflicts.list(this.account(p.workspaceId)) }));
		r.method("conflict.read", (p) => this.conflicts.read(this.account(p.workspaceId), p.id));
		r.method("conflict.blob", (p) => this.conflicts.readBlob(this.account(p.workspaceId), p.id, p.side));
		r.method("conflict.resolve", (p) => this.conflicts.resolve(this.account(p.workspaceId), p.id, p.resolution, p.author));

		r.method("fs.remove", (p) => {
			const { account, root } = this.located(p.root);
			removePath(root, p.path);
			this.changed(account, p.root, [p.path]);
			return { ok: true as const };
		});
		r.method("fs.grep", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			// Fixed-string search. The query is a positional argument (never part of the script), and `--` / `-e`
			// keep one that starts with a dash from being read as a flag. ripgrep where there is one (the box
			// image has it); otherwise git's own grep, which is always there, also honours .gitignore, and
			// behaves the same on every platform (plain `grep` does not: BusyBox lacks half the flags).
			// A workspace's or container's own directory is searched as it is on disk, like `git.files` lists it: its
			// history repo excludes everything but the canvas and the spec (`.git/info/exclude`), which would hide
			// every file an agent or a person put next to them. A workspace's clones are roots of their own.
			const own = p.root.scope === "workspace" || p.root.scope === "container";
			const rgOwn = own ? ` --no-ignore-exclude${p.root.scope === "workspace" ? ` -g '!/repos/' -g '!/${ARCHIVED_DIR}/'` : ""}` : "";
			const gitOwn = own ? " --no-exclude-standard" : "";
			const gitSkip = p.root.scope === "workspace" ? ` ':!repos' ':!${ARCHIVED_DIR}'` : "";
			const script =
				`if command -v rg >/dev/null 2>&1; then exec rg --line-number --no-heading --color never --max-columns 300 --fixed-strings --max-count 50${rgOwn} -- "$1" .; ` +
				`else exec git grep --no-color -nIF --untracked${gitOwn} --max-count 50 -e "$1" -- .${gitSkip}; fi`;
			const res = await runInBox(this.driver, spec, ["sh", "-c", script, "sh", p.query], {
				cwd: root,
				timeoutMs: 20_000,
				maxBytes: 2 * 1024 * 1024,
			});
			const matches: { path: string; line: number; text: string }[] = [];
			for (const line of res.stdout.split("\n")) {
				// ripgrep prefixes paths with `./`; git grep does not.
				const m = line.match(/^(?:\.\/)?(.+?):(\d+):(.*)$/);
				if (m) matches.push({ path: m[1]!, line: Number(m[2]), text: m[3]!.slice(0, 300) });
				if (matches.length >= p.maxResults) break;
			}
			return { matches, truncated: res.truncated || matches.length >= p.maxResults };
		});

		r.method("git.status", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return this.gitOps.status(spec, root, p.base);
		});
		r.method("git.log", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return { commits: await this.gitOps.log(spec, root, p.limit, p.range) };
		});
		r.method("git.files", async (p) => {
			// A workspace's or container's own directory is listed as it is on disk: its history repo tracks only the
			// canvas and the spec, so asking git would hide what an agent or a person put next to them. No box is needed
			// for that either. Clones and worktrees are listed by git, which knows what they ignore.
			if (p.root.scope === "workspace" || p.root.scope === "container") {
				const root = resolveRoot(this.account(p.root.workspaceId), p.root);
				return listFiles(root, { skip: [".yard/docs", ".yard/run", ".yard/snapshot.json", ".yard/conflicts", ".yard/bases", USER_HOME_DIR, ...(p.root.scope === "workspace" ? ["repos", ARCHIVED_DIR] : [])] });
			}
			const { root, spec } = await this.rooted(p.root);
			// A repository whose clone has not landed yet has no files, which is no failure: git could not even start in it.
			if (p.root.scope === "repo" && !existsSync(root)) return { files: [], truncated: false };
			return this.gitOps.files(spec, root);
		});
		r.method("git.rebaseFollowUp", async (p) => {
			const { account, root, spec } = await this.rooted(p.root);
			const result = await this.gitOps.rebaseFollowUp(spec, root, { onto: p.onto, upstream: p.upstream, branch: p.branch, author: p.author, auth: { ...p.auth, url: this.remoteUrl(p.url) }, url: this.remoteUrl(p.url) });
			this.gitMoved(account, p.root);
			return result;
		});
		r.method("git.show", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return this.gitOps.show(spec, root, p.ref, p.path);
		});
		r.method("git.diffFiles", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return { files: await this.gitOps.diffFiles(spec, root, p.target) };
		});
		r.method("git.diff", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return this.gitOps.diff(spec, root, p.target, p.path, p.maxLines);
		});
		r.method("review.digest", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return this.reviewDigester.compute(spec, root, p.base);
		});
		r.method("git.commit", async (p) => {
			const { account, root, spec } = await this.rooted(p.root);
			// A half-done merge is not committed from the Git tab by accident: it is finished or aborted on purpose.
			const sha = p.root.scope === "worktree" ? await this.gitOps.commitAll(spec, root, p.message, p.author ?? YARD_AUTHOR, { refuseMidOperation: true }) : await this.commitHistory(spec, root, p.message, p.author ?? YARD_AUTHOR);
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
		r.method("git.revertHunk", async (p) => {
			if (p.root.scope === "repo") throw new RpcError("read_only", "Reference clones are read-only.");
			const { account, root, spec } = await this.rooted(p.root);
			if (!isRepoPath(p.path)) throw new RpcError("invalid_path", "invalid path");
			// The folders on the way must stay inside the checkout, and the file itself is a file, not a link out of it.
			const entry = assertEntryUnderRoot(root, p.path);
			if (existsSync(entry) && lstatSync(entry).isSymbolicLink()) throw new RpcError("invalid_path", "That path is a symbolic link.");
			await this.gitOps.revertHunk(spec, root, p.path, p.hunk);
			this.changed(account, p.root, [p.path]);
			return { ok: true as const };
		});
		r.method("git.push", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return { branch: await this.gitOps.push(spec, root, p.auth, this.remoteUrl(p.url), p.branch) };
		});
		r.method("git.fetch", async (p) => {
			const { account, root, spec } = await this.rooted(p.root);
			await this.gitOps.fetch(spec, root, { auth: this.gitAuth(p.auth) });
			this.gitMoved(account, p.root);
			return { ok: true as const };
		});
		r.method("git.pull", async (p) => {
			const { account, root, spec } = await this.rooted(p.root);
			const result = await this.gitOps.pull(spec, root, { auth: this.gitAuth(p.auth) });
			this.gitMoved(account, p.root);
			return result;
		});
		r.method("git.updateFromBase", async (p) => {
			const { account, root, spec } = await this.rooted(p.root);
			const result = await this.gitOps.updateFromBase(spec, root, p.base, p.author, { auth: this.gitAuth(p.auth) });
			this.gitMoved(account, p.root);
			return result;
		});
		r.method("git.conflictPreview", async (p) => {
			const { root, spec } = await this.rooted(p.root);
			return this.gitOps.conflictPreview(spec, root, p.base);
		});
		r.method("git.abort", async (p) => {
			const { account, root, spec } = await this.rooted(p.root);
			const aborted = await this.gitOps.abort(spec, root);
			this.gitMoved(account, p.root);
			return { aborted };
		});

		r.method("tests.run", async (p) => {
			if (p.checkout) {
				// A baseline: the workspace's clone at a commit, in the workspace's box.
				if (p.root.scope !== "repo" || !p.root.repo) throw new RpcError("invalid_root", "A run at a commit names the repository's clone.");
				const { root, spec } = await this.rooted(p.root);
				const told = { origin: p.origin ?? "baseline", repo: p.root.repo, emit: (run: TestRun) => this.api.emit("tests.progress", { workspaceId: spec.workspaceId, container: spec.container, run }) };
				return runAtCommit({ driver: this.driver, git: this.git, gitOps: this.gitOps }, spec, root, p.root.repo, p.checkout, p.setup, p.commands, told);
			}
			if (p.root.scope !== "worktree") throw new RpcError("invalid_root", "A project's run names its worktree.");
			const { root, spec } = await this.rooted(p.root);
			const status = await this.gitOps.status(spec, root);
			const told = { origin: "compare" as const, repo: p.root.repo ?? "", emit: (run: TestRun) => this.api.emit("tests.progress", { workspaceId: spec.workspaceId, container: spec.container, run }) };
			const ran = await runSuite(this.driver, spec, root, p.setup, p.commands, told);
			return { head: status.head, dirty: status.dirty > 0, conflict: false, ...ran };
		});

		r.method("doc.load", (p) => this.docs.state(p));
		r.method("doc.apply", async (p) => {
			await this.docs.apply(p, p.update, p.author);
			return { ok: true as const };
		});
		r.method("doc.adopt", async (p) => {
			await this.docs.adopt(p, p.state);
			return { ok: true as const };
		});
		r.method("history.save", async (p) => ({ sha: await this.docs.save(p, p.message ?? "", p.author) }));
		r.method("history.restore", async (p) => ({ sha: await this.docs.restore(p, p.sha, p.author) }));
		r.method("history.status", (p) => this.docs.status(p));
		r.method("doc.migrateDocs", async (p) => ({ made: await this.docs.migrateDocs(p, p.tabs) }));
		r.method("doc.archive", async (p) => {
			await this.archiveSheet(p.workspaceId, p.sheet, p.author);
			return { ok: true as const };
		});
		r.method("history.push", async (p) => {
			const { root, spec } = await this.rooted({ workspaceId: p.workspaceId, scope: p.container ? "container" : "workspace", container: p.container ?? undefined });
			await this.git.run(spec, root, ["push", "-q", this.remoteUrl(p.url), `HEAD:refs/heads/${assertBranch(p.branch)}`], { auth: p.auth, timeoutMs: 5 * 60_000 });
			return { ok: true as const };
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

		r.method("storage.pull", async (p) => {
			const { account, root } = this.located(p.root);
			const target = assertChildOfRoot(root, p.path);
			const url = new URL(p.url);
			if (url.protocol !== "https:" && url.protocol !== "http:") throw new RpcError("invalid_url", "invalid url");
			const res = await fetch(url);
			if (!res.ok || !res.body) throw new RpcError("download_failed", `download failed with ${res.status}`);
			ensureDir(root, dirnameRel(root, target), this.owner(account));
			// Written beside the target and renamed through the opened parent: never through a planted symlink.
			const size = await safeWriteStream(root, p.path, res.body);
			this.accounts.chownTree(target, account);
			this.changed(account, p.root, [p.path]);
			return { size };
		});
		r.method("sync.now", async (p) => {
			const result = await this.sync.sync(this.account(p.workspaceId));
			return { uploaded: result.uploaded, bytes: result.bytes };
		});

		r.method("container.create", async (p) => {
			const account = this.account(p.workspaceId);
			await this.findTools();
			const created = await createContainer(this.containerDeps(), account, { ...p, repos: p.repos.map((repo) => ({ ...repo, auth: this.gitAuth(repo.auth) })) });
			this.sync.schedule(account);
			return { path: created.path, ...(created.warnings.length ? { warnings: created.warnings.map((w) => ({ repo: w.repo, text: w.text.slice(0, 600) })) } : {}) };
		});
		r.method("link.preview", async (p) => {
			const account = this.account(p.workspaceId);
			return fetchPreview(this.driver, await this.boxes.ensure(this.boxes.spec(account, null)), p.url);
		});
		r.method("monitor.run", async (p) => {
			const account = this.account(p.workspaceId);
			// Sealed secrets are opened here, in this process, just before the run that needs them (decision 22).
			const env = { ...p.env, ...(await this.vault.openAll(p.sealedEnv)) };
			const spec = await this.boxes.ensure(this.boxes.spec(account, null));
			return runMonitor(this.driver, spec, { ...p, env, sealedEnv: undefined }, (step) => this.api.emit("monitor.step", { workspaceId: p.workspaceId, runId: p.runId, step }));
		});
		// A mod's http step: secrets opened here just before the call, hosts checked on every hop (plan 04).
		r.method("mods.http", async (p) => {
			this.account(p.workspaceId);
			return modsHttp({ open: (sealed, aad) => this.vault.open(sealed, aad) }, p);
		});
		// A mod's script step, in a sandboxed job of the workspace's box; and its OAuth tokens, sealed here (plan 16).
		r.method("mods.script", async (p) => {
			const account = this.account(p.workspaceId);
			return modsScript({ open: (sealed, aad) => this.vault.open(sealed, aad), driver: this.driver, box: () => this.boxes.ensure(this.boxes.spec(account, null)) }, p);
		});
		r.method("mods.oauth", async (p) => {
			this.account(p.workspaceId);
			return modsOauth({ open: (sealed, aad) => this.vault.open(sealed, aad) }, p);
		});
		r.method("actions.git", (p) => this.actions.git(p));
		r.method("actions.prepare", (p) => this.actions.prepare(p));
		r.method("actions.step", (p) => this.actions.step(p));
		r.method("actions.outputs", (p) => this.actions.outputs(p));
		r.method("actions.cancel", async (p) => this.actions.cancel(p));
		r.method("actions.sweep", (p) => this.actions.sweep(p));
		r.method("actions.tool", (p) => this.actions.installTool(p));
		r.method("actions.folders", (p) => this.actions.folderSizes(p));
		r.method("insight.query", async (p) => {
			const account = this.account(p.workspaceId);
			const url = p.sealedUrl ? await this.vault.open(p.sealedUrl.sealed, p.sealedUrl.aad) : p.url;
			if (!url) throw new RpcError("invalid_params", "insight.query needs a connection URL");
			if (p.sealedUrl && p.display) checkInsightDisplay(url, p.display);
			return queryInsight(this.driver, await this.boxes.ensure(this.boxes.spec(account, null)), { ...p, url });
		});
		r.method("container.close", async (p) => {
			await closeContainer(this.containerDeps(), this.account(p.workspaceId), p);
			return { ok: true as const };
		});
		r.method("container.reopen", async (p) => {
			await reopenContainer(this.containerDeps(), this.account(p.workspaceId), p);
			return { ok: true as const };
		});
		r.method("container.dropWorktrees", async (p) => {
			await dropWorktrees(this.containerDeps(), this.account(p.workspaceId), p);
			return { ok: true as const };
		});
		r.method("container.restoreWorktrees", async (p) => {
			await restoreWorktrees(this.containerDeps(), this.account(p.workspaceId), p);
			return { ok: true as const };
		});
		r.method("container.attachRepos", async (p) => ({ repos: await attachRepos(this.containerDeps(), this.account(p.workspaceId), p) }));
		r.method("container.switchToWorktree", (p) => switchToWorktree(this.containerDeps(), this.account(p.workspaceId), p));
		r.method("container.remove", async (p) => {
			const account = this.account(p.workspaceId);
			await this.sync.sync(account).catch(() => {});
			await this.stopTurns(p.workspaceId, p.slug);
			await removeContainer(this.containerDeps(), account, p);
			return { ok: true as const };
		});
		r.method("container.applyPlan", async (p) => {
			const account = this.account(p.workspaceId);
			const result = await applyPlan(this.containerDeps(), account, p.slug, p.plan);
			this.sync.schedule(account);
			return result;
		});
		r.method("container.copyBlocks", async (p) => {
			const result = await copyBlocks(this.containerDeps(), this.account(p.workspaceId), p.slug, p.direction, p.blockIds, p.actor, p.sheet ?? null);
			return { copied: result.copied, merged: result.merged, conflicts: result.conflicts };
		});
		r.method("container.status", (p) => containerStatus(this.containerDeps(), this.account(p.workspaceId), p.slug, p.repos));
		r.method("container.sourceArchive", async (p) => {
			// No project: an app of the workspace itself runs from the workspace's own copy of the repository, as it is on its base branch.
			const { root, spec } = await this.rooted(p.slug === null ? { workspaceId: p.workspaceId, scope: "repo", repo: p.repo } : { workspaceId: p.workspaceId, scope: "worktree", container: p.slug, repo: p.repo });
			// No URL: the app runs on this runner, so the archive goes straight into hosting's own directory, with no bucket.
			const url = p.url === null ? null : new URL(p.url);
			if (url && url.protocol !== "https:" && url.protocol !== "http:") throw new RpcError("invalid_url", "invalid url");
			// The worktree's state as a tree, without touching its index: a copy of the index takes every file git does
			// not ignore, changed or new, and `write-tree` names the result. The same files give the same sha.
			// An environment on a branch: that branch's tree as it was last fetched; the working copy is not looked at.
			const branchTree = p.branch !== undefined && p.slug === null ? await this.branchTree(spec, root, p.branch) : null;
			const indexPath = branchTree ? null : (await this.git.run(spec, root, ["rev-parse", "--path-format=absolute", "--git-path", "index"])).stdout.trim();
			const scratch = indexPath ? `${indexPath}.yard-archive-${process.pid}-${Date.now()}` : null;
			try {
				let sha = branchTree ?? "";
				if (scratch) {
					await this.git.exec(spec, root, ["cp", indexPath!, scratch]);
					const env = { GIT_INDEX_FILE: scratch };
					await this.git.run(spec, root, ["add", "-A"], { env, timeoutMs: 5 * 60_000 });
					sha = (await this.git.run(spec, root, ["write-tree"], { env })).stdout.trim();
				}
				if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new RpcError("git_failed", "git write-tree gave no tree");
				const handle = this.git.stream(spec, root, ["archive", "--format=tar.gz", sha]);
				const chunks: Uint8Array[] = [];
				let size = 0;
				for await (const chunk of handle.stdout) {
					size += chunk.byteLength;
					if (size > p.maxBytes) {
						handle.kill();
						throw new RpcError("too_large", `The source is larger than ${Math.round(p.maxBytes / 1048576)} MB.`);
					}
					chunks.push(chunk);
				}
				const err = await new Response(handle.stderr).text();
				if ((await handle.exited) !== 0) throw new RpcError("git_failed", `git archive failed: ${err.trim().slice(0, 300)}`);
				if (!url) {
					storeSource(hostingDir(this.config.secondary ? orgRoot(this.config) : this.config.dataDir), sha, Buffer.concat(chunks));
					return { sha, size };
				}
				const res = await fetch(url, { method: "PUT", body: Buffer.concat(chunks), headers: { "content-type": "application/gzip" } });
				if (!res.ok) throw new RpcError("upload_failed", `upload failed with ${res.status}`);
				return { sha, size };
			} finally {
				if (scratch) await this.git.exec(spec, root, ["rm", "-f", scratch]).catch(() => {});
			}
		});
		r.method("container.syncAttachments", async (p) => syncAttachments(this.containerDeps(), this.account(p.workspaceId), p));
		r.method("container.pathsExist", async (p) => {
			if (p.branch !== undefined && p.slug === null) {
				// An environment on a branch: looked up in that branch's tree, every path missing when the branch is.
				const { root, spec } = await this.rooted({ workspaceId: p.workspaceId, scope: "repo", repo: p.repo });
				const tree = await this.branchTree(spec, root, p.branch).catch(() => null);
				if (!tree) return { missing: p.paths };
				const missing: string[] = [];
				for (const path of p.paths) {
					const clean = path.replace(/^\.\/+/, "").replace(/\/+$/, "");
					if (clean === "" || clean === ".") continue;
					if (clean.split("/").includes("..") || clean.startsWith("/") || clean.startsWith("-")) {
						missing.push(path);
						continue;
					}
					const found = await this.git.run(spec, root, ["cat-file", "-e", `${tree}:${clean}`], { allowFail: true });
					if (found.code !== 0) missing.push(path);
				}
				return { missing };
			}
			const { root } = this.located(p.slug === null ? { workspaceId: p.workspaceId, scope: "repo", repo: p.repo } : { workspaceId: p.workspaceId, scope: "worktree", container: p.slug, repo: p.repo });
			const missing = p.paths.filter((path) => {
				try {
					return !existsSync(assertUnderRoot(root, path));
				} catch {
					return true;
				}
			});
			return { missing };
		});
		r.method("container.worktrees", async (p) => ({ worktrees: await scanWorktrees(this.containerDeps(), this.account(p.workspaceId), p.slug) }));
		r.method("container.renameBranch", (p) => renameWorktreeBranch(this.containerDeps(), this.account(p.workspaceId), p));

		// Private previews (docs/previews.md): never start a box for them; a stopped box has nothing listening.
		r.method("preview.ports", async (p) => {
			const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
			if (!(await this.driver.running(spec.id))) return { running: false, ports: [] };
			try {
				return { running: true, ports: await listBoxPorts(this.driver, spec) };
			} catch (err) {
				throw new RpcError("ports_failed", `The box's ports could not be read: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300));
			}
		});

		r.method("screen.capture", async (p) => {
			const { account, root } = this.located({ workspaceId: p.workspaceId, scope: p.container ? "container" : "workspace", container: p.container });
			if (p.mode === "url" && !/^https?:\/\//i.test(p.url ?? "")) throw new RpcError("invalid_url", "A screenshot needs an http(s) URL.");
			const spec = await this.boxes.ensure(this.boxes.spec(account, p.container ?? null));
			// A project's pictures are its own (its page shows them); the workspace's go to Uploads, onto the canvas.
			const dir = p.container ? SCREENSHOTS_DIR : "uploads";
			ensureDir(root, dir, this.owner(account));
			const path = `${dir}/screenshot-${new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-")}.png`;
			const argv = ["bun", posix.join(this.driver.toolsDir, "yard-shot.ts"), p.mode, ...(p.mode === "url" ? [p.url!, "--viewport", `${p.width}x${p.height}`, ...(p.fullPage ? ["--full-page"] : [])] : []), "-o", posix.join(root, path)];
			const release = this.boxes.hold(spec.id, { kind: "screenshot", workspaceId: p.workspaceId, container: p.container ?? null });
			try {
				const res = await runInBox(this.driver, spec, argv, { cwd: root, timeoutMs: 90_000 });
				const line = res.stdout.trim().split("\n").at(-1) ?? "";
				let report: { ok?: boolean; error?: string; width?: number; height?: number; warnings?: string[] } = {};
				try {
					report = JSON.parse(line);
				} catch {
					// Not JSON: the tool itself failed to run; stderr says why.
				}
				if (!report.ok) throw new RpcError("capture_failed", report.error ?? (res.stderr.trim().split("\n").at(-1) || "The screenshot could not be taken.").slice(0, 300));
				this.api.emit("fs.changed", { workspaceId: account.workspaceId, container: p.container ?? null, paths: [path] });
				return { path, width: report.width ?? 0, height: report.height ?? 0, warnings: report.warnings ?? [] };
			} finally {
				release();
			}
		});

		r.stream("agent.turn", (p, stream) => this.agentStream(p, stream, (prepare, opened, send) => this.turns.run(prepare, opened, send)));

		r.stream("agent.terminal", (p, stream) => this.agentStream(p, stream, (prepare, opened, send) => this.startTerminal(prepare, opened, send), { input: true }));

		r.stream("agent.login", async (p, stream) => {
			// A new sign-in leaves this runner sealed for the vaults the API named (decision 22), never in plain.
			const sealTo = p.sealTo ?? [];
			let writing: Promise<unknown> = Promise.resolve();
			const sink = {
				emit: (event: AgentLoginEvent) => {
					writing = writing.then(async () => {
						if (event.type === "authorized" && sealTo.length) return stream.write({ ...event, bundle: "", sealed: await this.vault.sealBundle(sealTo, event.bundle) } satisfies AgentLoginEvent);
						return stream.write(event);
					}).catch((err) => stream.write({ type: "error", message: `The sign-in could not be sealed: ${err instanceof Error ? err.message : String(err)}` } satisfies AgentLoginEvent));
				},
				end: () => void writing.then(() => stream.end(0)),
			};
			if (p.resume) {
				// The API is back after a dropped link: the attempt it started is still waiting here, unless this runner restarted.
				if (!this.logins.attach(p.loginId, sink)) {
					stream.write({ type: "error", message: "The computer restarted during the sign-in. Start again." } satisfies AgentLoginEvent);
					stream.end(0);
					return;
				}
			} else {
				const sandbox = await this.boxes.ensure(this.boxes.spec(await this.accounts.ensureWorkspace({ workspaceId: "ws_agentlogin", orgId: "org_agentlogin" }), null));
				this.runOwners.set(sandbox.runDir, this.account("ws_agentlogin"));
				await this.logins.start(p.loginId, p.provider, sink);
			}
			stream.onData((chunk) => {
				const c = chunk as { type?: string; code?: unknown };
				if (c.type === "code" && typeof c.code === "string") this.logins.submitCode(p.loginId, c.code);
				else if (c.type === "cancel") this.logins.cancel(p.loginId);
			});
			// Not a cancel: the link dropped. The CLI keeps waiting for its code until the API attaches again.
			stream.onEnd(() => this.logins.detach(p.loginId, sink));
		});

		// Files too large for one frame: downloads and relayed uploads.
		r.stream("fs.readStream", (p, stream) => readFileStream(this.located(p.root).root, p.path, p.maxBytes, stream));
		r.stream("fs.writeStream", (p, stream) => {
			const { account, root } = this.located(p.root);
			const target = assertChildOfRoot(root, p.path);
			ensureDir(root, dirnameRel(root, target), this.owner(account));
			writeFileStream(root, p.path, p.size, stream, () => {
				this.accounts.chownTree(target, account);
				this.changed(account, p.root, [p.path]);
			});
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

		r.stream("preview.open", async (p, stream) => {
			const spec = this.boxes.spec(this.account(p.workspaceId), p.container ?? null);
			if (!(await this.driver.running(spec.id))) {
				stream.write({ type: "response", stream: 1, status: 502, headers: [["content-type", "text/plain; charset=utf-8"], ["x-yard-preview", "stopped"]] });
				stream.write({ type: "data", stream: 1, data: Buffer.from("This project's box is not running, so nothing listens in it.").toString("base64") });
				stream.write({ type: "end", stream: 1 });
				return stream.end();
			}
			// A preview in use keeps its box from the idle sweeper, as a terminal does.
			const release = this.boxes.hold(spec.id);
			stream.onEnd(release);
			this.ports.serve(spec, p.port, {
				...stream,
				end: (code, error) => {
					release();
					stream.end(code, error);
				},
			});
		});

		r.stream("pty.open", async (p, stream) => {
			if (p.terminalId.startsWith("login-") || p.terminalId.startsWith("agent-")) {
				// A sign-in's CLI (`LoginManager` registers it while the attempt runs), or an agent's (`agent.terminal`):
				// attach to it, never start a shell for this id. A "close" only detaches: the attempt (or the chat) decides
				// when the CLI ends.
				// An agent's session that is still starting (waiting for a slot, its settings, its transcript follower): wait for it.
				if (!this.ptys.get(p.terminalId) && this.startingTerminals.has(p.terminalId)) {
					stream.write({ type: "system", message: "Starting the agent…" });
					const deadline = Date.now() + 10 * 60_000;
					while (!this.ptys.get(p.terminalId) && this.startingTerminals.has(p.terminalId) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
				}
				const session = this.ptys.get(p.terminalId);
				if (!session || session.exited) {
					stream.write({ type: "system", message: p.terminalId.startsWith("agent-") ? "This agent session has ended. Open it again from the chat." : "This sign-in is not running." });
					return stream.end(0);
				}
				const detach = session.attach((chunk) => {
					stream.write(chunk);
					if (chunk.type === "system" && session.exited) stream.end(0);
				});
				if (!p.watch) {
					session.resize(p.cols, p.rows);
					stream.onData((chunk) => {
						const c = chunk as { type?: string; data?: unknown; cols?: unknown; rows?: unknown };
						if (c.type === "input" && typeof c.data === "string") session.write(c.data);
						else if (c.type === "resize" && typeof c.cols === "number" && typeof c.rows === "number") session.resize(c.cols, c.rows);
					});
				}
				stream.onEnd(detach);
				return;
			}
			if (p.watch) {
				// Watching someone else's shell: its output only. Nothing typed reaches it, and no shell is started.
				const existing = this.ptys.get(p.terminalId);
				if (!existing || existing.exited) {
					stream.write({ type: "system", message: "This terminal is not running. Only the person who opened it can start it." });
					return stream.end(0);
				}
				const detach = existing.attach((chunk) => {
					stream.write(chunk);
					if (chunk.type === "system" && existing.exited) stream.end(existing.exitCode ?? 0);
				});
				stream.onEnd(detach);
				return;
			}
			if (p.appInstanceId) {
				// A shell in a hosted app's container: no box, no `yard` command, no GitHub token.
				const instanceId = p.appInstanceId;
				const existing = this.ptys.get(p.terminalId);
				let started: Awaited<ReturnType<typeof this.hosting.appTerminal>> | null = null;
				if (!existing || existing.exited) started = await this.hosting.appTerminal(instanceId, p.cols, p.rows);
				const session = this.ptys.openWith(p.terminalId, () => started!, () => {});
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
				stream.onEnd(detach);
				return;
			}
			const account = this.account(p.workspaceId);
			const existing = this.ptys.get(p.terminalId);
			const fresh = !existing || existing.exited;
			// A new shell runs as the person who opened it (their member uid): nobody else's process in the box can read
			// its environment (the box session, a GitHub token) or what it keeps in its run directory.
			const spec = await this.boxes.ensure(fresh ? await this.asPerson(this.boxes.spec(account, p.container ?? null), p.member) : this.boxes.spec(account, p.container ?? null));
			if (fresh && p.container) await ensureSharedDependencies(account, p.container, this.owner(account));
			const release = this.boxes.hold(spec.id, { kind: "cli", workspaceId: p.workspaceId, container: p.container ?? null });
			// A new shell with a box session: the `yard` command in it is answered for as long as the shell lives.
			const releaseCli = fresh && p.boxSession ? this.boxWatch.hold(spec) : undefined;
			// GitHub for `git` and `gh` in the shell, as of when it starts: its environment only.
			const env = fresh ? { ...(p.boxSession ? { YARD_BOX_SESSION: p.boxSession, ...boxCliEnv(this.driver, spec) } : {}), ...gitToolingEnv(this.driver, p.github) } : undefined;
			const session = this.ptys.open(p.terminalId, this.driver, spec, spec.workdir, p.cols, p.rows, () => releaseCli?.(), p.user || p.host ? { user: p.user ?? spec.user, host: p.host ?? spec.hostname ?? "yard" } : undefined, env);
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

	/**
	 * A stream that runs an agent CLI in a box for a chat (`agent.turn`, `agent.terminal`): the session outlives a
	 * dropped link for a while and a new stream attaches to it (`reattach`), it holds the box and a slot of the
	 * runner's, and what it changed on disk is picked up when it ends. `start` runs the CLI and answers how to steer it.
	 */
	private async agentStream<P extends AgentSessionParams & { supersedes?: string; keepBackground?: string[] }>(p: P, stream: StreamContext, start: (prepare: (emit: (event: AgentEvent) => void) => Promise<TurnBox>, opened: P, send: (event: AgentEvent) => void) => LiveControls, options: { input?: boolean } = {}): Promise<void> {
		// Commands from the API come on whichever stream is attached; a dropped link leaves the turn running for a while.
		const follow = (turn: LiveTurn) => {
			turn.sink = stream;
			stream.onData((chunk) => {
				const type = (chunk as { type?: string }).type;
				// A terminal session takes its own chunks (typing, size, a message, close).
				if (turn.input && type !== "cancel" && type !== "start") return turn.input(chunk);
				if (type === "cancel") turn.cancel();
				else if (type === "start") turn.startNow();
				else if (type === "stop_task") {
					const id = (chunk as { id?: unknown }).id;
					if (typeof id === "string") turn.stopTask(id);
				} else if (type === "user_message" && !turn.input) {
					const { id, text } = chunk as { id?: unknown; text?: unknown };
					if (typeof id === "string" && typeof text === "string") turn.sendMessage(id, text);
				}
			});
			stream.onEnd((info) => {
				if (turn.sink !== stream) return;
				if (turn.ended !== null) return void this.liveTurns.delete(p.turnId);
				// The API ended the stream itself: stop the agent rather than let it run unobserved. The stream stays
				// its sink (writes to it go nowhere), so the turn is forgotten when it ends.
				if (!info.dropped) return turn.cancel();
				turn.sink = null;
				log.info("turn_detached", { turn: p.turnId, note: "the agent keeps working until the API attaches again" });
				if (turn.grace) clearTimeout(turn.grace);
				turn.grace = setTimeout(() => {
					if (this.liveTurns.get(p.turnId) !== turn || turn.sink) return;
					this.liveTurns.delete(p.turnId);
					if (turn.ended !== null) return;
					log.info("turn_abandoned", { turn: p.turnId, note: "the API did not come back for this turn" });
					turn.cancel(true);
				}, TURN_DETACHED_GRACE_MS);
				turn.grace.unref?.();
			});
		};

		if (p.reattach) {
			const turn = this.liveTurns.get(p.turnId);
			if (!turn) return stream.end(1, "turn_gone");
			if (turn.grace) clearTimeout(turn.grace);
			turn.grace = null;
			follow(turn);
			// After the stream is open, so the API is listening: it keeps only a few chunks that come before.
			setTimeout(() => {
				if (turn.sink !== stream) return;
				for (const event of turn.missed.splice(0)) stream.write(event);
				if (turn.ended === null) return;
				this.liveTurns.delete(p.turnId);
				stream.end(turn.ended);
			}, 0);
			return;
		}

		// Carrying on from a turn that was cut off: if that one still runs here unobserved, it stops first.
		const before = p.supersedes ? this.liveTurns.get(p.supersedes) : undefined;
		if (p.supersedes && before) {
			if (before.grace) clearTimeout(before.grace);
			before.cancel(true);
			// cancel() sends SIGTERM, then SIGKILL after 2s; give it that long plus a margin.
			const deadline = Date.now() + 5_000;
			while (before.ended === null && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
			if (this.liveTurns.get(p.supersedes) === before) this.liveTurns.delete(p.supersedes);
		}

		// A remote session (plan 20): the workspace is not on this runner; the turn works in its own folder in the box of the
		// account that belongs to no workspace (`RemoteSessions`), and nothing of a workspace is touched before or after.
		const session = p.session ?? null;
		if (session) sessionRel(session.id);
		const account = session ? null : this.account(p.workspaceId);
		const container = session ? null : (p.container ?? null);
		if (container !== null && !isValidContainerSlug(container)) throw new RpcError("invalid_container", "invalid container");
		if (p.loadPolicy) this.setLoadPolicy(p.loadPolicy);
		// Only the spec now: the box starts (and is held) once the turn leaves the queue, so a waiting turn costs no container.
		const base = account ? this.boxes.spec(account, container) : null;
		let release = () => {};
		const prepare = async (emit: (event: AgentEvent) => void) => {
			if (session || !account || !base) {
				const ready = await this.sessions.prepare(session!);
				release = ready.release;
				this.runOwners.set(ready.spec.runDir, this.account(REMOTE_SESSIONS_WORKSPACE));
				// The card shows where the session works, from its first event on.
				emit({ type: "folder", path: ready.path, repos: ready.repos });
				return { spec: ready.spec, cwd: ready.dir, release: () => release(), promptNote: remoteSessionNote(ready.path, ready.repos) };
			}
			// The agent runs as the member uid of the person whose credentials it carries.
			const spec = await this.asPerson(base, p.member);
			await this.boxes.ensure(spec);
			// Where the agent's CLI keeps its scratchpad (`AgentSetup`): there before the CLI starts, also in a project made before it existed.
			if (container !== null) ensureScratch(account, container, this.owner(account));
			// Its CLI's own temp folder there must be the member's, or the CLI refuses to start (`ensureAgentTmp`).
			if (container !== null && spec.member) ensureAgentTmp(account, container, { ...this.owner(account), uid: spec.member.uid }, paths(this.config).trash);
			// Dependency directories another member installed (bun makes them 0755) are opened to the group first.
			if (container !== null) await ensureSharedDependencies(account, container, this.owner(account));
			this.runOwners.set(spec.runDir, account);
			release = this.boxes.hold(spec.id, { kind: "turn", workspaceId: p.workspaceId, container, turnId: p.turnId });
			const stopped = await this.stopLeftovers(spec, p.turnId, p.keepBackground ?? [], emit, p.supersedes);
			// Carrying on: the agent is told what of its cut-off session no longer runs, so it starts that again if it needs it.
			const promptNote = p.supersedes && stopped.length ? `Yard stopped these commands, left running when your previous turn was cut off: ${stopped.map((c) => `\`${c.slice(0, 200)}\``).join(", ")}. Run again what you still need. Checks you started with \`yard run\` were kept.` : null;
			return { spec, cwd: spec.workdir, release: () => release(), promptNote };
		};
		const ref = { workspaceId: p.workspaceId, container };
		const turnKey = `${p.workspaceId}:${container ?? ""}`;
		this.turnsIn.set(turnKey, (this.turnsIn.get(turnKey) ?? 0) + 1);
		const cancels = this.turnCancels.get(turnKey) ?? new Set<() => void>();
		this.turnCancels.set(turnKey, cancels);
		const stop = () => turn.cancel();
		cancels.add(stop);
		let counted = true;
		const uncount = () => {
			if (!counted) return;
			counted = false;
			this.turnsIn.set(turnKey, Math.max(0, (this.turnsIn.get(turnKey) ?? 1) - 1));
			cancels.delete(stop);
			if (!cancels.size && this.turnCancels.get(turnKey) === cancels) this.turnCancels.delete(turnKey);
		};
		const turn: LiveTurn = { sink: null, missed: [], grace: null, ended: null, cancel: () => {}, startNow: () => {}, stopTask: () => {}, sendMessage: () => {}, input: options.input ? () => {} : undefined };
		this.liveTurns.set(p.turnId, turn);
		const send = (event: AgentEvent) => {
			if (turn.sink) return turn.sink.write(event);
			turn.missed.push(event);
			if (turn.missed.length <= TURN_MISSED_MAX) return;
			const delta = turn.missed.findIndex((e) => e.type === "text.delta");
			turn.missed.splice(delta === -1 ? 0 : delta, 1);
		};
		follow(turn);
		// A sealed sign-in or key is opened here, in this process, for this turn only (decision 22). Its refreshed
		// tokens go back sealed (`credentialReturns`), never in plain on the turn's stream.
		const sealedTurn = !!(p.sealedCredentials || p.sealedApiKey);
		if (p.accountId && p.sealTo?.length) this.sealTargets.set(p.accountId, p.sealTo);
		const opened: P = {
			...p,
			credentials: p.sealedCredentials ? await this.vault.open(p.sealedCredentials.sealed, p.sealedCredentials.aad) : p.credentials,
			apiKey: p.sealedApiKey ? await this.vault.open(p.sealedApiKey.sealed, p.sealedApiKey.aad) : p.apiKey,
			sealedCredentials: undefined,
			sealedApiKey: undefined,
		};
		const controls = start(prepare, opened, (event) => {
			if (sealedTurn && event.type === "credentials") return;
			send(event);
			if (event.type !== "done") return;
			if (!account) {
				// A remote session: its folder stays for review; no workspace here to rescan, watch or sync.
				uncount();
				turn.ended = event.code;
				if (!turn.sink) return;
				this.liveTurns.delete(p.turnId);
				turn.sink.end(event.code);
				return;
			}
			// What the turn left running is followed from now on, until it ends.
			// The box as a whole, with every member known now: the turn's processes are looked for as its member too.
			const spec = this.boxes.spec(account, container);
			if (event.background?.length) this.background.watch(spec, [p.turnId], event.background);
			this.testRuns.watch(spec);
			// A home being archived or removed is left alone: reopening its canvas now would report it missing.
			const gone = !this.homeExpected(p.workspaceId);
			// Whatever the agent wrote to canvas files or the spec is picked up now rather than at the next poll.
			void (gone ? Promise.resolve() : this.docs.rescan(ref).catch(() => {})).then(() => {
				// A prototype round the agent wrote to its manifest without `yard-canvas prototype` reaches its block now.
				if (!gone) {
					try {
						this.docs.followPrototypes(p.workspaceId, container);
					} catch (err) {
						log.warn("prototype_follow_failed", { turn: p.turnId, error: String(err) });
					}
				}
				uncount();
				if (!gone) {
					this.api.emit("git.changed", { workspaceId: p.workspaceId, container, repo: null });
					this.sync.schedule(account);
				}
				turn.ended = event.code;
				// No stream: the result waits for the API to attach again (or for the grace to run out).
				if (!turn.sink) return;
				this.liveTurns.delete(p.turnId);
				turn.sink.end(event.code);
			});
		});
		Object.assign(turn, controls);
	}

	/** An agent's interactive CLI on a PTY, registered as its terminal (`agent.terminal`), in a slot like a turn. */
	private startTerminal(prepare: (emit: (event: AgentEvent) => void) => Promise<TurnBox>, p: AgentTerminalParams, send: (event: AgentEvent) => void): LiveControls {
		const terminal = new AgentTerminal(p.terminalId);
		// Until its CLI runs, a browser attaching to it waits (`pty.open`).
		this.startingTerminals.add(p.terminalId);
		const started = () => this.startingTerminals.delete(p.terminalId);
		const session = this.turns.runSession(
			prepare,
			p,
			(event) => {
				if (event.type === "done") started();
				send(event);
			},
			(ctx) =>
				terminal.run(ctx, { cols: p.cols, rows: p.rows }, (t) => {
					this.ptys.openWith(p.terminalId, () => t, () => {});
					started();
				}),
			{ headless: false },
		);
		return {
			cancel: session.cancel,
			startNow: session.startNow,
			stopTask: () => {},
			sendMessage: (_id, text) => terminal.type(text),
			input: (chunk) => {
				const c = chunk as { type?: string; data?: unknown; cols?: unknown; rows?: unknown; text?: unknown };
				if (c.type === "user_message" && typeof c.text === "string") terminal.type(c.text);
				else if (c.type === "interrupt") terminal.interrupt();
				else if (c.type === "input" && typeof c.data === "string") terminal.write(c.data);
				else if (c.type === "resize" && typeof c.cols === "number" && typeof c.rows === "number") terminal.resize(c.cols, c.rows);
				else if (c.type === "close") session.cancel();
			},
		};
	}

	/**
	 * A project's file that was copied in from the workspace, copied (or moved) back into the folder it came from:
	 * it goes back to its own name, merged with what the workspace did to it meanwhile, instead of landing beside
	 * it as a numbered copy. What cannot be merged is kept as a conflict. Null when this is not such a transfer.
	 */
	private async transferBack(fromRef: RootRef, fromPath: string, toRef: RootRef, toDir: string, move: boolean, actor?: ConflictActor): Promise<{ path: string; files: number; merged: number; conflicts: ConflictRecord[] } | null> {
		if (fromRef.scope !== "container" || !fromRef.container || toRef.scope !== "workspace") return null;
		const slug = fromRef.container;
		const from = this.located(fromRef);
		const to = this.located(toRef);
		const source = fromPath.replace(/^\/+|\/+$/g, "");
		const origin = originOf(from.root, source);
		if (!origin) return null;
		const dir = toDir.replace(/^\/+|\/+$/g, "");
		if (dir !== (origin.path.includes("/") ? origin.path.slice(0, origin.path.lastIndexOf("/")) : "")) return null;
		const incoming = safeRead(from.root, source, 64 * 1024 * 1024);
		if (!incoming) return null;
		const current = safeRead(to.root, origin.path, 64 * 1024 * 1024);
		const outcome = decide(origin.path, origin.base, current, incoming);
		if (outcome.action === "unknown") return null;
		const chown = (abs: string) => this.accounts.chownTree(abs, to.account);
		const conflicts: ConflictRecord[] = [];
		let merged = 0;
		if (outcome.action === "conflict" && current) {
			conflicts.push(
				await this.conflicts.create({
					account: to.account,
					container: null,
					path: origin.path,
					kind: outcome.kind,
					source: "transfer",
					blockId: this.docs.blockAt({ workspaceId: to.account.workspaceId, container: null }, origin.path),
					ours: { kind: "person", name: "The workspace" },
					theirs: actor ?? { kind: "project", name: slug, container: slug },
					base: origin.base,
					oursData: current,
					theirsData: incoming,
					key: `transfer:${slug}:${origin.path}`,
					followUp: { originBase: { container: slug, path: source } },
				}),
			);
		} else {
			if (outcome.action === "write") {
				writeFile(to.root, origin.path, outcome.data.toString("base64"), "base64", this.owner(to.account));
				if (outcome.merged) merged++;
			}
			// The two agree now: what the project changes next is measured from here.
			updateOriginBase(from.root, source, incoming, chown);
		}
		if (move) {
			removePath(from.root, source);
			if (conflicts.length === 0) forgetOrigin(from.root, source, chown);
			this.changed(from.account, fromRef, [source]);
		}
		this.changed(to.account, toRef, [origin.path]);
		return { path: origin.path, files: 1, merged, conflicts };
	}

	/** Files changed: tell the API and schedule a bucket sync. */
	changed(account: WorkspaceAccount, ref: RootRef, relPaths: string[]): void {
		this.api.emit("fs.changed", { workspaceId: account.workspaceId, container: ref.container ?? null, paths: relPaths });
		this.sync.schedule(account);
	}

	/** Refs or the branch of a checkout moved (a fetch, a pull, a merge): what is shown about it is read again. */
	private gitMoved(account: WorkspaceAccount, ref: RootRef): void {
		this.api.emit("git.changed", { workspaceId: account.workspaceId, container: ref.container ?? null, repo: ref.repo ?? null });
		this.sync.schedule(account);
	}

	committed(account: WorkspaceAccount, ref: RootRef, head: string): void {
		this.api.emit("history.changed", { workspaceId: account.workspaceId, container: ref.container ?? null, head });
		this.sync.schedule(account);
	}

	private housekeeping: ReturnType<typeof setInterval> | null = null;

	/** Empties trash and old archives now and every hour, and pings the heartbeat URL after each run when one is set. */
	private startHousekeeping(): void {
		if (this.housekeeping) return;
		const dirs = paths(this.config);
		const run = () => {
			void runHousekeeping(dirs, this.config);
			void this.sessions.sweep().catch((err) => log.warn("remote_session_sweep_failed", { error: String(err) }));
		};
		run();
		this.housekeeping = setInterval(run, 3600_000);
		this.housekeeping.unref?.();
	}

	/** What this machine offers. Boxes only ask for the GPU when there is one Docker can hand over. */
	/**
	 * Direct mode: a git-lfs the runner's PATH lacks (installed after it started, or only on the login shell's PATH)
	 * is looked for and its folder added (`resolveToolPath`). Run at start and before each project's setup.
	 */
	async findTools(): Promise<void> {
		if (this.config.mode !== "direct") return;
		const found = await resolveToolPath(hostToolProbe(this.config.windowsTools?.bash));
		if (found.add.length) {
			addToProcessPath(found.add);
			log.info("tool_path_added", { added: found.add, gitLfs: found.gitLfs });
		} else if (!found.gitLfs && !this.lfsWarned) {
			this.lfsWarned = true;
			log.warn("git_lfs_not_found", { note: found.msys2 ? `only an MSYS2 git-lfs (${found.msys2}) is on this machine, which the runner's Git for Windows cannot use: install Git LFS for Windows (winget install --id GitHub.GitLFS -e)` : "repositories that use Git LFS get pointer files: install git-lfs" });
		}
	}
	private lfsWarned = false;

	private async capabilities() {
		const found = await detectCapabilities(this.config);
		this.boxes.gpuAvailable = found.gpu.length > 0;
		this.boxes.dockerAvailable = !!found.sandboxedDocker;
		this.boxes.kvmGid = found.kvm?.gid ?? null;
		this.lastCapabilities = found;
		return { ...found, hosting: await this.hosting.capabilities(), vault: true, loginTerminal: true, remoteRuns: true, quota: this.quota.report(), ...(this.options.control ? { control: this.options.control.state() } : {}) };
	}

	/** What this computer has, as it last told Yard: for the desktop app's status page. Null before it first connected. */
	lastCapabilities: Awaited<ReturnType<typeof detectCapabilities>> | null = null;

	/** CPU, memory and disk of this machine, for the desktop app's status page (`control/status.ts`). */
	machineStats() {
		return this.hostSampler.sample();
	}

	/** The owner changed the control level or paused this machine: the API shows it on the runner. */
	reportControl(): void {
		if (this.options.control) this.api.emit("runner.control", this.options.control.state());
	}

	/** Records whether an update waits for the runner to be idle, and tells the API when that changes. */
	setUpdatePending(pending: boolean): void {
		if (this.updatePending === pending) return;
		this.updatePending = pending;
		this.api.emit("runner.updatePending", { pending });
		this.onUpdatePending?.(pending);
	}

	/**
	 * Installs the update that waits for the runner to be idle, once nothing holds a box: called when the last hold is
	 * released, and from the daemon's update check as a fallback. A hold taken meanwhile keeps it waiting.
	 */
	async installPendingUpdate(): Promise<void> {
		if (!this.updatePending || !this.selfUpdate || this.boxes.anyBusy()) return;
		this.setUpdatePending(false);
		try {
			const started = await this.selfUpdate(false);
			log.info("update_pending_installed", { from: started.from, to: started.to });
		} catch (err) {
			const code = (err as { code?: string }).code;
			// Something started in between: wait for it as well.
			if (code === "runner_busy") return this.setUpdatePending(true);
			log.warn("update_pending_failed", { code, error: String(err instanceof Error ? err.message : err) });
		}
	}

	/** Connects to the API and serves until stopped. */
	connect(apiUrl: string, token: string, options: { onFatal?: (reason: string) => void; backoffMinMs?: number; onLink?: (connected: boolean, runnerId: string | null) => void } = {}): Link {
		const { onLink, ...rest } = options;
		const link: Link = new Link({
			apiUrl,
			token,
			registry: this.registry,
			capabilities: () => this.capabilities(),
			hostStats: () => ({ ...this.hostSampler.sample(), load: this.load.state, queueLength: this.turns.queueLength, runningTurns: this.turns.runningCount }),
			// Without Docker there is no container to measure: send nothing rather than an empty reading.
			...(this.driver.name === "docker" ? { boxStats: () => this.boxLoad.latest } : {}),
			device: () => loadDevice(this.config.dataDir, this.exec, this.deviceOverride),
			previousExit: () => this.previousExit,
			loopLagMs: () => this.loopLag.worst(),
			encryptionKey: async (device) => (device.signMessage ? signedEncryptionKey(await this.vault.encryptionKey(), device.signMessage) : null),
			// A data directory another runner connected from first is never served from (see data-dir-owner.ts).
			verifyOwner: (runnerId): string | null => verifyOwner(orgRoot(this.config), runnerId, token, this.config.secondary ? this.config.orgId : undefined),
			onConnected: (runnerId) => {
				this.api = link;
				// Said once: a later reconnect of this process is not a restart.
				this.previousExit = null;
				for (const event of this.oomBacklog.splice(0)) link.emit("box.oom", event);
				for (const event of this.exitBacklog.splice(0)) link.emit("box.exited", event);
				this.credentialReturns.flush();
				// The API forgets a waiting update whenever the link comes or goes: say it again.
				if (this.updatePending) link.emit("runner.updatePending", { pending: true });
				onLink?.(true, runnerId);
			},
			onDisconnected: () => {
				this.api = nullChannel;
				onLink?.(false, null);
			},
			...rest,
		});
		this.link = link;
		link.start();
		if (this.config.directListen && !this.direct) {
			this.direct = startDirectServer(
				{ runnerId: () => link.runnerId, keys: () => link.directKeys, webOrigins: () => link.webOrigins, device: () => link.deviceIdentity, api: () => this.api, registry: this.registry, version: RUNNER_VERSION },
				{ listen: this.config.directListen, cert: this.config.directCert, key: this.config.directKey },
			);
		}
		this.loopLag.start();
		this.boxes.startIdleSweeper();
		this.oom.start();
		if (this.driver.name === "docker") this.exits.start();
		this.boxLoad.start();
		if (this.config.loadGate) this.load.start();
		this.startHousekeeping();
		return link;
	}

	async stop(): Promise<void> {
		this.link?.stop();
		this.hosting.stop();
		this.direct?.stop(true);
		this.direct = null;
		this.boxes.stopSweeper();
		this.loopLag.stop();
		this.oom.stop();
		this.exits.stop();
		this.boxLoad.stop();
		this.load.stop();
		if (this.housekeeping) clearInterval(this.housekeeping);
		this.housekeeping = null;
		this.logins.stop();
		this.docs.stop();
		this.sync.stop();
		this.ptys.closeAll();
		this.boxCli.stop();
		this.testRuns.stop();
		this.background.stopAll();
		this.ports.stopAll();
		log.info("runner_stopped");
	}
}

const dirnameRel = (root: string, abs: string): string => {
	const dir = dirname(abs);
	return dir.length > root.length ? dir.slice(root.length + 1) : "";
};
