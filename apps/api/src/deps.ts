import type { Db } from "./db/client.ts";
import type { Runner } from "@yard/shared/contract";
import type { z } from "zod";
import { type container, emailEvent, type orgInvite, type runner } from "./db/schema/index.ts";
import { Apps } from "./lib/apps/lifecycle.ts";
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
import { DirectTickets } from "./lib/direct-tickets.ts";
import { StorageMigrations } from "./lib/storage-migration.ts";
import { HosterLinks } from "./ws/hoster-link.ts";
import { Cluster } from "./lib/cluster/cluster.ts";
import { loadMasterKey } from "./lib/master-key.ts";
import { unsubscribeKey } from "./lib/email-preferences.ts";
import { RateLimiter } from "./lib/rate-limit.ts";
import { Repos } from "./lib/repos.ts";
import { Retention } from "./lib/retention.ts";
import { RunnerDist } from "./lib/runner-dist.ts";
import { createDrivers, Integrations } from "./lib/integrations/index.ts";
import { IntegrationJobs } from "./lib/integrations/jobs.ts";
import { McpServers } from "./lib/integrations/mcp.ts";
import { SecretBox, SecretStore } from "./lib/secretbox.ts";
import { Storage } from "./lib/storage.ts";
import { Workspaces } from "./lib/workspaces.ts";
import { Broker } from "./ws/broker.ts";
import { DocRooms } from "./ws/doc-rooms.ts";
import { Presence } from "./ws/hub.ts";
import type { WsRoute } from "./ws/router.ts";
import { type TerminalRecord, Terminals } from "./lib/terminals.ts";
import { BoxCli } from "./lib/box-cli.ts";
import { BoxSessions } from "./lib/box-session.ts";
import { TestBaselines } from "./lib/test-baselines.ts";

/** Everything a request handler or background job may need. Built once in `bootApi`. */
export interface AppDeps {
	env: Env;
	db: Db;
	mailer: Mailer;
	/** Signs the unsubscribe links in optional email (`lib/email-preferences.ts`). */
	emailKey: Buffer;
	limiter: RateLimiter;
	secrets: SecretStore;
	storage: Storage;
	/** Keys people and organizations connected for outside services (Mistral, …). */
	integrations: Integrations;
	integrationJobs: IntegrationJobs;
	mcpServers: McpServers;
	/** Connected runners and the RPC plumbing to them. */
	links: LinkRegistry;
	/** Which machine each runner is pinned to, and connections held for an admin's decision. */
	devices: RunnerDevices;
	/** Tickets for browsers that reach a runner on its own domain. */
	direct: DirectTickets;
	/** Workspaces moving from one storage bucket to another. */
	storageMoves: StorageMigrations;
	/** Connected hosters. */
	hosters: HosterLinks;
	/** Several API processes: the bus, the process registry, forwarding and job locks. Inert with CLUSTER=off. */
	cluster: Cluster;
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
	/** Compiled runner builds people download from the app. */
	runnerDist: RunnerDist;
	/** Throw to stop a repository being removed from a workspace (e.g. containers still use it). */
	repoUnmountGuards: ((workspaceId: string, repoId: string) => Promise<void>)[];
	/** Apps of projects on hosters. */
	apps: Apps;
	/** What fails on each repository's base branch, and projects' runs compared with it. */
	testBaselines: TestBaselines;
	/** Called before a project is closed, and before it is deleted (best effort: they must not throw). */
	containerClosing: ((row: typeof container.$inferSelect) => Promise<void>)[];
	containerRemoving: ((row: typeof container.$inferSelect) => Promise<void>)[];
	/** Called for every verified GitHub webhook delivery. */
	githubWebhook: ((event: string, payload: unknown) => Promise<void> | void)[];
	terminals: Terminals;
	/** Signs and checks the sessions the `yard` command in a box acts with. */
	boxSessions: BoxSessions;
	/** Called when a terminal is closed through the API. */
	terminalClosed: ((record: TerminalRecord) => void)[];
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
	const cluster = new Cluster(env, db, masterKey);
	const links = new LinkRegistry();
	const deps: AppDeps = {
		env,
		db,
		mailer: new Mailer(env),
		emailKey: unsubscribeKey(masterKey),
		limiter: new RateLimiter(db),
		secrets,
		storage: new Storage(db, env, secrets),
		integrations: new Integrations(secrets, createDrivers(env)),
		mcpServers: new McpServers(db, secrets),
		links,
		broker: new Broker(),
		presence: new Presence(),
		rooms: new DocRooms(links),
		workspaces: null as never,
		devices: null as never,
		direct: null as never,
		storageMoves: null as never,
		hosters: new HosterLinks(),
		cluster,
		github: new GithubApp(env),
		githubUsers: new GithubUsers(db, env, secrets),
		githubWebhook: [],
		repos: null as never,
		agents: null as never,
		chats: null as never,
		containers: null as never,
		mergeQueue: null as never,
		conflicts: null as never,
		retention: null as never,
		integrationJobs: null as never,
		runnerDist: new RunnerDist(env.RUNNER_DIST_DIR),
		repoUnmountGuards: [],
		apps: null as never,
		testBaselines: null as never,
		containerClosing: [],
		containerRemoving: [],
		terminals: new Terminals(),
		boxSessions: new BoxSessions(masterKey),
		terminalClosed: [],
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
		const hosterHere = deps.hosters.disconnect.bind(deps.hosters);
		deps.hosters.disconnect = (hosterId, reason) => {
			hosterHere(hosterId, reason);
			void cluster.publish("hoster.disconnect", { hosterId, reason });
		};
		cluster.on("hoster.disconnect", (body, from) => from !== cluster.instanceId && hosterHere((body as { hosterId: string }).hosterId, (body as { reason: string }).reason));
		deps.broker.relay = (channel, name, payload) => void cluster.publish("hub", { channel, name, payload });
		cluster.on("hub", (body, from) => {
			if (from === cluster.instanceId) return;
			const { channel, name, payload } = body as { channel: string; name: Parameters<typeof deps.broker.deliver>[1]; payload: unknown };
			deps.broker.deliver(channel, name, payload);
		});
	}
	deps.mailer.record = async (entry) => void (await db.insert(emailEvent).values(entry));
	deps.integrationJobs = new IntegrationJobs(deps);
	deps.devices = new RunnerDevices(deps);
	deps.direct = new DirectTickets(deps);
	deps.storageMoves = new StorageMigrations(deps);
	deps.direct.install();
	deps.workspaces = new Workspaces(deps);
	deps.workspaces.install();
	deps.repos = new Repos(deps);
	deps.repos.install();
	deps.agents = new Agents(deps);
	deps.agents.install();
	deps.chats = new ChatEngine(deps);
	deps.containers = new Containers(deps);
	deps.containers.install();
	deps.mergeQueue = new MergeQueue(deps);
	deps.mergeQueue.install();
	deps.chats.install();
	deps.apps = new Apps(deps, masterKey);
	deps.apps.install();
	deps.testBaselines = new TestBaselines(deps);
	deps.testBaselines.install();
	new BoxCli(deps).install();
	deps.conflicts = new Conflicts(deps);
	deps.conflicts.install();
	deps.retention = new Retention(deps);
	return deps;
}
