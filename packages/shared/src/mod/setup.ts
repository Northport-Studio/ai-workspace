/**
 * The field and mapping steps of a mod's setup page: what an answer must hold, and whether a step is answered. The API
 * checks an answer with it before it keeps it; the web app reads `answered` for the page's progress.
 */
import type { ModSetupAnswer, ModSetupStep } from "../contract/mod.ts";

type AnswerStep = Extract<ModSetupStep, { type: "field" | "mapping" }>;

export const isAnswerStep = (step: ModSetupStep): step is AnswerStep => step.type === "field" || step.type === "mapping";

/** The answer as it will be kept (trimmed, empty values left out), or why it cannot be. */
export function checkSetupAnswer(step: AnswerStep, value: ModSetupAnswer): { value: ModSetupAnswer } | { error: string } {
	const out: ModSetupAnswer = {};
	for (const [k, v] of Object.entries(value)) {
		const text = v.trim();
		if (text) out[k.trim()] = text;
	}
	if (step.type === "field") {
		const names = new Set(step.inputs.map((i) => i.name));
		const unknown = Object.keys(out).find((k) => !names.has(k));
		if (unknown) return { error: `${unknown} is not one of this step's boxes` };
		const missing = step.inputs.find((i) => i.required && !out[i.name]);
		if (missing) return { error: `${missing.label} is needed` };
		return { value: out };
	}
	const allowed = new Set(step.to.options);
	const wrong = Object.entries(out).find(([, to]) => !allowed.has(to));
	if (wrong) return { error: `${wrong[1]} is not one of ${step.to.label}: ${step.to.options.join(", ")}` };
	if (!Object.keys(out).length) return { error: "Map at least one value" };
	return { value: out };
}

/** Whether a field or mapping step has a kept answer that still holds (every required box filled). */
export function answered(step: AnswerStep, answer: ModSetupAnswer | undefined): boolean {
	if (!answer) return false;
	if (step.type === "field") return step.inputs.every((i) => !i.required || !!answer[i.name]?.trim());
	return Object.keys(answer).length > 0;
}

/** A mapping's rows: the step's own `from` values, then any the admin added, each with what it maps to ("" when not yet). */
export function mappingRows(step: Extract<ModSetupStep, { type: "mapping" }>, answer: ModSetupAnswer | undefined): { from: string; to: string }[] {
	const keys = [...step.from.options, ...Object.keys(answer ?? {}).filter((k) => !step.from.options.includes(k))];
	return keys.map((from) => ({ from, to: answer?.[from] ?? "" }));
}
