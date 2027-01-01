import { z } from "zod";
import type { ProjectRunSettings } from "./run-settings.ts";

/**
 * The `[runs]` table of a project's `yard.toml` as written in the file (plan O, O29):
 *
 * ```toml
 * [runs]
 * default = "box-eu"     # a machine name, "own_machine" or "remote_box"
 * fallback = "local"     # when the default is unreachable: run here ("local") or fail ("none")
 * max_minutes = 60
 * [runs.tests]
 * on = "box-eu"
 * ```
 *
 * The runner parses it (`config/yard-toml.ts`); the API keeps the parsed copy (`ProjectRunSettings`).
 */
export const RunFallback = z.enum(["local", "none"]).meta({ id: "RunFallback" });
export type RunFallback = z.infer<typeof RunFallback>;

export const RunConfig = z
	.object({
		default: z.string().trim().min(1).max(100).optional(),
		fallback: RunFallback.optional(),
		max_minutes: z.number().int().min(1).max(24 * 60).optional(),
		tests: z.object({ on: z.string().trim().min(1).max(100).optional() }).strict().optional(),
	})
	.strict()
	.meta({ id: "RunConfig" });
export type RunConfig = z.infer<typeof RunConfig>;

/** How long `yard run --on` waits for a sleeping box before it falls back. */
export const RUN_WAKE_WAIT_MS = 5 * 60_000;

/** What `yard run --on` shows while it waits or gives up. */
export const RUN_WAIT_STATUS = { waiting: "Waiting for box", unreachable: "Box unreachable", overMinutes: "Over run-minutes" } as const;

/** The file's `[runs]` as the API's settings. `fallback = "local"` runs on the project's own machine; `none` sets none. */
export function runConfigToSettings(c: RunConfig): ProjectRunSettings {
	const out: ProjectRunSettings = {};
	if (c.default) out.default = c.default;
	if (c.fallback === "local") out.fallback = "own_machine";
	if (c.max_minutes) out.maxMinutes = c.max_minutes;
	if (c.tests?.on) out.tests = { on: c.tests.on };
	return out;
}
