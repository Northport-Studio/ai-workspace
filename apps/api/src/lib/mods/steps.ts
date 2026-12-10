/**
 * A mod's `script` and `ai` steps (plan 16, mods step 3).
 *
 * `script` runs a Bun file from the mod's folder on the workspace's computer, in a fresh job of its box with none of
 * the workspace's files and no network unless the mod lists hosts (`mods.script`). Its `with` goes in as JSON on
 * stdin; what it prints is the step's result (JSON when it parses, else the text). 0 tokens. Only the command-line
 * tools the mod lists (`cli: stripe`) are on its PATH; running another fails with a line saying to list it.
 *
 * `ai` is one turn of the running person's own agent with no tools (`askOnce`, the workspace's AI layer). The prompt
 * is bound from the run's scope (never its secrets); with `schema` the answer is asked for, parsed and checked as a
 * JSON object. Its input and output tokens are counted on the run.
 */
import { compareVersions, RequestError } from "@yard/shared";
import type { ModStep } from "@yard/shared/contract";
import { cliNeeds, secretsIn } from "@yard/shared/mod";
import { MODS_CLI_RUNNER_VERSION, MODS_EGRESS_RUNNER_VERSION, MODS_STEP3_RUNNER_VERSION } from "@yard/shared/protocol";
import { bindArgs, bindValue, type Scope } from "@yard/shared/view";
import type { AppDeps } from "../../deps.ts";
import { askOnce, firstJsonObject } from "../one-shot.ts";
import type { ModEntry, ModPlace } from "./catalog.ts";
import { gatherSecrets, HttpStepError, modHosts, modsRunner, secretScope } from "./outside.ts";

export type ScriptStep = Extract<ModStep, { type: "script" }>;
export type AiStep = Extract<ModStep, { type: "ai" }>;
export interface StepOutcome {
	out: unknown;
	note: string;
	tokens?: { input: number; output: number };
}

/** Files a script may import or read: code, data and text. */
const SCRIPT_FILE = /\.(m?[jt]sx?|cjs|json|txt|csv|ya?ml|md)$/;
const MAX_OUTPUT = 1_000_000;

/** The command a script tried to run that is not on its PATH, from Bun's and the shell's own words. */
export function missingCli(stderr: string): string | null {
	const m = stderr.match(/Executable not found in \$PATH: "([^"]+)"|command not found: (\S+)|(?:^|\n)(?:\/bin\/sh: \d+: )?([\w.-]+): not found/);
	return m ? (m[1] ?? m[2] ?? m[3] ?? null) : null;
}

const parseOutput = (text: string): unknown => {
	const trimmed = text.trim();
	if (!trimmed) return null;
	try {
		return JSON.parse(trimmed);
	} catch {
		return trimmed;
	}
};

export async function runScriptStep(deps: Pick<AppDeps, "db" | "links" | "sealed" | "secrets" | "vaults" | "env">, place: ModPlace, by: string, entry: ModEntry, step: ScriptStep, scope: Scope): Promise<StepOutcome> {
	const manifest = entry.checked.manifest!;
	const input = JSON.stringify(bindArgs(step.with ?? {}, secretScope(manifest, scope)));
	if (input.length > MAX_OUTPUT) throw new HttpStepError("The script's input is over 1 MB", null);
	const allow = await modHosts(deps.db, place, entry);
	const network = allow.length > 0;
	const clis = cliNeeds(manifest.needs);
	const target = await modsRunner(deps, place.workspaceId).catch((err: unknown) => {
		const message = err instanceof Error ? err.message : String(err);
		throw new HttpStepError(message, `${step.run} · computer offline`);
	});
	const version = deps.links.version(target.runnerId);
	const outdated = `Update the workspace's computer (${MODS_STEP3_RUNNER_VERSION} or newer) to run script steps`;
	if (version && compareVersions(version, MODS_STEP3_RUNNER_VERSION) < 0) throw new HttpStepError(outdated, `${step.run} · computer too old`);
	// An older computer gives a script with network access the box's whole network; a newer one only the listed hosts.
	if (network && (!version || compareVersions(version, MODS_EGRESS_RUNNER_VERSION) < 0)) throw new HttpStepError(`Update the workspace's computer (${MODS_EGRESS_RUNNER_VERSION} or newer) to run a script step that uses the network: it keeps the script to the hosts the mod lists`, `${step.run} · computer too old for network`);
	// An older computer gives a script the box's whole PATH; a newer one only the tools the mod lists.
	if (clis.length && (!version || compareVersions(version, MODS_CLI_RUNNER_VERSION) < 0)) throw new HttpStepError(`Update the workspace's computer (${MODS_CLI_RUNNER_VERSION} or newer) to run a script step that uses a CLI: it keeps the script to the tools the mod lists`, `${step.run} · computer too old for cli`);
	const used = secretsIn(input);
	const { sealedSecrets, plainSecrets } = await gatherSecrets(deps, place, by, entry, used, (name, why) => new HttpStepError(why, `${step.run} · secret ${name} is not set`), target);
	const files = Object.fromEntries(Object.entries(entry.files).filter(([path]) => path === step.run || SCRIPT_FILE.test(path)));
	const timeoutMs = (step.timeout ?? 30) * 1000;
	let res: { code: number; stdout: string; stderr: string; truncated: boolean; timedOut: boolean; ms: number };
	try {
		res = await deps.links.call(target.runnerId, "mods.script", { workspaceId: place.workspaceId, modId: entry.id, files, run: step.run, input, sealedSecrets, plainSecrets, network, allow, allowPrivate: target.allowPrivate, clis, timeoutMs, maxBytes: MAX_OUTPUT }, { timeoutMs: timeoutMs + 30_000 });
	} catch (err) {
		if (err instanceof RequestError && err.code === "unknown_method") throw new HttpStepError(outdated, `${step.run} · computer too old`);
		const message = err instanceof Error ? err.message : String(err);
		throw new HttpStepError(message, `${step.run} · ${message}`);
	}
	const secretNote = used.length ? ` · secrets: ${used.join(", ")}` : "";
	if (res.timedOut) throw new HttpStepError(`${step.run} did not finish within ${timeoutMs / 1000} s`, `${step.run} → timed out after ${timeoutMs / 1000} s${secretNote}`);
	const lastErr = res.stderr.trim().split("\n").filter(Boolean).slice(-3).join(" / ").slice(0, 300);
	const notListed = res.code !== 0 ? missingCli(res.stderr) : null;
	if (notListed && !clis.includes(notListed)) throw new HttpStepError(`${step.run} ran ${notListed}, a CLI the mod does not list: add \`cli: ${notListed}\` under needs in mod.json`, `${step.run} → refused ${notListed} · not under needs (cli: …)${secretNote}`);
	if (res.code !== 0) throw new HttpStepError(`${step.run} exited with ${res.code}${lastErr ? `: ${lastErr}` : ""}`, `${step.run} → exit ${res.code}, ${res.ms} ms${lastErr ? ` · ${lastErr}` : ""}${secretNote}`);
	return { out: parseOutput(res.stdout), note: `${step.run} → exit 0, ${res.ms} ms${res.truncated ? ", output cut at 1 MB" : ""}${network ? "" : ", no network"}${secretNote}` };
}

