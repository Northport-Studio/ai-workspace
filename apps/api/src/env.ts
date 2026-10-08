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
	PORT: z.coerce.number().int().default(8787),
	PUBLIC_API_URL: z.string().default("http://localhost:8787"),
	PUBLIC_WEB_URL: z.string().default("http://localhost:5173"),
	WEB_ORIGINS: csv("http://localhost:5173"),
	DATABASE_URL: optional,
	MASTER_KEY_PATH: z.string().default("./.data/master.key"),
	/** The master key itself, base64 (32 bytes). For hosts with no persistent disk; wins over MASTER_KEY_PATH. */
	MASTER_KEY: optional,
	COOKIE_DOMAIN: optional,
	/** Set when the API sits behind a reverse proxy that sets X-Forwarded-For. */
	TRUST_PROXY: bool(false),
	/**
	 * `1`: on a local instance (PUBLIC_WEB_URL is localhost), the first signed-in person to press "Become admin" at
	 * /admin is the admin, without the console code. `force`: anywhere. For development and trusted networks only.
	 */
	IGNORE_INITIAL_ADMIN: optional,
	/**
	 * Whether new accounts wait for an instance admin's approval (early access) until an admin changes it on
	 * /admin/system, which then wins. Unset: on in production, so a deployed instance starts in early access; off in
	 * development and the tests, which keep open signup.
	 */
	SIGNUP_REQUIRES_APPROVAL: z
		.string()
		.optional()
		.transform((v) => (v == null || v === "" ? undefined : v === "1" || v.toLowerCase() === "true")),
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
	/** Test-only switches. Never set in production. */
	YARD_ENABLE_FAKE_AGENT: bool(false),
	YARD_TEST_ENDPOINTS: bool(false),
});

export type Env = Omit<z.infer<typeof EnvSchema>, "SIGNUP_REQUIRES_APPROVAL"> & { SIGNUP_REQUIRES_APPROVAL: boolean };

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
	const parsed = EnvSchema.parse(source);
	const env = { ...parsed, SIGNUP_REQUIRES_APPROVAL: parsed.SIGNUP_REQUIRES_APPROVAL ?? parsed.NODE_ENV === "production" };
	if (env.NODE_ENV === "production") {
		if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required in production");
		if (env.YARD_ENABLE_FAKE_AGENT || env.YARD_TEST_ENDPOINTS) {
			throw new Error("test-only switches are set in production");
		}
	}
	return env;
}

export const isProduction = (env: Env) => env.NODE_ENV === "production";
