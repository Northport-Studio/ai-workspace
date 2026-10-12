import type { FeedbackRunner } from "./contract/agent.ts";

/** A feedback's runner in one line, for the admin inbox and the webhook: `org runner 0.14.2 · docker · linux/x64 · GPU (off for this workspace)`. */
export const feedbackRunnerLine = (r: FeedbackRunner): string =>
	[`${r.kind} runner${r.version ? ` ${r.version}` : ""}`, r.driver, r.os ? `${r.os}${r.arch ? `/${r.arch}` : ""}` : null, r.gpu ? (r.useGpu ? "GPU" : "GPU (off for this workspace)") : "no GPU"].filter(Boolean).join(" · ");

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

type RequestEntry = { title: string; body: string; name: string | null; email: string | null; kind: keyof typeof REQUEST_KIND; page: string | null; context?: { area?: string; runner?: FeedbackRunner } | null };

/**
 * A feedback entry as the request a project or a prototype is asked for with: its title, its text, then one line on
 * who sent it. The sender's email address is only named when no name was given; an environment report adds its runner.
 */
export function feedbackRequestText(entry: RequestEntry): string {
	const who = entry.name?.trim() || entry.email?.trim();
	const line = `Feedback${who ? ` from ${who}` : ""}, ${REQUEST_KIND[entry.kind]}${entry.page ? `, sent from ${entry.page}` : ""}.`;
	const runner = entry.context?.area === "environment" && entry.context.runner ? `Runner: ${feedbackRunnerLine(entry.context.runner)}` : "";
	return [entry.title.trim(), entry.body.trim(), [line, runner].filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
}

/**
 * Several feedback entries as one request: a line saying how many, then each entry as `feedbackRequestText` writes
 * it, numbered in the order given. One entry reads exactly as it does alone. With `max`, the entries' texts are
 * shortened evenly (their titles and sender lines stay) so the whole fits a field of that many characters.
 */
export function feedbackRequestsText(entries: RequestEntry[], max = Infinity): string {
	if (entries.length === 1) return feedbackRequestText(entries[0]!);
	const write = (bodies: string[]) => [`${entries.length} feedback entries, to handle together.`, ...entries.map((entry, i) => `${i + 1}. ${feedbackRequestText({ ...entry, body: bodies[i]! })}`)].join("\n\n");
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
