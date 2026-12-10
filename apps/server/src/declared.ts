/**
 * What the machine's owner says about it, over what the runner detects: `yard server config set gpu|display`, or
 * RUNNER_GPU / RUNNER_DISPLAY in its environment (which win). For a machine whose GPU or desktop session detection
 * misses (docs/runner.md, GPU and desktop machines). Only someone who can change the runner's own settings on the
 * machine can set it; Yard shows the value as set by hand (`capabilities.declared`).
 */
export interface DeclaredCapabilities {
	/** `auto`: detect; `off`: report none; anything else: the GPU's name, reported as it is (direct mode only). */
	gpu: string;
	/** `auto`: detect; `on`/`off`: report a desktop session, or none. */
	display: "auto" | "on" | "off";
}

export const DECLARED_AUTO: DeclaredCapabilities = { gpu: "auto", display: "auto" };

/** A `display` value as typed: on/1/true, off/0/false, anything else `auto`. */
export function parseDisplay(value: string | undefined): DeclaredCapabilities["display"] {
	const v = (value ?? "").trim().toLowerCase();
	if (v === "on" || v === "1" || v === "true") return "on";
	if (v === "off" || v === "0" || v === "false") return "off";
	return "auto";
}

/** A `gpu` value as typed: `auto` and `off` in any case, else the name (at most 200 characters). Empty is `auto`. */
export function parseGpu(value: string | undefined): string {
	const v = (value ?? "").trim().slice(0, 200);
	if (!v || v.toLowerCase() === "auto") return "auto";
	return v.toLowerCase() === "off" ? "off" : v;
}

/** The environment first, then what is saved. */
export function declaredCapabilities(env: Record<string, string | undefined>, saved: { gpu?: string; display?: string } | null | undefined): DeclaredCapabilities {
	return { gpu: parseGpu(env.RUNNER_GPU || saved?.gpu), display: parseDisplay(env.RUNNER_DISPLAY || saved?.display) };
}
