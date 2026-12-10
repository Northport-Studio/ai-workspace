import { z } from "zod";

/**
 * Connecting a machine without a token to copy (docs/runner.md → Connect). The machine (`yard server connect`, Yard for
 * desktop) starts a connection and shows a code and a link; the person opens the link where they are signed in, sees
 * the machine, and chooses what it may do: use Yard from its terminal (always, for `connect`), and, if they want, run
 * workspaces as a runner: their own (personal) or of organizations they administer, allowed in workspaces they pick.
 * The machine, polling with its device token, receives the CLI key and one setup token per runner, exactly once.
 *
 * `setup` and `add` are what older `yard server connect` binaries ask for: runners only, no CLI key.
 */

export const RunnerConnectPurpose = z.enum(["setup", "add", "connect"]).meta({ id: "RunnerConnectPurpose" });

/** What the machine says about itself: shown on the confirmation page, never trusted for anything else. */
export const RunnerConnectMachine = z
	.object({
		hostname: z.string().trim().min(1).max(120),
		os: z.enum(["linux", "darwin", "win32"]),
		arch: z.string().trim().max(20).default(""),
		/** How workspaces run there: in containers, or directly as the person's account. */
		mode: z.enum(["docker", "direct"]),
		cpus: z.number().int().min(0).max(4096).default(0),
		memBytes: z.number().min(0).max(1e15).default(0),
		version: z.string().trim().max(40).default(""),
	})
	.meta({ id: "RunnerConnectMachine" });
export type RunnerConnectMachine = z.infer<typeof RunnerConnectMachine>;

export const RunnerConnectStartBody = z
	.object({
		machine: RunnerConnectMachine,
		/** `setup`: a new runner on this machine; `add`: more organizations for the runner already there (no personal choice). */
		purpose: RunnerConnectPurpose.default("setup"),
	})
	.meta({ id: "RunnerConnectStartBody" });

export const RunnerConnectStart = z
	.object({
		/** `XXXX-XXXX`, shown on the machine and on the confirmation page. */
		code: z.string(),
		/** Kept by the machine to poll with. */
		deviceToken: z.string(),
		verifyUrl: z.string(),
		/** Seconds between polls. */
		interval: z.number().int(),
		expiresAt: z.string(),
	})
	.meta({ id: "RunnerConnectStart" });

/** One runner the machine now is: personal (`orgId` null) or an organization's. */
export const RunnerConnectRegistration = z
	.object({
		runnerId: z.string(),
		name: z.string(),
		scope: z.enum(["personal", "org"]),
		orgId: z.string().nullable(),
		orgSlug: z.string().nullable(),
		orgName: z.string().nullable(),
		/** The setup token: connects once and is exchanged for the runner token. */
		token: z.string(),
	})
	.meta({ id: "RunnerConnectRegistration" });
export type RunnerConnectRegistration = z.infer<typeof RunnerConnectRegistration>;

export const RunnerConnectStatus = z.enum(["pending", "approved", "denied", "expired"]).meta({ id: "RunnerConnectStatus" });

export const RunnerConnectPoll = z
	.object({
		status: RunnerConnectStatus,
		/** Only in the first answer after approval. */
		registrations: z.array(RunnerConnectRegistration).optional(),
		/** `connect`: the personal API key for the CLI, in the first answer after approval. */
		key: z.string().optional(),
		keyId: z.string().optional(),
	})
	.meta({ id: "RunnerConnectPoll" });

/** A pending connection as the confirmation page shows it, with the choices the signed-in person has. */
export const RunnerConnectRequest = z
	.object({
		code: z.string(),
		status: RunnerConnectStatus,
		purpose: RunnerConnectPurpose,
		machine: RunnerConnectMachine,
		/** Organizations the person is in; `canShare`: an owner or admin, who may make the machine the organization's runner. */
		orgs: z.array(z.object({ id: z.string(), slug: z.string(), name: z.string(), role: z.string(), canShare: z.boolean() })),
		/** Workspaces the person may edit, to allow the runner in. */
		workspaces: z.array(z.object({ id: z.string(), slug: z.string(), name: z.string(), orgId: z.string() })),
		/** The Yard the machine connects to (this API's public address), shown so a self-hosted one is never a surprise. */
		server: z.string(),
		expiresAt: z.string(),
	})
	.meta({ id: "RunnerConnectRequest" });

export const RunnerConnectApproveBody = z
	.object({
		/** `connect`: whether the machine also runs workspaces. Off: the CLI only. Older purposes always make runners. */
		runner: z.boolean().default(true),
		/** A personal runner: only the person's own workspaces, in any organization. Ignored for `add`. */
		personal: z.boolean().default(true),
		/** Organizations the machine serves as their runner (the person must be an owner or admin of each). */
		orgIds: z.array(z.string().max(64)).max(20).default([]),
		/** Workspaces that allow the new runner for remote runs (the person must be able to edit each). */
		workspaceIds: z.array(z.string().max(64)).max(50).default([]),
	})
	.refine((b) => !b.runner || b.personal || b.orgIds.length > 0, "Pick at least one: just you, or an organization.")
	.meta({ id: "RunnerConnectApproveBody" });
