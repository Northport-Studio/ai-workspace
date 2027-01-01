import { z } from "zod";

/**
 * What each variable means, kept on the schema (`.meta()`): `bun run release:env` writes `.env.example` and
 * `deploy/.env.example` from it. `description` is the comment, `example` the value shown when it is not the default,
 * `set` writes it uncommented in the development `.env.example`, `internal` leaves it out (tests, Yard's own hosting).
 */
type EnvMeta = {
	description: string;
	example?: string;
	set?: boolean;
	internal?: boolean;
};

const csv = (fallback: string, meta: EnvMeta) =>
	z
		.string()
		.optional()
		.transform((v) => (v && v.trim() ? v : fallback).split(",").map((s) => s.trim()).filter(Boolean))
		.meta(meta);

const bool = (fallback: boolean, meta: EnvMeta) =>
	z
		.string()
		.optional()
		.transform((v) => (v == null || v === "" ? fallback : v === "1" || v.toLowerCase() === "true"))
		.meta(meta);

const optional = (meta: EnvMeta) =>
	z
		.string()
		.optional()
		.transform((v) => (v && v.trim() ? v.trim() : undefined))
		.meta(meta);

const text = (fallback: string, meta: EnvMeta) => z.string().default(fallback).meta(meta);

export const EnvSchema = z.object({
	NODE_ENV: text("development", { description: "`production` makes DATABASE_URL and the master key required and refuses the test switches." }),

	PORT: z.coerce.number().int().default(8787).meta({ description: "The port the API listens on.", set: true }),
	PUBLIC_API_URL: text("http://localhost:8787", { description: "The API's public origin. The browser calls the API directly, so both public origins must be set.", set: true }),
	PUBLIC_WEB_URL: text("http://localhost:5173", { description: "The web app's public origin.", set: true }),
	DESKTOP_DOWNLOAD_URL: optional({
		description:
			"Where Yard for desktop's installers are published (Yard-macos-arm64.dmg, Yard-macos-x64.dmg, Yard-windows-x64.exe, Yard-linux-x64.AppImage under it). Unset: the Register runner dialog offers no download yet.",
	}),
	DESKTOP_RELEASES_REPO: optional({
		description:
			"owner/name of the repository whose published v… releases hold the installers; the API serves them under /v1/desktop/latest/ with the GitHub App (docs/deploy.md → Yard for desktop). Ignored when DESKTOP_DOWNLOAD_URL or RELEASE_STORE is set.",
	}),
	RELEASE_STORE: optional({
		description:
			"Where runner archives and desktop installers are read from, as `bun run release publish` wrote them: dir:<path>, s3://<bucket>/<prefix> or github:<owner>/<repo>. Unset: RUNNER_DIST_DIR and DESKTOP_RELEASES_REPO.",
	}),
	WEB_ORIGINS: csv("http://localhost:5173", { description: "Comma-separated origins allowed by CORS and the origin guard; normally the web URL.", set: true }),
	DATABASE_URL: optional({
		description: "postgres://user@host:5432/db (percent-encode the password, or set PGPASSWORD). Unset in development: embedded PGlite at ./.data/pg, no server needed.",
		set: true,
	}),
	MASTER_KEY_PATH: text("./.data/master.key", {
		description: "A 32-byte key file that seals secrets at rest. Created on first boot in development; must already exist in production.",
		set: true,
	}),
	MASTER_KEY: optional({
		description: "Or the key itself, base64 (head -c 32 /dev/urandom | base64), for hosts whose disk does not survive a deploy; wins over MASTER_KEY_PATH. Back it up apart from the database.",
	}),
	COOKIE_DOMAIN: optional({ description: "The parent domain web and API share, e.g. .example.com (the session cookie is sent from the app to the API).", set: true }),
	PREVIEW_URL: optional({
		description:
			"Where private previews of ports in project boxes are served (docs/previews.md), e.g. https://preview.example.com; *.preview.example.com must reach this API. Unset: preview.localhost on a local instance, no previews elsewhere.",
	}),
	TRUST_PROXY: bool(false, { description: "true behind a reverse proxy that sets X-Forwarded-For (rate limits use the client address).", set: true }),
	TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(10).default(1).meta({ description: "How many trusted proxies append to X-Forwarded-For: the client address is that many entries from the right." }),
	LOG_REQUESTS: bool(true, { description: "One JSON log line per request (method, path, status, ms); false silences it. Off in tests regardless.", set: true }),
	YARD_SYNC_V2: bool(true, { description: "Sync v2 between a project's Primary machines (`lib/sync-peers.ts`); `false` stops the rounds (the bucket backup goes on). Removed at cut-over." }),
	IGNORE_INITIAL_ADMIN: optional({
		description: "`1`: on a local instance the first signed-in person to press Become admin at /admin is the admin, without the console code. `force`: anywhere. Trusted networks only.",
	}),
	EMAIL_VERIFICATION: bool(true, { description: "`0`: new accounts are verified at sign-up, without a code by email (a self-hosted instance that sends no email)." }),
	EMAIL_TRANSPORT: z.enum(["console", "smtp", "resend", "postmark"]).default("console").meta({ description: "console (logged, not sent), smtp, resend or postmark. See docs/deploy.md.", set: true }),
	EMAIL_FROM: optional({ description: "The sender, e.g. Yard <yard@example.com>. Required for every transport but console." }),
	INBOUND_MAIL_DOMAIN: optional({ description: "The domain inbox mail addresses live on (`support@<domain>`). Its MX or forwarding provider posts each raw message to /v1/hooks/mail/<source token>. Unset: sources take full forwarding addresses only." }),
	SMTP_URL: optional({ description: "smtp://user:pass@host:587 or smtps://user:pass@host:465." }),
	RESEND_API_KEY: optional({ description: "Resend's API key, for EMAIL_TRANSPORT=resend." }),
	POSTMARK_SERVER_TOKEN: optional({ description: "A Postmark server's API token (Servers → API Tokens), for EMAIL_TRANSPORT=postmark." }),
	POSTMARK_MESSAGE_STREAM: text("outbound", { description: "The Postmark message stream; must be a transactional one, never a broadcast stream." }),
	FEEDBACK_WEBHOOK_URL: optional({ description: "Where in-app feedback is also sent, as a JSON POST (text/content fit Slack and Discord webhooks)." }),
	S3_ENDPOINT: optional({ description: "The bucket for account content only (avatars, org images). Workspace buckets are configured in /admin/storage.", set: true }),
	S3_REGION: text("auto", { description: "The account-content bucket's region.", set: true }),
	S3_BUCKET: optional({ description: "The account-content bucket's name.", set: true }),
	S3_ACCESS_KEY_ID: optional({ description: "The account-content bucket's access key.", set: true }),
	S3_SECRET_ACCESS_KEY: optional({ description: "The account-content bucket's secret key.", set: true }),
	GITHUB_APP_ID: optional({ description: "The GitHub App (docs/github-app.md); without it people connect with personal tokens.", set: true }),
	GITHUB_APP_SLUG: optional({ description: "The GitHub App's slug.", set: true }),
	GITHUB_APP_PRIVATE_KEY: optional({ description: "The GitHub App's private key, on one line with \\n for newlines.", set: true }),
	GITHUB_APP_CLIENT_ID: optional({ description: "The GitHub App's client id.", set: true }),
	GITHUB_APP_CLIENT_SECRET: optional({ description: "The GitHub App's client secret.", set: true }),
	GITHUB_APP_WEBHOOK_SECRET: optional({ description: "The GitHub App's webhook secret.", set: true }),
	EDGE_TUNNEL_URL: optional({
		description: "Where customer runners open their tunnel to the public edge. Default: wss://edge.<edge domain>/__yard/tunnel, from the edge runner's domain.",
	}),
	RUNNER_DIST_DIR: optional({
		description: "Compiled runner archives served at /v1/runner/releases and by /install.sh (bun run build:runner output). Default: dist/runner at the repository root.",
		example: "./dist/runner",
		set: true,
	}),
	GITHUB_API_URL: text("https://api.github.com", { description: "GitHub's API (GitHub Enterprise: its own).", set: true }),
	GITHUB_WEB_URL: text("https://github.com", { description: "GitHub's web address (GitHub Enterprise: its own).", set: true }),
	MISTRAL_API_URL: text("https://api.mistral.ai", { description: "Where Mistral's API is (integrations: speech to text). Tests point it at a stand-in.", internal: true }),
	CLUSTER: z.enum(["off", "memory", "postgres"]).default("off").meta({
		description: "One API process (off), or several coordinated through Postgres (postgres; set INTERNAL_URL per process). memory: inside one process (tests). See docs/deploy.md.",
		set: true,
	}),
	INTERNAL_URL: optional({ description: "How the other API processes reach this one (http://10.0.0.5:8787). Required with CLUSTER.", example: "http://10.0.0.5:8787" }),
	CLUSTER_GROUP: text("default", { description: "CLUSTER=memory: processes with the same group talk to each other (tests run several stacks).", internal: true }),

	LAYOUT_V2_MOVE: z.enum(["off", "rehearse", "on"]).default("on").meta({
		description:
			"Moving project folders to the new layout (DM24): on (the default: an upgraded install moves by itself, each project rehearsed, backed up, then moved, a project at a time, as soon as its computer is connected), rehearse (each project's move is tried on a copy, the folder untouched), off (only when a project's owner asks).",
		set: true,
	}),
	AUTOMATIONS_ENGINE: z.enum(["off", "on"]).default("off").meta({
		description:
			"Dual run of automations (A55): off (actions, health-check flows and cron monitors run as before; an automation made from one runs on the merged engine only when someone starts it) or on (schedules, webhooks and events of those automations also run on the merged engine, beside the old rows, until cut-over).",
		set: true,
	}),
	BILLING_PROVIDER: z.enum(["none"]).default("none").meta({
		description: "Who takes payments for plans and Yard Cloud backup (plan O, O26). none: no billing on this server; every org keeps its plan, and Billing says it is not set up.",
	}),
	CUSTOMER_SECRETS_SEALED: bool(false, {
		description: "1 once every organization's secrets moved into its vault (decision 22): the master-key store then refuses customer secrets.",
	}),
	CHAT_TERMINAL_AGENTS: csv("", {
		description:
			"Comma-separated agents whose turns in a person's own chat start the chat's terminal session, so Open in terminal attaches to the session that does the work. None by default: turns run headless.",
	}),
	NEW_WORKSPACE_MODS: csv("", {
		description:
			"Comma-separated ids of By Yard add-ons (the Mods page lists them) a new workspace starts with on; every other one starts off there, unless the org turned it on or off for itself. None by default. `all` starts a new workspace with every add-on on. Workspaces made before keep their mods. Yard's own features are not mods: they are switched in Settings › Features.",
	}),
	YARD_ENABLE_FAKE_AGENT: bool(false, { description: "Test-only switch. Never set in production.", internal: true }),
	YARD_TEST_ENDPOINTS: bool(false, { description: "Test-only switch. Never set in production.", internal: true }),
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
