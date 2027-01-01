import type { Db } from "./db/client.ts";
import type { Runner } from "@yard/shared/contract";
import type { z } from "zod";
import { type container, emailEvent, type orgInvite, type runner } from "./db/schema/index.ts";
import { Apps } from "./lib/apps/lifecycle.ts";
import { Previews } from "./lib/previews.ts";
import { PublishedPorts } from "./lib/published-ports.ts";
import type { Env } from "./env.ts";
import { Agents } from "./lib/agents.ts";
import { ChatEngine } from "./lib/chat/engine.ts";
import { Conflicts } from "./lib/conflicts.ts";
import { Containers } from "./lib/containers.ts";
import { MergeQueue } from "./lib/merge-queue.ts";
import { Mailer } from "./lib/email.ts";
import { GithubApp } from "./lib/github/app.ts";
import { GithubUsers } from "./lib/github/user-auth.ts";
import { LinkRegistry } from "./lib/link-registry.ts";
import { RunnerDevices } from "./lib/runner-devices.ts";
import { SealedStore, Vaults } from "./lib/vault.ts";
import { isYardOwnSecret, VaultMigration } from "./lib/vault-migrate.ts";
import { DataMigrations } from "./lib/migrate/index.ts";
import { LayoutMoves } from "./lib/layout-v2.ts";
import { RunMoves } from "./lib/runs/move.ts";
import { notify } from "./lib/notify.ts";
import { MetaMirror } from "./lib/meta-mirror.ts";
import { DirectTickets } from "./lib/direct-tickets.ts";
import { StorageMigrations } from "./lib/storage-migration.ts";
import { Hosting } from "./lib/hosting.ts";
import { Cluster } from "./lib/cluster/cluster.ts";
import { Scheduler } from "./lib/cluster/scheduler.ts";
import { loadMasterKey } from "./lib/master-key.ts";
import { unsubscribeKey } from "./lib/email-preferences.ts";
import { takeBackKey } from "./lib/feedback-take-back.ts";
import { RateLimiter } from "./lib/rate-limit.ts";
import { Repos } from "./lib/repos.ts";
import { Retention } from "./lib/retention.ts";
import { Integrations } from "./lib/integrations.ts";
import { SecretBox, SecretStore } from "./lib/secretbox.ts";
import { Storage } from "./lib/storage.ts";
import { Workspaces } from "./lib/workspaces.ts";
import { Broker } from "./ws/broker.ts";
import { DocRooms } from "./ws/doc-rooms.ts";
import { Presence } from "./ws/hub.ts";
import type { WsRoute } from "./ws/router.ts";
import { type TerminalRecord, Terminals } from "./lib/terminals.ts";
import type { AccessChange } from "./lib/access-changed.ts";
import { BoxCli } from "./lib/box-cli.ts";
import { Crew } from "./lib/crew.ts";
import { Delegation } from "./lib/chat/delegation.ts";
import { ConversationAgents } from "./lib/conversation-agents.ts";
import { BoxSessions } from "./lib/box-session.ts";
import { TestBaselines } from "./lib/test-baselines.ts";
import { RemoteRuns } from "./lib/remote-runs.ts";
import { DiffReviewer } from "./lib/diff-reviewer.ts";
import { SyncPeers } from "./lib/sync-peers.ts";
import { TestRuns } from "./lib/test-runs.ts";
import { Monitors } from "./lib/monitors/index.ts";
import { Actions } from "./lib/actions/index.ts";
import { Status } from "./lib/status/index.ts";


