/**
 * `.flow` bundles on the runner link (DM20, A54): the API indexes what were actions, health-check flows and cron
 * monitors and asks the runner to write each as `.yard/automations/<slug>.flow/` (`flow.yaml`, `scripts/` copied from
 * the action's folder in `actions/`, `.meta/state.json`). The runner owns the files; it never overwrites a bundle that
 * has a `flow.yaml` already (someone may have edited it), and writes nothing on a layout v1 home.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";

export const FLOW_WRITE_MAX = 200;

const Slug = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);

export const FlowBundleWrite = z.object({
	slug: Slug,
	/** `flow.yaml` as text (`yard/flow@1`); names secrets and `lgn_…` logins, never their values. */
	flowYaml: z.string().min(1).max(256 * 1024),
	/** The action folder (`actions/<slug>/`) whose files become `scripts/` (all but `action.yaml`). */
	scriptsFrom: Slug.optional(),
	/** `.meta/state.json`: the index's state (object id, legacy ids, enabled), ids only. */
	state: z.record(z.string(), z.unknown()),
});
export type FlowBundleWrite = z.infer<typeof FlowBundleWrite>;

export const FlowBundleWriteResult = z.object({
	slug: Slug,
	/** `written`; `exists` (it had a `flow.yaml`: left as it is); `skipped` (a v1 home); `failed` with `error`. */
	state: z.enum(["written", "exists", "skipped", "failed"]),
	scripts: z.number().int(),
	error: z.string().optional(),
});
export type FlowBundleWriteResult = z.infer<typeof FlowBundleWriteResult>;

export const automationMethods = {
	"automations.writeBundles": defineMethod(
		z.object({ workspaceId: z.string().min(1).max(64), bundles: z.array(FlowBundleWrite).max(FLOW_WRITE_MAX) }),
		z.object({ results: z.array(FlowBundleWriteResult) }),
	),
} as const;
