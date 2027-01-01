import { z } from "zod";

/**
 * Where a project's runs go: `own_machine` (the project's home machine), `remote_box` (a box of the org), or a machine
 * by name. The org's `run_default` is the first two only.
 */
export const RunTarget = z.union([z.enum(["own_machine", "remote_box"]), z.string().min(1).max(100)]).meta({ id: "RunTarget" });
export type RunTarget = z.infer<typeof RunTarget>;

/**
 * A project's `[runs]` table of `yard.toml` as the API keeps it (plan D, DM35): the runner parses the file (O29) and
 * this is the parsed copy, so the API never reads project files. Every field is optional: a missing one falls back to
 * the org's setting.
 */
export const ProjectRunSettings = z
	.object({
		/** `[runs] default`. */
		default: RunTarget.optional(),
		/** `[runs] fallback`: where a run goes when the default machine is offline (and, for a box, did not wake in 5 minutes). */
		fallback: RunTarget.optional(),
		/** `[runs] max_minutes`: a run longer than this is stopped ("Over run-minutes"). */
		maxMinutes: z.number().int().min(1).max(24 * 60).optional(),
		/** `[runs.tests] on`: where test runs go. */
		tests: z.object({ on: RunTarget.optional() }).optional(),
	})
	.meta({ id: "ProjectRunSettings" });
export type ProjectRunSettings = z.infer<typeof ProjectRunSettings>;
