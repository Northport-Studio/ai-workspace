/**
 * Requests that wait on a runner for minutes (git push, fetch, pull, a pull request, a file transfer). A proxy in
 * front of the API (Cloudflare, Traefik, nginx) gives up on a connection that stays silent that long and answers
 * without CORS headers, which the browser reports as "Failed to fetch". A client that sends `KEEPALIVE_HEADER` gets
 * the answer at once instead, as a `KEEPALIVE_TYPE` body: a newline every few seconds while the work goes on, then
 * one JSON line with the real status and body (`KeepAliveResult`).
 */
export const LONG_REQUEST = /\/git\/(fetch|pull|update|push|pr(\/merge)?)$|\/fs\/transfer$|\/repos\/[^/]+\/(fetch|branch)$|\/containers\/[^/]+\/(push|prs|merge)$/;

export const KEEPALIVE_HEADER = "X-Yard-Keepalive";
export const KEEPALIVE_TYPE = "application/vnd.yard.keepalive";

/** The last line of a kept-alive body. */
export interface KeepAliveResult {
	status: number;
	contentType: string | null;
	body: string;
}

/** The real response out of a kept-alive body; throws a `TypeError` (as `fetch` does) when the connection ended before it. */
export function unwrapKeepAlive(text: string): Response {
	const last = text.trim().split("\n").pop();
	let result: KeepAliveResult;
	try {
		result = JSON.parse(last ?? "") as KeepAliveResult;
	} catch {
		throw new TypeError("The connection ended before the answer came.");
	}
	return new Response(result.body === "" ? null : result.body, { status: result.status, headers: result.contentType ? { "content-type": result.contentType } : {} });
}

/** `fetch` that asks for kept-alive answers on `LONG_REQUEST` paths and hands back the real response. */
export function keepAliveFetch(base: (request: Request) => Promise<Response> = (request) => globalThis.fetch(request)): typeof fetch {
	const wrapped = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
		const request = input instanceof Request ? new Request(input, init) : new Request(String(input), init);
		if (request.method === "GET" || !LONG_REQUEST.test(new URL(request.url).pathname)) return base(request);
		request.headers.set(KEEPALIVE_HEADER, "1");
		const res = await base(request);
		if (!res.headers.get("content-type")?.startsWith(KEEPALIVE_TYPE)) return res;
		return unwrapKeepAlive(await res.text());
	};
	return wrapped as typeof fetch;
}
