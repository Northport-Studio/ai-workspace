import { createHash } from "node:crypto";
import { newId, notFound, RequestError } from "@yard/shared";
import type { AgentAccount, AgentChoice, AgentLoginEvent, AgentLoginState, AgentProvider } from "@yard/shared/contract";
import { modelFor } from "@yard/shared/contract";
import { and, desc, eq, inArray, notExists, or } from "drizzle-orm";
import { agentAccount, agentAccountWorkspace, org, orgMember, runner, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { ApiKeyAuth } from "./api-keys.ts";
import type { RunnerStreamHandle } from "./link-registry.ts";
import { inPrivateOrg, keepingRunner } from "./private-content.ts";
import { workspaceAccess } from "./workspace-scope.ts";

export type AgentAccountRow = typeof agentAccount.$inferSelect;

/** Which runner a sign-in prefers: the person's own, then their organization's, then an official one. */
const RUNNER_RANK: Record<"official" | "org" | "personal", number> = { personal: 0, org: 1, official: 2 };
const LOGIN_TTL_MS = 10 * 60_000;
/**
 * How long a sign-in waits for its runner to come back after the link dropped. The runner keeps the CLI waiting
 * for its code longer than this (`LoginManager`), so an attach within it finds the attempt.
 */
const LOGIN_RECONNECT_MS = 4 * 60_000;
/**
 * A CLI refreshes its tokens as it starts. Another turn of the same account waits this long at most before it
 * starts too, so the two do not both spend the same single-use refresh token.
 */
const REFRESH_WINDOW_MS = 8_000;
const secretName = (accountId: string) => `agent:${accountId}`;
/** A stored credential that is an API key rather than a CLI's credential directory. */
const KEY_PREFIX = "key:";

/** What a returned bundle says it follows (`agent.credentials`'s `from`). */
export const bundleDigest = (bundle: string) => createHash("sha256").update(bundle).digest("hex");

/** A workspace an account is pinned to, as Account → Agents names it. */
export interface AccountLink {
	id: string;
	name: string;
	orgName: string;
}

export const toAgentAccount = (row: AgentAccountRow, links: AccountLink[] = []): AgentAccount => ({
	id: row.id,
	provider: row.provider,
	label: row.label,
	status: row.status,
	auth: row.auth,
	isActive: row.isActive,
	workspaces: links,
	lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
	createdAt: row.createdAt.toISOString(),
});

/** What a turn runs with: which CLI, which model, and whose credentials. */
export interface ResolvedAgent {
	provider: AgentProvider;
	model: string | null;
	effort: string | null;
	accountId: string | null;
	credentials: string | undefined;
	/** Set instead of `credentials` when the account is an API key. */
	apiKey?: string;
	/** Private content mode: the runner that keeps this account's sign-in or key; neither `credentials` nor `apiKey` is set. */
	keptOn?: string | null;
}

interface LoginSession {
	accountId: string;
	userId: string;
	provider: AgentProvider;
	/** The attempt's id on the runner: a new stream after a dropped link attaches to it. */
	loginId: string;
	runnerId: string;
	/** A private runner: it keeps what the sign-in gives and tells the API only its digest. */
	keep: boolean;
	state: AgentLoginState;
	stream: RunnerStreamHandle | null;
	timer: ReturnType<typeof setTimeout>;
	/** The link dropped: waiting (until this timer) for the runner to come back. */
	reconnect: ReturnType<typeof setTimeout> | null;
	/**
	 * The code pasted last. Sent again on a new stream after a dropped link: it may have gone out on a socket that was
	 * already dead. The runner ignores a code it already has.
	 */
	code: string | null;
}

/** A running turn's hold on its account's credentials. */
interface TurnUse {
	accountId: string;
	/** Digest of the latest bundle this turn holds: the one it was handed, then each refresh of it that was stored. */
	digest: string;
	/** Resolves once the turn is past the moment its CLI refreshes tokens (see `REFRESH_WINDOW_MS`). */
	settled: Promise<void>;
	settle(): void;
}

/**
 * People's agent accounts and the sign-in flow for them. A sign-in runs the
 * CLI's own login inside a sandbox on a runner; the API only relays the URL
 * out and the pasted code in, then seals the credential files it gets back.
 */
export class Agents {
	private readonly logins = new Map<string, LoginSession>();
	/** Running turns that hold an account's credentials, by turn id. */
	private readonly turns = new Map<string, TurnUse>();
	/** Credential writes, one at a time per account, so compare-and-store cannot interleave. */
	private readonly writes = new Map<string, Promise<unknown>>();

	constructor(private readonly deps: AppDeps) {}

	/** Hooks into the runner link: refreshed credentials coming back, and runners coming back to a sign-in. */
	install(): void {
		const { links } = this.deps;
		links.handle("agent.credentials", async (runnerId, p) => ({ saved: await this.returnCredentials(p.accountId, p.from, p.bundle, { runnerId, turnId: p.turnId }) }));
		// Private content mode: a runner that keeps an account's sign-in says only that it refreshed it, and to what digest.
		links.handle("agent.credentialsRefreshed", async (runnerId, p) => {
			const [row] = await this.deps.db.select().from(agentAccount).where(eq(agentAccount.id, p.accountId));
			if (!row || row.keptOnRunnerId !== runnerId) throw new RequestError(404, "agent_account_not_found");
			await this.deps.db.update(agentAccount).set({ keptDigest: p.digest, status: "active" }).where(eq(agentAccount.id, row.id));
			for (const t of this.turns.values()) if (t.accountId === row.id) t.settle();
			return { ok: true };
		});
		// A key a person gave their private runner directly: the account must be theirs, waiting for one, and the runner
		// one of their private org's.
		links.handle("agent.keptKey", async (runnerId, p) => {
			const [row] = await this.deps.db.select().from(agentAccount).where(and(eq(agentAccount.id, p.accountId), eq(agentAccount.userId, p.userId)));
			if (!row || row.auth !== "api_key" || !links.isPrivate(runnerId) || !(await this.runnersOf(p.userId)).some((r) => r.id === runnerId)) return { ok: false };
			await this.deps.secrets.delete("user", row.userId, secretName(row.id));
			await this.deps.db.update(agentAccount).set({ status: "active", keptOnRunnerId: runnerId, keptDigest: p.digest }).where(eq(agentAccount.id, row.id));
			await this.becomeActive(row);
			this.deps.broker.publish(`user:${row.userId}`, "agent.login", { accountId: row.id, phase: "authorized", url: null, userCode: null, error: null });
			return { ok: true };
		});
		links.onStatus((runnerId, online) => {
			if (!online) return;
			for (const session of this.logins.values()) if (session.runnerId === runnerId && session.reconnect) void this.reattach(session);
		});
	}

	async list(userId: string): Promise<AgentAccountRow[]> {
		return this.deps.db.select().from(agentAccount).where(eq(agentAccount.userId, userId)).orderBy(agentAccount.createdAt);
	}

	/** The workspaces each of this person's accounts is pinned to, by account id. */
	async linksOf(userId: string): Promise<Map<string, AccountLink[]>> {
		const rows = await this.deps.db
			.select({ accountId: agentAccountWorkspace.accountId, id: workspace.id, name: workspace.name, orgName: org.name })
			.from(agentAccountWorkspace)
			.innerJoin(workspace, eq(workspace.id, agentAccountWorkspace.workspaceId))
			.innerJoin(org, eq(org.id, workspace.orgId))
			.where(eq(agentAccountWorkspace.userId, userId))
			.orderBy(workspace.name);
		const links = new Map<string, AccountLink[]>();
		for (const { accountId, ...link } of rows) links.set(accountId, [...(links.get(accountId) ?? []), link]);
		return links;
	}

	private async pinned(accountId: string): Promise<boolean> {
		const [link] = await this.deps.db.select({ id: agentAccountWorkspace.accountId }).from(agentAccountWorkspace).where(eq(agentAccountWorkspace.accountId, accountId)).limit(1);
		return !!link;
	}

	/**
	 * When none of this person's unpinned, signed-in accounts of `provider` is the one in use, the one used last
	 * becomes it. Pinned accounts never are: they run only in their workspaces.
	 */
	private async promoteNext(userId: string, provider: AgentProvider): Promise<void> {
		const { db } = this.deps;
		const unpinned = notExists(db.select({ id: agentAccountWorkspace.accountId }).from(agentAccountWorkspace).where(eq(agentAccountWorkspace.accountId, agentAccount.id)));
		const candidates = await db
			.select()
			.from(agentAccount)
			.where(and(eq(agentAccount.userId, userId), eq(agentAccount.provider, provider), eq(agentAccount.status, "active"), unpinned))
			.orderBy(desc(agentAccount.lastUsedAt));
		if (!candidates.length || candidates.some((a) => a.isActive)) return;
		await db.update(agentAccount).set({ isActive: true }).where(eq(agentAccount.id, candidates[0]!.id));
	}

	/** An account, only if it belongs to this user. Someone else's id is a 404. */
	async owned(userId: string, accountId: string): Promise<AgentAccountRow> {
		const [row] = await this.deps.db.select().from(agentAccount).where(and(eq(agentAccount.id, accountId), eq(agentAccount.userId, userId)));
		if (!row) throw new RequestError(404, "agent_account_not_found");
		return row;
	}

	/**
	 * `onRunner`: an API key the person gives their private org's runner over its direct session (`agent.storeKey`).
	 * The account waits (pending) until that runner says it has the key (`agent.keptKey`); the API never sees it.
	 */
	async create(userId: string, provider: AgentProvider, label?: string, apiKey?: string, onRunner = false): Promise<AgentAccountRow> {
		if (provider === "fake" && (apiKey || !this.deps.env.YARD_ENABLE_FAKE_AGENT)) throw new RequestError(400, "invalid_provider", "That agent is not available.");
		if (onRunner && apiKey) throw new RequestError(400, "invalid_request", "A key kept on the runner is given to the runner, not to Yard.");
		if (apiKey && (await inPrivateOrg(this.deps.db, userId))) throw new RequestError(409, "key_on_runner", "Your organization keeps agent keys on its runner: give the key to the runner from a workspace page.");
		const existing = await this.list(userId);
		if (existing.length >= 12) throw new RequestError(409, "too_many_accounts", "Remove an agent account before adding another.");
		const n = existing.filter((a) => a.provider === provider).length;
		const names: Record<AgentProvider, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor", fake: "Scripted agent" };
		const [row] = await this.deps.db
			.insert(agentAccount)
			.values({
				userId,
				provider,
				label: label || (apiKey || onRunner ? `${names[provider]} API key` : n ? `${names[provider]} ${n + 1}` : names[provider]),
				...(apiKey ? { auth: "api_key" as const, status: "active" as const } : onRunner ? { auth: "api_key" as const } : {}),
			})
			.returning();
		if (!apiKey) return row!;
		// A key is ready at once: there is no sign-in. It becomes the one in use when the provider has none yet
		// (pinned accounts are never the one in use, so they do not count).
		await this.deps.secrets.put("user", userId, secretName(row!.id), KEY_PREFIX + apiKey);
		const inUse = existing.some((a) => a.provider === provider && a.isActive);
		if (inUse) return row!;
		const [active] = await this.deps.db.update(agentAccount).set({ isActive: true }).where(eq(agentAccount.id, row!.id)).returning();
		return active!;
	}

	async setActive(userId: string, accountId: string): Promise<AgentAccountRow> {
		const row = await this.owned(userId, accountId);
		if (row.status !== "active") throw new RequestError(409, "agent_account_not_signed_in", "Sign this account in first.");
		if (await this.pinned(row.id)) throw new RequestError(409, "agent_account_workspace_only", "This account is pinned to workspaces. Unpin it to use it everywhere.");
		await this.deps.db.update(agentAccount).set({ isActive: false }).where(and(eq(agentAccount.userId, userId), eq(agentAccount.provider, row.provider)));
		const [updated] = await this.deps.db.update(agentAccount).set({ isActive: true }).where(eq(agentAccount.id, row.id)).returning();
		return updated!;
	}

	async remove(userId: string, accountId: string): Promise<void> {
		const row = await this.owned(userId, accountId);
		this.cancelLogin(row.id);
		// Kept on a private runner: it deletes its copy (once it is back, if it is offline now: `agent.forget` is idempotent).
		if (row.keptOnRunnerId && this.deps.links.isOnline(row.keptOnRunnerId)) {
			await this.deps.links.call(row.keptOnRunnerId, "agent.forget", { accountId: row.id }).catch((err) => console.warn(JSON.stringify({ tag: "agent_forget_failed", accountId: row.id, error: String(err) })));
		}
		await this.deps.secrets.delete("user", userId, secretName(row.id));
		await this.deps.db.delete(agentAccount).where(eq(agentAccount.id, row.id));
		// Another signed-in account of the same provider takes over.
		if (row.isActive) await this.promoteNext(userId, row.provider);
	}

	/** Pins an account to a workspace the person can open. It replaces their other account of that provider there. */
	async link(userId: string, accountId: string, workspaceId: string, key?: ApiKeyAuth): Promise<void> {
		const { db } = this.deps;
		const row = await this.owned(userId, accountId);
		if (!(await workspaceAccess(db, userId, workspaceId, key))) throw notFound("workspace_not_found");
		await db.transaction(async (tx) => {
			await tx
				.delete(agentAccountWorkspace)
				.where(and(eq(agentAccountWorkspace.userId, userId), eq(agentAccountWorkspace.workspaceId, workspaceId), eq(agentAccountWorkspace.provider, row.provider)));
			await tx.insert(agentAccountWorkspace).values({ accountId: row.id, workspaceId, userId, provider: row.provider });
			if (row.isActive) await tx.update(agentAccount).set({ isActive: false }).where(eq(agentAccount.id, row.id));
		});
		if (row.isActive) await this.promoteNext(userId, row.provider);
	}

	/**
	 * Unpins it. With no pins left it runs everywhere again, and becomes the one in use when its provider has none.
	 * A workspace the person can no longer open can still be unpinned: the pin is theirs.
	 */
	async unlink(userId: string, accountId: string, workspaceId: string): Promise<void> {
		const row = await this.owned(userId, accountId);
		await this.deps.db.delete(agentAccountWorkspace).where(and(eq(agentAccountWorkspace.accountId, row.id), eq(agentAccountWorkspace.workspaceId, workspaceId)));
		await this.promoteNext(userId, row.provider);
	}

	/**
	 * Picks the agent for a turn: what was asked for, else the fallback (a
	 * workspace or container default), else whichever account the person used
	 * last. In a workspace (`fallback.workspaceId`) an account pinned there is
	 * the one its agent runs with; accounts pinned elsewhere are never used.
	 * Throws 412 when they have nothing signed in.
	 */
	async resolve(userId: string, choice: AgentChoice, fallback: { provider?: string | null; model?: string | null; effort?: string | null; workspaceId?: string | null } = {}): Promise<ResolvedAgent> {
		const { db, env, secrets } = this.deps;
		const all = await db.select().from(agentAccount).where(eq(agentAccount.userId, userId)).orderBy(desc(agentAccount.lastUsedAt));
		const links = await db.select({ accountId: agentAccountWorkspace.accountId, workspaceId: agentAccountWorkspace.workspaceId }).from(agentAccountWorkspace).where(eq(agentAccountWorkspace.userId, userId));
		const pinned = new Set(links.map((l) => l.accountId));
		const here = new Set(links.filter((l) => !!fallback.workspaceId && l.workspaceId === fallback.workspaceId).map((l) => l.accountId));
		const signedIn = all.filter((a) => a.status === "active" && !pinned.has(a.id));
		// The account pinned to this workspace, whether or not it is signed in: falling back to another would bill
		// someone else's account. Else the account in use for each agent, or, when that one is not signed in (it
		// expired, and another was signed in since), another of the same agent that is. The web shows the same one as connected.
		const forProvider = (provider: string) =>
			all.find((a) => a.provider === provider && here.has(a.id)) ?? signedIn.find((a) => a.provider === provider && a.isActive) ?? signedIn.find((a) => a.provider === provider);
		const wanted = choice.provider ?? ((fallback.provider as AgentProvider | null | undefined) || undefined);
		const anyInUse = all.find((a) => here.has(a.id) && a.status === "active") ?? signedIn.find((a) => a.isActive) ?? signedIn[0];
		const account = (wanted ? forProvider(wanted) : undefined) ?? (choice.provider ? undefined : anyInUse && forProvider(anyInUse.provider));
		// The model and effort only carry over when they were chosen for the same CLI.
		const sameAsFallback = !!account && account.provider === fallback.provider;
		const pick = (chosen: string | undefined, inherited: string | null | undefined) => (choice.provider || chosen !== undefined ? chosen || null : sameAsFallback ? inherited || null : null);

		if (!account) {
			// Tests and demos: a scripted agent that needs no account.
			if (env.YARD_ENABLE_FAKE_AGENT && (!wanted || wanted === "fake")) return { provider: "fake", model: modelFor("fake", null), effort: null, accountId: null, credentials: undefined };
			throw new RequestError(412, "agent_not_connected", wanted ? "Sign in to that agent first (Account → Agents)." : "Connect an agent account first (Account → Agents).");
		}
		// Only a pinned account gets here signed out.
		if (account.status !== "active") throw new RequestError(412, "agent_not_connected", `The ${account.label} account pinned to this workspace needs signing in again (Account → Agents).`);
		const model = modelFor(account.provider, pick(choice.model, fallback.model));
		// Kept on a private runner: the API has nothing to hand over, only the account to name.
		if (account.keptOnRunnerId) {
			if (!account.isActive && !pinned.has(account.id)) await this.setActive(userId, account.id).catch(() => {});
			return { provider: account.provider, model, effort: pick(choice.effort, fallback.effort), accountId: account.id, credentials: undefined, keptOn: account.keptOnRunnerId };
		}
		const stored = await secrets.read("user", userId, secretName(account.id));
		if (stored.state === "missing") {
			// Shown as "needs signing in" in Account → Agents, rather than as an account that looks fine and never works.
			await this.markExpired(account.id).catch(() => {});
			throw new RequestError(412, "agent_not_connected", "That agent account needs signing in again (Account → Agents).");
		}
		if (stored.state === "unreadable") {
			// Sealed under another master key: the server's key changed, not the account. It is not marked signed out,
			// so it works again as soon as the right key is back; signing in again stores it under the current one.
			throw new RequestError(412, "agent_not_connected", "This server cannot read that agent's saved sign-in (its master key changed). Sign in again under Account → Agents.");
		}
		const credentials = stored.value;
		// The one in use was not signed in: this one takes its place, so Account → Agents says what turns use.
		if (!account.isActive && !pinned.has(account.id)) await this.setActive(userId, account.id).catch(() => {});
		const which = credentials.startsWith(KEY_PREFIX) ? { credentials: undefined, apiKey: credentials.slice(KEY_PREFIX.length) } : { credentials };
		return { provider: account.provider, model, effort: pick(choice.effort, fallback.effort), accountId: account.id, ...which };
	}

	/** Which agent a turn uses when the sender does not say: the container's choice, else the workspace's, else the organization's. */
	async defaultsFor(
		ws: { id: string; orgId: string; defaultAgent: string | null; defaultModel: string | null; defaultEffort: string | null },
		ctr?: { provider: string | null; model: string | null; effort: string | null } | null,
	): Promise<{ provider: string | null; model: string | null; effort: string | null; workspaceId: string }> {
		// The workspace goes along so `resolve` can pick the account pinned there.
		const workspaceId = ws.id;
		if (ctr?.provider) return { provider: ctr.provider, model: ctr.model, effort: ctr.effort, workspaceId };
		if (ws.defaultAgent) return { provider: ws.defaultAgent, model: ws.defaultModel, effort: ws.defaultEffort, workspaceId };
		const [o] = await this.deps.db.select({ provider: org.defaultAgent, model: org.defaultModel, effort: org.defaultEffort }).from(org).where(eq(org.id, ws.orgId));
		return { ...(o ?? { provider: null, model: null, effort: null }), workspaceId };
	}

	/** Runs `fn` after every earlier credential write of this account. */
	private serial<T>(accountId: string, fn: () => Promise<T>): Promise<T> {
		const previous = this.writes.get(accountId) ?? Promise.resolve();
		const next = previous.catch(() => {}).then(fn);
		this.writes.set(accountId, next);
		void next.finally(() => {
			if (this.writes.get(accountId) === next) this.writes.delete(accountId);
		}).catch(() => {});
		return next;
	}

	/** Stores what a sign-in handed back: a new sign-in replaces whatever was there. */
	async saveCredentials(userId: string, accountId: string, bundle: string): Promise<void> {
		await this.serial(accountId, () => this.deps.secrets.put("user", userId, secretName(accountId), bundle));
	}

	/**
	 * Stores tokens a turn refreshed, but only while the account still holds the bundle the turn started from
	 * (`from`, its digest). A turn that started from an older bundle, or that comes back after another turn already
	 * stored a refresh, must not overwrite the newer tokens: with single-use refresh tokens that would sign the
	 * account out. True when stored (or already there). `runnerId`: the call came from a runner, which must be one
	 * the account's owner may run agents on.
	 */
	async returnCredentials(accountId: string, from: string, bundle: string, by: { runnerId?: string; userId?: string; turnId?: string } = {}): Promise<boolean> {
		const { db, secrets } = this.deps;
		const [row] = await db.select().from(agentAccount).where(eq(agentAccount.id, accountId));
		if (!row || (by.userId && row.userId !== by.userId) || row.auth === "api_key") throw new RequestError(404, "agent_account_not_found");
		if (by.runnerId && !(await this.runnersOf(row.userId)).some((r) => r.id === by.runnerId)) throw new RequestError(404, "agent_account_not_found");
		const saved = await this.serial(accountId, async () => {
			const stored = await secrets.read("user", row.userId, secretName(accountId));
			if (stored.state !== "ok") return false;
			if (stored.value === bundle) return true;
			if (bundleDigest(stored.value) !== from) return false;
			await secrets.put("user", row.userId, secretName(accountId), bundle);
			return true;
		});
		if (!saved) console.warn(JSON.stringify({ tag: "agent_credentials_stale", accountId, note: "a turn returned tokens refreshed from an older bundle; the newer ones were kept" }));
		const use = by.turnId ? this.turns.get(by.turnId) : undefined;
		if (saved && use?.accountId === accountId) use.digest = bundleDigest(bundle);
		// Refreshed and stored: turns waiting to start with this account can go now.
		if (saved) for (const t of this.turns.values()) if (t.accountId === accountId) t.settle();
		return saved;
	}

	/** Tokens a turn's stream carried back (a runner without `agent.credentials`, or one that could not call it). */
	async takeTurnCredentials(turnId: string, agent: ResolvedAgent, userId: string, bundle: string): Promise<void> {
		if (!agent.accountId || !agent.credentials) return;
		const from = this.turns.get(turnId)?.digest ?? bundleDigest(agent.credentials);
		await this.returnCredentials(agent.accountId, from, bundle, { userId, turnId });
	}

	/**
	 * A turn is about to hand `agent`'s credentials to a runner. When another turn of the same account started a
	 * moment ago it may be refreshing them right now: this one waits for that (or a few seconds), then takes the
	 * latest bundle. Call `endTurn` when the turn is over.
	 */
	async beginTurn(turnId: string, userId: string, agent: ResolvedAgent): Promise<ResolvedAgent> {
		const accountId = agent.accountId;
		if (!accountId || !agent.credentials) return agent;
		const others = [...this.turns.values()].filter((t) => t.accountId === accountId);
		let current = agent;
		if (others.length) {
			await Promise.all(others.map((t) => t.settled));
			const stored = await this.deps.secrets.read("user", userId, secretName(accountId));
			if (stored.state === "ok" && !stored.value.startsWith(KEY_PREFIX)) current = { ...agent, credentials: stored.value };
		}
		let settle = () => {};
		const settled = new Promise<void>((resolve) => {
			const timer = setTimeout(() => settle(), REFRESH_WINDOW_MS);
			timer.unref?.();
			settle = () => {
				clearTimeout(timer);
				resolve();
			};
		});
		this.turns.set(turnId, { accountId, digest: bundleDigest(current.credentials!), settled, settle: () => settle() });
		return current;
	}

	endTurn(turnId: string): void {
		this.turns.get(turnId)?.settle();
		this.turns.delete(turnId);
	}

	/**
	 * The provider refused a turn's credentials. The account is marked signed out, unless the bundle the turn ran
	 * with is no longer what is stored: then another turn refreshed the tokens meanwhile (and this one raced it with
	 * the spent ones), and the account is fine.
	 */
	async rejected(turnId: string, agent: ResolvedAgent, userId: string): Promise<void> {
		if (!agent.accountId) return;
		if (agent.credentials) {
			const held = this.turns.get(turnId)?.digest ?? bundleDigest(agent.credentials);
			const stored = await this.deps.secrets.read("user", userId, secretName(agent.accountId));
			if (stored.state === "unreadable") return;
			if (stored.state === "ok" && bundleDigest(stored.value) !== held) {
				console.warn(JSON.stringify({ tag: "agent_auth_race", accountId: agent.accountId, note: "refused with tokens another turn had already refreshed; not marked signed out" }));
				return;
			}
		}
		await this.markExpired(agent.accountId);
	}

	async touch(accountId: string): Promise<void> {
		await this.deps.db.update(agentAccount).set({ lastUsedAt: new Date() }).where(eq(agentAccount.id, accountId));
	}

	/** The provider rejected the account's credentials: it needs signing in again. */
	async markExpired(accountId: string): Promise<void> {
		await this.deps.db.update(agentAccount).set({ status: "expired" }).where(eq(agentAccount.id, accountId));
	}

	// ---- sign-in -----------------------------------------------------------------------

	/** Runners this person may run a sign-in on: their orgs' own, their personal ones, and official ones. Online ones only. */
	private async runnersOf(userId: string): Promise<{ id: string; name: string; scope: "official" | "org" | "personal" }[]> {
		const { db } = this.deps;
		const orgIds = (await db.select({ orgId: orgMember.orgId }).from(orgMember).where(eq(orgMember.userId, userId))).map((r) => r.orgId);
		return db
			.select({ id: runner.id, name: runner.name, scope: runner.scope })
			.from(runner)
			.where(or(eq(runner.scope, "official"), orgIds.length ? and(eq(runner.scope, "org"), inArray(runner.orgId, orgIds)) : undefined, and(eq(runner.scope, "personal"), eq(runner.ownerId, userId))));
	}

	/** The runner a sign-in runs on (`preferred`, else personal before org before official), and every online one it could run on instead. */
	private async loginRunner(userId: string, preferred?: string): Promise<{ runner: { id: string; name: string }; runners: { id: string; name: string }[] }> {
		const { links, db } = this.deps;
		const rows = await this.runnersOf(userId);
		const online = rows.filter((r) => links.isOnline(r.id)).sort((a, b) => RUNNER_RANK[a.scope] - RUNNER_RANK[b.scope]);
		const runners = online.map(({ id, name }) => ({ id, name }));
		// Someone in a private org signs in on its runner, which keeps the sign-in (docs/security.md → Private mode).
		if (!preferred && (await inPrivateOrg(db, userId))) {
			const kept = await keepingRunner(db, (id) => links.isOnline(id), userId);
			if (!kept) throw new RequestError(409, "runner_offline", "Your organization keeps agent sign-ins on its runner, and it is offline.");
			preferred = kept;
		}
		if (preferred) {
			if (!rows.some((r) => r.id === preferred)) throw new RequestError(404, "runner_not_found");
			const chosen = runners.find((r) => r.id === preferred);
			if (!chosen) throw new RequestError(409, "runner_offline", "That runner is offline.");
			return { runner: chosen, runners };
		}
		if (!runners[0]) throw new RequestError(409, "no_runner_online", "Signing in needs a runner, and none of yours is online.");
		return { runner: runners[0], runners };
	}

	loginState(accountId: string): AgentLoginState {
		return this.logins.get(accountId)?.state ?? { accountId, phase: "none", url: null, userCode: null, error: null };
	}

	private update(session: LoginSession, patch: Partial<AgentLoginState>): void {
		session.state = { ...session.state, ...patch };
		this.deps.broker.publish(`user:${session.userId}`, "agent.login", session.state);
	}

	private end(session: LoginSession, patch: Partial<AgentLoginState>): void {
		clearTimeout(session.timer);
		if (session.reconnect) clearTimeout(session.reconnect);
		session.reconnect = null;
		session.stream?.close();
		session.stream = null;
		this.update(session, patch);
		// The final state stays readable for a moment (a poll right after the event), then goes.
		setTimeout(() => {
			if (this.logins.get(session.accountId) === session) this.logins.delete(session.accountId);
		}, 30_000).unref?.();
	}

	private final(session: LoginSession): boolean {
		return session.state.phase === "authorized" || session.state.phase === "error" || session.state.phase === "expired";
	}

	async startLogin(userId: string, accountId: string, preferredRunner?: string): Promise<AgentLoginState> {
		const account = await this.owned(userId, accountId);
		if (account.auth === "api_key") throw new RequestError(409, "api_key_account", "This account is an API key: there is nothing to sign in. Remove it and add the key again to replace it.");
		const { runner: on, runners } = await this.loginRunner(userId, preferredRunner);
		this.cancelLogin(account.id);

		const session: LoginSession = {
			accountId: account.id,
			userId,
			provider: account.provider,
			loginId: newId("evc"),
			runnerId: on.id,
			keep: this.deps.links.isPrivate(on.id),
			state: { accountId: account.id, phase: "starting", url: null, userCode: null, error: null, runner: on, runners },
			stream: null,
			timer: setTimeout(() => this.end(session, { phase: "expired", error: "The sign-in took too long. Start again." }), LOGIN_TTL_MS),
			reconnect: null,
			code: null,
		};
		this.logins.set(account.id, session);

		try {
			await this.attach(session, false);
		} catch (err) {
			this.end(session, { phase: "error", error: err instanceof Error ? err.message : "Could not start the sign-in." });
		}
		return session.state;
	}

	/** Opens the stream of a sign-in on its runner: the first one, or (`resume`) a new one after the link dropped. */
	private async attach(session: LoginSession, resume: boolean): Promise<void> {
		const stream = await this.deps.links.openStream(session.runnerId, "agent.login", { loginId: session.loginId, provider: session.provider, ...(resume ? { resume: true } : {}), ...(session.keep ? { keep: { accountId: session.accountId } } : {}) });
		if (this.logins.get(session.accountId) !== session || this.final(session)) {
			stream.write({ type: "cancel" });
			stream.close();
			return;
		}
		session.stream = stream;
		if (session.reconnect) clearTimeout(session.reconnect);
		session.reconnect = null;
		// Events are handled one at a time, and the end of the stream waits its turn: saving the
		// credentials takes a moment, and the runner closes the stream right after sending them.
		let handled: Promise<void> = Promise.resolve();
		stream.onData((chunk) => {
			handled = handled.then(() => this.onLoginEvent(session, chunk as AgentLoginEvent)).catch((err) => {
				console.error(JSON.stringify({ tag: "agent_login_event_failed", accountId: session.accountId, error: String(err) }));
				this.end(session, { phase: "error", error: "Signed in, but the credentials could not be saved. Start again." });
			});
		});
		stream.onEnd((info) => {
			void handled.then(() => {
				if (session.stream !== stream) return;
				session.stream = null;
				if (this.final(session) || this.logins.get(session.accountId) !== session) return;
				const offline = info.error === "runner_offline" || info.error === "superseded";
				if (!offline) return this.end(session, { phase: "error", error: "The sign-in ended before it finished. Start again." });
				// The link dropped (the laptop slept, the network blinked, the runner reconnected). The CLI is still
				// waiting on the runner: attach again as soon as it is back, rather than failing the sign-in.
				console.warn(JSON.stringify({ tag: "agent_login_link_lost", accountId: session.accountId, runnerId: session.runnerId, reason: info.error }));
				session.reconnect = setTimeout(() => this.end(session, { phase: "error", error: "The runner lost its connection during the sign-in and did not come back. Start again." }), LOGIN_RECONNECT_MS);
				session.reconnect.unref?.();
				if (this.deps.links.isOnline(session.runnerId)) void this.reattach(session);
			});
		});
		// A code pasted while the runner was away (or just before the link dropped) goes in now.
		if (resume && session.code && session.state.phase === "verifying") stream.write({ type: "code", code: session.code });
	}

	private async reattach(session: LoginSession): Promise<void> {
		if (!session.reconnect || session.stream || this.logins.get(session.accountId) !== session) return;
		try {
			await this.attach(session, true);
		} catch (err) {
			// Offline again already: the next time it comes back, try again (until the reconnect timer gives up).
			console.warn(JSON.stringify({ tag: "agent_login_reattach_failed", accountId: session.accountId, error: String(err) }));
		}
	}

	private async onLoginEvent(session: LoginSession, event: AgentLoginEvent): Promise<void> {
		if (this.logins.get(session.accountId) !== session || this.final(session)) return;
		switch (event.type) {
			case "url":
				// After a reattach the runner repeats the URL: a code already pasted is still being checked.
				if (session.state.phase === "verifying" && session.state.url === event.url) return;
				return this.update(session, { phase: "awaiting_code", url: event.url, error: null });
			case "device":
				return this.update(session, { phase: "awaiting_device", url: event.url, userCode: event.userCode, error: null });
			case "verifying":
				return this.update(session, { phase: "verifying", error: null });
			case "error":
				return this.end(session, { phase: "error", error: event.message.slice(0, 300) });
			case "authorized": {
				const { db } = this.deps;
				let row: AgentAccountRow | undefined;
				if (event.kept) {
					// The runner kept the sign-in: nothing sealed here, and any older copy goes.
					await this.serial(session.accountId, () => this.deps.secrets.delete("user", session.userId, secretName(session.accountId)));
					[row] = await db.update(agentAccount).set({ status: "active", keptOnRunnerId: session.runnerId, keptDigest: event.kept.digest }).where(eq(agentAccount.id, session.accountId)).returning();
				} else {
					if (!event.bundle) throw new Error("the runner sent no credentials");
					await this.saveCredentials(session.userId, session.accountId, event.bundle);
					[row] = await db.update(agentAccount).set({ status: "active", keptOnRunnerId: null, keptDigest: null }).where(eq(agentAccount.id, session.accountId)).returning();
				}
				if (row) await this.becomeActive(row);
				return this.end(session, { phase: "authorized", url: null, userCode: null, error: null });
			}
		}
	}

	/**
	 * A newly signed-in account becomes the one in use unless another signed-in account of this agent already is. An
	 * account in use that is signed out does not keep that place: the one just signed in is what the person expects to
	 * run. A pinned account runs only in its workspaces: it never becomes the one in use.
	 */
	private async becomeActive(row: AgentAccountRow): Promise<void> {
		const { db } = this.deps;
		if (await this.pinned(row.id)) return;
		const [other] = await db
			.select({ id: agentAccount.id })
			.from(agentAccount)
			.where(and(eq(agentAccount.userId, row.userId), eq(agentAccount.provider, row.provider), eq(agentAccount.isActive, true), eq(agentAccount.status, "active")));
		if (!other || other.id === row.id) await this.setActive(row.userId, row.id);
	}

	async submitCode(userId: string, accountId: string, code: string): Promise<AgentLoginState> {
		await this.owned(userId, accountId);
		const session = this.logins.get(accountId);
		const waiting = session && (session.state.phase === "awaiting_code" || session.state.phase === "verifying");
		if (!session || !waiting || (!session.stream && !session.reconnect)) throw new RequestError(409, "login_not_waiting", "This sign-in is not waiting for a code. Start again.");
		// When the runner is away for a moment, the code is typed in as soon as it is back.
		session.code = code;
		session.stream?.write({ type: "code", code });
		this.update(session, { phase: "verifying", error: null });
		return session.state;
	}

	cancelLogin(accountId: string): void {
		const session = this.logins.get(accountId);
		if (!session) return;
		clearTimeout(session.timer);
		const detached = !session.stream && session.reconnect !== null;
		session.stream?.write({ type: "cancel" });
		session.stream?.close();
		// Waiting for the runner to come back: when it is online again, tell it so the CLI does not wait out its grace.
		if (detached && this.deps.links.isOnline(session.runnerId)) {
			void this.deps.links
				.openStream(session.runnerId, "agent.login", { loginId: session.loginId, provider: session.provider, resume: true })
				.then((stream) => {
					stream.write({ type: "cancel" });
					stream.close();
				})
				.catch(() => {});
		}
		session.stream = null;
		if (session.reconnect) clearTimeout(session.reconnect);
		session.reconnect = null;
		this.logins.delete(accountId);
	}
}
