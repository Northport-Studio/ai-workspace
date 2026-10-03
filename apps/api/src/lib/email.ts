import nodemailer from "nodemailer";
import type { Env } from "../env.ts";

export interface EmailMessage {
	to: string;
	subject: string;
	text: string;
	kind: "verify" | "invite" | "notify";
	at: string;
	/** Why it was not delivered, when the transport refused it. */
	error?: string;
}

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
			await transport.sendMail({ from, to: message.to, subject: message.subject, text: message.text });
		};
	}

	const key = env.RESEND_API_KEY;
	if (!key) throw new Error("RESEND_API_KEY is required when EMAIL_TRANSPORT is resend");
	return async (message) => {
		const res = await fetcher("https://api.resend.com/emails", {
			method: "POST",
			headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
			body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text }),
			signal: AbortSignal.timeout(20_000),
		});
		if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
	};
}

/**
 * Sends verification codes, invites and notifications. `console` writes each
 * message to the log (development, and instances that have no mail yet);
 * `smtp` and `resend` deliver it. Every message is also kept in a small
 * in-memory outbox that tests read.
 *
 * Sending never throws: a mail server that is down must not fail a sign-up
 * or an invite. A failure is logged as `email_failed` with the message's
 * text, so whoever runs the instance can still pass a code on by hand.
 */
export class Mailer {
	private readonly outbox: EmailMessage[] = [];
	private readonly deliver: Deliver | null;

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
		if (!this.deliver) {
			if (this.env.NODE_ENV !== "test") console.log(JSON.stringify({ tag: "email", transport: "console", ...full }));
			return;
		}
		try {
			await this.deliver(full);
			// The text holds codes and invite links: only who and what is logged once it was really sent.
			console.log(JSON.stringify({ tag: "email_sent", transport: this.env.EMAIL_TRANSPORT, to: full.to, kind: full.kind, subject: full.subject }));
		} catch (err) {
			full.error = err instanceof Error ? err.message : String(err);
			console.error(JSON.stringify({ tag: "email_failed", transport: this.env.EMAIL_TRANSPORT, ...full }));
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