/** What asks the model: `askOnce`, replaced in tests by a stub. */
export const modAi: { ask: typeof askOnce } = { ask: askOnce };

/** `{{ }}` in a prompt: text as it is, anything else as JSON. Secrets are not in its scope. */
export function bindPrompt(prompt: string, scope: Scope): string {
	return prompt.replace(/\{\{([^}]+)\}\}/g, (_, expr: string) => {
		const value = bindValue(`{{${expr}}}`, scope);
		if (value === undefined || value === null) return "";
		return typeof value === "string" ? value : JSON.stringify(value);
	});
}

/** Checks a parsed answer against the top of a JSON schema: an object, its required keys and their simple types. */
export function schemaProblem(value: unknown, schema: Record<string, unknown>): string | null {
	if (!value || typeof value !== "object" || Array.isArray(value)) return "the answer is not a JSON object";
	const obj = value as Record<string, unknown>;
	const required = Array.isArray(schema.required) ? schema.required.map(String) : [];
	for (const key of required) if (obj[key] === undefined) return `the answer has no "${key}"`;
	const props = (schema.properties ?? {}) as Record<string, { type?: unknown }>;
	for (const [key, def] of Object.entries(props)) {
		if (obj[key] === undefined || typeof def?.type !== "string") continue;
		const v = obj[key];
		const ok = { string: typeof v === "string", number: typeof v === "number", integer: Number.isInteger(v), boolean: typeof v === "boolean", array: Array.isArray(v), object: !!v && typeof v === "object" && !Array.isArray(v), null: v === null }[def.type];
		if (ok === false) return `"${key}" is not a ${def.type}`;
	}
	return null;
}

export async function runAiStep(deps: Pick<AppDeps, "db" | "links" | "agents">, place: ModPlace, by: string, step: AiStep, scope: Scope): Promise<StepOutcome> {
	if (by.startsWith("agent:") || by.startsWith("mod:")) throw new HttpStepError("An ai step runs on a person's own agent account: this run has no person", "no person to run it");
	const target = await modsRunner(deps, place.workspaceId).catch((err: unknown) => {
		const message = err instanceof Error ? err.message : String(err);
		throw new HttpStepError(message, "computer offline");
	});
	const { secrets: _secrets, ...open } = scope;
	let prompt = bindPrompt(step.prompt, open);
	if (step.schema) prompt += `\n\nAnswer with only a JSON object that matches this JSON schema, and nothing else:\n\`\`\`json\n${JSON.stringify(step.schema, null, 2)}\n\`\`\``;
	const timeoutMs = (step.timeout ?? 120) * 1000;
	let answer: Awaited<ReturnType<typeof askOnce>>;
	try {
		answer = await modAi.ask(deps, { runnerId: target.runnerId, workspaceId: place.workspaceId, userId: by, prompt, timeoutMs, ...(step.agent ? { choice: { model: step.agent } } : {}) });
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		throw new HttpStepError(message, `ai · ${message.slice(0, 200)}`);
	}
	const tokens = { input: answer.usage?.inputTokens ?? 0, output: answer.usage?.outputTokens ?? 0 };
	const note = `${answer.provider}${answer.model ? ` ${answer.model}` : ""} · ${tokens.input} in, ${tokens.output} out`;
	if (!step.schema) return { out: answer.text.trim(), note, tokens };
	const parsed = firstJsonObject(answer.text);
	const problem = schemaProblem(parsed, step.schema);
	if (problem) throw new AiStepError(`The agent's answer does not fit the schema: ${problem}`, `${note} · ${problem}`, tokens);
	return { out: parsed, note, tokens };
}

/** An ai step that spent tokens and still failed: the run counts them. */
export class AiStepError extends HttpStepError {
	constructor(
		message: string,
		note: string,
		readonly tokens: { input: number; output: number },
	) {
		super(message, note);
	}
}
