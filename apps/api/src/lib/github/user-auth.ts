import { RequestError } from "@yard/shared";
import type { GithubIdentity } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { githubIdentity } from "../../db/schema/index.ts";
import type { Env } from "../../env.ts";
import type { SecretStore } from "../secretbox.ts";
import { githubRest } from "./rest.ts";

interface StoredTokens {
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

export interface GitActor {
	token: string;
	login: string;
	author: { name: string; email: string };
}

const SECRET = "github";

/**
 * Each person's own GitHub connection. Their token is what clones, pushes
 * and opens pull requests on their behalf, so work is attributed to them and
 * limited to what they can access.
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

	private async store(userId: string, tokens: StoredTokens): Promise<void> {
		const profile = await githubRest<{ id: number; login: string; name: string | null; email: string | null }>(this.env, "/user", { token: tokens.accessToken });
		let email = profile.email;
		if (!email) {
			// The public profile often has no email; ask for the verified primary one, and fall back to GitHub's noreply address.
			const emails = await githubRest<{ email: string; primary: boolean; verified: boolean }[]>(this.env, "/user/emails", { token: tokens.accessToken }).catch(() => []);
			email = emails.find((e) => e.primary && e.verified)?.email ?? `${profile.id}+${profile.login}@users.noreply.github.com`;
		}
		await this.secrets.putJson("user", userId, SECRET, tokens);
		const values = { kind: tokens.kind, githubId: profile.id, login: profile.login, name: profile.name, email };
		await this.db.insert(githubIdentity).values({ userId, ...values }).onConflictDoUpdate({ target: githubIdentity.userId, set: { ...values, updatedAt: new Date() } });
	}

	/** Finishes the OAuth redirect: trades the code for tokens and records who the user is on GitHub. */
	async connectWithCode(userId: string, code: string): Promise<void> {
		const response = await this.exchange({ code });
		if (!response.access_token) throw new RequestError(400, "github_oauth_failed", response.error_description ?? "GitHub did not accept the authorization.");
		const now = Date.now();
		await this.store(userId, {
			kind: "app",
			accessToken: response.access_token,
			refreshToken: response.refresh_token,
			expiresAt: response.expires_in ? now + response.expires_in * 1000 : undefined,
			refreshExpiresAt: response.refresh_token_expires_in ? now + response.refresh_token_expires_in * 1000 : undefined,
		});
	}

	/** Connects with a personal access token instead (no GitHub App, or GitHub Enterprise). */
	async connectWithPat(userId: string, token: string): Promise<void> {
		await this.store(userId, { kind: "pat", accessToken: token });
	}

	async disconnect(userId: string): Promise<void> {
		await this.secrets.delete("user", userId, SECRET);
		await this.db.delete(githubIdentity).where(eq(githubIdentity.userId, userId));
	}

	async identity(userId: string): Promise<GithubIdentity> {
		const [row] = await this.db.select().from(githubIdentity).where(eq(githubIdentity.userId, userId));
		if (!row) return { connected: false, login: null, name: null, email: null, kind: null, usable: false };
		// Connected, but is the stored token still something we can use? (It may have expired, or have been sealed with another server key.)
		const usable = !!(await this.token(userId).catch(() => null));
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
		const token = await this.token(user.id);
		const [row] = await this.db.select().from(githubIdentity).where(eq(githubIdentity.userId, user.id));
		if (!row) throw new RequestError(412, "github_not_connected", "Connect your GitHub account first (Account → GitHub).");
		if (!token) throw new RequestError(412, "github_reconnect", "Your GitHub connection needs to be renewed: connect GitHub again (Account → GitHub).");
		return { token, login: row.login, author: { name: row.name || row.login, email: row.email } };
	}

	/** Who commits are attributed to: the GitHub identity when connected, otherwise the Yard profile. */
	async author(user: { id: string; name: string; email: string }): Promise<{ name: string; email: string }> {
		const [row] = await this.db.select().from(githubIdentity).where(eq(githubIdentity.userId, user.id));
		return row ? { name: row.name || row.login, email: row.email } : { name: user.name, email: user.email };
	}
}
