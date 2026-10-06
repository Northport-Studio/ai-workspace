import { RequestError } from "@yard/shared";
import type { Env } from "../../env.ts";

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

/** Minimal GitHub REST client. No SDK: every call is one `fetch`. */
export async function githubRest<T>(env: Env, path: string, request: GithubRequest = {}): Promise<T> {
	const url = new URL(env.GITHUB_API_URL.replace(/\/$/, "") + path);
	for (const [key, value] of Object.entries(request.query ?? {})) if (value !== undefined) url.searchParams.set(key, String(value));
	let res: Response;
	try {
		res = await fetch(url, {
			method: request.method ?? "GET",
			headers: {
				accept: "application/vnd.github+json",
				"x-github-api-version": "2022-11-28",
				"user-agent": "yard",
				...(request.token ? { authorization: `Bearer ${request.token}` } : {}),
				...(request.body !== undefined ? { "content-type": "application/json" } : {}),
			},
			body: request.body !== undefined ? JSON.stringify(request.body) : undefined,
		});
	} catch (err) {
		throw new RequestError(502, "github_unreachable", `Could not reach GitHub: ${err instanceof Error ? err.message : String(err)}`);
	}
	const text = await res.text();
	let body: unknown = null;
	try {
		body = text ? JSON.parse(text) : null;
	} catch {
		body = text;
	}
	if (!res.ok) {
		const message = (body as { message?: string } | null)?.message ?? `GitHub answered ${res.status}`;
		throw new GithubError(res.status, message, body);
	}
	return body as T;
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
