import { RequestError } from "@yard/shared";

/**
 * GitHub's rate limits, per token, in memory. GitHub asks integrations not to call again while they are limited
 * ("may result in the banning of your integration"), so a limited token fails here at once until its reset, and every
 * answer's `x-ratelimit-*` headers are kept to see the limit coming.
 * https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
 */

export type RateLimitKind = "primary" | "secondary";

/** GitHub said "rate limited" (or the token is still within a limit it gave). Waiting until `resetAt` is the answer, not failing. */
export class GithubRateLimitError extends RequestError {
	constructor(
		/** When calls with the token may start again, epoch ms. */
		public readonly resetAt: number,
		public readonly kind: RateLimitKind,
		message: string,
	) {
		super(429, "github_rate_limited", message);
	}
}

/** With neither `x-ratelimit-reset` nor `retry-after`, GitHub asks for at least a minute, then exponential backoff. */
const SECONDARY_FIRST_MS = 60_000;
const SECONDARY_MAX_MS = 15 * 60_000;
const SECONDARY_WINDOW_MS = 60 * 60_000;

interface TokenState {
	/** Calls fail locally until then (epoch ms). */
	limitedUntil: number;
	kind: RateLimitKind;
	message: string;
	/** The last `x-ratelimit-remaining` / `-reset` of the core resource. */
	remaining: number | null;
	resetAt: number | null;
	/** Secondary limits without a wait given, for the doubling backoff: how many within the hour, and the last. */
	secondary: number;
	secondaryAt: number;
	/** The token's calls run one after another: the tail of the chain. */
	tail: Promise<unknown>;
}

const tokens = new Map<string, TokenState>();

function stateOf(token: string): TokenState {
	let s = tokens.get(token);
	if (!s) {
		s = { limitedUntil: 0, kind: "primary", message: "", remaining: null, resetAt: null, secondary: 0, secondaryAt: 0, tail: Promise.resolve() };
		tokens.set(token, s);
	}
	return s;
}

const number = (value: string | null): number | null => {
	if (value === null || value.trim() === "") return null;
	const n = Number(value);
	return Number.isFinite(n) ? n : null;
};

/** Throws when the token is within a limit GitHub gave: no call reaches GitHub until the reset. */
export function assertNotLimited(token: string | undefined, now = Date.now()): void {
	if (!token) return;
	const s = tokens.get(token);
	if (s && s.limitedUntil > now) throw new GithubRateLimitError(s.limitedUntil, s.kind, s.message);
}

/** Keeps the remaining budget GitHub reports on every answer (only the `core` REST budget counts). */
export function noteHeaders(token: string | undefined, headers: Headers): void {
	if (!token) return;
	const resource = headers.get("x-ratelimit-resource");
	if (resource && resource !== "core") return;
	const remaining = number(headers.get("x-ratelimit-remaining"));
	const reset = number(headers.get("x-ratelimit-reset"));
	if (remaining === null || reset === null) return;
	const s = stateOf(token);
	s.remaining = remaining;
	s.resetAt = reset * 1000;
}

/**
 * Whether an error answer is GitHub's rate limit, and until when to wait: `x-ratelimit-remaining: 0` is the primary
 * limit (until `x-ratelimit-reset`); otherwise `retry-after` seconds; otherwise a secondary limit with no wait given,
 * 60 s doubled for each further one on the token within the hour, at most 15 minutes. Remembered for the token.
 */
export function rateLimitOf(token: string | undefined, status: number, headers: Headers, message: string, now = Date.now()): GithubRateLimitError | null {
	if (status !== 403 && status !== 429) return null;
	const remaining = number(headers.get("x-ratelimit-remaining"));
	const reset = number(headers.get("x-ratelimit-reset"));
	const retryAfter = number(headers.get("retry-after"));
	const said = /rate limit/i.test(message);
	let error: GithubRateLimitError;
	if (remaining === 0) {
		const until = reset !== null ? Math.max(reset * 1000, now + 1_000) : retryAfter !== null ? now + retryAfter * 1000 : now + SECONDARY_FIRST_MS;
		error = new GithubRateLimitError(until, "primary", message);
	} else if (retryAfter !== null) {
		error = new GithubRateLimitError(now + Math.max(retryAfter, 1) * 1000, "secondary", message);
	} else if (said || status === 429) {
		const s = token ? stateOf(token) : null;
		const count = s && now - s.secondaryAt < SECONDARY_WINDOW_MS ? s.secondary + 1 : 1;
		if (s) {
			s.secondary = count;
			s.secondaryAt = now;
		}
		error = new GithubRateLimitError(now + Math.min(SECONDARY_FIRST_MS * 2 ** (count - 1), SECONDARY_MAX_MS), "secondary", message);
	} else return null;
	if (token) {
		const s = stateOf(token);
		s.limitedUntil = Math.max(s.limitedUntil, error.resetAt);
		s.kind = error.kind;
		s.message = message;
		if (error.kind === "primary") {
			s.remaining = 0;
			s.resetAt = error.resetAt;
		}
	}
	return error;
}

/** What GitHub last said is left of the token's hourly budget, while that hour lasts. */
export function budgetOf(token: string, now = Date.now()): { remaining: number; resetAt: number } | null {
	const s = tokens.get(token);
	if (!s || s.remaining === null || s.resetAt === null || s.resetAt <= now) return null;
	return { remaining: s.remaining, resetAt: s.resetAt };
}

/** Runs the token's GitHub calls one after another, never in parallel: far below GitHub's concurrency and per-minute limits. */
export function serially<T>(token: string | undefined, call: () => Promise<T>): Promise<T> {
	if (!token) return call();
	const s = stateOf(token);
	const run = s.tail.then(call, call);
	s.tail = run.catch(() => {});
	return run;
}

/** Forgets every token (tests). */
export function resetRateLimits(): void {
	tokens.clear();
}
