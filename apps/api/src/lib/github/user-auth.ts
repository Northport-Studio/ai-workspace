import { RequestError } from "@yard/shared";
import type { GithubIdentity } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { githubIdentity } from "../../db/schema/index.ts";
import type { Env } from "../../env.ts";
import type { LinkRegistry } from "../link-registry.ts";
import { inPrivateOrg, keepingRunner } from "../private-content.ts";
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
	/** Empty when a private runner keeps the person's token (`kept`): then git names them (`gitAuth`) and the API uses the App. */
	token: string;
	login: string;
	author: { name: string; email: string };
	/** The runner that keeps this person's token (private content mode), or null. */
	kept: string | null;
	/** What a git call on a runner carries: the token, or the person whose token that runner keeps. */
	gitAuth: { token: string; user?: string };
}

/** The tokens as a private runner keeps them (`github.storeToken`): times as ISO strings. */
const forRunner = (tokens: StoredTokens, login?: string) => ({
	accessToken: tokens.accessToken,
	refreshToken: tokens.refreshToken,
	expiresAt: tokens.expiresAt ? new Date(tokens.expiresAt).toISOString() : undefined,
	refreshExpiresAt: tokens.refreshExpiresAt ? new Date(tokens.refreshExpiresAt).toISOString() : undefined,
	login,
});

const SECRET = "github";

/**
 * Each person's own GitHub connection. Their token is what clones, pushes
 * and opens pull requests on their behalf, so work is attributed to them and
 * limited to what they can access.
 */
export class GithubUsers {
	private readonly refreshing = new Map<string, Promise<string>>();

	/** Set once the link registry exists: private orgs' tokens go to their runner over it. */
	links: LinkRegistry | null = null;

	constructor(
		private readonly db: Db,
		private readonly env: Env,
		private readonly secrets: SecretStore,
	) {}

	/**
	 * Private content mode: a runner refreshing a token it keeps. The API holds the App's client secret, so it makes
	 * the exchange, and hands the new tokens straight back without storing them. Only for a person whose tokens that
	 * runner keeps.
	 */
	install(links: LinkRegistry): void {
		this.links = links;
		links.handle("github.refreshToken", async (runnerId, p) => {
			const [row] = await this.db.select({ kept: githubIdentity.keptOnRunnerId }).from(githubIdentity).where(eq(githubIdentity.userId, p.userId));
			if (!row || row.kept !== runnerId) throw new RequestError(404, "github_not_connected");
			const response = await this.exchange({ grant_type: "refresh_token", refresh_token: p.refreshToken });
			if (!response.access_token) throw new RequestError(412, "github_not_connected", "The GitHub connection expired. Connect GitHub again.");
			const now = Date.now();
			return forRunner({
				kind: "app",
				accessToken: response.access_token,
				refreshToken: response.refresh_token ?? p.refreshToken,
				expiresAt: response.expires_in ? now + response.expires_in * 1000 : undefined,
				refreshExpiresAt: response.refresh_token_expires_in ? now + response.refresh_token_expires_in * 1000 : undefined,
			});
		});
	}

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

	/** The Yard user a GitHub account is linked to, if any. */
	async userIdForGithub(githubId: number): Promise<string | null> {
		const [row] = await this.db.select({ userId: githubIdentity.userId }).from(githubIdentity).where(eq(githubIdentity.githubId, githubId));
		return row?.userId ?? null;
	}

	/** Records the tokens and who the user is on GitHub. A GitHub account belongs to one Yard user only. */
	async link(userId: string, tokens: StoredTokens, profile: GithubProfile): Promise<void> {
		const owner = await this.userIdForGithub(profile.githubId);
		if (owner && owner !== userId) throw new RequestError(409, "github_account_taken", "That GitHub account is already linked to another Yard account.");
		// In a private org the tokens go to its runner and nothing is sealed here (docs/security.md → Private mode).
		const kept = await this.keep(userId, tokens, profile.login);
		if (!kept) await this.secrets.putJson("user", userId, SECRET, tokens);
		// Commits need an author email; without one, GitHub's noreply address still attributes them.
		const email = profile.email ?? `${profile.githubId}+${profile.login}@users.noreply.github.com`;
		const values = { kind: tokens.kind, githubId: profile.githubId, login: profile.login, name: profile.name, email, keptOnRunnerId: kept };
		await this.db.insert(githubIdentity).values({ userId, ...values }).onConflictDoUpdate({ target: githubIdentity.userId, set: { ...values, updatedAt: new Date() } });
	}

	/**
	 * Hands a person's tokens to their private org's runner (`github.storeToken`) and drops any copy sealed here.
	 * The runner, or null when they belong to no private org. A private org whose runner is offline cannot connect.
	 */
	private async keep(userId: string, tokens: StoredTokens, login: string): Promise<string | null> {
		if (!this.links || !(await inPrivateOrg(this.db, userId))) return null;
		const runnerId = await keepingRunner(this.db, (id) => this.links!.isOnline(id), userId);
		if (!runnerId) throw new RequestError(409, "runner_offline", "Your organization keeps GitHub tokens on its runner, and it is offline. Connect GitHub again once it is back.");
		await this.links.call(runnerId, "github.storeToken", { userId, tokens: forRunner(tokens, login) });
		await this.secrets.delete("user", userId, SECRET);
		return runnerId;
	}

