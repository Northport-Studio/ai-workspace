import { z } from "zod";

const csv = (fallback: string) =>
	z
		.string()
		.optional()
		.transform((v) => (v && v.trim() ? v : fallback).split(",").map((s) => s.trim()).filter(Boolean));

const bool = (fallback: boolean) =>
	z
		.string()
		.optional()
		.transform((v) => (v == null || v === "" ? fallback : v === "1" || v.toLowerCase() === "true"));

const optional = z
	.string()
	.optional()
	.transform((v) => (v && v.trim() ? v.trim() : undefined));

const EnvSchema = z.object({
	NODE_ENV: z.string().default("development"),
	/**
	 * The goal driver, which carries every open goal on between turns: `on` or `off`. Unset: on, except under tests
	 * (where the e2e stack turns it on and API tests drive it by hand).
	 */
	GOAL_DRIVER: z.enum(["on", "off"]).optional(),
	PORT: z.coerce.number().int().default(8787),
	PUBLIC_API_URL: z.string().default("http://localhost:8787"),
	PUBLIC_WEB_URL: z.string().default("http://localhost:5173"),
	/**
	 * Where Yard for desktop's installers are published (the release pipeline's folder, e.g. a bucket or GitHub
	 * Releases' `latest/download`): `Yard-macos-arm64.dmg`, `Yard-macos-x64.dmg`, `Yard-windows-x64.exe` and
	 * `Yard-linux-x64.AppImage` under it. Unset: the Register runner dialog offers no download yet.
	 */
	DESKTOP_DOWNLOAD_URL: optional,
	/**
	 * `owner/name` of the repository whose GitHub releases (`desktop-v…`, published, made by the desktop workflow)
	 * hold the installers. The API then serves them itself under `/v1/desktop/latest/`, reading the repository with
	 * the deployment's GitHub App, so it may be private. Ignored when DESKTOP_DOWNLOAD_URL is set.
	 */
	DESKTOP_RELEASES_REPO: optional,
	WEB_ORIGINS: csv("http://localhost:5173"),
	DATABASE_URL: optional,
	MASTER_KEY_PATH: z.string().default("./.data/master.key"),
	/** The master key itself, base64 (32 bytes). For hosts with no persistent disk; wins over MASTER_KEY_PATH. */
	MASTER_KEY: optional,
	COOKIE_DOMAIN: optional,
	/**
	 * Where private previews of ports in project boxes are served (docs/previews.md), e.g. `https://preview.example.com`:
	 * each port gets `<port>-<project>.preview.example.com`, so `*.preview.example.com` must reach this API (DNS and a
	 * wildcard certificate). Unset: `http://preview.localhost:<port>` on a local instance, no previews elsewhere.
	 */
	PREVIEW_URL: optional,
	/** Set when the API sits behind a reverse proxy that sets X-Forwarded-For. */
	TRUST_PROXY: bool(false),
	/** How many trusted proxies append to X-Forwarded-For: the client address is that many entries from the right. */
	TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(10).default(1),
	/** One log line per request (method, path, status, ms). Off in tests regardless. */
	LOG_REQUESTS: bool(true),
	/**
	 * `1`: on a local instance (PUBLIC_WEB_URL is localhost), the first signed-in person to press "Become admin" at
	 * /admin is the admin, without the console code. `force`: anywhere. For development and trusted networks only.
	 */
	IGNORE_INITIAL_ADMIN: optional,
	/** `console` (logged, not delivered), `smtp`, `resend` or `postmark`. */
	EMAIL_TRANSPORT: z.enum(["console", "smtp", "resend", "postmark"]).default("console"),
	/** The sender, e.g. `Yard <yard@example.com>`. Required for every transport but `console`. */
	EMAIL_FROM: optional,
	/** `smtp://user:pass@host:587` or `smtps://user:pass@host:465`. */
	SMTP_URL: optional,
	RESEND_API_KEY: optional,
	/** A Postmark server's API token (Servers → API Tokens). */
	POSTMARK_SERVER_TOKEN: optional,
	/** The Postmark message stream; must be a transactional one, never a broadcast stream. */
	POSTMARK_MESSAGE_STREAM: z.string().default("outbound"),
	/** Where in-app feedback is also sent, as a JSON POST (`text`/`content` fit Slack and Discord webhooks). */
	FEEDBACK_WEBHOOK_URL: optional,
	S3_ENDPOINT: optional,
	S3_REGION: z.string().default("auto"),
	S3_BUCKET: optional,
	S3_ACCESS_KEY_ID: optional,
	S3_SECRET_ACCESS_KEY: optional,
	GITHUB_APP_ID: optional,
	GITHUB_APP_SLUG: optional,
	GITHUB_APP_PRIVATE_KEY: optional,
	GITHUB_APP_CLIENT_ID: optional,
	GITHUB_APP_CLIENT_SECRET: optional,
	GITHUB_APP_WEBHOOK_SECRET: optional,
	/**
	 * Where customer runners open their tunnel to the public edge. Default: `wss://edge.<edge domain>/__yard/tunnel`,
	 * from the edge runner's domain. Tests and edges behind another proxy set it.
	 */
	EDGE_TUNNEL_URL: optional,
	/** Compiled runner archives (scripts/build-runner.ts output) served for download. Default: dist/runner at the repository root. */
	RUNNER_DIST_DIR: optional,
	GITHUB_API_URL: z.string().default("https://api.github.com"),
	GITHUB_WEB_URL: z.string().default("https://github.com"),
	/** Where Mistral's API is (integrations: speech to text). Tests point it at a stand-in. */
	MISTRAL_API_URL: z.string().default("https://api.mistral.ai"),
	/**
	 * Several API processes: `postgres` coordinates them through the database (LISTEN/NOTIFY, a process registry,
	 * advisory locks); `memory` does so inside one process (tests); `off` (default) is one process, as before.
	 */
	CLUSTER: z.enum(["off", "memory", "postgres"]).default("off"),
	/** How the other API processes reach this one (`http://10.0.0.5:8787`). Required with CLUSTER. */
	INTERNAL_URL: optional,
	/** `CLUSTER=memory`: processes with the same group talk to each other (tests run several stacks). */
	CLUSTER_GROUP: z.string().default("default"),
	/**
	 * Plans and seats (docs/public/features/billing.md). On unless `BILLING=0`: every org is limited by its plan, the
	 * default plan (Solo, one person) included, even before Stripe is set up. `BILLING=0` (a self-hosted instance that
	 * wants no limits): nothing is limited; viewers are still read-only, which is a role, not billing.
	 */
	BILLING: bool(true),
	STRIPE_SECRET_KEY: optional,
	/** The signing secret of the `/v1/webhooks/stripe` endpoint (`whsec_…`). */
	STRIPE_WEBHOOK_SECRET: optional,
	/** Where Stripe's API is. Tests point it at a stand-in. */
	STRIPE_API_URL: z.string().default("https://api.stripe.com"),
	/**
	 * Customer secrets are sealed to org vaults only (decision 22): the master-key store refuses their names, and a
	 * request that sends a customer secret's value unsealed is refused. Set once `vault-migrate` has moved the old ones.
	 */
	CUSTOMER_SECRETS_SEALED: bool(false),
	/**
	 * The agents whose turns in a person's own chat start the chat's terminal session (`agent.terminal`), so "Open in
	 * terminal" attaches to the session that does the work. None by default: turns run headless, where the reply
	 * streams in as it is written, and only a session someone opened takes the chat's turns.
	 */
	CHAT_TERMINAL_AGENTS: csv(""),
	/** Test-only switches. Never set in production. */
	YARD_ENABLE_FAKE_AGENT: bool(false),
	YARD_TEST_ENDPOINTS: bool(false),
});

