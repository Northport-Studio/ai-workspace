import createClient, { type Client } from "openapi-fetch";
import type { paths } from "../generated/openapi.ts";
import { keepAliveFetch } from "./keepalive.ts";

export type ApiClient = Client<paths>;

export interface ApiClientOptions {
	/** API origin, e.g. `http://localhost:8787`. Paths already carry `/v1`. */
	baseUrl: string;
	fetch?: typeof fetch;
	headers?: Record<string, string>;
}

/**
 * Typed client. Cookies are sent cross-origin, which is how the web app authenticates. Requests that wait on a runner
 * for minutes are kept alive through proxies (`keepalive.ts`).
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
	return createClient<paths>({
		baseUrl: options.baseUrl,
		credentials: "include",
		fetch: keepAliveFetch(options.fetch),
		headers: options.headers,
	});
}

export class ApiRequestError extends Error {
	constructor(
		public readonly status: number,
		public readonly code: string,
		message: string,
		/** The whole error body: what an answer carries beside `error` and `code` (`409 runner_busy` lists the `work`). */
		public readonly body?: Record<string, unknown>,
	) {
		super(message);
		this.name = "ApiRequestError";
	}
}

type FetchResult<T> = { data?: T; error?: unknown; response: Response };

/** Returns the body or throws `ApiRequestError` with the API's `{ error, code }`. */
export async function unwrap<T>(promise: Promise<FetchResult<T>>): Promise<T> {
	let result: FetchResult<T>;
	try {
		result = await promise;
	} catch (err) {
		throw new ApiRequestError(0, "network", err instanceof Error ? err.message : "network error");
	}
	if (result.error !== undefined || !result.response.ok) {
		const body = (result.error ?? {}) as { error?: string; code?: string };
		throw new ApiRequestError(
			result.response.status,
			body.code ?? "error",
			body.error ?? `request failed (${result.response.status})`,
			typeof body === "object" ? body : undefined,
		);
	}
	return result.data as T;
}

/** Like `unwrap` but returns `{ ok, data | error }` instead of throwing. */
export async function settle<T>(
	promise: Promise<FetchResult<T>>,
): Promise<{ ok: true; data: T } | { ok: false; error: ApiRequestError }> {
	try {
		return { ok: true, data: await unwrap(promise) };
	} catch (err) {
		return { ok: false, error: err as ApiRequestError };
	}
}

export type { paths, components } from "../generated/openapi.ts";
export { KEEPALIVE_HEADER, KEEPALIVE_TYPE, LONG_REQUEST, keepAliveFetch, unwrapKeepAlive, type KeepAliveResult } from "./keepalive.ts";
