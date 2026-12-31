/**
 * Runner link methods that run checks and captures inside a box: a repository's tests, a mod's `http` step, monitor
 * flows, insight queries, the ports a box listens on, screenshots and recordings. Spread into `runnerMethods`.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";
import { RequestedBy } from "./control.ts";
import { SealedValue } from "./vault.ts";
import { Empty } from "./method-helpers.ts";
import { BoxRef, RootRef, TestsRunResult } from "./runner-refs.ts";
import { FlowRunResult, FlowStep, InsightResult, InsightSslMode } from "../contract/monitors.ts";
import { RUN_FORMATS } from "../tests/types.ts";
import { TestRun, TestRunDir } from "../contract/test-runs.ts";
import { BoxPort } from "../contract/previews.ts";

export const checkMethods = {
	/**
	 * Runs a repository's test commands and reads their output (`packages/shared/src/tests`). With `checkout`, in a
	 * scratch detached worktree of the workspace's clone (`root` is the `repo` root) at that sha, in the workspace's
	 * test box, optionally with a project branch merged in (`git merge --no-commit`); without, in the project's
	 * worktree (`root` is the `worktree` root) in the project's box. Since 0.18.0.
	 */
	"tests.run": defineMethod(
		z.object({
			root: RootRef,
			/** Who started the run (local control). */
			requestedBy: RequestedBy.optional(),
			setup: z.string().max(2000).nullable().optional(),
			commands: z
				.array(
					z.object({
						name: z.string(),
						run: z.string().max(2000),
						/** `progress` since 0.38.0. */
						format: z.enum(RUN_FORMATS),
						timeoutMin: z.number().int().min(1).max(120),
						/** Where in the checkout it runs, relative to its root (0.38.0); the root without. */
						dir: TestRunDir.optional(),
					}),
				)
				.min(1)
				.max(10),
			checkout: z.object({ sha: z.string().regex(/^[0-9a-f]{7,64}$/), mergeBranch: z.string().optional() }).optional(),
			/** With `checkout`: what its runs report as (`TestRun.origin`); `base` for `yard tests base`, `baseline` without. */
			origin: z.enum(["baseline", "base"]).optional(),
		}),
		TestsRunResult,
	),

	/**
	 * A mod's `http` step (plan 04), from this computer. `⟦yard-secret:NAME⟧` tokens in the URL, headers, body and auth
	 * are filled with the opened values just before the call; every hop (redirects too) must be a host in `allow`, or
	 * the call is refused with `blocked_host`. The answer comes back with each secret value masked. Since 0.58.0.
	 */
	"mods.http": defineMethod(
		z.object({
			workspaceId: z.string(),
			modId: z.string(),
			request: z.object({
				method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
				url: z.string().max(4000),
				headers: z.record(z.string(), z.string().max(8000)),
				body: z.string().max(1_000_000).nullable(),
				/** Built into `Authorization` here, after the secrets are in (a Basic header is encoded from them). */
				auth: z.union([z.object({ basic: z.object({ user: z.string().max(500), password: z.string().max(500) }) }), z.object({ bearer: z.string().max(500) })]).nullable(),
			}),
			/** Secret values sealed to the org vault: opened here, never written down. */
			sealedSecrets: z.record(z.string(), SealedValue),
			/** Values of secrets kept before the vault was sealed (still per call, never on disk). */
			plainSecrets: z.record(z.string(), z.string()),
			allow: z.array(z.string().max(300)).max(100),
			allowPrivate: z.boolean(),
			timeoutMs: z.number().int().min(1000).max(60_000),
			maxBytes: z.number().int().min(1).max(5_000_000),
		}),
		z.object({ status: z.number().int(), headers: z.record(z.string(), z.string()), body: z.string(), truncated: z.boolean(), ms: z.number().int() }),
	),
	/**
	 * Runs a flow (or one step of it, `only`) inside the workspace's box with `yard-check` (docs/monitors.md). The
	 * environment's values, secrets included, travel in these params only: never written to a file, and masked in
	 * the result and in logs. `allowPrivate` is false on official runners: private and metadata addresses are
	 * blocked. Emits `monitor.step` per finished step.
	 */
	"monitor.run": defineMethod(
		z.object({
			workspaceId: z.string(),
			runId: z.string(),
			steps: z.array(FlowStep).max(50),
			/** Index of the one step to test; earlier steps run first when `withPrevious`. */
			only: z.number().int().min(0).max(50).optional(),
			withPrevious: z.boolean().optional(),
			env: z.record(z.string(), z.string()),
			/**
			 * Secret values sealed to the org vault (decision 22): the runner opens them and adds them to `env`. Only sent
			 * to runners that report `capabilities.vault`.
			 */
			sealedEnv: z.record(z.string(), SealedValue).optional(),
			/** Names in `env` (or `sealedEnv`) whose values are secret. */
			secretNames: z.array(z.string()).max(500),
			allowPrivate: z.boolean(),
			/** A URL the box can reach when the network works (the API's health URL): failures are blamed on the runner when it cannot. */
			probeUrl: z.string().max(2000).optional(),
			timeoutMs: z.number().int().min(1000).max(15 * 60_000),
		}),
		FlowRunResult,
	),
	/**
	 * Talks to an insight source (a Postgres database) from inside the workspace's box: `introspect` lists its tables
	 * and columns, `query` runs one validated SELECT in a READ ONLY transaction with a statement timeout, then rolls
	 * back. The connection URL travels in these params only.
	 */
	"insight.query": defineMethod(
		z.object({
			workspaceId: z.string(),
			mode: z.enum(["introspect", "query"]),
			/** A runner older than the vault gets the URL itself; one with `capabilities.vault` gets `sealedUrl`. */
			url: z.string().max(2000).optional(),
			/** The connection URL sealed to the org vault (decision 22); the runner opens it. */
			sealedUrl: SealedValue.optional(),
			/**
			 * What the URL was said to point at when it was stored (`host`, `port`, `database`, shown in the app): the runner
			 * refuses a sealed URL that points elsewhere, so the label people see cannot lie about where queries go.
			 */
			display: z.object({ host: z.string().max(500), port: z.number().int().nullable(), database: z.string().max(500) }).optional(),
			sslMode: InsightSslMode,
			allowSelfSigned: z.boolean(),
			allowPrivate: z.boolean(),
			sql: z.string().max(20_000).optional(),
			maxRows: z.number().int().min(1).max(10_000).default(10_000),
			timeoutMs: z.number().int().min(1000).max(60_000).default(60_000),
		}),
		z.object({
			result: InsightResult.optional(),
			tables: z
				.array(z.object({ schema: z.string(), name: z.string(), columns: z.array(z.object({ name: z.string(), type: z.string(), nullable: z.boolean() })) }))
				.optional(),
		}),
	),

	/**
	 * Takes a screenshot inside a box: of a URL (headless Chromium), or of the
	 * box's virtual display. The PNG is written under `uploads/` of the
	 * workspace or container.
	 */
	/**
	 * The TCP ports something in a workspace's or project's box listens on (docs/previews.md), read inside the box.
	 * Empty when the box is not running; it is never started for this.
	 */
	"preview.ports": defineMethod(BoxRef, z.object({ running: z.boolean(), ports: z.array(BoxPort) })),
	"screen.capture": defineMethod(
		z.object({
			workspaceId: z.string(),
			container: z.string().optional(),
			mode: z.enum(["url", "screen"]),
			url: z.string().max(2000).optional(),
			width: z.number().int().min(200).max(3840).default(1440),
			height: z.number().int().min(200).max(2160).default(900),
			fullPage: z.boolean().default(false),
		}),
		z.object({
			/** Relative to the workspace or container directory. */
			path: z.string(),
			width: z.number().int(),
			height: z.number().int(),
			/** Problems noticed while capturing: a blank page, horizontal overflow, console errors. */
			warnings: z.array(z.string()),
		}),
	),
	/**
	 * Records a video inside a box (W13): a URL as it loads and runs (headless Chromium), or the box's virtual display,
	 * for `seconds`. The WebM is written where `screen.capture` writes pictures (a project's `.yard/screenshots/`, the
	 * workspace's `uploads/`), so the Outputs tab shows it.
	 */
	"screen.record": defineMethod(
		z.object({
			workspaceId: z.string(),
			container: z.string().optional(),
			mode: z.enum(["url", "screen"]),
			url: z.string().max(2000).optional(),
			width: z.number().int().min(200).max(3840).default(1280),
			height: z.number().int().min(200).max(2160).default(720),
			seconds: z.number().int().min(1).max(120).default(10),
		}),
		z.object({
			/** Relative to the workspace or container directory. */
			path: z.string(),
			width: z.number().int(),
			height: z.number().int(),
			seconds: z.number().int(),
			warnings: z.array(z.string()),
		}),
	),
} as const;
