import { isGitBranchName } from "@yard/shared";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { ConflictActor, GitAuthor, LinkPreviousExit, LoadPolicy, RootRef, SealTarget, WorkspaceAccount } from "@yard/shared/protocol";
import { blockMetadata } from "./box/metadata-block.ts";
import { DockerDriver } from "./box/docker.ts";
import type { BoxDriver, BoxSpec } from "./box/driver.ts";
import { asMember, runInBox } from "./box/driver.ts";
import type { LocalControl } from "./control/local-control.ts";
import { BoxManager } from "./box/manager.ts";
import { type BoxOom, OomWatcher } from "./box/oom.ts";
import { type BoxExited, BoxExitWatcher } from "./box/exits.ts";
import { MemoryHeadroom } from "./box/headroom.ts";
import { ProcessDriver } from "./box/process.ts";
import { windowsDriverContext } from "./windows/resolve.ts";
import { detectCapabilities } from "./capabilities.ts";
import { DOCKER_SIDECAR_IMAGE, DockerSidecars } from "./box/docker-sidecar.ts";
import { HostSampler } from "./host-stats.ts";
import { CgroupReader, combine, LoadMonitor } from "./load.ts";
import { LoginManager } from "./agent/login/manager.ts";
import { CredentialReturns } from "./agent/returns.ts";
import { BackgroundWatcher, readTaggedProcesses, yardRunWork } from "./agent/background.ts";
import { BoxPortProxy, listBoxPorts } from "./box/port-proxy.ts";
import { TurnRunner } from "./agent/turn.ts";
import type { ContainerDeps } from "./container/lifecycle.ts";
import type { ConflictStore } from "./conflicts/store.ts";
import type { DocStore } from "./doc/store.ts";
import { compiled } from "./compiled.ts";
import { directToolsDir, orgRoot, paths, type RunnerConfig } from "./config.ts";
import { QuotaLedger } from "./quota.ts";
import { hostExec, type HostExec } from "./exec.ts";
import { safeMkdir, safeReadText, safeWrite } from "./fs/safe.ts";
import { layoutVersion, resolveRoot, sheetPath, workspaceExclude } from "./fs/layout.ts";
import type { Owner } from "./fs/ops.ts";
import { GitOps } from "./git/ops.ts";
import { Git } from "./git/run.ts";
import { loadDevice } from "./device.ts";
import { RunnerVault, vaultMissing } from "./vault/index.ts";
import { sealSecret } from "@yard/shared/vault";
import { signedEncryptionKey } from "./vault/keys.ts";
import { RUNNER_VERSION } from "./version.ts";
import { startDirectServer } from "./direct/server.ts";
import { Hosting, type HostingOptions } from "./hosting/index.ts";
import { hostingDir } from "./hosting/migrate.ts";
import { isInternalWorkspace, REMOTE_RUNS_WORKSPACE, REMOTE_SESSIONS_WORKSPACE, RemoteRunner } from "./remote/run.ts";
import { RemoteSessions } from "./remote/session.ts";
import { Link, nullChannel } from "./link.ts";
import { log } from "./log.ts";
import { addToProcessPath, hostToolProbe, resolveToolPath } from "./tool-path.ts";
import { loadPersistedConfig, updatePersistedConfig } from "./persist.ts";
import { ensureOwner, verifyOwner } from "./data-dir-owner.ts";
import { dataDirProblem } from "./data-dir-mount.ts";
import { PosixAccounts } from "./posix/accounts.ts";
import { initialPosixState, PosixAllocator } from "./posix/alloc.ts";
import { ActionsHost } from "./actions/index.ts";
import { BoxLoadSampler } from "./usage.ts";
import { PtyRegistry } from "./pty/session.ts";
import { type BoxCliCall, BoxCliRelay } from "./box/cli-relay.ts";
import { TestRunTracker } from "./tests/progress.ts";
import { type ApiChannel, RpcError, RpcRegistry } from "./rpc.ts";
import { type StateFile, stateFile } from "./state.ts";
import type { SyncEngine } from "./sync/engine.ts";
import { runHousekeeping } from "./trash.ts";
import { LoopLag } from "./loop-lag.ts";
import type { BundleKind } from "@yard/shared/objects";
import { landBundles } from "./objects/land.ts";
import { setNetworkPool } from "./net-pool.ts";
import { type LiveTurn, registerAgentHandlers } from "./runner/agent-sessions.ts";
import { registerContainerHandlers } from "./runner/container-handlers.ts";
import { registerFileHandlers } from "./runner/file-handlers.ts";
import { recoverLayoutOnStart, registerLayoutHandlers } from "./runner/layout-handlers.ts";
import { registerMetaHandlers } from "./runner/meta-handlers.ts";
import { AUTOMATION_FEATURES, registerAutomationHandlers } from "./runner/automation-handlers.ts";
import { CODE_FEATURES, registerCodeHandlers } from "./runner/code-handlers.ts";
import { OBJECT_FEATURES, registerObjectHandlers } from "./runner/object-handlers.ts";
import { LIVE_DOC_FEATURES, registerLiveDocHandlers } from "./doc/live-handlers.ts";
import { registerRunMoveHandlers } from "./runner/run-move-handlers.ts";
import type { MetaWriter } from "./meta/writer.ts";
import { registerSyncHandlers } from "./runner/sync-handlers.ts";
import { machineCapabilities, registerMachineHandlers } from "./runner/machine-handlers.ts";
import type { PeerSync } from "./sync/peer/index.ts";
import { createConflictStore, createDocStore, createPeerSync, createSyncEngine } from "./runner/stores.ts";
import { registerWorkspaceHandlers } from "./runner/workspace-handlers.ts";

