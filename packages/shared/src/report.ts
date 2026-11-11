/**
 * The report an agent writes when a project's work is done: `.yard/report.md` in the task directory. Markdown for
 * the people who review the work: what changed and why, in each repository; pictures of what can be looked at
 * (`![The new card](.yard/screenshots/report-card.png)`, paths relative to the task directory); what was checked; what a
 * reviewer should look at. The runner reads it, the API keeps it with the project (so it is still there once the
 * project is closed and its files are gone), and the project's page shows it.
 */

export const REPORT_FILE = ".yard/report.md";

/** Where a project's pictures go (its agent's `yard-shot`s, "Take a screenshot"): the project's page shows them, the report embeds them. */
export const SCREENSHOTS_DIR = ".yard/screenshots";

/** What an agent makes a picture or file from (a diagram's source, a chart script), one folder each: kept in history. */
export const SOURCES_DIR = ".yard/sources";

/** A project's throwaway files (intermediate output, test scripts, the agent CLI's scratchpad): listed, never kept in history. */
export const SCRATCH_DIR = ".yard/scratch";

/** What of a project's `.yard/` people see in its Files tab, hidden files off or on: the report and the agent's work folders. */
export const WORK_PATHS = [REPORT_FILE, `${SCREENSHOTS_DIR}/`, `${SOURCES_DIR}/`, `${SCRATCH_DIR}/`] as const;

/** A report is something to read in a few minutes: what is longer is cut here, at the end of a line. */
export const REPORT_MAX = 40_000;

const CUT_NOTE = "\n\n_The report is longer than what is kept here: the rest is in `.yard/report.md`._\n";

/** The report as it is kept: null for a missing or empty file, cut at `REPORT_MAX` characters. Never throws. */
export function readReport(text: string | null | undefined): string | null {
	const body = (text ?? "").replace(/\r\n?/g, "\n").trim();
	if (!body) return null;
	if (body.length <= REPORT_MAX) return body;
	const cut = body.slice(0, REPORT_MAX - CUT_NOTE.length);
	const line = cut.lastIndexOf("\n");
	return (line > cut.length / 2 ? cut.slice(0, line) : cut).trimEnd() + CUT_NOTE;
}

/** The report's own title (its first `# ` heading) and the text under it; a report without one has no title. */
export function reportParts(report: string): { title: string | null; body: string } {
	const match = /^#\s+(.+?)\s*#*\s*(?:\n|$)/.exec(report);
	return match ? { title: match[1]!, body: report.slice(match[0].length).trim() } : { title: null, body: report };
}

/** Work the agent left for later: one item of the report's `## Follow-ups` section. */
export interface ReportFollowUp {
	/** A few words naming it (the bullet's bold lead, else its first sentence). */
	title: string;
	/** The whole item, as the agent wrote it: what is left and why it was not part of this project. */
	detail: string;
}

/** A report lists this many follow-ups at most; past it, the rest stays in the text. */
export const REPORT_FOLLOW_UPS_MAX = 8;

const FOLLOW_UPS_HEADING = /^##\s+follow[- ]?ups?\s*#*\s*$/i;
const REVIEWER_HEADING = /^##\s+for the reviewer\s*#*\s*$/i;
const ANY_HEADING = /^#{1,2}\s/;
const BULLET = /^[-*+]\s+(.*)$/;

/** The lines of the `##` section whose heading matches, from its heading up to the next heading of its level or above. */
function section(lines: string[], heading: RegExp): { start: number; end: number } | null {
	const start = lines.findIndex((line) => heading.test(line.trim()));
	if (start < 0) return null;
	let end = start + 1;
	while (end < lines.length && !ANY_HEADING.test(lines[end]!)) end++;
	return { start, end };
}

/** The top-level bullets of some lines, each with the lines that continue it, joined into one. */
function bullets(lines: string[]): string[] {
	const items: string[] = [];
	for (const line of lines) {
		const bullet = BULLET.exec(line);
		if (bullet) items.push(bullet[1]!.trim());
		else if (items.length && /^\s+\S/.test(line)) items[items.length - 1] += ` ${line.trim()}`;
	}
	return items.filter(Boolean);
}

function followUp(text: string): ReportFollowUp {
	const lead = /^\*\*(.+?)\*\*\s*[:.—–-]?\s*(.*)$/.exec(text);
	if (lead) {
		const rest = lead[2]!.trim();
		return { title: lead[1]!.trim(), detail: rest ? rest[0]!.toUpperCase() + rest.slice(1) : lead[1]!.trim() };
	}
	const sentence = /^(.+?[.:;!?])(?:\s|$)/.exec(text)?.[1] ?? text;
	const plain = sentence.replace(/[.:;]$/, "").replace(/\*\*|__/g, "");
	return { title: plain.length > 90 ? `${plain.slice(0, 89).trimEnd()}…` : plain, detail: text };
}

/**
 * The follow-ups a report names: work the agent left out of this project on purpose, which a person can start as a
 * project of its own or have continued on this branch. They are the items of its `## Follow-ups` section, which is
 * then taken out of the text (the project's page lists them with their buttons). A report written before that
 * section existed keeps its text, and the items of its `## For the reviewer` that call themselves a follow-up count.
 */
export function reportFollowUps(body: string): { body: string; items: ReportFollowUp[] } {
	const lines = body.split("\n");
	const own = section(lines, FOLLOW_UPS_HEADING);
	if (own) {
		const items = bullets(lines.slice(own.start + 1, own.end)).map(followUp);
		if (!items.length) return { body, items };
		const rest = [...lines.slice(0, own.start), ...lines.slice(own.end)].join("\n").replace(/\n{3,}/g, "\n\n").trim();
		return { body: rest, items: items.slice(0, REPORT_FOLLOW_UPS_MAX) };
	}
	const reviewer = section(lines, REVIEWER_HEADING);
	if (!reviewer) return { body, items: [] };
	const named = bullets(lines.slice(reviewer.start + 1, reviewer.end)).filter((item) => /\bfollow[- ]?up\b/i.test(item) && !/\bno follow[- ]?up/i.test(item));
	return { body, items: named.map(followUp).slice(0, REPORT_FOLLOW_UPS_MAX) };
}