	/** Finishes the OAuth redirect: trades the code for tokens and records who the user is on GitHub. */
	async connectWithCode(userId: string, code: string): Promise<void> {
		const tokens = await this.tokensFromCode(code);
		await this.link(userId, tokens, await this.profile(tokens.accessToken));
	}

	/** Connects with a personal access token instead (no GitHub App, or GitHub Enterprise). */
	async connectWithPat(userId: string, token: string): Promise<void> {
		const tokens: StoredTokens = { kind: "pat", accessToken: token };
		await this.link(userId, tokens, await this.profile(token));
	}

	async disconnect(userId: string): Promise<void> {
		const [row] = await this.db.select({ kept: githubIdentity.keptOnRunnerId }).from(githubIdentity).where(eq(githubIdentity.userId, userId));
		if (row?.kept && this.links?.isOnline(row.kept)) await this.links.call(row.kept, "github.forget", { userId }).catch(() => {});
		await this.secrets.delete("user", userId, SECRET);
		await this.db.delete(githubIdentity).where(eq(githubIdentity.userId, userId));
	}

	async identity(userId: string): Promise<GithubIdentity> {
		const [row] = await this.db.select().from(githubIdentity).where(eq(githubIdentity.userId, userId));
		if (!row) return { connected: false, login: null, name: null, email: null, kind: null, usable: false };
		// Connected, but is the stored token still something we can use? (It may have expired, or have been sealed with another server key.)
		// A token a private runner keeps is that runner's to check.
		const usable = !!row.keptOnRunnerId || !!(await this.token(userId).catch(() => null));
		return { connected: true, login: row.login, name: row.name, email: row.email, kind: row.kind, usable };
	}

	/** A working token for the user, refreshed if it is about to expire. Null when they have not connected. */
	async token(userId: string): Promise<string | null> {
		const stored = await this.secrets.getJson<StoredTokens>("user", userId, SECRET);
		if (!stored) return null;
		if (!stored.expiresAt || stored.expiresAt - Date.now() > 5 * 60_000) return stored.accessToken;
		if (!stored.refreshToken || (stored.refreshExpiresAt && stored.refreshExpiresAt < Date.now())) return null;

		// One refresh at a time per user: GitHub invalidates a refresh token once it is used.
		let pending = this.refreshing.get(userId);
		if (!pending) {
			pending = (async () => {
				const response = await this.exchange({ grant_type: "refresh_token", refresh_token: stored.refreshToken! });
				if (!response.access_token) throw new RequestError(412, "github_not_connected", "Your GitHub connection expired. Connect GitHub again.");
				const now = Date.now();
				await this.secrets.putJson("user", userId, SECRET, {
					kind: "app",
					accessToken: response.access_token,
					refreshToken: response.refresh_token ?? stored.refreshToken,
					expiresAt: response.expires_in ? now + response.expires_in * 1000 : undefined,
					refreshExpiresAt: response.refresh_token_expires_in ? now + response.refresh_token_expires_in * 1000 : stored.refreshExpiresAt,
				} satisfies StoredTokens);
				return response.access_token;
			})().finally(() => this.refreshing.delete(userId));
			this.refreshing.set(userId, pending);
		}
		return pending;
	}

	/** The user's token and commit identity, or a 412 telling them to connect GitHub. */
	async actor(user: { id: string; name: string; email: string }): Promise<GitActor> {
		const [row] = await this.db.select().from(githubIdentity).where(eq(githubIdentity.userId, user.id));
		if (!row) throw new RequestError(412, "github_not_connected", "Connect your GitHub account first (Account → GitHub).");
		const author = { name: row.name || row.login, email: row.email };
		if (row.keptOnRunnerId) return { token: "", login: row.login, author, kept: row.keptOnRunnerId, gitAuth: { token: "", user: user.id } };
		const token = await this.token(user.id);
		if (!token) throw new RequestError(412, "github_reconnect", "Your GitHub connection needs to be renewed: connect GitHub again (Account → GitHub).");
		return { token, login: row.login, author, kept: null, gitAuth: { token } };
	}

	/** The runner that keeps this person's GitHub token, or null. */
	async keptOn(userId: string): Promise<string | null> {
		const [row] = await this.db.select({ kept: githubIdentity.keptOnRunnerId }).from(githubIdentity).where(eq(githubIdentity.userId, userId));
		return row?.kept ?? null;
	}

	/** Who commits are attributed to: the GitHub identity when connected, otherwise the Yard profile. */
	async author(user: { id: string; name: string; email: string }): Promise<{ name: string; email: string }> {
		const [row] = await this.db.select().from(githubIdentity).where(eq(githubIdentity.userId, user.id));
		return row ? { name: row.name || row.login, email: row.email } : { name: user.name, email: user.email };
	}
}
