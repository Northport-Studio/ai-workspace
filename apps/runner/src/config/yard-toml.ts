/**
 * A project's `yard.toml` (plan O, O29): the `[runs]` table, where its runs go.
 *
 * ```toml
 * [runs]
 * default = "box-eu"     # a machine name, "own_machine" or "remote_box"
 * fallback = "local"     # when it is unreachable: run here ("local") or fail ("none")
 * max_minutes = 60
 * [runs.tests]
 * on = "box-eu"
 * ```
 *
 * The runner reads the file (the API never reads project files) and keeps the parsed copy on the project.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RunConfig } from "@yard/shared/contract";

export const YARD_TOML = "yard.toml";

export type YardTomlResult = { ok: true; runs: RunConfig | null } | { ok: false; error: string };

/** Parses the text of a `yard.toml`: its `[runs]`, null when it has none. Other tables are not this file's business. */
export function parseYardToml(text: string): YardTomlResult {
	let doc: unknown;
	try {
		doc = Bun.TOML.parse(text);
	} catch (err) {
		return { ok: false, error: `yard.toml is not valid TOML: ${err instanceof Error ? err.message : String(err)}` };
	}
	const runs = (doc as { runs?: unknown } | null)?.runs;
	if (runs === undefined) return { ok: true, runs: null };
	const parsed = RunConfig.safeParse(runs);
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		return { ok: false, error: `yard.toml [runs]${issue?.path.length ? `.${issue.path.join(".")}` : ""}: ${issue?.message ?? "not valid"}` };
	}
	return { ok: true, runs: parsed.data };
}

/** The `[runs]` of the `yard.toml` in `dir`; null when there is no file or no table. */
export function loadRunConfig(dir: string): YardTomlResult {
	let text: string;
	try {
		text = readFileSync(join(dir, YARD_TOML), "utf8");
	} catch {
		return { ok: true, runs: null };
	}
	return parseYardToml(text);
}
