import { newId, RequestError } from "@yard/shared";
import type { GithubConnection, GithubIdentity } from "@yard/shared/contract";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { githubConnection } from "../../db/schema/index.ts";
import type { Env } from "../../env.ts";
import type { SecretStore } from "../secretbox.ts";
import { githubRest } from "./rest.ts";

export interface StoredTokens {
	kind: "app" | "pat";
	accessToken: string;
	refreshToken?: string;
	/** Epoch ms; absent for tokens that do not expire. */
	expiresAt?: number;
	refreshExpiresAt?: number;
}

interface TokenResponse {
	access_token?: string;
	expires_in?: number;
	refresh_token?: string;
	refresh_token_expires_in?: number;
	error?: string;
	error_description?: string;
}

/** Who someone is on GitHub, as the token's owner. */
export interface GithubProfile {
	githubId: number;
	login: string;
	name: string | null;
	/** The verified primary email when GitHub has one, else the public profile email; null when neither is known. */
	email: string | null;
	emailVerified: boolean;
}

export interface GitActor {
	token: string;
	login: string;
	author: { name: string; email: string };
	/** The connection the token is of (absent from stand-ins in tests). */
	connectionId?: string;
}

export type ConnectionRow = typeof githubConnection.$inferSelect;

/** The sealed row's name of a new connection (user scope). Connections copied from `github_identity` keep `github`. */
export const connectionSecretName = (id: string) => `github:${id}`;

/**
 * Each person's own GitHub connections (plan D, DM36): several per person, one of them the default. A token is what
 * clones, pushes and opens pull requests on their behalf, so work is attributed to them and limited to what they can
 * access. Each connection's tokens are sealed under its own `secret_name` (user scope), which is never renamed: a
 * connection copied from `github_identity` keeps `github`.
 */
export class GithubUsers {
	private readonly refreshing = new Map<string, Promise<string>>();

	constructor(
		private readonly db: Db,
		private readonly env: Env,
		private readonly secrets: SecretStore,
	) {}

	private async exchange(params: Record<string, string>): Promise<TokenResponse> {
		const res = await fetch(`${this.env.GITHUB_WEB_URL.replace(/\/$/, "")}/login/oauth/access_token`, {
			method: "POST",
			headers: { accept: "application/json", "content-type": "application/json" },
			body: JSON.stringify({ client_id: this.env.GITHUB_APP_CLIENT_ID, client_secret: this.env.GITHUB_APP_CLIENT_SECRET, ...params }),
		});
		return (await res.json()) as TokenResponse;
	}

	/** Trades an OAuth code for the user's tokens. */
	async tokensFromCode(code: string): Promise<StoredTokens> {
		const response = await this.exchange({ code });
		if (!response.access_token) throw new RequestError(400, "github_oauth_failed", response.error_description ?? "GitHub did not accept the authorization.");
		const now = Date.now();
		return {
			kind: "app",
			accessToken: response.access_token,
			refreshToken: response.refresh_token,
			expiresAt: response.expires_in ? now + response.expires_in * 1000 : undefined,
			refreshExpiresAt: response.refresh_token_expires_in ? now + response.refresh_token_expires_in * 1000 : undefined,
		};
	}

	/** The GitHub account a token belongs to. */
	async profile(accessToken: string): Promise<GithubProfile> {
		const user = await githubRest<{ id: number; login: string; name: string | null; email: string | null }>(this.env, "/user", { token: accessToken });
		// The public profile often has no email; ask for the verified primary one.
		const emails = await githubRest<{ email: string; primary: boolean; verified: boolean }[]>(this.env, "/user/emails", { token: accessToken }).catch(() => []);
		const verified = emails.find((e) => e.primary && e.verified)?.email;
		return { githubId: user.id, login: user.login, name: user.name, email: verified ?? user.email, emailVerified: !!verified };
	}

	/** The Yard user a GitHub account is linked to, if any. A GitHub account belongs to one Yard user only. */
	async userIdForGithub(githubId: number): Promise<string | null> {
		const [row] = await this.db.select({ userId: githubConnection.userId }).from(githubConnection).where(eq(githubConnection.githubId, githubId)).limit(1);
		return row?.userId ?? null;
	}

	/** A person's connections, the default first, then oldest first. */
	async connections(userId: string): Promise<ConnectionRow[]> {
		return this.db.select().from(githubConnection).where(eq(githubConnection.userId, userId)).orderBy(desc(githubConnection.isDefault), asc(githubConnection.createdAt), asc(githubConnection.id));
	}

