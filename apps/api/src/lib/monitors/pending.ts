import type { FlowStep } from "@yard/shared/contract";

/**
 * What a draft monitor still needs from a person before it can be turned on ("Needs you"). A flow needs every
 * `{{env.X}}` its steps use to have a value in its environment; an environment needs a value for each of its
 * variables. Only names and whether a value exists are looked at: a secret is never read here, and never guessed.
 */

/** A variable as far as this cares: its name and whether it has a value. */
export interface KnownVar {
	name: string;
	set: boolean;
}

const TEMPLATE = /\{\{([^}]+)\}\}/g;
const ENV_NAME = /^env\.([A-Za-z_][A-Za-z0-9_]*)$/;

/** The `X` of every `{{env.X}}` in a text, in the order they first appear. */
export function envNamesIn(text: unknown): string[] {
	if (typeof text !== "string" || !text.includes("{{")) return [];
	const out: string[] = [];
	for (const match of text.matchAll(TEMPLATE)) {
		const name = match[1]!.trim().match(ENV_NAME)?.[1];
		if (name && !out.includes(name)) out.push(name);
	}
	return out;
}

/** Every text of a step the engine resolves templates in (`packages/monitors`: step-engine, assertions, condition). */
function templatedTexts(step: FlowStep): unknown[] {
	const texts: unknown[] = [step.url, step.body, step.runIf, ...Object.values(step.headers ?? {}), ...(step.logs ?? []), ...(step.captures ?? []).map((c) => c.path)];
	for (const a of step.assertions ?? []) {
		if (a.type === "condition") texts.push(a.left, a.right);
		if (a.type === "field_equals") texts.push(a.expected);
	}
	return texts;
}

/** The environment variables a flow's steps use, in the order they first appear. */
export function flowEnvNames(steps: readonly FlowStep[]): string[] {
	const out: string[] = [];
	for (const step of steps) for (const text of templatedTexts(step)) for (const name of envNamesIn(text)) if (!out.includes(name)) out.push(name);
	return out;
}

/** The variables a flow uses that its environment (`vars`; null: it has none) does not give a value. */
export function missingForFlow(steps: readonly FlowStep[], vars: readonly KnownVar[] | null): string[] {
	const set = new Set((vars ?? []).filter((v) => v.set).map((v) => v.name));
	return flowEnvNames(steps).filter((name) => !set.has(name));
}

/** An environment's variables without a value, by name. */
export function missingForEnvironment(vars: readonly KnownVar[]): string[] {
	return vars
		.filter((v) => !v.set)
		.map((v) => v.name)
		.sort((a, b) => a.localeCompare(b));
}

/** Whether a stored variable has a value, without reading a secret: a secret is set unless it was made empty. */
export const varIsSet = (v: { secret: boolean; value: string | null; empty: boolean }): boolean => !v.empty && (v.secret || (v.value !== null && v.value !== ""));

/** "Give HOST and TOKEN a value first." */
export function missingSentence(missing: readonly string[]): string {
	const names = missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}` : (missing[0] ?? "");
	return `${names} ${missing.length === 1 ? "has" : "have"} no value yet.`;
}
