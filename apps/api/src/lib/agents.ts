import { newId, RequestError } from "@yard/shared";
import type { AgentAccount, AgentChoice, AgentLoginEvent, AgentLoginState, AgentProvider } from "@yard/shared/contract";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { agentAccount, org, orgMember, runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import type { RunnerStreamHandle } from "./link-registry.ts";

export type AgentAccountRow = typeof agentAccount.$inferSelect;

const LOGIN_TTL_MS = 10 * 60_000;
const secretName = (accountId: string) => `agent:${accountId}`;
/** A stored credential that is an API key rather than a CLI's credential directory. */
const KEY_PREFIX = "key:";

export const toAgentAccount = (row: AgentAccountRow): AgentAccount => ({
	id: row.id,
	provider: row.provider,
	label: row.label,
	status: row.status,
	auth: row.auth,
	isActive: row.isActive,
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
}

interface LoginSession {
	accountId: string;
	userId: string;
	state: AgentLoginState;
	stream: RunnerStreamHandle | null;
	timer: ReturnType<typeof setTimeout>;
}

/**
 * People's agent accounts and the sign-in flow for them. A sign-in runs the
 * CLI's own login inside a sandbox on a runner; the API only relays the URL
 * out and the pasted code in, then seals the credential files it gets back.
 */
export class Agents {
	private readonly logins = new Map<string, LoginSession>();

	constructor(private readonly deps: AppDeps) {}

	async list(userId: string): Promise<AgentAccountRow[]> {
		return this.deps.db.select().from(agentAccount).where(eq(agentAccount.userId, userId)).orderBy(agentAccount.createdAt);
	}

	/** An account, only if it belongs to this user. Someone else's id is a 404. */
	async owned(userId: string, accountId: string): Promise<AgentAccountRow> {
		const [row] = await this.deps.db.select().from(agentAccount).where(and(eq(agentAccount.id, accountId), eq(agentAccount.userId, userId)));
		if (!row) throw new RequestError(404, "agent_account_not_found");
		return row;
	}

	async create(userId: string, provider: AgentProvider, label?: string, apiKey?: string): Promise<AgentAccountRow> {
		if (provider === "fake" && (apiKey || !this.deps.env.YARD_ENABLE_FAKE_AGENT)) throw new RequestError(400, "invalid_provider", "That agent is not available.");
		const existing = await this.list(userId);
		if (existing.length >= 12) throw new RequestError(409, "too_many_accounts", "Remove an agent account before adding another.");
		const n = existing.filter((a) => a.provider === provider).length;
		const names: Record<AgentProvider, string> = { claude: "Claude", codex: "Codex", cursor: "Cursor", fake: "Scripted agent" };
		const [row] = await this.deps.db
			.insert(agentAccount)
			.values({ userId, provider, label: label || (apiKey ? `${names[provider]} API key` : n ? `${names[provider]} ${n + 1}` : names[provider]), ...(apiKey ? { auth: "api_key" as const, status: "active" as const } : {}) })
			.returning();
		if (!apiKey) return row!;
		// A key is ready at once: there is no sign-in. It becomes the one in use when the provider has none yet.
		await this.deps.secrets.put("user", userId, secretName(row!.id), KEY_PREFIX + apiKey);
		const inUse = existing.some((a) => a.provider === provider && a.isActive);
		if (inUse) return row!;
		const [active] = await this.deps.db.update(agentAccount).set({ isActive: true }).where(eq(agentAccount.id, row!.id)).returning();
		return active!;
	}

	async setActive(userId: string, accountId: string): Promise<AgentAccountRow> {
		const row = await this.owned(userId, accountId);
		if (row.status !== "active") throw new RequestError(409, "agent_account_not_signed_in", "Sign this account in first.");
		await this.deps.db.update(agentAccount).set({ isActive: false }).where(and(eq(agentAccount.userId, userId), eq(agentAccount.provider, row.provider)));
		const [updated] = await this.deps.db.update(agentAccount).set({ isActive: true }).where(eq(agentAccount.id, row.id)).returning();
		return updated!;
	}

	async remove(userId: string, accountId: string): Promise<void> {
		const row = await this.owned(userId, accountId);
		this.cancelLogin(row.id);
		await this.deps.secrets.delete("user", userId, secretName(row.id));
		await this.deps.db.delete(agentAccount).where(eq(agentAccount.id, row.id));
		// Another signed-in account of the same provider takes over.
		if (row.isActive) {
			const [next] = await this.deps.db
				.select()
				.from(agentAccount)
				.where(and(eq(agentAccount.userId, userId), eq(agentAccount.provider, row.provider), eq(agentAccount.status, "active")));
			if (next) await this.deps.db.update(agentAccount).set({ isActive: true }).where(eq(agentAccount.id, next.id));
		}
	}

	/**
	 * Picks the agent for a turn: what was asked for, else the fallback (a
	 * workspace or container default), else whichever account the person used
	 * last. Throws 412 when they have nothing signed in.
	 */
	async resolve(userId: string, choice: AgentChoice, fallback: { provider?: string | null; model?: string | null; effort?: string | null } = {}): Promise<ResolvedAgent> {
		const { db, env, secrets } = this.deps;
		const accounts = await db
			.select()
			.from(agentAccount)
			.where(and(eq(agentAccount.userId, userId), eq(agentAccount.status, "active"), eq(agentAccount.isActive, true)))
			.orderBy(desc(agentAccount.lastUsedAt));
		const wanted = choice.provider ?? ((fallback.provider as AgentProvider | null | undefined) || undefined);
		const account = (wanted ? accounts.find((a) => a.provider === wanted) : undefined) ?? (choice.provider ? undefined : accounts[0]);
		// The model and effort only carry over when they were chosen for the same CLI.
		const sameAsFallback = !!account && account.provider === fallback.provider;
		const pick = (chosen: string | undefined, inherited: string | null | undefined) => (choice.provider || chosen !== undefined ? chosen || null : sameAsFallback ? inherited || null : null);

		if (!account) {
			// Tests and demos: a scripted agent that needs no account.
			if (env.YARD_ENABLE_FAKE_AGENT && (!wanted || wanted === "fake")) return { provider: "fake", model: null, effort: null, accountId: null, credentials: undefined };
			throw new RequestError(412, "agent_not_connected", wanted ? "Sign in to that agent first (Account → Agents)." : "Connect an agent account first (Account → Agents).");
		}
		const credentials = (await secrets.get("user", userId, secretName(account.id))) ?? undefined;
		if (!credentials) {
			// Shown as "needs signing in" in Account → Agents, rather than as an account that looks fine and never works.
			await this.markExpired(account.id).catch(() => {});
			throw new RequestError(412, "agent_not_connected", "That agent account needs signing in again (Account → Agents).");
		}
		const which = credentials.startsWith(KEY_PREFIX) ? { credentials: undefined, apiKey: credentials.slice(KEY_PREFIX.length) } : { credentials };
		return { provider: account.provider, model: pick(choice.model, fallback.model), effort: pick(choice.effort, fallback.effort), accountId: account.id, ...which };
	}

	/** Which agent a turn uses when the sender does not say: the container's choice, else the workspace's, else the organization's. */
	async defaultsFor(
		ws: { orgId: string; defaultAgent: string | null; defaultModel: string | null; defaultEffort: string | null },
		ctr?: { provider: string | null; model: string | null; effort: string | null } | null,
	): Promise<{ provider: string | null; model: string | null; effort: string | null }> {
		if (ctr?.provider) return { provider: ctr.provider, model: ctr.model, effort: ctr.effort };
		if (ws.defaultAgent) return { provider: ws.defaultAgent, model: ws.defaultModel, effort: ws.defaultEffort };
		const [o] = await this.deps.db.select({ provider: org.defaultAgent, model: org.defaultModel, effort: org.defaultEffort }).from(org).where(eq(org.id, ws.orgId));
		return o ?? { provider: null, model: null, effort: null };
	}

	/** Stores what a turn or a login handed back. */
	async saveCredentials(userId: string, accountId: string, bundle: string): Promise<void> {
		await this.deps.secrets.put("user", userId, secretName(accountId), bundle);
	}

	async touch(accountId: string): Promise<void> {
		await this.deps.db.update(agentAccount).set({ lastUsedAt: new Date() }).where(eq(agentAccount.id, accountId));
	}

	/** The provider rejected the account's credentials: it needs signing in again. */
	async markExpired(accountId: string): Promise<void> {
		await this.deps.db.update(agentAccount).set({ status: "expired" }).where(eq(agentAccount.id, accountId));
	}

	// ---- sign-in -----------------------------------------------------------------------

	/** Runners this person may run a sign-in on: their orgs' own, and official ones. Online ones only. */
	private async loginRunner(userId: string, preferred?: string): Promise<string> {
		const { db, links } = this.deps;
		const orgIds = (await db.select({ orgId: orgMember.orgId }).from(orgMember).where(eq(orgMember.userId, userId))).map((r) => r.orgId);
		const rows = await db
			.select({ id: runner.id, scope: runner.scope })
			.from(runner)
			.where(or(eq(runner.scope, "official"), orgIds.length ? inArray(runner.orgId, orgIds) : undefined));
		if (preferred) {
			if (!rows.some((r) => r.id === preferred)) throw new RequestError(404, "runner_not_found");
			if (!links.isOnline(preferred)) throw new RequestError(409, "runner_offline", "That runner is offline.");
			return preferred;
		}
		const online = rows.filter((r) => links.isOnline(r.id)).sort((a, b) => (a.scope === b.scope ? 0 : a.scope === "org" ? -1 : 1));
		if (!online[0]) throw new RequestError(409, "no_runner_online", "Signing in needs a runner, and none of yours is online.");
		return online[0].id;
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
		session.stream?.close();
		session.stream = null;
		this.update(session, patch);
		// The final state stays readable for a moment (a poll right after the event), then goes.
		setTimeout(() => {
			if (this.logins.get(session.accountId) === session) this.logins.delete(session.accountId);
		}, 30_000).unref?.();
	}

	async startLogin(userId: string, accountId: string, preferredRunner?: string): Promise<AgentLoginState> {
		const account = await this.owned(userId, accountId);
		if (account.auth === "api_key") throw new RequestError(409, "api_key_account", "This account is an API key: there is nothing to sign in. Remove it and add the key again to replace it.");
		const runnerId = await this.loginRunner(userId, preferredRunner);
		this.cancelLogin(account.id);

		const session: LoginSession = {
			accountId: account.id,
			userId,
			state: { accountId: account.id, phase: "starting", url: null, userCode: null, error: null },
			stream: null,
			timer: setTimeout(() => this.end(session, { phase: "expired", error: "The sign-in took too long. Start again." }), LOGIN_TTL_MS),
		};
		this.logins.set(account.id, session);

		try {
			const stream = await this.deps.links.openStream(runnerId, "agent.login", { loginId: newId("evc"), provider: account.provider });
			if (this.logins.get(account.id) !== session) {
				stream.write({ type: "cancel" });
				stream.close();
				return this.loginState(account.id);
			}
			session.stream = stream;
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
					session.stream = null;
					if (session.state.phase === "authorized" || session.state.phase === "error" || session.state.phase === "expired") return;
					const offline = info.error === "runner_offline" || info.error === "superseded";
					this.end(session, { phase: "error", error: offline ? "The runner lost its connection during the sign-in. Start again." : "The sign-in ended before it finished. Start again." });
				});
			});
		} catch (err) {
			this.end(session, { phase: "error", error: err instanceof Error ? err.message : "Could not start the sign-in." });
		}
		return session.state;
	}

	private async onLoginEvent(session: LoginSession, event: AgentLoginEvent): Promise<void> {
		if (this.logins.get(session.accountId) !== session) return;
		switch (event.type) {
			case "url":
				return this.update(session, { phase: "awaiting_code", url: event.url, error: null });
			case "device":
				return this.update(session, { phase: "awaiting_device", url: event.url, userCode: event.userCode, error: null });
			case "verifying":
				return this.update(session, { phase: "verifying", error: null });
			case "error":
				return this.end(session, { phase: "error", error: event.message.slice(0, 300) });
			case "authorized": {
				const { db } = this.deps;
				await this.saveCredentials(session.userId, session.accountId, event.bundle);
				const [row] = await db.update(agentAccount).set({ status: "active" }).where(eq(agentAccount.id, session.accountId)).returning();
				if (row) {
					const [other] = await db
						.select({ id: agentAccount.id })
						.from(agentAccount)
						.where(and(eq(agentAccount.userId, row.userId), eq(agentAccount.provider, row.provider), eq(agentAccount.isActive, true)));
					if (!other) await db.update(agentAccount).set({ isActive: true }).where(eq(agentAccount.id, row.id));
				}
				return this.end(session, { phase: "authorized", url: null, userCode: null, error: null });
			}
		}
	}

	async submitCode(userId: string, accountId: string, code: string): Promise<AgentLoginState> {
		await this.owned(userId, accountId);
		const session = this.logins.get(accountId);
		if (!session?.stream || (session.state.phase !== "awaiting_code" && session.state.phase !== "verifying")) throw new RequestError(409, "login_not_waiting", "This sign-in is not waiting for a code. Start again.");
		session.stream.write({ type: "code", code });
		this.update(session, { phase: "verifying", error: null });
		return session.state;
	}

	cancelLogin(accountId: string): void {
		const session = this.logins.get(accountId);
		if (!session) return;
		clearTimeout(session.timer);
		session.stream?.write({ type: "cancel" });
		session.stream?.close();
		this.logins.delete(accountId);
	}
}