/** Memory kills kept while the link is down. */
const OOM_BACKLOG_MAX = 50;

export interface RunnerOptions {
	/** Host command runner; replaced in tests. */
	exec?: HostExec;
	/** Shorter document timers for tests. */
	docTimings?: { materializeMs?: number; autosaveMs?: number; settleMs?: number; rescanMs?: number };
	/** Multiplies the sign-in drivers' waits; tests use a small value. */
	loginTimeScale?: number;
	/** A session after the first org's: the new token is saved by whoever holds the org list, not in this data directory. */
	onTokenRotated?: (previous: string | null, token: string) => void;
	/** Hosting's stand-ins in tests: Docker, the proxy, the health probe, ports. */
	hosting?: Partial<Pick<HostingOptions, "docker" | "proxy" | "probe" | "fetcher" | "pollMs" | "internalPort" | "edgePort" | "tunnelBackoffMs" | "edgeUsageMs">>;
	/** Local control of this machine, one per process and shared by its org sessions (`control/local-control.ts`). Left out: everything runs, as before local control. */
	control?: LocalControl;
}

/**
 * Everything a runner is, assembled once. Later features register more RPC handlers on `registry`. The handlers
 * live in `runner/*.ts`, by area, as functions called with the runner as `this`; members they use are not private.
 */
