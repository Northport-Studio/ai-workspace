import { createHmac } from "node:crypto";
import { renderEmail } from "../email-layout.ts";

/**
 * Subscriber emails (Internalize's notify.ts, rebuilt on Yard's email layout): the double opt-in confirmation and
 * the update emails, each with an unsubscribe link and a `List-Unsubscribe` header.
 */

/**
 * A subscriber's unsubscribe token, derived from its id with the instance's email key: only its hash is stored, and
 * each email can still carry a working link.
 */
export function unsubscribeToken(key: Buffer, subscriberId: string): string {
	return createHmac("sha256", key).update(`status-unsubscribe:${subscriberId}`).digest("base64url");
}

export function confirmEmail(input: { webUrl: string; pageTitle: string; pageUrl: string; confirmUrl: string }): { subject: string; html: string; text: string } {
	return {
		subject: `Confirm your subscription to ${input.pageTitle} status`,
		...renderEmail({
			baseUrl: input.webUrl,
			preheader: `One click and you get ${input.pageTitle}'s incident and maintenance updates.`,
			heading: `Confirm your subscription to ${input.pageTitle}`,
			paragraphs: [`Confirm this address to get an email when ${input.pageTitle} posts an incident update or starts and ends maintenance.`],
			action: { label: "Confirm subscription", url: input.confirmUrl },
			note: "If you did not ask for this, ignore this email: nothing is sent until the address is confirmed.",
			footer: { reason: `Someone asked for ${input.pageTitle} status updates (${input.pageUrl}) at this address.` },
		}),
	};
}

export function updateEmail(input: {
	webUrl: string;
	pageTitle: string;
	kind: "incident" | "maintenance";
	subject: string;
	title: string;
	body: string;
	href: string;
	unsubscribeUrl: string;
	oneClickUrl: string;
}): { subject: string; html: string; text: string; headers: Record<string, string> } {
	return {
		subject: input.subject,
		...renderEmail({
			baseUrl: input.webUrl,
			preheader: input.body.slice(0, 140),
			heading: input.title,
			paragraphs: input.body.split(/\n{2,}/),
			action: { label: input.kind === "incident" ? "View incident" : "View status page", url: input.href },
			footer: { reason: `You get this because you subscribed to ${input.pageTitle} status updates.`, links: [{ label: "Unsubscribe", url: input.unsubscribeUrl }] },
		}),
		headers: { "List-Unsubscribe": `<${input.oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
	};
}
