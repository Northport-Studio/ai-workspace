/**
 * How big context is, before it is sent: a token estimate per thing and the model's budget to hold it against. The
 * estimate is rough on purpose (about four characters a token, the rule of thumb for English and code); the CLI's
 * own count after a turn (`contextTokens`) is the real one. `POST /v1/workspaces/{ws}/context/preview` uses it, and
 * the composer's chips and budget bar show what it answers.
 */

/** Characters per token, roughly, for prose and code. */
export const CHARS_PER_TOKEN = 4;

/** Tokens in a text, or in a file of `bytes` bytes. */
export function estimateTokens(chars: number): number {
	return chars > 0 ? Math.ceil(chars / CHARS_PER_TOKEN) : 0;
}

/** What a turn's context is held against when the model is not known: the common window of today's coding models. */
export const DEFAULT_CONTEXT_BUDGET = 200_000;

/** Context windows by provider and model, as the providers publish them; a model not listed takes its provider's. */
const WINDOWS: Record<string, { default: number; models?: Record<string, number> }> = {
	claude: { default: 200_000 },
	codex: { default: 272_000 },
	cursor: { default: 200_000 },
	fake: { default: 200_000 },
};

/** The token budget of a turn on `provider`'s `model`: its context window, or the default when it is not known. */
export function contextBudget(provider?: string | null, model?: string | null): number {
	const known = provider ? WINDOWS[provider] : undefined;
	if (!known) return DEFAULT_CONTEXT_BUDGET;
	return (model ? known.models?.[model] : undefined) ?? known.default;
}

/** A token count as a chip says it: "850", "3.2k", "48k", "1.2M". */
export function formatTokens(tokens: number): string {
	if (tokens < 1000) return String(Math.max(0, Math.round(tokens)));
	if (tokens < 10_000) return `${(tokens / 1000).toFixed(1).replace(/\.0$/, "")}k`;
	if (tokens < 1_000_000) return `${Math.round(tokens / 1000)}k`;
	return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

/** Near the limit from this share of the budget on: the bar turns to the warning tone. */
export const BUDGET_NEAR = 0.8;

/** Where `used` stands against `budget`: well within, near the limit, or over it. */
export function budgetLevel(used: number, budget: number): "ok" | "near" | "over" {
	if (budget <= 0) return "ok";
	if (used > budget) return "over";
	return used >= budget * BUDGET_NEAR ? "near" : "ok";
}
