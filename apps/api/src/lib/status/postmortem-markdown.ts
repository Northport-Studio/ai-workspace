import type { PostmortemActionItem } from "../../db/schema/status.ts";
import type { TimelineEvent } from "./timeline.ts";

/**
 * A postmortem as Markdown, for "Copy as Markdown" (ported from Internalize's postmortem-markdown.ts). Deterministic
 * and pure; sections without content are left out rather than rendered empty.
 */

export interface PostmortemMarkdownInput {
	incident: { title: string; status: string; impact: string; startedAt: string; resolvedAt: string | null };
	postmortem: {
		summary: string | null;
		impact: string | null;
		rootCause: string | null;
		contributingFactors: string | null;
		resolution: string | null;
		lessons: string | null;
		actionItems: PostmortemActionItem[];
	} | null;
	timeline: TimelineEvent[];
}

/** One line: a newline in a title could otherwise inject a heading of its own. */
const singleLine = (text: string) => text.replace(/\r?\n/g, " ").trim();

export function formatDuration(startedAt: string, resolvedAt: string | null): string {
	if (!resolvedAt) return "Ongoing";
	const ms = new Date(resolvedAt).getTime() - new Date(startedAt).getTime();
	if (ms < 0) return "Ongoing";
	const minutes = Math.round(ms / 60_000);
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	return minutes % 60 > 0 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
}

function section(heading: string, body: string | null | undefined): string | null {
	const trimmed = body?.trim();
	return trimmed ? `## ${heading}\n\n${trimmed}` : null;
}

function actionItems(items: PostmortemActionItem[]): string | null {
	if (!items.length) return null;
	const lines = items.map((item) => `- ${item.done ? "[x]" : "[ ]"} ${singleLine(item.title)}${item.owner ? ` (owner: ${singleLine(item.owner)})` : ""}${item.dueDate ? ` (due ${item.dueDate})` : ""}`);
	return `## Action items\n\n${lines.join("\n")}`;
}

function timeline(events: TimelineEvent[]): string | null {
	if (!events.length) return null;
	const lines = events.map((e) => `- ${new Date(e.at).toISOString().replace("T", " ").slice(0, 19)} UTC: [${e.source}] ${singleLine(e.title)}`);
	return `## Timeline\n\n${lines.join("\n")}`;
}

export function renderPostmortemMarkdown(input: PostmortemMarkdownInput): string {
	const { incident, postmortem } = input;
	const metadata = [
		`Status: ${incident.status}`,
		`Impact: ${incident.impact}`,
		`Started: ${incident.startedAt}`,
		`Resolved: ${incident.resolvedAt ?? "Ongoing"}`,
		`Duration: ${formatDuration(incident.startedAt, incident.resolvedAt)}`,
	].join("\n");
	const sections = [
		section("Summary", postmortem?.summary),
		section("Impact", postmortem?.impact),
		section("Root cause", postmortem?.rootCause),
		section("Contributing factors", postmortem?.contributingFactors),
		section("Resolution", postmortem?.resolution),
		section("Lessons learned", postmortem?.lessons),
		actionItems(postmortem?.actionItems ?? []),
		timeline(input.timeline),
	].filter((s): s is string => s !== null);
	return `${[`# ${singleLine(incident.title)}`, metadata, ...sections].join("\n\n")}\n`;
}
