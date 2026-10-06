import nodemailer from "nodemailer";
import type { Env } from "../env.ts";

export interface EmailMessage {
	to: string;
	subject: string;
	text: string;
	/** The same content laid out (`renderEmail`); sent as the HTML part next to the text. */
	html?: string;
	/** Extra headers, e.g. `List-Unsubscribe` on optional mail. */
	headers?: Record<string, string>;
	/** Required mail (`verify`, `invite`, `notify`) or optional mail (`security`, `activity`) a person can turn off. */
	kind: "verify" | "invite" | "notify" | "security" | "activity";
	at: string;
	/** Why it was not delivered, when the transport refused it. */
	error?: string;
}

const withoutHtml = ({ html: _html, headers: _headers, ...rest }: EmailMessage) => rest;

type Deliver = (message: EmailMessage) => Promise<void>;

/** Checked once at boot, so a misconfigured transport stops the API instead of silently dropping mail later. */
function transportFor(env: Env, fetcher: typeof fetch): Deliver | null {
	if (env.EMAIL_TRANSPORT === "console") return null;
	const from = env.EMAIL_FROM;
	if (!from) throw new Error(`EMAIL_FROM is required when EMAIL_TRANSPORT is ${env.EMAIL_TRANSPORT}`);

	if (env.EMAIL_TRANSPORT === "smtp") {
		if (!env.SMTP_URL) throw new Error("SMTP_URL is required when EMAIL_TRANSPORT is smtp (smtp://user:pass@host:587)");
		const transport = nodemailer.createTransport(env.SMTP_URL);
		return async (message) => {
			await transport.sendMail({ from, to: message.to, subject: message.subject, text: message.text, html: message.html, headers: message.headers });
		};
	}

	if (env.EMAIL_TRANSPORT === "postmark") return postmark(env, from, fetcher);

	const key = env.RESEND_API_KEY;
	if (!key) throw new Error("RESEND_API_KEY is required when EMAIL_TRANSPORT is resend");
	return async (message) => {
		const res = await fetcher("https://api.resend.com/emails", {
			method: "POST",
			headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
			body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text, html: message.html, headers: message.headers }),
			signal: AbortSignal.timeout(20_000),
		});
		if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
	};
}

/**
 * Postmark's email API. Opens and links are not tracked: the mail holds codes
 * and invite links, which link tracking would rewrite. A refusal (an
 * `ErrorCode` such as 300 invalid address or 406 inactive recipient) is not
 * retried; a 5xx, a 429 or a timeout is, once.
 */
function postmark(env: Env, from: string, fetcher: typeof fetch): Deliver {
	const token = env.POSTMARK_SERVER_TOKEN;
	if (!token) throw new Error("POSTMARK_SERVER_TOKEN is required when EMAIL_TRANSPORT is postmark");
	const stream = env.POSTMARK_MESSAGE_STREAM;
	const attempt = async (message: EmailMessage): Promise<{ retry: boolean; error?: string }> => {
		let res: Response;
		try {
			res = await fetcher("https://api.postmarkapp.com/email", {
				method: "POST",
				headers: { "X-Postmark-Server-Token": token, accept: "application/json", "content-type": "application/json" },
				body: JSON.stringify({ From: from, To: message.to, Subject: message.subject, TextBody: message.text, HtmlBody: message.html, Headers: Object.entries(message.headers ?? {}).map(([Name, Value]) => ({ Name, Value })), MessageStream: stream, Tag: message.kind, TrackOpens: false, TrackLinks: "None" }),
				signal: AbortSignal.timeout(20_000),
			});
		} catch (err) {
			return { retry: true, error: `Postmark did not answer: ${err instanceof Error ? err.message : String(err)}` };
		}
		if (res.ok) return { retry: false };
		const text = await res.text();
		let detail = text.slice(0, 200);
		try {
			const body = JSON.parse(text) as { ErrorCode?: number; Message?: string };
			if (body.ErrorCode !== undefined) detail = `${body.ErrorCode}: ${body.Message ?? ""}`;
		} catch {}
		// 5xx and 429 (Postmark's rate limit) are worth one more try; anything else is a refusal.
		return { retry: res.status >= 500 || res.status === 429, error: `Postmark answered ${res.status} (${detail})` };
	};
	return async (message) => {
		let result = await attempt(message);
		if (result.error && result.retry) result = await attempt(message);
		if (result.error) throw new Error(result.error);
	};
}

/**
 * Sends verification codes, invites and notifications. `console` writes each
 * message to the log (development, and instances that have no mail yet);
 * `smtp`, `resend` and `postmark` deliver it. Every message is also kept in a small
 * in-memory outbox that tests read.
 *
 * Sending never throws: a mail server that is down must not fail a sign-up
 * or an invite. A failure is logged as `email_failed` with the message's
 * text, so whoever runs the instance can still pass a code on by hand.
 */
export class Mailer {
	private readonly outbox: EmailMessage[] = [];
	private readonly deliver: Deliver | null;
	/** Keeps a line per message (never its text) for the admin panel; set once the database is there. */
	record: ((entry: { to: string; kind: string; subject: string; transport: string; status: "sent" | "failed" | "logged"; error: string | null }) => Promise<void>) | null = null;

	constructor(
		private readonly env: Env,
		fetcher: typeof fetch = fetch,
	) {
		this.deliver = env.NODE_ENV === "test" && env.EMAIL_TRANSPORT === "console" ? null : transportFor(env, fetcher);
	}

	/** True when mail actually leaves the building. */
	get delivers(): boolean {
		return this.deliver !== null;
	}

	async send(message: Omit<EmailMessage, "at" | "error">): Promise<void> {
		const full: EmailMessage = { ...message, at: new Date().toISOString() };
		this.outbox.push(full);
		if (this.outbox.length > 200) this.outbox.shift();
		const note = (status: "sent" | "failed" | "logged") =>
			void this.record?.({ to: full.to, kind: full.kind, subject: full.subject, transport: this.env.EMAIL_TRANSPORT, status, error: full.error ?? null }).catch(() => {});
		if (!this.deliver) {
			// The HTML part says the same as the text: only the text is printed.
			if (this.env.NODE_ENV !== "test") console.log(JSON.stringify({ tag: "email", transport: "console", ...withoutHtml(full) }));
			note("logged");
			return;
		}
		try {
			await this.deliver(full);
			// The text holds codes and invite links: only who and what is logged once it was really sent.
			console.log(JSON.stringify({ tag: "email_sent", transport: this.env.EMAIL_TRANSPORT, to: full.to, kind: full.kind, subject: full.subject }));
			note("sent");
		} catch (err) {
			full.error = err instanceof Error ? err.message : String(err);
			console.error(JSON.stringify({ tag: "email_failed", transport: this.env.EMAIL_TRANSPORT, ...withoutHtml(full) }));
			note("failed");
		}
	}

	/** Messages sent so far, oldest first. */
	list(to?: string): EmailMessage[] {
		return to ? this.outbox.filter((m) => m.to === to) : [...this.outbox];
	}

	drain(): EmailMessage[] {
		return this.outbox.splice(0);
	}
}