/** Everything a request handler or background job may need. Built once in `bootApi`. */
export interface AppDeps {
	env: Env;
	db: Db;
	mailer: Mailer;
	/** Signs the unsubscribe links in optional email (`lib/email-preferences.ts`). */
	emailKey: Buffer;
	/** Signs what a bulk change of feedback entries answers, to take it back (`lib/feedback-take-back.ts`). */
	takeBackKey: Buffer;
	limiter: RateLimiter;
	secrets: SecretStore;
	/** Customer secrets sealed to org vaults: stored and forwarded, never opened (decision 22). */
	sealed: SealedStore;
	/** Moves customer secrets from the master key into org vaults (decision 22). */
	vaultMigration: VaultMigration;
	/** The data migrations of the model change, run in the background (plan D, `lib/migrate`). */
	dataMigrations: DataMigrations;
	/** Project folders moved to layout v2 in the background (DM24, env `LAYOUT_V2_MOVE`). */
	layoutMoves: LayoutMoves;
	/** Moving a chat's live run between machines (DM34, W46), and failover. */
	runMoves: RunMoves;
	/** `.meta` mirrors of layout v2 projects' items, kept up to date from the broker (DM23). */
	metaMirror: MetaMirror;
	storage: Storage;
	/** Keys people and organizations connected for outside services (Mistral, …). */
	integrations: Integrations;
	/** Connected runners and the RPC plumbing to them. */
	links: LinkRegistry;
	/** Which machine each runner is pinned to, and connections held for an admin's decision. */
	devices: RunnerDevices;
	/** Org vaults: public keys, per-runner wrapped keys, and which runners hold them (decision 22). */
	vaults: Vaults;
	/** Tickets for browsers that reach a runner on its own domain. */
	direct: DirectTickets;
	/** Workspaces moving from one storage bucket to another. */
	storageMoves: StorageMigrations;
	/** Hosting on runners: settings pushed to them, their state, domains, and the public edge. */
	hosting: Hosting;
	/** Several API processes: the bus, the process registry, forwarding and job locks. Inert with CLUSTER=off. */
	cluster: Cluster;
	/** The periodic jobs, each on the process that holds its cluster lock, with jitter. */
	scheduler: Scheduler;
	/** Realtime fan-out to browsers. */
	broker: Broker;
	presence: Presence;
	/** Live canvas documents. */
	rooms: DocRooms;
	workspaces: Workspaces;
	github: GithubApp;
	githubUsers: GithubUsers;
	repos: Repos;
	/** People's agent accounts and their sign-in sessions. */
	agents: Agents;
	chats: ChatEngine;
	containers: Containers;
	/** Done projects merged one at a time, conflicts resolved by their agents. */
	mergeQueue: MergeQueue;
	/** Changes to one file by two writers that could not be merged. */
	conflicts: Conflicts;
	retention: Retention;
	/** Throw to stop a repository being removed from a workspace (e.g. containers still use it). */
	repoUnmountGuards: ((workspaceId: string, repoId: string) => Promise<void>)[];
	/** Apps of projects on runners with hosting. */
	apps: Apps;
	/** Private previews of ports in project boxes, served by the API itself (docs/previews.md). */
	previews: Previews;
	/** Ports of project boxes published on hosting runners (docs/previews.md, Publishing a port). */
	publishedPorts: PublishedPorts;
	/** What fails on each repository's base branch, and projects' runs compared with it. */
	testBaselines: TestBaselines;
	/** Projects' commands run on other runners of their org (docs/runner.md → Remote runs). */
	remoteRuns: RemoteRuns;
	/** Test runs in progress (and the last ones that ended), per project, as runners report them. */
	testRuns: TestRuns;
	/** Flows, environments, cron monitors, insights and their alerts (docs/monitors.md). */
	monitors: Monitors;
	/** Actions: repeatable scripts, forms and workflows (docs/public/features/actions.md). */
	actions: Actions;
	/** Status pages, incidents, maintenance, subscribers and AI drafts (docs/public/features/status-pages.md). */
	status: Status;

