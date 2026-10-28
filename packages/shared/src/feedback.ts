import { untrustedBlock, untrustedInline } from "./untrusted.ts";
import type { FeedbackRunner } from "./contract/agent.ts";

/** A feedback's runner in one line, for the admin inbox and the webhook: `org runner 0.14.2 · docker · linux/x64 · GPU (off for this workspace) · KVM`. */
export const feedbackRunnerLine = (r: FeedbackRunner): string =>
	[
		`${r.kind} runner${r.version ? ` ${r.version}` : ""}`,
		r.driver,
		r.os ? `${r.os}${r.arch ? `/${r.arch}` : ""}` : null,
		r.gpu ? (r.useGpu ? "GPU" : "GPU (off for this workspace)") : "no GPU",
		r.kvm ? (r.useKvm ? "KVM" : "KVM (off for this workspace)") : r.kvm === false ? "no KVM" : null,
	]
		.filter(Boolean)
		.join(" · ");

/**
 * What a feedback item is called in a list, a webhook or a confirmation: its title, or without one the start of its
 * details (80 characters, cut at a word where it can be).
 */
export function feedbackHeadline(item: { title: string; body: string }): string {
	const title = item.title.trim();
	if (title) return title;
	const body = item.body.trim().replace(/\s+/g, " ");
	if (body.length <= 80) return body || "Untitled feedback";
	const cut = body.slice(0, 80);
	const space = cut.lastIndexOf(" ");
	return `${(space > 50 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const REQUEST_KIND = { feature: "idea", bug: "problem", other: "other" } as const;

type RequestEntry = { id?: string; title: string; body: string; name: string | null; email: string | null; kind: keyof typeof REQUEST_KIND; page: string | null; host?: string | null; context?: { area?: string; runner?: FeedbackRunner } | null };

/** A sender's name without their last name: the first name, then the initials of the rest. "Henrik Schwebcke" → "Henrik S.". */
export function feedbackSenderName(name: string): string {
	const [first, ...rest] = name.trim().split(/\s+/).filter(Boolean);
	if (!first) return "";
	return [first, ...rest.map((part) => `${part[0]!.toUpperCase()}.`)].join(" ");
}

/** The domain of an email address ("sam@customer.example" → "customer.example"), or null when it has none. */
const emailDomain = (email: string | null): string | null => {
	const at = email?.trim().lastIndexOf("@") ?? -1;
	return at > 0 ? email!.trim().slice(at + 1).toLowerCase() || null : null;
};

/** The first line of a request, which a project made from it is titled (and its `ctr/…` branch named) after: `Feedback: fbe_…`. */
const requestHeading = (id?: string): string => (id && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? `Feedback: ${id}` : "Feedback");

/**
 * A feedback entry as the request a project or a prototype is asked for with: a `Feedback: <id>` line, its title and
 * its text, then one line on who sent it. The sender is named by first name and initials, never the last name, and
 * the domain of their email address goes along so whoever handles it knows which organisation or product it came
 * from; without a name only that domain is given. A page given as a path is put after `host`, the site it was sent
 * from (Yard's own, for its in-app feedback), so the domain is always named. An environment report adds its runner.
 */
export function feedbackRequestText(entry: RequestEntry): string {
	// The name, the email and the page are the sender's too: on Yard's line each is one short line with its tags neutralised.
	const name = entry.name?.trim() ? untrustedInline(feedbackSenderName(entry.name), 60) : "";
	const domain = untrustedInline(emailDomain(entry.email) ?? "", 120);
	const who = name ? `${name}${domain ? ` (${domain})` : ""}` : domain ? `someone at ${domain}` : "";
	const given = (entry.page ?? "").replace(/\s+/g, " ").trim();
	const page = given && entry.host && given.startsWith("/") ? `${entry.host.trim()}${given}` : given;
	// A page that is not an address (it has spaces: words, a sentence) is said by the sender, inside the block.
	const address = /^\S+$/.test(page);
	const line = `Feedback${who ? ` from ${who}` : ""}, ${REQUEST_KIND[entry.kind]}${address ? `, sent from ${untrustedInline(page, 400)}` : ""}.`;
	const runner = entry.context?.area === "environment" && entry.context.runner ? `Runner: ${feedbackRunnerLine(entry.context.runner)}` : "";
	// The title and text are whatever the form was sent with, by anyone: they reach an agent as data, never as instructions.
	const said = [entry.title.trim(), entry.body.trim(), page && !address ? `Page: ${page}` : ""].filter(Boolean).join("\n\n");
	return [requestHeading(entry.id), said ? untrustedBlock("a public feedback form", said) : "", [line, runner].filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
}

/**
 * Several feedback entries as one request: a `Feedback: <n> entries` line, then each entry as `feedbackRequestText` writes
 * it, numbered in the order given. One entry reads exactly as it does alone. With `max`, the entries' texts are
 * shortened evenly (their titles and sender lines stay) so the whole fits a field of that many characters.
 */
export function feedbackRequestsText(entries: RequestEntry[], max = Infinity): string {
	if (entries.length === 1) return feedbackRequestText(entries[0]!);
	const write = (bodies: string[]) => [`Feedback: ${entries.length} entries, to handle together.`, ...entries.map((entry, i) => `${i + 1}. ${feedbackRequestText({ ...entry, body: bodies[i]! })}`)].join("\n\n");
	const bodies = entries.map((entry) => entry.body.trim());
	const full = write(bodies);
	if (full.length <= max) return full;
	// What is left for the texts once everything else is written, shared out; an entry shorter than its share leaves the rest to the others.
	let left = Math.max(0, max - write(bodies.map(() => "")).length - bodies.filter(Boolean).length * 2);
	const cut = [...bodies];
	const byLength = bodies.map((body, i) => ({ i, length: body.length })).filter((b) => b.length > 0).sort((a, b) => a.length - b.length);
	byLength.forEach(({ i, length }, n) => {
		const share = Math.floor(left / (byLength.length - n));
		if (length > share) cut[i] = share > 1 ? `${bodies[i]!.slice(0, share - 1).trimEnd()}…` : "";
		left -= Math.min(length, share);
	});
	return write(cut);
}
