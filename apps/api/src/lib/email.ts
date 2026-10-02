import type { Env } from "../env.ts";

export interface EmailMessage {
	to: string;
	subject: string;
	text: string;
	kind: "verify" | "invite" | "notify";
	at: string;
}

/**
 * Placeholder transport: every message is logged as one JSON line and kept
 * in an in-memory outbox (read by tests). Nothing is delivered yet.
 */
export class Mailer {
	private readonly outbox: EmailMessage[] = [];

	constructor(private readonly env: Env) {}

	async send(message: Omit<EmailMessage, "at">): Promise<void> {
		const full: EmailMessage = { ...message, at: new Date().toISOString() };
		this.outbox.push(full);
		if (this.outbox.length > 200) this.outbox.shift();
		if (this.env.NODE_ENV !== "test") {
			console.log(JSON.stringify({ tag: "email", transport: this.env.EMAIL_TRANSPORT, ...full }));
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
