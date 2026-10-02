import { createHmac, createSign, timingSafeEqual } from "node:crypto";
import type { Env } from "../../env.ts";
import { githubRest } from "./rest.ts";

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

interface CachedToken {
	token: string;
	expiresAt: number;
}

/**
 * The deployment's GitHub App: one registration (from the environment) that
 * organizations install on their GitHub accounts. Installation tokens are
 * minted on demand, cached in memory and never stored.
 */
export class GithubApp {
	private readonly tokens = new Map<number, CachedToken>();

	constructor(private readonly env: Env) {}

	get configured(): boolean {
		const e = this.env;
		return !!(e.GITHUB_APP_ID && e.GITHUB_APP_SLUG && e.GITHUB_APP_PRIVATE_KEY && e.GITHUB_APP_CLIENT_ID && e.GITHUB_APP_CLIENT_SECRET);
	}

	get slug(): string | null {
		return this.env.GITHUB_APP_SLUG ?? null;
	}

	/** A short-lived JWT that authenticates as the App itself (RS256, backdated a minute for clock drift). */
	appJwt(now = Date.now()): string {
		if (!this.configured) throw new Error("the GitHub App is not configured");
		const seconds = Math.floor(now / 1000);
		const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
		const payload = b64url(JSON.stringify({ iat: seconds - 60, exp: seconds + 9 * 60, iss: this.env.GITHUB_APP_ID }));
		// Keys pasted into env files often carry literal "\n".
		const key = this.env.GITHUB_APP_PRIVATE_KEY!.replace(/\\n/g, "\n");
		const signature = createSign("RSA-SHA256").update(`${header}.${payload}`).sign(key);
		return `${header}.${payload}.${b64url(signature)}`;
	}

	/** A token that acts as the installation (reads and clones). Re-minted when under ten minutes remain. */
	async installationToken(installationId: number): Promise<string> {
		const cached = this.tokens.get(installationId);
		if (cached && cached.expiresAt - Date.now() > 10 * 60_000) return cached.token;
		const minted = await githubRest<{ token: string; expires_at: string }>(this.env, `/app/installations/${installationId}/access_tokens`, { method: "POST", token: this.appJwt() });
		this.tokens.set(installationId, { token: minted.token, expiresAt: Date.parse(minted.expires_at) });
		return minted.token;
	}

	forgetInstallation(installationId: number): void {
		this.tokens.delete(installationId);
	}

	installation(installationId: number) {
		return githubRest<{ id: number; account: { login: string; type: string }; suspended_at: string | null }>(this.env, `/app/installations/${installationId}`, { token: this.appJwt() });
	}

	/** Checks a webhook's `X-Hub-Signature-256` against the raw request body. */
	verifyWebhook(rawBody: string, signatureHeader: string | undefined): boolean {
		const secret = this.env.GITHUB_APP_WEBHOOK_SECRET;
		if (!secret || !signatureHeader?.startsWith("sha256=")) return false;
		const expected = Buffer.from(createHmac("sha256", secret).update(rawBody).digest("hex"));
		const given = Buffer.from(signatureHeader.slice(7));
		return expected.length === given.length && timingSafeEqual(expected, given);
	}
}