export class Runner {
	readonly registry = new RpcRegistry();
	/** The org vaults this runner holds, in memory only (decision 22). */
	readonly vault: RunnerVault;
	/** Host commands (docker, nvidia-smi); replaced in tests. */
	readonly exec: HostExec;
	readonly driver: BoxDriver;
	readonly boxes: BoxManager;
	/** This org's quota totals: boxes, apps, CPU and memory summed over its containers. */
	readonly quota: QuotaLedger;
	/** How busy this machine is: for the health card of every workspace it holds, and the desktop app's status page (`control/status.ts`). */
	readonly hostSampler: HostSampler;
	private readonly boxLoad: BoxLoadSampler;
	/** Holds new agent turns while the machine is overloaded (`load.ts`). */
	readonly load: LoadMonitor;
	readonly accounts: PosixAccounts;
	readonly git: Git;
	readonly gitOps: GitOps;
	readonly ptys = new PtyRegistry();
	/** The `yard` command in boxes; a secret it writes is sealed here before it leaves the machine (decision 22). */
	readonly boxCli = new BoxCliRelay(async (params) => this.api.call("box.call", await this.sealBoxCall(params)));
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
	/** The test runs of each box (`yard run`), followed while they go and reported as `tests.progress`. */
	readonly testRuns = new TestRunTracker((report) => this.api.emit("tests.progress", report), undefined, { stalledMs: (ms) => this.loopLag.worstWithin(ms) });
	/** What a turn or terminal holds while it runs in a box: the `yard` command is answered, and test runs are followed. */
	readonly boxWatch = {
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
	/** Sync v2 between this org's Primary machines (the API runs the rounds). */
	readonly peer: PeerSync;
	/** The `.meta` mirrors of bundles (DM23), made by `registerMetaHandlers`. */
	meta!: MetaWriter;
	/** Workspaces whose home was recreated empty while a bucket copy exists; their sync waits for `workspace.restore`. */
	readonly recovery: StateFile<{ held: Record<string, string> }>;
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
	readonly sealTargets = new Map<string, SealTarget[]>();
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
	/** Set by the daemon: restarts into the build already installed. Null in tests and checkouts. */
	selfRestart: ((force?: boolean) => Promise<{ restart: "service" | "container" | "self" }>) | null = null;
	/** Set by the daemon (`yard runner start`): installs the newest build and schedules the restart. Null in tests and checkouts. */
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
		readonly options: RunnerOptions = {},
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
		this.recovery = stateFile(dirs.state, "recovery", { held: {} as Record<string, string> });
		this.git = new Git(this.driver);
		this.gitOps = new GitOps(this.git);
		this.sync = createSyncEngine.call(this, dirs.state);
		this.docs = createDocStore.call(this, options.docTimings);
		this.conflicts = createConflictStore.call(this);
		this.peer = createPeerSync.call(this, dirs.state);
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
			journalDir: resolve(config.dataDir, "state", "remote-runs"),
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
		registerWorkspaceHandlers.call(this);
		registerFileHandlers.call(this);
		registerLayoutHandlers.call(this);
		registerMetaHandlers.call(this);
		registerAutomationHandlers.call(this);
		registerObjectHandlers.call(this);
		registerLiveDocHandlers.call(this);
		registerRunMoveHandlers.call(this);
		registerSyncHandlers.call(this);
		registerMachineHandlers.call(this);
		registerContainerHandlers.call(this);
		registerAgentHandlers.call(this);
		registerCodeHandlers.call(this);

		// A workspace still mapped here whose files are gone is said out loud once, instead of as a stream of refused writes.
		for (const workspaceId of this.accounts.workspaceIds()) {
			// A workspace made before member uids gets its own group and a shared home (its files follow in its box).
			void this.accounts.upgradeWorkspace(workspaceId).catch((err) => log.warn("workspace_upgrade_failed", { workspaceId, error: String(err) }));
			if (isInternalWorkspace(workspaceId)) continue;
			const account = this.accounts.lookup(workspaceId);
			// A layout move cut off by the last stop is finished (or undone) before the workspace is used.
			if (account && existsSync(account.home)) void recoverLayoutOnStart(this, account).catch((err) => log.warn("layout_recover_failed", { workspaceId, error: String(err) }));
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
	async asPerson(spec: BoxSpec, userId: string | undefined): Promise<BoxSpec> {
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

	/** Resolves a root reference to its directory and the box that operates on it. */
	async rooted(ref: RootRef): Promise<{ account: WorkspaceAccount; root: string; spec: BoxSpec }> {
		const account = this.account(ref.workspaceId);
		const root = resolveRoot(account, ref);
		// Primary clones are operated on from the workspace box; containers from their own.
		const spec = await this.boxes.ensure(this.boxes.spec(account, ref.scope === "workspace" || ref.scope === "repo" ? null : (ref.container ?? null)));
		return { account, root, spec };
	}

	/** Ownership for files under a box's run directory, by the box they belong to. */
	readonly runOwners = new Map<string, WorkspaceAccount>();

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

	containerDeps(): ContainerDeps {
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
	readonly lastWriters = new Map<string, { actor: ConflictActor; digest: string }>();

	/** Agent turns running now, by `<workspace>:<container slug>`: who else changed a file on disk. */
	readonly turnsIn = new Map<string, number>();

	/** Cancel functions of agent turns running now, by `<workspace>:<container slug>`. */
	readonly turnCancels = new Map<string, Set<() => void>>();

	/** Agent terminal sessions whose CLI has not started yet, by terminal id: attaching to one waits for it. */
	readonly startingTerminals = new Set<string>();

	/** Agent turns by turn id, from their start until a stream has their end (or nobody came back for it). */
	readonly liveTurns = new Map<string, LiveTurn>();

	/** Workspaces being archived or removed right now: their homes are going away on purpose. */
	readonly leaving = new Set<string>();

	/** Workspaces frozen for a move to another runner: their files must stay as they are while they are copied. */
	readonly frozen = new Set<string>();

	/** Who changed a file on disk in this workspace or project, as well as can be told: its agent when a turn is running. */
	diskActor(workspaceId: string, container: string | null): ConflictActor {
		const busy = (this.turnsIn.get(`${workspaceId}:${container ?? ""}`) ?? 0) > 0;
		return busy ? { kind: "agent", name: "Agent", ...(container ? { container } : {}) } : { kind: "disk", name: "A change on disk", ...(container ? { container } : {}) };
	}

	/** The running box a canvas document's git commands execute in. */
	boxFor(ref: { workspaceId: string; container: string | null }): Promise<BoxSpec> {
		return this.boxes.ensure(this.boxes.spec(this.account(ref.workspaceId), ref.container));
	}

	/** Workspaces whose history repo is known to track `sheets/` (homes made before sheets existed get the new exclude list once). */
	private readonly sheetsTracked = new Set<string>();
	/** History repos already told to leave `node_modules` out, this process. */
	private readonly dependenciesExcluded = new Set<string>();

	/** A commit of a history repo (a workspace's or a project's own), never of a worktree: dependencies stay out of it. */
	async commitHistory(spec: BoxSpec, dir: string, message: string, author: GitAuthor): Promise<string | null> {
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
	sheetDir(account: WorkspaceAccount, sheet: string): string {
		const dir = safeMkdir(account.home, sheetPath(sheet));
		this.accounts.chownTree(dir, account);
		if (!this.sheetsTracked.has(account.workspaceId)) {
			const current = safeReadText(account.home, ".git/info/exclude");
			if (current !== null && !current.split("\n").includes("!/sheets")) safeWrite(account.home, ".git/info/exclude", `${workspaceExclude(layoutVersion(account.home))}\n`);
			this.sheetsTracked.add(account.workspaceId);
		}
		return dir;
	}

	/** True when a workspace's home should be there: mapped here and not being archived or removed. */
	homeExpected(workspaceId: string): boolean {
		return !this.leaving.has(workspaceId) && !!this.accounts.lookup(workspaceId);
	}

	/** Cancels running agent turns (all of a workspace, or one container's) and waits a moment for them to end as cancelled. */
	async stopTurns(workspaceId: string, container?: string | null): Promise<void> {
		const keys = [...this.turnCancels.keys()].filter((k) => (container === undefined ? k.startsWith(`${workspaceId}:`) : k === `${workspaceId}:${container ?? ""}`));
		for (const k of keys) for (const cancel of this.turnCancels.get(k) ?? []) cancel();
		// cancel() sends SIGTERM, then SIGKILL after 2s; give it that long plus a margin.
		const deadline = Date.now() + 4_000;
		while (keys.some((k) => (this.turnsIn.get(k) ?? 0) > 0) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
	}

	/** Stops and removes every box of a workspace. Agents at work there are cancelled first, so their turns end as stopped rather than killed. */
	async removeBoxes(workspaceId: string): Promise<void> {
		await this.stopTurns(workspaceId);
		for (const id of await this.driver.list()) {
			if (id === `ws-${workspaceId}` || id.startsWith(`ctr-${workspaceId}-`)) await this.boxes.remove(id).catch((err) => log.warn("box_remove_failed", { id, error: String(err) }));
		}
	}

	/** A remote URL the API sent for a push: https (a local path only under the test driver), no credentials in it. */
	remoteUrl(raw: string): string {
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
	gitAuth<T extends { url?: string } | undefined>(auth: T): T {
		if (!auth?.url) return auth;
		return { ...auth, url: this.remoteUrl(auth.url) };
	}

	/** Like `rooted` but without starting a box, for plain file access. */
	located(ref: RootRef): { account: WorkspaceAccount; root: string } {
		const account = this.account(ref.workspaceId);
		return { account, root: resolveRoot(account, ref) };
	}

	/** Files changed: tell the API and schedule a bucket sync. */
	changed(account: WorkspaceAccount, ref: RootRef, relPaths: string[]): void {
		this.api.emit("fs.changed", { workspaceId: account.workspaceId, container: ref.container ?? null, paths: relPaths });
		this.sync.schedule(account);
	}

	/** Bundles agents wrote in their items' folders, copied into the project home (`objects/land.ts`). Not while it is moved. */
	landBundles(workspaceId: string, kinds: readonly BundleKind[], keep: readonly string[] = []): void {
		if (this.frozen.has(workspaceId)) return;
		const account = this.account(workspaceId);
		const landed = landBundles(account.home, this.owner(account), kinds, keep);
		if (landed.length) this.changed(account, { workspaceId, scope: "workspace" }, landed.map((l) => l.path));
	}

	/** Refs or the branch of a checkout moved (a fetch, a pull, a merge): what is shown about it is read again. */
	gitMoved(account: WorkspaceAccount, ref: RootRef): void {
		this.api.emit("git.changed", { workspaceId: account.workspaceId, container: ref.container ?? null, repo: ref.repo ?? null });
		this.sync.schedule(account);
	}

	committed(account: WorkspaceAccount, ref: RootRef, head: string): void {
		this.api.emit("history.changed", { workspaceId: account.workspaceId, container: ref.container ?? null, head });
		this.sync.schedule(account);
	}

	private housekeeping: ReturnType<typeof setInterval> | null = null;
	private diskTimer: ReturnType<typeof setInterval> | null = null;

	/** Tells the API how full the homes' disk is (plan O, O19): on connect, then every 10 minutes while linked. */
	private reportDisk(): void {
		const send = () => {
			if (!this.link?.connected) return;
			const { diskUsedBytes, diskTotalBytes } = this.hostSampler.sample();
			if (diskUsedBytes === null || diskTotalBytes === null) return;
			this.api.emit("runner.disk", { totalBytes: diskTotalBytes, freeBytes: Math.max(0, diskTotalBytes - diskUsedBytes), at: new Date().toISOString() });
		};
		send();
		if (this.diskTimer) return;
		this.diskTimer = setInterval(send, 600_000);
		this.diskTimer.unref?.();
	}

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

	/** What this machine offers. Boxes only ask for the GPU when there is one Docker can hand over. */
	async capabilities() {
		const found = await detectCapabilities(this.config);
		this.boxes.gpuAvailable = found.gpu.length > 0;
		this.boxes.dockerAvailable = !!found.sandboxedDocker;
		this.boxes.kvmGid = found.kvm?.gid ?? null;
		this.lastCapabilities = found;
		const machine = await machineCapabilities(this.config.desktop === true);
		return { ...found, hosting: await this.hosting.capabilities(), vault: true, loginTerminal: true, remoteRuns: true, runMove: true, wake: machine.wake, desktop: machine.desktop, features: [...OBJECT_FEATURES, ...AUTOMATION_FEATURES, ...LIVE_DOC_FEATURES, ...CODE_FEATURES, ...machine.features], quota: this.quota.report(), ...(this.options.control ? { control: this.options.control.state() } : {}) };
	}

	/** What this computer has, as it last told Yard: for the desktop app's status page. Null before it first connected. */
	lastCapabilities: Awaited<ReturnType<typeof detectCapabilities>> | null = null;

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
				this.reportDisk();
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
		if (this.diskTimer) clearInterval(this.diskTimer);
		this.diskTimer = null;
		this.logins.stop();
		this.docs.stop();
		this.meta?.stop();
		this.sync.stop();
		this.ptys.closeAll();
		this.boxCli.stop();
		this.testRuns.stop();
		this.background.stopAll();
		this.ports.stopAll();
		log.info("runner_stopped");
	}
}
