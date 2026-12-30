import { createHash } from "node:crypto";
import { newId, notFound, RequestError } from "@yard/shared";
import type { AgentAccount, AgentChoice, AgentLoginEvent, BoundAccount, AgentLoginState, AgentModelInfo, AgentProvider, BuiltinProvider } from "@yard/shared/contract";
import { AGENT_CATALOG, capabilitiesOf, isModProvider, modelFor } from "@yard/shared/contract";
import { and, asc, desc, eq, inArray, notExists, or } from "drizzle-orm";
import { agentAccount, agentAccountWorkspace, org, orgMember, orgVault as orgVaultTable, runner, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { ApiKeyAuth } from "./api-keys.ts";
import type { CrewFallback, CrewPick } from "./crew.ts";
import type { RunnerStreamHandle } from "./link-registry.ts";
import { modAgentTurnParams } from "./mods/agents.ts";
import type { TerminalRecord } from "./terminals.ts";
import type { AgentTurnParams, SealedBundle, SealedCopy } from "@yard/shared/protocol";
import { forRunner, requireOpener as requireOpenerFor, type SealedRow } from "./vault.ts";
import { workspaceAccess } from "./workspace-scope.ts";
import { requestedBy } from "./requested-by.ts";
import { enforceCap, overCap, releaseAccount } from "./agent-usage.ts";

export type AgentAccountRow = typeof agentAccount.$inferSelect;

/** Which runner a sign-in prefers: the person's own, then their organization's, then an official one. */
const RUNNER_RANK: Record<"official" | "org" | "personal", number> = { personal: 0, org: 1, official: 2 };
const LOGIN_TTL_MS = 10 * 60_000;
/** The runner's box sign-ins run in (it belongs to no workspace). */
const LOGIN_SANDBOX = "ws_agentlogin";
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

export const toAgentAccount = (row: AgentAccountRow, links: AccountLink[] = [], monthSpentCents = 0): AgentAccount => ({
	id: row.id,
	provider: row.provider,
	label: row.label,
	status: row.status,
	auth: row.auth,
	isActive: row.isActive,
	workspaces: links,
	email: row.identityEmail ?? null,
	lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
	createdAt: row.createdAt.toISOString(),
	monthlyCapCents: row.monthlyCapCents ?? null,
	capAction: row.capAction ?? "pause",
	monthSpentCents,
	overCap: overCap(row, monthSpentCents),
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
	/**
	 * Set instead of both when the account's sign-in or key is sealed to its owner's org vaults (decision 22): the API
	 * holds only envelopes (`turnSecrets` picks the one for the turn's org) and, for a sign-in, the digest of what they hold.
	 */
	sealed?: { kind: "credentials" | "apiKey"; digest: string | null };
	/** The runner reads the models the CLI offers the account after the turn: none are known, or they are old. */
	discoverModels?: boolean;
	/** The model asked for, which the account does not offer: the turn runs on the CLI's default instead, and the chat says so. */
	droppedModel?: string;
	/** The workspace's agent and the rule that picked it; none in a workspace with no crew, or for an agent asked for by its CLI alone. */
	agentId?: string | null;
	agentName?: string | null;
	ruleId?: string | null;
	ruleName?: string | null;
	/** A mod's agent (`mod:<mod>.<name>`): the workspace whose mod it is, where its files and key come from. */
	modWorkspaceId?: string;
	/** Who the walk went past to get here. */
	skipped?: CrewPick["skipped"];
	/** Everyone is out of usage: this account is the first of them, and the turn waits as the workspace says. */
	noOneLeft?: CrewPick["noOneLeft"];
}

/** The digest of the sign-in a turn holds: of its bundle, or (sealed) the one stored with the envelopes. */
const digestOf = (agent: ResolvedAgent): string | null => (agent.credentials ? bundleDigest(agent.credentials) : agent.sealed?.kind === "credentials" ? agent.sealed.digest : null);

/** How long the models a CLI said it offers an account are trusted before a turn asks again. */
const MODELS_STALE_MS = 24 * 3600_000;

interface LoginSession {
	accountId: string;
	userId: string;
	provider: BuiltinProvider;
	/** The attempt's id on the runner: a new stream after a dropped link attaches to it. */
	loginId: string;
	runnerId: string;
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
	/** The CLI opened as a terminal (`openLoginTerminal`): its id in `deps.terminals`, closed with the sign-in. */
	terminalId: string | null;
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
		links.handle("agent.credentials", async (runnerId, p) => ({ saved: await this.returnCredentials(p.accountId, p.from, p.sealed ?? p.bundle!, { runnerId, turnId: p.turnId }) }));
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
	private async promoteNext(userId: string, provider: BuiltinProvider): Promise<void> {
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
	 * Adds an account. An API key comes `sealedKey`, sealed in the browser for each of the person's org vaults
	 * (decision 22); `apiKey` in plain only from a client older than the vault.
	 */
	async create(userId: string, provider: BuiltinProvider, label?: string, apiKey?: string, sealedKey?: SealedCopy[]): Promise<AgentAccountRow> {
		if (sealedKey?.length) apiKey = undefined;
		else if (apiKey && this.deps.env.CUSTOMER_SECRETS_SEALED) throw new RequestError(400, "secret_not_sealed", "Keys are sealed before they are sent: reload the page and add it again.");
		const isKey = !!apiKey || !!sealedKey?.length;
		if (provider === "fake" && (isKey || !this.deps.env.YARD_ENABLE_FAKE_AGENT)) throw new RequestError(400, "invalid_provider", "That agent is not available.");
		if (!isKey && AGENT_CATALOG.find((a) => a.provider === provider)?.login === "none") throw new RequestError(400, "api_key_required", "This agent has no sign-in: add an API key.");
		const existing = await this.list(userId);
		if (existing.length >= 12) throw new RequestError(409, "too_many_accounts", "Remove an agent account before adding another.");
		const n = existing.filter((a) => a.provider === provider).length;
		const names: Record<BuiltinProvider, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor", grok: "Grok", fake: "Scripted agent" };
		const [row] = await this.deps.db
			.insert(agentAccount)
			.values({ userId, provider, label: label || (isKey ? `${names[provider]} API key` : n ? `${names[provider]} ${n + 1}` : names[provider]), ...(isKey ? { auth: "api_key" as const, status: "active" as const } : {}) })
			.returning();
		if (!isKey) return row!;
		// A key is ready at once: there is no sign-in. It becomes the one in use when the provider has none yet
		// (pinned accounts are never the one in use, so they do not count).
		if (sealedKey?.length) await this.storeSealed(userId, row!.id, sealedKey, null);
		else await this.deps.secrets.put("user", userId, secretName(row!.id), KEY_PREFIX + apiKey);
		const inUse = existing.some((a) => a.provider === provider && a.isActive);
		if (inUse) return row!;
		const [active] = await this.deps.db.update(agentAccount).set({ isActive: true }).where(eq(agentAccount.id, row!.id)).returning();
		return active!;
	}

	async rename(userId: string, accountId: string, label: string): Promise<AgentAccountRow> {
		const row = await this.owned(userId, accountId);
		const [updated] = await this.deps.db.update(agentAccount).set({ label }).where(eq(agentAccount.id, row.id)).returning();
		return updated!;
	}

	/** Sets (or clears, with null) the account's monthly spend cap and what happens at it, and applies it at once. */
	async setCap(userId: string, accountId: string, cap: { monthlyCapCents: number | null; capAction: "pause" | "fallback" }): Promise<AgentAccountRow> {
		const row = await this.owned(userId, accountId);
		const [updated] = await this.deps.db.update(agentAccount).set(cap).where(eq(agentAccount.id, row.id)).returning();
		await enforceCap(this.deps.db, row.id);
		return updated!;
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
		await this.deps.secrets.delete("user", userId, secretName(row.id));
		await this.deps.sealed.delete("user", userId, secretName(row.id));
		// What waits for it runs with the default instead (DM28).
		await releaseAccount(this.deps.db, row.id);
		await this.deps.db.delete(agentAccount).where(eq(agentAccount.id, row.id));
		// Another signed-in account of the same provider takes over.
		if (row.isActive) await this.promoteNext(userId, row.provider);
	}

	/** This person's accounts bound to a workspace, in order. */
	async bound(userId: string, workspaceId: string): Promise<BoundAccount[]> {
		const rows = await this.deps.db
			.select({ link: agentAccountWorkspace, label: agentAccount.label, status: agentAccount.status })
			.from(agentAccountWorkspace)
			.innerJoin(agentAccount, eq(agentAccount.id, agentAccountWorkspace.accountId))
			.where(and(eq(agentAccountWorkspace.userId, userId), eq(agentAccountWorkspace.workspaceId, workspaceId)))
			.orderBy(asc(agentAccountWorkspace.position));
		return rows.map(({ link, label, status }) => ({ accountId: link.accountId, provider: link.provider, label, status, position: link.position, allowedRules: link.allowedRules }));
	}

	/**
	 * Binds exactly these of the caller's own accounts to a workspace, in this order per provider: what is not listed is
	 * unbound. Someone else's account is a 404. A rule an account is limited to must be the workspace's.
	 */
	async bind(userId: string, workspaceId: string, wanted: { accountId: string; allowedRules?: string[] | null }[]): Promise<BoundAccount[]> {
		const { db, crew } = this.deps;
		const rows = await Promise.all(wanted.map((w) => this.owned(userId, w.accountId)));
		const known = new Set((await crew.rules(workspaceId)).map((r) => r.id));
		for (const w of wanted) for (const rule of w.allowedRules ?? []) if (!known.has(rule)) throw new RequestError(404, "crew_rule_not_found", "One of those rules is not in this workspace.");
		const before = await this.bound(userId, workspaceId);
		const positions = new Map<string, number>();
		await db.transaction(async (tx) => {
			await tx.delete(agentAccountWorkspace).where(and(eq(agentAccountWorkspace.userId, userId), eq(agentAccountWorkspace.workspaceId, workspaceId)));
			for (const [i, row] of rows.entries()) {
				const position = positions.get(row.provider) ?? 0;
				positions.set(row.provider, position + 1);
				await tx.insert(agentAccountWorkspace).values({ accountId: row.id, workspaceId, userId, provider: row.provider, position, allowedRules: wanted[i]!.allowedRules ?? null });
				if (row.isActive) await tx.update(agentAccount).set({ isActive: false }).where(eq(agentAccount.id, row.id));
			}
		});
		for (const provider of new Set([...rows.map((r) => r.provider), ...before.map((b) => b.provider)])) await this.promoteNext(userId, provider);
		return this.bound(userId, workspaceId);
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
	 * Picks the agent for a turn (`Crew.pick`: what was asked for, else the rule's list, else the default rule) and hands
	 * over the secrets of the account it lands on, always one of `userId`'s own. A stored sign-in that turns out to be
	 * gone or unreadable makes the walk go on past that account. Throws 412 when they have nobody left to run it with.
	 */
	async resolve(userId: string, choice: AgentChoice, fallback: CrewFallback = {}): Promise<ResolvedAgent> {
		const { secrets, crew } = this.deps;
		const except = new Set<string>();
		let unreadable = false;
		for (;;) {
			const pick = await crew.pick(userId, choice, fallback, except).catch((err) => {
				// What was wrong with the last account says more than "nobody left".
				if (unreadable && err instanceof RequestError && err.code === "agent_not_connected") throw new RequestError(412, "agent_not_connected", "This server cannot read that agent's saved sign-in (its master key changed). Sign in again under Account → Agents.");
				throw err;
			});
			const { account, provider } = pick;
			const shared = {
				agentId: pick.agent?.id ?? null,
				agentName: pick.agent?.name ?? null,
				ruleId: pick.rule?.id ?? null,
				ruleName: pick.rule?.name ?? null,
				skipped: pick.skipped,
				noOneLeft: pick.noOneLeft,
			};
			const caps = capabilitiesOf(provider);
			// A mod's agent runs the model the agent was given (its models come from the mod), and its key comes from the mod.
			if (isModProvider(provider)) return { provider, model: pick.model, effort: null, accountId: null, credentials: undefined, ...(fallback.workspaceId ? { modWorkspaceId: fallback.workspaceId } : {}), ...shared };
			if (!account) return { provider, model: modelFor(provider, null), effort: null, accountId: null, credentials: undefined, ...shared };
			// A model the account's CLI does not offer (a ChatGPT plan has fewer than an API key) would fail with a 400: the
			// CLI's own default runs instead. Only the CLIs that say what they offer are checked; until one said, it is held
			// to the models its CLI lists by default (an old default such as gpt-5-codex fails).
			let model = modelFor(provider, pick.model);
			let droppedModel: string | undefined;
			const offered = account.models?.length ? account.models : caps.modelDiscovery ? (AGENT_CATALOG.find((a) => a.provider === provider)?.models ?? null) : null;
			if (model && offered?.length && !offered.some((m) => m.id === model)) {
				droppedModel = model;
				model = modelFor(provider, null);
			}
			const discoverModels = caps.modelDiscovery && (!account.modelsAt || Date.now() - account.modelsAt.getTime() > MODELS_STALE_MS);
			const extras = { ...shared, ...(discoverModels ? { discoverModels } : {}), ...(droppedModel ? { droppedModel } : {}) };
			const copies = await this.deps.sealed.copies("user", userId, secretName(account.id));
			// The one in use is gone: this one takes its place, so Account → Agents says what turns use.
			const takeOver = () => (pick.replacesInUse ? this.setActive(userId, account.id).catch(() => {}) : undefined);
			if (copies.length) {
				await takeOver();
				const kind = account.auth === "api_key" ? ("apiKey" as const) : ("credentials" as const);
				return { provider, model, effort: pick.effort, accountId: account.id, credentials: undefined, sealed: { kind, digest: copies[0]!.digest }, ...extras };
			}
			const stored = await secrets.read("user", userId, secretName(account.id));
			if (stored.state === "missing") {
				// Shown as "needs signing in" in Account → Agents, rather than as an account that looks fine and never works.
				await this.markExpired(account.id).catch(() => {});
				except.add(account.id);
				continue;
			}
			if (stored.state === "unreadable") {
				// Sealed under another master key: the server's key changed, not the account. It is not marked signed out,
				// so it works again as soon as the right key is back; signing in again stores it under the current one.
				unreadable = true;
				except.add(account.id);
				continue;
			}
			await takeOver();
			const which = stored.value.startsWith(KEY_PREFIX) ? { credentials: undefined, apiKey: stored.value.slice(KEY_PREFIX.length) } : { credentials: stored.value };
			return { provider, model, effort: pick.effort, accountId: account.id, ...which, ...extras };
		}
	}

	/** What the CLI said it offers the account (at sign-in, or after a turn that asked). */
	async saveModels(accountId: string, models: AgentModelInfo[]): Promise<void> {
		if (!models.length) return;
		await this.deps.db.update(agentAccount).set({ models: models.slice(0, 100), modelsAt: new Date() }).where(eq(agentAccount.id, accountId));
	}

	/**
	 * The agents a person can connect, with their models: for Codex, the models its CLI offers the account they use
	 * (signed in, in use first), when it said; otherwise the list known to work for most accounts.
	 */
	async catalogFor(userId: string, includeFake: boolean): Promise<typeof AGENT_CATALOG> {
		const rows = await this.deps.db.select().from(agentAccount).where(and(eq(agentAccount.userId, userId), eq(agentAccount.provider, "codex")));
		const told = rows.filter((r) => r.status === "active" && r.models?.length).sort((a, b) => Number(b.isActive) - Number(a.isActive))[0];
		return AGENT_CATALOG.filter((a) => a.provider !== "fake" || includeFake).map((entry) => {
			if (entry.provider !== "codex" || !told?.models?.length) return entry;
			const efforts = [...new Set(told.models.flatMap((m) => m.efforts ?? []))];
			return { ...entry, models: told.models.map((m) => ({ id: m.id, name: m.name })), efforts: efforts.length ? efforts : entry.efforts };
		});
	}

	/**
	 * What a turn falls back on when the sender does not say: the project's own choice, else (for a workspace with no
	 * rule to go by) the workspace's default, else the organization's.
	 */
	async defaultsFor(
		ws: { id: string; orgId: string; defaultAgent: string | null; defaultModel: string | null; defaultEffort: string | null },
		ctr?: { id?: string; provider: string | null; model: string | null; effort: string | null } | null,
	): Promise<CrewFallback & { workspaceId: string; provider: string | null; model: string | null; effort: string | null }> {
		const workspaceId = ws.id;
		const containerId = ctr?.id ?? null;
		if (ctr?.provider) return { provider: ctr.provider, model: ctr.model, effort: ctr.effort, workspaceId, containerId, fromProject: true };
		if (ws.defaultAgent) return { provider: ws.defaultAgent, model: ws.defaultModel, effort: ws.defaultEffort, workspaceId, containerId };
		const [o] = await this.deps.db.select({ provider: org.defaultAgent, model: org.defaultModel, effort: org.defaultEffort }).from(org).where(eq(org.id, ws.orgId));
		return { ...(o ?? { provider: null, model: null, effort: null }), workspaceId, containerId };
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

	/** Stores what a sign-in handed back: a new sign-in replaces whatever was there. Sealed (decision 22), or plain from a runner older than the vault. */
	async saveCredentials(userId: string, accountId: string, bundle: string, sealed?: SealedBundle): Promise<void> {
		if (sealed) return this.serial(accountId, () => this.storeSealed(userId, accountId, sealed.copies, sealed.digest));
		if (this.deps.env.CUSTOMER_SECRETS_SEALED) throw new RequestError(409, "secret_not_sealed", "This computer is too old to seal the sign-in: update it, or sign in on another computer.");
		await this.serial(accountId, async () => {
			await this.deps.secrets.put("user", userId, secretName(accountId), bundle);
			await this.deps.sealed.delete("user", userId, secretName(accountId));
		});
	}

	/** Stores sealed copies of an account's sign-in or key (one per vault of the person's orgs); the master-key copy goes. */
	private async storeSealed(userId: string, accountId: string, copies: SealedCopy[], digest: string | null): Promise<void> {
		const allowed = new Set((await this.deps.vaults.userTargets(userId)).map((t) => t.vaultId));
		await this.deps.sealed.putCopies("user", userId, secretName(accountId), copies, allowed, digest);
		await this.deps.secrets.delete("user", userId, secretName(accountId));
	}

	/** The digest of what an account holds now: of its sealed copies, or of its master-key value. Null when it holds nothing. */
	private async storedDigest(userId: string, accountId: string): Promise<{ digest: string | null; plain?: string } | null> {
		const [copy] = await this.deps.sealed.copies("user", userId, secretName(accountId));
		if (copy) return { digest: copy.digest };
		const stored = await this.deps.secrets.read("user", userId, secretName(accountId));
		if (stored.state === "unreadable") return { digest: null };
		return stored.state === "ok" ? { digest: bundleDigest(stored.value), plain: stored.value } : null;
	}

	/** `turnSecrets` for a turn in a workspace. */
	async turnSecretsIn(agent: ResolvedAgent, userId: string, workspaceId: string, runnerId: string) {
		if (!agent.sealed && !isModProvider(agent.provider)) return this.turnSecrets(agent, userId, "", runnerId);
		const [ws] = await this.deps.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, workspaceId));
		if (!ws) throw notFound("workspace_not_found");
		return this.turnSecrets(agent, userId, ws.orgId, runnerId);
	}

	/**
	 * The secret fields of a turn's params for `agent` on `runnerId`, in `orgId`: the envelope sealed for that org's vault
	 * (sealed again from another vault of the person's when it has no copy yet), with the vaults refreshed tokens go
	 * to; or, for an account from before the vault, its value.
	 */
	async turnSecrets(agent: ResolvedAgent, userId: string, orgId: string, runnerId: string): Promise<Pick<AgentTurnParams, "credentials" | "apiKey" | "sealedCredentials" | "sealedApiKey" | "sealTo" | "accountId" | "modAgent">> {
		// A mod's agent: its files, its command and the mod's key for it, rather than an account's.
		if (isModProvider(agent.provider)) {
			if (!agent.modWorkspaceId) throw new RequestError(412, "agent_not_connected", "A mod's agent runs in the workspace whose mod it is.");
			return modAgentTurnParams(this.deps, { orgId, workspaceId: agent.modWorkspaceId, userId }, agent.provider, runnerId);
		}
		if (!agent.sealed) return { credentials: agent.credentials, apiKey: agent.apiKey, accountId: agent.credentials ? (agent.accountId ?? undefined) : undefined };
		const { vaults, sealed, links } = this.deps;
		const accountId = agent.accountId!;
		const name = secretName(accountId);
		const vault = await vaults.requireVault(orgId);
		await requireOpenerFor(this.deps, orgId, runnerId);
		let copy: SealedRow | null = await sealed.get("user", userId, name, vault.id);
		if (!copy) {
			// The person joined this org (or it got its vault) after the sign-in: a runner holding one of their other
			// vaults seals a copy for this one. It is the same person's secret, sealed for a vault of an org they are in.
			const others = await sealed.copies("user", userId, name);
			const target = (await vaults.userTargets(userId)).find((t) => t.vaultId === vault.id);
			if (!target) throw new RequestError(409, "vault_not_set_up", "This organization has no vault yet.");
			let made: { id: string; sealed: string } | null = null;
			for (const other of others) {
				const [v] = await this.deps.db.select({ orgId: orgVaultTable.orgId }).from(orgVaultTable).where(eq(orgVaultTable.id, other.vaultId));
				const holder = v ? await vaults.onlineHolder(v.orgId).catch(() => null) : null;
				if (!holder) continue;
				const id = newId("sec");
				const res = await links.call(holder, "vault.reseal", { from: forRunner(other), to: target, id }).catch(() => null);
				if (res) {
					made = { id, sealed: res.sealed };
					break;
				}
			}
			if (!made) throw new RequestError(412, "vault_unavailable", "This agent account was signed in for another organization, and none of its computers is online to share it with this one. Start one of them, or sign in again here.");
			copy = await sealed.put("user", userId, name, vault.id, made, { digest: others[0]?.digest ?? null });
		}
		const value = forRunner(copy);
		if (agent.sealed.kind === "apiKey") return { sealedApiKey: value };
		return { sealedCredentials: value, accountId, sealTo: await vaults.userTargets(userId) };
	}

	/**
	 * Stores tokens a turn refreshed, but only while the account still holds the bundle the turn started from
	 * (`from`, its digest). A turn that started from an older bundle, or that comes back after another turn already
	 * stored a refresh, must not overwrite the newer tokens: with single-use refresh tokens that would sign the
	 * account out. True when stored (or already there). `runnerId`: the call came from a runner, which must be one
	 * the account's owner may run agents on.
	 */
	async returnCredentials(accountId: string, from: string, bundle: string | SealedBundle, by: { runnerId?: string; userId?: string; turnId?: string } = {}): Promise<boolean> {
		const { db, secrets } = this.deps;
		const [row] = await db.select().from(agentAccount).where(eq(agentAccount.id, accountId));
		if (!row || (by.userId && row.userId !== by.userId) || row.auth === "api_key") throw new RequestError(404, "agent_account_not_found");
		if (by.runnerId && !(await this.runnersOf(row.userId)).some((r) => r.id === by.runnerId)) throw new RequestError(404, "agent_account_not_found");
		const newDigest = typeof bundle === "string" ? bundleDigest(bundle) : bundle.digest;
		const saved = await this.serial(accountId, async () => {
			const stored = await this.storedDigest(row.userId, accountId);
			if (!stored?.digest) return false;
			if (stored.digest === newDigest) return true;
			if (stored.digest !== from) return false;
			if (typeof bundle !== "string") await this.storeSealed(row.userId, accountId, bundle.copies, bundle.digest);
			else if (this.deps.env.CUSTOMER_SECRETS_SEALED) return false;
			else {
				await secrets.put("user", row.userId, secretName(accountId), bundle);
				await this.deps.sealed.delete("user", row.userId, secretName(accountId));
			}
			return true;
		});
		if (!saved) console.warn(JSON.stringify({ tag: "agent_credentials_stale", accountId, note: "a turn returned tokens refreshed from an older bundle; the newer ones were kept" }));
		const use = by.turnId ? this.turns.get(by.turnId) : undefined;
		if (saved && use?.accountId === accountId) use.digest = newDigest;
		// Refreshed and stored: turns waiting to start with this account can go now.
		if (saved) for (const t of this.turns.values()) if (t.accountId === accountId) t.settle();
		return saved;
	}

	/** Tokens a turn's stream carried back (a runner without `agent.credentials`, or one that could not call it). */
	async takeTurnCredentials(turnId: string, agent: ResolvedAgent, userId: string, bundle: string): Promise<void> {
		if (!agent.accountId || !agent.credentials) return;
		const from = this.turns.get(turnId)?.digest ?? bundleDigest(agent.credentials);
		// A sealed turn's tokens never come back on its stream (the runner drops them); only an older runner's do.
		await this.returnCredentials(agent.accountId, from, bundle, { userId, turnId });
	}

	/**
	 * A turn is about to hand `agent`'s credentials to a runner. When another turn of the same account started a
	 * moment ago it may be refreshing them right now: this one waits for that (or a few seconds), then takes the
	 * latest bundle. Call `endTurn` when the turn is over.
	 */
	async beginTurn(turnId: string, userId: string, agent: ResolvedAgent): Promise<ResolvedAgent> {
		const accountId = agent.accountId;
		if (!accountId || !digestOf(agent)) return agent;
		const others = [...this.turns.values()].filter((t) => t.accountId === accountId);
		let current = agent;
		if (others.length) {
			await Promise.all(others.map((t) => t.settled));
			const stored = await this.storedDigest(userId, accountId);
			if (agent.sealed && stored?.digest) current = { ...agent, sealed: { ...agent.sealed, digest: stored.digest } };
			else if (stored?.plain && !stored.plain.startsWith(KEY_PREFIX)) current = { ...agent, credentials: stored.plain };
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
		this.turns.set(turnId, { accountId, digest: digestOf(current)!, settled, settle: () => settle() });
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
		const handed = digestOf(agent);
		if (handed) {
			const held = this.turns.get(turnId)?.digest ?? handed;
			const stored = await this.storedDigest(userId, agent.accountId);
			if (stored && !stored.digest) return;
			if (stored?.digest && stored.digest !== held) {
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
		const [row] = await this.deps.db.update(agentAccount).set({ status: "expired" }).where(eq(agentAccount.id, accountId)).returning({ userId: agentAccount.userId });
		if (row) this.publishAccount(row.userId, accountId, "expired");
	}

	/** Tells the person's open pages that an account was signed out or in again: a sign-in notice in a chat follows it. */
	private publishAccount(userId: string, accountId: string, status: "active" | "expired"): void {
		this.deps.broker.publish(`user:${userId}`, "agent.account", { accountId, status });
	}

	// ---- sign-in -----------------------------------------------------------------------

	/** Runners this person may run a sign-in on: their orgs' own, their personal ones, and official ones, unless hosting-only. Online ones only. */
	private async runnersOf(userId: string): Promise<{ id: string; name: string; scope: "official" | "org" | "personal"; orgId: string | null }[]> {
		const { db } = this.deps;
		const orgIds = (await db.select({ orgId: orgMember.orgId }).from(orgMember).where(eq(orgMember.userId, userId))).map((r) => r.orgId);
		return db
			.select({ id: runner.id, name: runner.name, scope: runner.scope, orgId: runner.orgId })
			.from(runner)
			.where(
				and(
					// A hosting-only runner runs no boxes, so no sign-ins either.
					eq(runner.acceptsWorkspaces, true),
					or(eq(runner.scope, "official"), orgIds.length ? and(eq(runner.scope, "org"), inArray(runner.orgId, orgIds)) : undefined, and(eq(runner.scope, "personal"), eq(runner.ownerId, userId))),
				),
			);
	}

	/**
	 * The runner a sign-in runs on, and every online one it could run on instead: `runnerId` when given, else the
	 * runner of the workspace it was started from (when this person may open it and it is online), else personal
	 * before org before official.
	 */
	private async loginRunner(userId: string, by: { runnerId?: string; workspaceId?: string }): Promise<{ runner: { id: string; name: string }; runners: { id: string; name: string }[] }> {
		const { links } = this.deps;
		const rows = await this.runnersOf(userId);
		const online = rows.filter((r) => links.isOnline(r.id)).sort((a, b) => RUNNER_RANK[a.scope] - RUNNER_RANK[b.scope]);
		const runners = online.map(({ id, name }) => ({ id, name }));
		if (by.runnerId) {
			if (!rows.some((r) => r.id === by.runnerId)) throw new RequestError(404, "runner_not_found");
			const chosen = runners.find((r) => r.id === by.runnerId);
			if (!chosen) throw new RequestError(409, "runner_offline", "That computer is offline.");
			return { runner: chosen, runners };
		}
		if (!runners[0]) throw new RequestError(409, "no_runner_online", "Signing in needs a computer, and none of yours is online.");
		const home = by.workspaceId ? await this.workspaceHome(userId, by.workspaceId) : null;
		const homeRunner = runners.find((r) => r.id === home?.runnerId);
		if (homeRunner) return { runner: homeRunner, runners };
		// The workspace's own runner is not available: prefer a runner of the workspace's org, never another org's
		// (two runners must not serve one workspace, and a box of it may already live on the same machine).
		const sameOrg = home?.orgId ? online.find((r) => r.scope === "org" && r.orgId === home.orgId) : undefined;
		return { runner: sameOrg ? { id: sameOrg.id, name: sameOrg.name } : runners[0], runners };
	}

	/** The runner a workspace runs on, when this person may open the workspace. A hint only: a stranger's id gives null. */
	private async workspaceHome(userId: string, workspaceId: string): Promise<{ runnerId: string | null; orgId: string } | null> {
		const scope = await workspaceAccess(this.deps.db, userId, workspaceId);
		return scope ? { runnerId: scope.workspace.runnerId ?? null, orgId: scope.org.id } : null;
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
		this.closeLoginTerminal(session);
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

	/** Starts a sign-in on `by.runnerId`, or on the runner `loginRunner` prefers (the workspace's, when `by.workspaceId` is given). */
	async startLogin(userId: string, accountId: string, by: { runnerId?: string; workspaceId?: string } = {}): Promise<AgentLoginState> {
		const account = await this.owned(userId, accountId);
		if (account.auth === "api_key") throw new RequestError(409, "api_key_account", "This account is an API key: there is nothing to sign in. Remove it and add the key again to replace it.");
		if (AGENT_CATALOG.find((a) => a.provider === account.provider)?.login === "none") throw new RequestError(409, "api_key_required", "This agent has no sign-in: add an API key.");
		if (isModProvider(account.provider)) throw new RequestError(409, "mod_agent", "A mod's agent has no sign-in: it takes its key from the mod's setup.");
		const provider = account.provider;
		const { runner: on, runners } = await this.loginRunner(userId, by);
		this.cancelLogin(account.id);

		const session: LoginSession = {
			accountId: account.id,
			userId,
			provider,
			loginId: newId("evc"),
			runnerId: on.id,
			state: { accountId: account.id, phase: "starting", url: null, userCode: null, error: null, runner: on, runners },
			stream: null,
			timer: setTimeout(() => this.end(session, { phase: "expired", error: "The sign-in took too long. Start again." }), LOGIN_TTL_MS),
			reconnect: null,
			code: null,
			terminalId: null,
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
		// The sign-in is sealed on the runner for each vault of the person's orgs (decision 22); a runner older than the
		// vault hands it back in plain, as before.
		const sealTo = this.deps.links.capabilities(session.runnerId)?.vault ? await this.deps.vaults.userTargets(session.userId) : [];
		const stream = await this.deps.links.openStream(session.runnerId, "agent.login", { loginId: session.loginId, provider: session.provider, requestedBy: await requestedBy(this.deps.db, session.userId), ...(resume ? { resume: true } : {}), ...(sealTo.length ? { sealTo } : {}) });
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
				session.reconnect = setTimeout(() => this.end(session, { phase: "error", error: "The computer lost its connection during the sign-in and did not come back. Start again." }), LOGIN_RECONNECT_MS);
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
				// Signed in again as another provider account than this one is: the credentials it has stay, and the
				// person adds the other one as an account of its own.
				const identity = event.identity ?? null;
				const before = await this.owned(session.userId, session.accountId);
				if (identity && before.identityId && before.identityId !== identity.accountId) {
					const as = identity.email ?? "another account";
					const is = before.identityEmail ?? "a different one";
					console.warn(JSON.stringify({ tag: "agent_login_wrong_account", accountId: session.accountId }));
					return this.end(session, { phase: "error", error: `Signed in as ${as}, but this account is ${is}. Add it as a new account instead.` });
				}
				await this.saveCredentials(session.userId, session.accountId, event.bundle, event.sealed);
				if (event.models?.length) await this.saveModels(session.accountId, event.models);
				const [row] = await db
					.update(agentAccount)
					.set({ status: "active", ...(identity ? { identityEmail: identity.email, identityId: identity.accountId } : {}) })
					.where(eq(agentAccount.id, session.accountId))
					.returning();
				// A pinned account runs only in its workspaces: it never becomes the one in use.
				if (row && !(await this.pinned(row.id))) {
					// It becomes the one in use unless another signed-in account of this agent already is. An account in use
					// that is signed out does not keep that place: the one just signed in is what the person expects to run.
					const [other] = await db
						.select({ id: agentAccount.id })
						.from(agentAccount)
						.where(and(eq(agentAccount.userId, row.userId), eq(agentAccount.provider, row.provider), eq(agentAccount.isActive, true), eq(agentAccount.status, "active")));
					if (!other || other.id === row.id) await this.setActive(row.userId, row.id);
				}
				this.publishAccount(session.userId, session.accountId, "active");
				return this.end(session, { phase: "authorized", url: null, userCode: null, error: null });
			}
		}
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

	/**
	 * The sign-in's CLI as a terminal (`ws/terminal.ts`), so its person can drive it by hand when the automatic answers
	 * get stuck: the same one for the whole attempt, and only theirs. Typing in it switches the runner's driver to manual.
	 */
	async openLoginTerminal(userId: string, accountId: string): Promise<{ terminalId: string }> {
		await this.owned(userId, accountId);
		const session = this.logins.get(accountId);
		if (!session || session.userId !== userId || this.final(session) || (!session.stream && !session.reconnect)) throw new RequestError(409, "login_not_running", "This sign-in is not running. Start again.");
		if (!this.deps.links.isOnline(session.runnerId)) throw new RequestError(409, "runner_offline", "The computer this sign-in runs on is offline.");
		// An older runner would start a shell in the sign-in sandbox for an id it does not know: it never gets asked.
		if (!this.deps.links.capabilities(session.runnerId)?.loginTerminal) throw new RequestError(409, "runner_outdated", "The computer this sign-in runs on must be updated before its terminal can be opened.");
		const open = session.terminalId ? this.deps.terminals.get(session.terminalId) : undefined;
		if (open) return { terminalId: open.id };
		const record: TerminalRecord = { id: newId("trm"), workspaceId: LOGIN_SANDBOX, container: null, runnerId: session.runnerId, title: "Sign-in", userId, shared: false, login: { accountId, loginId: session.loginId } };
		this.deps.terminals.add(record);
		session.terminalId = record.id;
		return { terminalId: record.id };
	}

	/** Whether a sign-in's terminal still belongs to a running attempt (`ws/terminal.ts` asks before every attach). */
	loginTerminalLive(record: TerminalRecord): boolean {
		const session = record.login ? this.logins.get(record.login.accountId) : undefined;
		return !!session && session.terminalId === record.id && session.loginId === record.login?.loginId && session.userId === record.userId && !this.final(session);
	}

	private closeLoginTerminal(session: LoginSession): void {
		const record = session.terminalId ? this.deps.terminals.get(session.terminalId) : undefined;
		session.terminalId = null;
		if (!record) return;
		this.deps.terminals.remove(record.id);
		for (const fn of this.deps.terminalClosed) fn(record);
	}

	cancelLogin(accountId: string): void {
		const session = this.logins.get(accountId);
		if (!session) return;
		clearTimeout(session.timer);
		this.closeLoginTerminal(session);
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
