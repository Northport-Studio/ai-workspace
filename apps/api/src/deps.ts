import type { Db } from "./db/client.ts";
import type { orgInvite } from "./db/schema/index.ts";
import type { Env } from "./env.ts";
import { Mailer } from "./lib/email.ts";
import { LinkRegistry } from "./lib/link-registry.ts";
import { loadMasterKey } from "./lib/master-key.ts";
import { RateLimiter } from "./lib/rate-limit.ts";
import { SecretBox, SecretStore } from "./lib/secretbox.ts";
import { Storage } from "./lib/storage.ts";
import type { WsRoute } from "./ws/router.ts";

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
	/** How many live workspaces a runner hosts. Replaced once workspaces exist. */
	runnerWorkspaceCount: (runnerId: string) => Promise<number>;
	/** Called after someone joins through an invite (workspace roles hook in here). */
	inviteAccepted: ((event: { invite: typeof orgInvite.$inferSelect; userId: string }) => Promise<void>)[];
	/** WebSocket endpoints, matched in order before Hono sees the request. */
	// biome-ignore lint/suspicious/noExplicitAny: routes carry their own data type
	wsRoutes: WsRoute<any>[];
}

export function createDeps(env: Env, db: Db): AppDeps {
	const secrets = new SecretStore(db, new SecretBox(loadMasterKey(env)));
	return {
		env,
		db,
		mailer: new Mailer(env),
		limiter: new RateLimiter(db),
		secrets,
		storage: new Storage(db, env, secrets),
		links: new LinkRegistry(),
		runnerWorkspaceCount: async () => 0,
		inviteAccepted: [],
		wsRoutes: [],
	};
}
