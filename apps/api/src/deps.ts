import type { Db } from "./db/client.ts";
import type { orgInvite } from "./db/schema/index.ts";
import type { Env } from "./env.ts";
import { Mailer } from "./lib/email.ts";
import { LinkRegistry } from "./lib/link-registry.ts";
import { loadMasterKey } from "./lib/master-key.ts";
import { RateLimiter } from "./lib/rate-limit.ts";
import { SecretBox, SecretStore } from "./lib/secretbox.ts";
import { Storage } from "./lib/storage.ts";
import { Workspaces } from "./lib/workspaces.ts";
import { Broker } from "./ws/broker.ts";
import { DocRooms } from "./ws/doc-rooms.ts";
import { Presence } from "./ws/hub.ts";
import type { WsRoute } from "./ws/router.ts";
import { type TerminalRecord, Terminals } from "./lib/terminals.ts";

/** Everything a request handler or background job may need. Built once in `bootApi`. */
export interface AppDeps {
	env: Env;
	db: Db;
	mailer: Mailer;
	limiter: RateLimiter;
	secrets: SecretStore;
	storage: Storage;
	/** Connected runners and the RPC plumbing to them. */
	links: LinkRegistry;
	/** Realtime fan-out to browsers. */
	broker: Broker;
	presence: Presence;
	/** Live canvas documents. */
	rooms: DocRooms;
	workspaces: Workspaces;
	terminals: Terminals;
	/** Called when a terminal is closed through the API. */
	terminalClosed: ((record: TerminalRecord) => void)[];
	/** How many live workspaces a runner hosts. */
	runnerWorkspaceCount: (runnerId: string) => Promise<number>;
	/** Called after someone joins through an invite (workspace roles hook in here). */
	inviteAccepted: ((event: { invite: typeof orgInvite.$inferSelect; userId: string }) => Promise<void>)[];
	/** WebSocket endpoints, matched in order before Hono sees the request. */
	// biome-ignore lint/suspicious/noExplicitAny: routes carry their own data type
	wsRoutes: WsRoute<any>[];
}

export function createDeps(env: Env, db: Db): AppDeps {
	const secrets = new SecretStore(db, new SecretBox(loadMasterKey(env)));
	const links = new LinkRegistry();
	const deps: AppDeps = {
		env,
		db,
		mailer: new Mailer(env),
		limiter: new RateLimiter(db),
		secrets,
		storage: new Storage(db, env, secrets),
		links,
		broker: new Broker(),
		presence: new Presence(),
		rooms: new DocRooms(links),
		workspaces: null as never,
		terminals: new Terminals(),
		terminalClosed: [],
		runnerWorkspaceCount: async () => 0,
		inviteAccepted: [],
		wsRoutes: [],
	};
	deps.workspaces = new Workspaces(deps);
	deps.workspaces.install();
	return deps;
}
