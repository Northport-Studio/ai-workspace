import { KEEPALIVE_HEADER, KEEPALIVE_TYPE, LONG_REQUEST, type KeepAliveResult } from "@yard/shared/client";
import type { MiddlewareHandler } from "hono";

/** How often a newline goes out while the request waits: well under any proxy's idle timeout. */
const HEARTBEAT_MS = 5_000;

/**
 * A request that waits on a runner for minutes (`LONG_REQUEST`) and asks for it (`KEEPALIVE_HEADER`) is answered at
 * once: a newline every few seconds, then one JSON line with the real answer (`packages/shared/src/client/keepalive.ts`).
 * The request itself runs through the whole app again without the header (`dispatch`), so it is authorised, guarded
 * and answered exactly as it would be otherwise. It goes on to the end when the browser leaves: a push is not cut in half.
 */
export function keepAlive<E>(dispatch: (request: Request, env: E) => Response | Promise<Response>, heartbeatMs = HEARTBEAT_MS): MiddlewareHandler {
	return async (c, next) => {
		if (c.req.header(KEEPALIVE_HEADER) !== "1" || c.req.method === "GET" || !LONG_REQUEST.test(c.req.path)) return next();
		const headers = new Headers(c.req.raw.headers);
		headers.delete(KEEPALIVE_HEADER);
		const answer = Promise.resolve()
			.then(() => dispatch(new Request(c.req.raw, { headers }), c.env as E))
			.then(async (res): Promise<KeepAliveResult> => ({ status: res.status, contentType: res.headers.get("content-type"), body: await res.text() }))
			.catch((): KeepAliveResult => ({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "internal error", code: "internal" }) }));
		const encoder = new TextEncoder();
		let open = true;
		let timer: ReturnType<typeof setInterval> | undefined;
		const send = (controller: ReadableStreamDefaultController<Uint8Array>, text: string) => {
			if (!open) return;
			try {
				controller.enqueue(encoder.encode(text));
			} catch {
				open = false;
			}
		};
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				// The first byte goes out now: proxies that wait for the response to begin (Cloudflare's 100 s) see it begin.
				send(controller, "\n");
				timer = setInterval(() => send(controller, "\n"), heartbeatMs);
				void answer.then((result) => {
					clearInterval(timer);
					send(controller, `${JSON.stringify(result)}\n`);
					if (open) controller.close();
					open = false;
				});
			},
			cancel() {
				open = false;
				clearInterval(timer);
			},
		});
		// No buffering on the way (nginx honours X-Accel-Buffering), and nothing cached.
		return c.body(body, 200, { "Content-Type": KEEPALIVE_TYPE, "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
	};
}