	/** Called before a project is closed, and before it is deleted (best effort: they must not throw). */
	containerClosing: ((row: typeof container.$inferSelect) => Promise<void>)[];
	containerRemoving: ((row: typeof container.$inferSelect) => Promise<void>)[];
	/** Called for every verified GitHub webhook delivery. */
	githubWebhook: ((event: string, payload: unknown) => Promise<void> | void)[];
	terminals: Terminals;
	/** Signs and checks the sessions the `yard` command in a box acts with. */
	boxSessions: BoxSessions;
	crew: Crew;
	delegation: Delegation;
	conversationAgents: ConversationAgents;
	/** Called when a terminal is closed through the API. */
	terminalClosed: ((record: TerminalRecord) => void)[];
	/** Someone's access to a workspace (or to everything, without one) changed: their terminals and preview sockets are checked again. */
	terminalAccessChanged: ((change: AccessChange) => Promise<void>)[];
	/** How many live workspaces a runner hosts. */
	runnerWorkspaceCount: (runnerId: string) => Promise<number>;
	/** Called after someone joins through an invite (workspace roles hook in here). */
	inviteAccepted: ((event: { invite: typeof orgInvite.$inferSelect; userId: string }) => Promise<void>)[];
	/** WebSocket endpoints, matched in order before Hono sees the request. */
	// biome-ignore lint/suspicious/noExplicitAny: routes carry their own data type
	wsRoutes: WsRoute<any>[];
	/** A runner row as the API shows it (set by the runner routes; used by the admin panel). */
	runnerDto: (row: typeof runner.$inferSelect) => Promise<z.infer<typeof Runner>>;
	/** Mints a personal API key (set by the API key routes; used by the CLI sign-in). */
	mintApiKey: (input: { userId: string; name: string; scopes: string[] }) => Promise<{ id: string; secret: string }>;
}

