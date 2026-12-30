/** The `.flow` schema (A54) and the automation index's API shapes (DM20), from `@yard/shared/contract`. */
import { z } from "zod";
import { AutomationKind, FlowBundle, FlowTrigger, HealthStatus } from "../objects/flow.ts";

export * from "../objects/flow.ts";

/**
 * One automation as the list shows it. Until cut-over it is read from two places (DM20 dual read): the index
 * (`automation`) and, for what the migration job has not indexed yet, the action, health-check flow or cron monitor
 * itself (`indexed: false`, `id` then the legacy id).
 */
export const AutomationSummary = z
	.object({
		id: z.string(),
		indexed: z.boolean(),
		slug: z.string(),
		title: z.string(),
		kind: AutomationKind,
		enabled: z.boolean(),
		triggers: z.array(FlowTrigger),
		/** `.yard/automations/<slug>.flow`. */
		path: z.string(),
		bundleState: z.enum(["pending", "written", "failed"]).nullable(),
		legacy: z.object({ action: z.string().optional(), flow: z.string().optional(), cron: z.string().optional() }),
		health: HealthStatus.nullable(),
		nextRunAt: z.string().nullable(),
	})
	.meta({ id: "AutomationSummary" });
export type AutomationSummary = z.infer<typeof AutomationSummary>;

export const AutomationList = z.object({ automations: z.array(AutomationSummary) }).meta({ id: "AutomationList" });
export type AutomationList = z.infer<typeof AutomationList>;

export const AutomationDetail = AutomationSummary.extend({ flow: FlowBundle }).meta({ id: "AutomationDetail" });
export type AutomationDetail = z.infer<typeof AutomationDetail>;