	/** One of a person's connections; 404 for anyone else's (cross-tenant is not found). */
	async connection(userId: string, connectionId: string): Promise<ConnectionRow> {
		const [row] = await this.db.select().from(githubConnection).where(and(eq(githubConnection.id, connectionId), eq(githubConnection.userId, userId)));
		if (!row) throw new RequestError(404, "github_connection_not_found", "No such GitHub connection.");
		return row;
	}

	/**
	 * A project's push connection (`project_repo.connection_id`), whoever linked it: its token and commit identity, or
	 * null when it is gone or needs renewing. Only for pushing what a project's agents made; never shown.
	 */
	async pushAs(connectionId: string): Promise<GitActor | null> {
		const [row] = await this.db.select().from(githubConnection).where(eq(githubConnection.id, connectionId));
		if (!row) return null;
		const token = await this.tokenOf(row);
		return token ? { token, login: row.login, author: { name: row.name || row.login, email: row.email }, connectionId: row.id } : null;
	}

	/** The connection used when nothing names one: the default, else the oldest. */
	async defaultConnection(userId: string): Promise<ConnectionRow | null> {
		return (await this.connections(userId))[0] ?? null;
	}

	/**
	 * Records the tokens and who the user is on GitHub, as a connection: the one for that GitHub account when there is
	 * one (its tokens are replaced), else a new one, sealed as `github:<id>`. A person's first connection is their
	 * default. Returns the connection.
	 */
	async link(userId: string, tokens: StoredTokens, profile: GithubProfile, opts: { makeDefault?: boolean } = {}): Promise<ConnectionRow> {
		const owner = await this.userIdForGithub(profile.githubId);
		if (owner && owner !== userId) throw new RequestError(409, "github_account_taken", "That GitHub account is already linked to another Yard account.");
		// Commits need an author email; without one, GitHub's noreply address still attributes them.
		const email = profile.email ?? `${profile.githubId}+${profile.login}@users.noreply.github.com`;
		const values = { kind: tokens.kind, login: profile.login, name: profile.name, email, expiresAt: tokens.refreshExpiresAt ? new Date(tokens.refreshExpiresAt) : null };
		const [existing] = await this.db.select().from(githubConnection).where(and(eq(githubConnection.userId, userId), eq(githubConnection.githubId, profile.githubId)));
		let row: ConnectionRow;
		if (existing) {
			await this.secrets.putJson("user", userId, existing.secretName, tokens);
			[row] = (await this.db.update(githubConnection).set({ ...values, updatedAt: new Date() }).where(eq(githubConnection.id, existing.id)).returning()) as [ConnectionRow];
		} else {
			const id = newId("ghc");
			const first = !(await this.defaultConnection(userId));
			await this.secrets.putJson("user", userId, connectionSecretName(id), tokens);
			[row] = (await this.db
				.insert(githubConnection)
				.values({ id, userId, githubId: profile.githubId, secretName: connectionSecretName(id), isDefault: first, ...values })
				.returning()) as [ConnectionRow];
		}
		if (opts.makeDefault && !row.isDefault) row = await this.setDefault(userId, row.id);
		return row;
	}

	/** Makes one connection the person's default (for new repositories and for pushes that name none). */
	async setDefault(userId: string, connectionId: string): Promise<ConnectionRow> {
		const row = await this.connection(userId, connectionId);
		await this.db.transaction(async (tx) => {
			await tx.update(githubConnection).set({ isDefault: false }).where(and(eq(githubConnection.userId, userId), ne(githubConnection.id, row.id)));
			await tx.update(githubConnection).set({ isDefault: true }).where(eq(githubConnection.id, row.id));
		});
		return { ...row, isDefault: true };
	}

	/** Names a connection ("Work"); an empty name clears it. */
	async setLabel(userId: string, connectionId: string, label: string | null): Promise<ConnectionRow> {
		const row = await this.connection(userId, connectionId);
		const [next] = await this.db.update(githubConnection).set({ label: label?.trim() || null, updatedAt: new Date() }).where(eq(githubConnection.id, row.id)).returning();
		return next ?? row;
	}

	/** Finishes the OAuth redirect: trades the code for tokens and records the connection. */
	async connectWithCode(userId: string, code: string, opts: { makeDefault?: boolean } = {}): Promise<ConnectionRow> {
		const tokens = await this.tokensFromCode(code);
		return this.link(userId, tokens, await this.profile(tokens.accessToken), opts);
	}

	/** Connects with a personal access token instead (no GitHub App, or GitHub Enterprise). */
	async connectWithPat(userId: string, token: string, opts: { makeDefault?: boolean } = {}): Promise<ConnectionRow> {
		const tokens: StoredTokens = { kind: "pat", accessToken: token };
		return this.link(userId, tokens, await this.profile(token), opts);
	}

