import type { FeedbackRunner } from "./contract/agent.ts";

/** A feedback's runner in one line, for the admin inbox and the webhook: `org runner 0.14.2 · docker · linux/x64 · GPU (off for this workspace)`. */
export const feedbackRunnerLine = (r: FeedbackRunner): string =>
	[`${r.kind} runner${r.version ? ` ${r.version}` : ""}`, r.driver, r.os ? `${r.os}${r.arch ? `/${r.arch}` : ""}` : null, r.gpu ? (r.useGpu ? "GPU" : "GPU (off for this workspace)") : "no GPU"].filter(Boolean).join(" · ");

const REQUEST_KIND = { feature: "idea", bug: "problem", other: "other" } as const;

/**
 * A feedback entry as the request a project or a prototype is asked for with: its title, its text, then one line on
 * who sent it. The sender's email address is only named when no name was given; an environment report adds its runner.
 */
export function feedbackRequestText(entry: { title: string; body: string; name: string | null; email: string | null; kind: keyof typeof REQUEST_KIND; page: string | null; context?: { area?: string; runner?: FeedbackRunner } | null }): string {
	const who = entry.name?.trim() || entry.email?.trim();
	const line = `Feedback${who ? ` from ${who}` : ""}, ${REQUEST_KIND[entry.kind]}${entry.page ? `, sent from ${entry.page}` : ""}.`;
	const runner = entry.context?.area === "environment" && entry.context.runner ? `Runner: ${feedbackRunnerLine(entry.context.runner)}` : "";
	return [entry.title.trim(), entry.body.trim(), [line, runner].filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
}
