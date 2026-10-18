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