	/**
	 * Unlinks one connection, or all of them. The sealed token goes first; when the default goes, the oldest one left
	 * becomes the default. Repositories pushed as it fall back to their pusher's own (`project_repo.connection_id` is
	 * set null by its foreign key).
	 */
	async disconnect(userId: string, connectionId?: string): Promise<ConnectionRow[]> {
		const rows = connectionId ? [await this.connection(userId, connectionId)] : await this.connections(userId);
		for (const row of rows) {
			await this.secrets.delete("user", userId, row.secretName);
			await this.db.delete(githubConnection).where(eq(githubConnection.id, row.id));
		}
		if (rows.some((r) => r.isDefault)) {
			const [next] = await this.connections(userId);
			if (next) await this.setDefault(userId, next.id);
		}
		return rows;
	}

	/** Whether a connection's stored token is still something we can use (it may have expired, or been sealed with another server key). */
	private async usable(row: ConnectionRow): Promise<boolean> {
		return !!(await this.tokenOf(row).catch(() => null));
	}

	async describe(row: ConnectionRow): Promise<GithubConnection> {
		return { id: row.id, login: row.login, name: row.name, email: row.email, kind: row.kind, label: row.label ?? null, isDefault: row.isDefault, usable: await this.usable(row), expiresAt: row.expiresAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() };
	}

	/** The person's default connection, as the one-connection API said it. */
	async identity(userId: string): Promise<GithubIdentity> {
		const row = await this.defaultConnection(userId);
		if (!row) return { connected: false, login: null, name: null, email: null, kind: null, usable: false };
		return { connected: true, login: row.login, name: row.name, email: row.email, kind: row.kind, usable: await this.usable(row) };
	}

	/** A working token of one connection, refreshed if it is about to expire. Null when it cannot be had. */
	async tokenOf(row: ConnectionRow): Promise<string | null> {
		const stored = await this.secrets.getJson<StoredTokens>("user", row.userId, row.secretName);
		if (!stored) return null;
		if (!stored.expiresAt || stored.expiresAt - Date.now() > 5 * 60_000) return stored.accessToken;
		if (!stored.refreshToken || (stored.refreshExpiresAt && stored.refreshExpiresAt < Date.now())) return null;

		// One refresh at a time per connection: GitHub invalidates a refresh token once it is used.
		let pending = this.refreshing.get(row.id);
		if (!pending) {
			pending = (async () => {
				const response = await this.exchange({ grant_type: "refresh_token", refresh_token: stored.refreshToken! });
				if (!response.access_token) throw new RequestError(412, "github_not_connected", "Your GitHub connection expired. Connect GitHub again.");
				const now = Date.now();
				await this.secrets.putJson("user", row.userId, row.secretName, {
					kind: "app",
					accessToken: response.access_token,
					refreshToken: response.refresh_token ?? stored.refreshToken,
					expiresAt: response.expires_in ? now + response.expires_in * 1000 : undefined,
					refreshExpiresAt: response.refresh_token_expires_in ? now + response.refresh_token_expires_in * 1000 : stored.refreshExpiresAt,
				} satisfies StoredTokens);
				return response.access_token;
			})().finally(() => this.refreshing.delete(row.id));
			this.refreshing.set(row.id, pending);
		}
		return pending;
	}

	/** A working token for the user (their default connection, or the one named). Null when they have not connected. */
	async token(userId: string, connectionId?: string): Promise<string | null> {
		const row = connectionId ? await this.connection(userId, connectionId).catch(() => null) : await this.defaultConnection(userId);
		return row ? this.tokenOf(row) : null;
	}

	/** The user's token and commit identity (default connection, or the one named), or a 412 telling them to connect GitHub. */
	async actor(user: { id: string; name: string; email: string }, connectionId?: string): Promise<GitActor> {
		const row = connectionId ? await this.connection(user.id, connectionId).catch(() => null) : await this.defaultConnection(user.id);
		if (!row) throw new RequestError(412, "github_not_connected", "Connect your GitHub account first (Account → GitHub).");
		const token = await this.tokenOf(row);
		if (!token) throw new RequestError(412, "github_reconnect", "Your GitHub connection needs to be renewed: connect GitHub again (Account → GitHub).");
		return { token, login: row.login, author: { name: row.name || row.login, email: row.email }, connectionId: row.id };
	}

	/** Who commits are attributed to: the default GitHub connection when there is one, otherwise the Yard profile. */
	async author(user: { id: string; name: string; email: string }): Promise<{ name: string; email: string }> {
		const row = await this.defaultConnection(user.id);
		return row ? { name: row.name || row.login, email: row.email } : { name: user.name, email: user.email };
	}
}
