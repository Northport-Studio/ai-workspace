/**
 * Link methods for actions (docs/public/features/actions.md), runner 0.52.0+. The API orchestrates a run step by
 * step; the runner keeps the files (`actions/`, the run folders) and runs every command in the workspace's box.
 */
import { z } from "zod";
import { ActionFileWrite, ActionOutputFile, ActionStepEvent, ActionWait } from "../contract/actions.ts";
import { defineMethod } from "./link.ts";
import { SealedValue } from "./vault.ts";

/** The first runner version with the `actions.*` methods. */
export const ACTIONS_RUNNER_VERSION = "0.52.0";

const Author = z.object({ name: z.string().max(100), email: z.string().max(200) });

export const ActionGitOp = z.discriminatedUnion("op", [
	z.object({ op: z.literal("head"), branch: z.string().max(200) }),
	z.object({ op: z.literal("list"), ref: z.string().max(200), slug: z.string().max(64) }),
	z.object({ op: z.literal("read"), ref: z.string().max(200), slug: z.string().max(64), path: z.string().max(300) }),
	z.object({ op: z.literal("diff"), base: z.string().max(200).nullable(), head: z.string().max(200), slug: z.string().max(64) }),
	/** Commits the action's folder on `branch`: from `from` (a folder in the workspace home an agent edited) or `base` + `writes`. */
	z.object({
		op: z.literal("snapshot"),
		slug: z.string().max(64),
		branch: z.string().max(200),
		base: z.string().max(200).nullable(),
		from: z.string().max(1000).optional(),
		writes: z.array(ActionFileWrite).max(50).optional(),
		message: z.string().max(500),
		author: Author,
	}),
	/** The folder at `ref` replaces the action's folder on the actions branch, as one commit. */
	z.object({ op: z.literal("apply"), slug: z.string().max(64), ref: z.string().max(200), message: z.string().max(500), author: Author }),
	z.object({ op: z.literal("checkout"), slug: z.string().max(64), ref: z.string().max(200), to: z.string().max(1000) }),
	/** `url` carries a short-lived token: it is masked in any error and never logged. */
	z.object({ op: z.literal("push"), url: z.string().max(2000), branch: z.string().max(200) }),
	z.object({ op: z.literal("fetch"), url: z.string().max(2000), branch: z.string().max(200) }),
]);
export type ActionGitOp = z.infer<typeof ActionGitOp>;

const FileChange = z.object({ path: z.string(), added: z.number().int(), removed: z.number().int() });

export const ActionGitResult = z.discriminatedUnion("op", [
	z.object({ op: z.literal("head"), sha: z.string().nullable() }),
	z.object({ op: z.literal("list"), files: z.array(z.object({ path: z.string(), size: z.number().int() })) }),
	z.object({ op: z.literal("read"), content: z.string().nullable() }),
	z.object({ op: z.literal("diff"), files: z.array(FileChange), patch: z.string() }),
	z.object({ op: z.literal("snapshot"), sha: z.string() }),
	z.object({ op: z.literal("apply"), sha: z.string() }),
	z.object({ op: z.literal("checkout"), path: z.string() }),
	z.object({ op: z.literal("push"), ok: z.boolean(), error: z.string().nullable() }),
	z.object({ op: z.literal("fetch"), sha: z.string().nullable(), error: z.string().nullable() }),
]);

export const actionMethods = {
	"actions.git": defineMethod(z.object({ workspaceId: z.string(), requestId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), mainBranch: z.string().max(100), op: ActionGitOp }), ActionGitResult),
	/** Makes a run's folder from a version, copies file inputs from the workspace home into it. */
	"actions.prepare": defineMethod(
		z.object({
			workspaceId: z.string(),
			runId: z.string(),
			slug: z.string().max(64),
			commitSha: z.string().max(64),
			inputs: z.record(z.string(), z.unknown()),
			/** Input name → paths relative to the workspace home (or absolute in the box). */
			files: z.record(z.string(), z.array(z.string().max(1000)).max(200)),
			fromRunId: z.string().optional(),
			/** Primary clones (`repos/<slug>`, fetched by the API just before) copied into the run at `ref`. */
			repos: z.array(z.object({ slug: z.string().max(100), ref: z.string().max(200) })).max(10).optional(),
		}),
		z.object({ dir: z.string(), files: z.record(z.string(), z.array(z.string())), repos: z.array(z.object({ slug: z.string(), ref: z.string(), sha: z.string() })).optional() }),
	),
	/** Runs one script step; resolves when it ends. Emits `action.output` for waits and events. */
	"actions.step": defineMethod(
		z.object({
			workspaceId: z.string(),
			runId: z.string(),
			slug: z.string().max(64),
			stepId: z.string().max(64),
			run: z.string().max(4000),
			env: z.record(z.string(), z.string()),
			sealedEnv: z.record(z.string(), SealedValue).optional(),
			secretNames: z.array(z.string()).max(100),
			wait: ActionWait.optional(),
			timeoutMs: z.number().int().min(1000).max(6 * 3_600_000),
		}),
		z.object({
			exitCode: z.number().int(),
			durationMs: z.number().int(),
			log: z.string(),
			truncated: z.boolean(),
			events: z.array(ActionStepEvent),
			summary: z.string().nullable(),
			error: z.string().nullable(),
		}),
	),
	"actions.outputs": defineMethod(z.object({ workspaceId: z.string(), patterns: z.array(z.string().max(500)).max(50) }), z.object({ files: z.array(ActionOutputFile) })),
	"actions.cancel": defineMethod(z.object({ workspaceId: z.string(), runId: z.string() }), z.object({ killed: z.number().int() })),
	"actions.sweep": defineMethod(
		z.object({ workspaceId: z.string(), olderThanDays: z.number().min(0).max(3650), clearState: z.object({ slug: z.string(), stepId: z.string() }).optional() }),
		z.object({ removed: z.number().int() }),
	),
	"actions.tool": defineMethod(z.object({ workspaceId: z.string(), name: z.string().max(64), script: z.string().max(64 * 1024) }), z.object({ ok: z.boolean(), log: z.string() })),
	"actions.folders": defineMethod(z.object({ workspaceId: z.string(), paths: z.array(z.string().max(300)).max(100) }), z.object({ sizes: z.record(z.string(), z.number()) })),
};

export const actionEvents = {
	/** A running step started or stopped waiting for a person, or added a line to its card. */
	"action.output": z.object({ workspaceId: z.string(), runId: z.string(), stepId: z.string(), waiting: z.boolean(), label: z.string().nullable(), event: ActionStepEvent.nullable() }),
};
