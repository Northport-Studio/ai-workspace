import { RequestError } from "@yard/shared";
import type { Env } from "../../env.ts";
import { assertNotLimited, noteHeaders, rateLimitOf, serially } from "./rate-limit.ts";

;

export class GithubError extends RequestError {
	constructor(
		public readonly githubStatus: number,
		message: string,
		public readonly body: unknown = null,
	) {
		super(githubStatus === 401 ? 412 : githubStatus === 404 ? 404 : githubStatus === 403 ? 403 : 502, githubStatus === 401 ? "github_token_invalid" : "github_error", message);
	}
}

export interface GithubRequest {
	token?: string;
	/** `Bearer` for app JWTs and user tokens. */
	method?: string;
	body?: unknown;
	query?: Record<string, string | number | undefined>;
}

/**
 * Answers to GETs, by token and URL, with the `etag` GitHub gave them. The same GET asks again with `if-none-match`,
 * and GitHub's 304 for it does not count against the token's rate limit: polling a pull request, its checks or a
 * branch's pull requests costs nothing while they do not change. Least recently used first out.
 * https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests-if-appropriate
 */
const conditional = new Map<string, { etag: string; body: unknown }>();
const CONDITIONAL_MAX = 2000;
/** Larger answers are not kept: memory over a few calls. */
const CONDITIONAL_MAX_BYTES = 256 * 1024;

function remember(key: string, etag: string, body: unknown, size: number): void {
	conditional.delete(key);
	if (size > CONDITIONAL_MAX_BYTES) return;
	conditional.set(key, { etag, body });
	if (conditional.size > CONDITIONAL_MAX) conditional.delete(conditional.keys().next().value!);
}

/** Forgets every kept answer (tests). */
export function resetConditional(): void {
	conditional.clear();
}

/**
 * Minimal GitHub REST client. No SDK: every call is one `fetch`. A token's calls run one at a time, and none while
 * GitHub's rate limit for it holds: those fail at once with a `GithubRateLimitError`, as does a rate-limit answer.
 * A GET GitHub answered before is asked conditionally (see `conditional`).
 */
export function githubRest<T>(env: Env, path: string, request: GithubRequest = {}): Promise<T> {
	return serially(request.token, () => call<T>(env, path, request));
}

async function call<T>(env: Env, path: string, request: GithubRequest): Promise<T> {
	assertNotLimited(request.token);
	const url = new URL(env.GITHUB_API_URL.replace(/\/$/, "") + path);
	for (const [key, value] of Object.entries(request.query ?? {})) if (value !== undefined) url.searchParams.set(key, String(value));
	const method = request.method ?? "GET";
	// Only an authorized 304 is free, so only calls with a token are asked conditionally.
	const key = method === "GET" && request.token ? `${request.token}\n${url}` : null;
	const kept = key ? conditional.get(key) : undefined;
	let res: Response;
	try {
		res = await fetch(url, {
			method,
			headers: {
				accept: "application/vnd.github+json",
				"x-github-api-version": "2022-11-28",
				"user-agent": "yard",
				...(request.token ? { authorization: `Bearer ${request.token}` } : {}),
				...(kept ? { "if-none-match": kept.etag } : {}),
				...(request.body !== undefined ? { "content-type": "application/json" } : {}),
			},
			body: request.body !== undefined ? JSON.stringify(request.body) : undefined,
			// The token's next calls wait for this one: a GitHub that never answers must not hold them up for good.
			signal: AbortSignal.timeout(60_000),
		});
	} catch (err) {
		throw new RequestError(502, "github_unreachable", `Could not reach GitHub: ${err instanceof Error ? err.message : String(err)}`);
	}
	noteHeaders(request.token, res.headers);
	if (res.status === 304 && key && kept) {
		await res.body?.cancel();
		// Used again: the last one out of the cache.
		conditional.delete(key);
		conditional.set(key, kept);
		return kept.body as T;
	}
	const text = await res.text();
	let body: unknown = null;
	try {
		body = text ? JSON.parse(text) : null;
	} catch {
		body = text;
	}
	if (!res.ok) {
		const message = githubMessage(res.status, body);
		const limited = rateLimitOf(request.token, res.status, res.headers, message);
		if (limited) throw limited;
		throw new GithubError(res.status, message, body);
	}
	if (key) {
		const etag = res.headers.get("etag");
		if (etag) remember(key, etag, body, text.length);
		else conditional.delete(key);
	}
	return body as T;
}

/** At most this much of GitHub's answer goes into an error's message; the whole of it stays in `GithubError.body`. */
const MESSAGE_MAX = 500;

/**
 * What GitHub said when it refused a call. Its `message` alone is often only "Validation Failed" (every 422): the
 * reason is in its `errors`, each with a `message`, or only a `resource`, `field` and `code`.
 * https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api#validation-failed
 */
export function githubMessage(status: number, body: unknown): string {
	const answer = body && typeof body === "object" ? (body as { message?: unknown; errors?: unknown }) : null;
	const message = typeof answer?.message === "string" && answer.message ? answer.message : `GitHub answered ${status}`;
	const errors = Array.isArray(answer?.errors) ? answer.errors : [];
	const details = errors
		.map((e) => {
			if (typeof e === "string") return e;
			if (!e || typeof e !== "object") return "";
			const { message, resource, field, code } = e as Record<string, unknown>;
			if (typeof message === "string" && message) return message;
			return [resource, field, code].filter((p) => typeof p === "string" && p).join(" ");
		})
		.filter((d) => d && d !== message);
	const full = details.length ? `${message}: ${[...new Set(details)].join("; ")}` : message;
	return full.length > MESSAGE_MAX ? `${full.slice(0, MESSAGE_MAX - 1)}…` : full;
}

/**
 * Minimal GitHub GraphQL client, for what REST cannot do (taking a pull request out of draft). GitHub answers 200
 * with `errors` for a query it refused: those are thrown like a REST error.
 */
export async function githubGraphql<T>(env: Env, token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
	const result = await githubRest<{ data?: T; errors?: { message: string; type?: string }[] }>(env, "/graphql", { method: "POST", token, body: { query, variables } });
	if (result.errors?.length) throw new GithubError(result.errors.some((e) => e.type === "NOT_FOUND") ? 404 : 422, result.errors.map((e) => e.message).join("; "), result);
	return result.data as T;
}