export function createDeps(env: Env, db: Db): AppDeps {
	const masterKey = loadMasterKey(env);
	const secrets = new SecretStore(db, new SecretBox(masterKey));
	// After the migration, the master key guards Yard's own secrets only; customer secrets are sealed to org vaults.
	if (env.CUSTOMER_SECRETS_SEALED) secrets.refuse = (scope, name) => !isYardOwnSecret(scope, name);
	const cluster = new Cluster(env, db, masterKey);
	const links = new LinkRegistry();
	links.gitHost = new URL(env.GITHUB_WEB_URL).host;
	const sealed = new SealedStore(db);
	const deps: AppDeps = {
		env,
		db,
		mailer: new Mailer(env),
		emailKey: unsubscribeKey(masterKey),
		takeBackKey: takeBackKey(masterKey),
		limiter: new RateLimiter(db),
		secrets,
		sealed,
		storage: new Storage(db, env, secrets, sealed),
		integrations: new Integrations(env, secrets, () => deps),
		links,
		broker: new Broker(),
		presence: new Presence(),
		rooms: new DocRooms(links),
		workspaces: null as never,
		devices: null as never,
		vaults: null as never,
		vaultMigration: null as never,
		dataMigrations: null as never,
		layoutMoves: null as never,
		runMoves: null as never,
		metaMirror: null as never,
		direct: null as never,
		storageMoves: null as never,
		hosting: null as never,
		cluster,
		scheduler: new Scheduler((name, job) => cluster.leader(name, job)),
		github: new GithubApp(env),
		githubUsers: new GithubUsers(db, env, secrets),
		githubWebhook: [],
		repos: null as never,
		agents: null as never,
		chats: null as never,
		crew: null as never,
		delegation: null as never,
		conversationAgents: null as never,
		containers: null as never,
		mergeQueue: null as never,
		conflicts: null as never,
		retention: null as never,
		repoUnmountGuards: [],
		apps: null as never,
		previews: null as never,
		publishedPorts: null as never,
		testBaselines: null as never,
		remoteRuns: null as never,
		testRuns: null as never,
		monitors: null as never,
		actions: null as never,
		status: null as never,

		containerClosing: [],
		containerRemoving: [],
		terminals: new Terminals(),
		boxSessions: new BoxSessions(masterKey),
		terminalClosed: [],
		terminalAccessChanged: [],
		runnerWorkspaceCount: async () => 0,
		inviteAccepted: [],
		wsRoutes: [],
		runnerDto: async () => {
			throw new Error("runner routes are not installed");
		},
		mintApiKey: async () => {
			throw new Error("API key routes are not installed");
		},
	};
	if (cluster.enabled) {
		links.elsewhere = { holder: (runnerId) => cluster.remoteRunners.get(runnerId), call: (instanceId, runnerId, method, params, timeoutMs) => cluster.forward(instanceId, runnerId, method, params, timeoutMs) };
		links.onStatus((runnerId, online) => cluster.runnerLinked(runnerId, online));
		// Removing a runner or rotating its token on one process closes its link on whichever process holds it.
		const disconnectHere = links.disconnect.bind(links);
		links.disconnect = (runnerId, reason) => {
			disconnectHere(runnerId, reason);
			void cluster.publish("runner.disconnect", { runnerId, reason });
		};
		cluster.on("runner.disconnect", (body, from) => from !== cluster.instanceId && disconnectHere((body as { runnerId: string }).runnerId, (body as { reason: string }).reason));
		deps.broker.relay = (channel, name, payload) => void cluster.publish("hub", { channel, name, payload });
		cluster.on("hub", (body, from) => {
			if (from === cluster.instanceId) return;
			const { channel, name, payload } = body as { channel: string; name: Parameters<typeof deps.broker.deliver>[1]; payload: unknown };
			deps.broker.deliver(channel, name, payload);
		});
	}
	deps.mailer.record = async (entry) => void (await db.insert(emailEvent).values(entry));
	deps.devices = new RunnerDevices(deps);
	deps.vaults = new Vaults(deps);
	deps.vaultMigration = new VaultMigration(deps);
	deps.dataMigrations = new DataMigrations(deps);
	deps.layoutMoves = new LayoutMoves(deps);
	deps.runMoves = new RunMoves(deps, async (n) => {
		const ctr = n.containerId ? await deps.containers.byId(n.containerId) : null;
		await notify(deps, { userId: n.userId, workspaceId: n.workspaceId, kind: "error", title: n.title, body: n.body, href: ctr ? await deps.containers.href(ctr) : "/app" });
	});
	deps.metaMirror = new MetaMirror(deps);
	// An org bucket's sealed key is opened only on a runner holding the org's vault, which signs for the API (decision 22).
	deps.storage.remoteSigner = async (orgId, bucket, secret, requests) => {
		const holder = await deps.vaults.onlineHolder(orgId);
		return (await links.call(holder, "storage.presign", { bucket, secret, requests })).urls;
	};
	deps.direct = new DirectTickets(deps);
	deps.storageMoves = new StorageMigrations(deps);
	deps.direct.install();
	deps.workspaces = new Workspaces(deps);
	deps.workspaces.install();
	deps.repos = new Repos(deps);
	deps.repos.install();
	deps.agents = new Agents(deps);
	deps.agents.install();
	deps.crew = new Crew(deps);
	deps.chats = new ChatEngine(deps);
	deps.delegation = new Delegation(deps);
	deps.conversationAgents = new ConversationAgents(deps);
	deps.containers = new Containers(deps);
	deps.testRuns = new TestRuns(deps);
	deps.testRuns.install();
	deps.containers.install();
	deps.mergeQueue = new MergeQueue(deps);
	deps.mergeQueue.install();
	deps.chats.install();
	deps.delegation.install();
	deps.conversationAgents.install();
	deps.hosting = new Hosting(deps);
	deps.hosting.install();
	deps.apps = new Apps(deps, masterKey);
	deps.previews = new Previews(deps, masterKey);
	deps.publishedPorts = new PublishedPorts(deps, masterKey);
	deps.apps.install();
	new DiffReviewer(deps).install();
	new SyncPeers(deps).install();
	deps.testBaselines = new TestBaselines(deps);
	deps.testBaselines.install();
	deps.remoteRuns = new RemoteRuns(deps);
	deps.remoteRuns.install();
	deps.monitors = new Monitors(deps);
	deps.monitors.install();
	deps.actions = new Actions(deps);
	deps.actions.install();
	deps.status = new Status(deps);
	deps.status.install();
	new BoxCli(deps).install();
	deps.conflicts = new Conflicts(deps);
	deps.conflicts.install();
	deps.retention = new Retention(deps);

	return deps;
}
