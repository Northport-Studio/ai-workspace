/**
 * `POST /v1/hooks/mail/<token>`: where an inbox source's mail provider posts each message (plan W, W30). A plain
 * route: the source's token in the path is its credential (stored hashed, rotated from the inbox settings). The body
 * is the raw RFC 822 message (`message/rfc822`, `text/plain` or `application/octet-stream`), or JSON `{ raw }` for
 * providers that wrap it. Over 10 MB is refused; the same Message-ID twice is accepted once.
 */
import { sha256Hex } from "@yard/shared";
import { eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { inboxSource } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { parseMail } from "../lib/inbox/mail/parse.ts";
import { receiveMail } from "../lib/inbox/mail/receive.ts";

export const MAX_MAIL_BYTES = 10 * 1024 * 1024;

export function registerInboundMailRoutes(v1: App, deps: AppDeps): void {
	v1.post("/hooks/mail/:token", async (c) => {
		const token = c.req.param("token");
		const missing = () => c.json({ error: "No such inbox source", code: "source_not_found" }, 404);
		if (!/^yim_[\w-]{20,80}$/.test(token)) return missing();
		if (Number(c.req.header("content-length") ?? 0) > MAX_MAIL_BYTES) return c.json({ error: "The message is over 10 MB", code: "too_large" }, 413);
		const [source] = await deps.db.select().from(inboxSource).where(eq(inboxSource.tokenHash, await sha256Hex(token)));
		if (!source || source.kind !== "mail") return missing();
		if (!source.enabled) return c.json({ error: "This inbox source is turned off", code: "source_disabled" }, 409);
		const body = new Uint8Array(await c.req.arrayBuffer());
		if (body.byteLength > MAX_MAIL_BYTES) return c.json({ error: "The message is over 10 MB", code: "too_large" }, 413);
		let raw: Uint8Array | string = body;
		if ((c.req.header("content-type") ?? "").includes("json")) {
			let parsed: unknown;
			try {
				parsed = JSON.parse(new TextDecoder().decode(body));
			} catch {
				return c.json({ error: "The body is not JSON", code: "invalid_body" }, 400);
			}
			const r = (parsed as { raw?: unknown } | null)?.raw;
			if (typeof r !== "string" || !r) return c.json({ error: "Send the raw message as `raw`", code: "invalid_body" }, 400);
			raw = r;
		}
		const mail = parseMail(raw);
		const out = await receiveMail(deps, source, mail);
		return c.json({ ok: true, threadId: out.threadId, duplicate: out.duplicate }, 200);
	});
}