export type Env = z.infer<typeof EnvSchema>;

/**
 * Hosted by Yard as a workspace's or project's `api` app, next to a `web` app: what is unset is taken from what Yard
 * injects (docs/hosting.md, "Web calls api"). The web's dev server forwards `/api` here, so the browser's origin is the
 * web's and the API's public address is `<web>/api`. Anything set explicitly wins.
 */
export function hostedDefaults(source: Record<string, string | undefined>): Record<string, string | undefined> {
	const web = source.YARD_APP_WEB_URL?.trim().replace(/\/+$/, "");
	if (!web) return source;
	const unset = (name: string) => !source[name]?.trim();
	return {
		...source,
		...(unset("PUBLIC_WEB_URL") ? { PUBLIC_WEB_URL: web } : {}),
		...(unset("WEB_ORIGINS") ? { WEB_ORIGINS: web } : {}),
		...(unset("PUBLIC_API_URL") ? { PUBLIC_API_URL: `${web}/api` } : {}),
	};
}

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
	const env = EnvSchema.parse(hostedDefaults(source));
	if (env.NODE_ENV === "production") {
		if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required in production");
		if (env.YARD_ENABLE_FAKE_AGENT || env.YARD_TEST_ENDPOINTS) {
			throw new Error("test-only switches are set in production");
		}
	}
	return env;
}

export const isProduction = (env: Env) => env.NODE_ENV === "production";
